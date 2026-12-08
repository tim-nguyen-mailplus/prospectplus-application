'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import {
  STANDARD_NETSUITE_SERVICES,
  resolveServiceCatalogItem,
  ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import { normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import type { CustomerInvoiceTemplate, InvoiceTemplateLine } from '@/lib/types';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { cn } from '@/lib/utils';
import {
  Plus,
  Trash2,
  Loader2,
  Bookmark,
  AlertCircle,
  Search,
  Check,
  ChevronsUpDown,
  X,
} from 'lucide-react';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
const INVOICE_TYPES = ['Service', 'MP Products', 'Product', 'Adhoc', 'Consumables'];

export interface TemplateCompanyOption {
  id: string;
  companyName: string;
  entityId?: string;
  prospectPlusId?: string;
  internalId?: string;
  customerId?: string;
  franchisee?: string;
  status?: string;
  services?: any[];
  accountAdminFee?: string;
  accountAdminFeeNotApplicable?: string;
  serviceFuelSurcharge?: string;
  hasInvoiceTemplate?: boolean;
}

export interface InvoiceTemplateEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  initialTemplate?: CustomerInvoiceTemplate | null;
  fixedCompany?: TemplateCompanyOption | null;
  companies?: TemplateCompanyOption[];
  existingTemplateCompanyIds?: Set<string>;
  onSaved?: (savedTemplate: CustomerInvoiceTemplate) => void;
}

interface CatalogPickerOption {
  key: string;
  itemId: string;
  code: string;
  name: string;
  defaultRate: number;
  itemType: 'service' | 'extra';
  category: string;
}

interface ServiceCatalogPickerProps {
  valueKey: string;
  fallbackName: string;
  fallbackCode?: string;
  fallbackType: 'service' | 'extra';
  options: CatalogPickerOption[];
  onSelect: (key: string) => void;
}

