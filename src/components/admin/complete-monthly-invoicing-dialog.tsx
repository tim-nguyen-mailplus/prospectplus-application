'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { Lead } from '@/lib/types';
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
} from 'lucide-react';
import type { MpProductsMonthSummary } from '@/services/firebase';
import { Loader } from '@/components/ui/loader';
import { endOfMonth, format, parse } from 'date-fns';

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
  mpProductsByCompanyId,
  existingCompletion,
  onCompleted,
  onInvoiceCustomer,
}: CompleteMonthlyInvoicingDialogProps) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [dispositions, setDispositions] = useState<Record<string, CustomerReconciliationState>>({});
  const [missingCustomerItems, setMissingCustomerItems] = useState<MissingCustomerAssistanceItem[]>(
    []
  );
  const [newMissingCompanyName, setNewMissingCompanyName] = useState('');
  const [newMissingCompanyNotes, setNewMissingCompanyNotes] = useState('');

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
  }, [open, uninvoicedCustomers, existingCompletion, defaultEndOfMonthDate]);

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

  const handleAddMissingCompany = () => {
    const trimmedName = newMissingCompanyName.trim();
    if (!trimmedName) {
      toast({
        variant: 'destructive',
        title: 'Company Name Required',
        description: 'Please enter the company name before adding it to your list.',
      });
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

  const canSubmit = counts.unselected === 0 && !isSubmitting;

  const handleSubmit = async () => {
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
        <DialogHeader className="px-6 pt-5 pb-4 bg-gradient-to-r from-[#095c7b] to-[#074861] text-white shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pr-6">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <MailCheck className="h-5 w-5 text-[#eaf143]" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-lg font-bold text-white">
                  Complete Monthly Invoicing — {billingMonthLabel}
                </DialogTitle>
                <DialogDescription className="text-sky-100 text-xs mt-0.5">
                  Franchisee: <strong className="text-white">{franchiseeName}</strong> &bull; Sends
                  completion notification to{' '}
                  <strong className="text-white">accounts@mailplus.com.au</strong>
                </DialogDescription>
              </div>
            </div>

            {/* Compact Live Summary Strip in Header */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge className="bg-emerald-500/20 text-emerald-100 border border-emerald-400/30 text-xs px-2.5 py-1 font-semibold">
                {invoicedCustomersCount} / {totalSignedCustomers} Invoiced ($
                {totalInvoicedAmount.toFixed(0)})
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
            </div>
          </div>

          {/* Live Disposition Tally Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-3 border-t border-white/15 text-xs">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="text-sky-100/90 font-medium">Summary:</span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-0.5 text-white font-medium">
                <CalendarOff className="h-3 w-3 text-sky-200" aria-hidden="true" />
                No Services: <strong>{counts.noServices}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-400/20 px-2.5 py-0.5 text-rose-100 font-medium">
                <Ban className="h-3 w-3 text-rose-200" aria-hidden="true" />
                Cancel: <strong>{counts.cancel}</strong>
              </span>
              {counts.missingCount > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-400/20 px-2.5 py-0.5 text-amber-100 font-medium">
                  <UserPlus className="h-3 w-3 text-[#eaf143]" aria-hidden="true" />
                  Missing Companies: <strong>{counts.missingCount}</strong>
                </span>
              )}
            </div>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Missing / Unlisted Company Section */}
          <section
            aria-label="Report a missing company"
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0 mt-0.5">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Can&apos;t find a company in your list?
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Enter any customer you serviced in {billingMonthLabel} that isn&apos;t listed below so Accounts can add them for you.
                  </p>
                </div>
              </div>
              {missingCustomerItems.length > 0 && (
                <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold shrink-0 self-start sm:self-center tabular-nums">
                  {missingCustomerItems.length} Missing {missingCustomerItems.length === 1 ? 'Company' : 'Companies'} Added
                </Badge>
              )}
            </div>

            {/* Inline Quick-Add Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
              <div className="sm:col-span-5 space-y-1">
                <Label htmlFor="missing-company-name" className="text-[11px] font-semibold text-slate-700">
                  Company Name
                </Label>
                <Input
                  id="missing-company-name"
                  value={newMissingCompanyName}
                  onChange={(e) => setNewMissingCompanyName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMissingCompany();
                    }
                  }}
                  placeholder="Type missing company name..."
                  className="h-9 text-xs bg-slate-50/60 focus:bg-white border-slate-300"
                />
              </div>
              <div className="sm:col-span-5 space-y-1">
                <Label htmlFor="missing-company-notes" className="text-[11px] font-semibold text-slate-700">
                  Optional Details for Accounts
                </Label>
                <Input
                  id="missing-company-notes"
                  value={newMissingCompanyNotes}
                  onChange={(e) => setNewMissingCompanyNotes(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMissingCompany();
                    }
                  }}
                  placeholder="e.g. Suburb, ABN, or services provided..."
                  className="h-9 text-xs bg-slate-50/60 focus:bg-white border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddMissingCompany}
                  className="w-full h-9 text-xs bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
                >
                  <Plus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Add Company
                </Button>
              </div>
            </div>

            {/* Added Missing Companies List */}
            {missingCustomerItems.length > 0 && (
              <div className="pt-2 border-t border-slate-100 divide-y divide-slate-100">
                {missingCustomerItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="py-2.5 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center gap-2"
                  >
                    <div className="flex items-center gap-2 sm:w-5/12 min-w-0">
                      <span className="h-5 w-5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>
                      <Input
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
                        value={item.notes}
                        onChange={(e) =>
                          handleUpdateMissingCustomer(item.id, 'notes', e.target.value)
                        }
                        placeholder="Add details for Accounts (optional)..."
                        aria-label={`Missing company ${idx + 1} notes`}
                        className="h-8 text-xs text-slate-700 bg-white border-slate-200"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveMissingCustomer(item.id)}
                      className="h-8 px-2.5 text-xs text-rose-700 hover:text-rose-800 hover:bg-rose-50 shrink-0 self-end sm:self-center"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Remove
                    </Button>
                  </div>
                ))}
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
                  {counts.unselectedMpProductsCount > 0 && (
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
                  {counts.unselected > 0 && (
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleMarkAllAsNoServices}
                    className="h-8 text-xs text-slate-600 hover:text-slate-900 font-medium"
                  >
                    All No Services
                  </Button>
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

                        {onInvoiceCustomer && (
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
                          variant={isNoServices ? 'default' : 'outline'}
                          onClick={() => handleSetAction(company.id, 'no_services')}
                          aria-pressed={isNoServices}
                          className={`h-9 text-xs justify-start px-3.5 font-semibold transition-all ${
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
                          variant={isCancel ? 'destructive' : 'outline'}
                          onClick={() => handleSetAction(company.id, 'cancel')}
                          aria-pressed={isCancel}
                          className={`h-9 text-xs justify-start px-3.5 font-semibold transition-all ${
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
        </div>

        {/* Footer */}
        <DialogFooter className="px-6 py-3.5 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600">
            {counts.unselected > 0 ? (
              <span className="text-amber-800 font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                Please select an option for {counts.unselected} remaining uninvoiced customer
                {counts.unselected === 1 ? '' : 's'} to continue.
              </span>
            ) : (
              <span className="text-emerald-800 font-semibold flex items-center gap-1.5 flex-wrap tabular-nums">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
                <span>
                  Ready to notify accounts@mailplus.com.au ({counts.noServices} No Services,{' '}
                  {counts.cancel} Cancel
                  {counts.missingCount > 0 ? `, ${counts.missingCount} Missing` : ''})
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="bg-white"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="bg-[#095c7b] hover:bg-[#074861] text-white font-semibold"
            >
              {isSubmitting ? (
                <>
                  <Loader className="mr-2 h-4 w-4 animate-spin" />
                  Sending & Processing...
                </>
              ) : (
                <>
                  <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                  Confirm & Notify Accounts
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
