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
} from 'lucide-react';
import { Loader } from '@/components/ui/loader';
import { endOfMonth, format, parse } from 'date-fns';

export type UninvoicedDisposition = 'no_services' | 'cancel' | '';

export interface CustomerReconciliationState {
  action: UninvoicedDisposition;
  notes: string;
  cancellationReason: string;
  cancellationDate: string;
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
  existingCompletion,
  onCompleted,
  onInvoiceCustomer,
}: CompleteMonthlyInvoicingDialogProps) {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(50);
  const [dispositions, setDispositions] = useState<Record<string, CustomerReconciliationState>>({});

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

    const initialMap: Record<string, CustomerReconciliationState> = {};
    const prevReconciliations: any[] = existingCompletion?.reconciliations || [];

    for (const c of uninvoicedCustomers) {
      const prev = prevReconciliations.find((r) => r.companyId === c.id);
      const alreadyRequestedCancel =
        (c as any).cancellationRequested === true ||
        c.customerStatus === 'Cancellation Requested';

      initialMap[c.id] = {
        action: prev?.action || (alreadyRequestedCancel ? 'cancel' : ''),
        notes: prev?.notes || '',
        cancellationReason:
          prev?.cancellationReason ||
          (c as any).cancellationReason ||
          'Customer no longer requires services',
        cancellationDate: prev?.cancellationDate || defaultEndOfMonthDate,
      };
    }
    setDispositions(initialMap);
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

    return { noServices, cancel, unselected, total: uninvoicedCustomers.length };
  }, [uninvoicedCustomers, dispositions]);

  const handleSetAction = (companyId: string, action: UninvoicedDisposition) => {
    setDispositions((prev) => ({
      ...prev,
      [companyId]: {
        ...(prev[companyId] || {
          notes: '',
          cancellationReason: 'Customer no longer requires services',
          cancellationDate: defaultEndOfMonthDate,
        }),
        action,
      },
    }));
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
        description: `Please select "No Services" or "Cancel Customer" for all ${counts.unselected} remaining uninvoiced customer(s).`,
      });
      return;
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
      const reconciliations = uninvoicedCustomers.map((c) => {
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

      toast({
        title: `Invoicing Completed for ${billingMonthLabel}`,
        description: `Notification sent to accounts@mailplus.com.au.${
          data.cancelledCount > 0
            ? ` ${data.cancelledCount} cancellation request(s) created in CS Requests.`
            : ''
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
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden border-slate-200 dark:border-slate-800">
        {/* Header */}
        <DialogHeader className="px-6 pt-6 pb-4 bg-gradient-to-r from-[#095c7b] to-[#074861] text-white shrink-0">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <MailCheck className="h-5 w-5 text-white" />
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
            <Badge className="bg-white/20 text-white hover:bg-white/25 border-0 text-xs px-3 py-1">
              {invoicedCustomersCount} / {totalSignedCustomers} Invoiced
            </Badge>
          </div>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Summary KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Signed Customers
              </p>
              <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {totalSignedCustomers}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Invoiced ({billingMonthLabel})
              </p>
              <div className="flex items-baseline justify-between mt-1">
                <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                  {invoicedCustomersCount}
                </p>
                <span className="text-xs font-semibold text-emerald-600">
                  ${totalInvoicedAmount.toFixed(2)}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Not Invoiced
              </p>
              <p className="text-2xl font-bold text-amber-700 dark:text-amber-300 mt-1">
                {uninvoicedCustomers.length}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/60 dark:bg-rose-950/20 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                Marked to Cancel
              </p>
              <div className="flex items-baseline justify-between mt-1">
                <p className="text-2xl font-bold text-rose-700 dark:text-rose-300">
                  {counts.cancel}
                </p>
                <span className="text-[11px] font-medium text-rose-600">→ CS Requests</span>
              </div>
            </div>
          </div>

          {uninvoicedCustomers.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 p-6 text-center space-y-2">
              <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
              <h3 className="text-base font-bold text-emerald-900 dark:text-emerald-200">
                All Signed Customers Have Been Invoiced!
              </h3>
              <p className="text-sm text-emerald-700 dark:text-emerald-300 max-w-lg mx-auto">
                Every signed customer for <strong>{franchiseeName}</strong> has a submitted invoice
                for <strong>{billingMonthLabel}</strong>. Click below to send your completion
                confirmation to <strong>accounts@mailplus.com.au</strong>.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Instructions Banner */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-900/60 p-4 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1 flex-1">
                  <p className="font-bold text-sm">
                    Reconcile {uninvoicedCustomers.length} Uninvoiced Customer
                    {uninvoicedCustomers.length === 1 ? '' : 's'} Before Sending Notification
                  </p>
                  <p className="leading-relaxed">
                    Please review the customers below that were <strong>not invoiced</strong> for{' '}
                    <strong>{billingMonthLabel}</strong>. For each customer, select whether they{' '}
                    <strong>had no services for the month</strong> or{' '}
                    <strong>need to be cancelled</strong>. Customers marked to be cancelled will
                    automatically create a cancellation request in the{' '}
                    <strong>CS Requests</strong> page.
                  </p>
                </div>
              </div>

              {/* Filter & Bulk Action Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="relative flex-1 max-w-xs">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter uninvoiced customers..."
                    className="pl-9 h-9 text-xs bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {counts.unselected > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleMarkRemainingAsNoServices}
                      className="h-8 text-xs border-sky-200 bg-sky-50/70 hover:bg-sky-100 text-sky-800"
                    >
                      <Sparkles className="h-3.5 w-3.5 mr-1.5 text-sky-600" />
                      Mark {counts.unselected} Unselected as &ldquo;No Services&rdquo;
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleMarkAllAsNoServices}
                    className="h-8 text-xs text-slate-600 hover:text-slate-900"
                  >
                    All No Services
                  </Button>
                </div>
              </div>

              {/* Uninvoiced Customer Rows */}
              <div className="space-y-2.5">
                {filteredUninvoiced.slice(0, visibleLimit).map((company) => {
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

                  return (
                    <div
                      key={company.id}
                      className={`rounded-xl border p-4 transition-all ${
                        isCancel
                          ? 'border-rose-300 bg-rose-50/40 dark:border-rose-900/70 dark:bg-rose-950/20'
                          : isNoServices
                          ? 'border-sky-200 bg-sky-50/30 dark:border-sky-900/60 dark:bg-sky-950/15'
                          : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                        {/* Customer Identity */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Building2 className="h-4 w-4 text-slate-400 shrink-0" />
                            <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                              {company.companyName}
                            </span>
                            <Badge
                              variant="outline"
                              className="font-mono text-[10px] px-1.5 py-0 text-slate-500"
                            >
                              #{displayId}
                            </Badge>
                            {(company as any).cancellationRequested && (
                              <Badge
                                variant="destructive"
                                className="text-[10px] px-1.5 py-0"
                              >
                                Cancellation Previously Requested
                              </Badge>
                            )}
                          </div>
                          {company.address && (
                            <p className="text-xs text-slate-500 mt-0.5 truncate pl-6">
                              {[
                                company.address. street,
                                company.address.city,
                                company.address.state,
                                company.address.zip,
                              ]
                                .filter(Boolean)
                                .join(', ')}
                            </p>
                          )}
                        </div>

                        {/* Action Selection Buttons */}
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {onInvoiceCustomer && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                onOpenChange(false);
                                onInvoiceCustomer(company);
                              }}
                              className="h-8 text-xs text-[#095c7b] hover:text-[#074861] hover:bg-sky-50"
                              title="Create an invoice for this customer instead"
                            >
                              <FilePlus className="h-3.5 w-3.5 mr-1" />
                              Invoice Now
                            </Button>
                          )}

                          <Button
                            type="button"
                            size="sm"
                            variant={isNoServices ? 'default' : 'outline'}
                            onClick={() => handleSetAction(company.id, 'no_services')}
                            className={
                              isNoServices
                                ? 'h-8 text-xs bg-[#095c7b] hover:bg-[#074861] text-white shadow-sm'
                                : 'h-8 text-xs border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300'
                            }
                          >
                            <CalendarOff className="h-3.5 w-3.5 mr-1.5" />
                            No Services for Month
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            variant={isCancel ? 'destructive' : 'outline'}
                            onClick={() => handleSetAction(company.id, 'cancel')}
                            className={
                              isCancel
                                ? 'h-8 text-xs bg-rose-600 hover:bg-rose-700 text-white shadow-sm'
                                : 'h-8 text-xs border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400'
                            }
                          >
                            <Ban className="h-3.5 w-3.5 mr-1.5" />
                            Need to Cancel
                          </Button>
                        </div>
                      </div>

                      {/* Expanded Details for "No Services" */}
                      {isNoServices && (
                        <div className="mt-3 pt-3 border-t border-sky-200/60 dark:border-sky-900/40 flex flex-col sm:flex-row sm:items-center gap-2">
                          <Label className="text-xs text-slate-600 dark:text-slate-400 shrink-0 sm:w-36">
                            Optional Note:
                          </Label>
                          <Input
                            value={st.notes}
                            onChange={(e) =>
                              handleUpdateField(company.id, 'notes', e.target.value)
                            }
                            placeholder={`Why were there no services in ${billingMonthLabel}? (Optional, e.g. Adhoc only, holiday closure)`}
                            className="h-8 text-xs bg-white dark:bg-slate-900"
                          />
                        </div>
                      )}

                      {/* Expanded Details for "Need to Cancel" */}
                      {isCancel && (
                        <div className="mt-3 pt-3 border-t border-rose-200/80 dark:border-rose-900/50 space-y-3">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
                            <Info className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              This will automatically raise a formal Cancellation Request in the{' '}
                              <strong>CS Requests</strong> page for Customer Success to process.
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-rose-900 dark:text-rose-200">
                                Cancellation Reason *
                              </Label>
                              <Select
                                value={st.cancellationReason}
                                onValueChange={(val) =>
                                  handleUpdateField(company.id, 'cancellationReason', val)
                                }
                              >
                                <SelectTrigger className="h-8 text-xs bg-white dark:bg-slate-900 border-rose-200">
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
                              <Label className="text-[11px] font-semibold text-rose-900 dark:text-rose-200">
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
                                className="h-8 text-xs bg-white dark:bg-slate-900 border-rose-200"
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-rose-900 dark:text-rose-200">
                                Additional Notes for CS Team
                              </Label>
                              <Input
                                value={st.notes}
                                onChange={(e) =>
                                  handleUpdateField(company.id, 'notes', e.target.value)
                                }
                                placeholder="Any details for Customer Success..."
                                className="h-8 text-xs bg-white dark:bg-slate-900 border-rose-200"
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
                      className="text-xs"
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
        <DialogFooter className="px-6 py-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            {counts.unselected > 0 ? (
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                Please select a reason for {counts.unselected} remaining uninvoiced customer
                {counts.unselected === 1 ? '' : 's'} to continue.
              </span>
            ) : (
              <span className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                Ready to notify accounts@mailplus.com.au ({counts.noServices} No Services,{' '}
                {counts.cancel} Cancellation Request{counts.cancel === 1 ? '' : 's'})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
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
                  <Send className="mr-2 h-4 w-4" />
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

