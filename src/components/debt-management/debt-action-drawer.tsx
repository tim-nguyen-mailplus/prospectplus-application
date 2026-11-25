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
import { LeadStatusBadge } from '@/components/lead-status-badge';
import type { LeadStatus } from '@/lib/types';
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
  DebtOpenTicket,
  DebtContact,
  formatCurrency,
} from '@/lib/debt-management-types';
import { evaluateLastContact } from '@/lib/debt-management/last-contact';
import { cn } from '@/lib/utils';
import {
  Phone,
  Mail,
  Calendar,
  Clock,
  DollarSign,
  AlertTriangle,
  AlertCircle,
  FileText,
  UserCheck,
  UserPlus,
  Send,
  Save,
  CheckCircle2,
  Percent,
  ShieldAlert,
  Loader2,
  ExternalLink,
  Receipt,
  User,
  Users,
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
import { LogEnquiryDialog } from '@/components/accounts-enquiries/log-enquiry-dialog';
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog';
import { DebtEmailInvoicesDialog } from './debt-email-invoices-dialog';
import { InvoicePortalEditor } from './invoice-portal-editor';
import { doc, getDoc, collection, query, where, orderBy, getDocs, limit } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { initiateOutboundCall, buildInitiatedCallActivity, resolveUserTelephonyProvider } from '@/lib/telephony';
import { logActivity } from '@/services/firebase';
import { getCallTranscriptByCallId } from '@/ai/flows/get-call-transcript-flow';
import { analyzeDebtCall, AnalyzeDebtCallOutput } from '@/ai/flows/analyze-debt-call-flow';
import { TranscriptViewer } from '@/components/transcript-viewer';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Headphones, Volume2, Play, RefreshCw, Wand2, Power, PowerOff } from 'lucide-react';
import { RtaShipMateStatusDialog } from '@/components/rta-shipmate-status-dialog';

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
  const { user, userProfile } = useAuth();

  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);

  // Call Note Form States
  const [outcome, setOutcome] = useState<DebtCallOutcome>('Spoke - Payment Promised');
  const [noteText, setNoteText] = useState('');
  const [nextCallbackDate, setNextCallbackDate] = useState('');
  const [promiseToPayDate, setPromiseToPayDate] = useState('');
  const [promisedAmount, setPromisedAmount] = useState<string>('');
  const [isSavingNote, setIsSavingNote] = useState(false);

  // Telephony Calls & Transcripts State
  const [callActivities, setCallActivities] = useState<any[]>([]);
  const [transcriptsMap, setTranscriptsMap] = useState<Record<string, any>>({});
  const [isLoadingCalls, setIsLoadingCalls] = useState(false);
  const [fetchingTranscriptId, setFetchingTranscriptId] = useState<string | null>(null);
  const [selectedTranscript, setSelectedTranscript] = useState<any | null>(null);
  const [isTranscriptViewerOpen, setIsTranscriptViewerOpen] = useState(false);

  // Active Dialing Indicator
  const [activeDialingNumber, setActiveDialingNumber] = useState<string | null>(null);

  // AI Extraction & Note Polish State
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiAnalysisResult, setAiAnalysisResult] = useState<AnalyzeDebtCallOutput | null>(null);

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
  const [showLogEnquiryModal, setShowLogEnquiryModal] = useState(false);
  const [rtaStatusModalMode, setRtaStatusModalMode] = useState<'deactivate' | 'activate' | null>(null);
  const [isRtaDeactivated, setIsRtaDeactivated] = useState(
    Boolean(account?.mailplusCustomerDeactivated)
  );

  useEffect(() => {
    setIsRtaDeactivated(Boolean(account?.mailplusCustomerDeactivated));
  }, [account?.companyId, account?.mailplusCustomerDeactivated]);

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

  // Phone, Linked Contacts & Open Tickets States
  const [resolvedPhone, setResolvedPhone] = useState<string>('');
  const [contacts, setContacts] = useState<DebtContact[]>([]);
  const [openTickets, setOpenTickets] = useState<DebtOpenTicket[]>([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [selectedContact, setSelectedContact] = useState<DebtContact | null>(null);
  const [activeTab, setActiveTab] = useState<string>('call_down');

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

  const fetchOpenTickets = async (companyId: string, accountNumber?: string, companyName?: string) => {
    if (!companyId && !accountNumber && !companyName) return;
    setIsLoadingTickets(true);
    try {
      const res = await fetch(
        `/api/debt-management?ticketsForCompany=${encodeURIComponent(companyId)}&accountNumber=${encodeURIComponent(accountNumber || '')}&companyName=${encodeURIComponent(companyName || '')}`,
        {
          headers: {
            'x-user-uid': user?.uid || '',
            'x-user-role': userProfile?.activeRole || userProfile?.role || '',
            'x-user-email': user?.email || '',
          },
        }
      );
      if (res.ok) {
        const d = await res.json();
        setOpenTickets(d.tickets || []);
      }
    } catch (err) {
      console.error('Error fetching company open tickets:', err);
    } finally {
      setIsLoadingTickets(false);
    }
  };

  const fetchLiveCompanyDetails = async (companyId: string) => {
    if (!companyId) return;
    try {
      const res = await fetch(`/api/debt-management?companyDetails=${encodeURIComponent(companyId)}`, {
        headers: {
          'x-user-uid': user?.uid || '',
          'x-user-role': userProfile?.activeRole || userProfile?.role || '',
          'x-user-email': user?.email || '',
        },
      });
      if (res.ok) {
        const d = await res.json();
        if (d.company) {
          if (d.company.phone) {
            setResolvedPhone(d.company.phone);
          }
          if (Array.isArray(d.company.contacts) && d.company.contacts.length > 0) {
            setContacts(d.company.contacts);
          }
        }
      }
    } catch (err) {
      console.error('Error fetching live company details:', err);
    }
  };

  // Sync draft states on account load
  useEffect(() => {
    if (account) {
      setResolvedPhone(account.phone || account.customerPhone || '');
      setContacts(account.contacts || []);
      setOpenTickets(account.openTickets || []);
      setSelectedContact(null);
      setActiveTab('call_down');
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
      setAiAnalysisResult(null);
      setActiveDialingNumber(null);
      fetchNotes(account.companyId);
      fetchCallsAndTranscripts(account.companyId);
      fetchOpenTickets(account.companyId, account.accountNumber, account.companyName);
      if (!account.phone || !account.contacts || account.contacts.length === 0) {
        fetchLiveCompanyDetails(account.companyId);
      }
    }
  }, [account]);

  const fetchCallsAndTranscripts = async (companyId: string) => {
    if (!companyId) return;
    setIsLoadingCalls(true);
    try {
      const actRef = collection(firestore, 'companies', companyId, 'activity');
      const actSnap = await getDocs(
        query(actRef, where('type', '==', 'Call'), orderBy('date', 'desc'), limit(50))
      ).catch(() => null);

      if (actSnap && !actSnap.empty) {
        setCallActivities(actSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
      } else {
        setCallActivities([]);
      }

      const transRef = collection(firestore, 'companies', companyId, 'transcripts');
      const transSnap = await getDocs(
        query(transRef, orderBy('date', 'desc'), limit(50))
      ).catch(() => null);

      if (transSnap && !transSnap.empty) {
        const tMap: Record<string, any> = {};
        transSnap.docs.forEach((d) => {
          const data = d.data();
          if (data.callId) {
            tMap[String(data.callId)] = { id: d.id, ...data };
          }
        });
        setTranscriptsMap(tMap);
      } else {
        setTranscriptsMap({});
      }
    } catch (e) {
      console.error('Error loading debt customer calls/transcripts:', e);
    } finally {
      setIsLoadingCalls(false);
    }
  };

  const handleInitiateCall = async (phoneToCall?: string, contactName?: string) => {
    const rawPhone = phoneToCall || resolvedPhone || account?.phone || account?.customerPhone;
    if (!rawPhone || !account) return;
    const cleanPhone = rawPhone.trim().replace(/[^\d+]/g, '');
    if (!cleanPhone) {
      toast({ variant: 'destructive', title: 'Invalid Phone', description: 'No valid phone number to dial.' });
      return;
    }

    const provider = resolveUserTelephonyProvider(userProfile);
    const providerLabel = provider === 'dialpad' ? 'Dialpad' : 'AirCall';

    initiateOutboundCall(cleanPhone, userProfile);
    setActiveDialingNumber(cleanPhone);

    if (contactName) {
      const matched = contacts.find((c) => c.name === contactName);
      if (matched) {
        setSelectedContact(matched);
      }
    }

    try {
      const activityPayload = buildInitiatedCallActivity(cleanPhone, userProfile, {
        sourceLabel: 'Debt Management',
        contextLabel: `${account.companyName}${contactName ? ` (${contactName})` : ''}`,
      });
      await logActivity(account.companyId, activityPayload, 'companies');
      toast({
        title: `Opening ${providerLabel}`,
        description: `Dialing ${cleanPhone} for ${account.companyName}${contactName ? ` (${contactName})` : ''}...`,
      });
      // Refresh call activities list after a brief delay
      setTimeout(() => {
        fetchCallsAndTranscripts(account.companyId);
      }, 1500);
    } catch (err: any) {
      console.error('Error logging initiated call activity:', err);
    }
  };

  const handleFetchTranscript = async (callId: string) => {
    if (!callId || !account) return;
    setFetchingTranscriptId(callId);
    try {
      const provider = resolveUserTelephonyProvider(userProfile);
      const res = await getCallTranscriptByCallId({
        callId,
        leadId: account.companyId,
        leadAuthor: currentUser?.name || user?.displayName || 'Debt Collector',
        provider,
        collectionType: 'companies',
      });

      if (res.transcriptFound) {
        toast({ title: 'Transcript Retrieved', description: 'Call transcript loaded successfully.' });
        // Refresh transcripts
        const transRef = collection(firestore, 'companies', account.companyId, 'transcripts');
        const snap = await getDocs(query(transRef, where('callId', '==', callId), limit(1)));
        if (!snap.empty) {
          const tDoc = { id: snap.docs[0].id, ...snap.docs[0].data() };
          setTranscriptsMap((prev) => ({ ...prev, [callId]: tDoc }));
          setSelectedTranscript(tDoc);
          setIsTranscriptViewerOpen(true);
        }
      } else {
        toast({
          variant: 'destructive',
          title: 'Transcript Pending',
          description:
            res.error ||
            'Transcript is still processing or unavailable in your telephony account. You can listen to the audio recording or click "⚡ Polish with AI" on your rough notes.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Failed to fetch transcript.',
      });
    } finally {
      setFetchingTranscriptId(null);
    }
  };

  const handleAnalyzeWithAI = async (sourceType: 'transcript' | 'rough_notes', contentToAnalyze?: string) => {
    if (!account) return;
    const text = (contentToAnalyze || (sourceType === 'rough_notes' ? noteText : '')).trim();
    if (!text) {
      toast({
        variant: 'destructive',
        title: 'No Content to Analyze',
        description:
          sourceType === 'rough_notes'
            ? 'Please enter some rough notes or bullet points into the note box first.'
            : 'No transcript content found to analyze.',
      });
      return;
    }

    setIsAnalyzingAI(true);
    try {
      const res = await analyzeDebtCall({
        sourceType,
        content: text,
        companyName: account.companyName,
        totalOverdueBalance: account.totalOverdueBalance,
        overdueInvoices: account.invoices.map((i) => i.invoiceDocumentID || i.id),
      });

      if (res.success && res.data) {
        setAiAnalysisResult(res.data);
        toast({
          title: '✨ AI Analysis Complete',
          description: 'Review the extracted summary and click "Apply" to populate the form.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Analysis Failed',
          description: res.error || 'Could not analyze call content.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Analysis Error',
        description: err?.message || 'Failed to analyze call.',
      });
    } finally {
      setIsAnalyzingAI(false);
    }
  };

  const handleApplyAISummary = (analysis: AnalyzeDebtCallOutput) => {
    if (analysis.outcome) setOutcome(analysis.outcome);
    if (analysis.promiseToPayDate) setPromiseToPayDate(analysis.promiseToPayDate);
    if (analysis.promisedAmount != null) setPromisedAmount(String(analysis.promisedAmount));
    if (analysis.recommendedCallbackDate) setNextCallbackDate(analysis.recommendedCallbackDate);
    if (analysis.structuredNote) setNoteText(analysis.structuredNote);

    toast({
      title: 'Applied to Call Log',
      description: 'Outcome, commitments, dates, and structured note have been populated.',
    });
  };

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

  // Overdue Risk Scoring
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
      let formattedNote = noteText.trim();
      if (selectedContact) {
        const contactHeader = `Spoke with: ${selectedContact.name}${selectedContact.title ? ` (${selectedContact.title})` : ''}`;
        if (!formattedNote.includes(selectedContact.name)) {
          formattedNote = `[${contactHeader}]\n${formattedNote}`;
        }
      }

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
          note: formattedNote,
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

  const handleAddToMyList = async () => {
    if (!account) return;
    if (!currentUser?.uid) {
      toast({
        title: 'Sign in required',
        description: 'You must be signed in to add an account to your list.',
        variant: 'destructive',
      });
      return;
    }

    setIsReassigning(true);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser.name || 'Debt Specialist',
          'x-user-email': currentUser.email || '',
          'x-user-uid': currentUser.uid,
        },
        body: JSON.stringify({
          action: 'add_to_my_list',
          companyId: account.companyId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to add account to your list.');
      }

      setReassignUid(currentUser.uid);
      toast({
        title: 'Added to My List',
        description: data.message || 'Account assigned to your list.',
      });

      onUpdated();
    } catch (err: any) {
      toast({
        title: 'Action Failed',
        description: err.message || 'Could not add account to your list.',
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
        <SheetContent className="w-full sm:max-w-3xl md:max-w-5xl lg:max-w-6xl xl:max-w-[94vw] 2xl:max-w-[1440px] bg-slate-100 overflow-y-auto p-0 flex flex-col border-l border-slate-200 shadow-2xl">
          <SheetHeader className="sr-only">
            <SheetTitle>Debt Action Drawer - {account.companyName}</SheetTitle>
            <SheetDescription>Work account, log calls, review overdue invoices, and manage debt recovery.</SheetDescription>
          </SheetHeader>

          {/* Top Header Card */}
          <div className="relative overflow-hidden p-6 bg-gradient-to-br from-[#095c7b] via-[#074760] to-[#042838] text-white border-b border-white/10 shadow-md">
            {/* Ambient decorative glow */}
            <div className="absolute top-0 right-0 w-80 h-80 bg-white/5 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20" />
            <div className="absolute bottom-0 left-1/3 w-60 h-60 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

            <div className="relative z-10 flex flex-col lg:flex-row lg:items-start justify-between gap-5">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono uppercase px-2.5 py-0.5 rounded-md bg-white/15 border border-white/20 text-white font-semibold tracking-wider backdrop-blur-sm">
                    ACCT: {account.accountNumber}
                  </span>
                  <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wide shadow-2xs ${risk.color}`}>
                    {risk.label}
                  </span>
                  {account.companyStatus && (
                    <span title={`Company Status: ${account.companyStatus}`}>
                      <LeadStatusBadge status={account.companyStatus as LeadStatus} />
                    </span>
                  )}
                  {account.cancellationRequested && (
                    <Badge variant="destructive" className="text-[10px] uppercase font-bold bg-rose-600 text-white border-0 shadow-2xs">
                      Escalated to Sarah
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-3.5 pt-0.5">
                  <div className="w-12 h-12 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center font-black text-base text-white shrink-0 shadow-inner">
                    {account.companyName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-tight">
                      {account.companyName}
                    </h2>
                    <div className="text-xs text-white/80 flex flex-wrap items-center gap-x-4 gap-y-1 mt-1 font-medium">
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
                      {account.abn && (
                        <span className="text-white/60 font-mono text-[11px]">
                          ABN: {account.abn}
                        </span>
                      )}
                    </div>
                    <div className="mt-2">
                      <InvoicePortalEditor
                        companyId={account.companyId}
                        companyName={account.companyName}
                        requiresPortalInvoiceSubmission={account.requiresPortalInvoiceSubmission}
                        invoicePortalUrl={account.invoicePortalUrl}
                        currentUser={currentUser}
                        variant="dark-banner"
                        onUpdated={() => onUpdated()}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Total Overdue Balance Glassmorphic Card */}
              <div className="text-left lg:text-right shrink-0 bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-4 shadow-lg min-w-[200px]">
                <div className="text-[10px] uppercase tracking-wider text-white/75 font-bold">
                  Total Overdue Balance
                </div>
                <div className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tight mt-0.5 drop-shadow-sm">
                  ${account.totalOverdueBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-white/85 font-medium flex items-center lg:justify-end gap-1.5 mt-1">
                  <span className="inline-block w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                  <span>{account.overdueInvoicesCount} overdue invoice{account.overdueInvoicesCount !== 1 ? 's' : ''}</span>
                </div>
              </div>
            </div>

            {/* Quick Contact & Action Buttons Toolbar */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5 mt-5 pt-4 border-t border-white/15">
              <div className="flex flex-wrap items-center gap-2">
                {(resolvedPhone || account.phone || account.customerPhone) ? (
                  <button
                    type="button"
                    onClick={() => handleInitiateCall(resolvedPhone || account.phone || account.customerPhone)}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                    title="Click to dial via AirCall / Dialpad and record call activity"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call: {resolvedPhone || account.phone || account.customerPhone}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-white/65 bg-white/10 px-3 py-1.5 rounded-xl border border-white/10 italic">
                    No phone number on record
                  </span>
                )}

                {/* Open Tickets Pill */}
                {openTickets.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('open-tickets-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold transition-all shadow-sm active:scale-95 cursor-pointer"
                    title="Customer has open support or delivery tickets. Click to inspect."
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    {openTickets.length} Open {openTickets.length === 1 ? 'Ticket' : 'Tickets'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById('open-tickets-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white/80 text-xs font-medium transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                    0 Tickets
                  </button>
                )}

                {/* Linked Contacts Pill */}
                <button
                  type="button"
                  onClick={() => {
                    document.getElementById('linked-contacts-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-medium transition-colors cursor-pointer"
                  title="View linked contacts"
                >
                  <Users className="w-3.5 h-3.5 text-white/80" />
                  {contacts.length} Linked Contact{contacts.length !== 1 ? 's' : ''}
                </button>

                {/* Invoices Pill */}
                <button
                  type="button"
                  onClick={() => {
                    document.getElementById('overdue-invoices-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-medium transition-colors cursor-pointer"
                  title="View overdue invoices"
                >
                  <FileText className="w-3.5 h-3.5 text-white/80" />
                  {account.overdueInvoicesCount} Overdue Invoice{account.overdueInvoicesCount !== 1 ? 's' : ''}
                </button>

                {(() => {
                  const lc = evaluateLastContact(account.lastContactedAt);
                  const pillStyle =
                    lc.status === 'never' || lc.status === 'stale'
                      ? 'bg-rose-500/25 border-rose-300/40 text-rose-100'
                      : lc.status === 'aging'
                        ? 'bg-amber-500/25 border-amber-300/40 text-amber-100'
                        : 'bg-emerald-500/25 border-emerald-300/40 text-emerald-100';
                  return (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 py-1.5 px-3 rounded-xl border text-xs font-semibold',
                        pillStyle
                      )}
                      title={
                        [
                          lc.formattedDateTime ? `Last contacted: ${lc.formattedDateTime}` : 'Never contacted by Debt Management',
                          account.lastContactOutcome ? `Outcome: ${account.lastContactOutcome}` : null,
                          account.lastContactedBy?.name ? `By: ${account.lastContactedBy.name}` : null,
                        ]
                          .filter(Boolean)
                          .join(' • ')
                      }
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Last Contacted: {lc.label}
                        {account.lastContactedBy?.name ? ` (${account.lastContactedBy.name.split(' ')[0]})` : ''}
                      </span>
                    </span>
                  );
                })()}

                {account.email && (
                  <a
                    href={`mailto:${account.email}?subject=Overdue%20MailPlus%20Invoices%20-%20${encodeURIComponent(account.companyName)}`}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-medium transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Email Accounts
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => handleOpenEmailDialog()}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-medium transition-colors cursor-pointer"
                  title="Attach overdue invoices and send email statement"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Email Invoices Statement</span>
                </button>
              </div>

              {/* Reassignment Dropdown & Add to My List */}
              <div className="flex flex-wrap items-center gap-2">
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
                    {account.assignedTo
                      ? account.assignedTo.uid === currentUser?.uid
                        ? 'Assigned to You'
                        : account.assignedTo.name
                      : 'Unassigned'}
                  </span>
                )}
                {account.assignedTo?.uid !== currentUser?.uid && (
                  <button
                    type="button"
                    disabled={isReassigning}
                    onClick={handleAddToMyList}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-all active:scale-95 cursor-pointer"
                    title="Assign this account to yourself and add it to My List"
                  >
                    {isReassigning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <UserPlus className="w-3.5 h-3.5" />
                    )}
                    <span>{isReassigning ? 'Adding...' : 'Add to My List'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Active Dialing Status Alert */}
            {activeDialingNumber && (
              <div className="relative z-10 mt-3 p-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-white flex items-center justify-between text-xs animate-in fade-in-50">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                  <span>
                    Call placed to <strong>{activeDialingNumber}</strong>. When call ends in AirCall / Dialpad, recording and transcript will sync below.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDialingNumber(null)}
                  className="text-[11px] text-white/80 hover:text-white underline ml-3 shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>

          {/* DUAL-PANE OPERATIONAL WORKBENCH */}
          <div className="p-4 sm:p-6 bg-slate-100/90 flex-1">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              
              {/* LEFT COLUMN: CONTEXT & INTELLIGENCE (5 COLS) */}
              <div className="lg:col-span-5 space-y-5">
                
                {/* 1. Linked Company Contacts Card */}
                <div id="linked-contacts-section" className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider">
                          Linked Contacts ({contacts.length})
                        </h3>
                        <p className="text-[11px] text-slate-400">Direct contacts &amp; accounts payable</p>
                      </div>
                    </div>
                    {(resolvedPhone || account.phone) && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleInitiateCall(resolvedPhone || account.phone)}
                        className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs h-7 px-2.5 font-bold gap-1 shadow-2xs cursor-pointer"
                        title="Dial main company number"
                      >
                        <Phone className="w-3 h-3 text-emerald-300" />
                        <span>Dial Main</span>
                      </Button>
                    )}
                  </div>

                  {contacts.length === 0 ? (
                    <div className="text-xs text-slate-500 py-3 text-center bg-slate-50 rounded-xl border border-slate-100 italic">
                      No individual contacts linked. Main number: {resolvedPhone || account.phone || 'N/A'}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {contacts.map((contact, idx) => {
                        const isSelected = selectedContact?.name === contact.name;
                        return (
                          <div
                            key={contact.id || idx}
                            className={cn(
                              "p-3 rounded-xl border transition-all text-xs flex flex-col justify-between gap-2",
                              isSelected
                                ? "bg-sky-50/90 border-sky-300 shadow-xs"
                                : "bg-slate-50/60 hover:bg-slate-50 border-slate-200/90"
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 flex items-center gap-1.5 truncate">
                                  <span className="truncate">{contact.name}</span>
                                  {contact.isAccountsPayable && (
                                    <Badge variant="outline" className="text-[9px] uppercase px-1.5 py-0 font-bold bg-emerald-50 text-emerald-700 border-emerald-300 shrink-0">
                                      Accounts Payable
                                    </Badge>
                                  )}
                                  {contact.isPrimary && !contact.isAccountsPayable && (
                                    <Badge variant="outline" className="text-[9px] uppercase px-1.5 py-0 font-bold bg-sky-50 text-sky-700 border-sky-300 shrink-0">
                                      Primary
                                    </Badge>
                                  )}
                                </div>
                                {contact.title && (
                                  <div className="text-[11px] text-slate-500 truncate">{contact.title}</div>
                                )}
                              </div>

                              <Button
                                type="button"
                                variant={isSelected ? "default" : "outline"}
                                size="sm"
                                onClick={() => setSelectedContact(isSelected ? null : contact)}
                                className={cn(
                                  "h-6 text-[10px] px-2 font-semibold shrink-0 cursor-pointer",
                                  isSelected ? "bg-[#095c7b] text-white" : "bg-white text-slate-600 hover:text-slate-900 border-slate-200"
                                )}
                              >
                                {isSelected ? "✓ Spoke With" : "Select"}
                              </Button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-200/60 text-[11px]">
                              {contact.phone && (
                                <button
                                  type="button"
                                  onClick={() => handleInitiateCall(contact.phone, contact.name)}
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-emerald-700 bg-white hover:bg-emerald-50 px-2 py-0.5 rounded font-mono border border-slate-200 hover:border-emerald-300 transition-colors cursor-pointer"
                                  title={`Dial Phone for ${contact.name}`}
                                >
                                  <Phone className="w-3 h-3 text-emerald-600" />
                                  {contact.phone}
                                </button>
                              )}
                              {contact.mobile && contact.mobile !== contact.phone && (
                                <button
                                  type="button"
                                  onClick={() => handleInitiateCall(contact.mobile, contact.name)}
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-emerald-700 bg-white hover:bg-emerald-50 px-2 py-0.5 rounded font-mono border border-slate-200 hover:border-emerald-300 transition-colors cursor-pointer"
                                  title={`Dial Mobile for ${contact.name}`}
                                >
                                  <Phone className="w-3 h-3 text-emerald-600" />
                                  {contact.mobile}
                                </button>
                              )}
                              {contact.email && (
                                <a
                                  href={`mailto:${contact.email}?subject=Overdue%20Invoices%20-%20${encodeURIComponent(account.companyName)}`}
                                  className="inline-flex items-center gap-1 text-slate-600 hover:text-sky-700 hover:underline px-1 py-0.5"
                                  title={`Email ${contact.email}`}
                                >
                                  <Mail className="w-3 h-3 text-slate-400" />
                                  <span className="truncate max-w-[140px]">{contact.email}</span>
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 2. Open Support & Delivery Tickets Card */}
                <div id="open-tickets-section" className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className={cn(
                        "w-7 h-7 rounded-lg flex items-center justify-center font-bold",
                        openTickets.length > 0 ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"
                      )}>
                        <AlertCircle className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                          <span>Open Tickets &amp; Disputes</span>
                          {openTickets.length > 0 ? (
                            <Badge variant="destructive" className="h-4 px-1.5 text-[10px] font-black leading-none bg-rose-500">
                              {openTickets.length}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-bold leading-none bg-emerald-50 text-emerald-700 border-emerald-300">
                              Clear
                            </Badge>
                          )}
                        </h3>
                        <p className="text-[11px] text-slate-400">Delivery, billing &amp; customer operations</p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fetchOpenTickets(account.companyId, account.accountNumber, account.companyName)}
                      disabled={isLoadingTickets}
                      className="h-7 text-xs px-2 gap-1 border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                      title="Check latest tickets"
                    >
                      <RefreshCw className={cn("w-3 h-3", isLoadingTickets && "animate-spin")} />
                    </Button>
                  </div>

                  {isLoadingTickets ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#095c7b] mb-1.5" />
                      Checking tickets...
                    </div>
                  ) : openTickets.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>No open tickets on record. No delivery disputes detected.</span>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="text-[11px] leading-relaxed">
                          <strong>Dispute Context:</strong> Verify whether unpaid balance is linked to an open service ticket before escalating.
                        </div>
                      </div>

                      <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                        {openTickets.map((ticket) => {
                          const enquiry = Array.isArray(ticket.enquiryType) ? ticket.enquiryType.join(', ') : (ticket.enquiryType || 'General Enquiry');
                          return (
                            <div key={ticket.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 space-y-2 transition-all text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  <a
                                    href={`/admin/tickets/${ticket.id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-bold text-[#095c7b] hover:underline font-mono text-xs flex items-center gap-1"
                                  >
                                    {ticket.ticketNumber}
                                    <ExternalLink className="w-3 h-3 inline text-slate-400" />
                                  </a>
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "text-[9px] font-semibold py-0",
                                      ticket.status.toLowerCase() === 'open' ? "bg-rose-50 text-rose-700 border-rose-300" : "bg-amber-50 text-amber-800 border-amber-300"
                                    )}
                                  >
                                    {ticket.status}
                                  </Badge>
                                  {ticket.priority && (
                                    <Badge variant="outline" className="text-[9px] bg-white text-slate-600 border-slate-200">
                                      {ticket.priority}
                                    </Badge>
                                  )}
                                </div>

                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    const refText = `Customer raised dispute regarding Ticket ${ticket.ticketNumber} (${enquiry}).`;
                                    setNoteText((prev) => (prev ? `${prev}
${refText}` : refText));
                                    setOutcome('Spoke - Payment Disputed');
                                    setActiveTab('call_down');
                                    toast({
                                      title: 'Referenced in Note',
                                      description: `Added Ticket ${ticket.ticketNumber} to call note.`,
                                    });
                                  }}
                                  className="h-6 text-[10px] px-2 font-bold text-amber-900 bg-amber-100/80 hover:bg-amber-200/80 border-amber-300 cursor-pointer"
                                >
                                  <ArrowRight className="w-3 h-3 mr-1" /> Ref in Note
                                </Button>
                              </div>

                              <div className="text-[11px] text-slate-700 font-medium flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="text-slate-900 font-bold">{enquiry}</span>
                                {ticket.assignedUser && (
                                  <span className="text-slate-500">
                                    · Agent: <strong className="text-slate-700">{ticket.assignedUser}</strong>
                                  </span>
                                )}
                                {ticket.createdAt && (
                                  <span className="text-slate-400 text-[10px]">
                                    · {new Date(ticket.createdAt).toLocaleDateString('en-AU', { day: '2-digit', month: 'short' })}
                                  </span>
                                )}
                              </div>

                              {ticket.issueDescription && (
                                <p className="text-[11px] text-slate-600 bg-white p-2 rounded-lg border border-slate-200/80 leading-relaxed line-clamp-2">
                                  {ticket.issueDescription}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Overdue Invoices Roster Card */}
                <div id="overdue-invoices-section" className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-5 shadow-2xs space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold">
                        <FileText className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-xs uppercase tracking-wider flex items-center gap-2">
                          <span>Overdue Invoices ({account.overdueInvoicesCount})</span>
                        </h3>
                        <p className="text-[11px] text-slate-400">Aging breakdown &amp; dispute clearance</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleOpenEmailDialog()}
                        className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-2.5 h-7 gap-1 shadow-2xs cursor-pointer"
                        title="Email statement with invoices attached"
                      >
                        <Mail className="w-3 h-3" />
                        <span>Email Invoices</span>
                      </Button>
                    </div>
                  </div>

                  {/* Sorting Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200/80 text-xs">
                    <span className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                      <ArrowUpDown className="w-3 h-3 text-[#095c7b]" />
                      Sort:
                    </span>
                    <div className="inline-flex p-0.5 bg-white border border-slate-200 rounded-lg shadow-2xs">
                      <button
                        type="button"
                        onClick={() => {
                          if (invoiceSortKey === 'date') {
                            setInvoiceSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                          } else {
                            setInvoiceSortKey('date');
                            setInvoiceSortDir('asc');
                          }
                        }}
                        className={`px-2 py-1 text-[11px] font-semibold rounded flex items-center gap-1 transition-all cursor-pointer ${
                          invoiceSortKey === 'date'
                            ? 'bg-[#095c7b] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Calendar className="w-3 h-3" />
                        <span>Date</span>
                        {invoiceSortKey === 'date' && (
                          <span className="text-[9px] bg-white/20 px-1 py-0.2 rounded">
                            {invoiceSortDir === 'asc' ? 'Oldest' : 'Newest'}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (invoiceSortKey === 'amount') {
                            setInvoiceSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
                          } else {
                            setInvoiceSortKey('amount');
                            setInvoiceSortDir('desc');
                          }
                        }}
                        className={`px-2 py-1 text-[11px] font-semibold rounded flex items-center gap-1 transition-all cursor-pointer ${
                          invoiceSortKey === 'amount'
                            ? 'bg-[#095c7b] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <DollarSign className="w-3 h-3" />
                        <span>Amount</span>
                        {invoiceSortKey === 'amount' && (
                          <span className="text-[9px] bg-white/20 px-1 py-0.2 rounded">
                            {invoiceSortDir === 'desc' ? 'High' : 'Low'}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Invoice List */}
                  <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                    {sortedInvoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 hover:border-slate-300 transition-all space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleViewInvoice(inv)}
                              className="font-mono font-bold text-slate-900 text-xs hover:text-[#095c7b] hover:underline flex items-center gap-1 cursor-pointer transition-colors truncate"
                              title="Click to view full invoice"
                            >
                              <span>{inv.invoiceDocumentID}</span>
                              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                            </button>
                            <Badge
                              variant="outline"
                              className="text-[9px] bg-rose-50 text-rose-700 border-rose-200 font-bold shrink-0"
                            >
                              {inv.daysOverdue}d overdue
                            </Badge>
                            {inv.isTaggedByCurrentUser && (
                              <Badge className="text-[9px] bg-emerald-100 text-emerald-800 border-emerald-300 font-bold shrink-0 flex items-center gap-0.5">
                                <BellRing className="w-2.5 h-2.5 text-emerald-600" />
                                Alert
                              </Badge>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-extrabold text-slate-900 text-sm font-mono">
                              {formatCurrency(inv.invoiceTotal)}
                            </div>
                          </div>
                        </div>

                        <div className="text-slate-500 text-[11px] flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-slate-200/60">
                          <div>
                            <span>Due: <strong className="text-rose-600">{inv.dueDate}</strong></span>
                            {inv.invoiceDate && <span className="text-slate-400 ml-2">Inv: {inv.invoiceDate}</span>}
                          </div>

                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleViewInvoice(inv)}
                              className="h-6 px-1.5 text-[10px] rounded-lg gap-1 text-slate-700 bg-white border-slate-200 hover:bg-slate-100 cursor-pointer"
                              title="View full invoice"
                            >
                              <Eye className="w-3 h-3 text-[#095c7b]" />
                              <span>View</span>
                            </Button>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenEmailDialog(inv.id)}
                              className="h-6 px-1.5 text-[10px] rounded-lg gap-1 text-slate-700 bg-white border-slate-200 hover:bg-slate-100 cursor-pointer"
                              title="Email invoice"
                            >
                              <Mail className="w-3 h-3 text-[#095c7b]" />
                              <span>Email</span>
                            </Button>

                            {onToggleWatch && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => onToggleWatch(account.companyId, inv.id, inv.invoiceDocumentID)}
                                className={cn(
                                  "h-6 px-1.5 text-[10px] rounded-lg gap-1 cursor-pointer",
                                  inv.isTaggedByCurrentUser
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                )}
                                title={inv.isTaggedByCurrentUser ? "Tagged for payment alert" : "Tag to alert when paid"}
                              >
                                {inv.isTaggedByCurrentUser ? (
                                  <BellRing className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Bell className="w-3 h-3 text-slate-400" />
                                )}
                              </Button>
                            )}

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={markingPaidId === inv.id}
                              onClick={() => handleMarkPaid(inv)}
                              className="h-6 px-2 text-[10px] rounded-lg font-bold text-emerald-700 bg-white border-emerald-300 hover:bg-emerald-50 cursor-pointer"
                              title="Mark invoice paid"
                            >
                              {markingPaidId === inv.id ? (
                                <Loader2 className="w-3 h-3 animate-spin text-emerald-600" />
                              ) : (
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              )}
                              <span className="ml-1">Paid</span>
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

              </div>

              {/* RIGHT COLUMN: ACTION & ENGAGEMENT TABS (7 COLS) */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
                <Tabs defaultValue="call_down" value={activeTab} onValueChange={setActiveTab} className="w-full">
                  <TabsList className="grid grid-cols-4 bg-slate-100 p-1.5 rounded-xl border border-slate-200/80 mb-5">
                    <TabsTrigger
                      value="call_down"
                      className="rounded-lg py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-3.5 h-3.5 text-[#095c7b]" />
                      <span>Log Call &amp; Notes</span>
                    </TabsTrigger>
                    <TabsTrigger
                      value="call_history"
                      className="rounded-lg py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5"
                    >
                      <Headphones className="w-3.5 h-3.5 text-[#095c7b]" />
                      <span>Audio ({callActivities.length})</span>
                    </TabsTrigger>
                    <TabsTrigger
                      value="notes_history"
                      className="rounded-lg py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5"
                    >
                      <Clock className="w-3.5 h-3.5 text-[#095c7b]" />
                      <span>History ({callNotes.length})</span>
                    </TabsTrigger>
                    <TabsTrigger
                      value="concessions"
                      className="rounded-lg py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5"
                    >
                      <Percent className="w-3.5 h-3.5 text-[#095c7b]" />
                      <span>Concessions</span>
                    </TabsTrigger>
                  </TabsList>

                  {/* TAB 1: LOG CALL & NOTES */}
                  <TabsContent value="call_down" className="space-y-5">
                    {/* AI Extracted Call Summary Banner (if analysis available) */}
                    {aiAnalysisResult && (
                      <div className="p-4 rounded-2xl bg-emerald-50/90 border border-emerald-300 text-xs space-y-3 shadow-2xs animate-in fade-in-50 duration-200">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-emerald-700" />
                            <span className="font-bold text-emerald-950 uppercase tracking-wide">
                              AI Call Analysis Ready
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleApplyAISummary(aiAnalysisResult)}
                              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-7 text-xs rounded-lg gap-1 shadow-2xs cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Apply to Form
                            </Button>
                            <button
                              type="button"
                              onClick={() => setAiAnalysisResult(null)}
                              className="text-[11px] text-emerald-800 hover:underline cursor-pointer"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-emerald-200/80 text-[11px]">
                          <div>
                            <span className="text-emerald-700 block font-medium">Outcome:</span>
                            <Badge variant="outline" className={`text-[10px] mt-0.5 ${getOutcomeBadgeStyle(aiAnalysisResult.outcome)}`}>
                              {aiAnalysisResult.outcome}
                            </Badge>
                          </div>
                          <div>
                            <span className="text-emerald-700 block font-medium">Promise Date:</span>
                            <strong className="text-slate-900">{aiAnalysisResult.promiseToPayDate || 'None'}</strong>
                          </div>
                          <div>
                            <span className="text-emerald-700 block font-medium">Promised Amount:</span>
                            <strong className="text-slate-900 font-mono">
                              {aiAnalysisResult.promisedAmount != null ? formatCurrency(aiAnalysisResult.promisedAmount) : 'None'}
                            </strong>
                          </div>
                          <div>
                            <span className="text-emerald-700 block font-medium">Next Callback:</span>
                            <strong className="text-slate-900">{aiAnalysisResult.recommendedCallbackDate || 'None'}</strong>
                          </div>
                        </div>
                        {aiAnalysisResult.disputeType !== 'None' && (
                          <div className="p-2 bg-amber-50 rounded-lg border border-amber-200 text-amber-900 text-[11px]">
                            <strong>Dispute Flagged ({aiAnalysisResult.disputeType}):</strong> {aiAnalysisResult.disputeSummary}
                          </div>
                        )}
                        <div className="bg-white/80 p-2.5 rounded-lg border border-emerald-200 text-slate-800 font-mono text-[11px] whitespace-pre-wrap max-h-36 overflow-y-auto">
                          {aiAnalysisResult.structuredNote}
                        </div>
                      </div>
                    )}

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
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                          Quick Call Note Templates
                        </div>
                        <span className="text-[10px] text-slate-400">Click to pre-fill outcome &amp; details</span>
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

                      {selectedContact && (
                        <div className="p-2.5 bg-sky-50/90 rounded-xl border border-sky-200 text-sky-950 text-xs flex items-center justify-between shadow-2xs">
                          <div className="flex items-center gap-2">
                            <User className="w-3.5 h-3.5 text-[#095c7b]" />
                            <span>
                              Spoke with: <strong>{selectedContact.name}</strong>
                              {selectedContact.title && <span className="text-slate-500 font-normal"> ({selectedContact.title})</span>}
                              {selectedContact.isAccountsPayable && <Badge variant="outline" className="ml-1 text-[9px] bg-emerald-50 text-emerald-700 border-emerald-300">AP</Badge>}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedContact(null)}
                            className="text-[11px] text-sky-700 hover:text-sky-900 underline font-medium cursor-pointer"
                          >
                            Clear Selection
                          </button>
                        </div>
                      )}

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
                                className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-[10px] font-semibold transition-colors cursor-pointer"
                              >
                                +1d
                              </button>
                              <button
                                type="button"
                                onClick={() => setNextCallbackDate(getOffsetDate(2))}
                                className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-[10px] font-semibold transition-colors cursor-pointer"
                              >
                                +2d
                              </button>
                              <button
                                type="button"
                                onClick={() => setNextCallbackDate(getOffsetDate(7))}
                                className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-[10px] font-semibold transition-colors cursor-pointer"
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
                                  className="px-2 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold transition-colors cursor-pointer"
                                >
                                  This Friday
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPromiseToPayDate(getEndOfMonth())}
                                  className="px-2 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold transition-colors cursor-pointer"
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
                                className="px-2 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[10px] font-semibold transition-colors cursor-pointer"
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
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleAnalyzeWithAI('rough_notes')}
                            disabled={isAnalyzingAI || !noteText.trim()}
                            className="h-7 text-[11px] font-bold text-[#095c7b] border-[#095c7b]/30 bg-[#095c7b]/5 hover:bg-[#095c7b]/10 rounded-lg gap-1.5 transition-all shadow-2xs cursor-pointer"
                            title="Transforms rough bullet points or shorthand into a structured credit audit note with auto-detected outcome and dates"
                          >
                            {isAnalyzingAI ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin text-[#095c7b]" />
                                <span>Polishing...</span>
                              </>
                            ) : (
                              <>
                                <Wand2 className="w-3 h-3 text-[#095c7b]" />
                                <span>⚡ Polish with AI</span>
                              </>
                            )}
                          </Button>
                        </div>
                        <Textarea
                          rows={4}
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="e.g. Spoke to Jane in accounts. Confirmed invoice received. Scheduled EFT payment for Friday... (Or type rough bullet points and click 'Polish with AI')"
                          className="bg-white text-xs border-slate-200 focus-visible:ring-[#095c7b] rounded-xl resize-y"
                        />
                      </div>

                      <div className="flex flex-wrap justify-between items-center gap-3 pt-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setShowCancelModal(true)}
                            className="border border-rose-200 bg-rose-50/80 text-rose-700 hover:bg-rose-100 hover:text-rose-800 hover:border-rose-300 text-xs font-semibold rounded-xl px-4 py-2 h-9 gap-2 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
                          >
                            <ShieldAlert className="w-4 h-4 text-rose-600" />
                            Escalate to Sarah (Cancel)
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setShowLogEnquiryModal(true)}
                            className="border border-[#095c7b]/30 bg-white text-[#095c7b] hover:bg-[#095c7b]/5 text-xs font-semibold rounded-xl px-4 py-2 h-9 gap-2 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
                          >
                            Log Enquiry
                          </Button>
                          {isRtaDeactivated ? (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setRtaStatusModalMode('activate')}
                              className="border border-emerald-300 bg-emerald-50/80 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold rounded-xl px-4 py-2 h-9 gap-2 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
                            >
                              <Power className="w-4 h-4 text-emerald-600" />
                              Reactivate in RTA (ShipMate)
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setRtaStatusModalMode('deactivate')}
                              className="border border-amber-300 bg-amber-50/80 text-amber-800 hover:bg-amber-100 text-xs font-semibold rounded-xl px-4 py-2 h-9 gap-2 shadow-2xs transition-all active:scale-[0.98] cursor-pointer"
                            >
                              <PowerOff className="w-4 h-4 text-amber-700" />
                              Deactivate in RTA (ShipMate)
                            </Button>
                          )}
                        </div>

                        <Button
                          type="button"
                          onClick={handleSaveNote}
                          disabled={isSavingNote || !noteText.trim()}
                          className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 py-2 h-9 gap-2 shadow-sm shadow-[#095c7b]/25 active:scale-[0.98] transition-all disabled:opacity-50 cursor-pointer"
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
                  </TabsContent>

                  {/* TAB 2: CALL HISTORY & AUDIO PLAYBACK */}
                  <TabsContent value="call_history" className="space-y-4">
                    <div className="p-3.5 bg-slate-50/80 border border-slate-200/90 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                          <Headphones className="w-4 h-4 text-[#095c7b]" />
                          Telephony Calls &amp; Audio Recordings
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Logged AirCall and Dialpad calls with audio recordings, speech-to-text transcripts, and AI analysis.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => account && fetchCallsAndTranscripts(account.companyId)}
                        disabled={isLoadingCalls}
                        className="h-8 text-xs bg-white rounded-xl gap-1.5 text-slate-700 shadow-2xs hover:bg-slate-50 cursor-pointer"
                      >
                        <RefreshCw className={cn("w-3.5 h-3.5", isLoadingCalls && "animate-spin")} />
                        <span>Refresh Calls</span>
                      </Button>
                    </div>

                    {isLoadingCalls ? (
                      <div className="py-12 text-center text-xs text-slate-400">
                        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#095c7b]" />
                        Loading call history &amp; audio...
                      </div>
                    ) : callActivities.length === 0 ? (
                      <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500 space-y-3">
                        <Phone className="w-8 h-8 text-slate-300 mx-auto" />
                        <div>
                          <p className="font-semibold text-slate-700">No telephony calls recorded yet</p>
                          <p className="text-slate-400 mt-1">
                            Click &quot;Call Main&quot; or dial any contact in the left pane to place a call via AirCall or Dialpad.
                          </p>
                        </div>
                        {(resolvedPhone || account.phone) && (
                          <Button
                            type="button"
                            onClick={() => handleInitiateCall(resolvedPhone || account.phone)}
                            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl h-8 gap-1.5 cursor-pointer"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            Call {resolvedPhone || account.phone} Now
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {callActivities.map((call) => {
                          const hasTranscript = Boolean(call.callId && transcriptsMap[String(call.callId)]);
                          const transcriptDoc = call.callId ? transcriptsMap[String(call.callId)] : null;
                          const isFetchingThis = fetchingTranscriptId === call.callId;

                          return (
                            <div
                              key={call.id}
                              className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition-all shadow-2xs space-y-3 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "text-[10px] font-bold uppercase",
                                      call.direction === 'inbound'
                                        ? "bg-sky-50 text-sky-700 border-sky-200"
                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    )}
                                  >
                                    {call.direction || 'Outbound'}
                                  </Badge>
                                  {call.telephonyProvider && (
                                    <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-700 border-slate-200 font-medium">
                                      {call.telephonyProvider === 'dialpad' ? 'Dialpad' : 'AirCall'}
                                    </Badge>
                                  )}
                                  <span className="text-[11px] text-slate-500 font-medium">
                                    {call.date ? new Date(call.date).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }) : 'Unknown date'}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2">
                                  {call.duration && (
                                    <span className="font-mono text-[11px] bg-slate-100 text-slate-700 font-bold px-2 py-0.5 rounded-lg border border-slate-200">
                                      {call.duration}
                                    </span>
                                  )}
                                  <span className="text-[11px] text-slate-400">
                                    Agent: <strong className="text-slate-700">{call.author || 'You'}</strong>
                                  </span>
                                </div>
                              </div>

                              {call.notes && (
                                <p className="text-slate-600 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                                  {call.notes}
                                </p>
                              )}

                              {/* Audio Player if recording URL exists */}
                              {call.recordingUrl ? (
                                <div className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                  <div className="flex items-center gap-2 text-slate-700 text-[11px] font-semibold">
                                    <Volume2 className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                                    <span>Call Recording Audio</span>
                                  </div>
                                  <audio
                                    controls
                                    preload="none"
                                    className="w-full sm:w-72 h-8"
                                    src={call.recordingUrl}
                                  />
                                </div>
                              ) : (
                                call.callId && (
                                  <div className="text-[10px] text-slate-400 italic flex items-center gap-1.5">
                                    <Clock className="w-3 h-3 text-slate-400" />
                                    <span>Audio recording synchronizing from telephony provider...</span>
                                  </div>
                                )
                              )}

                              {/* Transcripts and AI Extraction Actions */}
                              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  {hasTranscript ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                                      <Check className="w-3 h-3 text-emerald-600" />
                                      Transcript Available
                                    </span>
                                  ) : call.callId ? (
                                    <span className="text-[10px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200 font-medium">
                                      Transcript processing or ready to fetch
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-slate-400 italic">
                                      Call initiated — pending telephony completion
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2">
                                  {hasTranscript ? (
                                    <>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={() => {
                                          setSelectedTranscript(transcriptDoc);
                                          setIsTranscriptViewerOpen(true);
                                        }}
                                        className="h-7 text-xs rounded-xl bg-white border-slate-200 text-slate-700 hover:text-[#095c7b] gap-1 shadow-2xs cursor-pointer"
                                      >
                                        <FileText className="w-3 h-3" />
                                        <span>View Transcript</span>
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        onClick={() => {
                                          handleAnalyzeWithAI('transcript', transcriptDoc.content);
                                        }}
                                        className="h-7 text-xs rounded-xl bg-[#095c7b] hover:bg-[#074760] text-white font-bold gap-1 shadow-2xs cursor-pointer"
                                      >
                                        <Sparkles className="w-3 h-3 text-[#eaf143]" />
                                        <span>⚡ Analyze with AI</span>
                                      </Button>
                                    </>
                                  ) : call.callId ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isFetchingThis}
                                      onClick={() => handleFetchTranscript(call.callId)}
                                      className="h-7 text-xs rounded-xl bg-white border-slate-200 text-[#095c7b] font-bold hover:bg-slate-50 gap-1 shadow-2xs cursor-pointer"
                                    >
                                      {isFetchingThis ? (
                                        <>
                                          <Loader2 className="w-3 h-3 animate-spin text-[#095c7b]" />
                                          <span>Checking AirCall/Dialpad...</span>
                                        </>
                                      ) : (
                                        <>
                                          <RefreshCw className="w-3 h-3 text-[#095c7b]" />
                                          <span>Fetch Transcript</span>
                                        </>
                                      )}
                                    </Button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </TabsContent>

                  {/* TAB 3: NOTES & AUDIT HISTORY TIMELINE */}
                  <TabsContent value="notes_history" className="space-y-4">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-[#095c7b]" />
                          Contact &amp; Call History Timeline
                        </h4>
                        <p className="text-[11px] text-slate-400">Complete log of customer conversations and commitments</p>
                      </div>
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold border border-slate-200">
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
                          'No previous call logs recorded. Log your first call attempt in the "Log Call & Notes" tab.'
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
                  </TabsContent>

                  {/* TAB 4: RATES & CONCESSIONS */}
                  <TabsContent value="concessions" className="space-y-4">
                    <div className="p-3.5 bg-blue-50/80 border border-blue-200 rounded-xl text-xs text-blue-950 leading-relaxed">
                      <strong>Fee &amp; Surcharge Negotiation:</strong> Debt collectors are authorized to adjust rates or waive administrative fees if needed to overcome price sensitivity and secure overdue invoice payments.
                    </div>

                    {/* Fuel Surcharge Card */}
                    <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/70 space-y-3 shadow-2xs">
                      <div>
                        <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Percent className="w-3.5 h-3.5 text-[#095c7b]" />
                          Fuel Surcharge Rate
                        </h4>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Current Profile Rate: <strong>{account.serviceFuelSurchargeValue ? `${account.serviceFuelSurchargeValue}%` : 'Standard Rate (Active)'}</strong>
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
                            className="text-xs bg-white hover:bg-slate-50 rounded-xl cursor-pointer"
                          >
                            Set 5%
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setFuelRateDraft('0')}
                            className="text-xs bg-white text-rose-600 border-rose-200 hover:bg-rose-50 rounded-xl cursor-pointer"
                          >
                            Waive (0%)
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setFuelRateDraft('')}
                            className="text-xs bg-white text-slate-500 hover:bg-slate-50 rounded-xl cursor-pointer"
                          >
                            Reset to Default
                          </Button>
                        </div>
                      </div>
                    </div>

                    {/* Admin Fee Card */}
                    <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/70 space-y-3 shadow-2xs">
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
                          className={`text-xs rounded-xl cursor-pointer ${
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
                        className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 py-2 h-9 gap-2 shadow-sm shadow-[#095c7b]/25 active:scale-[0.98] transition-all cursor-pointer"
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

            </div>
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

      {account && (
        <RtaShipMateStatusDialog
          open={rtaStatusModalMode !== null}
          onOpenChange={(open) => {
            if (!open) setRtaStatusModalMode(null);
          }}
          mode={rtaStatusModalMode || 'deactivate'}
          companyId={account.companyId}
          companyName={account.companyName}
          nsId={account.companyId}
          triggeredBy={currentUser?.name || currentUser?.email}
          debtManagementContext={{
            userUid: currentUser?.uid,
            userEmail: currentUser?.email,
            userName: currentUser?.name,
          }}
          onSuccess={(nowDeactivated) => {
            setIsRtaDeactivated(nowDeactivated);
            onUpdated();
          }}
        />
      )}

      <LogEnquiryDialog
        open={showLogEnquiryModal}
        onOpenChange={setShowLogEnquiryModal}
        source="debt_management"
        preselectedCustomer={{
          leadId: account.companyId,
          netsuiteId: account.accountNumber,
          companyName: account.companyName,
          franchisee: account.franchiseeName,
          contactName: account.contactName,
          contactEmail: account.email,
          contactPhone: account.customerPhone || account.phone,
          monthlySpend: account.past12MonthsRevenueIncGst
            ? Number((account.past12MonthsRevenueIncGst / 12).toFixed(2))
            : undefined,
          currentFuelSurchargeRate: account.serviceFuelSurchargeValue
            ? Number(account.serviceFuelSurchargeValue)
            : undefined,
        }}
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
        contacts={contacts}
        initialSelectedInvoiceIds={emailSelectedInvoiceIds}
        currentUser={currentUser}
        onSuccess={() => {
          onUpdated();
          fetchNotes(account.companyId);
        }}
      />

      {/* View Call Transcript Dialog */}
      <Dialog open={isTranscriptViewerOpen} onOpenChange={setIsTranscriptViewerOpen}>
        <DialogContent className="max-w-2xl bg-white text-slate-900">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#095c7b]" />
              <span>Call Transcript — {account?.companyName}</span>
            </DialogTitle>
          </DialogHeader>
          {selectedTranscript && (
            <div className="space-y-4">
              <TranscriptViewer
                transcript={selectedTranscript}
                leadId={account?.companyId || ''}
                leadName={account?.companyName || 'Customer'}
                onAnalysisComplete={() => {}}
              />
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <Button
                  type="button"
                  onClick={() => {
                    setIsTranscriptViewerOpen(false);
                    handleAnalyzeWithAI('transcript', selectedTranscript.content);
                  }}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl h-8 gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#eaf143]" />
                  <span>⚡ Analyze &amp; Auto-Fill Debt Note</span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
