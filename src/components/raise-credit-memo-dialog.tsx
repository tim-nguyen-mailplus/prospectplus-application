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
import { getInvoiceLineItems } from '@/lib/utils';
import { resolveServiceCatalogItem, ServiceCatalogItem } from '@/lib/invoice-services-catalog';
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

interface CreditLineDraft {
  key: string;
  selected: boolean;
  itemId: string;
  itemName: string;
  originalQty: number;
  originalRate: number;
  qty: string;
  rate: string;
  taxItem: string;
  gstApplicable: 'Yes' | 'No';
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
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

  const invoiceDocId = useMemo(() => {
    if (!invoice) return '';
    return String(
      (invoice as any).docId ||
        invoice.id ||
        (invoice as any).invoiceInternalId ||
        (invoice as any).invoiceInternalID ||
        (invoice as any).documentNumber ||
        ''
    ).trim();
  }, [invoice]);

  const invoiceNumber = useMemo(() => {
    if (!invoice) return '';
    return String(
      (invoice as any).documentNumber ||
        (invoice as any).invoiceDocumentID ||
        (invoice as any).invoiceNumber ||
        (invoice as any).tranId ||
        invoice.id ||
        ''
    ).trim();
  }, [invoice]);

  const invoiceInternalId = useMemo(() => {
    if (!invoice) return '';
    return String(
      (invoice as any).invoiceInternalId ||
        (invoice as any).invoiceInternalID ||
        (invoice as any).internalId ||
        ''
    ).trim();
  }, [invoice]);

  useEffect(() => {
    if (!isOpen || !invoice) return;

    const rawLines = getInvoiceLineItems(invoice);
    const seenIds = new Set<string>();

    const initialDrafts: CreditLineDraft[] = rawLines.map((item: any, idx: number) => {
      const itemName = String(
        item.service || item.itemName || item.name || item.description || `Item ${idx + 1}`
      ).trim();

      const catalogMatch = resolveServiceCatalogItem(
        {
          itemId: item.itemId || item.netsuiteItemId,
          service: itemName,
          itemName,
          itemCode: item.itemCode || item.code,
        },
        catalogItems
      );

      const resolvedItemId = String(
        item.itemId ||
          item.netsuiteItemId ||
          catalogMatch?.netsuiteItemId ||
          catalogMatch?.itemId ||
          ''
      ).trim();

      const qtyNum = Number(item.qty ?? item.quantity ?? 1) || 0;
      const rateNum = Number(item.rate ?? item.unitPrice ?? item.itemRate ?? 0) || 0;
      const gstApplicable: 'Yes' | 'No' =
        item.gstApplicable === 'No' ||
        item.gstApplicable === false ||
        String(item.taxItem || '').toUpperCase() === 'GSTFR' ||
        catalogMatch?.gstApplicable === 'No' ||
        catalogMatch?.gstApplicable === false
          ? 'No'
          : 'Yes';

      const taxItem = String(
        item.taxItem || (gstApplicable === 'No' ? 'GSTFR' : 'GST')
      ).trim();

      const canAutoSelect = Boolean(resolvedItemId) && !seenIds.has(resolvedItemId) && qtyNum > 0;
      if (resolvedItemId) seenIds.add(resolvedItemId);

      return {
        key: `${resolvedItemId || itemName}-${idx}`,
        selected: canAutoSelect,
        itemId: resolvedItemId,
        itemName,
        originalQty: qtyNum,
        originalRate: rateNum,
        qty: String(qtyNum),
        rate: rateNum.toFixed(2),
        taxItem,
        gstApplicable,
      };
    });

    setLines(initialDrafts);
    setMemo('');
    setSubmitError(null);
  }, [isOpen, invoice, catalogItems]);

  const duplicateSelectedItemIds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of lines) {
      if (!l.selected || !l.itemId) continue;
      counts.set(l.itemId, (counts.get(l.itemId) || 0) + 1);
    }
    const dups = new Set<string>();
    for (const [id, count] of counts.entries()) {
      if (count > 1) dups.add(id);
    }
    return dups;
  }, [lines]);

  const totals = useMemo(() => {
    let exGst = 0;
    let gst = 0;
    let selectedCount = 0;

    for (const l of lines) {
      if (!l.selected) continue;
      const qtyNum = Number(l.qty);
      const rateNum = Number(l.rate);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(rateNum) || rateNum < 0) {
        continue;
      }
      selectedCount++;
      const lineEx = round2(qtyNum * rateNum);
      const lineGst = l.gstApplicable === 'Yes' ? round2(lineEx * 0.1) : 0;
      exGst += lineEx;
      gst += lineGst;
    }

    exGst = round2(exGst);
    gst = round2(gst);
    const incGst = round2(exGst + gst);
    const invoiceTotal = round2(
      Number(
        (invoice as any)?.totalAmountIncGst ||
          (invoice as any)?.amountIncGst ||
          (invoice as any)?.total ||
          0
      )
    );
    const creditType = invoiceTotal > 0 && incGst >= invoiceTotal - 0.01 ? 'Full' : 'Partial';

    return { exGst, gst, incGst, selectedCount, creditType };
  }, [lines, invoice]);

  const updateLine = (index: number, patch: Partial<CreditLineDraft>) => {
    setLines((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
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
    if (duplicateSelectedItemIds.size > 0) {
      setSubmitError(
        'Each NetSuite Item ID can only be selected once on a credit memo.'
      );
      return;
    }

    const selectedLines = lines.filter((l) => l.selected);
    if (selectedLines.length === 0) {
      setSubmitError('Select at least one line item to credit.');
      return;
    }

    const payloadLines: Array<{
      itemId: string;
      itemName: string;
      quantity: number;
      rate: number;
      originalQuantity: number;
      originalRate: number;
      taxItem: string;
      gstApplicable: 'Yes' | 'No';
    }> = [];

    for (const l of selectedLines) {
      if (!l.itemId) {
        setSubmitError(`Line "${l.itemName}" is missing a NetSuite Item ID.`);
        return;
      }
      const qtyNum = Number(l.qty);
      const rateNum = Number(l.rate);
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        setSubmitError(`Quantity for "${l.itemName}" must be greater than 0.`);
        return;
      }
      if (!Number.isFinite(rateNum) || rateNum < 0) {
        setSubmitError(`Rate for "${l.itemName}" must be 0 or greater.`);
        return;
      }
      payloadLines.push({
        itemId: l.itemId,
        itemName: l.itemName,
        quantity: qtyNum,
        rate: rateNum,
        originalQuantity: l.originalQty,
        originalRate: l.originalRate,
        taxItem: l.taxItem,
        gstApplicable: l.gstApplicable,
      });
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
          companyId,
          invoiceDocId,
          memo: memo.trim() || undefined,
          lines: payloadLines,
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
