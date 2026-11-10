'use client';

import React, { useState, useEffect } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DebtAccount,
  DebtCallNote,
  DebtCallOutcome,
  DebtInvoice,
  DebtAssignedUser,
} from '@/lib/debt-management-types';
import {
  Phone,
  Mail,
  Calendar,
  Clock,
  DollarSign,
  AlertTriangle,
  FileText,
  UserCheck,
  Send,
  Save,
  CheckCircle2,
  Percent,
  ShieldAlert,
  Loader2,
  ExternalLink,
  Receipt,
  User,
  Zap,
  Sparkles,
  ArrowRight,
  TrendingDown,
  Building,
  Bell,
  BellRing,
  Check,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { DebtCancellationDialog } from './debt-cancellation-dialog';

interface DebtActionDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  account: DebtAccount | null;
  onUpdated: () => void;
  currentUser?: { name?: string; email?: string; uid?: string };
  teamMembers?: DebtAssignedUser[];
  canManageAllocations?: boolean;
  onToggleWatch?: (companyId: string, invoiceId: string, invoiceDocumentID: string) => void;
}

const CALL_OUTCOMES: Array<{ label: string; value: DebtCallOutcome }> = [
  { label: 'Spoke - Payment Promised', value: 'Spoke - Payment Promised' },
  { label: 'Spoke - Payment Disputed', value: 'Spoke - Payment Disputed' },
  { label: 'Spoke - Customer Hardship', value: 'Spoke - Customer Hardship' },
  { label: 'Left Voicemail', value: 'Left Voicemail' },
  { label: 'Sent Email / SMS Reminder', value: 'Sent Email / SMS' },
  { label: 'No Answer', value: 'No Answer' },
  { label: 'Escalated to CS', value: 'Escalated to CS' },
  { label: 'General Note', value: 'General Note' },
];

const QUICK_NOTE_TEMPLATES = [
  {
    label: 'Promised EFT Payment',
    outcome: 'Spoke - Payment Promised' as DebtCallOutcome,
    text: 'Spoke to accounts payable. Customer confirmed EFT payment is scheduled. Remittance will be sent once processed.',
  },
  {
    label: 'Left Urgent Voicemail',
    outcome: 'Left Voicemail' as DebtCallOutcome,
    text: 'Placed call to accounts contact. Call went to voicemail. Left urgent message requesting prompt callback regarding overdue invoices.',
  },
  {
    label: 'Disputed Fuel / Rates',
    outcome: 'Spoke - Payment Disputed' as DebtCallOutcome,
    text: 'Customer disputing billing amounts (invoicing charges / fuel surcharge). Provided statement breakdown and offered rate review.',
  },
  {
    label: 'Temporary Cash Flow Delay',
    outcome: 'Spoke - Customer Hardship' as DebtCallOutcome,
    text: 'Customer cited temporary cash flow constraint. Agreed to an immediate partial payment with the remaining balance to follow.',
  },
  {
    label: 'Statement Sent via Email',
    outcome: 'Sent Email / SMS' as DebtCallOutcome,
    text: 'Emailed updated account statement showing overdue line items and direct deposit banking details for remittance.',
  },
];

