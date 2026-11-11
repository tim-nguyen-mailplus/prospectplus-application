'use client';

import React, { useState, useEffect, useMemo } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Mail,
  Send,
  Loader2,
  CheckCircle2,
  FileText,
  AlertCircle,
  Plus,
  Receipt,
  User,
  Building,
} from 'lucide-react';
import { DebtAccount, DebtInvoice, formatCurrency } from '@/lib/debt-management-types';
import { useToast } from '@/hooks/use-toast';

interface DebtEmailInvoicesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: DebtAccount | null;
  initialSelectedInvoiceIds?: string[];
  currentUser?: { name?: string; email?: string; uid?: string };
  onSuccess?: () => void;
}

export function DebtEmailInvoicesDialog({
  open,
  onOpenChange,
  account,
  initialSelectedInvoiceIds,
  currentUser,
  onSuccess,
}: DebtEmailInvoicesDialogProps) {
  const { toast } = useToast();

  const [includePrimaryEmail, setIncludePrimaryEmail] = useState(true);
  const [additionalEmails, setAdditionalEmails] = useState('');
  const [ccEmails, setCcEmails] = useState('');
  const [subject, setSubject] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);

  // Initialize form when dialog opens or account changes
  useEffect(() => {
    if (account && open) {
      setIncludePrimaryEmail(Boolean(account.email));
      setAdditionalEmails('');
      setCcEmails(currentUser?.email ? currentUser.email : '');

      const allIds = account.invoices.map((inv) => inv.id);
      const preselected =
        initialSelectedInvoiceIds && initialSelectedInvoiceIds.length > 0
          ? initialSelectedInvoiceIds
          : allIds;
      setSelectedInvoiceIds(preselected);

      setSubject(
        `Overdue Invoices Statement - ${account.companyName}${
          account.accountNumber ? ` (${account.accountNumber})` : ''
        }`
      );

      setCustomMessage(
        `Please find attached the statement and details for your overdue invoice(s) with MailPlus Australia.\n\nCould you please arrange payment for the outstanding balance or reply with remittance advice once EFT is scheduled?\n\nIf you have any questions or require updated copies, please let us know.`
      );
    }
  }, [account, open, initialSelectedInvoiceIds, currentUser?.email]);

  const selectedInvoices = useMemo(() => {
    if (!account?.invoices) return [];
    const set = new Set(selectedInvoiceIds);
    return account.invoices.filter((inv) => set.has(inv.id));
  }, [account?.invoices, selectedInvoiceIds]);

  const selectedTotal = useMemo(() => {
    return selectedInvoices.reduce((sum, inv) => sum + (inv.invoiceTotal || 0), 0);
  }, [selectedInvoices]);

  const handleToggleInvoice = (invId: string) => {
    setSelectedInvoiceIds((prev) =>
      prev.includes(invId) ? prev.filter((id) => id !== invId) : [...prev, invId]
    );
  };

  const handleToggleAllInvoices = () => {
    if (!account?.invoices) return;
    if (selectedInvoiceIds.length === account.invoices.length) {
      setSelectedInvoiceIds([]);
    } else {
      setSelectedInvoiceIds(account.invoices.map((i) => i.id));
    }
  };

  const resolvedRecipientEmails = useMemo(() => {
    const list: string[] = [];
    if (includePrimaryEmail && account?.email && account.email.includes('@')) {
      list.push(account.email.trim());
    }
    if (additionalEmails.trim()) {
      const extra = additionalEmails
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'));
      list.push(...extra);
    }
    return Array.from(new Set(list));
  }, [includePrimaryEmail, account?.email, additionalEmails]);

  const handleSend = async () => {
    if (!account) return;

    if (resolvedRecipientEmails.length === 0) {
      toast({
        title: 'Recipient email required',
        description: 'Please specify a recipient email address to send this invoice statement to.',
        variant: 'destructive',
      });
      return;
    }

    if (selectedInvoices.length === 0) {
      toast({
        title: 'No invoices selected',
        description: 'Please attach at least one invoice to this email statement.',
        variant: 'destructive',
      });
      return;
    }

    setIsSending(true);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Credit Specialist',
          'x-user-email': currentUser?.email || 'accounts@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'send_invoices_email',
          companyId: account.companyId,
          companyName: account.companyName,
          accountNumber: account.accountNumber,
          contactName: account.contactName,
          recipientEmails: resolvedRecipientEmails,
          ccEmails: ccEmails
            ? ccEmails
                .split(/[,;\s]+/)
                .map((e) => e.trim())
                .filter((e) => e.includes('@'))
            : [],
          subject: subject.trim(),
          customMessage: customMessage.trim(),
          invoices: selectedInvoices,
          totalOverdueBalance: selectedTotal,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to dispatch invoices email.');
      }

      toast({
        title: 'Statement email dispatched',
        description: `Successfully emailed statement with ${selectedInvoices.length} attached invoice(s) to ${resolvedRecipientEmails.join(
          ', '
        )}.`,
      });

      if (onSuccess) {
        onSuccess();
      }
      onOpenChange(false);
    } catch (err: any) {
      console.error('Failed to send invoices email:', err);
      toast({
        title: 'Email failed to send',
        description: err.message || 'Could not send statement email. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSending(false);
    }
  };

  if (!account) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto bg-white p-0 border border-slate-200">
        {/* Modal Header */}
        <div className="p-5 bg-gradient-to-r from-[#095c7b] via-[#074760] to-[#042838] text-white flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-white shrink-0">
                <Mail className="w-4 h-4" />
              </span>
              <h2 className="text-lg font-bold tracking-tight text-white">
                Email Overdue Invoices Statement
              </h2>
            </div>
            <p className="text-xs text-white/80 pl-10">
              Attach overdue invoices and send an official MailPlus statement to the customer.
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] text-white/70 uppercase font-bold">Customer</div>
            <div className="text-sm font-bold text-white max-w-[180px] truncate">
              {account.companyName}
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 text-xs text-slate-700">
          {/* Section 1: Recipients */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#095c7b]" />
              Recipient Email Address
            </h3>

            {/* Primary customer email option */}
            {account.email ? (
              <div className="flex items-center gap-2.5 bg-white p-2.5 rounded-lg border border-slate-200">
                <Checkbox
                  id="include-primary-email"
                  checked={includePrimaryEmail}
                  onCheckedChange={(checked) => setIncludePrimaryEmail(Boolean(checked))}
                />
                <label
                  htmlFor="include-primary-email"
                  className="text-xs cursor-pointer flex-1 flex flex-wrap items-center justify-between gap-1"
                >
                  <span className="font-semibold text-slate-800">
                    Primary on Record: <strong>{account.email}</strong>
                  </span>
                  <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-600">
                    Customer Account Email
                  </Badge>
                </label>
              </div>
            ) : (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>No primary email on record for this customer. Enter a recipient email below.</span>
              </div>
            )}

            {/* Send to a New or Additional Email ID */}
            <div>
              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                Send to a New or Additional Email ID:
              </Label>
              <Input
                type="text"
                value={additionalEmails}
                onChange={(e) => setAdditionalEmails(e.target.value)}
                placeholder="e.g. accounts@customer.com.au, ap@company.com"
                className="bg-white text-xs border-slate-200 rounded-xl h-9"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Enter accounts payable, finance director, or alternative customer contacts (separated by commas).
              </p>
            </div>

            {/* CC Email */}
            <div>
              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                CC Email (Optional):
              </Label>
              <Input
                type="text"
                value={ccEmails}
                onChange={(e) => setCcEmails(e.target.value)}
                placeholder="e.g. accounts@mailplus.com.au"
                className="bg-white text-xs border-slate-200 rounded-xl h-9 font-mono"
              />
            </div>
          </div>

          {/* Section 2: Attached Invoices */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/90 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-[#095c7b]" />
                Attach Overdue Invoices
              </h3>
              <button
                type="button"
                onClick={handleToggleAllInvoices}
                className="text-xs font-semibold text-[#095c7b] hover:underline cursor-pointer"
              >
                {selectedInvoiceIds.length === account.invoices.length ? 'Deselect All' : 'Select All'}
              </button>
            </div>

            {/* Invoices List */}
            <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
              {account.invoices.map((inv) => {
                const isSelected = selectedInvoiceIds.includes(inv.id);
                return (
                  <div
                    key={inv.id}
                    onClick={() => handleToggleInvoice(inv.id)}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-white border-[#095c7b] shadow-2xs'
                        : 'bg-white/60 border-slate-200 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => handleToggleInvoice(inv.id)}
                        onClick={(e) => e.stopPropagation()}
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {inv.invoiceDocumentID}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.2 rounded font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            {inv.daysOverdue}d overdue
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Date: {inv.invoiceDate || 'N/A'} • Due: <strong className="text-rose-600">{inv.dueDate}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="font-mono font-bold text-slate-900 text-sm">
                      {formatCurrency(inv.invoiceTotal)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Attached Summary */}
            <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between font-medium">
              <span className="text-slate-600">
                Attached: <strong className="text-slate-900">{selectedInvoices.length}</strong> of{' '}
                {account.invoices.length} invoice(s)
              </span>
              <span className="text-emerald-800 font-bold font-mono text-sm bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                Total Attached: ${selectedTotal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          {/* Section 3: Subject & Custom Message */}
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                Email Subject
              </Label>
              <Input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="bg-white text-xs border-slate-200 rounded-xl h-9"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                Cover Message / Collector Notes
              </Label>
              <Textarea
                rows={4}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                placeholder="Write any specific notes or payment deadlines for the customer..."
                className="bg-white text-xs border-slate-200 rounded-xl resize-y"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                The email will automatically render with the official MailPlus brand navy banner, a formatted statement table of attached invoices, EFT remittance details (NAB BSB 082-057), and the standard brand footer.
              </p>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="text-xs rounded-xl h-9"
            disabled={isSending}
          >
            Cancel
          </Button>

          <Button
            type="button"
            onClick={handleSend}
            disabled={isSending || resolvedRecipientEmails.length === 0 || selectedInvoices.length === 0}
            className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 h-9 gap-2 shadow-sm shadow-[#095c7b]/25 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {isSending ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Sending Statement Email...
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                Send Statement Email ({selectedInvoices.length} attached)
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

