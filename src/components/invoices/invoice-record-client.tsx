'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  History,
  Lock,
  Loader2,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { MAILPLUS_OG_LOGO_DATA_URI } from '@/lib/mailplus-logo-data';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { FranchiseeBillDialog } from '@/components/admin/franchisee-bill-dialog';
import { RaiseCreditMemoDialog } from '@/components/raise-credit-memo-dialog';
import {
  InvoiceActivityPanel,
  type InvoiceActivityEntry,
} from '@/components/invoices/invoice-activity-panel';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { useInvoicePdfPermission } from '@/hooks/use-invoice-pdf-permission';
import { buildDebtInvoicePdfDataUri, printDebtInvoicePdf } from '@/lib/debt-invoice-pdf';
import type { Invoice } from '@/lib/types';
import { isCompanyOwnedFranchisee, type FranchiseeBill } from '@/lib/accounting-types';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  canAccessAccountingAndFinance,
  canEditLockedHeadOfficeInvoice,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { collection, getDocs } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { normalizeServiceDocToCatalogItem } from '@/lib/captured-extras';
import {
  canCreateCustomerInvoice,
  STANDARD_NETSUITE_SERVICES,
  resolveServiceCatalogItem,
  type ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import {
  isHistoricalLockedInvoice,
  resolveInvoiceBillingMonth,
} from '@/lib/customer-invoicing-utils';
import { validateInvoiceLineItemsTotal } from '@/lib/invoice-line-validation';
import {
  getInvoiceLineItems,
  isAccountAdminFeeLineItem,
  isFuelSurchargeLineItem,
  safeFormatDate,
} from '@/lib/utils';
import { addDays, format } from 'date-fns';

interface EditableInvoiceLine {
  id: string;
  itemId: string;
  itemName: string;
  itemCode: string;
  qty: number;
  rate: number;
  previousQty?: number;
  itemDetails: string;
  gstApplicable: 'Yes' | 'No';
  isOriginal: boolean;
}

export interface InvoiceCompanyContext {
  id: string;
  collectionName: 'companies' | 'leads';
  companyName: string;
  abn?: string;
  maapBankAcctNo?: string;
  address?: Record<string, any> | null;
  billingAddress?: Record<string, any> | null;
  postalAddress?: Record<string, any> | null;
  franchisee?: string;
  franchiseeName?: string;
  franchiseeId?: string;
  isCompanyOwned?: boolean;
  customerInvoiceTerms?: string;
}

interface InvoiceRecordClientProps {
  companyId: string;
  invoiceId: string;
  initialInvoice: Invoice;
  company: InvoiceCompanyContext;
  initialActivities: InvoiceActivityEntry[];
  initialCreditMemos?: any[];
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE_MAP: Record<string, string> = {
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  open: 'bg-amber-50 text-amber-800 border-amber-200',
  partial: 'bg-sky-50 text-sky-800 border-sky-200',
  credited: 'bg-teal-50 text-teal-800 border-teal-200',
  overdue: 'bg-rose-50 text-rose-700 border-rose-200',
  voided: 'bg-rose-50 text-rose-700 border-rose-200',
};

const CREDIT_MEMO_ALLOWED_ROLES = new Set([
  'debt management',
  'debt_management',
  'admin',
  'superadmin',
  'super admin',
  'super user',
  'finance',
  'finance manager',
  'finanace manager',
]);

function getStatusBadgeClass(status: string): string {
  const lower = (status || '').toLowerCase();
  for (const [key, cls] of Object.entries(STATUS_BADGE_MAP)) {
    if (lower.includes(key)) return cls;
  }
  return 'bg-slate-50 text-slate-700 border-slate-200';
}

function formatAddressLines(addr: Record<string, any> | null | undefined): string[] {
  if (!addr || typeof addr !== 'object') return [];
  const lines: string[] = [];
  if (addr.poBox) lines.push(`PO Box ${addr.poBox}`);
  const street = addr.street || addr.street1 || '';
  if (street) lines.push(street);
  if (addr.street2) lines.push(addr.street2);
  const city = addr.city || addr.suburb || '';
  const state = addr.state || '';
  const postcode = addr.postcode || addr.postalCode || '';
  const tail = [city, state, postcode].filter(Boolean).join(' ');
  if (tail) lines.push(tail);
  return lines;
}

export function InvoiceRecordClient({
  companyId,
  invoiceId,
  initialInvoice,
  company,
  initialActivities,
  initialCreditMemos = [],
  onRefresh,
}: InvoiceRecordClientProps) {
  const router = useRouter();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();

  const [invoice, setInvoice] = useState<Invoice>(initialInvoice);

  const handleEditInvoiceInWorkbench = useCallback(() => {
    const targetInvId = String(invoice?.id || invoiceId || '').trim();
    const billingMonth = resolveInvoiceBillingMonth(invoice);
    const params = new URLSearchParams();
    if (billingMonth && /^\d{4}-\d{2}$/.test(billingMonth)) {
      params.set('month', billingMonth);
    }
    if (targetInvId) {
      params.set('invoiceId', targetInvId);
    }
    params.set('edit', '1');
    params.set('returnTo', `/companies/${companyId}/invoices/${targetInvId}`);
    router.push(`/companies/${encodeURIComponent(companyId)}/invoices/create?${params.toString()}`);
  }, [companyId, invoice, invoiceId, router]);
  const [activities, setActivities] = useState<InvoiceActivityEntry[]>(initialActivities);
  const [creditMemos, setCreditMemos] = useState<any[]>(initialCreditMemos);
  const [activeTab, setActiveTab] = useState<'document' | 'activity' | 'financials'>('document');

  const [linkedBill, setLinkedBill] = useState<FranchiseeBill | null>(null);
  const [periodLockPolicy, setPeriodLockPolicy] = useState<{
    lockedUpToMonth?: string;
    unlockedOverrides?: string[];
  } | null>(null);
  const [isBillDialogOpen, setIsBillDialogOpen] = useState(false);
  const [isCreditMemoDialogOpen, setIsCreditMemoDialogOpen] = useState(false);

  // Edit mode state
  const [isEditing, setIsEditing] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [editLines, setEditLines] = useState<EditableInvoiceLine[]>([]);
  const [removedOriginalLines, setRemovedOriginalLines] = useState<EditableInvoiceLine[]>([]);
  const [editIncludeAdminFee, setEditIncludeAdminFee] = useState(false);
  const [editAdminFeeQty, setEditAdminFeeQty] = useState(1);
  const [editAdminFeeRate, setEditAdminFeeRate] = useState(9.0);
  const [editCustomerPo, setEditCustomerPo] = useState('');
  const [catalogItems, setCatalogItems] = useState<ServiceCatalogItem[]>(STANDARD_NETSUITE_SERVICES);

  useEffect(() => {
    let mounted = true;
    getDocs(collection(firestore, 'services'))
      .then((snap) => {
        if (!mounted || snap.empty) return;
        const fromDb: ServiceCatalogItem[] = [];
        for (const docSnap of snap.docs) {
          const normalized = normalizeServiceDocToCatalogItem(docSnap.id, docSnap.data());
          if (normalized) {
            fromDb.push(normalized);
          }
        }
        if (fromDb.length === 0) return;

        const seenIds = new Set(fromDb.map((i) => String(i.netsuiteItemId || i.itemId).trim()));
        const seenCodes = new Set(fromDb.map((i) => String(i.code || '').trim().toLowerCase()));
        const merged = [...fromDb];
        for (const std of STANDARD_NETSUITE_SERVICES) {
          const id = String(std.netsuiteItemId || std.itemId).trim();
          const code = String(std.code || '').trim().toLowerCase();
          if (!seenIds.has(id) && !seenCodes.has(code)) {
            merged.push(std);
          }
        }
        merged.sort((a, b) => a.itemName.localeCompare(b.itemName));
        if (mounted) {
          setCatalogItems(merged);
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    setInvoice(initialInvoice);
  }, [initialInvoice]);

  useEffect(() => {
    setActivities(initialActivities);
  }, [initialActivities]);

  useEffect(() => {
    setCreditMemos(initialCreditMemos);
  }, [initialCreditMemos]);

  useEffect(() => {
    fetch('/api/invoices/period-lock')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.success && data.policy) {
          setPeriodLockPolicy(data.policy);
        }
      })
      .catch(() => {});
  }, []);

  const isHistoricalLocked = isHistoricalLockedInvoice(
    invoice,
    null,
    periodLockPolicy?.lockedUpToMonth,
    periodLockPolicy?.unlockedOverrides
  );
  const isInvoiceLocked = Boolean((invoice as any)?.isLocked || isHistoricalLocked);
  const isHeadOfficeOwned = Boolean(
    company?.isCompanyOwned === true ||
      (invoice as any)?.isCompanyOwned === true ||
      isCompanyOwnedFranchisee(
        null,
        company?.franchiseeName || (invoice as any)?.franchisee || (invoice as any)?.franchiseeName
      )
  );
  const canEdit =
    !isHistoricalLocked &&
    canCreateCustomerInvoice(userProfile, isSuperAdmin) &&
    (!isInvoiceLocked ||
      canEditLockedHeadOfficeInvoice(userProfile, isSuperAdmin, isHeadOfficeOwned));

  const canViewAccounting = canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid);

  const [isPdfRequestDialogOpen, setIsPdfRequestDialogOpen] = useState(false);
  const [pdfRequestReason, setPdfRequestReason] = useState('');

  const invoiceDocNum = String(
    invoice.invoiceDocumentID ||
      (invoice as any).documentId ||
      (invoice as any).invoiceNum ||
      invoice.id ||
      invoiceId
  );

  const pdfPermission = useInvoicePdfPermission({
    userUid: user?.uid,
    userProfile,
    isSuperAdmin,
    companyId,
    companyName: company.companyName,
    invoiceId: invoice.id || invoiceId,
    invoiceNumber: invoiceDocNum,
  });

  const pdfCompanyContext = useMemo(
    () => ({
      companyName: company.companyName,
      abn: company.abn,
      address: company.billingAddress || company.address || company.postalAddress,
      maapBankAcctNo: company.maapBankAcctNo,
      franchiseeName: company.franchiseeName || company.franchisee,
      customerInvoiceTerms: company.customerInvoiceTerms,
    }),
    [company]
  );

  const handleDownloadPdf = useCallback(() => {
    if (!pdfPermission.allowed) return;
    const pdf = buildDebtInvoicePdfDataUri(invoice as any, pdfCompanyContext);
    const link = document.createElement('a');
    link.href = pdf.url;
    link.download = pdf.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [pdfPermission.allowed, invoice, pdfCompanyContext]);

  const handlePrintPdf = useCallback(() => {
    if (!pdfPermission.allowed) return;
    printDebtInvoicePdf(invoice as any, pdfCompanyContext);
  }, [pdfPermission.allowed, invoice, pdfCompanyContext]);

  const handleSubmitPdfRequest = async () => {
    const res = await pdfPermission.requestPermission(pdfRequestReason);
    if (res.success) {
      toast({
        title: 'PDF permission requested',
        description: 'A manager will review your request shortly.',
      });
      setPdfRequestReason('');
      setIsPdfRequestDialogOpen(false);
    } else {
      toast({
        variant: 'destructive',
        title: 'Request failed',
        description: res.message || 'Could not submit PDF permission request.',
      });
    }
  };

  const canRaiseCreditMemo = useMemo(() => {
    if (!userProfile) return false;
    if (
      isSuperAdmin ||
      Boolean((userProfile as any)?.superAdmin) ||
      Boolean((userProfile as any)?.isSuperAdmin) ||
      Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
    ) {
      return true;
    }
    const activeRole = String(
      userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
    )
      .toLowerCase()
      .trim();
    if (activeRole === 'franchisee' || activeRole.includes('franchisee')) return false;
    if (!activeRole && isFranchiseeRole(userProfile)) return false;

    const assignedRoles = Array.isArray(userProfile.assignedRoles)
      ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
      : [];

    return (
      CREDIT_MEMO_ALLOWED_ROLES.has(activeRole) ||
      assignedRoles.some((r) => CREDIT_MEMO_ALLOWED_ROLES.has(r))
    );
  }, [userProfile, isSuperAdmin]);

  // Fetch linked Franchisee Commission Bill for accounting roles
  useEffect(() => {
    if (!canViewAccounting) return;
    const targetInvId = String(
      invoice?.invoiceDocumentID || invoice?.documentId || invoice?.invoiceInternalID || invoice?.id || ''
    )
      .trim()
      .replace(/^#/, '');
    if (!targetInvId) return;

    let mounted = true;
    fetch(
      `/api/accounting/payments?invoiceId=${encodeURIComponent(targetInvId)}&companyId=${encodeURIComponent(
        companyId
      )}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (mounted && data?.bill) setLinkedBill(data.bill);
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [canViewAccounting, companyId, invoice]);

  const displayInvoiceNumber = String(
    invoice.invoiceDocumentID || invoice.documentId || invoice.invoiceInternalID || invoice.id || invoiceId
  ).replace(/^#/, '');
  const statusStr = String(invoice.invoiceStatus || invoice.status || 'Open');
  const isPaid = statusStr.toLowerCase().includes('paid');

  const rawLineItems = useMemo(() => getInvoiceLineItems(invoice), [invoice]);
  const displayLineItems = useMemo(
    () => rawLineItems.filter((it) => !isFuelSurchargeLineItem(it)),
    [rawLineItems]
  );
  const surchargeAmount = useMemo(() => {
    const fromLines = rawLineItems
      .filter((it) => isFuelSurchargeLineItem(it))
      .reduce((sum, it) => sum + Number(it.totalAmount ?? Number(it.rate || 0) * Number(it.qty || 1)), 0);
    if (fromLines > 0) return Number(fromLines.toFixed(2));
    const headerAmt = Number((invoice as any)?.fuelSurchargeAmount || 0);
    return headerAmt > 0 ? Number(headerAmt.toFixed(2)) : 0;
  }, [rawLineItems, invoice]);
  const totalIncGst = Number(invoice.invoiceTotal || 0);
  const creditedAmount = Number((invoice as any).creditAmountTotalIncGst || 0);
  const amountPaid = Number((invoice as any).amountPaid || (isPaid ? totalIncGst : 0));
  const balanceDue =
    (invoice as any).amountRemaining !== undefined
      ? Number((invoice as any).amountRemaining)
      : Math.max(0, totalIncGst - amountPaid - creditedAmount);

  const subTotalExGst = useMemo(() => {
    if ((invoice as any).subTotal !== undefined) return Number((invoice as any).subTotal);
    return rawLineItems.reduce(
      (sum, item) => sum + Number(item.totalAmount ?? Number(item.rate || 0) * Number(item.qty || 1)),
      0
    );
  }, [invoice, rawLineItems]);

  const gstAmount = useMemo(() => {
    if ((invoice as any).taxTotal !== undefined) return Number((invoice as any).taxTotal);
    return Math.max(0, totalIncGst - subTotalExGst);
  }, [invoice, totalIncGst, subTotalExGst]);

  const dueDateDisplay = useMemo(() => {
    if (invoice.dueDate) return safeFormatDate(invoice.dueDate, 'dd MMM yyyy');
    if (invoice.invoiceDate) {
      const parsed = new Date(invoice.invoiceDate);
      if (!isNaN(parsed.getTime())) {
        const termsStr = String((invoice as any).terms || company.customerInvoiceTerms || '15');
        const daysMatch = termsStr.match(/\d+/);
        const days = daysMatch ? parseInt(daysMatch[0], 10) : 15;
        return format(addDays(parsed, days), 'dd MMM yyyy');
      }
    }
    return '—';
  }, [invoice, company.customerInvoiceTerms]);

  const billingAddressLines = useMemo(() => {
    const invAddr = (invoice as any).billingAddress;
    if (typeof invAddr === 'string' && invAddr.trim()) return invAddr.split('\n');
    const addrObj =
      (typeof invAddr === 'object' && invAddr) ||
      company.billingAddress ||
      company.postalAddress ||
      company.address;
    return formatAddressLines(addrObj);
  }, [invoice, company]);

  const startEditing = useCallback(() => {
    if (!canEdit) return;
    const editable: EditableInvoiceLine[] = [];
    let hasAdmin = false;
    let adminQty = 1;
    let adminRate = 9.0;

    rawLineItems.forEach((item: any, idx: number) => {
      if (isFuelSurchargeLineItem(item)) return;
      if (isAccountAdminFeeLineItem(item)) {
        hasAdmin = true;
        adminQty = Number(item.qty || 1);
        adminRate = Number(item.rate || 9.0);
        return;
      }
      const catalogMatch = resolveServiceCatalogItem(item, catalogItems);
      editable.push({
        id: `orig-${idx}-${item.itemId || item.service}`,
        itemId: String(
          item.itemId ||
            item.netsuiteItemId ||
            catalogMatch?.netsuiteItemId ||
            catalogMatch?.itemId ||
            ''
        ).trim(),
        itemName: String(
          item.service ||
            item.itemName ||
            catalogMatch?.netsuiteItemName ||
            catalogMatch?.itemName ||
            ''
        ).trim(),
        itemCode: String(item.itemCode || catalogMatch?.code || '').trim(),
        qty: Number(item.qty ?? 1),
        rate: Number(item.rate ?? 0),
        previousQty: Number(item.qty ?? 1),
        itemDetails: String(item.itemDetails || item.description || ''),
        gstApplicable: item.gstApplicable === 'No' ? 'No' : 'Yes',
        isOriginal: true,
      });
    });

    setEditLines(editable);
    setRemovedOriginalLines([]);
    setEditIncludeAdminFee(hasAdmin);
    setEditAdminFeeQty(adminQty);
    setEditAdminFeeRate(adminRate);
    setEditCustomerPo(String((invoice as any).customerPo || (invoice as any).poNumber || ''));
    setUpdateError(null);
    setActiveTab('document');
    setIsEditing(true);
  }, [canEdit, catalogItems, invoice, rawLineItems]);

  const editFinancials = useMemo(() => {
    const linesSubtotal = editLines.reduce(
      (sum, l) => sum + Number(l.qty || 0) * Number(l.rate || 0),
      0
    );
    const adminTotal = editIncludeAdminFee
      ? Number(editAdminFeeQty || 1) * Number(editAdminFeeRate || 9)
      : 0;
    const fuelPct = Number((invoice as any).fuelSurchargePercent || 0);
    const includeFuel = Boolean((invoice as any).includeFuelSurcharge);
    const fuelAmount = includeFuel ? Number(((linesSubtotal * fuelPct) / 100).toFixed(2)) : 0;
    const subtotal = Number((linesSubtotal + adminTotal + fuelAmount).toFixed(2));
    const gst = Number(
      (
        editLines.reduce(
          (sum, l) =>
            sum + (l.gstApplicable === 'Yes' ? Number(l.qty || 0) * Number(l.rate || 0) * 0.1 : 0),
          0
        ) +
        (adminTotal + fuelAmount) * 0.1
      ).toFixed(2)
    );
    const total = Number((subtotal + gst).toFixed(2));
    return { subtotal, gst, total, fuelSurchargeAmount: fuelAmount };
  }, [editLines, editIncludeAdminFee, editAdminFeeQty, editAdminFeeRate, invoice]);

  const handleSaveEdit = async () => {
    if (!canEdit || isUpdating) return;
    const validation = validateInvoiceLineItemsTotal(editLines, { mode: 'update' });
    if (!validation.valid) {
      const msg =
        validation.error ||
        'Line items total (excluding fuel surcharge and admin fee) cannot be $0.00.';
      setUpdateError(msg);
      toast({ title: 'Validation Error', description: msg, variant: 'destructive' });
      return;
    }

    const targetNetSuiteId = String(
      invoice.invoiceInternalID || invoice.id || invoice.documentId || invoice.invoiceDocumentID || ''
    )
      .trim()
      .replace(/^#/, '');

    setIsUpdating(true);
    setUpdateError(null);
    try {
      const res = await fetch('/api/invoices/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          customerId: (invoice as any).customerId || companyId,
          invoiceId: targetNetSuiteId,
          firestoreInvoiceDocId: invoice.id || targetNetSuiteId,
          customerPo: editCustomerPo.trim(),
          lines: editLines.map((l) => ({
            qty: String(l.qty),
            amount: l.qty > 0 ? Number(l.qty * l.rate).toFixed(2) : '0.00',
            itemId: l.itemId,
            itemName: l.itemName,
            itemCode: l.itemCode,
            rate: Number(l.rate || 0).toFixed(2),
            itemDetails: l.itemDetails || '',
            gstApplicable: l.gstApplicable,
          })),
          removedLines: removedOriginalLines.map((l) => ({
            qty: '0',
            amount: '0.00',
            itemId: l.itemId,
            itemName: l.itemName,
            itemCode: l.itemCode,
            rate: Number(l.rate || 0).toFixed(2),
            itemDetails: l.itemDetails || '',
          })),
          adminFeeRows: editIncludeAdminFee
            ? [{ qty: String(editAdminFeeQty || 1), rate: Number(editAdminFeeRate || 9).toFixed(2) }]
            : [],
          includeAdminFee: editIncludeAdminFee,
          includeFuelSurcharge: Boolean((invoice as any).includeFuelSurcharge),
          fuelSurchargePercent: Number((invoice as any).fuelSurchargePercent || 0),
          fuelSurchargeAmount: editFinancials.fuelSurchargeAmount,
          requestorUid: userProfile?.uid || user?.uid,
          requestorName: userProfile?.displayName || userProfile?.name || 'Administrator',
          requestorRole: userProfile?.activeRole || userProfile?.role || 'Admin',
          requestorEmail: user?.email || userProfile?.email || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'Failed to update invoice.');
      }
      setIsEditing(false);
      await onRefresh();
      toast({
        title: 'Invoice Updated',
        description: `Invoice #${displayInvoiceNumber} updated and logged to Activity.`,
      });
    } catch (err: any) {
      const msg = err?.message || 'Unexpected error updating invoice.';
      setUpdateError(msg);
      toast({ title: 'Update Failed', description: msg, variant: 'destructive' });
    } finally {
      setIsUpdating(false);
    }
  };

  const catalogOptions = useMemo(() => {
    const baseOptions = catalogItems.map((item) => ({
      value: item.itemId,
      label:
        item.code && item.code !== item.itemName
          ? `${item.code} — ${item.itemName}`
          : item.itemName,
    }));
    const seen = new Set(baseOptions.map((o) => o.value));
    const fallbackOptions: { value: string; label: string }[] = [];
    for (const line of editLines) {
      if (line.itemId && !seen.has(line.itemId)) {
        seen.add(line.itemId);
        fallbackOptions.push({
          value: line.itemId,
          label:
            line.itemCode && line.itemName && line.itemCode !== line.itemName
              ? `${line.itemCode} — ${line.itemName}`
              : line.itemName || line.itemCode || line.itemId,
        });
      }
    }
    return [...baseOptions, ...fallbackOptions];
  }, [catalogItems, editLines]);

  const profileHref =
    company.collectionName === 'leads' ? `/leads/${companyId}` : `/companies/${companyId}`;

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
        {/* Back link & Header */}
        <div className="no-print space-y-2">
          <Link
            href={profileHref}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A3D33] hover:text-[#095c7b] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to {company.companyName || 'Customer Profile'}
          </Link>

          <PageHeader
            title={`Invoice #${displayInvoiceNumber}`}
            description={`${company.companyName || 'Customer'} • ${
              company.franchiseeName || (invoice as any).franchisee || 'MailPlus Territory'
            }`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={`text-xs font-semibold px-2.5 py-1 ${getStatusBadgeClass(statusStr)}`}
                >
                  {statusStr}
                </Badge>
                {isInvoiceLocked && (
                  <Badge
                    variant="outline"
                    className="text-xs font-medium px-2.5 py-1 bg-slate-100 text-slate-700 border-slate-300 gap-1"
                  >
                    <Lock className="h-3 w-3" />
                    {isHistoricalLocked ? 'Period Locked' : 'Month Locked'}
                  </Badge>
                )}
                {canEdit && !isEditing && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleEditInvoiceInWorkbench}
                    className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 gap-1.5"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit Invoice
                  </Button>
                )}
                {pdfPermission.checking ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled
                    className="bg-white border-slate-300 text-slate-600 gap-1.5"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Checking PDF Access...
                  </Button>
                ) : pdfPermission.allowed ? (
                  <>
                    <Button
                      size="sm"
                      onClick={handleDownloadPdf}
                      className="bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download PDF
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handlePrintPdf}
                      className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 gap-1.5"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print / PDF
                    </Button>
                  </>
                ) : pdfPermission.pendingRequest ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled
                    className="bg-amber-50 border-amber-300 text-amber-800 gap-1.5"
                    title="Waiting for a manager to approve your PDF download request"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    PDF Approval Pending
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsPdfRequestDialogOpen(true)}
                    className="bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 gap-1.5"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {pdfPermission.latestRequest?.status === 'rejected'
                      ? 'Re-request PDF Permission'
                      : 'Request PDF Permission'}
                  </Button>
                )}
                {canRaiseCreditMemo && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsCreditMemoDialogOpen(true)}
                    className="bg-white border-slate-300 text-slate-800 hover:bg-slate-50 gap-1.5"
                  >
                    <ReceiptText className="h-3.5 w-3.5" />
                    Credit Memo
                  </Button>
                )}
                {invoice.invoiceURL && (
                  <Button size="sm" variant="outline" asChild className="bg-white border-slate-300">
                    <a href={invoice.invoiceURL} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                      NetSuite
                    </a>
                  </Button>
                )}
              </div>
            }
          />
        </div>

        {/* Financial Telemetry Strip */}
        <div className="no-print bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
            <div>
              <div className="text-[11px] font-medium text-slate-500">Invoice Date</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
                {invoice.invoiceDate ? safeFormatDate(invoice.invoiceDate, 'dd MMM yyyy') : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Due Date</div>
              <div className="text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
                {dueDateDisplay}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Terms</div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5">
                {(invoice as any).terms || company.customerInvoiceTerms || 'Net 15 Days'}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Total Inc GST</div>
              <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                ${totalIncGst.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Paid / Credited</div>
              <div className="text-sm font-semibold text-emerald-700 tabular-nums mt-0.5">
                ${(amountPaid + creditedAmount).toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">Balance Due</div>
              <div className="text-sm font-bold text-[#095c7b] tabular-nums mt-0.5">
                ${balanceDue.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500">NetSuite Sync</div>
              <div className="flex items-center gap-1 text-sm font-semibold mt-0.5">
                {invoice.syncedWithNetSuite ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Synced
                  </span>
                ) : (
                  <span className="text-slate-600">Local</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Top-Level Finance Tabs */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-white/95 p-1 border border-slate-200/90 shadow-xs">
            <button
              type="button"
              onClick={() => setActiveTab('document')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'document'
                  ? 'bg-[#095c7b] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tax Invoice &amp; Line Items
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('activity')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'activity'
                  ? 'bg-[#095c7b] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Activity &amp; Audit Log ({activities.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('financials')}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'financials'
                  ? 'bg-[#095c7b] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Credits &amp; Linked Bill ({creditMemos.length})
            </button>
          </div>
        </div>

        {/* Full-Width Tab Content */}
        {activeTab === 'document' && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-8 space-y-6 print:border-0 print:shadow-none print:p-0">
            {updateError && (
              <div className="no-print rounded-xl border border-rose-200 bg-rose-50 p-3 flex items-start gap-2 text-xs text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{updateError}</span>
              </div>
            )}

            {/* Tax Invoice Header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-[#095c7b] pb-5">
              <div className="flex items-center gap-3.5">
                <img
                  src={MAILPLUS_OG_LOGO_DATA_URI}
                  alt="MailPlus"
                  className="h-12 w-12 rounded-lg object-cover shadow-xs shrink-0"
                />
                <div className="space-y-0.5">
                  <div className="text-xl font-bold tracking-tight text-[#095c7b]">TAX INVOICE</div>
                  <div className="text-xs text-slate-700 font-medium">MailPlus Australia Pty Ltd</div>
                  <div className="text-xs text-slate-500 tabular-nums">ABN 46 609 306 914</div>
                </div>
              </div>
              <div className="sm:text-right space-y-1 text-xs">
                <div className="font-semibold text-slate-900 tabular-nums">
                  Invoice #{displayInvoiceNumber}
                </div>
                <div className="text-slate-600 tabular-nums">
                  Date:{' '}
                  {invoice.invoiceDate ? safeFormatDate(invoice.invoiceDate, 'dd MMM yyyy') : '—'}
                </div>
                <div className="text-slate-600 tabular-nums">Due: {dueDateDisplay}</div>
                {((invoice as any).customerPo || (invoice as any).poNumber) && !isEditing && (
                  <div className="text-slate-600 tabular-nums">
                    Customer PO: {(invoice as any).customerPo || (invoice as any).poNumber}
                  </div>
                )}
              </div>
            </div>

            {/* Bill To / Account Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                  Bill To
                </div>
                <div className="text-sm font-semibold text-slate-900">
                  {company.companyName || (invoice as any).companyName || 'Customer'}
                </div>
                {company.abn && (
                  <div className="text-slate-600 tabular-nums">ABN: {company.abn}</div>
                )}
                {billingAddressLines.map((line, i) => (
                  <div key={i} className="text-slate-600">
                    {line}
                  </div>
                ))}
              </div>
              <div className="space-y-1 sm:text-right">
                <div className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                  Territory &amp; Account
                </div>
                <div className="text-slate-800 font-medium">
                  {company.franchiseeName || (invoice as any).franchisee || 'MailPlus Territory'}
                </div>
                {(company.maapBankAcctNo || (invoice as any).maapBankAcctNo) && (
                  <div className="text-slate-600 tabular-nums">
                    MAAP Acct: {company.maapBankAcctNo || (invoice as any).maapBankAcctNo}
                  </div>
                )}
              </div>
            </div>

            {/* Inline Edit Controls or Read-Only Line Items Table */}
            {isEditing ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">Customer PO</label>
                    <Input
                      value={editCustomerPo}
                      onChange={(e) => setEditCustomerPo(e.target.value)}
                      placeholder="Optional PO number"
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <Checkbox
                        checked={editIncludeAdminFee}
                        onCheckedChange={(v) => setEditIncludeAdminFee(Boolean(v))}
                      />
                      Include Account Administration Fee (${editAdminFeeRate.toFixed(2)})
                    </label>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="text-left py-2.5 px-3 font-semibold text-slate-700">
                          Service / Item
                        </th>
                        <th className="text-right py-2.5 px-3 font-semibold text-slate-700 w-24">
                          Qty
                        </th>
                        <th className="text-right py-2.5 px-3 font-semibold text-slate-700 w-28">
                          Rate
                        </th>
                        <th className="text-right py-2.5 px-3 font-semibold text-slate-700 w-28">
                          Amount
                        </th>
                        <th className="w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {editLines.map((line) => (
                        <tr key={line.id}>
                          <td className="py-2 px-3">
                            <SearchableSelect
                              options={catalogOptions}
                              value={line.itemId}
                              onValueChange={(val) => {
                                const found = catalogItems.find((c) => c.itemId === val);
                                if (!found) return;
                                setEditLines((prev) =>
                                  prev.map((l) =>
                                    l.id === line.id
                                      ? {
                                          ...l,
                                          itemId: found.itemId,
                                          itemName: found.itemName,
                                          itemCode: found.code || '',
                                        }
                                      : l
                                  )
                                );
                              }}
                              placeholder={line.itemName || 'Select service...'}
                            />
                          </td>
                          <td className="py-2 px-3">
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={line.qty}
                              onChange={(e) => {
                                const q = Number(e.target.value || 0);
                                setEditLines((prev) =>
                                  prev.map((l) => (l.id === line.id ? { ...l, qty: q } : l))
                                );
                              }}
                              className="h-8 text-right tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-3">
                            <Input
                              type="number"
                              min={0}
                              step="0.01"
                              value={line.rate}
                              onChange={(e) => {
                                const r = Number(e.target.value || 0);
                                setEditLines((prev) =>
                                  prev.map((l) => (l.id === line.id ? { ...l, rate: r } : l))
                                );
                              }}
                              className="h-8 text-right tabular-nums"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums text-slate-900">
                            ${(line.qty * line.rate).toFixed(2)}
                          </td>
                          <td className="py-2 px-2 text-right">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                if (line.isOriginal) {
                                  setRemovedOriginalLines((prev) => [...prev, line]);
                                }
                                setEditLines((prev) => prev.filter((l) => l.id !== line.id));
                              }}
                              className="h-7 w-7 p-0 text-rose-600 hover:bg-rose-50"
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const first = catalogItems[0];
                      setEditLines((prev) => [
                        ...prev,
                        {
                          id: `new-${Date.now()}`,
                          itemId: first?.itemId || '',
                          itemName: first?.itemName || '',
                          itemCode: first?.code || '',
                          qty: 1,
                          rate: 0,
                          itemDetails: '',
                          gstApplicable: 'Yes',
                          isOriginal: false,
                        },
                      ]);
                    }}
                    className="gap-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Line Item
                  </Button>

                  {removedOriginalLines.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditLines((prev) => [...prev, ...removedOriginalLines]);
                        setRemovedOriginalLines([]);
                      }}
                      className="gap-1.5 text-xs text-slate-600"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore Removed ({removedOriginalLines.length})
                    </Button>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isUpdating}
                    onClick={() => {
                      setIsEditing(false);
                      setUpdateError(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isUpdating}
                    onClick={handleSaveEdit}
                    className="bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5"
                  >
                    {isUpdating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Save &amp; Update Invoice
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left py-2.5 px-4 font-semibold text-slate-700">
                        Description
                      </th>
                      <th className="text-right py-2.5 px-4 font-semibold text-slate-700">Qty</th>
                      <th className="text-right py-2.5 px-4 font-semibold text-slate-700">
                        Unit Price
                      </th>
                      <th className="text-right py-2.5 px-4 font-semibold text-slate-700">
                        Amount (Ex GST)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayLineItems.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-4 text-center text-slate-500">
                          No line items recorded on this invoice.
                        </td>
                      </tr>
                    ) : (
                      displayLineItems.map((item: any, idx: number) => {
                        const qty = Number(item.qty ?? 1);
                        const rate = Number(item.rate ?? 0);
                        const amount = Number(item.totalAmount ?? qty * rate);
                        return (
                          <tr key={idx}>
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-slate-900">
                                {item.service || item.itemName || 'Service'}
                              </div>
                              {item.itemDetails && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {item.itemDetails}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                              {qty}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-slate-700">
                              ${rate.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-slate-900">
                              ${amount.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Totals */}
            <div className="flex justify-end pt-2">
              <div className="w-full sm:w-72 space-y-2 text-xs">
                {!isEditing && surchargeAmount > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Surcharge</span>
                    <span className="font-medium tabular-nums">${surchargeAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal (Ex GST)</span>
                  <span className="font-medium tabular-nums">
                    ${(isEditing ? editFinancials.subtotal : subTotalExGst).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>GST (10%)</span>
                  <span className="font-medium tabular-nums">
                    ${(isEditing ? editFinancials.gst : gstAmount).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-2">
                  <span>Total Inc GST</span>
                  <span className="tabular-nums">
                    ${(isEditing ? editFinancials.total : totalIncGst).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'activity' && (
          <InvoiceActivityPanel
            companyId={companyId}
            invoiceId={invoice.id || displayInvoiceNumber}
            requestorUid={userProfile?.uid || user?.uid}
            requestorName={userProfile?.displayName || userProfile?.name}
            requestorEmail={user?.email || userProfile?.email}
            activities={activities}
            onActivityAdded={(entry) => setActivities((prev) => [entry, ...prev])}
          />
        )}

        {activeTab === 'financials' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <ReceiptText className="h-4 w-4 text-[#095c7b]" />
                  Applied Credit Memos
                </h3>
                {canRaiseCreditMemo && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsCreditMemoDialogOpen(true)}
                    className="h-7 text-xs"
                  >
                    Raise Credit Memo
                  </Button>
                )}
              </div>
              {creditMemos.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No credit memos have been applied to this invoice.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {creditMemos.map((cm) => {
                    const cmDate = cm.creditDate || cm.tranDate;
                    const cmMemo = cm.memo || cm.reason || (cm.creditType ? `${cm.creditType} Credit` : 'Credit Memo');
                    const cmAmount = Number(cm.amountIncGst ?? cm.totalIncGst ?? 0);
                    return (
                      <div key={cm.id || cm.creditMemoNumber} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-slate-900">
                            {cm.creditMemoNumber || cm.id}
                          </div>
                          <div className="text-slate-500">
                            {cmDate ? safeFormatDate(cmDate, 'dd MMM yyyy') : '—'} • {cmMemo}
                          </div>
                        </div>
                        <div className="font-semibold text-teal-700 tabular-nums">
                          -${cmAmount.toFixed(2)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {canViewAccounting && (
              <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                    <Store className="h-4 w-4 text-[#095c7b]" />
                    Linked Franchisee Commission Bill
                  </h3>
                  {linkedBill && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setIsBillDialogOpen(true)}
                      className="h-7 text-xs"
                    >
                      Open Bill
                    </Button>
                  )}
                </div>
                {linkedBill ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs pt-1">
                    <div>
                      <div className="text-slate-500">Bill ID</div>
                      <div className="font-semibold text-slate-900 tabular-nums">
                        {linkedBill.id}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Franchisee</div>
                      <div className="font-medium text-slate-900">
                        {linkedBill.franchiseeName || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Status</div>
                      <Badge variant="outline" className="text-[11px] mt-0.5">
                        {linkedBill.status}
                      </Badge>
                    </div>
                    <div>
                      <div className="text-slate-500">Bill Total</div>
                      <div className="font-semibold text-slate-900 tabular-nums">
                        ${Number((linkedBill as any).totalAmountIncGst || 0).toFixed(2)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 py-2">
                    No linked franchisee bill found for this invoice.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Secondary Dialogs */}
      <FranchiseeBillDialog
        isOpen={isBillDialogOpen}
        onOpenChange={setIsBillDialogOpen}
        bill={linkedBill}
        canRecordPayment={canEdit}
        onPaymentCascadeUpdated={async (updatedBill) => {
          setLinkedBill(updatedBill);
          await onRefresh();
        }}
      />

      {canRaiseCreditMemo && (
        <RaiseCreditMemoDialog
          isOpen={isCreditMemoDialogOpen}
          onOpenChange={setIsCreditMemoDialogOpen}
          invoice={invoice}
          companyId={companyId}
          catalogItems={catalogItems}
          onSuccess={async () => {
            await onRefresh();
          }}
        />
      )}

      <Dialog open={isPdfRequestDialogOpen} onOpenChange={setIsPdfRequestDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Request Invoice PDF Permission</DialogTitle>
            <DialogDescription>
              Downloading or printing invoices as PDF requires manager approval. You can request a one-off download for this invoice or permanent access from your manager.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
              <div>
                <span className="font-medium text-slate-800">Customer:</span> {company.companyName}
              </div>
              <div>
                <span className="font-medium text-slate-800">Invoice:</span> {invoiceDocNum}
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">
                Reason (optional)
              </label>
              <Input
                value={pdfRequestReason}
                onChange={(e) => setPdfRequestReason(e.target.value)}
                placeholder="e.g. Customer requested a PDF copy for AP"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsPdfRequestDialogOpen(false)}
              disabled={pdfPermission.requesting}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSubmitPdfRequest}
              disabled={pdfPermission.requesting}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5"
            >
              {pdfPermission.requesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Submit Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
