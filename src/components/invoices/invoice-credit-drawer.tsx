'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { AlertCircle, ExternalLink, Loader2, ReceiptText, RotateCcw } from 'lucide-react';
import type { SearchableInvoiceItem } from '@/app/api/invoices/search/route';
import type { ServiceCatalogItem } from '@/lib/invoice-services-catalog';
import {
  buildCreditLineDrafts,
  computeCreditSummary,
  getDuplicateSelectedItemIds,
  isCreditFuelSurchargeLine,
  round2,
  validateAndBuildCreditPayloadLines,
  type CreditLineDraft,
} from '@/lib/credit-memo-draft-utils';
import { CreditFuelSurchargeCard } from '@/components/invoices/credit-fuel-surcharge-card';
import { useCreditFuelSurcharge } from '@/hooks/use-credit-fuel-surcharge';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';

interface InvoiceCreditDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: SearchableInvoiceItem | null;
  catalogItems?: ServiceCatalogItem[];
  onSuccess?: (result: {
    invoiceDocId: string;
    companyId: string;
    creditMemoId: string;
    creditMemoNumber: string;
    invoicePatch: Record<string, any>;
  }) => void;
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
  Open: 'bg-amber-50 text-amber-800 border-amber-200',
  Partial: 'bg-sky-50 text-sky-800 border-sky-200',
  Credited: 'bg-teal-50 text-teal-800 border-teal-200',
  Paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Voided: 'bg-red-50 text-red-800 border-red-200',
};

const REASON_CHIPS = [
  'Service not performed',
  'Billing rate adjustment',
  'Duplicate charge',
  'Customer goodwill credit',
];