export function DebtActionDrawer({
  open,
  onOpenChange,
  account,
  onUpdated,
  currentUser,
  teamMembers = [],
  canManageAllocations = false,
  onToggleWatch,
}: DebtActionDrawerProps) {
  const { toast } = useToast();

  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);

  // Call Note Form States
  const [outcome, setOutcome] = useState<DebtCallOutcome>('Spoke - Payment Promised');
  const [noteText, setNoteText] = useState('');
  const [nextCallbackDate, setNextCallbackDate] = useState('');
  const [promiseToPayDate, setPromiseToPayDate] = useState('');
  const [promisedAmount, setPromisedAmount] = useState<string>('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  // Rate Adjustment States
  const [fuelRateDraft, setFuelRateDraft] = useState('');
  const [adminFeeWaivedDraft, setAdminFeeWaivedDraft] = useState(false);
  const [pricingReason, setPricingReason] = useState('');
  const [isSavingPricing, setIsSavingPricing] = useState(false);

  // Reassignment State
  const [reassignUid, setReassignUid] = useState<string>('none');
  const [isReassigning, setIsReassigning] = useState(false);

  // History Notes
  const [callNotes, setCallNotes] = useState<DebtCallNote[]>([]);
  const [isLoadingNotes, setIsLoadingNotes] = useState(false);

  // Cancellation Modal State
  const [showCancelModal, setShowCancelModal] = useState(false);

  // Quick date calculators
  const getOffsetDate = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };

  const getUpcomingFriday = () => {
    const d = new Date();
    const day = d.getDay();
    const diff = (5 - day + 7) % 7 || 7;
    d.setDate(d.getDate() + diff);
    return d.toISOString().slice(0, 10);
  };

  const getEndOfMonth = () => {
    const d = new Date();
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return end.toISOString().slice(0, 10);
  };

  // Sync draft states on account load
  useEffect(() => {
    if (account) {
      setNextCallbackDate(account.nextCallbackDate || '');
      setPromiseToPayDate(account.promiseToPayDate || '');
      setPromisedAmount(
        account.promisedAmount != null ? String(account.promisedAmount) : String(account.totalOverdueBalance)
      );
      setNoteText('');
      setFuelRateDraft(
        account.serviceFuelSurchargeValue !== undefined && account.serviceFuelSurchargeValue !== null
          ? String(account.serviceFuelSurchargeValue).replace('%', '')
          : ''
      );
      setAdminFeeWaivedDraft(
        account.accountAdminFeeNotApplicable?.toLowerCase() === 'yes' ||
          account.accountAdminFee?.toLowerCase() === 'no'
      );
      setReassignUid(account.assignedTo?.uid || 'none');
      fetchNotes(account.companyId);
    }
  }, [account]);

  const fetchNotes = async (companyId: string) => {
    setIsLoadingNotes(true);
    try {
      const res = await fetch(`/api/debt-management?notesForCompany=${encodeURIComponent(companyId)}`);
      if (res.ok) {
        const data = await res.json();
        setCallNotes(data.notes || []);
      } else {
        setCallNotes([]);
      }
    } catch {
      setCallNotes([]);
    } finally {
      setIsLoadingNotes(false);
    }
  };

  if (!account) return null;

  // Delinquency Risk Scoring
  const getRiskLevel = () => {
    if (account.cancellationRequested) return { label: 'Cancellation Escalated', color: 'bg-rose-600 text-white' };
    if (account.maxDaysOverdue >= 60) return { label: 'Critical Risk (60+ Days)', color: 'bg-red-600 text-white' };
    if (account.maxDaysOverdue >= 31) return { label: 'High Risk (31-60 Days)', color: 'bg-rose-500 text-white' };
    if (account.maxDaysOverdue >= 16) return { label: 'Medium Risk (16-30 Days)', color: 'bg-orange-500 text-white' };
    return { label: 'Early Overdue (1-15 Days)', color: 'bg-amber-500 text-white' };
  };

  const risk = getRiskLevel();

  const handleApplyTemplate = (tpl: typeof QUICK_NOTE_TEMPLATES[0]) => {
    setOutcome(tpl.outcome);
    setNoteText((prev) => (prev ? `${prev}\n${tpl.text}` : tpl.text));
    if (tpl.outcome === 'Spoke - Payment Promised' && !promiseToPayDate) {
      setPromiseToPayDate(getUpcomingFriday());
    } else if (tpl.outcome === 'Left Voicemail' && !nextCallbackDate) {
      setNextCallbackDate(getOffsetDate(2));
    }
  };

  const handleSaveNote = async () => {
    if (!noteText.trim()) {
      toast({
        title: 'Note text required',
        description: 'Please write down call details or customer remarks.',
        variant: 'destructive',
      });
      return;
    }

    setIsSavingNote(true);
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
          action: 'log_call_note',
          companyId: account.companyId,
          note: noteText.trim(),
          outcome,
          nextCallbackDate: nextCallbackDate || null,
          promiseToPayDate: promiseToPayDate || null,
          promisedAmount: promisedAmount ? parseFloat(promisedAmount) : null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save note.');
      }

      toast({
        title: 'Call Note Logged',
        description: 'Customer contact history and callback dates updated successfully.',
      });

      setNoteText('');
      if (data.note) {
        setCallNotes((prev) => [data.note, ...prev]);
      }
      onUpdated();
    } catch (err: any) {
      toast({
        title: 'Save Failed',
        description: err.message || 'Could not log note.',
        variant: 'destructive',
      });
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleSavePricing = async () => {
    setIsSavingPricing(true);
    try {
      const fuelValueNum = fuelRateDraft !== '' ? parseFloat(fuelRateDraft) : undefined;

      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Debt Specialist',
          'x-user-email': currentUser?.email || 'debt@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'adjust_pricing',
          companyId: account.companyId,
          serviceFuelSurcharge: fuelValueNum === 0 ? 'No' : 'Yes',
          serviceFuelSurchargeValue: fuelValueNum !== undefined ? fuelValueNum : undefined,
          accountAdminFeeNotApplicable: adminFeeWaivedDraft ? 'Yes' : 'No',
          customAuditNote: pricingReason.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to adjust rates.');
      }

      toast({
        title: 'Rates & Concessions Updated',
        description: 'Customer fuel surcharge and admin fee settings persisted with audit log.',
      });

      setPricingReason('');
      onUpdated();
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err.message || 'Could not save pricing concessions.',
        variant: 'destructive',
      });
    } finally {
      setIsSavingPricing(false);
    }
  };

  const handleReassign = async (newUid: string) => {
    setReassignUid(newUid);
    setIsReassigning(true);
    try {
      const selectedMember = teamMembers.find((m) => m.uid === newUid) || null;
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Finance Manager',
          'x-user-email': currentUser?.email || 'finance@mailplus.com.au',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'assign_single',
          companyId: account.companyId,
          assignedTo: selectedMember
            ? {
                uid: selectedMember.uid,
                name: selectedMember.name,
                email: selectedMember.email,
              }
            : null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to reassign account.');
      }

      toast({
        title: 'Assignment Updated',
        description: data.message,
      });

      onUpdated();
    } catch (err: any) {
      toast({
        title: 'Assignment Failed',
        description: err.message || 'Could not update assignment.',
        variant: 'destructive',
      });
    } finally {
      setIsReassigning(false);
    }
  };

  const handleMarkPaid = async (inv: DebtInvoice) => {
    if (!account) return;
    const confirmed = window.confirm(
      `Mark invoice #${inv.invoiceDocumentID} as Paid ($${inv.invoiceTotal.toFixed(2)})?\n\nThis will record payment, trigger email & in-app alerts to any debt collectors watching this invoice, and remove it from active debt collection.`
    );
    if (!confirmed) return;

    setMarkingPaidId(inv.id);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': currentUser?.uid || '',
          'x-user-email': currentUser?.email || '',
          'x-user-name': currentUser?.name || 'Staff',
        },
        body: JSON.stringify({
          action: 'mark_invoice_paid',
          companyId: account.companyId,
          invoiceId: inv.id,
          invoiceDocumentID: inv.invoiceDocumentID,
          amountPaid: inv.invoiceTotal,
          paymentReference: 'Settled via Debt Collection',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to mark invoice as paid');
      }

      toast({
        title: 'Invoice Paid',
        description: data.message || `Invoice #${inv.invoiceDocumentID} marked as paid.`,
      });

      onUpdated();
    } catch (err: any) {
      toast({
        title: 'Error marking invoice as paid',
        description: err.message || 'Payment operation failed',
        variant: 'destructive',
      });
    } finally {
      setMarkingPaidId(null);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full sm:max-w-2xl bg-white overflow-y-auto p-0 flex flex-col border-l border-slate-200">
          {/* Top Header Card */}
          <div className="p-6 bg-slate-900 text-white border-b border-slate-800">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-white/10 text-white font-semibold">
                    {account.accountNumber}
                  </span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wide ${risk.color}`}>
                    {risk.label}
                  </span>
                </div>
                <h2 className="text-xl font-black tracking-tight text-white mt-1">
                  {account.companyName}
                </h2>
                <div className="text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1">
                  <span>Franchisee: <strong className="text-slate-200">{account.franchiseeName || 'MailPlus'}</strong></span>
                  {account.contactName && (
                    <span>Contact: <strong className="text-slate-200">{account.contactName}</strong></span>
                  )}
                </div>
              </div>

              {/* Total Overdue Exposure */}
              <div className="text-right shrink-0 bg-white/5 border border-white/10 rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                  Total Delinquent Balance
                </div>
                <div className="text-2xl font-black text-rose-400 font-mono mt-0.5">
                  ${account.totalOverdueBalance.toFixed(2)}
                </div>
                <div className="text-[11px] text-slate-300 font-medium">
                  {account.overdueInvoicesCount} overdue invoice(s)
                </div>
              </div>
            </div>

            {/* Quick Contact & Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 mt-5 pt-4 border-t border-slate-800">
              {account.phone ? (
                <a
                  href={`tel:${account.phone.replace(/\s+/g, '')}`}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm active:scale-95"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call: {account.phone}
                </a>
              ) : (
                <span className="text-xs text-slate-500 italic">No phone number on record</span>
              )}

              {account.email && (
                <a
                  href={`mailto:${account.email}?subject=Overdue%20MailPlus%20Invoices%20-%20${encodeURIComponent(account.companyName)}`}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email Accounts
                </a>
              )}

              {/* Reassignment Dropdown (Only Admins, Superadmins, and Finance Managers) */}
              <div className="ml-auto flex items-center gap-1.5">
                <span className="text-xs text-slate-400">Assigned:</span>
                {canManageAllocations ? (
                  <Select
                    value={reassignUid}
                    onValueChange={handleReassign}
                    disabled={isReassigning}
                  >
                    <SelectTrigger className="h-8 text-xs bg-slate-800 border-slate-700 text-slate-200 w-36">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-slate-800 text-slate-200">
                      <SelectItem value="none" className="text-xs">
                        Unassigned
                      </SelectItem>
                      {teamMembers.map((m) => (
                        <SelectItem key={m.uid} value={m.uid} className="text-xs">
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium">
                    <UserCheck className="w-3 h-3 text-emerald-400" />
                    {account.assignedTo?.name || 'Assigned to You'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Tabbed Interactive Workbench */}
          <div className="p-6 flex-1 bg-white">
            <Tabs defaultValue="call_down" className="w-full">
              <TabsList className="grid grid-cols-3 bg-slate-100 p-1 rounded-xl mb-6">
                <TabsTrigger
                  value="call_down"
                  className="text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-sm"
                >
                  Call Down &amp; Notes
                </TabsTrigger>
                <TabsTrigger
                  value="invoices"
                  className="text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-sm"
                >
                  Overdue Invoices ({account.overdueInvoicesCount})
                </TabsTrigger>
                <TabsTrigger
                  value="concessions"
                  className="text-xs font-bold data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-sm"
                >
                  Rates &amp; Concessions
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: CALL DOWN & NOTES */}
              <TabsContent value="call_down" className="space-y-6">
                {/* Active Reminders Banner */}
                {(account.nextCallbackDate || account.promiseToPayDate) && (
                  <div className="p-3.5 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    {account.nextCallbackDate && (
                      <div className="flex items-center gap-2 text-amber-900">
                        <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          Next Call Back: <strong>{account.nextCallbackDate}</strong>
                        </span>
                      </div>
                    )}
                    {account.promiseToPayDate && (
                      <div className="flex items-center gap-2 text-emerald-900">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          Promised Payment: <strong className="font-mono">${(account.promisedAmount ?? account.totalOverdueBalance).toFixed(2)}</strong> on <strong>{account.promiseToPayDate}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Note Fill Chips */}
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                    Quick Call Note Templates
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_NOTE_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.label}
                        type="button"
                        onClick={() => handleApplyTemplate(tpl)}
                        className="text-[11px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-[#095c7b]/10 hover:border-[#095c7b]/30 hover:text-[#095c7b] text-slate-700 transition-colors font-medium cursor-pointer"
                      >
                        + {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Log Call Form */}
                <div className="p-4.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-[#095c7b]" />
                      Record Call Outcome &amp; Schedule
                    </h3>
                    <Badge variant="outline" className="text-[11px] bg-white font-medium text-slate-600">
                      Collector: {currentUser?.name || 'You'}
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                        Call Outcome
                      </Label>
                      <Select value={outcome} onValueChange={(val: any) => setOutcome(val)}>
                        <SelectTrigger className="bg-white text-xs border-slate-200">
                          <SelectValue placeholder="Select outcome" />
                        </SelectTrigger>
                        <SelectContent className="bg-white">
                          {CALL_OUTCOMES.map((o) => (
                            <SelectItem key={o.value} value={o.value} className="text-xs">
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label className="text-xs font-semibold text-slate-700 block">
                          Next Call Back Date
                        </Label>
                        <div className="flex gap-1 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(1))}
                            className="text-[#095c7b] hover:underline"
                          >
                            +1d
                          </button>
                          <span>•</span>
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(2))}
                            className="text-[#095c7b] hover:underline"
                          >
                            +2d
                          </button>
                          <span>•</span>
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(7))}
                            className="text-[#095c7b] hover:underline"
                          >
                            +1w
                          </button>
                        </div>
                      </div>
                      <Input
                        type="date"
                        value={nextCallbackDate}
                        onChange={(e) => setNextCallbackDate(e.target.value)}
                        className="bg-white text-xs border-slate-200"
                      />
                    </div>
                  </div>

                  {/* Promise to Pay Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-200/70">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label className="text-xs font-semibold text-emerald-800 block">
                          Promise to Pay Date
                        </Label>
                        <div className="flex gap-1 text-[10px]">
                          <button
                            type="button"
                            onClick={() => setPromiseToPayDate(getUpcomingFriday())}
                            className="text-emerald-700 hover:underline font-semibold"
                          >
                            Friday
                          </button>
                          <span>•</span>
                          <button
                            type="button"
                            onClick={() => setPromiseToPayDate(getEndOfMonth())}
                            className="text-emerald-700 hover:underline font-semibold"
                          >
                            Month End
                          </button>
                        </div>
                      </div>
                      <Input
                        type="date"
                        value={promiseToPayDate}
                        onChange={(e) => setPromiseToPayDate(e.target.value)}
                        className="bg-white text-xs border-emerald-300 focus-visible:ring-emerald-500"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Label className="text-xs font-semibold text-emerald-800 block">
                          Promised Amount ($ AUD)
                        </Label>
                        <button
                          type="button"
                          onClick={() => setPromisedAmount(String(account.totalOverdueBalance))}
                          className="text-[10px] text-emerald-700 hover:underline"
                        >
                          Full (${account.totalOverdueBalance.toFixed(0)})
                        </button>
                      </div>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder={account.totalOverdueBalance.toFixed(2)}
                        value={promisedAmount}
                        onChange={(e) => setPromisedAmount(e.target.value)}
                        className="bg-white text-xs border-emerald-300 focus-visible:ring-emerald-500 font-mono"
                      />
                    </div>
                  </div>

                  {/* Notes Textarea */}
                  <div>
                    <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                      Call Notes &amp; Conversation Details
                    </Label>
                    <Textarea
                      rows={3}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="e.g. Spoke to Jane in accounts. Confirmed invoice INV-2026-10023 received. Scheduled EFT payment..."
                      className="bg-white text-xs border-slate-200 focus-visible:ring-[#095c7b]"
                    />
                  </div>

                  <div className="flex justify-between items-center pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowCancelModal(true)}
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 text-xs border-rose-200 gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Escalate to Sarah (Cancel)
                    </Button>

                    <Button
                      type="button"
                      onClick={handleSaveNote}
                      disabled={isSavingNote || !noteText.trim()}
                      className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold gap-1.5 shadow-sm active:scale-95 transition-all"
                    >
                      {isSavingNote ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Saving Log...
                        </>
                      ) : (
                        <>
                          <Save className="w-3.5 h-3.5" />
                          Save Call Note &amp; Schedule
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {/* Notes History Timeline */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                    Contact &amp; Call History Timeline
                  </h4>

                  {isLoadingNotes ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#095c7b]" />
                      Loading history...
                    </div>
                  ) : callNotes.length === 0 ? (
                    <div className="p-6 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                      {account.lastNoteSnippet ? (
                        <div className="text-left bg-slate-50 p-3 rounded-lg border border-slate-200 text-slate-700">
                          <div className="text-[11px] font-bold text-slate-500 mb-1">
                            Latest Recorded Log:
                          </div>
                          <div>{account.lastNoteSnippet}</div>
                          {account.lastContactOutcome && (
                            <Badge variant="outline" className="mt-2 text-[10px]">
                              {account.lastContactOutcome}
                            </Badge>
                          )}
                        </div>
                      ) : (
                        'No previous call logs recorded. Log your first call attempt above.'
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {callNotes.map((note) => (
                        <div
                          key={note.id}
                          className="p-3.5 rounded-xl border border-slate-200 bg-white shadow-xs text-xs space-y-1.5 hover:border-slate-300 transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <Badge variant="secondary" className="text-[10px] font-semibold">
                              {note.outcome}
                            </Badge>
                            <span className="text-[11px] text-slate-400">
                              {new Date(note.createdAt).toLocaleString('en-AU', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                          </div>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {note.note}
                          </p>
                          <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                            <span>Logged by: <strong className="text-slate-600">{note.authorName}</strong></span>
                            {note.promiseToPayDate && (
                              <span className="text-emerald-700 font-semibold font-mono">
                                Promise: {note.promiseToPayDate} (${(note.promisedAmount ?? 0).toFixed(2)})
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </TabsContent>

              {/* TAB 2: OVERDUE INVOICES */}
              <TabsContent value="invoices" className="space-y-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs text-slate-500 font-medium">
                    Showing unpaid invoices strictly past due date
                  </div>
                  <div className="font-extrabold text-[#095c7b] text-xs font-mono">
                    Total: ${account.totalOverdueBalance.toFixed(2)}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {account.invoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="p-4 rounded-xl border border-slate-200 hover:border-slate-300 transition-colors bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900 text-sm">
                            {inv.invoiceDocumentID}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-rose-50 text-rose-700 border-rose-200 font-bold"
                          >
                            {inv.daysOverdue} days overdue
                          </Badge>
                          {inv.isTaggedByCurrentUser && (
                            <Badge className="text-[10px] bg-emerald-100 text-emerald-800 border-emerald-300 font-bold flex items-center gap-1">
                              <BellRing className="w-2.5 h-2.5 text-emerald-600" />
                              Alert Active
                            </Badge>
                          )}
                        </div>
                        <div className="text-slate-500 text-[11px] flex flex-wrap gap-x-4 gap-y-0.5">
                          <span>Invoice Date: <strong>{inv.invoiceDate || 'N/A'}</strong></span>
                          <span>Due Date: <strong className="text-rose-600">{inv.dueDate}</strong></span>
                        </div>
                        {inv.paymentWatchers && inv.paymentWatchers.length > 0 && (
                          <div className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                            <Bell className="w-2.5 h-2.5 text-slate-400" />
                            <span>
                              Watching for payment: {inv.paymentWatchers.map((w) => w.name).join(', ')}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-3 justify-between sm:justify-end border-t sm:border-t-0 pt-2 sm:pt-0">
                        <div className="text-left sm:text-right">
                          <div className="font-extrabold text-slate-900 text-base font-mono">
                            ${inv.invoiceTotal.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase font-semibold">
                            {inv.status || 'Unpaid'}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Alert Watcher Toggle Button */}
                          {onToggleWatch && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => onToggleWatch(account.companyId, inv.id, inv.invoiceDocumentID)}
                              className={`h-8 px-2.5 text-xs font-semibold gap-1.5 transition-all ${
                                inv.isTaggedByCurrentUser
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 hover:text-emerald-900'
                                  : 'text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                              }`}
                              title={
                                inv.isTaggedByCurrentUser
                                  ? 'You will receive email & in-app alerts when this invoice is paid. Click to remove.'
                                  : 'Tag this invoice to get notified via email & in-app when paid.'
                              }
                            >
                              {inv.isTaggedByCurrentUser ? (
                                <>
                                  <BellRing className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Tagged</span>
                                </>
                              ) : (
                                <>
                                  <Bell className="w-3.5 h-3.5 text-slate-500" />
                                  <span>Tag for Paid Alert</span>
                                </>
                              )}
                            </Button>
                          )}

                          {/* Quick Mark Paid Button */}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={markingPaidId === inv.id}
                            onClick={() => handleMarkPaid(inv)}
                            className="h-8 px-2.5 text-xs font-semibold gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                            title="Record invoice as paid in full and notify watchers"
                          >
                            {markingPaidId === inv.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                            <span>Mark Paid</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>

              {/* TAB 3: RATES & CONCESSIONS */}
              <TabsContent value="concessions" className="space-y-5">
                <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-950 leading-relaxed">
                  <strong>Fee &amp; Surcharge Negotiation:</strong> Debt collectors are authorized to adjust rates or waive administrative fees if needed to overcome price sensitivity and secure overdue invoice payments.
                </div>

                {/* Fuel Surcharge Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Percent className="w-3.5 h-3.5 text-[#095c7b]" />
                        Fuel Surcharge Rate
                      </h4>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Current Profile Rate: <strong>{account.serviceFuelSurchargeValue ? `${account.serviceFuelSurchargeValue}%` : 'Standard Rate (Active)'}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs font-semibold text-slate-700">
                      Target Fuel Surcharge Rate (%)
                    </Label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        type="number"
                        step="0.1"
                        placeholder="e.g. 5.0"
                        value={fuelRateDraft}
                        onChange={(e) => setFuelRateDraft(e.target.value)}
                        className="bg-white text-xs border-slate-200 font-mono w-28"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFuelRateDraft('5.0')}
                        className="text-xs bg-white hover:bg-slate-50"
                      >
                        Set 5%
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFuelRateDraft('0')}
                        className="text-xs bg-white text-rose-600 border-rose-200 hover:bg-rose-50"
                      >
                        Waive (0%)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFuelRateDraft('')}
                        className="text-xs bg-white text-slate-500 hover:bg-slate-50"
                      >
                        Reset to Default
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Admin Fee Card */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-[#095c7b]" />
                      Account Admin Fee
                    </h4>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Current Setting: <strong>{adminFeeWaivedDraft ? 'Waived (Not Applicable)' : 'Active / Charged'}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Button
                      type="button"
                      variant={adminFeeWaivedDraft ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setAdminFeeWaivedDraft(!adminFeeWaivedDraft)}
                      className={`text-xs ${
                        adminFeeWaivedDraft
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold'
                          : 'bg-white text-slate-700'
                      }`}
                    >
                      {adminFeeWaivedDraft ? '✓ Admin Fee is Waived' : 'Click to Waive Admin Fee'}
                    </Button>
                    <span className="text-[11px] text-slate-500">
                      {adminFeeWaivedDraft
                        ? 'Customer will not be billed future account admin fees.'
                        : 'Customer is currently billed standard admin fees.'}
                    </span>
                  </div>
                </div>

                {/* Audit Rationale */}
                <div>
                  <Label className="text-xs font-semibold text-slate-700 mb-1 block">
                    Concession Reason / Audit Notes
                  </Label>
                  <Input
                    type="text"
                    value={pricingReason}
                    onChange={(e) => setPricingReason(e.target.value)}
                    placeholder="e.g. Concession offered to resolve dispute; customer committed to pay overdue balance."
                    className="bg-white text-xs border-slate-200"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="button"
                    onClick={handleSavePricing}
                    disabled={isSavingPricing}
                    className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold gap-1.5 shadow-sm active:scale-95 transition-all"
                  >
                    {isSavingPricing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Saving Concessions...
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        Save Concessions to Customer Profile
                      </>
                    )}
                  </Button>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </SheetContent>
      </Sheet>

      {/* Escalation to Sarah Hart Modal */}
      <DebtCancellationDialog
        open={showCancelModal}
        onOpenChange={setShowCancelModal}
        account={account}
        onSuccess={() => {
          onUpdated();
          onOpenChange(false);
        }}
        currentUser={currentUser}
      />
    </>
  );
}
