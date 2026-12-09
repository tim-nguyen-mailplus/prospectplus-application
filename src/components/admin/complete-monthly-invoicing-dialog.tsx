'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Lead, Invoice } from '@/lib/types';
import {
  CheckCircle2,
  AlertTriangle,
  Ban,
  CalendarOff,
  Send,
  Search,
  FilePlus,
  Building2,
  MailCheck,
  Info,
  Sparkles,
  UserPlus,
  Plus,
  Trash2,
  MapPin,
  Check,
  Package,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowRight,
  ArrowLeft,
  Lock,
  BarChart3,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  resolveInvoicesForMonthFromGrouped,
  type MpProductsMonthSummary,
} from '@/services/firebase';
import { Loader } from '@/components/ui/loader';
import { endOfMonth, format, parse, subMonths } from 'date-fns';
import { authFetch } from '@/lib/auth-fetch';

export type UninvoicedDisposition = 'no_services' | 'cancel' | '';

export interface CustomerReconciliationState {
  action: UninvoicedDisposition;
  notes: string;
  cancellationReason: string;
  cancellationDate: string;
}

export interface MissingCustomerAssistanceItem {
  id: string;
  companyName: string;
  notes: string;
}

interface CompleteMonthlyInvoicingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  billingMonth: string; // YYYY-MM
  billingMonthLabel: string; // e.g. "September 2026"
  franchiseeName: string;
  franchiseeId?: string;
  submittedByUid?: string;
  submittedByName: string;
  submittedByEmail?: string;
  totalSignedCustomers: number;
  invoicedCustomersCount: number;
  totalInvoicedAmount: number;
  uninvoicedCustomers: Lead[];
  scopedCompanies?: Lead[];
  groupedInvoices?: Record<string, Invoice[]>;
  mpProductsByCompanyId?: Record<string, MpProductsMonthSummary>;
  existingCompletion?: any | null;
  onCompleted: (completionData: any) => void;
  onInvoiceCustomer?: (company: Lead) => void;
}

const CANCELLATION_REASON_PRESETS = [
  'Customer no longer requires services',
  'Business closed or relocated',
  'Service never commenced',
  'Moved to a competitor',
  'Pricing / budget constraints',
  'Seasonal / temporary pause',
  'Other reason',
];

