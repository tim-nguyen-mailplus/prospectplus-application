'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { AlertCircle, Loader2, ReceiptText } from 'lucide-react';
import type { Invoice } from '@/lib/types';
import type { ServiceCatalogItem } from '@/lib/invoice-services-catalog';
import {
  buildCreditLineDrafts,
  computeCreditSummary,
  getDuplicateSelectedItemIds,
  getInvoiceDisplayNumber,
  getInvoiceDocId,
  getInvoiceInternalId,
  getInvoiceTotalIncGst,
  isCreditFuelSurchargeLine,
  round2,
  validateAndBuildCreditPayloadLines,
  type CreditLineDraft,
} from '@/lib/credit-memo-draft-utils';
import { CreditFuelSurchargeCard } from '@/components/invoices/credit-fuel-surcharge-card';
import { useCreditFuelSurcharge } from '@/hooks/use-credit-fuel-surcharge';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';

interface RaiseCreditMemoDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
  companyId?: string;
  catalogItems?: ServiceCatalogItem[];
  onSuccess?: (result: {
    creditMemoId: string;
    creditMemoNumber: string;
    invoicePatch: Record<string, any>;
  }) => void;
}

export function RaiseCreditMemoDialog({
  isOpen,
  onOpenChange,
  invoice,
  companyId,
  catalogItems = [],
  onSuccess,
}: RaiseCreditMemoDialogProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [lines, setLines] = useState<CreditLineDraft[]>([]);
  const [memo, setMemo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fuelSurcharge = useCreditFuelSurcharge({
    open: isOpen,
    companyId,
    invoice,
    lines,
    setLines,
    user,
  });

  const invoiceDocId = useMemo(() => getInvoiceDocId(invoice), [invoice]);
  const invoiceNumber = useMemo(() => getInvoiceDisplayNumber(invoice), [invoice]);
  const invoiceInternalId = useMemo(() => getInvoiceInternalId(invoice), [invoice]);

  useEffect(() => {
    if (!isOpen || !invoice) return;
    setLines(buildCreditLineDrafts(invoice, catalogItems));
    setMemo('');
    setSubmitError(null);
  }, [isOpen, invoice, catalogItems]);

  const duplicateSelectedItemIds = useMemo(
    () => getDuplicateSelectedItemIds(lines),
    [lines]
  );

  const totals = useMemo(
    () => computeCreditSummary(lines, getInvoiceTotalIncGst(invoice)),
    [lines, invoice]
  );

  const updateLine = (index: number, patch: Partial<CreditLineDraft>) => {
    setLines((prev) => {
      const next = prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item));
      const target = prev[index];
      return target && isCreditFuelSurchargeLine(target)
        ? next
        : fuelSurcharge.recalculateLines(next);
    });
  };

  const handleSubmit = async () => {
    if (!invoice || !companyId || !invoiceDocId) {
      setSubmitError('Missing company or invoice identifier.');
      return;
    }
    if (!invoiceInternalId) {
      setSubmitError('This invoice does not have a NetSuite Internal ID.');
      return;
    }

    const validation = validateAndBuildCreditPayloadLines(lines, duplicateSelectedItemIds);
    if (!validation.ok) {
      setSubmitError(validation.error);
      return;
    }
    const payloadLines = validation.payloadLines;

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
          companyId,
          invoiceDocId,
          memo: memo.trim() || undefined,
          lines: payloadLines,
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
        description: `Created in NetSuite (ID: ${data.creditMemoId}) and synced to Firebase.`,
      });

      onSuccess?.({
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
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <ReceiptText className="h-5 w-5 text-teal-700" />
            Raise Credit Memo for Invoice #{invoiceNumber}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Select the invoice line items to credit in NetSuite. The credit memo document will be
            created in Firebase only after NetSuite confirms creation.
          </DialogDescription>
        </DialogHeader>

        {!invoiceInternalId && (
          <div className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              This invoice is missing a NetSuite Internal ID (<code>invoiceInternalId</code>) and
              cannot be credited via the NetSuite API.
            </span>
          </div>
        )}

        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600 grid grid-cols-12 gap-2 items-center">
              <div className="col-span-1">Incl.</div>
              <div className="col-span-5">Item</div>
              <div className="col-span-2 text-right">Qty</div>
              <div className="col-span-2 text-right">Rate (ex GST)</div>
              <div className="col-span-2 text-right">Line Inc GST</div>
            </div>
            <div className="divide-y divide-slate-100">
              {lines.map((line, idx) => {
                const qtyNum = Number(line.qty) || 0;
                const rateNum = Number(line.rate) || 0;
                const lineEx = round2(qtyNum * rateNum);
                const lineInc =
                  line.gstApplicable === 'Yes' ? round2(lineEx * 1.1) : lineEx;
                const missingId = !line.itemId;
                const isDup = line.selected && duplicateSelectedItemIds.has(line.itemId);

                return (
                  <div
                    key={line.key}
                    className={`px-3 py-2.5 grid grid-cols-12 gap-2 items-center text-xs ${
                      line.selected ? 'bg-white' : 'bg-slate-50/50 opacity-70'
                    }`}
                  >
                    <div className="col-span-1">
                      <Checkbox
                        checked={line.selected}
                        disabled={missingId || isSubmitting}
                        onCheckedChange={(checked) =>
                          updateLine(idx, { selected: Boolean(checked) })
                        }
                      />
                    </div>
                    <div className="col-span-5 space-y-0.5">
                      <div className="font-medium text-slate-800 leading-tight">
                        {line.itemName}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                        <span>Item ID: {line.itemId || 'Missing'}</span>
                        <span>•</span>
                        <span>{line.gstApplicable === 'Yes' ? 'GST (10%)' : 'GST Free'}</span>
                        {isDup && (
                          <Badge variant="destructive" className="text-[9px] px-1 py-0">
                            Duplicate ID
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        min="0"
                        step="1"
                        disabled={!line.selected || isSubmitting}
                        value={line.qty}
                        onChange={(e) => updateLine(idx, { qty: e.target.value })}
                        className="h-8 text-right font-mono text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={!line.selected || isSubmitting}
                        value={line.rate}
                        onChange={(e) => updateLine(idx, { rate: e.target.value })}
                        className="h-8 text-right font-mono text-xs"
                      />
                    </div>
                    <div className="col-span-2 text-right font-mono font-semibold text-slate-800">
                      ${lineInc.toFixed(2)}
                    </div>
                  </div>
                );
              })}
              {lines.length === 0 && (
                <div className="p-4 text-center text-xs text-slate-500">
                  No line items found on this invoice.
                </div>
              )}
            </div>
          </div>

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

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              Memo / Reason (optional)
            </label>
            <Textarea
              placeholder="e.g. Service not delivered on public holiday / billing adjustment"
              value={memo}
              disabled={isSubmitting}
              onChange={(e) => setMemo(e.target.value)}
              rows={2}
              className="text-xs"
            />
          </div>

          <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Badge className="bg-teal-700 text-white hover:bg-teal-700">
                {totals.creditType} Credit
              </Badge>
              <span className="text-slate-600">
                {totals.selectedCount} line{totals.selectedCount === 1 ? '' : 's'} selected
              </span>
            </div>
            <div className="flex items-center gap-4 font-mono text-slate-800">
              <span>Ex GST: ${totals.exGst.toFixed(2)}</span>
              <span>GST: ${totals.gst.toFixed(2)}</span>
              <span className="font-bold text-teal-900">
                Total Credit: -${totals.incGst.toFixed(2)}
              </span>
            </div>
          </div>

          {submitError && (
            <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={
              isSubmitting ||
              !invoiceInternalId ||
              totals.selectedCount === 0 ||
              duplicateSelectedItemIds.size > 0
            }
            onClick={handleSubmit}
            className="bg-[#095c7b] hover:bg-[#07475f] text-white font-semibold gap-1.5"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Creating in NetSuite...
              </>
            ) : (
              <>
                <ReceiptText className="h-3.5 w-3.5" />
                Raise Credit Memo
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
