'use client';

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Printer,
  CheckCircle2,
  Clock,
  ArrowRight,
  Building2,
  Store,
  FileText,
  DollarSign,
  Hash,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import type { FranchiseeBill } from '@/lib/accounting-types';
import { getInvoiceLineItemSortPriority } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';

interface FranchiseeBillDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  bill: FranchiseeBill | null;
  onPaymentCascadeUpdated?: (updatedBill: FranchiseeBill) => void;
  onViewCustomerInvoice?: (bill: FranchiseeBill) => void;
  canRecordPayment?: boolean;
}

export function FranchiseeBillDialog({
  isOpen,
  onOpenChange,
  bill,
  onPaymentCascadeUpdated,
  onViewCustomerInvoice,
  canRecordPayment = true,
}: FranchiseeBillDialogProps) {
  const { toast } = useToast();
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  if (!bill) return null;

  const isPaid = bill.status === 'Paid';

  const handleTogglePaymentStatus = async (action: 'mark_paid' | 'mark_unpaid') => {
    setIsProcessingPayment(true);
    try {
      const res = await fetch('/api/accounting/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceId: bill.linkedInvoiceId,
          billId: bill.id,
          companyId: bill.linkedCompanyId,
          action,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update payment status');
      }

      toast({
        title:
          action === 'mark_paid'
            ? 'Invoice & Franchisee Bill Paid'
            : 'Reverted to Awaiting Payment',
        description: data.message,
      });

      if (data.bill && onPaymentCascadeUpdated) {
        onPaymentCascadeUpdated(data.bill);
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Payment Update Failed',
        description: err?.message || 'Could not update payment status.',
      });
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader className="border-b border-slate-200 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <DialogTitle className="text-xl font-bold text-[#095c7b]">
                  Franchisee Commission Bill #{bill.billNumber}
                </DialogTitle>
                <Badge
                  className={
                    isPaid
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300 font-semibold'
                      : 'bg-amber-100 text-amber-800 border-amber-300 font-semibold'
                  }
                >
                  {isPaid ? (
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Paid (Commission Disbursed)
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      Awaiting Customer Payment
                    </span>
                  )}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Recipient Created Tax Invoice (RCTI) &bull; Linked to Customer Invoice #
                {bill.linkedInvoiceId}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {onViewCustomerInvoice && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onViewCustomerInvoice(bill)}
                  className="text-xs gap-1.5 border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  View Customer Invoice #{bill.linkedInvoiceId}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={handlePrint}
                className="text-xs gap-1.5 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Bill
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Payment Cascade Status Banner */}
        <div
          className={`rounded-xl p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isPaid
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : 'bg-sky-50/70 border-sky-200 text-slate-800'
          }`}
        >
          <div className="flex items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5 font-semibold">
              <FileText className="h-4 w-4 text-[#095c7b]" />
              <span>
                Customer Invoice #{bill.linkedInvoiceId} (
                {bill.customerInvoiceStatus === 'Paid' ? 'PAID' : 'OPEN'}: $
                {Number(bill.customerInvoiceTotalIncGst || 0).toFixed(2)} inc GST)
              </span>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
            <div className="flex items-center gap-1.5 font-semibold">
              <Store className="h-4 w-4 text-emerald-700" />
              <span>
                Franchisee Bill #{bill.billNumber} ({bill.status}: $
                {Number(bill.billTotalIncGst || 0).toFixed(2)} inc GST)
              </span>
            </div>
          </div>

          {canRecordPayment && (
            <div className="shrink-0">
              {!isPaid ? (
                <Button
                  size="sm"
                  disabled={isProcessingPayment}
                  onClick={() => handleTogglePaymentStatus('mark_paid')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 gap-1.5 font-semibold"
                >
                  {isProcessingPayment ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Mark Customer Invoice Paid &rarr; Pay Bill
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isProcessingPayment}
                  onClick={() => handleTogglePaymentStatus('mark_unpaid')}
                  className="text-xs h-8 gap-1.5 border-slate-300 bg-white"
                >
                  {isProcessingPayment ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Revert to Unpaid
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Entity & Accounting Header Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 my-2">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Store className="h-3.5 w-3.5 text-[#095c7b]" />
              Payable To (Franchisee)
            </div>
            <div className="text-sm font-bold text-slate-900">{bill.franchiseeName}</div>
            <div className="text-xs text-slate-600">
              Franchisee ID: <span className="font-mono font-semibold">{bill.franchiseeId}</span>
            </div>
            <div className="text-xs text-slate-600">
              Standard Commission Rate:{' '}
              <span className="font-mono font-bold text-[#095c7b]">
                {Math.round((bill.franchiseeDefaultCommissionRate || 0.7) * 100)}%
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-[#095c7b]" />
              Source Customer Account
            </div>
            <div className="text-sm font-bold text-slate-900">{bill.customerName}</div>
            <div className="text-xs text-slate-600">
              Customer Invoice:{' '}
              <span className="font-mono font-semibold">#{bill.linkedInvoiceId}</span>
            </div>
            <div className="text-xs text-slate-600">
              Service Period:{' '}
              <span className="font-medium">
                {bill.periodStartDate && bill.periodEndDate
                  ? `${bill.periodStartDate} – ${bill.periodEndDate}`
                  : bill.billingMonth}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Hash className="h-3.5 w-3.5 text-[#095c7b]" />
              Accounting Numbers (GL)
            </div>
            <div className="text-xs text-slate-700 flex justify-between">
              <span>AR Control Account:</span>
              <span className="font-mono font-semibold">{bill.arAccountCode || '1200'} (AR)</span>
            </div>
            <div className="text-xs text-slate-700 flex justify-between">
              <span>AP Control Account:</span>
              <span className="font-mono font-semibold">{bill.apAccountCode || '2100'} (AP)</span>
            </div>
            <div className="text-xs text-slate-700 flex justify-between">
              <span>Billing Month:</span>
              <span className="font-mono font-semibold">{bill.billingMonth}</span>
            </div>
          </div>
        </div>

        {/* Service Line Items & Commission Calculation Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden">
          <div className="bg-slate-100/80 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Service Line Items &amp; Commission Calculation Breakdown
            </span>
            <span className="text-[11px] text-slate-500">All line amounts Ex GST</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  <th className="py-2.5 px-3">Service / Item</th>
                  <th className="py-2.5 px-3">GL Codes</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Customer Sale (Ex GST)</th>
                  <th className="py-2.5 px-3">Commission Structure Applied</th>
                  <th className="py-2.5 px-3 text-right text-emerald-800">
                    Franchisee Bill (Ex GST)
                  </th>
                  <th className="py-2.5 px-3 text-right text-[#095c7b]">
                    MailPlus Retained
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {[...(bill.lines || [])]
                  .sort(
                    (a, b) =>
                      getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b)
                  )
                  .map((line, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{line.itemName}</div>
                      {line.itemDetails && (
                        <div className="text-[11px] text-slate-500">{line.itemDetails}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      <div className="text-slate-600">
                        Rev: <span className="font-bold text-slate-800">{line.revenueAccountCode}</span>
                      </div>
                      <div className="text-slate-600">
                        Exp: <span className="font-bold text-slate-800">{line.commissionAccountCode}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">{line.qty}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-900">
                      ${Number(line.customerLineTotalExGst || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-800">{line.commissionModel}</div>
                      <div className="text-[11px] text-slate-500">{line.ruleExplanation}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 bg-emerald-50/40">
                      ${Number(line.billLineTotalExGst || 0).toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#095c7b]">
                      ${Number(line.franchisorRetainedExGst || 0).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Financial Summary Split */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
          {/* Left: Money Flow Split Summary */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5 text-xs">
            <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
              <DollarSign className="h-4 w-4 text-[#095c7b]" />
              Invoice vs. Bill Reconciliation (Ex GST)
            </div>
            <div className="flex justify-between py-1 border-b border-slate-200/70">
              <span className="text-slate-600">Customer Invoice Subtotal (Ex GST):</span>
              <span className="font-mono font-semibold text-slate-900">
                ${Number(bill.customerInvoiceSubtotalExGst || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-200/70">
              <span className="text-slate-600">Less: Franchisee Commission Bill (Ex GST):</span>
              <span className="font-mono font-bold text-emerald-700">
                -${Number(bill.billSubtotalExGst || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between py-1.5 bg-[#095c7b]/10 px-2.5 rounded-lg font-bold text-[#095c7b]">
              <span>Net MailPlus Retained Revenue (Ex GST):</span>
              <span className="font-mono">
                ${Number(bill.franchisorRetainedExGst || 0).toFixed(2)} (
                {Number(bill.franchisorEffectiveMarginPercent || 0).toFixed(1)}%)
              </span>
            </div>
          </div>

          {/* Right: Franchisee Bill Totals (Inc GST) */}
          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 space-y-2 text-xs">
            <div className="font-bold text-emerald-950 uppercase tracking-wider text-[11px]">
              Franchisee Commission Bill Totals
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-600">Franchisee Commission (Ex GST):</span>
              <span className="font-mono font-semibold text-slate-900">
                ${Number(bill.billSubtotalExGst || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-emerald-200/70">
              <span className="text-slate-600">GST on Commission Bill (10%):</span>
              <span className="font-mono font-semibold text-slate-900">
                ${Number(bill.billGstTotal || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between py-1.5 text-sm font-bold text-emerald-900">
              <span>Total Franchisee Bill (Inc GST):</span>
              <span className="font-mono">${Number(bill.billTotalIncGst || 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[11px] pt-1 border-t border-emerald-200/60">
              <span className="text-slate-600">Amount Paid to Franchisee:</span>
              <span className="font-mono font-semibold text-emerald-700">
                ${Number(bill.amountPaidIncGst || 0).toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-600">Balance Awaiting Customer Payment:</span>
              <span className="font-mono font-semibold text-amber-700">
                ${Number(bill.amountOutstandingIncGst || 0).toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        <DialogFooter className="mt-2">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

