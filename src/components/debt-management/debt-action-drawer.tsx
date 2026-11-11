'use client';

import React, { useState, useEffect, useMemo } from 'react';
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
import { DatePicker } from '@/components/ui/date-picker';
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
  formatCurrency,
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
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Eye,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { DebtCancellationDialog } from './debt-cancellation-dialog';
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog';
import { DebtEmailInvoicesDialog } from './debt-email-invoices-dialog';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';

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
    icon: CheckCircle2,
    chipClass: 'bg-emerald-50 text-emerald-800 border-emerald-200/90 hover:bg-emerald-100 hover:border-emerald-300',
    iconClass: 'text-emerald-600',
  },
  {
    label: 'Left Urgent Voicemail',
    outcome: 'Left Voicemail' as DebtCallOutcome,
    text: 'Placed call to accounts contact. Call went to voicemail. Left urgent message requesting prompt callback regarding overdue invoices.',
    icon: Phone,
    chipClass: 'bg-amber-50 text-amber-800 border-amber-200/90 hover:bg-amber-100 hover:border-amber-300',
    iconClass: 'text-amber-600',
  },
  {
    label: 'Disputed Fuel / Rates',
    outcome: 'Spoke - Payment Disputed' as DebtCallOutcome,
    text: 'Customer disputing billing amounts (invoicing charges / fuel surcharge). Provided statement breakdown and offered rate review.',
    icon: AlertTriangle,
    chipClass: 'bg-purple-50 text-purple-800 border-purple-200/90 hover:bg-purple-100 hover:border-purple-300',
    iconClass: 'text-purple-600',
  },
  {
    label: 'Temporary Cash Flow Delay',
    outcome: 'Spoke - Customer Hardship' as DebtCallOutcome,
    text: 'Customer cited temporary cash flow constraint. Agreed to an immediate partial payment with the remaining balance to follow.',
    icon: TrendingDown,
    chipClass: 'bg-orange-50 text-orange-800 border-orange-200/90 hover:bg-orange-100 hover:border-orange-300',
    iconClass: 'text-orange-600',
  },
  {
    label: 'Statement Sent via Email',
    outcome: 'Sent Email / SMS' as DebtCallOutcome,
    text: 'Emailed updated account statement showing overdue line items and direct deposit banking details for remittance.',
    icon: Send,
    chipClass: 'bg-sky-50 text-sky-800 border-sky-200/90 hover:bg-sky-100 hover:border-sky-300',
    iconClass: 'text-sky-600',
  },
];