function formatCurrency(val: number): string {
  return `$${Number(val || 0).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function InvoiceCreditDrawer({
  open,
  onOpenChange,
  invoice,
  catalogItems = [],
  onSuccess,
}: InvoiceCreditDrawerProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [lines, setLines] = useState<CreditLineDraft[]>([]);
  const [memo, setMemo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmStep, setConfirmStep] = useState(false);
  const [allowOverCreditOverride, setAllowOverCreditOverride] = useState(false);

  const fuelSurcharge = useCreditFuelSurcharge({
    open,
    companyId: invoice?.companyId,
    invoice,
    lines,
    setLines,
    user,
  });

  useEffect(() => {
    if (!open || !invoice) return;
    const shouldAutoSelect =
      invoice.status === 'Open' && invoice.creditedAmount <= 0.01;
    setLines(
      buildCreditLineDrafts(invoice, catalogItems, {
        autoSelect: shouldAutoSelect,
      })
    );
    setMemo('');
    setSubmitError(null);
    setConfirmStep(false);
    setAllowOverCreditOverride(false);
  }, [open, invoice, catalogItems]);

  const duplicateSelectedItemIds = useMemo(
    () => getDuplicateSelectedItemIds(lines),
    [lines]
  );

  const totals = useMemo(
    () => computeCreditSummary(lines, invoice?.totalAmountIncGst || 0),
    [lines, invoice?.totalAmountIncGst]
  );

  const remainingCreditable = useMemo(() => {
    if (!invoice) return 0;
    return Math.max(0, round2(invoice.totalAmountIncGst - invoice.creditedAmount));
  }, [invoice]);

  const isOverCredit = totals.incGst > remainingCreditable + 0.01;
  const isLockedStatus =
    invoice?.status === 'Credited' || invoice?.status === 'Voided';
  const hasUnsavedChanges = useMemo(() => {
    if (memo.trim().length > 0) return true;
    return lines.some(
      (l) =>
        Number(l.qty) !== l.originalQty ||
        round2(Number(l.rate)) !== round2(l.originalRate)
    );
  }, [lines, memo]);

  const handleDrawerOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isSubmitting) return;
    if (!nextOpen && hasUnsavedChanges && !confirmStep) {
      // Require explicit Cancel/Close or second click if user edited values
      const confirmed = window.confirm(
        'You have unsaved credit memo edits. Discard changes and close?'
      );
      if (!confirmed) return;
    }
    setConfirmStep(false);
    onOpenChange(nextOpen);
  };

  const updateLine = (index: number, patch: Partial<CreditLineDraft>) => {
    setConfirmStep(false);
    setLines((prev) => {
      const next = prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
      const target = prev[index];
      return target && isCreditFuelSurchargeLine(target)
        ? next
        : fuelSurcharge.recalculateLines(next);
    });
  };

  const resetLineToOriginal = (index: number) => {
    setConfirmStep(false);
    setLines((prev) => {
      const next = prev.map((item, idx) =>
        idx === index
          ? {
              ...item,
              qty: String(item.originalQty),
              rate: item.originalRate.toFixed(2),
            }
          : item
      );
      const target = prev[index];
      return target && isCreditFuelSurchargeLine(target)
        ? next
        : fuelSurcharge.recalculateLines(next);
    });
  };

  const selectAllEligible = (selected: boolean) => {
    setLines((prev) => {
      const next = prev.map((l) => (l.itemId ? { ...l, selected } : l));
      return fuelSurcharge.recalculateLines(next);
    });
  };

  const applyReasonChip = (reason: string) => {
    setMemo((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return reason;
      if (trimmed.toLowerCase().includes(reason.toLowerCase())) return prev;
      return `${trimmed} — ${reason}`;
    });
  };

  const handleSubmit = async () => {
    if (!invoice) return;
    if (!invoice.companyId || !invoice.docId) {
      setSubmitError('Missing company or invoice identifier.');
      return;
    }
    if (!invoice.invoiceInternalId) {
      setSubmitError(
        'This invoice does not have a NetSuite Internal ID and cannot be credited via API.'
      );
      return;
    }

    const validation = validateAndBuildCreditPayloadLines(
      lines,
      duplicateSelectedItemIds
    );
    if (!validation.ok) {
      setSubmitError(validation.error);
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const token = user ? await user.getIdToken() : '';
      const res = await fetch('/api/credit-memos/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          companyId: invoice.companyId,
          invoiceDocId: invoice.docId,
          memo: memo.trim() || undefined,
          lines: validation.payloadLines,
          fuelSurchargePercent: fuelSurcharge.appliedRateNum,
          fuelSurchargeSource: fuelSurcharge.isOverridden
            ? 'credit_manual_override'
            : fuelSurcharge.resolvedRate?.source,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to raise credit memo in NetSuite.');
      }

      toast({
        title: `Credit Memo ${data.creditMemoNumber} Raised`,
        description: `Created in NetSuite (ID: ${data.creditMemoId}) and synced to ${invoice.invoiceNumber}.`,
      });

      onSuccess?.({
        invoiceDocId: invoice.docId,
        companyId: invoice.companyId,
        creditMemoId: data.creditMemoId,
        creditMemoNumber: data.creditMemoNumber,
        invoicePatch: data.invoicePatch || {},
      });
      onOpenChange(false);
    } catch (err: any) {
      const msg = err?.message || 'Failed to raise credit memo.';
      setSubmitError(msg);
      toast({
        variant: 'destructive',
        title: 'Credit Memo Failed',
        description: msg,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleDrawerOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[660px] flex flex-col p-0 bg-white border-l border-slate-200 gap-0"
      >
        {/* Header */}
        <SheetHeader className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 text-left">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <ReceiptText className="h-5 w-5 text-[#095c7b] shrink-0" />
              <SheetTitle className="text-lg font-bold text-slate-900 tabular-nums truncate">
                {invoice?.invoiceNumber || 'Invoice Credit'}
              </SheetTitle>
              {invoice && (
                <Badge
                  variant="outline"
                  className={`text-[11px] font-semibold shrink-0 ${
                    STATUS_BADGE_CLASSES[invoice.status] ||
                    'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {invoice.status}
                </Badge>
              )}
            </div>
            {invoice?.companyId && (
              <Link
                href={`/leads/${invoice.companyId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#095c7b] hover:underline shrink-0"
              >
                Customer Profile
                <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
          <SheetDescription className="text-xs text-slate-600">
            {invoice
              ? `${invoice.companyName} · ${invoice.franchiseeName}${
                  invoice.invoiceInternalId
                    ? ` · NS #${invoice.invoiceInternalId}`
                    : ' · Missing NetSuite ID'
                }`
              : 'Select an invoice to process a credit memo.'}
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Body */}
        {invoice && (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
            {/* 3-Metric Balance Strip */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                  Original Total
                </div>
                <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                  {formatCurrency(invoice.totalAmountIncGst)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                  Already Credited
                </div>
                <div className="text-base font-bold text-[#095c7b] tabular-nums mt-0.5">
                  {formatCurrency(invoice.creditedAmount)}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                <div className="text-[11px] font-medium text-emerald-700 uppercase tracking-wide">
                  Remaining Creditable
                </div>
                <div className="text-base font-bold text-emerald-800 tabular-nums mt-0.5">
                  {formatCurrency(remainingCreditable)}
                </div>
              </div>
            </div>

            {/* Existing Applied Credit Memos */}
            {invoice.creditMemos && invoice.creditMemos.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 space-y-2">
                <div className="text-xs font-semibold text-amber-900">
                  Previously Applied Credit Memos ({invoice.creditMemos.length})
                </div>
                <div className="space-y-1.5">
                  {invoice.creditMemos.map((cm, idx) => (
                    <div
                      key={`${cm.creditMemoId || idx}`}
                      className="flex items-center justify-between gap-2 bg-white/90 rounded px-2.5 py-1.5 border border-amber-200/80 text-xs text-amber-950"
                    >
                      <span className="truncate">
                        <strong>{cm.creditMemoNumber || cm.creditMemoId}</strong>
                        {cm.creditDate ? ` · ${cm.creditDate}` : ''}
                        {cm.memo ? ` · ${cm.memo}` : ''}
                      </span>
                      <span className="font-semibold tabular-nums shrink-0">
                        {formatCurrency(cm.amountIncGst)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Missing NetSuite Internal ID Warning */}
            {!invoice.invoiceInternalId && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex items-start gap-2 text-xs text-red-800">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  This invoice has no NetSuite Internal ID. Sync the invoice from
                  NetSuite before raising a credit memo.
                </span>
              </div>
            )}

            {/* Line Items Builder */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Line Items to Credit
                  </h3>
                  <p className="text-xs text-slate-500">
                    Adjust quantity or rate for partial credits. Lines without a
                    NetSuite Item ID are locked.
                  </p>
                </div>
                {!isLockedStatus && (
                  <div className="flex items-center gap-2 shrink-0 text-xs">
                    <button
                      type="button"
                      onClick={() => selectAllEligible(true)}
                      className="font-medium text-[#095c7b] hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => selectAllEligible(false)}
                      className="font-medium text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {lines.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 text-center">
                  No line items found on this invoice.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                  {lines.map((line, idx) => {
                    const qtyNum = Number(line.qty);
                    const rateNum = Number(line.rate);
                    const lineEx =
                      line.selected && Number.isFinite(qtyNum) && Number.isFinite(rateNum)
                        ? round2(Math.max(0, qtyNum) * Math.max(0, rateNum))
                        : 0;
                    const lineInc =
                      line.gstApplicable === 'Yes'
                        ? round2(lineEx * 1.1)
                        : lineEx;
                    const isDup =
                      line.selected &&
                      Boolean(line.itemId) &&
                      duplicateSelectedItemIds.has(line.itemId);
                    const isDisabled = !line.itemId || isLockedStatus;

                    return (
                      <div
                        key={line.key}
                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isDisabled ? 'bg-slate-50/80 opacity-70' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <Checkbox
                            checked={line.selected}
                            disabled={isDisabled}
                            onCheckedChange={(checked) =>
                              updateLine(idx, { selected: Boolean(checked) })
                            }
                            className="mt-0.5"
                            aria-label={`Select ${line.itemName}`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {line.itemName}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              {line.itemId ? (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                  NS Item #{line.itemId}
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-50 text-red-700">
                                  Missing NetSuite Item ID
                                </span>
                              )}
                              <span className="text-[10px] text-slate-500">
                                {line.gstApplicable === 'Yes'
                                  ? 'GST 10%'
                                  : 'GST Free'}
                              </span>
                              {isDup && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-red-50 text-red-700">
                                  Duplicate Item ID
                                </span>
                              )}
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                Orig: {line.originalQty} × {formatCurrency(line.originalRate)}
                              </span>
                              {(Number(line.qty) !== line.originalQty ||
                                round2(Number(line.rate)) !== round2(line.originalRate)) && (
                                <button
                                  type="button"
                                  onClick={() => resetLineToOriginal(idx)}
                                  className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#095c7b] hover:underline cursor-pointer"
                                  title="Reset line to original invoice qty and rate"
                                >
                                  <RotateCcw className="h-2.5 w-2.5" />
                                  Reset
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                          <div>
                            <label className="block text-[10px] text-slate-500">
                              Qty
                            </label>
                            <Input
                              type="number"
                              min="0"
                              step="any"
                              value={line.qty}
                              disabled={isDisabled || !line.selected}
                              onChange={(e) =>
                                updateLine(idx, { qty: e.target.value })
                              }
                              className="w-16 h-8 text-xs text-right tabular-nums px-2"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">
                              Rate
                            </label>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={line.rate}
                              disabled={isDisabled || !line.selected}
                              onChange={(e) =>
                                updateLine(idx, { rate: e.target.value })
                              }
                              className="w-20 h-8 text-xs text-right tabular-nums px-2"
                            />
                          </div>
                          <div className="w-20 text-right">
                            <div className="text-[10px] text-slate-500">
                              Inc GST
                            </div>
                            <div className="text-xs font-semibold text-slate-900 tabular-nums">
                              {formatCurrency(lineInc)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Historical Fuel Surcharge Rate & Credit-Only Override */}
            {!isLockedStatus && (
              <CreditFuelSurchargeCard
                loading={fuelSurcharge.loading}
                hasFuelLine={fuelSurcharge.hasFuelLine}
                resolvedRate={fuelSurcharge.resolvedRate}
                appliedRateInput={fuelSurcharge.appliedRateInput}
                isOverridden={fuelSurcharge.isOverridden}
                nonFuelExGst={fuelSurcharge.nonFuelExGst}
                fuelAmountExGst={fuelSurcharge.fuelAmountExGst}
                disabled={isSubmitting}
                onRateInputChange={fuelSurcharge.handleRateInputChange}
                onResetToHistorical={fuelSurcharge.handleResetToHistorical}
              />
            )}

            {/* Memo / Reason */}
            {!isLockedStatus && (
              <div className="space-y-2">
                <label
                  htmlFor="drawer-credit-memo"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Credit Memo Reason / Note (sent to NetSuite)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {REASON_CHIPS.map((reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => applyReasonChip(reason)}
                      className="px-2.5 py-1 text-[11px] rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                    >
                      + {reason}
                    </button>
                  ))}
                </div>
                <Textarea
                  id="drawer-credit-memo"
                  rows={2}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="Optional reason for credit memo..."
                  className="text-sm"
                />
              </div>
            )}

            {isOverCredit && !isLockedStatus && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>
                    Credit total ({formatCurrency(totals.incGst)}) exceeds the
                    remaining creditable balance (
                    {formatCurrency(remainingCreditable)}).
                  </span>
                </div>
                <label className="flex items-center gap-2 pl-6 font-medium cursor-pointer">
                  <Checkbox
                    checked={allowOverCreditOverride}
                    onCheckedChange={(checked) =>
                      setAllowOverCreditOverride(Boolean(checked))
                    }
                  />
                  <span>I confirm this credit intentionally exceeds the remaining balance</span>
                </label>
              </div>
            )}

            {duplicateSelectedItemIds.size > 0 && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  NetSuite only allows each Item ID once per credit memo. Deselect
                  the duplicate item line before submitting.
                </span>
              </div>
            )}

            {submitError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}
          </div>
        )}

        {/* Sticky Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <div className="flex items-center gap-4 tabular-nums">
              <span>
                Ex GST:{' '}
                <strong className="text-slate-900">
                  {formatCurrency(totals.exGst)}
                </strong>
              </span>
              <span>
                GST:{' '}
                <strong className="text-slate-900">
                  {formatCurrency(totals.gst)}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="secondary"
                className="text-[11px] font-semibold"
              >
                {totals.creditType} Credit
              </Badge>
              <span className="text-sm font-bold text-slate-900 tabular-nums">
                Total:{' '}
                <span className="text-[#095c7b]">
                  {formatCurrency(totals.incGst)}
                </span>
              </span>
            </div>
          </div>

          {confirmStep && !isLockedStatus && (
            <div className="rounded-lg border border-[#095c7b]/30 bg-[#095c7b]/5 px-3.5 py-2.5 text-xs text-slate-800 flex items-center justify-between gap-2">
              <span>
                Confirm live NetSuite credit memo of{' '}
                <strong className="text-[#095c7b] tabular-nums">
                  {formatCurrency(totals.incGst)}
                </strong>{' '}
                for <strong>{invoice?.invoiceNumber}</strong>?
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                confirmStep ? setConfirmStep(false) : handleDrawerOpenChange(false)
              }
              disabled={isSubmitting}
            >
              {confirmStep ? 'Back' : 'Close'}
            </Button>
            {!isLockedStatus && !confirmStep && (
              <Button
                type="button"
                onClick={() => setConfirmStep(true)}
                disabled={
                  isSubmitting ||
                  !invoice?.invoiceInternalId ||
                  totals.selectedCount === 0 ||
                  totals.incGst <= 0 ||
                  duplicateSelectedItemIds.size > 0 ||
                  (isOverCredit && !allowOverCreditOverride)
                }
                className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                Review &amp; Raise Credit Memo
              </Button>
            )}
            {!isLockedStatus && confirmStep && (
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Creating in NetSuite...
                  </>
                ) : (
                  'Confirm & Raise in NetSuite'
                )}
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
