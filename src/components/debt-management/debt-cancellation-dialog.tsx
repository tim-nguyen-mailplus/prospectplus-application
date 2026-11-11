'use client';

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DebtAccount, formatCurrency } from '@/lib/debt-management-types';
import { AlertTriangle, Send, Loader2, Mail, ShieldAlert } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface DebtCancellationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: DebtAccount | null;
  onSuccess: () => void;
  currentUser?: { name?: string; email?: string; uid?: string };
}

const CANCELLATION_REASONS = [
  'Non-Payment / Long Delinquent Debt',
  'Refusal to Pay / Disputed Contract',
  'Business Closed / Liquidation / Insolvency',
  'Switched to Competitor (Price/Service)',
  'Unhappy with Admin Fees & Surcharges',
  'Uncontactable / Broken Payment Promises',
  'Customer Requested Immediate Cancellation',
];

export function DebtCancellationDialog({
  open,
  onOpenChange,
  account,
  onSuccess,
  currentUser,
}: DebtCancellationDialogProps) {
  const { toast } = useToast();
  const [reason, setReason] = useState(CANCELLATION_REASONS[0]);
  const [effectiveDate, setEffectiveDate] = useState(() => {
    return new Date().toISOString().slice(0, 10);
  });
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    if (open && account) {
      setNotes(
        `Debt collection team escalation:\nCustomer has ${account.overdueInvoicesCount} overdue invoice(s) totaling ${formatCurrency(
          account.totalOverdueBalance
        )} with max age ${account.maxDaysOverdue} days.\n` +
          (account.lastNoteSnippet ? `Latest call note: "${account.lastNoteSnippet}"\n` : '') +
          `Multiple payment attempts exhausted.`
      );
    }
  }, [open, account]);

  const handleSubmit = async () => {
    if (!account) return;
    if (!reason) {
      toast({
        title: 'Reason required',
        description: 'Please select a reason for the cancellation escalation.',
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Debt Specialist',
          'x-user-email': currentUser?.email || 'debt@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'send_cancellation_request',
          companyId: account.companyId,
          cancellationReason: reason,
          cancellationNotes: notes.trim(),
          requestedEffectiveDate: effectiveDate,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to submit cancellation request.');
      }

      toast({
        title: 'Escalation Sent to Sarah Hart',
        description:
          'Cancellation request has been formally logged and emailed to Sarah Hart in Customer Success.',
      });

      onSuccess();
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Escalation Failed',
        description: err.message || 'Could not send cancellation request.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!account) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-white border border-rose-200 shadow-2xl rounded-xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-600">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-slate-900">
                Send Cancellation Request to Sarah
              </DialogTitle>
              <DialogDescription className="text-slate-500 text-xs mt-0.5">
                Escalate terminal debt collection account to Customer Success
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {/* Target Email Banner */}
          <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-lg flex items-start gap-2.5">
            <Mail className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
            <div className="text-amber-900 leading-relaxed">
              This request will be immediately dispatched to <strong>Sarah Hart</strong> (
              <span className="font-mono text-[11px]">sarah.hart@mailplus.com.au</span>) with CC to
              Alexandra Bathman. A permanent record will be stored in the central cancellations database.
            </div>
          </div>

          {/* Account Snapshot */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex justify-between items-center">
            <div>
              <div className="font-bold text-slate-800 text-sm">{account.companyName}</div>
              <div className="text-slate-500 text-[11px]">
                Acc #: {account.accountNumber} • Franchisee: {account.franchiseeName || 'MailPlus'}
              </div>
            </div>
            <div className="text-right">
              <div className="font-extrabold text-rose-600 text-sm">
                {formatCurrency(account.totalOverdueBalance)}
              </div>
              <div className="text-[11px] text-slate-500 font-medium">
                {account.overdueInvoicesCount} invs ({account.maxDaysOverdue}d overdue)
              </div>
            </div>
          </div>

          {/* Reason Selector */}
          <div>
            <Label className="text-xs font-bold text-slate-700 mb-1.5 block">
              Cancellation / Escalation Reason
            </Label>
            <Select value={reason} onValueChange={setReason}>
              <SelectTrigger className="w-full text-xs bg-white border-slate-200">
                <SelectValue placeholder="Select reason" />
              </SelectTrigger>
              <SelectContent className="bg-white">
                {CANCELLATION_REASONS.map((r) => (
                  <SelectItem key={r} value={r} className="text-xs">
                    {r}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Effective Stop Date */}
          <div>
            <Label className="text-xs font-bold text-slate-700 mb-1.5 block">
              Requested Stop / Effective Date
            </Label>
            <Input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="text-xs bg-white border-slate-200"
            />
          </div>

          {/* Notes for Sarah */}
          <div>
            <Label className="text-xs font-bold text-slate-700 mb-1.5 block">
              Escalation Notes &amp; Summary for Sarah
            </Label>
            <Textarea
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Provide context, customer remarks, or collection call history..."
              className="text-xs bg-white border-slate-200 focus-visible:ring-[#095c7b]"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="bg-rose-600 hover:bg-rose-700 text-white text-xs gap-1.5 font-bold shadow-sm"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Sending Escalation...
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                Send Request to Sarah
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
