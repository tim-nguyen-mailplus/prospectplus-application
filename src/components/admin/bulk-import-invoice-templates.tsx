'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import Papa from 'papaparse';
import { collection, getDocs } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { ImportHistoryCard } from '@/components/admin/import-history-card';
import { useToast } from '@/hooks/use-toast';
import { canManageInvoiceTemplatesImport } from '@/lib/lead-permissions';
import {
  STANDARD_NETSUITE_SERVICES,
  resolveServiceCatalogItem,
  areSameServiceItem,
  ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import { normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import type { Lead } from '@/lib/types';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Bookmark,
  HelpCircle,
  Sparkles,
  RefreshCw,
  Trash2,
  ShieldCheck,
} from 'lucide-react';

export interface ParsedTemplateLinePreview {
  rowNumber: number;
  rawServiceCode: string;
  resolvedItemId: string;
  resolvedItemCode: string;
  resolvedItemName: string;
  itemType: 'service' | 'extra';
  isCatalogMatched: boolean;
  isFixedRate: boolean;
  frequency: string;
  isAutoCalculated: boolean;
  preservedExistingDays?: boolean;
  rate: number;
  qty: number;
  itemDetails: string;
  gstApplicable: 'Yes' | 'No';
}

export interface ParsedCustomerTemplatePreview {
  key: string;
  rawCustomerId: string;
  rawCompanyName: string;
  matchedCompany: Lead | null;
  resolvedCompanyId: string;
  resolvedCustomerId: string;
  resolvedCompanyName: string;
  franchiseeName: string;
  hasExistingTemplate: boolean;
  invoiceType: string;
  includeAdminFee: boolean;
  includeFuelSurcharge: boolean;
  lines: ParsedTemplateLinePreview[];
  warnings: string[];
  isValid: boolean;
}

export interface BulkTemplateImportResult {
  success: boolean;
  message: string;
  totalCustomersProcessed: number;
  createdCount: number;
  updatedCount: number;
  totalLinesImported: number;
  skipped: Array<{
    customerIdentifier: string;
    companyName?: string;
    reason: string;
  }>;
}

function getColumnValue(row: Record<string, any>, aliases: string[]): string {
  const rowKeys = Object.keys(row);
  for (const alias of aliases) {
    const targetLower = alias.toLowerCase().trim();
    const matchedKey = rowKeys.find(
      (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === targetLower.replace(/[^a-z0-9]/g, '')
    );
    if (matchedKey !== undefined && row[matchedKey] !== undefined && row[matchedKey] !== null) {
      const val = String(row[matchedKey]).trim();
      if (val !== '') return val;
    }
  }
  return '';
}

function parseYesNoFlag(val: string, fallback: boolean): boolean {
  if (!val) return fallback;
  const s = val.trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'included', 'include'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'excluded', 'exclude', 'none'].includes(s)) return false;
  return fallback;
}

function normalizePreviewFrequency(
  rawFreq: string,
  itemType: 'service' | 'extra'
): { frequency: string; isAutoCalculated: boolean; isNumericWeeklyPreset: boolean } {
  if (!rawFreq.trim()) {
    return itemType === 'extra'
      ? { frequency: 'Adhoc', isAutoCalculated: false, isNumericWeeklyPreset: false }
      : { frequency: 'Mon,Tue,Wed,Thu,Fri', isAutoCalculated: true, isNumericWeeklyPreset: false };
  }
  const lower = rawFreq.trim().toLowerCase();
  if (
    lower === 'adhoc' ||
    lower === 'ad-hoc' ||
    lower === 'ad hoc' ||
    lower === 'fixed' ||
    lower === 'one-off' ||
    lower === 'monthly' ||
    lower === 'manual' ||
    lower === '0'
  ) {
    return { frequency: 'Adhoc', isAutoCalculated: false, isNumericWeeklyPreset: false };
  }
  const hasExplicitDayName =
    (lower.includes('mon') && !lower.includes('month')) ||
    lower.includes('tue') ||
    lower.includes('wed') ||
    lower.includes('thu') ||
    lower.includes('fri');

  const norm = normalizeFrequencyDays(rawFreq);
  if (norm === 'Adhoc') {
    return { frequency: 'Adhoc', isAutoCalculated: false, isNumericWeeklyPreset: false };
  }
  if (Array.isArray(norm) && norm.length > 0) {
    return {
      frequency: norm.join(','),
      isAutoCalculated: true,
      isNumericWeeklyPreset: !hasExplicitDayName,
    };
  }
  return itemType === 'extra'
    ? { frequency: 'Adhoc', isAutoCalculated: false, isNumericWeeklyPreset: false }
    : { frequency: 'Mon,Tue,Wed,Thu,Fri', isAutoCalculated: true, isNumericWeeklyPreset: false };
}

function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface BulkImportInvoiceTemplatesProps {
  companies?: Lead[];
  onImportSuccess?: (importedCompanyIds: string[], result: BulkTemplateImportResult) => void;
}