function ServiceCatalogPicker({
  valueKey,
  fallbackName,
  fallbackCode,
  fallbackType,
  options,
  onSelect,
}: ServiceCatalogPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'service' | 'extra'>('all');

  const selected = useMemo(
    () => options.find((o) => o.key === valueKey) || null,
    [options, valueKey]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return options.filter((o) => {
      if (typeFilter !== 'all' && o.itemType !== typeFilter) return false;
      if (!q) return true;
      return (
        o.name.toLowerCase().includes(q) ||
        o.code.toLowerCase().includes(q) ||
        o.itemId.toLowerCase().includes(q) ||
        o.category.toLowerCase().includes(q)
      );
    });
  }, [options, search, typeFilter]);

  const displayName = selected?.name || fallbackName || fallbackCode || 'Select service or extra...';
  const displayCode = selected?.code || fallbackCode;
  const displayType = selected?.itemType || fallbackType;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch('');
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 text-left text-xs transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1 cursor-pointer'
          )}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="font-semibold text-slate-900 truncate">
              {displayName}
            </span>
            {displayCode && displayCode !== displayName && (
              <span className="text-[11px] text-slate-500 font-mono shrink-0">
                ({displayCode})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={cn(
                'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold',
                displayType === 'extra'
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20'
              )}
            >
              {displayType === 'extra' ? 'Extra' : 'Service'}
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 text-slate-400" />
          </div>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[min(92vw,480px)] p-0 bg-white border border-slate-200 rounded-xl shadow-xl z-[130] overflow-hidden"
      >
        {/* Single clean search input */}
        <div className="p-2.5 border-b border-slate-100 bg-slate-50/80 space-y-2">
          <div className="relative flex items-center">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by service name, code, or NetSuite ID..."
              autoFocus
              className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#095c7b]/30 focus:border-[#095c7b]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 text-slate-400 hover:text-slate-600"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: 'All Items' },
                { id: 'service', label: 'Services' },
                { id: 'extra', label: 'Extras' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer',
                  typeFilter === tab.id
                    ? 'bg-[#095c7b] text-white'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                )}
              >
                {tab.label}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-slate-400 tabular-nums">
              {filtered.length} item{filtered.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* Spacious two-line option list */}
        <div
          className="max-h-[300px] overflow-y-auto divide-y divide-slate-100"
          onWheel={(e) => e.stopPropagation()}
        >
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No matching services or extras found.
            </div>
          ) : (
            filtered.map((opt) => {
              const isSelected = opt.key === valueKey;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    onSelect(opt.key);
                    setOpen(false);
                    setSearch('');
                  }}
                  className={cn(
                    'w-full px-3 py-2.5 text-left flex items-start justify-between gap-3 transition-colors cursor-pointer',
                    isSelected
                      ? 'bg-[#095c7b]/8 hover:bg-[#095c7b]/12'
                      : 'hover:bg-slate-50'
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                      )}
                      <span
                        className={cn(
                          'text-xs font-semibold leading-snug',
                          isSelected ? 'text-[#095c7b]' : 'text-slate-900'
                        )}
                      >
                        {opt.name}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums pl-0">
                      {opt.code && opt.code !== opt.name && (
                        <span>
                          Code: <strong className="font-medium text-slate-700">{opt.code}</strong>
                        </span>
                      )}
                      <span>NetSuite ID: {opt.itemId}</span>
                      <span>Default: ${opt.defaultRate.toFixed(2)}</span>
                    </div>
                  </div>

                  <span
                    className={cn(
                      'inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold shrink-0 mt-0.5',
                      opt.itemType === 'extra'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-sky-50 text-[#095c7b] border border-sky-200'
                    )}
                  >
                    {opt.itemType === 'extra' ? 'Extra' : 'Service'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function createEmptyLine(index: number, defaultItem?: ServiceCatalogItem): InvoiceTemplateLine {
  const item = defaultItem || STANDARD_NETSUITE_SERVICES[0];
  const itemType = item?.itemType === 'extra' ? 'extra' : 'service';
  const freq = itemType === 'extra' ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri';
  const isAuto = itemType === 'service';
  const rate = Number(item?.defaultRate ?? 0);
  const qty = isAuto ? 20 : 1;
  return {
    id: `line-tmpl-${Date.now()}-${index}`,
    itemId: String(item?.netsuiteItemId || item?.itemId || '509'),
    itemName: String(item?.netsuiteItemName || item?.itemName || 'Service'),
    itemCode: String(item?.code || item?.itemName || 'Service'),
    displayName: String(item?.netsuiteItemName || item?.itemName || 'Service'),
    itemType,
    isFixedRate: Boolean(item?.isFixedRate),
    frequency: freq,
    rateType: 'per_service',
    qty,
    rate,
    amount: Number((qty * rate).toFixed(2)),
    itemDetails: '',
    isAutoCalculated: isAuto,
    gstApplicable: item?.gstApplicable === 'No' ? 'No' : 'Yes',
  };
}

export function InvoiceTemplateEditorDialog({
  open,
  onOpenChange,
  mode,
  initialTemplate,
  fixedCompany,
  companies = [],
  existingTemplateCompanyIds,
  onSaved,
}: InvoiceTemplateEditorDialogProps) {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [catalogItems, setCatalogItems] = useState<ServiceCatalogItem[]>(STANDARD_NETSUITE_SERVICES);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [invoiceType, setInvoiceType] = useState<string>('Service');
  const [location, setLocation] = useState<string>('');
  const [department, setDepartment] = useState<string>('Operations: Service');
  const [includeAdminFee, setIncludeAdminFee] = useState<boolean>(true);
  const [includeFuelSurcharge, setIncludeFuelSurcharge] = useState<boolean>(true);
  const [lines, setLines] = useState<InvoiceTemplateLine[]>([]);
  const [saving, setSaving] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Load Firestore services catalog
  useEffect(() => {
    let active = true;
    async function loadServices() {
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
        console.warn('[InvoiceTemplateEditorDialog] Using fallback standard services:', err);
      }
    }
    if (open) {
      loadServices();
    }
    return () => {
      active = false;
    };
  }, [open]);

  const activeCompany: TemplateCompanyOption | null = useMemo(() => {
    if (fixedCompany) return fixedCompany;
    if (!selectedCompanyId) return null;
    return companies.find((c) => c.id === selectedCompanyId) || null;
  }, [fixedCompany, selectedCompanyId, companies]);

  const buildStarterLinesForCompany = (comp: TemplateCompanyOption): InvoiceTemplateLine[] => {
    const svcList = Array.isArray(comp.services) ? comp.services : [];
    if (svcList.length === 0) {
      return [createEmptyLine(0, catalogItems[0])];
    }

    return svcList.map((svc, idx) => {
      const matched = resolveServiceCatalogItem(
        {
          code: svc.code || svc.name,
          itemName: svc.name,
          itemId: svc.id,
          rate: svc.rate ?? svc.price,
        },
        catalogItems
      );
      const normDays = normalizeFrequencyDays(svc.frequency);
      const isAdhoc = normDays === 'Adhoc' || (Array.isArray(normDays) && normDays.length === 0);
      const freqStr = isAdhoc ? 'Adhoc' : (normDays as string[]).join(',');
      const rateType = svc.rateType === 'monthly' ? 'monthly' : 'per_service';
      const isAuto = !isAdhoc && rateType !== 'monthly';
      const rate = Number(svc.rate ?? svc.price ?? matched?.defaultRate ?? 0);
      const qty = Number(svc.quantity ?? (isAuto ? 20 : 1));

      return {
        id: `line-tmpl-${idx}-${matched?.itemId || svc.id || idx}`,
        itemId: String(matched?.netsuiteItemId || matched?.itemId || svc.id || '509'),
        itemName: String(matched?.netsuiteItemName || matched?.itemName || svc.name || 'Service'),
        itemCode: String(matched?.code || svc.code || svc.name || 'Service'),
        displayName: String(matched?.netsuiteItemName || matched?.itemName || svc.name || 'Service'),
        itemType: matched?.itemType === 'extra' ? 'extra' : 'service',
        isFixedRate: Boolean(matched?.isFixedRate),
        frequency: freqStr,
        rateType,
        qty,
        rate,
        amount: Number((qty * rate).toFixed(2)),
        itemDetails: String(svc.description || svc.itemDetails || '').trim(),
        isAutoCalculated: isAuto,
        gstApplicable: matched?.gstApplicable === 'No' ? 'No' : 'Yes',
      };
    });
  };

  // Initialize form state when dialog opens
  useEffect(() => {
    if (!open) return;
    setFormError(null);

    if (mode === 'edit' && initialTemplate) {
      setSelectedCompanyId(initialTemplate.companyId);
      setInvoiceType(initialTemplate.invoiceType || 'Service');
      setLocation(initialTemplate.location || fixedCompany?.franchisee || '');
      setDepartment(initialTemplate.department || 'Operations: Service');
      setIncludeAdminFee(Boolean(initialTemplate.includeAdminFee));
      setIncludeFuelSurcharge(
        initialTemplate.includeFuelSurcharge !== undefined
          ? Boolean(initialTemplate.includeFuelSurcharge)
          : true
      );
      const mappedLines = Array.isArray(initialTemplate.lines)
        ? initialTemplate.lines.map((l, idx) => ({
            ...l,
            id: l.id || `line-tmpl-${idx}-${l.itemId || idx}`,
            itemDetails: l.itemDetails || '',
            gstApplicable: (l.gstApplicable === 'No' || l.gstApplicable === false ? 'No' : 'Yes') as 'Yes' | 'No',
          }))
        : [];
      setLines(mappedLines.length > 0 ? mappedLines : [createEmptyLine(0, catalogItems[0])]);
    } else if (fixedCompany) {
      setSelectedCompanyId(fixedCompany.id);
      setInvoiceType('Service');
      setLocation(fixedCompany.franchisee || '');
      setDepartment('Operations: Service');
      const adminDisabled =
        String(fixedCompany.companyName || '').trim().toUpperCase().startsWith('SC -') ||
        String(fixedCompany.accountAdminFeeNotApplicable || '').toLowerCase() === 'yes' ||
        String(fixedCompany.accountAdminFee || '').toLowerCase() === 'no';
      setIncludeAdminFee(!adminDisabled);
      setIncludeFuelSurcharge(
        String(fixedCompany.serviceFuelSurcharge || '').toLowerCase() !== 'no'
      );
      setLines(buildStarterLinesForCompany(fixedCompany));
    } else {
      setSelectedCompanyId('');
      setInvoiceType('Service');
      setLocation('');
      setDepartment('Operations: Service');
      setIncludeAdminFee(true);
      setIncludeFuelSurcharge(true);
      setLines([createEmptyLine(0, catalogItems[0])]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, initialTemplate?.companyId, fixedCompany?.id]);

  const handleSelectCustomer = (companyId: string) => {
    setSelectedCompanyId(companyId);
    setFormError(null);
    const comp = companies.find((c) => c.id === companyId);
    if (!comp) return;

    setLocation(comp.franchisee || '');
    const adminDisabled =
      String(comp.companyName || '').trim().toUpperCase().startsWith('SC -') ||
      String(comp.accountAdminFeeNotApplicable || '').toLowerCase() === 'yes' ||
      String(comp.accountAdminFee || '').toLowerCase() === 'no';
    setIncludeAdminFee(!adminDisabled);
    setIncludeFuelSurcharge(
      String(comp.serviceFuelSurcharge || '').toLowerCase() !== 'no'
    );
    setLines(buildStarterLinesForCompany(comp));
  };

  const companyOptions = useMemo(() => {
    return companies.map((c) => {
      const idBadge = c.entityId || c.internalId || '';
      const hasTmpl = existingTemplateCompanyIds?.has(c.id) || c.hasInvoiceTemplate;
      return {
        value: c.id,
        label: c.companyName || 'Unnamed Customer',
        sublabel: [idBadge ? `ID: ${idBadge}` : '', c.franchisee || '']
          .filter(Boolean)
          .join(' • '),
        badge: hasTmpl ? 'Has Template' : undefined,
      };
    });
  }, [companies, existingTemplateCompanyIds]);

  const catalogOptions = useMemo<CatalogPickerOption[]>(() => {
    const seen = new Set<string>();
    const opts: CatalogPickerOption[] = [];
    for (const item of catalogItems) {
      const key = `${item.itemId}::${item.code || item.itemName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      opts.push({
        key,
        itemId: String(item.netsuiteItemId || item.itemId),
        code: String(item.code || ''),
        name: String(item.netsuiteItemName || item.itemName || item.code || 'Service'),
        defaultRate: Number(item.defaultRate || 0),
        itemType: item.itemType === 'extra' ? 'extra' : 'service',
        category: String(item.category || (item.itemType === 'extra' ? 'Extras' : 'Services')),
      });
    }
    return opts;
  }, [catalogItems]);

  const getCatalogKeyForLine = (line: InvoiceTemplateLine): string => {
    const match = catalogItems.find(
      (c) =>
        (c.itemId === line.itemId &&
          (c.code === line.itemCode || c.itemName === line.itemName)) ||
        c.itemId === line.itemId ||
        (line.itemCode && c.code?.toLowerCase() === line.itemCode.toLowerCase())
    );
    if (match) {
      return `${match.itemId}::${match.code || match.itemName}`;
    }
    return `${line.itemId}::${line.itemCode || line.itemName}`;
  };

  const handleChangeLineCatalog = (lineId: string, catalogKey: string) => {
    const matched = catalogItems.find(
      (c) => `${c.itemId}::${c.code || c.itemName}` === catalogKey
    );
    if (!matched) return;
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const itemType = matched.itemType === 'extra' ? 'extra' : 'service';
        const nextFreq =
          itemType === 'extra'
            ? 'Adhoc'
            : l.frequency === 'Adhoc'
              ? 'Mon,Tue,Wed,Thu,Fri'
              : l.frequency;
        const isAuto = nextFreq !== 'Adhoc' && l.rateType !== 'monthly';
        const nextRate = Number(matched.defaultRate || l.rate || 0);
        const nextQty = itemType === 'extra' ? 1 : l.qty || (isAuto ? 20 : 1);
        return {
          ...l,
          itemId: String(matched.netsuiteItemId || matched.itemId),
          itemName: String(matched.netsuiteItemName || matched.itemName),
          itemCode: String(matched.code || matched.itemName),
          displayName: String(matched.netsuiteItemName || matched.itemName),
          itemType,
          isFixedRate: Boolean(matched.isFixedRate),
          frequency: nextFreq,
          isAutoCalculated: isAuto,
          rate: nextRate,
          qty: nextQty,
          amount: Number((nextQty * nextRate).toFixed(2)),
          gstApplicable: matched.gstApplicable === 'No' ? 'No' : 'Yes',
        };
      })
    );
  };

  const handleToggleDay = (lineId: string, day: string) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const currentDays =
          l.frequency && l.frequency !== 'Adhoc'
            ? l.frequency
                .split(',')
                .map((d) => d.trim())
                .filter(Boolean)
            : [];
        const exists = currentDays.includes(day);
        const nextDays = exists
          ? currentDays.filter((d) => d !== day)
          : WEEKDAYS.filter((w) => currentDays.includes(w) || w === day);
        const nextFreq = nextDays.length > 0 ? nextDays.join(',') : 'Adhoc';
        const isAuto = nextFreq !== 'Adhoc' && l.rateType !== 'monthly';
        return {
          ...l,
          frequency: nextFreq,
          isAutoCalculated: isAuto,
        };
      })
    );
  };

  const handleSetAdhoc = (lineId: string, adhoc: boolean) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const nextFreq = adhoc ? 'Adhoc' : 'Mon,Tue,Wed,Thu,Fri';
        const isAuto = !adhoc && l.rateType !== 'monthly';
        return {
          ...l,
          frequency: nextFreq,
          isAutoCalculated: isAuto,
        };
      })
    );
  };

  const updateLineField = <K extends keyof InvoiceTemplateLine>(
    lineId: string,
    field: K,
    value: InvoiceTemplateLine[K]
  ) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== lineId) return l;
        const updated = { ...l, [field]: value };
        if (field === 'rate' || field === 'qty') {
          const r = Number(updated.rate || 0);
          const q = Number(updated.qty || 0);
          updated.amount = Number((r * q).toFixed(2));
        }
        if (field === 'rateType') {
          updated.isAutoCalculated =
            updated.frequency !== 'Adhoc' && value !== 'monthly';
        }
        return updated;
      })
    );
  };

  const handleAddLine = () => {
    setLines((prev) => [...prev, createEmptyLine(prev.length, catalogItems[0])]);
  };

  const handleRemoveLine = (lineId: string) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
  };

  const handleSave = async () => {
    setFormError(null);
    const targetCompanyId = fixedCompany?.id || selectedCompanyId || initialTemplate?.companyId;
    if (!targetCompanyId) {
      setFormError('Please select a customer for this invoice template.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Please add at least one service or extra line item.');
      return;
    }

    setSaving(true);
    try {
      const companyName =
        activeCompany?.companyName || initialTemplate?.companyName || 'Customer';
      const customerId =
        activeCompany?.entityId ||
        activeCompany?.prospectPlusId ||
        activeCompany?.internalId ||
        initialTemplate?.customerId ||
        targetCompanyId;

      const payload = {
        customerId,
        companyName,
        invoiceType,
        location: location.trim(),
        department: department.trim() || 'Operations: Service',
        includeAdminFee,
        adminFeeQty: 1,
        adminFeeRate: 9.0,
        includeFuelSurcharge,
        lines: lines.map((l) => ({
          ...l,
          rate: Number(Number(l.rate || 0).toFixed(2)),
          qty: Number(l.qty || 0),
          amount: Number((Number(l.rate || 0) * Number(l.qty || 0)).toFixed(2)),
          itemDetails: String(l.itemDetails || '').trim(),
        })),
        requestorUid: user?.uid || '',
        requestorName: userProfile?.displayName || userProfile?.name || 'Administrator',
        requestorEmail: user?.email || userProfile?.email || '',
        requestorRole: userProfile?.activeRole || userProfile?.role || 'Admin',
      };

      const res = await fetch(
        `/api/companies/${encodeURIComponent(targetCompanyId)}/invoice-template`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save invoice template.');
      }

      toast({
        title: mode === 'edit' ? 'Invoice Template Updated' : 'Invoice Template Created',
        description: `Saved template for ${companyName} (${lines.length} line item${lines.length === 1 ? '' : 's'}). It will automatically load when creating invoices.`,
        className: 'bg-teal-700 text-white font-medium',
      });

      onSaved?.(data.template);
      onOpenChange(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save invoice template.');
    } finally {
      setSaving(false);
    }
  };

  const isExistingOverride =
    mode === 'create' &&
    !fixedCompany &&
    Boolean(selectedCompanyId) &&
    Boolean(
      existingTemplateCompanyIds?.has(selectedCompanyId) ||
        activeCompany?.hasInvoiceTemplate
    );

  const estimatedSubtotal = useMemo(() => {
    const linesTotal = lines.reduce(
      (sum, l) => sum + Number(l.rate || 0) * Number(l.qty || 0),
      0
    );
    return linesTotal + (includeAdminFee ? 9.0 : 0);
  }, [lines, includeAdminFee]);

  const customerTitle =
    activeCompany?.companyName || initialTemplate?.companyName || '';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl max-h-[92vh] p-0 gap-0 flex flex-col bg-white overflow-hidden">
        {/* Crisp Header */}
        <DialogHeader className="px-6 py-4 border-b border-slate-200 bg-white space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div className="space-y-1">
              <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <span className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] inline-flex items-center justify-center shrink-0">
                  <Bookmark className="h-4 w-4" />
                </span>
                <span>
                  {mode === 'edit'
                    ? `Edit Invoice Template`
                    : 'Create Customer Invoice Template'}
                </span>
                {customerTitle && (
                  <span className="text-[#095c7b] font-semibold">
                    — {customerTitle}
                  </span>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500">
                Configure default services, per-line descriptions, schedules, rates, and fee rules that auto-load on Customer Invoicing.
              </DialogDescription>
            </div>

            <div className="flex items-center gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 tabular-nums">
              <span className="text-slate-500">
                <strong className="text-slate-900">{lines.length}</strong> line{lines.length === 1 ? '' : 's'}
              </span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-500">
                Est. Ex-GST:{' '}
                <strong className="text-[#095c7b] font-bold">
                  ${estimatedSubtotal.toFixed(2)}
                </strong>
              </span>
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 bg-slate-50/50">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}

          {/* Customer Selector (when creating from global page) */}
          {mode === 'create' && !fixedCompany && (
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-1.5">
              <Label className="text-xs font-semibold text-slate-800">
                Customer <span className="text-rose-500">*</span>
              </Label>
              <SearchableSelect
                value={selectedCompanyId}
                onValueChange={handleSelectCustomer}
                options={companyOptions}
                placeholder="Search and select a customer..."
                searchPlaceholder="Search by customer name, ID, or franchisee..."
                emptyMessage="No matching customers found."
              />
              {isExistingOverride && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 mt-1">
                  This customer already has a saved invoice template. Saving will replace it with the configuration below.
                </p>
              )}
            </div>
          )}

          {/* Header & Fee Settings */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Invoice Header &amp; Fee Rules
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIncludeAdminFee((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                    includeAdminFee
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  )}
                >
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      includeAdminFee ? 'bg-emerald-500' : 'bg-slate-300'
                    )}
                  />
                  Admin Fee ($9.00): {includeAdminFee ? 'Included' : 'Excluded'}
                </button>

                <button
                  type="button"
                  onClick={() => setIncludeFuelSurcharge((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                    includeFuelSurcharge
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  )}
                >
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      includeFuelSurcharge ? 'bg-emerald-500' : 'bg-slate-300'
                    )}
                  />
                  Fuel Surcharge: {includeFuelSurcharge ? 'Included' : 'Excluded'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Invoice Type</Label>
                <Select value={invoiceType} onValueChange={setInvoiceType}>
                  <SelectTrigger className="h-9 text-xs bg-white border-slate-300">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INVOICE_TYPES.map((t) => (
                      <SelectItem key={t} value={t} className="text-xs">
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">
                  Location (Franchisee)
                </Label>
                <Input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Sydney CBD"
                  className="h-9 text-xs bg-white border-slate-300"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold text-slate-700">Department</Label>
                <Input
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Operations: Service"
                  className="h-9 text-xs bg-white border-slate-300"
                />
              </div>
            </div>
          </div>

          {/* Service & Extra Line Items */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Service &amp; Extra Line Items ({lines.length})
                </h3>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleAddLine}
                className="h-8 text-xs bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 font-semibold"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add Line Item
              </Button>
            </div>

            <div className="space-y-3">
              {lines.map((line, index) => {
                const isAdhoc = line.frequency === 'Adhoc';
                const selectedDays = !isAdhoc
                  ? line.frequency
                      .split(',')
                      .map((d) => d.trim())
                      .filter(Boolean)
                  : [];
                const lineTotal = Number(line.rate || 0) * Number(line.qty || 0);

                return (
                  <div
                    key={line.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs"
                  >
                    {/* Row 1: Line # + Spacious Service Picker + Rate + Qty + GST + Delete */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                      <div className="lg:col-span-6 space-y-1">
                        <div className="flex items-center justify-between">
                          <Label className="text-[11px] font-semibold text-slate-700">
                            Line #{index + 1} — Service / Extra Item
                          </Label>
                        </div>
                        <ServiceCatalogPicker
                          valueKey={getCatalogKeyForLine(line)}
                          fallbackName={line.itemName || line.displayName || ''}
                          fallbackCode={line.itemCode}
                          fallbackType={line.itemType === 'extra' ? 'extra' : 'service'}
                          options={catalogOptions}
                          onSelect={(val) => handleChangeLineCatalog(line.id, val)}
                        />
                      </div>

                      <div className="grid grid-cols-3 lg:col-span-5 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-700">
                            Rate ($)
                          </Label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={line.rate}
                            onChange={(e) =>
                              updateLineField(line.id, 'rate', parseFloat(e.target.value) || 0)
                            }
                            className="h-9 text-xs tabular-nums border-slate-300"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-700">
                            Default Qty
                          </Label>
                          <Input
                            type="number"
                            step="1"
                            min="0"
                            value={line.qty}
                            onChange={(e) =>
                              updateLineField(line.id, 'qty', parseFloat(e.target.value) || 0)
                            }
                            className="h-9 text-xs tabular-nums border-slate-300"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-700">
                            GST
                          </Label>
                          <Select
                            value={line.gstApplicable === 'No' ? 'No' : 'Yes'}
                            onValueChange={(v: 'Yes' | 'No') =>
                              updateLineField(line.id, 'gstApplicable', v)
                            }
                          >
                            <SelectTrigger className="h-9 text-xs bg-white border-slate-300">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Yes" className="text-xs">
                                Yes (10%)
                              </SelectItem>
                              <SelectItem value="No" className="text-xs">
                                GST Free
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="lg:col-span-1 flex items-center justify-end lg:pb-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveLine(line.id)}
                          disabled={lines.length <= 1}
                          className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Remove line item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    {/* Row 2: Description + Frequency Schedule + Line Total */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end pt-2 border-t border-slate-100">
                      <div className="lg:col-span-5 space-y-1">
                        <Label className="text-[11px] font-semibold text-slate-700">
                          Description / Item Details
                        </Label>
                        <Input
                          value={line.itemDetails || ''}
                          onChange={(e) =>
                            updateLineField(line.id, 'itemDetails', e.target.value)
                          }
                          placeholder="Optional description or memo shown on invoice..."
                          className="h-8 text-xs border-slate-300"
                        />
                      </div>

                      <div className="lg:col-span-5 space-y-1">
                        <Label className="text-[11px] font-semibold text-slate-700">
                          Schedule &amp; Billing Basis
                        </Label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {WEEKDAYS.map((day) => {
                            const active = !isAdhoc && selectedDays.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                onClick={() => handleToggleDay(line.id, day)}
                                className={cn(
                                  'px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer',
                                  active
                                    ? 'bg-[#095c7b] text-white border-[#095c7b]'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                )}
                              >
                                {day}
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => handleSetAdhoc(line.id, !isAdhoc)}
                            className={cn(
                              'px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer',
                              isAdhoc
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                            )}
                          >
                            Adhoc
                          </button>

                          <Select
                            value={line.rateType === 'monthly' ? 'monthly' : 'per_service'}
                            onValueChange={(v: 'per_service' | 'monthly') =>
                              updateLineField(line.id, 'rateType', v)
                            }
                          >
                            <SelectTrigger className="h-7 w-[118px] text-[11px] bg-white border-slate-200">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="per_service" className="text-xs">
                                Per Service
                              </SelectItem>
                              <SelectItem value="monthly" className="text-xs">
                                Monthly Flat
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-2 lg:pb-1">
                        <span className="text-[11px] text-slate-400 lg:hidden">Line Total:</span>
                        <Badge
                          variant="outline"
                          className="bg-slate-50 text-slate-800 border-slate-200 font-semibold text-xs tabular-nums px-2.5 py-1"
                        >
                          ${lineTotal.toFixed(2)}
                        </Badge>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Clean Footer */}
        <DialogFooter className="px-6 py-3.5 border-t border-slate-200 bg-white flex flex-row items-center justify-between gap-3 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleAddLine}
            className="text-xs text-[#095c7b] hover:bg-[#095c7b]/5 font-semibold"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Another Line
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="h-9 px-4 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              disabled={saving}
              className="h-9 px-5 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold shadow-sm"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  Saving...
                </>
              ) : mode === 'edit' ? (
                'Save Template Changes'
              ) : (
                'Create Template'
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