export function CompleteMonthlyInvoicingDialog({
  open,
  onOpenChange,
  billingMonth,
  billingMonthLabel,
  franchiseeName,
  franchiseeId,
  submittedByUid,
  submittedByName,
  submittedByEmail,
  totalSignedCustomers,
  invoicedCustomersCount,
  totalInvoicedAmount,
  uninvoicedCustomers,
  scopedCompanies,
  groupedInvoices,
  mpProductsByCompanyId,
  existingCompletion,
  onCompleted,
  onInvoiceCustomer,
}: CompleteMonthlyInvoicingDialogProps) {
  const { toast } = useToast();
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const missingCompanyInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [rateSearchTerm, setRateSearchTerm] = useState('');
  const [rateFilter, setRateFilter] = useState<'all' | 'variance' | 'new'>('all');
  const [showMissingSection, setShowMissingSection] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSendingToIt, setIsSendingToIt] = useState(false);

  const goToStep = (nextStep: 1 | 2) => {
    setStep(nextStep);
    requestAnimationFrame(() => {
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [dispositions, setDispositions] = useState<Record<string, CustomerReconciliationState>>({});
  const [missingCustomerItems, setMissingCustomerItems] = useState<MissingCustomerAssistanceItem[]>(
    []
  );
  const [sentToItItems, setSentToItItems] = useState<
    Array<{ id: string; companyName: string; notes: string; sentAt: string }>
  >([]);
  const [newMissingCompanyName, setNewMissingCompanyName] = useState('');
  const [newMissingCompanyNotes, setNewMissingCompanyNotes] = useState('');

  const isCompletedAndLocked = Boolean(existingCompletion);

  const defaultEndOfMonthDate = useMemo(() => {
    try {
      const parsed = parse(`${billingMonth}-01`, 'yyyy-MM-dd', new Date());
      return format(endOfMonth(parsed), 'yyyy-MM-dd');
    } catch {
      return new Date().toISOString().split('T')[0];
    }
  }, [billingMonth]);

  // Initialize state when dialog opens or uninvoicedCustomers change
  useEffect(() => {
    if (!open) return;
    setStep(1);
    setRateSearchTerm('');
    setRateFilter('all');
    setSearchTerm('');
    setVisibleLimit(50);
    setNewMissingCompanyName('');
    setNewMissingCompanyNotes('');

    const initialMap: Record<string, CustomerReconciliationState> = {};
    const prevReconciliations: any[] = existingCompletion?.reconciliations || [];

    for (const c of uninvoicedCustomers) {
      const prev = prevReconciliations.find((r) => r.companyId === c.id && !r.isMissingCustomer);
      const alreadyRequestedCancel =
        (c as any).cancellationRequested === true ||
        c.customerStatus === 'Cancellation Requested';

      const prevAction = prev?.action === 'no_services' || prev?.action === 'cancel' ? prev.action : '';
      const initialAction: UninvoicedDisposition =
        prevAction || (alreadyRequestedCancel ? 'cancel' : '');

      initialMap[c.id] = {
        action: initialAction,
        notes: prev?.notes || '',
        cancellationReason:
          prev?.cancellationReason ||
          (c as any).cancellationReason ||
          'Customer no longer requires services',
        cancellationDate: prev?.cancellationDate || defaultEndOfMonthDate,
      };
    }
    setDispositions(initialMap);

    const prevMissing = prevReconciliations
      .filter((r) => r.isMissingCustomer)
      .map((r, idx) => ({
        id: r.companyId || `missing_${idx}_${Date.now()}`,
        companyName: r.companyName || '',
        notes: r.notes || '',
      }));
    setMissingCustomerItems(prevMissing);
    setShowMissingSection(prevMissing.length > 0);
    setIsSendingToIt(false);

    if (franchiseeName && billingMonth) {
      const controller = new AbortController();
      authFetch(
        `/api/invoices/notify-missing-companies?franchiseeName=${encodeURIComponent(
          franchiseeName
        )}&billingMonth=${encodeURIComponent(billingMonth)}`,
        { signal: controller.signal }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.success && Array.isArray(data.items)) {
            setSentToItItems(data.items);
          } else {
            setSentToItItems([]);
          }
        })
        .catch(() => {
          // Ignore abort or network errors when loading sent history
        });
      return () => controller.abort();
    } else {
      setSentToItItems([]);
    }
  }, [open, uninvoicedCustomers, existingCompletion, defaultEndOfMonthDate, franchiseeName, billingMonth]);

  const threeMonthComparison = useMemo(() => {
    const companiesList = scopedCompanies || [];
    const targetIds = companiesList.map((c) => c.id);
    const invMap = groupedInvoices || {};

    let baseDate = new Date();
    try {
      baseDate = parse(`${billingMonth}-01`, 'yyyy-MM-dd', new Date());
    } catch {}

    const priorMonths = [1, 2, 3].map((offset) => {
      const d = subMonths(baseDate, offset);
      return {
        monthKey: format(d, 'yyyy-MM'),
        shortLabel: format(d, 'MMM yyyy'),
      };
    });

    const getInvoiceAmt = (inv: Invoice | null | undefined): number => {
      if (!inv) return 0;
      const raw = inv.invoiceTotal ?? (inv as any).totalAmount ?? (inv as any).totalIncGst ?? 0;
      const num = typeof raw === 'number' ? raw : parseFloat(String(raw || '0'));
      return isNaN(num) ? 0 : num;
    };

    const currentResolved = resolveInvoicesForMonthFromGrouped(invMap, targetIds, billingMonth);
    const priorResolvedList = priorMonths.map((pm) => {
      const res = resolveInvoicesForMonthFromGrouped(invMap, targetIds, pm.monthKey);
      let total = 0;
      let count = 0;
      for (const cid of targetIds) {
        const inv = res.monthInvoicesMap[cid];
        if (inv) {
          count++;
          total += getInvoiceAmt(inv);
        }
      }
      return {
        ...pm,
        monthInvoicesMap: res.monthInvoicesMap,
        total,
        count,
        avgPerCustomer: count > 0 ? total / count : 0,
      };
    });

    const priorTotalSum = priorResolvedList.reduce((sum, m) => sum + m.total, 0);
    const priorCountSum = priorResolvedList.reduce((sum, m) => sum + m.count, 0);
    const avg3MonthTotal = priorTotalSum / 3;
    const avg3MonthCount = priorCountSum / 3;
    const avg3MonthPerCustomer = priorCountSum > 0 ? priorTotalSum / priorCountSum : 0;

    const currentPerCustomer =
      invoicedCustomersCount > 0 ? totalInvoicedAmount / invoicedCustomersCount : 0;
    const totalDiff = totalInvoicedAmount - avg3MonthTotal;
    const totalDiffPct = avg3MonthTotal > 0 ? (totalDiff / avg3MonthTotal) * 100 : null;
    const perCustomerDiff = currentPerCustomer - avg3MonthPerCustomer;
    const perCustomerDiffPct =
      avg3MonthPerCustomer > 0 ? (perCustomerDiff / avg3MonthPerCustomer) * 100 : null;
    const countDiff = invoicedCustomersCount - avg3MonthCount;

    const customerRows: Array<{
      companyId: string;
      companyName: string;
      entityId: string;
      currentAmount: number | null;
      avg3MonthAmount: number | null;
      priorMonthsCount: number;
      diffAmount: number;
      diffPercent: number | null;
      isNewThisMonth: boolean;
    }> = [];

    for (const c of companiesList) {
      const currInv = currentResolved.monthInvoicesMap[c.id];
      const currentAmount = currInv ? getInvoiceAmt(currInv) : null;

      const priorAmounts: number[] = [];
      for (const pm of priorResolvedList) {
        const pInv = pm.monthInvoicesMap[c.id];
        if (pInv) {
          priorAmounts.push(getInvoiceAmt(pInv));
        }
      }

      if (currentAmount === null && priorAmounts.length === 0) continue;

      const avg3MonthAmount =
        priorAmounts.length > 0
          ? priorAmounts.reduce((a, b) => a + b, 0) / priorAmounts.length
          : null;

      const diffAmount = (currentAmount ?? 0) - (avg3MonthAmount ?? 0);
      const diffPercent =
        avg3MonthAmount !== null && avg3MonthAmount > 0 && currentAmount !== null
          ? ((currentAmount - avg3MonthAmount) / avg3MonthAmount) * 100
          : null;

      customerRows.push({
        companyId: c.id,
        companyName: c.companyName || 'Unnamed Customer',
        entityId: String(c.entityId || (c as any).netsuiteId || c.id || ''),
        currentAmount,
        avg3MonthAmount,
        priorMonthsCount: priorAmounts.length,
        diffAmount,
        diffPercent,
        isNewThisMonth: currentAmount !== null && priorAmounts.length === 0,
      });
    }

    customerRows.sort((a, b) => {
      if (a.currentAmount !== null && b.currentAmount === null) return -1;
      if (a.currentAmount === null && b.currentAmount !== null) return 1;
      return Math.abs(b.diffAmount) - Math.abs(a.diffAmount);
    });

    return {
      priorMonthsSummary: [...priorResolvedList].reverse().map(({ monthInvoicesMap: _m, ...rest }) => rest),
      avg3MonthTotal,
      avg3MonthCount,
      avg3MonthPerCustomer,
      currentPerCustomer,
      totalDiff,
      totalDiffPct,
      perCustomerDiff,
      perCustomerDiffPct,
      countDiff,
      customerRows,
    };
  }, [scopedCompanies, groupedInvoices, billingMonth, totalInvoicedAmount, invoicedCustomersCount]);

  const filteredRateRows = useMemo(() => {
    const q = rateSearchTerm.trim().toLowerCase();
    return threeMonthComparison.customerRows.filter((row) => {
      if (q) {
        const matches =
          row.companyName.toLowerCase().includes(q) || row.entityId.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (rateFilter === 'variance') {
        return row.diffPercent !== null && Math.abs(row.diffPercent) >= 15;
      }
      if (rateFilter === 'new') {
        return row.isNewThisMonth;
      }
      return true;
    });
  }, [threeMonthComparison.customerRows, rateSearchTerm, rateFilter]);

  const filteredUninvoiced = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return uninvoicedCustomers;
    return uninvoicedCustomers.filter((c) => {
      const name = (c.companyName || '').toLowerCase();
      const eid = String(c.entityId || (c as any).netsuiteId || c.id || '').toLowerCase();
      return name.includes(q) || eid.includes(q);
    });
  }, [uninvoicedCustomers, searchTerm]);

  const counts = useMemo(() => {
    let noServices = 0;
    let cancel = 0;
    let unselected = 0;

    for (const c of uninvoicedCustomers) {
      const st = dispositions[c.id];
      if (!st || !st.action) {
        unselected++;
      } else if (st.action === 'no_services') {
        noServices++;
      } else if (st.action === 'cancel') {
        cancel++;
      }
    }

    const reconciledCount = uninvoicedCustomers.length - unselected;

    let unselectedMpProductsCount = 0;
    if (mpProductsByCompanyId) {
      for (const c of uninvoicedCustomers) {
        if (mpProductsByCompanyId[c.id] && !dispositions[c.id]?.action) {
          unselectedMpProductsCount++;
        }
      }
    }

    return {
      noServices,
      cancel,
      missingCount: missingCustomerItems.length,
      unselected,
      reconciledCount,
      unselectedMpProductsCount,
      total: uninvoicedCustomers.length,
    };
  }, [uninvoicedCustomers, dispositions, missingCustomerItems.length, mpProductsByCompanyId]);

  const handleSetAction = (companyId: string, action: UninvoicedDisposition) => {
    setDispositions((prev) => {
      const current = prev[companyId] || {
        action: '',
        notes: '',
        cancellationReason: 'Customer no longer requires services',
        cancellationDate: defaultEndOfMonthDate,
      };

      return {
        ...prev,
        [companyId]: {
          ...current,
          action,
        },
      };
    });
  };

  const handleUpdateField = (
    companyId: string,
    field: keyof CustomerReconciliationState,
    value: string
  ) => {
    setDispositions((prev) => ({
      ...prev,
      [companyId]: {
        ...(prev[companyId] || {
          action: '',
          notes: '',
          cancellationReason: 'Customer no longer requires services',
          cancellationDate: defaultEndOfMonthDate,
        }),
        [field]: value,
      },
    }));
  };

  const handleQueueMissingCompany = () => {
    const trimmedName = newMissingCompanyName.trim();
    if (!trimmedName) {
      toast({
        variant: 'destructive',
        title: 'Company Name Required',
        description: 'Please enter the company name before adding it to the queue.',
      });
      missingCompanyInputRef.current?.focus();
      return;
    }
    setMissingCustomerItems((prev) => [
      ...prev,
      {
        id: `missing_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        companyName: trimmedName,
        notes: newMissingCompanyNotes.trim(),
      },
    ]);
    setNewMissingCompanyName('');
    setNewMissingCompanyNotes('');
    requestAnimationFrame(() => {
      missingCompanyInputRef.current?.focus();
    });
  };

  const handleSendMissingToIt = async () => {
    const trimmedCurrentName = newMissingCompanyName.trim();
    const batchToSend: MissingCustomerAssistanceItem[] = [
      ...missingCustomerItems,
      ...(trimmedCurrentName
        ? [
            {
              id: `missing_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              companyName: trimmedCurrentName,
              notes: newMissingCompanyNotes.trim(),
            },
          ]
        : []),
    ];

    if (batchToSend.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Company Name Required',
        description: 'Please enter at least one company name before sending to IT.',
      });
      missingCompanyInputRef.current?.focus();
      return;
    }

    const emptyRow = batchToSend.find((item) => !item.companyName.trim());
    if (emptyRow) {
      toast({
        variant: 'destructive',
        title: 'Missing Company Name',
        description: 'Please enter the company name for each queued entry, or remove the empty row.',
      });
      return;
    }

    setIsSendingToIt(true);
    try {
      const response = await authFetch('/api/invoices/notify-missing-companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          franchiseeName,
          franchiseeId,
          billingMonth,
          billingMonthLabel,
          submittedByUid,
          submittedByName,
          submittedByEmail,
          companies: batchToSend.map((item) => ({
            companyName: item.companyName.trim(),
            notes: item.notes.trim(),
          })),
        }),
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || 'Failed to send missing company notification to IT.');
      }

      const sentAtIso = result.sentAt || new Date().toISOString();
      const newlySent = batchToSend.map((item, idx) => ({
        id: `${result.id || Date.now()}_${idx}`,
        companyName: item.companyName.trim(),
        notes: item.notes.trim(),
        sentAt: sentAtIso,
      }));

      setSentToItItems((prev) => [...newlySent, ...prev]);
      setMissingCustomerItems([]);
      setNewMissingCompanyName('');
      setNewMissingCompanyNotes('');

      toast({
        title: 'Sent to IT',
        description: `Notified mailplusit@mailplus.com.au about ${batchToSend.length} missing ${
          batchToSend.length === 1 ? 'company' : 'companies'
        }.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Send to IT',
        description: error?.message || 'Could not send notification email. Your entries were kept.',
      });
    } finally {
      setIsSendingToIt(false);
    }
  };

  const handleUpdateMissingCustomer = (
    id: string,
    field: keyof MissingCustomerAssistanceItem,
    value: string
  ) => {
    setMissingCustomerItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveMissingCustomer = (id: string) => {
    setMissingCustomerItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleMarkMpProductsAsNoServices = () => {
    if (!mpProductsByCompanyId) return;
    setDispositions((prev) => {
      const next = { ...prev };
      for (const c of uninvoicedCustomers) {
        if (mpProductsByCompanyId[c.id] && !next[c.id]?.action) {
          next[c.id] = {
            ...(next[c.id] || {
              cancellationReason: 'Customer no longer requires services',
              cancellationDate: defaultEndOfMonthDate,
            }),
            action: 'no_services',
            notes: next[c.id]?.notes?.trim()
              ? next[c.id].notes
              : `MP Products invoice only — no courier services for ${billingMonthLabel}`,
          };
        }
      }
      return next;
    });
  };

  const handleMarkRemainingAsNoServices = () => {
    setDispositions((prev) => {
      const next = { ...prev };
      for (const c of uninvoicedCustomers) {
        if (!next[c.id]?.action) {
          next[c.id] = {
            ...(next[c.id] || {
              notes: '',
              cancellationReason: 'Customer no longer requires services',
              cancellationDate: defaultEndOfMonthDate,
            }),
            action: 'no_services',
          };
        }
      }
      return next;
    });
  };

  const handleMarkAllAsNoServices = () => {
    setDispositions((prev) => {
      const next = { ...prev };
      for (const c of uninvoicedCustomers) {
        next[c.id] = {
          ...(next[c.id] || {
            notes: '',
            cancellationReason: 'Customer no longer requires services',
            cancellationDate: defaultEndOfMonthDate,
          }),
          action: 'no_services',
        };
      }
      return next;
    });
  };

  const canSubmit = counts.unselected === 0 && !isSubmitting && !isCompletedAndLocked;

  const handleSubmit = async () => {
    if (isCompletedAndLocked) return;
    if (counts.unselected > 0) {
      toast({
        variant: 'destructive',
        title: 'Action Required',
        description: `Please select either "No Services" or "Need to Cancel" for all ${counts.unselected} remaining uninvoiced customer(s).`,
      });
      return;
    }

    // Validate missing customer rows if any were added
    for (const item of missingCustomerItems) {
      if (!item.companyName.trim()) {
        toast({
          variant: 'destructive',
          title: 'Missing Company Name',
          description:
            'Please enter the company name for each missing company entry, or remove the empty row.',
        });
        return;
      }
    }

    // Validate cancellation reasons for any cancelled customer
    for (const c of uninvoicedCustomers) {
      const st = dispositions[c.id];
      if (st?.action === 'cancel' && !st.cancellationReason.trim()) {
        toast({
          variant: 'destructive',
          title: 'Missing Cancellation Reason',
          description: `Please select or enter a cancellation reason for ${c.companyName}.`,
        });
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const customerReconciliations = uninvoicedCustomers.map((c) => {
        const st = dispositions[c.id];
        return {
          companyId: c.id,
          companyName: c.companyName || 'Unknown Company',
          entityId: String(c.entityId || (c as any).netsuiteId || c.id || ''),
          netsuiteId: String((c as any).netsuiteId || c.entityId || c.id || ''),
          prospectPlusId: String((c as any).prospectPlusId || c.entityId || c.id || ''),
          action: st.action as 'no_services' | 'cancel',
          notes: st.notes?.trim() || '',
          cancellationReason: st.action === 'cancel' ? st.cancellationReason : undefined,
          cancellationDate: st.action === 'cancel' ? st.cancellationDate : undefined,
          cancellationTheme:
            st.action === 'cancel' ? 'Company Profile Request' : undefined,
          cancellationWhy:
            st.action === 'cancel'
              ? 'No Services / Franchisee Invoicing Reconciliation'
              : undefined,
        };
      });

      const missingReconciliations = missingCustomerItems.map((m) => ({
        companyId: m.id,
        companyName: m.companyName.trim(),
        entityId: 'Unlisted',
        netsuiteId: '',
        prospectPlusId: '',
        action: 'accounts_assistance' as const,
        isMissingCustomer: true,
        issueReason: 'Customer not listed or missing from Invoicing Portal',
        notes: m.notes?.trim() || '',
      }));

      const reconciliations = [...customerReconciliations, ...missingReconciliations];

      const response = await fetch('/api/invoices/complete-month', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          franchiseeName,
          franchiseeId,
          billingMonth,
          billingMonthLabel,
          submittedByUid,
          submittedByName,
          submittedByEmail,
          totalSignedCustomers,
          invoicedCustomersCount,
          totalInvoicedAmount,
          companyIds: scopedCompanies?.map((c) => c.id),
          reconciliations,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to complete monthly invoicing');
      }

      const extraMessages: string[] = [];
      if (missingReconciliations.length > 0) {
        extraMessages.push(
          `${missingReconciliations.length} missing company/companies reported to Accounts.`
        );
      }
      if (data.cancelledCount > 0) {
        extraMessages.push(
          `${data.cancelledCount} cancellation request(s) created in CS Requests.`
        );
      }

      toast({
        title: `Invoicing Completed for ${billingMonthLabel}`,
        description: `Notification sent to accounts@mailplus.com.au.${
          extraMessages.length > 0 ? ` ${extraMessages.join(' ')}` : ''
        }`,
      });

      onCompleted(data.completion);
      onOpenChange(false);
    } catch (error: any) {
      console.error('Failed to complete monthly invoicing:', error);
      toast({
        variant: 'destructive',
        title: 'Submission Failed',
        description: error?.message || 'Could not complete monthly invoicing.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl w-[96vw] max-h-[92vh] flex flex-col p-0 overflow-hidden border-slate-200 dark:border-slate-800 bg-[#d0dfcd]">
        {/* Header */}
        <DialogHeader className="px-6 pt-5 pb-4 bg-[#095c7b] text-white shrink-0 border-b border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-white/12 border border-white/15 flex items-center justify-center shrink-0">
                <MailCheck className="h-4.5 w-4.5 text-[#eaf143]" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-base sm:text-lg font-bold tracking-tight text-white">
                  Complete Monthly Invoicing — {billingMonthLabel}
                </DialogTitle>
                <DialogDescription className="text-sky-100/90 text-xs mt-0.5">
                  Territory: <strong className="text-white font-semibold">{franchiseeName}</strong> &bull; Notifies{' '}
                  <strong className="text-white font-semibold">accounts@mailplus.com.au</strong>
                </DialogDescription>
              </div>
            </div>

            {/* Live Header Status Badges */}
            <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <Badge className="bg-white/12 text-white border border-white/20 text-xs px-2.5 py-1 font-semibold">
                {invoicedCustomersCount} / {totalSignedCustomers} Invoiced (${totalInvoicedAmount.toLocaleString('en-AU', { minimumFractionDigits: 0, maximumFractionDigits: 0 })})
              </Badge>
              {uninvoicedCustomers.length > 0 && (
                <Badge
                  className={`text-xs px-2.5 py-1 font-semibold border ${
                    counts.unselected === 0
                      ? 'bg-[#eaf143] text-[#095c7b] border-[#eaf143]'
                      : 'bg-amber-400/20 text-amber-100 border-amber-300/40'
                  }`}
                >
                  {counts.reconciledCount} / {uninvoicedCustomers.length} Reconciled
                </Badge>
              )}
              {isCompletedAndLocked && (
                <Badge className="bg-emerald-500/25 text-emerald-100 border border-emerald-300/40 text-xs px-2.5 py-1 font-semibold gap-1">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Locked
                </Badge>
              )}
            </div>
          </div>

          {/* 2-Step Stepper Navigation */}
          <nav
            aria-label="Monthly invoicing completion steps"
            className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-3 border-t border-white/15 text-xs"
          >
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => goToStep(1)}
                aria-current={step === 1 ? 'step' : undefined}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eaf143] ${
                  step === 1
                    ? 'bg-[#eaf143] text-[#095c7b] shadow-xs'
                    : 'bg-white/10 text-sky-100 hover:bg-white/20'
                }`}
              >
                {step === 2 ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                ) : (
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#095c7b]/15 text-[10px] font-bold">
                    1
                  </span>
                )}
                <span>Rate Comparison</span>
              </button>

              <ArrowRight className="h-3.5 w-3.5 text-sky-200/60 shrink-0" aria-hidden="true" />

              <button
                type="button"
                onClick={() => goToStep(2)}
                aria-current={step === 2 ? 'step' : undefined}
                className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eaf143] ${
                  step === 2
                    ? 'bg-[#eaf143] text-[#095c7b] shadow-xs'
                    : 'bg-white/10 text-sky-100 hover:bg-white/20'
                }`}
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                    step === 2 ? 'bg-[#095c7b]/15' : 'bg-white/15'
                  }`}
                >
                  2
                </span>
                <span>Uninvoiced Customers &amp; Lock</span>
              </button>
            </div>

            {step === 2 && (
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-white font-medium">
                  <CalendarOff className="h-3 w-3 text-sky-200" aria-hidden="true" />
                  No Services: <strong>{counts.noServices}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-400/20 px-2.5 py-1 text-rose-100 font-medium">
                  <Ban className="h-3 w-3 text-rose-200" aria-hidden="true" />
                  Cancel: <strong>{counts.cancel}</strong>
                </span>
                {counts.missingCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-400/20 px-2.5 py-1 text-amber-100 font-medium">
                    <UserPlus className="h-3 w-3 text-[#eaf143]" aria-hidden="true" />
                    Missing: <strong>{counts.missingCount}</strong>
                  </span>
                )}
              </div>
            )}
          </nav>
        </DialogHeader>

        {/* Scrollable Body */}
        <div ref={scrollBodyRef} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {step === 1 ? (
            <div className="space-y-4">
              {/* Unified 3-Column Financial Comparison Strip */}
              <section
                aria-label="Current month vs past 3 months average summary"
                className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {billingMonthLabel} vs. Past 3 Months Average
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Compare this month&apos;s invoicing volume and customer rates against your 3-month baseline before continuing.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200">
                  {/* Metric 1: Monthly Total */}
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">Monthly Total Invoiced</span>
                      {threeMonthComparison.totalDiffPct !== null && (
                        <Badge
                          variant="outline"
                          className={`text-[11px] font-bold tabular-nums gap-1 ${
                            threeMonthComparison.totalDiff >= 0
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {threeMonthComparison.totalDiff >= 0 ? (
                            <TrendingUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <TrendingDown className="h-3 w-3" aria-hidden="true" />
                          )}
                          {threeMonthComparison.totalDiff >= 0 ? '+' : ''}
                          {threeMonthComparison.totalDiffPct.toFixed(1)}%
                        </Badge>
                      )}
                    </div>
                    <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      ${totalInvoicedAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      3-Mo Avg:{' '}
                      <strong className="text-slate-800">
                        ${threeMonthComparison.avg3MonthTotal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>{' '}
                      <span className={threeMonthComparison.totalDiff >= 0 ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                        ({threeMonthComparison.totalDiff >= 0 ? '+' : '-'}$
                        {Math.abs(threeMonthComparison.totalDiff).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </span>
                    </div>
                  </div>

                  {/* Metric 2: Avg Invoice Rate per Customer */}
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">Avg Rate / Customer</span>
                      {threeMonthComparison.perCustomerDiffPct !== null && (
                        <Badge
                          variant="outline"
                          className={`text-[11px] font-bold tabular-nums gap-1 ${
                            threeMonthComparison.perCustomerDiff >= 0
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {threeMonthComparison.perCustomerDiff >= 0 ? (
                            <TrendingUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <TrendingDown className="h-3 w-3" aria-hidden="true" />
                          )}
                          {threeMonthComparison.perCustomerDiff >= 0 ? '+' : ''}
                          {threeMonthComparison.perCustomerDiffPct.toFixed(1)}%
                        </Badge>
                      )}
                    </div>
                    <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      ${threeMonthComparison.currentPerCustomer.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      3-Mo Avg:{' '}
                      <strong className="text-slate-800">
                        ${threeMonthComparison.avg3MonthPerCustomer.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </strong>{' '}
                      <span className={threeMonthComparison.perCustomerDiff >= 0 ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
                        ({threeMonthComparison.perCustomerDiff >= 0 ? '+' : '-'}$
                        {Math.abs(threeMonthComparison.perCustomerDiff).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                      </span>
                    </div>
                  </div>

                  {/* Metric 3: Customers Invoiced */}
                  <div className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">Customers Invoiced</span>
                      <Badge
                        variant="outline"
                        className="text-[11px] font-bold tabular-nums bg-sky-50 text-[#095c7b] border-sky-200"
                      >
                        {totalSignedCustomers > 0
                          ? `${Math.round((invoicedCustomersCount / totalSignedCustomers) * 100)}% of Signed`
                          : '0%'}
                      </Badge>
                    </div>
                    <div className="text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                      {invoicedCustomersCount}{' '}
                      <span className="text-sm font-medium text-slate-500">/ {totalSignedCustomers}</span>
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      3-Mo Avg:{' '}
                      <strong className="text-slate-800">
                        {threeMonthComparison.avg3MonthCount.toFixed(1)}
                      </strong>{' '}
                      customers/month
                    </div>
                  </div>
                </div>

                {/* 4-Month Proportional Trend Strip */}
                {(() => {
                  const maxMonthTotal = Math.max(
                    totalInvoicedAmount,
                    ...threeMonthComparison.priorMonthsSummary.map((m) => m.total),
                    1
                  );
                  return (
                    <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {threeMonthComparison.priorMonthsSummary.map((pm) => {
                          const pct = Math.max(4, Math.round((pm.total / maxMonthTotal) * 100));
                          return (
                            <div
                              key={pm.monthKey}
                              className="rounded-lg border border-slate-200 bg-white px-3 py-2 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                                <span>{pm.shortLabel}</span>
                                <span className="tabular-nums text-slate-500">{pm.count} inv</span>
                              </div>
                              <div className="text-sm font-bold text-slate-900 tabular-nums">
                                ${pm.total.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </div>
                              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-slate-400/70 transition-all duration-200"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                        <div className="rounded-lg border border-[#095c7b]/40 bg-sky-50/70 px-3 py-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-bold text-[#095c7b]">
                            <span>{billingMonthLabel}</span>
                            <span className="tabular-nums">{invoicedCustomersCount} inv</span>
                          </div>
                          <div className="text-sm font-extrabold text-[#095c7b] tabular-nums">
                            ${totalInvoicedAmount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#095c7b]/15 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#095c7b] transition-all duration-200"
                              style={{ width: `${Math.max(4, Math.round((totalInvoicedAmount / maxMonthTotal) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </section>

              {/* Per-Customer Comparison Table (shadcn Table) */}
              <section
                aria-label="Customer invoicing rate comparison"
                className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
              >
                <div className="p-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-xs">
                    <Search
                      className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <Input
                      value={rateSearchTerm}
                      onChange={(e) => setRateSearchTerm(e.target.value)}
                      placeholder="Filter customers by name or ID..."
                      aria-label="Filter customer rate comparison"
                      className="pl-9 h-8 text-xs bg-slate-50/70 focus:bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter rate comparison">
                    {(['all', 'variance', 'new'] as const).map((mode) => (
                      <Button
                        key={mode}
                        type="button"
                        size="sm"
                        variant={rateFilter === mode ? 'default' : 'outline'}
                        onClick={() => setRateFilter(mode)}
                        className={`h-7 text-[11px] px-2.5 transition-colors duration-150 ${
                          rateFilter === mode
                            ? 'bg-[#095c7b] hover:bg-[#074861] text-white'
                            : 'bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {mode === 'all'
                          ? `All (${threeMonthComparison.customerRows.length})`
                          : mode === 'variance'
                          ? 'Variance ≥ 15%'
                          : 'New This Month'}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto">
                  {filteredRateRows.length === 0 ? (
                    <div className="p-8 text-center space-y-1">
                      <p className="text-xs font-semibold text-slate-700">No matching customer records</p>
                      <p className="text-[11px] text-slate-500">
                        Try clearing your search or switching the filter above.
                      </p>
                    </div>
                  ) : (
                    <Table className="text-xs">
                      <TableHeader className="bg-slate-50 sticky top-0 z-10">
                        <TableRow className="hover:bg-slate-50">
                          <TableHead className="h-9 text-[11px] font-semibold text-slate-600 px-4">
                            Customer
                          </TableHead>
                          <TableHead className="h-9 text-[11px] font-semibold text-slate-600 text-right px-4">
                            {billingMonthLabel}
                          </TableHead>
                          <TableHead className="h-9 text-[11px] font-semibold text-slate-600 text-right px-4">
                            Past 3-Mo Avg
                          </TableHead>
                          <TableHead className="h-9 text-[11px] font-semibold text-slate-600 text-right px-4">
                            Variance
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredRateRows.slice(0, 100).map((row) => {
                          const isUp = row.diffAmount > 0.01;
                          const isDown = row.diffAmount < -0.01;
                          return (
                            <TableRow key={row.companyId} className="hover:bg-slate-50/80">
                              <TableCell className="px-4 py-2.5">
                                <div className="font-semibold text-slate-900">{row.companyName}</div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  #{row.entityId}
                                </div>
                              </TableCell>
                              <TableCell className="px-4 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                                {row.currentAmount !== null ? (
                                  `$${row.currentAmount.toFixed(2)}`
                                ) : (
                                  <span className="text-slate-400 font-normal italic">Not invoiced</span>
                                )}
                              </TableCell>
                              <TableCell className="px-4 py-2.5 text-right text-slate-700 tabular-nums">
                                {row.avg3MonthAmount !== null ? (
                                  <div>
                                    <span className="font-semibold">
                                      ${row.avg3MonthAmount.toFixed(2)}
                                    </span>
                                    <span className="text-[10px] text-slate-500 ml-1">
                                      ({row.priorMonthsCount}/3 mo)
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </TableCell>
                              <TableCell className="px-4 py-2.5 text-right tabular-nums">
                                {row.isNewThisMonth ? (
                                  <Badge className="bg-sky-100 text-[#095c7b] hover:bg-sky-100 border-0 text-[10px]">
                                    New
                                  </Badge>
                                ) : (
                                  <span
                                    className={`inline-flex items-center justify-end gap-1 font-semibold ${
                                      isUp
                                        ? 'text-emerald-700'
                                        : isDown
                                        ? 'text-rose-700'
                                        : 'text-slate-500'
                                    }`}
                                  >
                                    {isUp ? (
                                      <TrendingUp className="h-3 w-3" aria-hidden="true" />
                                    ) : isDown ? (
                                      <TrendingDown className="h-3 w-3" aria-hidden="true" />
                                    ) : (
                                      <Minus className="h-3 w-3" aria-hidden="true" />
                                    )}
                                    {row.diffAmount >= 0 ? '+' : '-'}$
                                    {Math.abs(row.diffAmount).toFixed(2)}
                                    {row.diffPercent !== null && (
                                      <span className="text-[10px] opacity-80">
                                        ({row.diffPercent >= 0 ? '+' : ''}
                                        {row.diffPercent.toFixed(0)}%)
                                      </span>
                                    )}
                                  </span>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </section>
            </div>
          ) : (
            <>
              {/* Lock Warning Banner in Step 2 */}
              <div
                role="status"
                className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-xs ${
                  isCompletedAndLocked
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  {isCompletedAndLocked ? (
                    <span>
                      <strong>Invoicing Completed &amp; Locked:</strong> All invoices for{' '}
                      <strong>{billingMonthLabel}</strong> are locked and can no longer be changed or updated.
                    </span>
                  ) : (
                    <span>
                      <strong>Final Confirmation Locks Invoices:</strong> Once you confirm and send, all{' '}
                      <strong>{billingMonthLabel}</strong> invoices will be locked and cannot be changed or updated.
                    </span>
                  )}
                </div>
              </div>

              {/* Collapsible Missing / Unlisted Company Section */}
              <section
                aria-label="Report a missing company"
                className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setShowMissingSection((prev) => !prev)}
                  aria-expanded={showMissingSection}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50/80 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-7 w-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                      <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900">
                        Can&apos;t find a customer in your list?
                      </span>
                      <span className="text-xs text-slate-500 ml-1.5 hidden sm:inline">
                        Notify IT (mailplusit@mailplus.com.au) about missing customers
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {missingCustomerItems.length > 0 && (
                      <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold tabular-nums">
                        {missingCustomerItems.length} Queued
                      </Badge>
                    )}
                    {sentToItItems.length > 0 && (
                      <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold tabular-nums">
                        {sentToItItems.length} Sent to IT
                      </Badge>
                    )}
                    {showMissingSection ? (
                      <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
                    )}
                  </div>
                </button>

                {showMissingSection && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-4 space-y-1">
                        <Label htmlFor="missing-company-name" className="text-[11px] font-semibold text-slate-700">
                          Company Name
                        </Label>
                        <Input
                          ref={missingCompanyInputRef}
                          id="missing-company-name"
                          disabled={isCompletedAndLocked || isSendingToIt}
                          value={newMissingCompanyName}
                          onChange={(e) => setNewMissingCompanyName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQueueMissingCompany();
                            }
                          }}
                          placeholder="Type missing company name..."
                          className="h-9 text-xs bg-slate-50/60 focus:bg-white border-slate-300"
                        />
                      </div>
                      <div className="sm:col-span-4 space-y-1">
                        <Label htmlFor="missing-company-notes" className="text-[11px] font-semibold text-slate-700">
                          Optional Details for IT
                        </Label>
                        <Input
                          id="missing-company-notes"
                          disabled={isCompletedAndLocked || isSendingToIt}
                          value={newMissingCompanyNotes}
                          onChange={(e) => setNewMissingCompanyNotes(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQueueMissingCompany();
                            }
                          }}
                          placeholder="e.g. Suburb, ABN, or services provided..."
                          className="h-9 text-xs bg-slate-50/60 focus:bg-white border-slate-300"
                        />
                      </div>
                      <div className="sm:col-span-4 flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isCompletedAndLocked || isSendingToIt}
                          onClick={handleQueueMissingCompany}
                          className="h-9 text-xs font-semibold border-slate-300 text-slate-700 hover:bg-slate-50 shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                          Add another
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isCompletedAndLocked || isSendingToIt}
                          onClick={handleSendMissingToIt}
                          className="flex-1 h-9 text-xs bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
                        >
                          {isSendingToIt ? (
                            <>
                              <Loader className="h-3.5 w-3.5 mr-1.5" />
                              Sending...
                            </>
                          ) : (
                            <>
                              <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                              {missingCustomerItems.length > 0
                                ? `Send ${
                                    missingCustomerItems.length +
                                    (newMissingCompanyName.trim() ? 1 : 0)
                                  } to IT`
                                : 'Send to IT'}
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    {missingCustomerItems.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-600">
                          Queued to send to IT (will be sent together in one email):
                        </p>
                        <div className="divide-y divide-slate-100">
                          {missingCustomerItems.map((item, idx) => (
                            <div
                              key={item.id}
                              className="py-2 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-2"
                            >
                              <div className="flex items-center gap-2 sm:w-5/12 min-w-0">
                                <span className="h-5 w-5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                  {idx + 1}
                                </span>
                                <Input
                                  disabled={isCompletedAndLocked || isSendingToIt}
                                  value={item.companyName}
                                  onChange={(e) =>
                                    handleUpdateMissingCustomer(item.id, 'companyName', e.target.value)
                                  }
                                  aria-label={`Missing company ${idx + 1} name`}
                                  className="h-8 text-xs font-semibold text-slate-900 bg-white border-slate-200"
                                />
                              </div>
                              <div className="sm:flex-1">
                                <Input
                                  disabled={isCompletedAndLocked || isSendingToIt}
                                  value={item.notes}
                                  onChange={(e) =>
                                    handleUpdateMissingCustomer(item.id, 'notes', e.target.value)
                                  }
                                  placeholder="Add details for IT (optional)..."
                                  aria-label={`Missing company ${idx + 1} notes`}
                                  className="h-8 text-xs text-slate-700 bg-white border-slate-200"
                                />
                              </div>
                              {!isCompletedAndLocked && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={isSendingToIt}
                                  onClick={() => handleRemoveMissingCustomer(item.id)}
                                  className="h-8 px-2.5 text-xs text-rose-700 hover:text-rose-800 hover:bg-rose-50 shrink-0 self-end sm:self-center"
                                >
                                  <Trash2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                                  Remove
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {sentToItItems.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 space-y-1.5">
                        <p className="text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
                          <MailCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                          Already Sent to IT ({billingMonthLabel}):
                        </p>
                        <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 divide-y divide-emerald-100">
                          {sentToItItems.map((item) => (
                            <div
                              key={item.id}
                              className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-900">
                                  {item.companyName}
                                </span>
                                {item.notes && (
                                  <span className="text-slate-600 ml-2">— {item.notes}</span>
                                )}
                              </div>
                              <Badge className="bg-emerald-100 text-emerald-900 hover:bg-emerald-100 border border-emerald-200 text-[10px] font-semibold shrink-0 w-fit">
                                <Check className="h-3 w-3 mr-1" aria-hidden="true" />
                                Sent {format(new Date(item.sentAt), 'd MMM, h:mm a')}
                              </Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>

          {uninvoicedCustomers.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-white p-6 text-center space-y-2 shadow-xs">
              <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" aria-hidden="true" />
              <h3 className="text-base font-bold text-emerald-950">
                All Listed Signed Customers Have Been Invoiced!
              </h3>
              <p className="text-sm text-slate-600 max-w-lg mx-auto">
                Every listed signed customer for <strong>{franchiseeName}</strong> has a submitted
                invoice for <strong>{billingMonthLabel}</strong>. Click below to send your
                completion confirmation to <strong>accounts@mailplus.com.au</strong>.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Compact Sticky Search & Bulk Action Toolbar */}
              <div className="sticky top-0 z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <div className="relative flex-1 max-w-xs">
                    <Search
                      className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <Input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={`Search ${uninvoicedCustomers.length} uninvoiced customers...`}
                      className="pl-9 h-8 text-xs bg-slate-50/70 focus:bg-white"
                    />
                  </div>
                  <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-600">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                    <span>
                      Select a reason for each uninvoiced customer below:
                    </span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {!isCompletedAndLocked && counts.unselectedMpProductsCount > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleMarkMpProductsAsNoServices}
                      className="h-8 text-xs border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-semibold tabular-nums"
                    >
                      <Package className="h-3.5 w-3.5 mr-1.5 text-indigo-600" aria-hidden="true" />
                      Mark {counts.unselectedMpProductsCount} MP Products as &ldquo;No Services&rdquo;
                    </Button>
                  )}
                  {!isCompletedAndLocked && counts.unselected > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleMarkRemainingAsNoServices}
                      className="h-8 text-xs border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 font-semibold"
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1.5 text-sky-600" aria-hidden="true" />
                      Mark {counts.unselected} Unselected as &ldquo;No Services&rdquo;
                    </Button>
                  )}
                  {!isCompletedAndLocked && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleMarkAllAsNoServices}
                      className="h-8 text-xs text-slate-600 hover:text-slate-900 font-medium"
                    >
                      All No Services
                    </Button>
                  )}
                </div>
              </div>

              {/* Uninvoiced Customer Cards */}
              <div className="space-y-2.5">
                {filteredUninvoiced.slice(0, visibleLimit).map((company, index) => {
                  const st = dispositions[company.id] || {
                    action: '',
                    notes: '',
                    cancellationReason: 'Customer no longer requires services',
                    cancellationDate: defaultEndOfMonthDate,
                  };
                  const isNoServices = st.action === 'no_services';
                  const isCancel = st.action === 'cancel';
                  const displayId =
                    company.entityId || (company as any).netsuiteId || company.id;

                  const addressFormatted = company.address
                    ? [
                        company.address.street,
                        company.address.city,
                        company.address.state,
                        company.address.zip,
                      ]
                        .filter(Boolean)
                        .join(', ')
                    : '';

                  return (
                    <div
                      key={company.id}
                      className={`rounded-xl border p-4 transition-all shadow-2xs ${
                        isCancel
                          ? 'border-rose-300 bg-white ring-1 ring-rose-200'
                          : isNoServices
                          ? 'border-sky-300 bg-white ring-1 ring-sky-100'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      {/* Row 1: Full-Width Customer Identity + Quick "Invoice Now" Link */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
                            {index + 1}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-bold text-sm sm:text-base text-slate-900 break-words leading-snug">
                                {company.companyName || 'Unnamed Customer'}
                              </h4>
                              <Badge
                                variant="outline"
                                className="font-mono text-[11px] px-2 py-0 bg-slate-50 text-slate-700 border-slate-300 shrink-0"
                              >
                                #{displayId}
                              </Badge>
                              {(company as any).cancellationRequested && (
                                <Badge
                                  variant="destructive"
                                  className="text-[10px] px-1.5 py-0 shrink-0"
                                >
                                  Cancellation Previously Requested
                                </Badge>
                              )}
                              {mpProductsByCompanyId?.[company.id] && (
                                <Badge
                                  variant="outline"
                                  className="text-[11px] px-2 py-0 bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold shrink-0 gap-1 tabular-nums"
                                >
                                  <Package className="h-3 w-3 text-indigo-600" aria-hidden="true" />
                                  MP Products Invoiced (${mpProductsByCompanyId[company.id].totalAmount.toFixed(2)})
                                </Badge>
                              )}
                            </div>

                            {addressFormatted && (
                              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                                <MapPin className="h-3 w-3 text-slate-400 shrink-0" aria-hidden="true" />
                                <span className="truncate">{addressFormatted}</span>
                              </p>
                            )}
                            {mpProductsByCompanyId?.[company.id] && (
                              <p className="text-[11px] text-indigo-800 mt-1">
                                An MP Products invoice already exists for {billingMonthLabel}. Mark &ldquo;No Services for Month&rdquo; if no courier services were provided, or click &ldquo;Invoice Now&rdquo; to add a Service invoice.
                              </p>
                            )}
                          </div>
                        </div>

                        {onInvoiceCustomer && !isCompletedAndLocked && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              onOpenChange(false);
                              onInvoiceCustomer(company);
                            }}
                            className="h-8 px-3 text-xs border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50 font-semibold shrink-0"
                            title="Create an invoice for this customer instead"
                          >
                            <FilePlus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                            Invoice Now
                          </Button>
                        )}
                      </div>

                      {/* Row 2: 2-Column Equal-Width Disposition Button Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3 pt-3 border-t border-slate-100">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isCompletedAndLocked}
                          variant={isNoServices ? 'default' : 'outline'}
                          onClick={() => handleSetAction(company.id, 'no_services')}
                          aria-pressed={isNoServices}
                          className={`h-9 text-xs justify-start px-3.5 font-semibold transition-colors duration-150 ${
                            isNoServices
                              ? 'bg-[#095c7b] hover:bg-[#074861] text-white shadow-xs'
                              : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          <CalendarOff className="h-3.5 w-3.5 mr-2 shrink-0" aria-hidden="true" />
                          <span className="truncate">No Services for Month</span>
                          {isNoServices && (
                            <Check className="h-3.5 w-3.5 ml-auto shrink-0" aria-hidden="true" />
                          )}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          disabled={isCompletedAndLocked}
                          variant={isCancel ? 'destructive' : 'outline'}
                          onClick={() => handleSetAction(company.id, 'cancel')}
                          aria-pressed={isCancel}
                          className={`h-9 text-xs justify-start px-3.5 font-semibold transition-colors duration-150 ${
                            isCancel
                              ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
                              : 'border-rose-200 bg-rose-50/40 text-rose-800 hover:bg-rose-100/70'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5 mr-2 shrink-0" aria-hidden="true" />
                          <span className="truncate">Need to Cancel</span>
                          {isCancel && (
                            <Check className="h-3.5 w-3.5 ml-auto shrink-0" aria-hidden="true" />
                          )}
                        </Button>
                      </div>

                      {/* Expanded Details for "No Services" */}
                      {isNoServices && (
                        <div className="mt-3 pt-3 border-t border-sky-100 bg-sky-50/40 -mx-4 -mb-4 px-4 py-3 rounded-b-xl flex flex-col sm:flex-row sm:items-center gap-2">
                          <Label className="text-xs font-semibold text-sky-900 shrink-0 sm:w-36">
                            Optional Note:
                          </Label>
                          <Input
                            disabled={isCompletedAndLocked}
                            value={st.notes}
                            onChange={(e) =>
                              handleUpdateField(company.id, 'notes', e.target.value)
                            }
                            placeholder={`Why were there no services in ${billingMonthLabel}? (Optional, e.g. Adhoc only, holiday closure)`}
                            className="h-8 text-xs bg-white border-sky-200"
                          />
                        </div>
                      )}

                      {/* Expanded Details for "Need to Cancel" */}
                      {isCancel && (
                        <div className="mt-3 pt-3 border-t border-rose-200 bg-rose-50/50 -mx-4 -mb-4 px-4 py-3 rounded-b-xl space-y-2.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-800">
                            <Info className="h-3.5 w-3.5 shrink-0 text-rose-700" aria-hidden="true" />
                            <span>
                              Automatically raises a formal Cancellation Request in{' '}
                              <strong>CS Requests</strong> for Customer Success to process.
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-rose-950">
                                Cancellation Reason *
                              </Label>
                              <Select
                                disabled={isCompletedAndLocked}
                                value={st.cancellationReason}
                                onValueChange={(val) =>
                                  handleUpdateField(company.id, 'cancellationReason', val)
                                }
                              >
                                <SelectTrigger className="h-8 text-xs bg-white border-rose-300">
                                  <SelectValue placeholder="Select reason..." />
                                </SelectTrigger>
                                <SelectContent>
                                  {CANCELLATION_REASON_PRESETS.map((reason) => (
                                    <SelectItem key={reason} value={reason} className="text-xs">
                                      {reason}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-rose-950">
                                Effective Last Service Date
                              </Label>
                              <Input
                                disabled={isCompletedAndLocked}
                                type="date"
                                value={st.cancellationDate}
                                onChange={(e) =>
                                  handleUpdateField(
                                    company.id,
                                    'cancellationDate',
                                    e.target.value
                                  )
                                }
                                className="h-8 text-xs bg-white border-rose-300"
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-rose-950">
                                Additional Notes for CS Team
                              </Label>
                              <Input
                                disabled={isCompletedAndLocked}
                                value={st.notes}
                                onChange={(e) =>
                                  handleUpdateField(company.id, 'notes', e.target.value)
                                }
                                placeholder="Any details for Customer Success..."
                                className="h-8 text-xs bg-white border-rose-300"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {filteredUninvoiced.length > visibleLimit && (
                  <div className="pt-2 text-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setVisibleLimit((prev) => prev + 50)}
                      className="text-xs bg-white"
                    >
                      Show more customers ({visibleLimit} of {filteredUninvoiced.length} shown)
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
            </>
          )}
        </div>

        {/* Footer */}
        <DialogFooter className="px-6 py-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600">
            {step === 1 ? (
              <span className="text-slate-700 font-medium flex items-center gap-1.5">
                <BarChart3 className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
                Step 1 of 2: Review {billingMonthLabel} vs. 3-month average, then continue to reconcile{' '}
                {uninvoicedCustomers.length} uninvoiced customer{uninvoicedCustomers.length === 1 ? '' : 's'}.
              </span>
            ) : isCompletedAndLocked ? (
              <span className="text-emerald-800 font-semibold flex items-center gap-1.5">
                <Lock className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                Completed &amp; locked for {billingMonthLabel}. Invoices cannot be changed.
              </span>
            ) : counts.unselected > 0 ? (
              <span className="text-amber-800 font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                Please select an option for {counts.unselected} remaining uninvoiced customer
                {counts.unselected === 1 ? '' : 's'} to continue.
              </span>
            ) : (
              <span className="text-emerald-800 font-semibold flex items-center gap-1.5 flex-wrap tabular-nums">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>
                  Ready to lock &amp; notify accounts@mailplus.com.au ({counts.noServices} No Services,{' '}
                  {counts.cancel} Cancel
                  {counts.missingCount > 0 ? `, ${counts.missingCount} Missing` : ''})
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step === 2 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => goToStep(1)}
                disabled={isSubmitting}
                className="bg-white"
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Back to Step 1
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="bg-white"
            >
              {isCompletedAndLocked ? 'Close' : 'Cancel'}
            </Button>
            {step === 1 ? (
              <Button
                type="button"
                onClick={() => goToStep(2)}
                className="bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
              >
                Next: Uninvoiced Customers
                <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
              </Button>
            ) : (
              !isCompletedAndLocked && (
                <Button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!canSubmit}
                  className="bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
                >
                  {isSubmitting ? (
                    <>
                      <Loader className="mr-2 h-4 w-4 animate-spin" />
                      Locking &amp; Sending...
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                      Confirm, Lock &amp; Send
                    </>
                  )}
                </Button>
              )
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