export function BulkImportInvoiceTemplates({
  companies = [],
  onImportSuccess,
}: BulkImportInvoiceTemplatesProps) {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isAuthorized = canManageInvoiceTemplatesImport(userProfile, isSuperAdmin, user?.uid);

  const [catalogItems, setCatalogItems] = useState<ServiceCatalogItem[]>(STANDARD_NETSUITE_SERVICES);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [previewItems, setPreviewItems] = useState<ParsedCustomerTemplatePreview[]>([]);
  const [importResult, setImportResult] = useState<BulkTemplateImportResult | null>(null);
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [errorBannerMessage, setErrorBannerMessage] = useState<string | null>(null);
  const errorSummaryRef = useRef<HTMLDivElement | null>(null);

  // Load Firestore services catalog on mount
  useEffect(() => {
    let active = true;
    async function loadServicesCatalog() {
      try {
        const snap = await getDocs(collection(firestore, 'services'));
        if (!active) return;
        const custom: ServiceCatalogItem[] = snap.docs.map((d) => {
          const data = d.data() || {};
          const rawCat = String(data.category || '').trim();
          const isExtra =
            data.itemType === 'extra' || rawCat.toLowerCase().includes('extra');
          const code = String(data.code || data.name || d.id).trim();
          const netsuiteItemId = String(
            data.netsuiteItemId || data.itemId || data.id || d.id
          ).trim();
          const netsuiteItemName = String(
            data.netsuiteItemName || data.itemName || data.name || code
          ).trim();
          return {
            itemId: netsuiteItemId,
            code,
            itemName: netsuiteItemName,
            netsuiteItemId,
            netsuiteItemName,
            defaultRate: Number(data.basePrice ?? data.defaultRate ?? 0),
            category: rawCat || (isExtra ? 'Extras' : 'Services'),
            itemType: isExtra ? 'extra' : 'service',
            isFixedRate: Boolean(data.isFixedRate),
            gstApplicable: data.gstApplicable ?? 'Yes',
          };
        });
        setCatalogItems([...custom, ...STANDARD_NETSUITE_SERVICES]);
      } catch (err) {
        console.warn('[BulkImportInvoiceTemplates] Using fallback standard services catalog:', err);
      }
    }
    loadServicesCatalog();
    return () => {
      active = false;
    };
  }, []);

  // Fast lookup map for client-side preview matching if companies prop is passed
  const companyLookup = useMemo(() => {
    const byId = new Map<string, Lead>();
    const byName = new Map<string, Lead>();

    for (const c of companies) {
      byId.set(c.id.toLowerCase(), c);
      const candidates = [
        c.entityId,
        c.prospectPlusId,
        c.internalId,
        c.internalid,
      ];
      for (const cid of candidates) {
        if (cid !== undefined && cid !== null && String(cid).trim() !== '') {
          byId.set(String(cid).trim().toLowerCase(), c);
        }
      }
      const nameLower = String(c.companyName || '').trim().toLowerCase();
      if (nameLower && !byName.has(nameLower)) {
        byName.set(nameLower, c);
      }
    }
    return { byId, byName };
  }, [companies]);

  const downloadSampleCSV = () => {
    const headers = [
      'Customer ID',
      'Company Name',
      'Service Code',
      'Item Type',
      'Frequency',
      'Rate',
      'Quantity',
      'Item Details',
      'GST Applicable',
      'Include Admin Fee',
      'Include Fuel Surcharge',
      'Invoice Type',
    ];

    // If we have real companies loaded, use the first 2 as realistic examples
    const sampleComp1 = companies[0];
    const sampleComp2 = companies[1];

    const id1 = String(
      sampleComp1?.entityId ||
        sampleComp1?.internalId ||
        sampleComp1?.id ||
        'CUST-1001'
    );
    const name1 = sampleComp1?.companyName || 'Acme Logistics Pty Ltd';

    const id2 = String(
      sampleComp2?.entityId ||
        sampleComp2?.internalId ||
        sampleComp2?.id ||
        'CUST-1002'
    );
    const name2 = sampleComp2?.companyName || 'Sydney Legal Group Pty Ltd';

    const sampleRows = [
      [
        id1,
        name1,
        'AMPO',
        'service',
        '5',
        '14.50',
        '',
        'AM Mail Pickup (5x/week -> Mon-Fri)',
        'Yes',
        'Yes',
        'Yes',
        'Service',
      ],
      [
        id1,
        name1,
        'PMPO',
        'service',
        '3',
        '9.00',
        '',
        'PM Mail Lodgement (3x/week -> Mon,Wed,Fri)',
        'Yes',
        'Yes',
        'Yes',
        'Service',
      ],
      [
        id1,
        name1,
        '10910',
        'extra',
        'Adhoc',
        '3.50',
        '2',
        'Additional LPO Mail Bags',
        'Yes',
        'Yes',
        'Yes',
        'Service',
      ],
      [
        id2,
        name2,
        'Package: AMPO & PMPO',
        'service',
        'Mon,Tue,Wed,Thu,Fri',
        '175.00',
        '',
        'Bundled AM Pickup & PM Lodgement',
        'Yes',
        'Yes',
        'Yes',
        'Service',
      ],
    ];

    const csvContent = [
      headers.map(escapeCsvField).join(','),
      ...sampleRows.map((r) => r.map(escapeCsvField).join(',')),
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'sample_invoice_templates_import.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportPreFilledCustomersCsv = () => {
    if (companies.length === 0) {
      downloadSampleCSV();
      return;
    }

    const headers = [
      'Customer ID',
      'Company Name',
      'Service Code',
      'Item Type',
      'Frequency',
      'Rate',
      'Quantity',
      'Item Details',
      'GST Applicable',
      'Include Admin Fee',
      'Include Fuel Surcharge',
      'Invoice Type',
    ];

    const rows: string[][] = [];
    for (const comp of companies) {
      const primaryId = String(
        comp.entityId ||
          comp.prospectPlusId ||
          comp.internalId ||
          comp.internalid ||
          comp.id
      );
      const compName = comp.companyName || '';
      const adminNotApp =
        String((comp as any).accountAdminFeeNotApplicable ?? '').trim().toLowerCase() === 'yes' ||
        String((comp as any).accountAdminFee ?? '').trim().toLowerCase() === 'no';
      const fuelDisabled =
        String((comp as any).serviceFuelSurcharge ?? '').trim().toLowerCase() === 'no';

      const includeAdmin = adminNotApp ? 'No' : 'Yes';
      const includeFuel = fuelDisabled ? 'No' : 'Yes';

      const compServices = Array.isArray(comp.services) ? comp.services : [];
      if (compServices.length > 0) {
        for (const srv of compServices) {
          if (!srv) continue;
          const srvName =
            typeof srv === 'string'
              ? srv
              : String(srv.name || (srv as any).serviceName || 'AMPO').trim();
          const srvFreq =
            typeof srv === 'object' && srv.frequency
              ? Array.isArray(srv.frequency)
                ? srv.frequency.join(',')
                : String(srv.frequency)
              : 'Mon,Tue,Wed,Thu,Fri';
          const srvRate =
            typeof srv === 'object' && srv.rate !== undefined && srv.rate !== null
              ? String(srv.rate)
              : '';

          rows.push([
            primaryId,
            compName,
            srvName,
            'service',
            srvFreq,
            srvRate,
            '',
            '',
            'Yes',
            includeAdmin,
            includeFuel,
            'Service',
          ]);
        }
      } else {
        rows.push([
          primaryId,
          compName,
          'AMPO',
          'service',
          'Mon,Tue,Wed,Thu,Fri',
          '',
          '',
          '',
          'Yes',
          includeAdmin,
          includeFuel,
          'Service',
        ]);
      }
    }

    const csvContent = [
      headers.map(escapeCsvField).join(','),
      ...rows.map((r) => r.map(escapeCsvField).join(',')),
    ].join('\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'prefilled_customer_invoice_templates.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Pre-filled Template CSV Downloaded',
      description: `Exported ${companies.length.toLocaleString()} customers with their configured services ready for template import.`,
    });
  };

  const handleParseFile = (file: File) => {
    setSelectedFileName(file.name);
    setIsParsing(true);
    setImportResult(null);
    setErrorBannerMessage(null);

    Papa.parse<Record<string, any>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        try {
          const rows = results.data || [];
          if (rows.length === 0) {
            setErrorBannerMessage('The uploaded CSV file is empty or contains no valid data rows.');
            setPreviewItems([]);
            setIsParsing(false);
            setTimeout(() => errorSummaryRef.current?.focus(), 50);
            return;
          }

          const groupedMap = new Map<string, ParsedCustomerTemplatePreview>();

          rows.forEach((row, index) => {
            const rowNumber = index + 2; // 1-based including header
            const rawCustId = getColumnValue(row, [
              'Customer ID',
              'Company ID',
              'Internal ID',
              'Entity ID',
              'Customer Internal ID',
              'ProspectPlus ID',
              'companyId',
              'customerId',
            ]);
            const rawCompName = getColumnValue(row, [
              'Company Name',
              'Customer Name',
              'Company',
              'Customer',
              'companyName',
            ]);
            const rawServiceCode = getColumnValue(row, [
              'Service Code',
              'Service',
              'Item',
              'Item Code',
              'Service Name',
              'NetSuite Item',
              'NetSuite Item ID',
              'serviceCode',
              'itemCode',
            ]);

            if (!rawCustId && !rawCompName && !rawServiceCode) {
              return;
            }

            // Resolve company locally if companies prop is populated
            let matchedCompany: Lead | null = null;
            if (rawCustId) {
              matchedCompany =
                companyLookup.byId.get(rawCustId.toLowerCase()) ||
                companyLookup.byId.get(rawCustId.replace(/^#/, '').toLowerCase()) ||
                null;
            }
            if (!matchedCompany && rawCompName) {
              matchedCompany = companyLookup.byName.get(rawCompName.toLowerCase()) || null;
            }

            const groupKey = matchedCompany
              ? `comp:${matchedCompany.id}`
              : rawCustId
                ? `id:${rawCustId.toLowerCase()}`
                : `name:${rawCompName.toLowerCase()}`;

            const rawAdminFee = getColumnValue(row, [
              'Include Admin Fee',
              'Admin Fee',
              'Account Admin Fee',
              'includeAdminFee',
            ]);
            const rawFuel = getColumnValue(row, [
              'Include Fuel Surcharge',
              'Fuel Surcharge',
              'includeFuelSurcharge',
            ]);
            const rawInvType = getColumnValue(row, [
              'Invoice Type',
              'Template Type',
              'invoiceType',
            ]);

            if (!groupedMap.has(groupKey)) {
              const compAdminNotApplicable =
                matchedCompany &&
                (String((matchedCompany as any).accountAdminFeeNotApplicable ?? '')
                  .trim()
                  .toLowerCase() === 'yes' ||
                  String((matchedCompany as any).accountAdminFee ?? '').trim().toLowerCase() ===
                    'no');
              const compFuelDisabled =
                matchedCompany &&
                String((matchedCompany as any).serviceFuelSurcharge ?? '')
                  .trim()
                  .toLowerCase() === 'no';

              const warnings: string[] = [];
              if (companies.length > 0 && !matchedCompany) {
                warnings.push(
                  `Customer "${rawCustId || rawCompName}" was not found in the loaded signed companies list (will attempt server lookup on import).`
                );
              }

              groupedMap.set(groupKey, {
                key: groupKey,
                rawCustomerId: rawCustId,
                rawCompanyName: rawCompName,
                matchedCompany,
                resolvedCompanyId: matchedCompany?.id || rawCustId,
                resolvedCustomerId: String(
                  matchedCompany?.entityId ||
                    matchedCompany?.prospectPlusId ||
                    matchedCompany?.internalId ||
                    matchedCompany?.id ||
                    rawCustId ||
                    'N/A'
                ),
                resolvedCompanyName:
                  matchedCompany?.companyName || rawCompName || `Customer (${rawCustId})`,
                franchiseeName: matchedCompany?.franchisee || 'Unassigned',
                hasExistingTemplate: Boolean(matchedCompany?.hasInvoiceTemplate),
                invoiceType: rawInvType || 'Service',
                includeAdminFee: compAdminNotApplicable
                  ? false
                  : parseYesNoFlag(rawAdminFee, true),
                includeFuelSurcharge: compFuelDisabled
                  ? false
                  : parseYesNoFlag(rawFuel, true),
                lines: [],
                warnings,
                isValid: Boolean(rawCustId || rawCompName),
              });
            }

            const entry = groupedMap.get(groupKey)!;

            if (!rawServiceCode) {
              entry.warnings.push(`Row ${rowNumber}: Missing Service Code / Item.`);
              return;
            }

            const rawItemType = getColumnValue(row, [
              'Item Type',
              'Type',
              'Line Type',
              'itemType',
            ]);
            const rawFreq = getColumnValue(row, [
              'Frequency',
              'Frequency Per Week',
              'Days Per Week',
              'Times Per Week',
              'Weekly Frequency',
              'Schedule',
              'Service Frequency',
              'Days',
              'frequency',
            ]);
            const rawRate = getColumnValue(row, [
              'Rate',
              'Unit Rate',
              'Price',
              'Ex GST Rate',
              'rate',
            ]);
            const rawQty = getColumnValue(row, [
              'Quantity',
              'Qty',
              'Units',
              'qty',
            ]);
            const rawDetails = getColumnValue(row, [
              'Description',
              'Item Details',
              'Line Description',
              'Service Description',
              'Memo',
              'Notes',
              'itemDetails',
              'description',
            ]);
            const rawGst = getColumnValue(row, [
              'GST Applicable',
              'GST',
              'Taxable',
              'gstApplicable',
            ]);

            const parsedRateNum = parseFloat(rawRate.replace(/[^0-9.-]/g, ''));
            const matchedCat = resolveServiceCatalogItem(
              {
                code: rawServiceCode,
                itemName: rawServiceCode,
                itemId: rawServiceCode,
                rate: !isNaN(parsedRateNum) ? parsedRateNum : undefined,
              },
              catalogItems
            );

            const stdFixed = STANDARD_NETSUITE_SERVICES.find(
              (s) =>
                (matchedCat && s.itemId === matchedCat.itemId) ||
                s.code?.toLowerCase() === rawServiceCode.toLowerCase() ||
                s.itemId === rawServiceCode
            );

            const itemType: 'service' | 'extra' =
              rawItemType.toLowerCase() === 'extra' ||
              matchedCat?.itemType === 'extra' ||
              stdFixed?.itemType === 'extra'
                ? 'extra'
                : 'service';

            const resolvedItemId = String(
              matchedCat?.netsuiteItemId ||
                matchedCat?.itemId ||
                stdFixed?.itemId ||
                (itemType === 'extra' ? '10999' : '509')
            );
            const resolvedItemCode = String(
              matchedCat?.code || stdFixed?.code || rawServiceCode
            );
            const resolvedItemName = String(
              matchedCat?.netsuiteItemName ||
                matchedCat?.itemName ||
                stdFixed?.itemName ||
                rawServiceCode
            );

            const isFixedRate =
              itemType === 'extra' && Boolean(stdFixed?.isFixedRate || matchedCat?.isFixedRate);

            // Determine Rate: Fixed Rate > CSV Rate > Company Profile Service Rate > Catalog Default Rate
            let resolvedRate = 0;
            if (isFixedRate && (stdFixed?.defaultRate || matchedCat?.defaultRate)) {
              resolvedRate = Number(stdFixed?.defaultRate ?? matchedCat?.defaultRate ?? 0);
            } else if (!isNaN(parsedRateNum) && parsedRateNum >= 0 && rawRate !== '') {
              resolvedRate = Number(parsedRateNum.toFixed(2));
            } else if (matchedCompany && Array.isArray(matchedCompany.services)) {
              const foundCompSrv = matchedCompany.services.find((s: any) => {
                const sName = String(s?.name || s?.service || '').trim().toLowerCase();
                return (
                  sName === resolvedItemCode.toLowerCase() ||
                  sName === resolvedItemName.toLowerCase() ||
                  sName === rawServiceCode.toLowerCase()
                );
              });
              const compRate = Number((foundCompSrv as any)?.rate ?? (foundCompSrv as any)?.price);
              if (!isNaN(compRate) && compRate > 0) {
                resolvedRate = compRate;
              } else if (matchedCat?.defaultRate) {
                resolvedRate = Number(matchedCat.defaultRate);
              }
            } else if (matchedCat?.defaultRate) {
              resolvedRate = Number(matchedCat.defaultRate);
            }

            let { frequency, isAutoCalculated } = normalizePreviewFrequency(rawFreq, itemType);
            let preservedExistingDays = false;

            // If the customer already has specific weekdays selected on their profile for this service,
            // do NOT overwrite their selected days with the CSV frequency.
            if (
              itemType === 'service' &&
              matchedCompany &&
              Array.isArray(matchedCompany.services)
            ) {
              for (const srv of matchedCompany.services as any[]) {
                if (!srv) continue;
                const isMatch = areSameServiceItem(
                  srv,
                  {
                    itemCode: resolvedItemCode,
                    itemName: resolvedItemName,
                    itemId: resolvedItemId,
                  },
                  catalogItems
                );
                if (isMatch && srv.frequency) {
                  const existingNorm = normalizeFrequencyDays(srv.frequency);
                  if (Array.isArray(existingNorm) && existingNorm.length > 0) {
                    frequency = existingNorm.join(',');
                    isAutoCalculated = true;
                    preservedExistingDays = true;
                    break;
                  }
                }
              }
            }

            const parsedQtyNum = parseFloat(rawQty.replace(/[^0-9.-]/g, ''));
            const resolvedQty =
              !isNaN(parsedQtyNum) && parsedQtyNum > 0
                ? parsedQtyNum
                : isAutoCalculated
                  ? 20
                  : 1;

            const gstApplicable: 'Yes' | 'No' =
              rawGst.toLowerCase() === 'no' || rawGst.toLowerCase() === 'false' ? 'No' : 'Yes';

            if (!matchedCat && !stdFixed) {
              entry.warnings.push(
                `Row ${rowNumber}: "${rawServiceCode}" not found in standard catalog; will be imported as a Custom ${
                  itemType === 'extra' ? 'Extra' : 'Service'
                }.`
              );
            }

            entry.lines.push({
              rowNumber,
              rawServiceCode,
              resolvedItemId,
              resolvedItemCode,
              resolvedItemName,
              itemType,
              isCatalogMatched: Boolean(matchedCat || stdFixed),
              isFixedRate,
              frequency,
              isAutoCalculated,
              preservedExistingDays,
              rate: resolvedRate,
              qty: resolvedQty,
              itemDetails: rawDetails,
              gstApplicable,
            });
          });

          const parsedList = Array.from(groupedMap.values()).map((item) => ({
            ...item,
            isValid: Boolean(item.rawCustomerId || item.rawCompanyName) && item.lines.length > 0,
          }));

          setPreviewItems(parsedList);
          if (parsedList.length === 0) {
            setErrorBannerMessage(
              'No valid customer template rows could be parsed. Ensure your CSV contains "Customer ID" (or "Company Name") and "Service Code" columns.'
            );
            setTimeout(() => errorSummaryRef.current?.focus(), 50);
          }
        } catch (err: any) {
          console.error('[BulkImportInvoiceTemplates] Parse error:', err);
          setErrorBannerMessage(err?.message || 'Failed to parse CSV file.');
        } finally {
          setIsParsing(false);
        }
      },
      error: (err) => {
        console.error('[BulkImportInvoiceTemplates] PapaParse error:', err);
        setErrorBannerMessage('Failed to read CSV file. Please verify the file is a valid CSV.');
        setIsParsing(false);
      },
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    handleParseFile(file);
    e.target.value = '';
  };

  const previewStats = useMemo(() => {
    const validCustomers = previewItems.filter((i) => i.isValid);
    const totalLines = validCustomers.reduce((acc, c) => acc + c.lines.length, 0);
    const updatingExisting = validCustomers.filter((c) => c.hasExistingTemplate).length;
    const creatingNew = validCustomers.length - updatingExisting;
    const withWarnings = previewItems.filter((i) => i.warnings.length > 0 || !i.isValid).length;

    return {
      totalCustomers: previewItems.length,
      validCustomersCount: validCustomers.length,
      totalLines,
      updatingExisting,
      creatingNew,
      withWarnings,
    };
  }, [previewItems]);

  const handleExecuteImport = async () => {
    const validItems = previewItems.filter((i) => i.isValid);
    if (validItems.length === 0) return;

    setIsSubmitting(true);
    setErrorBannerMessage(null);

    try {
      const payloadTemplates = validItems.map((item) => ({
        companyId: item.matchedCompany?.id || item.rawCustomerId,
        customerId: item.rawCustomerId,
        companyName: item.resolvedCompanyName,
        invoiceType: item.invoiceType,
        includeAdminFee: item.includeAdminFee,
        includeFuelSurcharge: item.includeFuelSurcharge,
        lines: item.lines.map((l) => ({
          serviceCode: l.resolvedItemCode,
          itemId: l.resolvedItemId,
          itemCode: l.resolvedItemCode,
          itemName: l.resolvedItemName,
          itemType: l.itemType,
          frequency: l.frequency,
          rate: l.rate,
          qty: l.qty,
          itemDetails: l.itemDetails,
          gstApplicable: l.gstApplicable,
          isAutoCalculated: l.isAutoCalculated,
        })),
      }));

      const res = await fetch('/api/invoices/templates/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templates: payloadTemplates,
          mode: importMode,
          fileName: selectedFileName || 'invoice_templates_import.csv',
          requestorUid: user?.uid || userProfile?.uid,
          requestorEmail: user?.email || userProfile?.email,
        }),
      });

      const data: BulkTemplateImportResult & { batchId?: string | null } = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to import customer invoice templates.');
      }

      if (data.batchId) {
        setLastBatchId(data.batchId);
        setHistoryRefresh((k) => k + 1);
      }
      setImportResult(data);

      const importedCompanyIds = validItems
        .map((i) => i.matchedCompany?.id)
        .filter((id): id is string => Boolean(id));

      onImportSuccess?.(importedCompanyIds, data);

      toast({
        title: 'Invoice Templates Imported',
        description: data.message,
      });
    } catch (err: any) {
      console.error('[BulkImportInvoiceTemplates] Import error:', err);
      setErrorBannerMessage(err?.message || 'An error occurred while importing templates.');
      toast({
        variant: 'destructive',
        title: 'Template Import Failed',
        description: err?.message || 'Could not import customer invoice templates.',
      });
      setTimeout(() => errorSummaryRef.current?.focus(), 50);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setSelectedFileName('');
    setPreviewItems([]);
    setImportResult(null);
    setErrorBannerMessage(null);
  };

  if (!isAuthorized) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 flex items-center gap-2.5"
      >
        <XCircle className="h-4 w-4 text-rose-600 shrink-0" aria-hidden="true" />
        <span>
          Access Restricted: Only <strong>Admins</strong>, <strong>SuperAdmins</strong>, and{' '}
          <strong>Finance Managers</strong> can bulk import customer invoicing templates.
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action & Sample Download Bar */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className="bg-[#095c7b] text-white text-[10px] font-bold">
              Multi-Line CSV Grouping
            </Badge>
            <Badge
              variant="outline"
              className="border-emerald-300 bg-emerald-50 text-emerald-800 text-[10px] font-semibold"
            >
              <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
              Admin / SuperAdmin / Finance Manager Only
            </Badge>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
            Upload a CSV to create or update default customer invoicing templates in bulk. Multiple
            rows with the same <strong>Customer ID</strong> are automatically grouped into a single
            template&apos;s line items.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={downloadSampleCSV}
            className="h-8 text-xs font-semibold bg-white border-slate-300 text-slate-800 hover:bg-slate-100"
          >
            <Download className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" aria-hidden="true" />
            Download Sample CSV
          </Button>

          {companies.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportPreFilledCustomersCsv}
              className="h-8 text-xs font-semibold bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50"
              title="Export currently loaded customers and their services into a ready-to-edit CSV template"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" aria-hidden="true" />
              Export Pre-filled Customers ({companies.length.toLocaleString()})
            </Button>
          )}
        </div>
      </div>

      {/* Reference Guide for CSV Columns & Service Codes */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
        <div className="flex items-center gap-1.5 font-bold text-slate-800">
          <HelpCircle className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
          <span>CSV Format &amp; Required Columns Reference</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px] text-slate-600">
          <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
            <p className="font-bold text-slate-800 mb-1">1. Required Columns</p>
            <p className="leading-relaxed">
              <code className="font-mono bg-white px-1 py-0.5 rounded border text-[#095c7b]">
                Customer ID
              </code>{' '}
              (NetSuite ID, Entity ID, or Firebase ID; or{' '}
              <code className="font-mono bg-white px-1 py-0.5 rounded border">Company Name</code>) +{' '}
              <code className="font-mono bg-white px-1 py-0.5 rounded border text-[#095c7b]">
                Service Code
              </code>{' '}
              (or <code className="font-mono bg-white px-1 py-0.5 rounded border">Item Name</code>).
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
            <p className="font-bold text-slate-800 mb-1">2. Line Item Columns (Optional)</p>
            <p className="leading-relaxed">
              <code className="font-mono bg-white px-1 rounded border text-[#095c7b]">Description</code>{' '}
              (or <code className="font-mono bg-white px-1 rounded border">Item Details</code>) for
              per-line service description/memo,{' '}
              <code className="font-mono bg-white px-1 rounded border">Item Type</code> (
              <code className="font-mono">service</code> / <code className="font-mono">extra</code>),{' '}
              <code className="font-mono bg-white px-1 rounded border">Rate</code>,{' '}
              <code className="font-mono bg-white px-1 rounded border">Quantity</code>,{' '}
              <code className="font-mono bg-white px-1 rounded border">GST Applicable</code> (Yes/No).
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
            <p className="font-bold text-slate-800 mb-1">
              3. Frequency (Exact Days or Count)
            </p>
            <p className="leading-relaxed">
              Enter exact days (<code className="font-mono bg-white px-1 rounded border">Mon,Wed,Fri</code>)
              {' '}<strong>OR</strong> weekly count:{' '}
              <code className="font-mono bg-white px-1 rounded border text-[#095c7b]">1</code>..
              <code className="font-mono bg-white px-1 rounded border text-[#095c7b]">5</code>,{' '}
              <code className="font-mono bg-white px-1 rounded border">Daily</code>, or{' '}
              <code className="font-mono bg-white px-1 rounded border">Adhoc</code>.{' '}
              <span className="text-emerald-800 font-semibold">
                Existing customer days are preserved.
              </span>
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-2.5 border border-slate-100">
            <p className="font-bold text-slate-800 mb-1">4. Template Header Columns (Optional)</p>
            <p className="leading-relaxed">
              <code className="font-mono bg-white px-1 rounded border">Invoice Type</code> (Service,
              MP Products, Adhoc),{' '}
              <code className="font-mono bg-white px-1 rounded border">Include Admin Fee</code> (Yes/No),{' '}
              <code className="font-mono bg-white px-1 rounded border">Include Fuel Surcharge</code>{' '}
              (Yes/No). Common codes:{' '}
              <code className="font-mono bg-white px-1 rounded border">AMPO</code>,{' '}
              <code className="font-mono bg-white px-1 rounded border">PMPO</code>,{' '}
              <code className="font-mono bg-white px-1 rounded border">DX Service</code>,{' '}
              <code className="font-mono bg-white px-1 rounded border">CB</code>.
            </p>
          </div>
        </div>
      </div>

      {/* Accessible Focusable Error Alert if parsing or submission fails */}
      {errorBannerMessage && (
        <div
          ref={errorSummaryRef}
          role="alert"
          tabIndex={-1}
          aria-labelledby="template-import-error-heading"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-rose-950 shadow-xs focus:outline-hidden focus:ring-2 focus:ring-rose-500"
        >
          <div className="flex items-start gap-2.5">
            <XCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h4 id="template-import-error-heading" className="text-xs font-bold">
                There was a problem with the CSV import
              </h4>
              <p className="text-xs text-rose-800">{errorBannerMessage}</p>
            </div>
          </div>
        </div>
      )}

      {/* Upload Dropzone & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border-2 border-dashed border-slate-300 bg-white p-5 hover:border-[#095c7b]/50 transition-colors">
        <div className="flex items-center gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <label
              htmlFor="invoice-template-csv-upload"
              className="text-sm font-bold text-slate-900 cursor-pointer hover:text-[#095c7b]"
            >
              {selectedFileName ? `Selected: ${selectedFileName}` : 'Upload Customer Templates CSV'}
            </label>
            <p className="text-xs text-slate-500 mt-0.5">
              Select a <code className="font-mono">.csv</code> file to preview and validate before
              saving to Firestore.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            id="invoice-template-csv-upload"
            type="file"
            accept=".csv"
            onChange={handleFileInputChange}
            disabled={isParsing || isSubmitting}
            className="sr-only"
          />

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Mode:</span>
            <Select
              value={importMode}
              onValueChange={(v: 'replace' | 'merge') => setImportMode(v)}
              disabled={isSubmitting}
            >
              <SelectTrigger
                className="h-8 w-[210px] text-xs bg-white"
                aria-label="Template Import Mode"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="replace" className="text-xs">
                  Replace existing template lines
                </SelectItem>
                <SelectItem value="merge" className="text-xs">
                  Merge / append with existing
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isParsing || isSubmitting}
            className="bg-[#095c7b] hover:bg-[#074861] text-white font-bold text-xs h-8 px-3.5"
          >
            {isParsing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" aria-hidden="true" />
                Parsing CSV...
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                {selectedFileName ? 'Choose Another CSV' : 'Select CSV File'}
              </>
            )}
          </Button>

          {(previewItems.length > 0 || importResult) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
              disabled={isSubmitting}
              className="h-8 text-xs text-slate-600 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Dry-Run Preview & Validation Table */}
      {previewItems.length > 0 && !importResult && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-slate-900">
                  Dry-Run Validation Preview ({previewStats.validCustomersCount} Customer Templates)
                </h3>
                <Badge className="bg-emerald-100 text-emerald-800 border-0 text-[10px] font-bold">
                  {previewStats.creatingNew} New
                </Badge>
                <Badge className="bg-sky-100 text-sky-800 border-0 text-[10px] font-bold">
                  {previewStats.updatingExisting} Updating Existing
                </Badge>
                <Badge variant="outline" className="text-[10px] font-semibold">
                  {previewStats.totalLines} Total Line Items
                </Badge>
                {previewStats.withWarnings > 0 && (
                  <Badge className="bg-amber-100 text-amber-800 border-0 text-[10px] font-bold">
                    {previewStats.withWarnings} with Warnings
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Review the resolved customer templates and service lines below before committing to
                Firestore.
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={handleExecuteImport}
              disabled={isSubmitting || previewStats.validCustomersCount === 0}
              className="bg-[#eaf143] hover:bg-[#dce336] text-[#095c7b] font-extrabold text-xs h-9 px-4 shadow-sm shrink-0"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1.5 animate-spin" aria-hidden="true" />
                  Importing {previewStats.validCustomersCount} Templates...
                </>
              ) : (
                <>
                  <Bookmark className="h-4 w-4 mr-1.5 fill-[#095c7b]" aria-hidden="true" />
                  Confirm &amp; Import {previewStats.validCustomersCount} Templates
                </>
              )}
            </Button>
          </div>

          <div className="max-h-[380px] overflow-y-auto rounded-lg border border-slate-200">
            <Table>
              <TableHeader className="bg-slate-50 sticky top-0 z-10">
                <TableRow>
                  <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                    Customer
                  </TableHead>
                  <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                    Territory
                  </TableHead>
                  <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                    Status
                  </TableHead>
                  <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                    Resolved Template Lines
                  </TableHead>
                  <TableHead className="text-[11px] font-bold uppercase text-slate-600">
                    Header Fees
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {previewItems.map((item) => (
                  <TableRow key={item.key} className="align-top">
                    <TableCell className="py-2.5">
                      <div className="font-bold text-xs text-slate-900">
                        {item.resolvedCompanyName}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        ID: {item.resolvedCustomerId}
                      </div>
                    </TableCell>
                    <TableCell className="py-2.5 text-xs text-slate-700">
                      {item.franchiseeName}
                    </TableCell>
                    <TableCell className="py-2.5">
                      {item.matchedCompany ? (
                        <div className="flex flex-col gap-1">
                          <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-0 text-[10px] w-fit">
                            Matched
                          </Badge>
                          <span className="text-[10px] text-slate-500">
                            {item.hasExistingTemplate ? 'Updates Template' : 'New Template'}
                          </span>
                        </div>
                      ) : (
                        <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-0 text-[10px] w-fit">
                          Server Lookup
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {item.lines.map((line, lIdx) => (
                          <div
                            key={lIdx}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
                          >
                            <span className="font-bold text-[#095c7b]">
                              {line.resolvedItemCode}
                            </span>
                            <span className="text-slate-600 font-mono">
                              ${line.rate.toFixed(2)}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              ({line.isAutoCalculated ? line.frequency : `Qty ${line.qty} • Adhoc`})
                            </span>
                            {line.preservedExistingDays && (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1 py-0 border-emerald-300 bg-emerald-50 text-emerald-800"
                                title="Customer already had days selected; existing days preserved"
                              >
                                Existing Days Kept
                              </Badge>
                            )}
                            {line.gstApplicable === 'No' && (
                              <Badge
                                variant="outline"
                                className="text-[9px] px-1 py-0 border-amber-300 text-amber-800"
                              >
                                GST Free
                              </Badge>
                            )}
                            {line.itemDetails && (
                              <span
                                className="text-[10px] text-slate-600 italic truncate max-w-[200px]"
                                title={line.itemDetails}
                              >
                                — {line.itemDetails}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                      {item.warnings.length > 0 && (
                        <div className="mt-1.5 space-y-0.5">
                          {item.warnings.map((w, wIdx) => (
                            <p
                              key={wIdx}
                              className="text-[11px] text-amber-700 flex items-center gap-1"
                            >
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {w}
                            </p>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="py-2.5 text-[11px] text-slate-600">
                      <div>
                        Admin Fee:{' '}
                        <strong className="text-slate-800">
                          {item.includeAdminFee ? '$9.00' : 'Excluded'}
                        </strong>
                      </div>
                      <div>
                        Fuel Surcharge:{' '}
                        <strong className="text-slate-800">
                          {item.includeFuelSurcharge ? 'Included' : 'Excluded'}
                        </strong>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Post-Import Summary Banner */}
      {importResult && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
              <h3 className="font-bold text-sm text-emerald-950">{importResult.message}</h3>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReset}
              className="h-8 text-xs bg-white border-emerald-300 text-emerald-900 hover:bg-emerald-100"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
              Import Another CSV
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-white rounded-lg border border-slate-200">
              <div className="text-[11px] text-slate-500 uppercase font-bold">
                Processed Customers
              </div>
              <div className="text-xl font-extrabold text-slate-900 mt-0.5">
                {importResult.totalCustomersProcessed}
              </div>
            </div>
            <div className="p-3 bg-white rounded-lg border border-emerald-200">
              <div className="text-[11px] text-emerald-700 uppercase font-bold">
                New Templates Created
              </div>
              <div className="text-xl font-extrabold text-emerald-700 mt-0.5">
                {importResult.createdCount}
              </div>
            </div>
            <div className="p-3 bg-white rounded-lg border border-sky-200">
              <div className="text-[11px] text-sky-700 uppercase font-bold">
                Existing Templates Updated
              </div>
              <div className="text-xl font-extrabold text-sky-700 mt-0.5">
                {importResult.updatedCount}
              </div>
            </div>
            <div className="p-3 bg-white rounded-lg border border-amber-200">
              <div className="text-[11px] text-amber-700 uppercase font-bold">
                Skipped Customers
              </div>
              <div className="text-xl font-extrabold text-amber-700 mt-0.5">
                {importResult.skipped.length}
              </div>
            </div>
          </div>

          {importResult.skipped.length > 0 && (
            <div className="space-y-2 border-t border-emerald-200/80 pt-3">
              <div className="flex items-center gap-1.5 text-amber-800 font-bold text-xs">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span>Skipped Customer Records ({importResult.skipped.length})</span>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-amber-200 bg-white divide-y text-xs">
                {importResult.skipped.map((sk, idx) => (
                  <div key={idx} className="p-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-bold text-slate-900">{sk.customerIdentifier}</span>
                      {sk.companyName && (
                        <span className="ml-2 text-slate-600">({sk.companyName})</span>
                      )}
                    </div>
                    <span className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                      {sk.reason}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <ImportHistoryCard
        importType="invoice_templates"
        activeBatchId={lastBatchId}
        refreshTrigger={historyRefresh}
        itemLabel="invoice templates"
        compact
      />
    </div>
  );
}

export interface ImportInvoiceTemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies?: Lead[];
  onImportSuccess?: (importedCompanyIds: string[], result: BulkTemplateImportResult) => void;
}

export function ImportInvoiceTemplatesDialog({
  open,
  onOpenChange,
  companies = [],
  onImportSuccess,
}: ImportInvoiceTemplatesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-[#095c7b] text-white flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4 text-[#eaf143]" aria-hidden="true" />
            </div>
            <div>
              <DialogTitle className="text-lg font-extrabold text-slate-900">
                Bulk Import Customer Invoicing Templates (CSV)
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Create or update default customer invoicing templates across signed accounts.
                Restricted to Admins, SuperAdmins, and Finance Managers.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <BulkImportInvoiceTemplates
          companies={companies}
          onImportSuccess={onImportSuccess}
        />

        <DialogFooter className="border-t border-slate-100 pt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="text-xs"
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