const getOutcomeBadgeStyle = (outcome: DebtCallOutcome) => {
  switch (outcome) {
    case 'Spoke - Payment Promised':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Spoke - Payment Disputed':
      return 'bg-purple-50 text-purple-800 border-purple-200';
    case 'Spoke - Customer Hardship':
      return 'bg-orange-50 text-orange-800 border-orange-200';
    case 'Left Voicemail':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Sent Email / SMS':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'Escalated to CS':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-800 border-slate-200';
  }
};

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

  // View Invoice Details Dialog State
  const [viewingInvoice, setViewingInvoice] = useState<any | null>(null);
  const [isInvoiceDetailsOpen, setIsInvoiceDetailsOpen] = useState(false);
  const [isLoadingInvoice, setIsLoadingInvoice] = useState(false);

  // Email Invoices Dialog State
  const [isEmailInvoicesOpen, setIsEmailInvoicesOpen] = useState(false);
  const [emailSelectedInvoiceIds, setEmailSelectedInvoiceIds] = useState<string[]>([]);

  // Overdue Invoices Sorting (Default: 'date' + 'asc' = oldest first)
  const [invoiceSortKey, setInvoiceSortKey] = useState<'date' | 'amount'>('date');
  const [invoiceSortDir, setInvoiceSortDir] = useState<'asc' | 'desc'>('asc');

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
      setInvoiceSortKey('date');
      setInvoiceSortDir('asc');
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

  // Sorted Overdue Invoices: default oldest first, with user sorting by date or amount
  const sortedInvoices = useMemo(() => {
    if (!account?.invoices) return [];
    const list = [...account.invoices];
    list.sort((a, b) => {
      if (invoiceSortKey === 'date') {
        // Date sorting: 'asc' means oldest date first (earliest date first)
        const dateA = a.invoiceDate || a.dueDate || '';
        const dateB = b.invoiceDate || b.dueDate || '';
        if (dateA && dateB) {
          const comp = dateA.localeCompare(dateB);
          return invoiceSortDir === 'asc' ? comp : -comp;
        }
        if (dateA) return invoiceSortDir === 'asc' ? -1 : 1;
        if (dateB) return invoiceSortDir === 'asc' ? 1 : -1;
        // Fallback by daysOverdue: higher daysOverdue = older invoice
        return invoiceSortDir === 'asc'
          ? b.daysOverdue - a.daysOverdue
          : a.daysOverdue - b.daysOverdue;
      } else if (invoiceSortKey === 'amount') {
        const amtA = a.invoiceTotal ?? 0;
        const amtB = b.invoiceTotal ?? 0;
        return invoiceSortDir === 'asc' ? amtA - amtB : amtB - amtA;
      }
      return 0;
    });
    return list;
  }, [account?.invoices, invoiceSortKey, invoiceSortDir]);

  // Delinquency Risk Scoring
  const getRiskLevel = () => {
    if (!account) return { label: 'Unknown Risk', color: 'bg-slate-500 text-white' };
    if (account.cancellationRequested) return { label: 'Cancellation Escalated', color: 'bg-rose-600 text-white' };
    if (account.maxDaysOverdue >= 60) return { label: 'Critical Risk (60+ Days)', color: 'bg-red-600 text-white' };
    if (account.maxDaysOverdue >= 31) return { label: 'High Risk (31-60 Days)', color: 'bg-rose-500 text-white' };
    if (account.maxDaysOverdue >= 16) return { label: 'Medium Risk (16-30 Days)', color: 'bg-orange-500 text-white' };
    return { label: 'Early Overdue (1-15 Days)', color: 'bg-amber-500 text-white' };
  };

  const risk = getRiskLevel();

  const handleViewInvoice = async (inv: DebtInvoice) => {
    setIsLoadingInvoice(true);
    try {
      const companyId = inv.companyId || account?.companyId;
      if (companyId && inv.id) {
        const snap = await getDoc(doc(firestore, 'companies', companyId, 'invoices', inv.id));
        if (snap.exists()) {
          setViewingInvoice({
            id: snap.id,
            companyId,
            ...snap.data(),
          });
          setIsInvoiceDetailsOpen(true);
          return;
        }
      }
      // Fallback
      setViewingInvoice({
        ...inv,
        id: inv.id,
        companyId,
      });
      setIsInvoiceDetailsOpen(true);
    } catch (err) {
      console.warn('Error fetching invoice doc, using cached debt invoice:', err);
      setViewingInvoice(inv);
      setIsInvoiceDetailsOpen(true);
    } finally {
      setIsLoadingInvoice(false);
    }
  };

  const handleOpenEmailDialog = (invoiceId?: string) => {
    if (invoiceId) {
      setEmailSelectedInvoiceIds([invoiceId]);
    } else if (account?.invoices) {
      setEmailSelectedInvoiceIds(account.invoices.map((i) => i.id));
    }
    setIsEmailInvoicesOpen(true);
  };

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
    if (!account) return;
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
    if (!account) return;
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
    if (!account) return;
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
      `Mark invoice #${inv.invoiceDocumentID} as Paid (${formatCurrency(inv.invoiceTotal)})?\n\nThis will record payment, trigger email & in-app alerts to any debt collectors watching this invoice, and remove it from active debt collection.`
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

  if (!account) return null;

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full sm:max-w-2xl bg-white overflow-y-auto p-0 flex flex-col border-l border-slate-200">
          {/* Top Header Card */}
          <div className="relative overflow-hidden p-6 bg-gradient-to-br from-[#095c7b] via-[#074760] to-[#042838] text-white border-b border-white/10 shadow-md">
            {/* Ambient decorative glow */}
            <div className="absolute top-0 right-0 w-80 h-80 bg-white/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
            <div className="absolute bottom-0 left-1/3 w-60 h-60 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

            <div className="relative z-10 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono uppercase px-2.5 py-0.5 rounded-md bg-white/15 border border-white/20 text-white font-semibold tracking-wider backdrop-blur-sm">
                    {account.accountNumber}
                  </span>
                  <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wide shadow-2xs ${risk.color}`}>
                    {risk.label}
                  </span>
                </div>

                <div className="flex items-center gap-3 pt-0.5">
                  <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center font-black text-sm text-white shrink-0 shadow-inner">
                    {account.companyName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-tight">
                      {account.companyName}
                    </h2>
                    <div className="text-xs text-white/75 flex flex-wrap items-center gap-x-3.5 gap-y-1 mt-1 font-medium">
                      <span className="flex items-center gap-1.5">
                        <Building className="w-3.5 h-3.5 text-white/60" />
                        Franchisee: <strong className="text-white font-semibold">{account.franchiseeName || 'MailPlus'}</strong>
                      </span>
                      {account.contactName && (
                        <span className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-white/60" />
                          Contact: <strong className="text-white font-semibold">{account.contactName}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Total Overdue Exposure Glassmorphic Card */}
              <div className="text-left sm:text-right shrink-0 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 shadow-lg min-w-[185px]">
                <div className="text-[10px] uppercase tracking-wider text-white/75 font-bold">
                  Total Delinquent Balance
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tight mt-0.5 drop-shadow-sm">
                  ${account.totalOverdueBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-white/85 font-medium flex items-center sm:justify-end gap-1.5 mt-1">
                  <span className="inline-block w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                  <span>{account.overdueInvoicesCount} overdue invoice{account.overdueInvoicesCount !== 1 ? 's' : ''}</span>
                </div>
              </div>
            </div>

            {/* Quick Contact & Action Buttons */}
            <div className="relative z-10 flex flex-wrap items-center gap-2.5 mt-5 pt-4 border-t border-white/15">
              {account.phone ? (
                <a
                  href={`tel:${account.phone.replace(/\s+/g, '')}`}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all shadow-sm active:scale-95"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call: {account.phone}
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-white/65 bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 italic">
                  No phone number on record
                </span>
              )}

              {account.email && (
                <a
                  href={`mailto:${account.email}?subject=Overdue%20MailPlus%20Invoices%20-%20${encodeURIComponent(account.companyName)}`}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-medium transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email Accounts
                </a>
              )}

              {/* Attach Invoices into Email */}
              <button
                type="button"
                onClick={() => handleOpenEmailDialog()}
                className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-medium transition-colors cursor-pointer"
                title="Attach overdue invoices and send email statement to customer or a new email ID"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email Invoices Statement</span>
              </button>

              {/* Reassignment Dropdown (Only Admins, Superadmins, and Finance Managers) */}
              <div className="ml-auto flex items-center gap-2">
                <span className="text-xs text-white/70 font-medium">Assigned:</span>
                {canManageAllocations ? (
                  <Select
                    value={reassignUid}
                    onValueChange={handleReassign}
                    disabled={isReassigning}
                  >
                    <SelectTrigger className="h-8 text-xs bg-white/10 hover:bg-white/20 border-white/25 text-white w-40 rounded-xl focus:ring-1 focus:ring-white/50 focus:outline-none">
                      <SelectValue placeholder="Unassigned" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-slate-800 text-slate-100">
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
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white/15 border border-white/20 text-white text-xs font-medium">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-300" />
                    {account.assignedTo?.name || 'Assigned to You'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Tabbed Interactive Workbench */}
          <div className="p-6 flex-1 bg-white">
            <Tabs defaultValue="call_down" className="w-full">
              <TabsList className="grid grid-cols-3 bg-slate-100/90 p-1.5 rounded-2xl mb-6 border border-slate-200/80">
                <TabsTrigger
                  value="call_down"
                  className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-sm text-slate-600 hover:text-slate-900"
                >
                  Call Down &amp; Notes
                </TabsTrigger>
                <TabsTrigger
                  value="invoices"
                  className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-sm text-slate-600 hover:text-slate-900"
                >
                  Overdue Invoices ({account.overdueInvoicesCount})
                </TabsTrigger>
                <TabsTrigger
                  value="concessions"
                  className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-sm text-slate-600 hover:text-slate-900"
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
                          Promised Payment: <strong className="font-mono">{formatCurrency(account.promisedAmount ?? account.totalOverdueBalance)}</strong> on <strong>{account.promiseToPayDate}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Note Fill Chips */}
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <Zap className="w-3.5 h-3.5 text-amber-500" />
                      Quick Call Note Templates
                    </div>
                    <span className="text-[10px] text-slate-400">Click to pre-fill outcome &amp; conversation</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_NOTE_TEMPLATES.map((tpl) => {
                      const Icon = tpl.icon;
                      return (
                        <button
                          key={tpl.label}
                          type="button"
                          onClick={() => handleApplyTemplate(tpl)}
                          className={`text-xs px-3 py-1.5 rounded-xl border flex items-center gap-1.5 font-medium transition-all cursor-pointer shadow-2xs hover:-translate-y-0.5 active:translate-y-0 ${tpl.chipClass}`}
                        >
                          <Icon className={`w-3.5 h-3.5 ${tpl.iconClass}`} />
                          <span>{tpl.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Log Call Form Card */}
                <div className="p-5 rounded-2xl border border-slate-200/90 bg-slate-50/70 space-y-4 shadow-2xs">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200/70">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold">
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                          Record Call Outcome &amp; Schedule
                        </h3>
                        <p className="text-[11px] text-slate-400">Log customer communication &amp; next follow-up</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[11px] bg-white border-slate-200 font-medium text-slate-600 px-2.5 py-1 shadow-2xs">
                      Collector: <strong className="text-slate-900 ml-1">{currentUser?.name || 'You'}</strong>
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700 mb-1.5 block">
                        Call Outcome
                      </Label>
                      <Select value={outcome} onValueChange={(val: any) => setOutcome(val)}>
                        <SelectTrigger className="bg-white text-xs border-slate-200 rounded-xl h-9">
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
                      <div className="flex items-center justify-between mb-1.5">
                        <Label className="text-xs font-semibold text-slate-700 block">
                          Next Call Back Date
                        </Label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(1))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-[10px] font-semibold transition-colors"
                          >
                            +1d
                          </button>
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(2))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-[10px] font-semibold transition-colors"
                          >
                            +2d
                          </button>
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(7))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-[10px] font-semibold transition-colors"
                          >
                            +1w
                          </button>
                        </div>
                      </div>
                      <DatePicker
                        value={nextCallbackDate}
                        onChange={(_date, dateStr) => setNextCallbackDate(dateStr)}
                        placeholder="DD/MM/YYYY"
                        inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9"
                      />
                    </div>
                  </div>

                  {/* Promise to Pay Container */}
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-xs font-bold text-emerald-950">Promise to Pay Commitment (Optional)</span>
                      </div>
                      <span className="text-[10px] text-emerald-700 font-medium">Secures timeline &amp; halts escalation</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <Label className="text-xs font-semibold text-emerald-900 block">
                            Promise to Pay Date
                          </Label>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPromiseToPayDate(getUpcomingFriday())}
                              className="px-2 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold transition-colors"
                            >
                              This Friday
                            </button>
                            <button
                              type="button"
                              onClick={() => setPromiseToPayDate(getEndOfMonth())}
                              className="px-2 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold transition-colors"
                            >
                              Month End
                            </button>
                          </div>
                        </div>
                        <DatePicker
                          value={promiseToPayDate}
                          onChange={(_date, dateStr) => setPromiseToPayDate(dateStr)}
                          placeholder="DD/MM/YYYY"
                          inputClassName="bg-white text-xs border-emerald-300 focus-visible:ring-emerald-500 rounded-xl h-9"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <Label className="text-xs font-semibold text-emerald-900 block">
                            Promised Amount ($ AUD)
                          </Label>
                          <button
                            type="button"
                            onClick={() => setPromisedAmount(String(account.totalOverdueBalance))}
                            className="px-2 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold transition-colors"
                          >
                            Full (${account.totalOverdueBalance.toLocaleString('en-AU', { maximumFractionDigits: 0 })})
                          </button>
                        </div>
                        <Input
                          type="number"
                          step="0.01"
                          placeholder={account.totalOverdueBalance.toFixed(2)}
                          value={promisedAmount}
                          onChange={(e) => setPromisedAmount(e.target.value)}
                          className="bg-white text-xs border-emerald-300 focus-visible:ring-emerald-500 font-mono rounded-xl h-9"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Notes Textarea */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <Label className="text-xs font-semibold text-slate-700 block">
                        Call Notes &amp; Conversation Details
                      </Label>
                      <span className="text-[10px] text-slate-400">Recorded into permanent audit timeline</span>
                    </div>
                    <Textarea
                      rows={3}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="e.g. Spoke to Jane in accounts. Confirmed invoice received. Scheduled EFT payment for Friday..."
                      className="bg-white text-xs border-slate-200 focus-visible:ring-[#095c7b] rounded-xl resize-y"
                    />
                  </div>

                  <div className="flex flex-wrap justify-between items-center gap-3 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowCancelModal(true)}
                      className="border border-rose-200 bg-rose-50/80 text-rose-700 hover:bg-rose-100 hover:text-rose-800 hover:border-rose-300 text-xs font-semibold rounded-xl px-4 py-2 h-9 gap-2 shadow-2xs transition-all active:scale-[0.98]"
                    >
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      Escalate to Sarah (Cancel)
                    </Button>

                    <Button
                      type="button"
                      onClick={handleSaveNote}
                      disabled={isSavingNote || !noteText.trim()}
                      className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 py-2 h-9 gap-2 shadow-sm shadow-[#095c7b]/25 active:scale-[0.98] transition-all disabled:opacity-50"
                    >
                      {isSavingNote ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Saving Log...
                        </>
                      ) : (
                        <>
                          <Save className="w-4 h-4" />
                          Save Call Note &amp; Schedule
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                {/* Notes History Timeline */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-slate-500" />
                      Contact &amp; Call History Timeline
                    </h4>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold">
                      {callNotes.length} log{callNotes.length !== 1 ? 's' : ''}
                    </span>
                  </div>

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
                    <div className="relative pl-5 space-y-3.5 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                      {callNotes.map((note) => (
                        <div
                          key={note.id}
                          className="relative p-3.5 rounded-xl border border-slate-200 bg-white shadow-2xs text-xs space-y-2 hover:border-slate-300 transition-colors"
                        >
                          <span className="absolute -left-[23px] top-3.5 w-2.5 h-2.5 rounded-full bg-[#095c7b] ring-4 ring-white" />
                          <div className="flex items-center justify-between">
                            <Badge variant="outline" className={`text-[10px] font-bold ${getOutcomeBadgeStyle(note.outcome)}`}>
                              {note.outcome}
                            </Badge>
                            <span className="text-[11px] text-slate-400 font-medium">
                              {new Date(note.createdAt).toLocaleString('en-AU', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })}
                            </span>
                          </div>
                          <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {note.note}
                          </p>
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                            <span>Logged by: <strong className="text-slate-700">{note.authorName}</strong></span>
                            {note.promiseToPayDate && (
                              <span className="text-emerald-800 font-bold font-mono bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                Promise: {note.promiseToPayDate} ({formatCurrency(note.promisedAmount ?? 0)})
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
                {/* Summary & Sorting Controls Toolbar */}
                <div className="p-3.5 bg-slate-50/80 border border-slate-200/90 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5 mr-1">
                      <ArrowUpDown className="w-3.5 h-3.5 text-[#095c7b]" />
                      Sort Invoices:
                    </span>

                    {/* Segmented Sort Buttons */}
                    <div className="inline-flex p-0.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs">
                      {/* Date Sort Toggle */}
                      <button
                        type="button"
                        onClick={() => {
                          if (invoiceSortKey === 'date') {
                            setInvoiceSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                          } else {
                            setInvoiceSortKey('date');
                            setInvoiceSortDir('asc'); // Default oldest first
                          }
                        }}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                          invoiceSortKey === 'date'
                            ? 'bg-[#095c7b] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                        title={
                          invoiceSortKey === 'date'
                            ? invoiceSortDir === 'asc'
                              ? 'Currently sorted by Oldest Date First. Click for Newest First.'
                              : 'Currently sorted by Newest Date First. Click for Oldest First.'
                            : 'Sort by Invoice Date (Oldest First)'
                        }
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Invoice Date</span>
                        {invoiceSortKey === 'date' && (
                          <span className="text-[10px] font-bold bg-white/20 px-1.5 py-0.2 rounded ml-0.5">
                            {invoiceSortDir === 'asc' ? 'Oldest First' : 'Newest First'}
                          </span>
                        )}
                        {invoiceSortKey === 'date' && (
                          invoiceSortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-white" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-white" />
                          )
                        )}
                      </button>

                      {/* Amount Sort Toggle */}
                      <button
                        type="button"
                        onClick={() => {
                          if (invoiceSortKey === 'amount') {
                            setInvoiceSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                          } else {
                            setInvoiceSortKey('amount');
                            setInvoiceSortDir('desc'); // Default highest first
                          }
                        }}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${
                          invoiceSortKey === 'amount'
                            ? 'bg-[#095c7b] text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                        title={
                          invoiceSortKey === 'amount'
                            ? invoiceSortDir === 'desc'
                              ? 'Currently sorted by Highest Amount First. Click for Lowest First.'
                              : 'Currently sorted by Lowest Amount First. Click for Highest First.'
                            : 'Sort by Invoice Amount (Highest First)'
                        }
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        <span>Amount</span>
                        {invoiceSortKey === 'amount' && (
                          <span className="text-[10px] font-bold bg-white/20 px-1.5 py-0.2 rounded ml-0.5">
                            {invoiceSortDir === 'desc' ? 'High → Low' : 'Low → High'}
                          </span>
                        )}
                        {invoiceSortKey === 'amount' && (
                          invoiceSortDir === 'desc' ? (
                            <ArrowDown className="w-3 h-3 text-white" />
                          ) : (
                            <ArrowUp className="w-3 h-3 text-white" />
                          )
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Total Overdue Balance Chip & Email Action Button */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-slate-500 font-medium">
                      {sortedInvoices.length} overdue invoice{sortedInvoices.length !== 1 ? 's' : ''}
                    </span>
                    <div className="font-mono font-extrabold text-[#095c7b] text-xs bg-[#095c7b]/10 border border-[#095c7b]/20 px-3 py-1 rounded-xl">
                      Total: ${account.totalOverdueBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleOpenEmailDialog()}
                      className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-3.5 h-8 gap-1.5 shadow-2xs active:scale-95 transition-all"
                      title="Attach overdue invoices into an email to send to customer or a new email ID"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Email Invoices ({sortedInvoices.length})</span>
                    </Button>
                  </div>
                </div>

                <div className="space-y-3">
                  {sortedInvoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="p-4 rounded-2xl border border-slate-200 hover:border-[#095c7b]/30 hover:shadow-sm transition-all bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleViewInvoice(inv)}
                            className="font-mono font-bold text-slate-900 text-sm hover:text-[#095c7b] hover:underline flex items-center gap-1 cursor-pointer transition-colors"
                            title="Click to view full invoice"
                          >
                            <span>{inv.invoiceDocumentID}</span>
                            <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-[#095c7b]" />
                          </button>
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
                            {formatCurrency(inv.invoiceTotal)}
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase font-semibold">
                            {inv.status || 'Unpaid'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {/* View Full Invoice Details */}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleViewInvoice(inv)}
                            className="h-8 px-2.5 text-xs font-semibold rounded-xl gap-1 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                            title="View full printable invoice details and line items"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#095c7b]" />
                            <span>View</span>
                          </Button>

                          {/* Attach to Email */}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenEmailDialog(inv.id)}
                            className="h-8 px-2.5 text-xs font-semibold rounded-xl gap-1 text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900"
                            title="Attach this invoice into an email"
                          >
                            <Mail className="w-3.5 h-3.5 text-[#095c7b]" />
                            <span>Email</span>
                          </Button>

                          {/* Alert Watcher Toggle Button */}
                          {onToggleWatch && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => onToggleWatch(account.companyId, inv.id, inv.invoiceDocumentID)}
                              className={`h-8 px-2.5 text-xs font-semibold rounded-xl gap-1.5 transition-all ${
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
                            className="h-8 px-2.5 text-xs font-semibold rounded-xl gap-1.5 text-emerald-700 border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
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
                <div className="p-4.5 rounded-2xl border border-slate-200/90 bg-slate-50/70 space-y-3 shadow-2xs">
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
                        className="bg-white text-xs border-slate-200 font-mono w-28 rounded-xl"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFuelRateDraft('5.0')}
                        className="text-xs bg-white hover:bg-slate-50 rounded-xl"
                      >
                        Set 5%
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFuelRateDraft('0')}
                        className="text-xs bg-white text-rose-600 border-rose-200 hover:bg-rose-50 rounded-xl"
                      >
                        Waive (0%)
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setFuelRateDraft('')}
                        className="text-xs bg-white text-slate-500 hover:bg-slate-50 rounded-xl"
                      >
                        Reset to Default
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Admin Fee Card */}
                <div className="p-4.5 rounded-2xl border border-slate-200/90 bg-slate-50/70 space-y-3 shadow-2xs">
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
                      className={`text-xs rounded-xl ${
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
                  <Label className="text-xs font-semibold text-slate-700 mb-1.5 block">
                    Concession Reason / Audit Notes
                  </Label>
                  <Input
                    type="text"
                    value={pricingReason}
                    onChange={(e) => setPricingReason(e.target.value)}
                    placeholder="e.g. Concession offered to resolve dispute; customer committed to pay overdue balance."
                    className="bg-white text-xs border-slate-200 rounded-xl"
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <Button
                    type="button"
                    onClick={handleSavePricing}
                    disabled={isSavingPricing}
                    className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 py-2 h-9 gap-2 shadow-sm shadow-[#095c7b]/25 active:scale-[0.98] transition-all"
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

      {/* View Full Invoice Details & Printable Dialog */}
      <InvoiceDetailsDialog
        isOpen={isInvoiceDetailsOpen}
        onOpenChange={setIsInvoiceDetailsOpen}
        invoice={viewingInvoice}
        companyId={account.companyId}
        companyName={account.companyName}
        companyAbn={account.abn}
        franchiseeName={account.franchiseeName}
        onInvoiceUpdated={() => {
          onUpdated();
        }}
      />

      {/* Email Attached Invoices Dialog */}
      <DebtEmailInvoicesDialog
        open={isEmailInvoicesOpen}
        onOpenChange={setIsEmailInvoicesOpen}
        account={account}
        initialSelectedInvoiceIds={emailSelectedInvoiceIds}
        currentUser={currentUser}
        onSuccess={() => {
          onUpdated();
          fetchNotes(account.companyId);
        }}
      />
    </>
  );
}
