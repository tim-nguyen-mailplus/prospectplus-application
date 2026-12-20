'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { CallRecordingActions } from '@/components/call-recording-actions';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  DebtAccount,
  DebtCallNote,
  DebtCallOutcome,
  DebtInvoice,
  DebtAssignedUser,
  DebtOpenTicket,
  DebtContact,
  ContactVerificationStatus,
  TimelineHistoryItem,
  LinkedDebtAccountRef,
  CompanyInvoicingRules,
  CustomerPaymentStats,
  DebtPaymentRecord,
  DebtCreditMemoRecord,
  formatCurrency,
} from '@/lib/debt-management-types';
import { evaluateContactVerification } from '@/lib/debt-management/contact-verification';
import { evaluateLastContact } from '@/lib/debt-management/last-contact';
import { DebtContactDialog } from './debt-contact-dialog';
import { cn } from '@/lib/utils';
import { resolveActivityCallProvider } from '@/lib/telephony';
import { LeadStatusBadge } from '@/components/lead-status-badge';
import type { LeadStatus } from '@/lib/types';
import {
  Phone,
  Mail,
  Building2,
  CheckSquare,
  Calendar,
  Clock,
  DollarSign,
  AlertTriangle,
  AlertCircle,
  FileText,
  UserCheck,
  Send,
  Save,
  CheckCircle2,
  Percent,
  ShieldAlert,
  Loader2,
  ExternalLink,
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
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Headphones,
  Volume2,
  RefreshCw,
  Wand2,
  Power,
  PowerOff,
  UserPlus,
  Pencil,
  UserX,
  ShieldCheck,
  Receipt,
  Flame,
  Hash,
  Globe,
  Copy,
  TrendingUp,
  CalendarDays,
  Search,
  X,
  Filter,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { DebtCancellationDialog } from './debt-cancellation-dialog';
import { RtaShipMateStatusDialog } from '@/components/rta-shipmate-status-dialog';
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog';
import { DebtEmailInvoicesDialog } from './debt-email-invoices-dialog';
import { InvoicePortalEditor } from './invoice-portal-editor';
import { LogEnquiryDialog } from '@/components/accounts-enquiries/log-enquiry-dialog';
import { QuickNoteTemplatesSection } from './quick-note-templates-section';
import { canManageDebtAllocations } from '@/lib/lead-permissions';
import { doc, getDoc, collection, query, where, getDocs, limit } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { initiateOutboundCall, buildInitiatedCallActivity, resolveUserTelephonyProvider } from '@/lib/telephony';
import { MobileCallQrButton } from '@/components/telephony/mobile-call-qr-button';
import { logActivity } from '@/services/firebase';
import type { AnalyzeDebtCallOutput } from '@/ai/flows/analyze-debt-call-flow';
import { invokeAiFlow } from '@/lib/ai-client';
import { TranscriptViewer } from '@/components/transcript-viewer';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export interface DebtActionWorkbenchProps {
  account: DebtAccount;
  onClose: () => void;
  onUpdated: () => void;
  currentUser?: { name?: string; email?: string; uid?: string };
  teamMembers?: DebtAssignedUser[];
  canManageAllocations?: boolean;
  onToggleWatch?: (companyId: string, invoiceId: string, invoiceDocumentID: string) => void;
  onNavigateNext?: () => void;
  onNavigatePrev?: () => void;
  queueIndex?: number;
  queueTotal?: number;
  queueLabel?: string;
}

const CALL_OUTCOMES: Array<{ label: string; value: DebtCallOutcome }> = [
  { label: 'Spoke - Payment Promised', value: 'Spoke - Payment Promised' },
  { label: 'Spoke - Payment Disputed', value: 'Spoke - Payment Disputed' },
  { label: 'Spoke - Customer Hardship', value: 'Spoke - Customer Hardship' },
  { label: 'Left Voicemail', value: 'Left Voicemail' },
  { label: 'Sent Email / SMS Reminder', value: 'Sent Email / SMS' },
  { label: 'No Answer', value: 'No Answer' },
  { label: 'Contact Left / Wrong Number', value: 'Contact Left / Wrong Number' },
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
  {
    label: 'Contact Left / Wrong #',
    outcome: 'Contact Left / Wrong Number' as DebtCallOutcome,
    text: 'Called contact number on file — advised contact no longer works at the company / wrong number. Need updated accounts payable contact.',
    icon: UserX,
    chipClass: 'bg-rose-50 text-rose-800 border-rose-200/90 hover:bg-rose-100 hover:border-rose-300',
    iconClass: 'text-rose-600',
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
    case 'Contact Left / Wrong Number':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'Escalated to CS':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'No Answer':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
};

export function DebtActionWorkbench({
  account,
  onClose,
  onUpdated,
  currentUser,
  teamMembers = [],
  canManageAllocations = false,
  onToggleWatch,
  onNavigateNext,
  onNavigatePrev,
  queueIndex,
  queueTotal,
  queueLabel,
}: DebtActionWorkbenchProps) {
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const canManageNoteTags = canManageDebtAllocations(
    userProfile,
    isSuperAdmin,
    user?.uid || currentUser?.uid
  );

  // Call Notes Form State
  const [outcome, setOutcome] = useState<DebtCallOutcome>('Spoke - Payment Promised');
  const [nextCallbackDate, setNextCallbackDate] = useState<string>('');
  const [promiseToPayDate, setPromiseToPayDate] = useState<string>('');
  const [promisedAmount, setPromisedAmount] = useState<string>('');
  const [noteText, setNoteText] = useState<string>('');
  const [isSavingNote, setIsSavingNote] = useState<boolean>(false);

  // Pricing Concessions Draft State
  const [fuelRateDraft, setFuelRateDraft] = useState<string>('');
  const [adminFeeWaivedDraft, setAdminFeeWaivedDraft] = useState<boolean>(false);
  const [pricingReason, setPricingReason] = useState<string>('');
  const [isSavingPricing, setIsSavingPricing] = useState<boolean>(false);

  // Reassignment Dropdown
  const [reassignUid, setReassignUid] = useState<string>('none');
  const [isReassigning, setIsReassigning] = useState<boolean>(false);

  // History & Timeline
  const [callNotes, setCallNotes] = useState<DebtCallNote[]>([]);
  const [timelineItems, setTimelineItems] = useState<TimelineHistoryItem[]>([]);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedDebtAccountRef[]>([]);
  const [isLoadingNotes, setIsLoadingNotes] = useState<boolean>(false);
  const [isLoadingLinkedNotes, setIsLoadingLinkedNotes] = useState<boolean>(false);
  const [hasMoreHistory, setHasMoreHistory] = useState<boolean>(false);
  const [historyLimit, setHistoryLimit] = useState<number>(30);
  const [visibleHistoryCount, setVisibleHistoryCount] = useState<number>(25);
  const [historyPage, setHistoryPage] = useState<number>(1);
  const [historyAuthorFilter, setHistoryAuthorFilter] = useState<string>('all');
  const [historyDateFrom, setHistoryDateFrom] = useState<string>('');
  const [historyDateTo, setHistoryDateTo] = useState<string>('');
  const [historyGroupBy, setHistoryGroupBy] = useState<'date' | 'user' | 'customer'>('date');
  const [historySourceFilter, setHistorySourceFilter] = useState<'all' | 'debt_note' | 'company_note' | 'activity'>('all');
  const [selectedUserGroup, setSelectedUserGroup] = useState<string | null>(null);
  const [selectedCustomerGroup, setSelectedCustomerGroup] = useState<string | null>(null);
  const [userGroupSortDir, setUserGroupSortDir] = useState<'desc' | 'asc'>('desc');
  const [customerGroupSortDir, setCustomerGroupSortDir] = useState<'desc' | 'asc'>('desc');

  // Call Logs Filters & Pagination
  const [callAuthorFilter, setCallAuthorFilter] = useState<string>('all');
  const [callDateFrom, setCallDateFrom] = useState<string>('');
  const [callDateTo, setCallDateTo] = useState<string>('');
  const [callPage, setCallPage] = useState<number>(1);

  // Invoicing & Fee Rules + Payment Terms & History
  const [invoicingRules, setInvoicingRules] = useState<CompanyInvoicingRules | null>(null);
  const [paymentStats, setPaymentStats] = useState<CustomerPaymentStats | null>(null);
  const [paymentRecords, setPaymentRecords] = useState<DebtPaymentRecord[]>([]);
  const [creditMemoRecords, setCreditMemoRecords] = useState<DebtCreditMemoRecord[]>([]);
  const [isLoadingPaymentStats, setIsLoadingPaymentStats] = useState<boolean>(true);
  const [showAllPaidInvoices, setShowAllPaidInvoices] = useState<boolean>(false);
  const [showAllPayments, setShowAllPayments] = useState<boolean>(false);
  const [showAllCreditMemos, setShowAllCreditMemos] = useState<boolean>(false);

  // Terms (6m) & Payments/Credit Memos Filters
  const [termsInvoiceQuery, setTermsInvoiceQuery] = useState<string>('');
  const [termsDateFrom, setTermsDateFrom] = useState<string>('');
  const [termsDateTo, setTermsDateTo] = useState<string>('');
  const [payInvoiceQuery, setPayInvoiceQuery] = useState<string>('');
  const [payCreditMemoQuery, setPayCreditMemoQuery] = useState<string>('');
  const [payDateFrom, setPayDateFrom] = useState<string>('');
  const [payDateTo, setPayDateTo] = useState<string>('');
  const [payRecordTypeFilter, setPayRecordTypeFilter] = useState<'all' | 'payments' | 'credit_memos'>('all');

  // Call Activities & Telephony Transcripts
  const [callActivities, setCallActivities] = useState<any[]>([]);
  const [transcriptsMap, setTranscriptsMap] = useState<Record<string, any>>({});
  const [isLoadingCalls, setIsLoadingCalls] = useState(false);
  const [fetchingTranscriptId, setFetchingTranscriptId] = useState<string | null>(null);
  const [selectedTranscript, setSelectedTranscript] = useState<any | null>(null);
  const [isTranscriptViewerOpen, setIsTranscriptViewerOpen] = useState(false);
  const [activeDialingNumber, setActiveDialingNumber] = useState<string | null>(null);

  // AI Analysis of Call
  const [isAnalyzingAI, setIsAnalyzingAI] = useState(false);
  const [aiAnalysisResult, setAiAnalysisResult] = useState<AnalyzeDebtCallOutput | null>(null);

  // Escalation Modal
  const [showCancelModal, setShowCancelModal] = useState<boolean>(false);

  // RTA (ShipMate) Deactivation / Reactivation Modal
  const [rtaStatusModalMode, setRtaStatusModalMode] = useState<'deactivate' | 'activate' | null>(null);
  const [isRtaDeactivated, setIsRtaDeactivated] = useState<boolean>(
    Boolean(account.mailplusCustomerDeactivated)
  );

  useEffect(() => {
    setIsRtaDeactivated(Boolean(account.mailplusCustomerDeactivated));
  }, [account.companyId, account.mailplusCustomerDeactivated]);

  // Invoice Details Dialog State
  const [viewingInvoice, setViewingInvoice] = useState<any | null>(null);
  const [isInvoiceDetailsOpen, setIsInvoiceDetailsOpen] = useState(false);
  const [isLoadingInvoice, setIsLoadingInvoice] = useState(false);

  // Email Invoices Dialog State
  const [isEmailInvoicesOpen, setIsEmailInvoicesOpen] = useState(false);
  const [showLogEnquiryModal, setShowLogEnquiryModal] = useState(false);
  const [emailSelectedInvoiceIds, setEmailSelectedInvoiceIds] = useState<string[]>([]);

  // Overdue Invoices Sorting (Default: 'date' + 'asc' = oldest first)
  const [invoiceSortKey, setInvoiceSortKey] = useState<'date' | 'amount'>('date');
  const [invoiceSortDir, setInvoiceSortDir] = useState<'asc' | 'desc'>('asc');
  const [showWithinTermsInvoices, setShowWithinTermsInvoices] = useState<boolean>(false);

  // Phone, Linked Contacts & Open Tickets States
  const [resolvedPhone, setResolvedPhone] = useState<string>('');
  const [companyPhones, setCompanyPhones] = useState<Array<{ label: string; number: string }>>([]);
  const [contacts, setContacts] = useState<DebtContact[]>([]);
  const [openTickets, setOpenTickets] = useState<DebtOpenTicket[]>([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [selectedContact, setSelectedContact] = useState<DebtContact | null>(null);
  const [activeTab, setActiveTab] = useState<string>('notes_history');
  const [leftTab, setLeftTab] = useState<string>('overdue');
  const [isQuickLoggerExpanded, setIsQuickLoggerExpanded] = useState<boolean>(true);
  const [selectedInvoiceIdsForEmail, setSelectedInvoiceIdsForEmail] = useState<string[]>([]);

  // Contact Verification & Inline Contact Editor States
  const [contactVerificationMeta, setContactVerificationMeta] = useState<{
    contactsLastVerifiedAt?: string | null;
    contactVerificationStatus?: ContactVerificationStatus;
    contactNeedsUpdateReason?: string | null;
  }>({});
  const [isContactDialogOpen, setIsContactDialogOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<DebtContact | null>(null);
  const [contactDialogSubtitle, setContactDialogSubtitle] = useState<string | undefined>(undefined);
  const [isConfirmingContacts, setIsConfirmingContacts] = useState(false);
  const [flaggingContactKey, setFlaggingContactKey] = useState<string | null>(null);
  const [postCallContactPrompt, setPostCallContactPrompt] = useState<'none' | 'left_company' | 'confirm_due'>('none');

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
    setIsLoadingPaymentStats(true);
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
          if (Array.isArray(d.company.companyPhones)) {
            setCompanyPhones(d.company.companyPhones);
          }
          if (Array.isArray(d.company.contacts) && d.company.contacts.length > 0) {
            setContacts(d.company.contacts);
          }
          setContactVerificationMeta({
            contactsLastVerifiedAt: d.company.contactsLastVerifiedAt ?? account?.contactsLastVerifiedAt ?? null,
            contactVerificationStatus: d.company.contactVerificationStatus ?? account?.contactVerificationStatus,
            contactNeedsUpdateReason: d.company.contactNeedsUpdateReason ?? account?.contactNeedsUpdateReason ?? null,
          });
          if (d.company.invoicingRules) {
            setInvoicingRules(d.company.invoicingRules);
          }
          if (d.company.paymentStats) {
            setPaymentStats(d.company.paymentStats);
          }
          if (Array.isArray(d.company.paymentRecords)) {
            setPaymentRecords(d.company.paymentRecords);
          }
          if (Array.isArray(d.company.creditMemoRecords)) {
            setCreditMemoRecords(d.company.creditMemoRecords);
          }
        }
      }
    } catch (err) {
      console.error('Error fetching live company details:', err);
    } finally {
      setIsLoadingPaymentStats(false);
    }
  };

  // Sync draft states on account load
  useEffect(() => {
    if (account) {
      const initialPhone = account.phone || account.customerPhone || '';
      setResolvedPhone(initialPhone);
      setCompanyPhones(initialPhone ? [{ label: 'Main Phone', number: initialPhone }] : []);
      setContacts(account.contacts || []);
      setOpenTickets(account.openTickets || []);
      setSelectedContact(null);
      setActiveTab('notes_history');
      setLeftTab('overdue');
      setSelectedInvoiceIdsForEmail([]);
      setSelectedUserGroup(null);
      setSelectedCustomerGroup(null);
      setVisibleHistoryCount(25);
      setHistoryLimit(30);
      setHistoryPage(1);
      setHistoryAuthorFilter('all');
      setHistoryDateFrom('');
      setHistoryDateTo('');
      setHistorySourceFilter('all');
      setCallAuthorFilter('all');
      setCallDateFrom('');
      setCallDateTo('');
      setCallPage(1);
      setShowAllPaidInvoices(false);
      setShowWithinTermsInvoices(false);
      setPaymentRecords([]);
      setCreditMemoRecords([]);
      setShowAllPayments(false);
      setShowAllCreditMemos(false);
      setTermsInvoiceQuery('');
      setTermsDateFrom('');
      setTermsDateTo('');
      setPayInvoiceQuery('');
      setPayCreditMemoQuery('');
      setPayDateFrom('');
      setPayDateTo('');
      setPayRecordTypeFilter('all');
      setPostCallContactPrompt('none');
      setContactVerificationMeta({
        contactsLastVerifiedAt: account.contactsLastVerifiedAt || null,
        contactVerificationStatus: account.contactVerificationStatus,
        contactNeedsUpdateReason: account.contactNeedsUpdateReason || null,
      });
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
      fetchLiveCompanyDetails(account.companyId);
    }
  }, [account]);

  const fetchCallsAndTranscripts = async (companyId: string) => {
    if (!companyId) return;
    setIsLoadingCalls(true);
    try {
      const actRef = collection(firestore, 'companies', companyId, 'activity');
      const actSnap = await getDocs(query(actRef, where('type', '==', 'call'), limit(30)));
      const rawCalls = actSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      rawCalls.sort((a: any, b: any) => {
        const tA = new Date(a.date || a.timestamp || 0).getTime();
        const tB = new Date(b.date || b.timestamp || 0).getTime();
        return tB - tA;
      });
      setCallActivities(rawCalls);

      const transRef = collection(firestore, 'companies', companyId, 'transcripts');
      const transSnap = await getDocs(query(transRef, limit(30)));
      if (!transSnap.empty) {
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
    const providerLabel = provider === 'dialpad' ? 'Dialpad' : 'Telcode';

    initiateOutboundCall(
      cleanPhone,
      userProfile,
      undefined,
      contactName
        ? {
            contactName,
            contactType: 'contact',
            description: account.companyName || 'Debt Management',
          }
        : undefined
    );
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
      setTimeout(() => {
        fetchCallsAndTranscripts(account.companyId);
      }, 1500);
    } catch (err: any) {
      console.error('Error logging initiated call activity:', err);
    }
  };

  const logMobileCallInitiated = async (phoneToCall?: string, contactName?: string) => {
    const rawPhone = phoneToCall || resolvedPhone || account?.phone || account?.customerPhone;
    if (!rawPhone || !account) return;
    const cleanPhone = rawPhone.trim().replace(/[^\d+]/g, '');
    if (!cleanPhone) return;

    setActiveDialingNumber(cleanPhone);
    if (contactName) {
      const matched = contacts.find((c) => c.name === contactName);
      if (matched) setSelectedContact(matched);
    }

    try {
      const activityPayload = buildInitiatedCallActivity(cleanPhone, userProfile, {
        sourceLabel: 'Debt Management (Mobile QR)',
        contextLabel: `${account.companyName}${contactName ? ` (${contactName})` : ''}`,
      });
      await logActivity(account.companyId, activityPayload, 'companies');
    } catch (err: any) {
      console.error('Error logging mobile QR initiated call activity:', err);
    }
  };

  const handleFetchTranscript = async (callId: string) => {
    if (!callId || !account) return;
    setFetchingTranscriptId(callId);
    try {
      const provider = resolveUserTelephonyProvider(userProfile);
      const res = await invokeAiFlow('getCallTranscriptByCallId', {
        callId,
        leadId: account.companyId,
        leadAuthor: currentUser?.name || user?.displayName || 'Debt Collector',
        provider,
        collectionType: 'companies',
      });

      if (res.transcriptFound) {
        toast({ title: 'Transcript Retrieved', description: 'Call transcript loaded successfully.' });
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
      const res = await invokeAiFlow<{ success: boolean; data?: AnalyzeDebtCallOutput; error?: string }>('analyzeDebtCall', {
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

  const fetchNotes = async (
    companyId: string,
    opts?: { limit?: number; includeLinked?: boolean; silent?: boolean }
  ) => {
    const reqLimit = opts?.limit ?? 30;
    const includeLinked = opts?.includeLinked ?? false;
    if (!opts?.silent) setIsLoadingNotes(true);
    if (includeLinked) setIsLoadingLinkedNotes(true);

    try {
      const res = await fetch(
        `/api/debt-management?notesForCompany=${encodeURIComponent(companyId)}&limit=${reqLimit}${
          includeLinked ? '&includeLinked=1' : ''
        }`,
        {
          headers: {
            'x-user-uid': user?.uid || currentUser?.uid || '',
            'x-user-role': userProfile?.activeRole || userProfile?.role || '',
            'x-user-email': user?.email || currentUser?.email || '',
          },
        }
      );
      if (res.ok) {
        const data = await res.json();
        const loadedNotes: DebtCallNote[] = data.notes || [];
        setCallNotes(loadedNotes);
        setHasMoreHistory(Boolean(data.hasMore));
        const family: LinkedDebtAccountRef[] = Array.isArray(data.linkedAccounts) ? data.linkedAccounts : [];
        setLinkedAccounts(family);

        if (Array.isArray(data.timeline)) {
          setTimelineItems(data.timeline);
        } else {
          setTimelineItems(
            loadedNotes.map((n) => ({
              id: `debt_${n.id}`,
              source: 'debt_note' as const,
              authorName: n.authorName || 'Staff',
              createdAt: n.createdAt,
              content: n.note,
              outcome: n.outcome,
              promiseToPayDate: n.promiseToPayDate,
              promisedAmount: n.promisedAmount,
            }))
          );
        }

        // If this account has linked parent/sub-accounts and we haven't loaded them yet,
        // fetch them asynchronously in the background so initial render stays instant!
        if (!includeLinked && family.length > 1) {
          fetchNotes(companyId, { limit: reqLimit, includeLinked: true, silent: true });
        }
      } else if (!opts?.silent) {
        setCallNotes([]);
        setTimelineItems([]);
      }
    } catch {
      if (!opts?.silent) {
        setCallNotes([]);
        setTimelineItems([]);
      }
    } finally {
      if (!opts?.silent) setIsLoadingNotes(false);
      if (includeLinked) setIsLoadingLinkedNotes(false);
    }
  };

  const withinTermsInvoices = useMemo(
    () => account?.withinTermsInvoices || [],
    [account?.withinTermsInvoices]
  );

  const filteredPreviousInvoices = useMemo(() => {
    const list = paymentStats?.previousInvoices || [];
    const invQ = termsInvoiceQuery.trim().toLowerCase().replace(/^#/, '');
    if (!invQ && !termsDateFrom && !termsDateTo) return list;
    return list.filter((inv) => {
      if (invQ) {
        const docId = String(inv.invoiceDocumentID || inv.id || '').toLowerCase().replace(/^#/, '');
        if (!docId.includes(invQ)) return false;
      }
      const cmpDate = inv.paidDate || inv.invoiceDate || '';
      if (termsDateFrom && (!cmpDate || cmpDate < termsDateFrom)) return false;
      if (termsDateTo && (!cmpDate || cmpDate > termsDateTo)) return false;
      return true;
    });
  }, [paymentStats?.previousInvoices, termsInvoiceQuery, termsDateFrom, termsDateTo]);

  const filteredPaymentRecords = useMemo(() => {
    if (payRecordTypeFilter === 'credit_memos') return [];
    const cmQ = payCreditMemoQuery.trim().toLowerCase().replace(/^#/, '');
    if (cmQ) return [];
    const invQ = payInvoiceQuery.trim().toLowerCase().replace(/^#/, '');
    if (!invQ && !payDateFrom && !payDateTo) return paymentRecords;
    return paymentRecords.filter((p) => {
      if (invQ) {
        const invNum = String(p.invoiceDocumentNumber || '').toLowerCase().replace(/^#/, '');
        const payNum = String(p.paymentNumber || '').toLowerCase().replace(/^#/, '');
        if (!invNum.includes(invQ) && !payNum.includes(invQ)) return false;
      }
      const d = p.paymentDate || '';
      if (payDateFrom && (!d || d < payDateFrom)) return false;
      if (payDateTo && (!d || d > payDateTo)) return false;
      return true;
    });
  }, [paymentRecords, payInvoiceQuery, payCreditMemoQuery, payDateFrom, payDateTo, payRecordTypeFilter]);

  const filteredCreditMemoRecords = useMemo(() => {
    if (payRecordTypeFilter === 'payments') return [];
    const invQ = payInvoiceQuery.trim().toLowerCase().replace(/^#/, '');
    const cmQ = payCreditMemoQuery.trim().toLowerCase().replace(/^#/, '');
    if (!invQ && !cmQ && !payDateFrom && !payDateTo) return creditMemoRecords;
    return creditMemoRecords.filter((cm) => {
      if (invQ) {
        const invNum = String(cm.invoiceDocumentNumber || '').toLowerCase().replace(/^#/, '');
        if (!invNum.includes(invQ)) return false;
      }
      if (cmQ) {
        const cmNum = String(cm.creditMemoNumber || cm.creditMemoInternalId || '').toLowerCase().replace(/^#/, '');
        if (!cmNum.includes(cmQ)) return false;
      }
      const d = cm.creditDate || '';
      if (payDateFrom && (!d || d < payDateFrom)) return false;
      if (payDateTo && (!d || d > payDateTo)) return false;
      return true;
    });
  }, [creditMemoRecords, payInvoiceQuery, payCreditMemoQuery, payDateFrom, payDateTo, payRecordTypeFilter]);

  // Sorted Overdue Invoices (with optional within-terms unpaid invoices, filtered out by default)
  const sortedInvoices = useMemo(() => {
    const overdue = account?.invoices || [];
    const list = showWithinTermsInvoices ? [...overdue, ...withinTermsInvoices] : [...overdue];
    list.sort((a, b) => {
      if (invoiceSortKey === 'date') {
        const dateA = a.invoiceDate || a.dueDate || '';
        const dateB = b.invoiceDate || b.dueDate || '';
        if (dateA && dateB) {
          const comp = dateA.localeCompare(dateB);
          return invoiceSortDir === 'asc' ? comp : -comp;
        }
        if (dateA) return invoiceSortDir === 'asc' ? -1 : 1;
        if (dateB) return invoiceSortDir === 'asc' ? 1 : -1;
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
  }, [account?.invoices, withinTermsInvoices, showWithinTermsInvoices, invoiceSortKey, invoiceSortDir]);

  const HISTORY_PAGE_SIZE = 8;
  const CALL_PAGE_SIZE = 5;

  const toLocalYmd = (isoOrDate?: string | null): string => {
    if (!isoOrDate) return '';
    const d = new Date(isoOrDate);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return String(isoOrDate).slice(0, 10);
  };

  const historyAuthorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of timelineItems) {
      const name = (item.authorName || 'System').trim();
      if (name) set.add(name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [timelineItems]);

  // Filtered & grouped History timeline
  const filteredTimeline = useMemo(() => {
    const items = timelineItems.filter((item) => {
      if (historySourceFilter !== 'all' && item.source !== historySourceFilter) return false;
      if (historyAuthorFilter !== 'all') {
        const author = (item.authorName || 'System').trim() || 'System';
        if (author !== historyAuthorFilter) return false;
      }
      if (historyDateFrom || historyDateTo) {
        const itemDate = toLocalYmd(item.createdAt);
        if (historyDateFrom && (!itemDate || itemDate < historyDateFrom)) return false;
        if (historyDateTo && (!itemDate || itemDate > historyDateTo)) return false;
      }
      return true;
    });
    return [...items].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [timelineItems, historySourceFilter, historyAuthorFilter, historyDateFrom, historyDateTo]);

  const callAuthorOptions = useMemo(() => {
    const set = new Set<string>();
    for (const call of callActivities) {
      const name = (call.author || 'You').trim();
      if (name) set.add(name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [callActivities]);

  const filteredCallActivities = useMemo(() => {
    return callActivities.filter((call) => {
      if (callAuthorFilter !== 'all') {
        const author = (call.author || 'You').trim() || 'You';
        if (author !== callAuthorFilter) return false;
      }
      if (callDateFrom || callDateTo) {
        const callDate = toLocalYmd(call.date);
        if (callDateFrom && (!callDate || callDate < callDateFrom)) return false;
        if (callDateTo && (!callDate || callDate > callDateTo)) return false;
      }
      return true;
    });
  }, [callActivities, callAuthorFilter, callDateFrom, callDateTo]);

  const totalCallPages = Math.max(1, Math.ceil(filteredCallActivities.length / CALL_PAGE_SIZE));
  const safeCallPage = Math.min(callPage, totalCallPages);
  const paginatedCallActivities = useMemo(() => {
    const start = (safeCallPage - 1) * CALL_PAGE_SIZE;
    return filteredCallActivities.slice(start, start + CALL_PAGE_SIZE);
  }, [filteredCallActivities, safeCallPage]);

  const groupedTimelineByDate = useMemo(() => {
    const groups: Array<{ dateKey: string; dateLabel: string; items: TimelineHistoryItem[] }> = [];
    const map = new Map<string, TimelineHistoryItem[]>();
    const todayStr = new Date().toLocaleDateString('en-AU', { dateStyle: 'medium' });
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayStr = yesterdayDate.toLocaleDateString('en-AU', { dateStyle: 'medium' });

    for (const item of filteredTimeline) {
      const d = new Date(item.createdAt);
      const key = isNaN(d.getTime())
        ? 'Unknown Date'
        : d.toLocaleDateString('en-AU', { dateStyle: 'medium' });
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    }

    for (const [dateKey, items] of map.entries()) {
      const dateLabel =
        dateKey === todayStr
          ? `Today · ${dateKey}`
          : dateKey === yesterdayStr
            ? `Yesterday · ${dateKey}`
            : dateKey;
      groups.push({ dateKey, dateLabel, items });
    }
    return groups;
  }, [filteredTimeline]);

  const groupedTimelineByUser = useMemo(() => {
    const map = new Map<string, TimelineHistoryItem[]>();
    for (const item of filteredTimeline) {
      const author = (item.authorName || 'System').trim() || 'System';
      const arr = map.get(author) || [];
      arr.push(item);
      map.set(author, arr);
    }
    const groups = Array.from(map.entries()).map(([authorName, items]) => {
      const sorted = [...items].sort((a, b) => {
        const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        return userGroupSortDir === 'desc' ? diff : -diff;
      });
      const latestAt = items.reduce((max, it) => {
        const t = new Date(it.createdAt).getTime();
        return t > max ? t : max;
      }, 0);
      return {
        authorName,
        count: items.length,
        latestAt,
        items: sorted,
      };
    });
    groups.sort((a, b) => b.latestAt - a.latestAt);
    return groups;
  }, [filteredTimeline, userGroupSortDir]);

  const activeUserGroup = useMemo(() => {
    if (groupedTimelineByUser.length === 0) return null;
    if (selectedUserGroup) {
      const found = groupedTimelineByUser.find((g) => g.authorName === selectedUserGroup);
      if (found) return found;
    }
    return groupedTimelineByUser[0];
  }, [groupedTimelineByUser, selectedUserGroup]);

  const groupedTimelineByCustomer = useMemo(() => {
    const map = new Map<
      string,
      {
        companyId: string;
        companyName: string;
        role: 'parent' | 'current' | 'subaccount';
        items: TimelineHistoryItem[];
      }
    >();

    // Seed with linkedAccounts so even accounts with 0 notes appear in the selector
    for (const ref of linkedAccounts) {
      map.set(ref.companyId, {
        companyId: ref.companyId,
        companyName: ref.companyName,
        role: ref.role,
        items: [],
      });
    }

    for (const item of filteredTimeline) {
      const cId = item.companyId || account?.companyId || 'current';
      const cName = item.companyName || account?.companyName || 'Customer';
      const cRole = item.accountRole || (cId === account?.companyId ? 'current' : 'subaccount');
      const existing = map.get(cId) || {
        companyId: cId,
        companyName: cName,
        role: cRole,
        items: [],
      };
      existing.items.push(item);
      map.set(cId, existing);
    }

    const roleOrder = { parent: 0, current: 1, subaccount: 2 };
    return Array.from(map.values())
      .map((g) => ({
        ...g,
        count: g.items.length,
        items: [...g.items].sort((a, b) => {
          const diff = new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
          return customerGroupSortDir === 'desc' ? diff : -diff;
        }),
      }))
      .sort((a, b) => {
        if (roleOrder[a.role] !== roleOrder[b.role]) return roleOrder[a.role] - roleOrder[b.role];
        return a.companyName.localeCompare(b.companyName);
      });
  }, [filteredTimeline, linkedAccounts, account?.companyId, account?.companyName, customerGroupSortDir]);

  const activeCustomerGroup = useMemo(() => {
    if (groupedTimelineByCustomer.length === 0) return null;
    if (selectedCustomerGroup) {
      const found = groupedTimelineByCustomer.find((g) => g.companyId === selectedCustomerGroup);
      if (found) return found;
    }
    return groupedTimelineByCustomer.find((g) => g.items.length > 0) || groupedTimelineByCustomer[0];
  }, [groupedTimelineByCustomer, selectedCustomerGroup]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredTimeline.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);

  const visibleDateGroups = useMemo(() => {
    const start = (safeHistoryPage - 1) * HISTORY_PAGE_SIZE;
    const pageItems = filteredTimeline.slice(start, start + HISTORY_PAGE_SIZE);
    const groups: Array<{ dateKey: string; dateLabel: string; items: TimelineHistoryItem[] }> = [];
    const map = new Map<string, TimelineHistoryItem[]>();
    const todayStr = new Date().toLocaleDateString('en-AU', { dateStyle: 'medium' });
    const yesterdayDate = new Date();
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const yesterdayStr = yesterdayDate.toLocaleDateString('en-AU', { dateStyle: 'medium' });

    for (const item of pageItems) {
      const d = new Date(item.createdAt);
      const key = isNaN(d.getTime())
        ? 'Unknown Date'
        : d.toLocaleDateString('en-AU', { dateStyle: 'medium' });
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    }

    for (const [dateKey, items] of map.entries()) {
      const dateLabel =
        dateKey === todayStr
          ? `Today · ${dateKey}`
          : dateKey === yesterdayStr
            ? `Yesterday · ${dateKey}`
            : dateKey;
      groups.push({ dateKey, dateLabel, items });
    }
    return groups;
  }, [filteredTimeline, safeHistoryPage]);

  const handleLoadOlderHistory = async () => {
    if (hasMoreHistory && historyLimit < 200 && account?.companyId) {
      const nextLimit = Math.min(200, historyLimit + 60);
      setHistoryLimit(nextLimit);
      await fetchNotes(account.companyId, {
        limit: nextLimit,
        includeLinked: linkedAccounts.length > 1,
        silent: true,
      });
    }
  };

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

  const contactVerification = useMemo(() => {
    return evaluateContactVerification({
      contactsLastVerifiedAt: contactVerificationMeta.contactsLastVerifiedAt ?? account?.contactsLastVerifiedAt,
      contactVerificationStatus: contactVerificationMeta.contactVerificationStatus ?? account?.contactVerificationStatus,
      contactNeedsUpdateReason: contactVerificationMeta.contactNeedsUpdateReason ?? account?.contactNeedsUpdateReason,
      contacts,
    });
  }, [contactVerificationMeta, account?.contactsLastVerifiedAt, account?.contactVerificationStatus, account?.contactNeedsUpdateReason, contacts]);

  const handleOpenAddContact = (subtitle?: string) => {
    setEditingContact(null);
    setContactDialogSubtitle(subtitle);
    setIsContactDialogOpen(true);
  };

  const handleOpenEditContact = (contact: DebtContact) => {
    setEditingContact(contact);
    setContactDialogSubtitle(undefined);
    setIsContactDialogOpen(true);
  };

  const handleConfirmContactsVerified = async () => {
    if (!account) return;
    setIsConfirmingContacts(true);
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Debt Specialist',
          'x-user-email': currentUser?.email || '',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'confirm_contacts_verified',
          companyId: account.companyId,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to confirm contacts.');
      }
      setContactVerificationMeta({
        contactsLastVerifiedAt: data.contactsLastVerifiedAt || new Date().toISOString(),
        contactVerificationStatus: 'verified',
        contactNeedsUpdateReason: null,
      });
      setPostCallContactPrompt('none');
      toast({
        title: 'Contacts Confirmed',
        description: `Contact details for ${account.companyName} marked as verified.`,
      });
      onUpdated();
    } catch (err: any) {
      toast({
        title: 'Verification Failed',
        description: err?.message || 'Could not confirm contacts.',
        variant: 'destructive',
      });
    } finally {
      setIsConfirmingContacts(false);
    }
  };

  const handleFlagContactNeedsUpdate = async (contact?: DebtContact, reasonOverride?: string) => {
    if (!account) return;
    const key = contact?.id || contact?.name || 'account';
    setFlaggingContactKey(key);
    const reason = reasonOverride || (contact ? `${contact.name} no longer at company / wrong number` : 'Contact no longer at company / wrong number');
    try {
      const res = await fetch('/api/debt-management', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-name': currentUser?.name || 'Debt Specialist',
          'x-user-email': currentUser?.email || '',
          'x-user-uid': currentUser?.uid || '',
        },
        body: JSON.stringify({
          action: 'flag_contact_needs_update',
          companyId: account.companyId,
          contactId: contact?.id,
          contactName: contact?.name,
          reason,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to flag contact.');
      }
      if (Array.isArray(data.contacts) && data.contacts.length > 0) {
        setContacts(data.contacts);
      }
      setContactVerificationMeta((prev) => ({
        ...prev,
        contactVerificationStatus: 'needs_update',
        contactNeedsUpdateReason: reason,
      }));
      if (selectedContact && contact && selectedContact.name === contact.name) {
        setSelectedContact(null);
      }
      toast({
        title: 'Contact Flagged as Outdated',
        description: 'Please add the replacement contact details below.',
      });
      onUpdated();
      fetchNotes(account.companyId);
      handleOpenAddContact(`${contact ? `${contact.name} was marked inactive. ` : ''}Add the new accounts payable or primary contact for ${account.companyName}.`);
    } catch (err: any) {
      toast({
        title: 'Flag Failed',
        description: err?.message || 'Could not flag contact.',
        variant: 'destructive',
      });
    } finally {
      setFlaggingContactKey(null);
    }
  };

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

  const handleApplyTemplate = (tpl: { outcome: DebtCallOutcome; text: string }) => {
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
        setTimelineItems((prev) => [
          {
            id: `debt_${data.note.id}`,
            source: 'debt_note',
            authorName: data.note.authorName || currentUser?.name || 'Staff',
            createdAt: data.note.createdAt || new Date().toISOString(),
            content: data.note.note,
            outcome: data.note.outcome,
            promiseToPayDate: data.note.promiseToPayDate,
            promisedAmount: data.note.promisedAmount,
            nextCallbackDate: data.note.nextCallbackDate,
          },
          ...prev,
        ]);
      }

      if (outcome === 'Contact Left / Wrong Number') {
        await fetch('/api/debt-management', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-name': currentUser?.name || 'Debt Specialist',
            'x-user-email': currentUser?.email || '',
            'x-user-uid': currentUser?.uid || '',
          },
          body: JSON.stringify({
            action: 'flag_contact_needs_update',
            companyId: account.companyId,
            contactId: selectedContact?.id,
            contactName: selectedContact?.name,
            reason: selectedContact
              ? `${selectedContact.name} left company / wrong number`
              : 'Contact left company / wrong number',
          }),
        }).catch(() => null);
        setContactVerificationMeta((prev) => ({
          ...prev,
          contactVerificationStatus: 'needs_update',
          contactNeedsUpdateReason: selectedContact
            ? `${selectedContact.name} left company / wrong number`
            : 'Contact left company / wrong number',
        }));
        setPostCallContactPrompt('left_company');
      } else if (contactVerification.isReminderDue) {
        setPostCallContactPrompt('confirm_due');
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
          accountAdminFeeNotApplicable: adminFeeWaivedDraft ? 'Yes' : 'No',
          customAuditNote: pricingReason.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to adjust admin fee setting.');
      }

      toast({
        title: 'Admin Fee Concession Updated',
        description: adminFeeWaivedDraft
          ? 'Admin fee waived and IT (mailplusit@mailplus.com.au) has been notified.'
          : 'Customer admin fee setting persisted with audit log.',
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

  return (
    <div className="space-y-6 pb-16 animate-in fade-in-50 duration-200">
      {/* 1. TOP STICKY NAVIGATION BAR & QUEUE SWITCHER */}
      <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/90 p-3.5 sm:px-6 shadow-xs flex flex-wrap items-center justify-between gap-3 sticky top-2 z-30">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8 px-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold border-slate-200 text-xs gap-1.5 shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#095c7b]" />
            <span>Back to Accounts Queue</span>
          </Button>

          <span className="text-slate-300 hidden sm:inline">|</span>

          <div className="text-xs text-slate-500 font-medium hidden md:flex items-center gap-2">
            <span>Debt Management</span>
            <span>/</span>
            <strong className="text-slate-800">{account.companyName}</strong>
          </div>
        </div>

        {/* Queue Navigation & Prev/Next Account Switcher */}
        <div className="flex flex-wrap items-center gap-2 ml-auto">
          <a
            href={`/companies/${encodeURIComponent(account.companyId)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white hover:bg-slate-50 text-[#095c7b] text-xs font-bold border border-[#095c7b]/30 shadow-2xs transition-colors cursor-pointer"
            title="Open full Customer Profile in a new browser tab"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open Customer Profile</span>
          </a>
          {queueLabel ? (
            <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-3 py-1 rounded-xl border border-slate-200">
              {queueLabel}
            </span>
          ) : queueIndex !== undefined && queueTotal !== undefined ? (
            <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-xl border border-slate-200">
              Account <strong>{queueIndex + 1}</strong> of <strong>{queueTotal}</strong> in queue
            </span>
          ) : null}

          {onNavigatePrev && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onNavigatePrev}
              className="h-8 px-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border-slate-200 shadow-2xs cursor-pointer"
              title="Work Previous Account"
            >
              <ChevronLeft className="w-4 h-4 text-slate-600 mr-0.5" />
              <span className="hidden sm:inline">Previous</span>
            </Button>
          )}

          {onNavigateNext && (
            <Button
              type="button"
              size="sm"
              onClick={onNavigateNext}
              className="h-8 px-3 rounded-xl bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold shadow-xs cursor-pointer"
              title="Work Next Account in Queue"
            >
              <span className="hidden sm:inline">Next Account</span>
              <ChevronRight className="w-4 h-4 ml-0.5 text-white" />
            </Button>
          )}
        </div>
      </div>

      {/* 2. MASTER ACCOUNT EXECUTIVE HEADER CARD */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="space-y-3 flex-1 min-w-0">
            {/* Badges Row */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold uppercase px-3 py-1 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 tracking-wider">
                ACCT: {account.accountNumber}
              </span>
              <span className={`text-xs px-3 py-1 rounded-lg font-bold uppercase tracking-wide shadow-2xs ${risk.color}`}>
                {risk.label}
              </span>
              {account.companyStatus && (
                <span title={`Company Status: ${account.companyStatus}`}>
                  <LeadStatusBadge status={account.companyStatus as LeadStatus} />
                </span>
              )}
              {account.cancellationRequested && (
                <Badge variant="destructive" className="text-xs uppercase font-bold bg-rose-600 text-white border-0 shadow-2xs">
                  Escalated to Sarah (Cancel)
                </Badge>
              )}
              {isRtaDeactivated && (
                <Badge variant="outline" className="text-xs font-bold bg-rose-50 text-rose-700 border-rose-300 shadow-2xs gap-1">
                  <PowerOff className="w-3 h-3" />
                  RTA (ShipMate): Deactivated
                </Badge>
              )}
              {account.franchiseeName && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                  <Building className="w-3.5 h-3.5 text-emerald-600" />
                  Franchisee: {account.franchiseeName}
                </span>
              )}
              {(() => {
                const lc = evaluateLastContact(account.lastContactedAt);
                const pillStyle =
                  lc.status === 'never' || lc.status === 'stale'
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : lc.status === 'aging'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200';
                return (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-lg border',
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
                      Last Contacted: <strong>{lc.label}</strong>
                      {lc.formattedDate ? ` (${lc.formattedDate})` : ''}
                      {account.lastContactedBy?.name ? ` · ${account.lastContactedBy.name}` : ''}
                    </span>
                  </span>
                );
              })()}
            </div>

            {/* Company Name & Core Identity */}
            <div className="pt-1">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-slate-900 tracking-tight leading-tight">
                {account.companyName}
              </h1>
              <div className="text-xs sm:text-sm text-slate-500 flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-2 font-medium">
                {account.contactName && (
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <User className="w-4 h-4 text-[#095c7b]" />
                    Primary Contact: <strong className="text-slate-900">{account.contactName}</strong>
                  </span>
                )}
                {account.abn && (
                  <span className="font-mono text-slate-600">
                    ABN: <strong>{account.abn}</strong>
                  </span>
                )}
                {account.email && (
                  <a
                    href={`mailto:${account.email}?subject=Overdue%20MailPlus%20Invoices%20-%20${encodeURIComponent(account.companyName)}`}
                    className="flex items-center gap-1.5 text-[#095c7b] hover:underline"
                  >
                    <Mail className="w-4 h-4" />
                    <span>{account.email}</span>
                  </a>
                )}
                {(resolvedPhone || account.phone) && (
                  <span className="flex items-center gap-1.5 font-mono text-slate-800 font-bold">
                    <Phone className="w-4 h-4 text-emerald-600" />
                    <span>{resolvedPhone || account.phone}</span>
                  </span>
                )}
              </div>
              <div className="mt-2.5">
                <InvoicePortalEditor
                  companyId={account.companyId}
                  companyName={account.companyName}
                  requiresPortalInvoiceSubmission={account.requiresPortalInvoiceSubmission}
                  invoicePortalUrl={account.invoicePortalUrl}
                  currentUser={currentUser}
                  variant="banner"
                  onUpdated={() => onUpdated()}
                />
              </div>
            </div>
          </div>

          {/* Right: Total Overdue Balance Exposure Card */}
          <div className="shrink-0 bg-slate-50 border border-slate-200/90 rounded-2xl p-5 shadow-xs lg:min-w-[280px] text-left lg:text-right space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500 font-bold">
              Total Overdue Balance
            </div>
            <div className="text-3xl sm:text-4xl font-black font-mono tracking-tight text-rose-600">
              ${account.totalOverdueBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-xs text-slate-600 font-medium flex items-center lg:justify-end gap-2 pt-1 border-t border-slate-200/60">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
              <span>
                <strong>{account.overdueInvoicesCount}</strong> overdue invoice{account.overdueInvoicesCount !== 1 ? 's' : ''} · Max <strong>{account.maxDaysOverdue}d</strong> overdue
              </span>
            </div>
          </div>
        </div>

        {/* Master Action Bar (Primary -> Secondary -> Overflow Menu | Assignment) */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* 1. Primary Action: Call Main + Compact Mobile QR */}
            {(resolvedPhone || account.phone || account.customerPhone) ? (
              <div className="inline-flex items-center">
                <Button
                  type="button"
                  onClick={() => handleInitiateCall(resolvedPhone || account.phone || account.customerPhone)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold h-9 px-4 rounded-l-xl rounded-r-none gap-2 shadow-xs cursor-pointer tabular-nums"
                  title="Dial company number via Telcode or Dialpad"
                >
                  <Phone className="w-3.5 h-3.5 text-white" />
                  <span>Call {resolvedPhone || account.phone || account.customerPhone}</span>
                </Button>
                <MobileCallQrButton
                  phoneNumber={resolvedPhone || account.phone || account.customerPhone || ''}
                  recipientName={account.companyName}
                  userProfile={userProfile}
                  entityCollection="companies"
                  entityId={account.companyId}
                  contactType="company"
                  sourceLabel="Debt Management"
                  onInitiateMobileCall={() => logMobileCallInitiated(resolvedPhone || account.phone || account.customerPhone)}
                  className="h-9 px-2.5 rounded-r-xl rounded-l-none border border-l-0 border-emerald-700/25 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                />
              </div>
            ) : (
              <span className="text-xs text-slate-400 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 italic">
                No primary phone on record
              </span>
            )}

            {/* 2. Secondary Action: Email Invoices / Statement */}
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenEmailDialog()}
              className="h-9 px-3.5 rounded-xl bg-white hover:bg-slate-50 border-slate-200 text-slate-800 text-xs font-semibold gap-1.5 shadow-2xs cursor-pointer"
              title="Send account statement or selected overdue invoices"
            >
              <Mail className="w-3.5 h-3.5 text-[#095c7b]" />
              <span>Email Invoices ({sortedInvoices.length})</span>
            </Button>

            {/* 3. Overflow Menu: Administrative & Escalation Actions */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 border-slate-200 text-slate-700 text-xs font-semibold gap-1.5 shadow-2xs cursor-pointer"
                >
                  <span>Actions</span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60 bg-white border-slate-200 rounded-xl p-1.5 shadow-md">
                <DropdownMenuItem
                  onClick={() => setShowLogEnquiryModal(true)}
                  className="text-xs font-medium text-slate-700 rounded-lg py-2 px-2.5 gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#095c7b]" />
                  <span>Raise Accounts Enquiry</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setRtaStatusModalMode(isRtaDeactivated ? 'activate' : 'deactivate')}
                  className={cn(
                    'text-xs font-medium rounded-lg py-2 px-2.5 gap-2 cursor-pointer',
                    isRtaDeactivated ? 'text-emerald-700 focus:text-emerald-800' : 'text-amber-800 focus:text-amber-900'
                  )}
                >
                  {isRtaDeactivated ? (
                    <>
                      <Power className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Reactivate in RTA (ShipMate)</span>
                    </>
                  ) : (
                    <>
                      <PowerOff className="w-3.5 h-3.5 text-amber-700" />
                      <span>Deactivate in RTA (ShipMate)</span>
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuSeparator className="my-1 bg-slate-100" />
                <DropdownMenuItem
                  onClick={() => setShowCancelModal(true)}
                  className="text-xs font-semibold text-rose-700 focus:text-rose-800 focus:bg-rose-50 rounded-lg py-2 px-2.5 gap-2 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                  <span>Escalate to Sarah (Cancel)</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Assigned Collector Selector & Assign to Me */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 font-medium">Specialist:</span>
            {canManageAllocations ? (
              <Select
                value={reassignUid}
                onValueChange={handleReassign}
                disabled={isReassigning}
              >
                <SelectTrigger className="h-9 text-xs bg-white border-slate-200 text-slate-800 w-40 rounded-xl shadow-2xs focus:ring-1 focus:ring-[#095c7b]">
                  <SelectValue placeholder="Unassigned" />
                </SelectTrigger>
                <SelectContent className="bg-white border-slate-200">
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
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                {account.assignedTo
                  ? account.assignedTo.uid === currentUser?.uid
                    ? 'Assigned to You'
                    : account.assignedTo.name
                  : 'Unassigned'}
              </span>
            )}
            {account.assignedTo?.uid !== currentUser?.uid && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isReassigning}
                onClick={handleAddToMyList}
                className="h-9 px-3 rounded-xl border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 text-xs font-semibold gap-1.5 cursor-pointer"
                title="Assign this account to yourself and add it to My List"
              >
                {isReassigning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                <span>{isReassigning ? 'Assigning...' : 'Assign to Me'}</span>
              </Button>
            )}
          </div>
        </div>

        {/* Active Dialing Status Alert */}
        {activeDialingNumber && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 flex items-center justify-between text-xs animate-in fade-in-50">
            <div className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded-full bg-emerald-500 animate-ping" />
              <span>
                Call placed to <strong>{activeDialingNumber}</strong>. When call ends in Telcode / Dialpad, recording and transcript will sync below in the Audio tab.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveDialingNumber(null)}
              className="text-xs text-emerald-800 hover:text-emerald-950 underline font-semibold ml-3 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Periodic / Flagged Contact Verification Reminder Banner */}
      {contactVerification.isReminderDue && (
        <div
          className={cn(
            'rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs',
            contactVerification.state === 'needs_update'
              ? 'bg-rose-50/95 border-rose-300 text-rose-950'
              : 'bg-amber-50/95 border-amber-300 text-amber-950'
          )}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={cn(
                'w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5',
                contactVerification.state === 'needs_update'
                  ? 'bg-rose-100 text-rose-700'
                  : 'bg-amber-100 text-amber-700'
              )}
            >
              {contactVerification.state === 'needs_update' ? (
                <UserX className="w-4 h-4" />
              ) : (
                <BellRing className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                <span>
                  {contactVerification.state === 'needs_update'
                    ? 'Contact Update Required'
                    : 'Periodic Contact Verification Due'}
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] font-bold',
                    contactVerification.state === 'needs_update'
                      ? 'bg-white text-rose-700 border-rose-300'
                      : 'bg-white text-amber-800 border-amber-300'
                  )}
                >
                  {contactVerification.badgeLabel}
                </Badge>
              </div>
              <p className="text-xs mt-1 opacity-90">{contactVerification.description}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                handleOpenAddContact(
                  contactVerification.state === 'needs_update'
                    ? `Add replacement contact details for ${account.companyName}.`
                    : `Add a new contact or update details for ${account.companyName}.`
                )
              }
              className={cn(
                'h-8 text-xs font-bold gap-1.5 cursor-pointer',
                contactVerification.state === 'needs_update'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-[#095c7b] hover:bg-[#074760] text-white'
              )}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>
                {contactVerification.state === 'needs_update'
                  ? 'Add Replacement Contact'
                  : 'Add / Update Contact'}
              </span>
            </Button>
            {contactVerification.state === 'due' && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isConfirmingContacts}
                onClick={handleConfirmContactsVerified}
                className="h-8 text-xs font-bold bg-white border-amber-300 text-amber-900 hover:bg-amber-100 gap-1.5 cursor-pointer"
              >
                {isConfirmingContacts ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                )}
                <span>Confirm Up-to-Date</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* 3. DUAL-COLUMN WORKBENCH GRID */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">

        {/* LEFT COLUMN: TABBED CUSTOMER & BILLING COCKPIT (5 COLS) */}
        <div className="xl:col-span-5 bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm">
          <Tabs value={leftTab} onValueChange={setLeftTab} className="w-full">
            <TabsList className="grid grid-cols-2 sm:grid-cols-5 bg-slate-100 p-1 rounded-2xl border border-slate-200/80 mb-5 gap-1 sm:gap-0">
              <TabsTrigger
                value="overdue"
                className="rounded-xl py-2 px-1.5 text-[11px] font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>Overdue ({account.overdueInvoicesCount})</span>
                {openTickets.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" title={`${openTickets.length} open ticket(s)`} />
                )}
              </TabsTrigger>
              <TabsTrigger
                value="contacts"
                className="rounded-xl py-2 px-1.5 text-[11px] font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Contacts ({contacts.filter((c) => !c.isInactive).length})</span>
              </TabsTrigger>
              <TabsTrigger
                value="invoicing"
                className="rounded-xl py-2 px-1.5 text-[11px] font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Fees &amp; Rules</span>
              </TabsTrigger>
              <TabsTrigger
                value="payment_terms"
                className="rounded-xl py-2 px-1.5 text-[11px] font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Terms (6m)</span>
              </TabsTrigger>
              <TabsTrigger
                value="payments_credits"
                className="col-span-2 sm:col-span-1 rounded-xl py-2 px-1.5 text-[11px] font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Payments ({paymentRecords.length + creditMemoRecords.length})</span>
              </TabsTrigger>
            </TabsList>

            {/* LEFT TAB 2: CONTACTS */}
            <TabsContent value="contacts" className="mt-0 space-y-4">
              <div id="linked-contacts-section" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold">
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wider">
                          Linked Contacts ({contacts.filter((c) => !c.isInactive).length})
                        </h3>
                        {contactVerification.state === 'verified' && (
                          <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold gap-1">
                            <ShieldCheck className="w-3 h-3" />
                            {contactVerification.badgeLabel}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">Direct contacts &amp; accounts payable roster</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenAddContact()}
                      className="h-8 px-2.5 text-xs font-semibold rounded-xl border-slate-200 text-slate-700 hover:text-[#095c7b] hover:border-[#095c7b] gap-1 cursor-pointer"
                      title="Add new customer contact"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add Contact</span>
                    </Button>
                  </div>
                </div>

                {/* Company-Level Phone Numbers */}
                {companyPhones.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-[#095c7b]" />
                      <span>Company-Level Numbers ({companyPhones.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {companyPhones.map((cp) => (
                        <div
                          key={`${cp.label}-${cp.number}`}
                          className="inline-flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 shadow-2xs"
                        >
                          <span className="text-[10px] font-semibold uppercase text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                            {cp.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleInitiateCall(cp.number)}
                            className="inline-flex items-center gap-1.5 text-slate-800 hover:text-emerald-700 font-mono font-bold text-xs tabular-nums transition-colors cursor-pointer"
                            title={`Dial ${cp.label}: ${cp.number}`}
                          >
                            <Phone className="w-3.5 h-3.5 text-emerald-600" />
                            <span>{cp.number}</span>
                          </button>
                          <MobileCallQrButton
                            phoneNumber={cp.number}
                            recipientName={account.companyName}
                            userProfile={userProfile}
                            entityCollection="companies"
                            entityId={account.companyId}
                            contactType="company"
                            sourceLabel="Debt Management"
                            onInitiateMobileCall={() => logMobileCallInitiated(cp.number)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {contacts.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded-2xl border border-slate-100 italic">
                    No individual contacts linked. Main company phone: {resolvedPhone || account.phone || 'None'}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {contacts.map((contact, idx) => {
                      const isSelected = selectedContact?.name === contact.name;
                      const contactKey = contact.id || contact.name || String(idx);
                      const isFlagging = flaggingContactKey === contactKey;
                      return (
                        <div
                          key={contact.id || idx}
                          className={cn(
                            "p-4 rounded-2xl border transition-all text-xs flex flex-col justify-between gap-3",
                            contact.isInactive
                              ? "bg-slate-50/50 border-slate-200/70 opacity-65"
                              : isSelected
                                ? "bg-sky-50/90 border-sky-300 shadow-xs"
                                : "bg-slate-50/60 hover:bg-slate-50 border-slate-200/90"
                          )}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 text-sm flex items-center gap-2 truncate">
                                <span className={cn("truncate", contact.isInactive && "line-through text-slate-500")}>
                                  {contact.name}
                                </span>
                                {contact.isInactive && (
                                  <Badge variant="outline" className="text-[10px] uppercase px-2 py-0.5 font-bold bg-rose-50 text-rose-700 border-rose-200 shrink-0">
                                    Inactive
                                  </Badge>
                                )}
                                {!contact.isInactive && contact.isAccountsPayable && (
                                  <Badge variant="outline" className="text-[10px] uppercase px-2 py-0.5 font-bold bg-emerald-50 text-emerald-700 border-emerald-300 shrink-0">
                                    Accounts Payable
                                  </Badge>
                                )}
                                {!contact.isInactive && contact.isPrimary && !contact.isAccountsPayable && (
                                  <Badge variant="outline" className="text-[10px] uppercase px-2 py-0.5 font-bold bg-sky-50 text-sky-700 border-sky-300 shrink-0">
                                    Primary
                                  </Badge>
                                )}
                              </div>
                              {contact.title && (
                                <div className="text-xs text-slate-500 truncate mt-0.5">{contact.title}</div>
                              )}
                              {contact.isInactive && contact.inactiveReason && (
                                <div className="text-[11px] text-rose-600 mt-1">{contact.inactiveReason}</div>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => handleOpenEditContact(contact)}
                                className="h-7 w-7 p-0 text-slate-500 hover:text-[#095c7b] cursor-pointer"
                                title={`Edit ${contact.name}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                              {!contact.isInactive && (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={isFlagging}
                                    onClick={() => handleFlagContactNeedsUpdate(contact)}
                                    className="h-7 px-2 text-[11px] text-rose-600 hover:text-rose-700 hover:bg-rose-50 font-semibold cursor-pointer"
                                    title="Mark contact as no longer at company or wrong number"
                                  >
                                    {isFlagging ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <span>Left / Wrong #</span>
                                    )}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant={isSelected ? "default" : "outline"}
                                    size="sm"
                                    onClick={() => setSelectedContact(isSelected ? null : contact)}
                                    className={cn(
                                      "h-7 text-xs px-2.5 font-bold shrink-0 cursor-pointer",
                                      isSelected ? "bg-[#095c7b] text-white" : "bg-white text-slate-700 hover:text-slate-900 border-slate-200"
                                    )}
                                  >
                                    {isSelected ? "✓ Spoke With" : "Select"}
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/60 text-xs">
                            {contact.phone && (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleInitiateCall(contact.phone, contact.name)}
                                  className="inline-flex items-center gap-1.5 text-slate-800 hover:text-emerald-700 bg-white hover:bg-emerald-50 px-2.5 py-1 rounded-lg font-mono font-semibold border border-slate-200 hover:border-emerald-300 transition-colors cursor-pointer"
                                  title={`Dial Phone for ${contact.name}`}
                                >
                                  <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                  {contact.phone}
                                </button>
                                <MobileCallQrButton
                                  phoneNumber={contact.phone}
                                  recipientName={contact.name || account.companyName}
                                  userProfile={userProfile}
                                  entityCollection="companies"
                                  entityId={account.companyId}
                                  contactType="contact"
                                  sourceLabel="Debt Management"
                                  onInitiateMobileCall={() => logMobileCallInitiated(contact.phone, contact.name)}
                                />
                              </div>
                            )}
                            {contact.mobile && contact.mobile !== contact.phone && (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleInitiateCall(contact.mobile, contact.name)}
                                  className="inline-flex items-center gap-1.5 text-slate-800 hover:text-emerald-700 bg-white hover:bg-emerald-50 px-2.5 py-1 rounded-lg font-mono font-semibold border border-slate-200 hover:border-emerald-300 transition-colors cursor-pointer"
                                  title={`Dial Mobile for ${contact.name}`}
                                >
                                  <Phone className="w-3.5 h-3.5 text-emerald-600" />
                                  {contact.mobile}
                                </button>
                                <MobileCallQrButton
                                  phoneNumber={contact.mobile}
                                  recipientName={contact.name || account.companyName}
                                  userProfile={userProfile}
                                  entityCollection="companies"
                                  entityId={account.companyId}
                                  contactType="contact"
                                  sourceLabel="Debt Management"
                                  onInitiateMobileCall={() => logMobileCallInitiated(contact.mobile, contact.name)}
                                />
                              </div>
                            )}
                            {contact.email && (
                              <a
                                href={`mailto:${contact.email}?subject=Overdue%20Invoices%20-%20${encodeURIComponent(account.companyName)}`}
                                className="inline-flex items-center gap-1.5 text-slate-600 hover:text-sky-700 hover:underline px-2 py-1"
                                title={`Email ${contact.email}`}
                              >
                                <Mail className="w-3.5 h-3.5 text-slate-400" />
                                <span className="truncate max-w-[180px]">{contact.email}</span>
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </TabsContent>

            {/* LEFT TAB 1 (DEFAULT): OVERDUE INVOICES & TICKET STATUS */}
            <TabsContent value="overdue" className="mt-0 space-y-4">
              {/* Open Support & Delivery Tickets — 1-line compact pill when clear, expanded when active */}
              <div id="open-tickets-section">
                {isLoadingTickets ? (
                  <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#095c7b]" />
                      Checking support tickets...
                    </span>
                  </div>
                ) : openTickets.length === 0 ? (
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 text-emerald-900 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Tickets &amp; Disputes: <strong>Clear</strong> (0 open)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => fetchOpenTickets(account.companyId, account.accountNumber, account.companyName)}
                      className="text-[11px] font-semibold text-emerald-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      title="Refresh open tickets"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Refresh</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>{openTickets.length} Open Ticket{openTickets.length !== 1 ? 's' : ''} / Dispute{openTickets.length !== 1 ? 's' : ''}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => fetchOpenTickets(account.companyId, account.accountNumber, account.companyName)}
                        className="text-[11px] font-semibold text-amber-900 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Refresh</span>
                      </button>
                    </div>

                    <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                      {openTickets.map((ticket) => {
                        const enquiry = Array.isArray(ticket.enquiryType) ? ticket.enquiryType.join(', ') : (ticket.enquiryType || 'General Enquiry');
                        return (
                          <div key={ticket.id} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 space-y-2.5 transition-all text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <a
                                  href={`/admin/tickets/${ticket.id}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-bold text-[#095c7b] hover:underline font-mono text-sm flex items-center gap-1"
                                >
                                  {ticket.ticketNumber}
                                  <ExternalLink className="w-3.5 h-3.5 inline text-slate-400" />
                                </a>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "text-[10px] font-bold py-0.5 px-2",
                                    ticket.status.toLowerCase() === 'open' ? "bg-rose-50 text-rose-700 border-rose-300" : "bg-amber-50 text-amber-800 border-amber-300"
                                  )}
                                >
                                  {ticket.status}
                                </Badge>
                                {ticket.priority && (
                                  <Badge variant="outline" className="text-[10px] bg-white text-slate-600 border-slate-200">
                                    {ticket.priority} Priority
                                  </Badge>
                                )}
                              </div>

                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const refText = `Customer raised dispute regarding Ticket ${ticket.ticketNumber} (${enquiry}).`;
                                  setNoteText((prev) => (prev ? `${prev}\n${refText}` : refText));
                                  setOutcome('Spoke - Payment Disputed');
                                  setActiveTab('call_down');
                                  toast({
                                    title: 'Referenced in Note',
                                    description: `Added Ticket ${ticket.ticketNumber} to call note.`,
                                  });
                                }}
                                className="h-7 text-xs px-2.5 font-bold text-amber-900 bg-amber-100/90 hover:bg-amber-200 border-amber-300 cursor-pointer"
                              >
                                <ArrowRight className="w-3.5 h-3.5 mr-1" /> Ref in Note
                              </Button>
                            </div>

                            <div className="text-xs text-slate-700 font-medium flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="text-slate-900 font-bold">{enquiry}</span>
                              {ticket.assignedUser && (
                                <span className="text-slate-500">
                                  · Agent: <strong className="text-slate-700 font-semibold">{ticket.assignedUser}</strong>
                                </span>
                              )}
                              {ticket.createdAt && (
                                <span className="text-slate-400 text-xs">
                                  · {new Date(ticket.createdAt).toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </span>
                              )}
                            </div>

                            {ticket.issueDescription && (
                              <p className="text-xs text-slate-600 bg-white p-2.5 rounded-xl border border-slate-200 leading-relaxed">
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

              {/* Overdue Invoices Roster */}
              <div id="overdue-invoices-section" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm uppercase tracking-wider flex items-center gap-2">
                        <span>Overdue Invoices ({account.overdueInvoicesCount})</span>
                      </h3>
                      <p className="text-xs text-slate-400">Aging breakdown &amp; statement delivery</p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      if (selectedInvoiceIdsForEmail.length > 0) {
                        setEmailSelectedInvoiceIds(selectedInvoiceIdsForEmail);
                        setIsEmailInvoicesOpen(true);
                      } else {
                        handleOpenEmailDialog();
                      }
                    }}
                    className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-3 h-8 gap-1.5 shadow-2xs cursor-pointer"
                    title="Email statement or selected invoice PDFs"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>
                      {selectedInvoiceIdsForEmail.length > 0
                        ? `Email Selected (${selectedInvoiceIdsForEmail.length})`
                        : 'Email Invoices'}
                    </span>
                  </Button>
                </div>

                {/* Sorting Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-2xl border border-slate-200/80 text-xs">
                  <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                    <ArrowUpDown className="w-3.5 h-3.5 text-[#095c7b]" />
                    Sort Invoices:
                  </span>
                  <div className="inline-flex p-0.5 bg-white border border-slate-200 rounded-xl shadow-2xs">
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
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${invoiceSortKey === 'date'
                        ? 'bg-[#095c7b] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Date</span>
                      {invoiceSortKey === 'date' && (
                        <span className="text-[10px] bg-white/20 px-1.5 py-0.2 rounded">
                          {invoiceSortDir === 'asc' ? 'Oldest First' : 'Newest First'}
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
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all cursor-pointer ${invoiceSortKey === 'amount'
                        ? 'bg-[#095c7b] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Amount</span>
                      {invoiceSortKey === 'amount' && (
                        <span className="text-[10px] bg-white/20 px-1.5 py-0.2 rounded">
                          {invoiceSortDir === 'desc' ? 'High → Low' : 'Low → High'}
                        </span>
                      )}
                    </button>
                  </div>

                  {withinTermsInvoices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowWithinTermsInvoices((prev) => !prev)}
                      className={cn(
                        'px-2.5 py-1.5 text-[11px] font-bold rounded-xl border transition-all flex items-center gap-1.5 cursor-pointer',
                        showWithinTermsInvoices
                          ? 'bg-sky-50 text-sky-800 border-sky-300 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 hover:bg-slate-50'
                      )}
                      title={
                        showWithinTermsInvoices
                          ? 'Hide unpaid invoices still within payment terms'
                          : 'Include unpaid invoices still within payment terms'
                      }
                    >
                      <span>{showWithinTermsInvoices ? 'Showing' : 'Show'} Within Terms</span>
                      <span
                        className={cn(
                          'px-1.5 py-0.2 rounded text-[10px] tabular-nums',
                          showWithinTermsInvoices ? 'bg-sky-200/70 text-sky-900' : 'bg-slate-100 text-slate-700'
                        )}
                      >
                        {withinTermsInvoices.length}
                      </span>
                    </button>
                  )}
                </div>

                {/* Dense Selectable Overdue Ledger Table (Flat Swiss Grid) */}
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white max-h-[520px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="py-2.5 pl-3 pr-1.5 w-7">
                          <input
                            type="checkbox"
                            checked={
                              (account?.invoices?.length || 0) > 0 &&
                              selectedInvoiceIdsForEmail.length === (account?.invoices?.length || 0)
                            }
                            onChange={(e) =>
                              setSelectedInvoiceIdsForEmail(
                                e.target.checked ? (account?.invoices || []).map((i) => i.id) : []
                              )
                            }
                            className="w-3.5 h-3.5 rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b] cursor-pointer"
                            aria-label="Select all overdue invoices"
                          />
                        </th>
                        <th className="py-2.5 px-2">Invoice #</th>
                        <th className="py-2.5 px-2">Due Date</th>
                        <th className="py-2.5 px-2 text-center">Age</th>
                        <th className="py-2.5 px-2 text-right">Balance</th>
                        <th className="py-2.5 pl-1 pr-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedInvoices.map((inv) => {
                        const isInvSelected = selectedInvoiceIdsForEmail.includes(inv.id);
                        return (
                          <tr
                            key={inv.id}
                            className={cn(
                              'transition-colors',
                              isInvSelected ? 'bg-[#095c7b]/[0.05]' : 'hover:bg-slate-50/80'
                            )}
                          >
                            <td className="py-2.5 pl-3 pr-1.5">
                              <input
                                type="checkbox"
                                checked={isInvSelected}
                                disabled={Boolean(inv.isWithinTerms)}
                                onChange={() =>
                                  setSelectedInvoiceIdsForEmail((prev) =>
                                    prev.includes(inv.id)
                                      ? prev.filter((id) => id !== inv.id)
                                      : [...prev, inv.id]
                                  )
                                }
                                className={cn(
                                  'w-3.5 h-3.5 rounded border-slate-300 text-[#095c7b] focus:ring-[#095c7b]',
                                  inv.isWithinTerms ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer'
                                )}
                                title={
                                  inv.isWithinTerms
                                    ? 'Within payment terms (excluded from overdue invoice emails)'
                                    : `Select invoice ${inv.invoiceDocumentID}`
                                }
                                aria-label={`Select invoice ${inv.invoiceDocumentID}`}
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => handleViewInvoice(inv)}
                                  className="font-mono font-bold text-slate-900 hover:text-[#095c7b] hover:underline tabular-nums cursor-pointer inline-flex items-center gap-1"
                                  title="View invoice details"
                                >
                                  <span>{inv.invoiceDocumentID}</span>
                                </button>
                                {inv.isWithinTerms && (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                                    Within Terms
                                  </span>
                                )}
                              </div>
                              {inv.invoiceDate && (
                                <div className="text-[10px] text-slate-400 tabular-nums">
                                  Inv {inv.invoiceDate}
                                </div>
                              )}
                            </td>
                            <td
                              className={cn(
                                'py-2.5 px-2 font-medium tabular-nums whitespace-nowrap',
                                inv.isWithinTerms ? 'text-slate-700' : 'text-rose-700'
                              )}
                            >
                              {inv.dueDate || '-'}
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              {inv.isWithinTerms ? (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 tabular-nums whitespace-nowrap">
                                  {inv.daysOverdue < 0
                                    ? `Due in ${Math.abs(inv.daysOverdue)}d`
                                    : inv.daysOverdue === 0
                                      ? 'Due Today'
                                      : 'Within Terms'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 tabular-nums">
                                  {inv.daysOverdue}d
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatCurrency(inv.invoiceTotal)}
                            </td>
                            <td className="py-2.5 pl-1 pr-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleViewInvoice(inv)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-[#095c7b] hover:bg-slate-100 cursor-pointer transition-colors"
                                  title="View printable invoice"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEmailDialog(inv.id)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-[#095c7b] hover:bg-slate-100 cursor-pointer transition-colors"
                                  title="Email this invoice"
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                </button>
                                {onToggleWatch && (
                                  <button
                                    type="button"
                                    onClick={() => onToggleWatch(account.companyId, inv.id, inv.invoiceDocumentID)}
                                    className={cn(
                                      'p-1.5 rounded-lg cursor-pointer transition-colors',
                                      inv.isTaggedByCurrentUser
                                        ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                                        : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                                    )}
                                    title={inv.isTaggedByCurrentUser ? 'Payment alert active' : 'Alert when paid'}
                                  >
                                    {inv.isTaggedByCurrentUser ? (
                                      <BellRing className="w-3.5 h-3.5" />
                                    ) : (
                                      <Bell className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* LEFT TAB 3: INVOICING & FEE RULES */}
            <TabsContent value="invoicing" className="mt-0 space-y-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-[#095c7b]" />
                    <span>Invoicing &amp; Fee Rules</span>
                  </h3>
                  <a
                    href={`/companies/${encodeURIComponent(account.companyId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Profile</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-slate-400" />
                      Account Admin Fee Not Applicable
                    </div>
                    <div className="font-semibold text-slate-900">
                      {(invoicingRules?.accountAdminFeeNotApplicable || account.accountAdminFeeNotApplicable || 'No').toLowerCase() === 'yes'
                        ? 'Yes (Fee Exempt)'
                        : 'No (Fee Applicable)'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Customer Invoice Terms
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.customerInvoiceTerms || account.customerInvoiceTerms || 'Net 15 Days (Default)'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                      Invoice Terms
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.invoiceTerms || account.invoiceTerms || '-'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-slate-400" />
                      Service Fuel Surcharge
                    </div>
                    <div className="font-semibold text-slate-900">
                      {(invoicingRules?.serviceFuelSurcharge || account.serviceFuelSurcharge || 'Yes').toLowerCase() === 'no'
                        ? 'No (Exempt)'
                        : 'Yes (Applied)'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Percent className="w-3.5 h-3.5 text-slate-400" />
                      Fuel Surcharge Rate
                    </div>
                    <div className="font-semibold text-slate-900 tabular-nums">
                      {invoicingRules?.serviceFuelSurchargeValue !== null &&
                        invoicingRules?.serviceFuelSurchargeValue !== undefined &&
                        String(invoicingRules.serviceFuelSurchargeValue).trim() !== ''
                        ? `${String(invoicingRules.serviceFuelSurchargeValue).replace('%', '')}% (Custom Rate)`
                        : account.serviceFuelSurchargeValue !== undefined &&
                          account.serviceFuelSurchargeValue !== null &&
                          String(account.serviceFuelSurchargeValue).trim() !== ''
                          ? `${String(account.serviceFuelSurchargeValue).replace('%', '')}% (Custom Rate)`
                          : 'MailPlus Monthly Default'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Hash className="w-3.5 h-3.5 text-slate-400" />
                      MAAP Bank Account No.
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 font-mono tabular-nums truncate">
                        {invoicingRules?.maapBankAcctNo || '-'}
                      </span>
                      {invoicingRules?.maapBankAcctNo && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(invoicingRules.maapBankAcctNo);
                            toast({ title: 'Copied MAAP Bank Account No.' });
                          }}
                          className="text-slate-400 hover:text-[#095c7b] cursor-pointer shrink-0"
                          title="Copy MAAP Bank Account No."
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400" />
                      Customer PO#
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 font-mono truncate">
                        {invoicingRules?.customerPO || '-'}
                      </span>
                      {invoicingRules?.customerPO && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(invoicingRules.customerPO);
                            toast({ title: 'Copied Customer PO#' });
                          }}
                          className="text-slate-400 hover:text-[#095c7b] cursor-pointer shrink-0"
                          title="Copy Customer PO#"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-slate-400" />
                      Portal Invoice Submission
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.requiresPortalInvoiceSubmission ?? account.requiresPortalInvoiceSubmission ? (
                        (invoicingRules?.invoicePortalUrl || account.invoicePortalUrl) ? (
                          <a
                            href={
                              /^(https?:\/\/)/i.test((invoicingRules?.invoicePortalUrl || account.invoicePortalUrl || '').trim())
                                ? (invoicingRules?.invoicePortalUrl || account.invoicePortalUrl || '').trim()
                                : `https://${(invoicingRules?.invoicePortalUrl || account.invoicePortalUrl || '').trim()}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#095c7b] hover:underline break-all"
                          >
                            <span>Open Portal</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          'Yes (No URL configured)'
                        )
                      ) : (
                        'No — Standard Email'
                      )}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      RTA - Display Name
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.rtaDisplayName || '-'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      Invoice Method
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.invoiceMethod || '-'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400" />
                      Invoice Consolidation Method
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.invoiceConsolidationMethod || '-'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                      Update Invoice Date
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.updateInvoiceDate ? 'Yes' : 'No'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      Invoice By Email
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.invoiceByEmail ? 'Yes' : 'No'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                      Exclude From Batch Printing
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.excludeFromBatchPrinting ? 'Yes' : 'No'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                      Exclude From Debtor Campaign
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.excludeFromDebtorCampaign ? 'Yes' : 'No'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                      Consolidated Invoices
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.consolidatedInvoices ? 'Yes' : 'No'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                      National Accounts
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.nationalAccounts ? 'Yes' : 'No'}
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1.5">
                      <CheckSquare className="w-3.5 h-3.5 text-slate-400" />
                      Use HO&apos;s Name
                    </div>
                    <div className="font-semibold text-slate-900">
                      {invoicingRules?.useHosName ? 'Yes' : 'No'}
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* LEFT TAB 4: PAYMENT TERMS & PREVIOUS INVOICES (LAST 6 MONTHS) */}
            <TabsContent value="payment_terms" className="mt-0 space-y-4">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#095c7b]" />
                      <span>Payment Terms &amp; Previous Invoices</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">Last 6 months payment behavior</p>
                  </div>
                  {paymentStats && (
                    <Badge variant="outline" className="text-xs font-semibold bg-slate-50 text-slate-700 border-slate-200">
                      {paymentStats.configuredTerms}
                    </Badge>
                  )}
                </div>

                {isLoadingPaymentStats ? (
                  <div className="space-y-3 py-1" aria-busy="true" aria-label="Loading payment behavior">
                    <div className="grid grid-cols-3 gap-2.5">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 animate-pulse space-y-2">
                          <div className="h-3 w-16 bg-slate-200 rounded" />
                          <div className="h-5 w-10 bg-slate-200 rounded" />
                        </div>
                      ))}
                    </div>
                    <div className="h-24 w-full bg-slate-50 border border-slate-200/80 rounded-xl animate-pulse" />
                  </div>
                ) : !paymentStats ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                    Unable to load 6-month payment history for this account.
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="p-3 rounded-xl bg-slate-50/90 border border-slate-200/80">
                        <div className="text-[11px] font-medium text-slate-500">Avg Days to Pay</div>
                        <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                          {paymentStats.avgDaysToPay !== null ? `${paymentStats.avgDaysToPay}d` : 'N/A'}
                        </div>
                        {paymentStats.avgDaysToPay !== null && paymentStats.configuredTermsDays !== null && (
                          <div
                            className={cn(
                              'text-[10px] font-semibold mt-0.5 tabular-nums',
                              paymentStats.avgDaysToPay <= paymentStats.configuredTermsDays
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            )}
                          >
                            {paymentStats.avgDaysToPay <= paymentStats.configuredTermsDays
                              ? `${paymentStats.configuredTermsDays - paymentStats.avgDaysToPay}d faster than terms`
                              : `+${paymentStats.avgDaysToPay - paymentStats.configuredTermsDays}d over ${paymentStats.configuredTermsDays}d terms`}
                          </div>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50/90 border border-slate-200/80">
                        <div className="text-[11px] font-medium text-slate-500">On-Time Rate</div>
                        <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                          {paymentStats.onTimeRate !== null ? `${paymentStats.onTimeRate}%` : 'N/A'}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          {paymentStats.onTimeCount} of {paymentStats.paidInvoicesCount} on time
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50/90 border border-slate-200/80">
                        <div className="text-[11px] font-medium text-slate-500">Paid Invoices</div>
                        <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                          {paymentStats.paidInvoicesCount}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {paymentStats.medianDaysToPay !== null ? `Median: ${paymentStats.medianDaysToPay}d` : 'Historical'}
                        </div>
                      </div>
                    </div>

                    {paymentStats.previousInvoices.length === 0 ? (
                      <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                        No previous paid invoices recorded for this customer yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {/* Filter Bar for Previous Paid Invoices */}
                        <div className="p-3 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                              <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
                              <span>Filter Paid Invoices</span>
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                Showing <strong className="text-slate-700">{filteredPreviousInvoices.length}</strong> of {paymentStats.previousInvoices.length}
                              </span>
                              {(termsInvoiceQuery || termsDateFrom || termsDateTo) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTermsInvoiceQuery('');
                                    setTermsDateFrom('');
                                    setTermsDateTo('');
                                  }}
                                  className="text-[11px] font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                  <span>Clear</span>
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-slate-600">Invoice #</Label>
                              <div className="relative">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <Input
                                  value={termsInvoiceQuery}
                                  onChange={(e) => setTermsInvoiceQuery(e.target.value)}
                                  placeholder="e.g. INV-1234"
                                  className="h-9 pl-8 pr-7 text-xs bg-white border-slate-200 rounded-xl"
                                />
                                {termsInvoiceQuery && (
                                  <button
                                    type="button"
                                    onClick={() => setTermsInvoiceQuery('')}
                                    aria-label="Clear invoice filter"
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-slate-600">Date From</Label>
                              <DatePicker
                                value={termsDateFrom}
                                onChange={(_d, str) => setTermsDateFrom(str)}
                                placeholder="DD/MM/YYYY"
                                inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-slate-600">Date To</Label>
                              <DatePicker
                                value={termsDateTo}
                                onChange={(_d, str) => setTermsDateTo(str)}
                                placeholder="DD/MM/YYYY"
                                inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                              />
                            </div>
                          </div>
                        </div>

                        {filteredPreviousInvoices.length === 0 ? (
                          <div className="p-5 rounded-xl border border-dashed border-slate-200 text-center space-y-2">
                            <p className="text-xs font-medium text-slate-600">
                              No paid invoices match your current filters.
                            </p>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setTermsInvoiceQuery('');
                                setTermsDateFrom('');
                                setTermsDateTo('');
                              }}
                              className="h-7 text-xs rounded-lg cursor-pointer"
                            >
                              Clear filters
                            </Button>
                          </div>
                        ) : (
                          <>
                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                                    <th className="py-2 px-3">Invoice #</th>
                                    <th className="py-2 px-2">Issued</th>
                                    <th className="py-2 px-2">Paid</th>
                                    <th className="py-2 px-2 text-right">Amount</th>
                                    <th className="py-2 px-3 text-right">Days to Pay</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(showAllPaidInvoices
                                    ? filteredPreviousInvoices
                                    : filteredPreviousInvoices.slice(0, 6)
                                  ).map((inv) => {
                                    const termsDays = paymentStats.configuredTermsDays ?? 15;
                                    const days = inv.daysToPay;
                                    const badgeTone =
                                      days === null
                                        ? 'bg-slate-100 text-slate-600 border-slate-200'
                                        : days <= termsDays
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : days <= termsDays + 14
                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                            : 'bg-rose-50 text-rose-700 border-rose-200';
                                    return (
                                      <tr key={inv.id} className="hover:bg-slate-50/70">
                                        <td className="py-2 px-3 font-mono font-semibold text-slate-800 tabular-nums">
                                          {inv.invoiceDocumentID}
                                        </td>
                                        <td className="py-2 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                                          {inv.invoiceDate || '-'}
                                        </td>
                                        <td className="py-2 px-2 text-slate-600 tabular-nums whitespace-nowrap">
                                          {inv.paidDate || '-'}
                                        </td>
                                        <td className="py-2 px-2 text-right font-mono font-semibold text-slate-800 tabular-nums">
                                          {formatCurrency(inv.invoiceTotal)}
                                        </td>
                                        <td className="py-2 px-3 text-right">
                                          <span
                                            className={cn(
                                              'inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border tabular-nums',
                                              badgeTone
                                            )}
                                          >
                                            {days !== null ? `${days}d` : 'Paid'}
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            {filteredPreviousInvoices.length > 6 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowAllPaidInvoices((prev) => !prev)}
                                className="w-full h-7 text-xs text-[#095c7b] hover:bg-slate-100 cursor-pointer"
                              >
                                {showAllPaidInvoices
                                  ? 'Show fewer invoices'
                                  : `Show all ${filteredPreviousInvoices.length} matching invoices`}
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </TabsContent>

            {/* LEFT TAB 5: PAYMENTS & CREDIT MEMOS */}
            <TabsContent value="payments_credits" className="mt-0 space-y-5">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[#095c7b]" />
                      <span>Payments &amp; Credit Memos</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Recorded customer payments and applied credit memos
                    </p>
                  </div>
                </div>

                {isLoadingPaymentStats ? (
                  <div className="space-y-3 py-1" aria-busy="true" aria-label="Loading payments and credit memos">
                    <div className="grid grid-cols-2 gap-2.5">
                      {[1, 2].map((i) => (
                        <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 animate-pulse space-y-2">
                          <div className="h-3 w-20 bg-slate-200 rounded" />
                          <div className="h-5 w-16 bg-slate-200 rounded" />
                        </div>
                      ))}
                    </div>
                    <div className="h-28 w-full bg-slate-50 border border-slate-200/80 rounded-xl animate-pulse" />
                  </div>
                ) : (
                  <>
                    {/* Filter Bar for Payments & Credit Memos */}
                    <div className="p-3.5 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5 mr-1">
                            <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
                            <span>Filter</span>
                          </span>
                          {(
                            [
                              { id: 'all', label: 'All' },
                              { id: 'payments', label: `Payments (${paymentRecords.length})` },
                              { id: 'credit_memos', label: `Credit Memos (${creditMemoRecords.length})` },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setPayRecordTypeFilter(opt.id)}
                              className={cn(
                                'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap',
                                payRecordTypeFilter === opt.id
                                  ? 'bg-[#095c7b] text-white shadow-2xs'
                                  : 'bg-white text-slate-600 border border-slate-200 hover:text-slate-900'
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {(payInvoiceQuery || payCreditMemoQuery || payDateFrom || payDateTo || payRecordTypeFilter !== 'all') && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayInvoiceQuery('');
                              setPayCreditMemoQuery('');
                              setPayDateFrom('');
                              setPayDateTo('');
                              setPayRecordTypeFilter('all');
                            }}
                            className="text-[11px] font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            <span>Clear all</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-600">Invoice #</Label>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <Input
                              value={payInvoiceQuery}
                              onChange={(e) => setPayInvoiceQuery(e.target.value)}
                              placeholder="Filter by invoice #..."
                              className="h-9 pl-8 pr-7 text-xs bg-white border-slate-200 rounded-xl"
                            />
                            {payInvoiceQuery && (
                              <button
                                type="button"
                                onClick={() => setPayInvoiceQuery('')}
                                aria-label="Clear invoice number filter"
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-600">Credit Memo #</Label>
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <Input
                              value={payCreditMemoQuery}
                              onChange={(e) => setPayCreditMemoQuery(e.target.value)}
                              placeholder="Filter by credit memo #..."
                              className="h-9 pl-8 pr-7 text-xs bg-white border-slate-200 rounded-xl"
                            />
                            {payCreditMemoQuery && (
                              <button
                                type="button"
                                onClick={() => setPayCreditMemoQuery('')}
                                aria-label="Clear credit memo number filter"
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-600">Date From</Label>
                          <DatePicker
                            value={payDateFrom}
                            onChange={(_d, str) => setPayDateFrom(str)}
                            placeholder="DD/MM/YYYY"
                            inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-semibold text-slate-600">Date To</Label>
                          <DatePicker
                            value={payDateTo}
                            onChange={(_d, str) => setPayDateTo(str)}
                            placeholder="DD/MM/YYYY"
                            inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Summary Cards */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80">
                        <div className="text-[11px] font-medium text-emerald-800">Recorded Payments</div>
                        <div className="text-lg font-bold text-emerald-950 tabular-nums mt-0.5">
                          {formatCurrency(
                            filteredPaymentRecords.reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0)
                          )}
                        </div>
                        <div className="text-[10px] text-emerald-700 mt-0.5 tabular-nums">
                          {filteredPaymentRecords.length}
                          {filteredPaymentRecords.length !== paymentRecords.length ? ` of ${paymentRecords.length}` : ''}{' '}
                          payment{filteredPaymentRecords.length !== 1 ? 's' : ''}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200/80">
                        <div className="text-[11px] font-medium text-teal-800">Credit Memos</div>
                        <div className="text-lg font-bold text-teal-950 tabular-nums mt-0.5">
                          {formatCurrency(
                            filteredCreditMemoRecords.reduce((sum, cm) => sum + (Number(cm.amountIncGst) || 0), 0)
                          )}
                        </div>
                        <div className="text-[10px] text-teal-700 mt-0.5 tabular-nums">
                          {filteredCreditMemoRecords.length}
                          {filteredCreditMemoRecords.length !== creditMemoRecords.length ? ` of ${creditMemoRecords.length}` : ''}{' '}
                          credit memo{filteredCreditMemoRecords.length !== 1 ? 's' : ''}
                        </div>
                      </div>
                    </div>

                    {/* Payment Records Table */}
                    {payRecordTypeFilter !== 'credit_memos' && !payCreditMemoQuery.trim() && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                            Payment Records ({filteredPaymentRecords.length})
                          </h4>
                        </div>
                        {filteredPaymentRecords.length === 0 ? (
                          <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center space-y-2">
                            <p className="text-xs text-slate-500">
                              {paymentRecords.length === 0
                                ? 'No customer payment records found for this account.'
                                : 'No payment records match your current filters.'}
                            </p>
                            {paymentRecords.length > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setPayInvoiceQuery('');
                                  setPayDateFrom('');
                                  setPayDateTo('');
                                  setPayRecordTypeFilter('all');
                                }}
                                className="h-7 text-xs rounded-lg cursor-pointer"
                              >
                                Clear filters
                              </Button>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                                    <th className="py-2 px-3">Payment #</th>
                                    <th className="py-2 px-2">Date</th>
                                    <th className="py-2 px-2">Invoice #</th>
                                    <th className="py-2 px-2">Method</th>
                                    <th className="py-2 px-3 text-right">Amount</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(showAllPayments ? filteredPaymentRecords : filteredPaymentRecords.slice(0, 8)).map((p) => (
                                    <tr key={`${p.id}-${p.invoiceDocumentNumber || ''}`} className="hover:bg-slate-50/70">
                                      <td className="py-2 px-3 font-mono font-semibold text-slate-800 tabular-nums">
                                        {p.paymentNumber || p.paymentInternalId || 'Payment'}
                                      </td>
                                      <td className="py-2 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                                        {p.paymentDate || '-'}
                                      </td>
                                      <td className="py-2 px-2 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                        {p.invoiceDocumentNumber || '-'}
                                      </td>
                                      <td className="py-2 px-2 text-slate-600 truncate max-w-[110px]" title={p.paymentMethod || ''}>
                                        {p.paymentMethod || '-'}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                                        {formatCurrency(p.amountPaid)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {filteredPaymentRecords.length > 8 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowAllPayments((prev) => !prev)}
                                className="w-full h-7 text-xs text-[#095c7b] hover:bg-slate-100 cursor-pointer"
                              >
                                {showAllPayments
                                  ? 'Show fewer payments'
                                  : `Show all ${filteredPaymentRecords.length} payments`}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Credit Memo Records Table */}
                    {payRecordTypeFilter !== 'payments' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800">
                            Credit Memo Records ({filteredCreditMemoRecords.length})
                          </h4>
                        </div>
                        {filteredCreditMemoRecords.length === 0 ? (
                          <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center space-y-2">
                            <p className="text-xs text-slate-500">
                              {creditMemoRecords.length === 0
                                ? 'No credit memo records found for this account.'
                                : 'No credit memo records match your current filters.'}
                            </p>
                            {creditMemoRecords.length > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setPayInvoiceQuery('');
                                  setPayCreditMemoQuery('');
                                  setPayDateFrom('');
                                  setPayDateTo('');
                                  setPayRecordTypeFilter('all');
                                }}
                                className="h-7 text-xs rounded-lg cursor-pointer"
                              >
                                Clear filters
                              </Button>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="overflow-x-auto rounded-xl border border-slate-200">
                              <table className="w-full text-left border-collapse text-xs">
                                <thead>
                                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                                    <th className="py-2 px-3">Credit Memo #</th>
                                    <th className="py-2 px-2">Date</th>
                                    <th className="py-2 px-2">Invoice #</th>
                                    <th className="py-2 px-2">Type / Memo</th>
                                    <th className="py-2 px-3 text-right">Amount</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(showAllCreditMemos ? filteredCreditMemoRecords : filteredCreditMemoRecords.slice(0, 8)).map((cm) => (
                                    <tr key={`${cm.id}-${cm.invoiceDocumentNumber || ''}`} className="hover:bg-slate-50/70">
                                      <td className="py-2 px-3 font-mono font-semibold text-slate-800 tabular-nums">
                                        {cm.creditMemoNumber || cm.creditMemoInternalId || 'Credit Memo'}
                                      </td>
                                      <td className="py-2 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                                        {cm.creditDate || '-'}
                                      </td>
                                      <td className="py-2 px-2 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                        {cm.invoiceDocumentNumber || '-'}
                                      </td>
                                      <td className="py-2 px-2 text-slate-600 max-w-[140px] truncate" title={cm.memo || cm.creditType || ''}>
                                        {cm.creditType ? (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 mr-1">
                                            {cm.creditType}
                                          </span>
                                        ) : null}
                                        {cm.memo || (!cm.creditType ? '-' : '')}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono font-semibold text-teal-700 tabular-nums whitespace-nowrap">
                                        -{formatCurrency(cm.amountIncGst)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            {filteredCreditMemoRecords.length > 8 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setShowAllCreditMemos((prev) => !prev)}
                                className="w-full h-7 text-xs text-[#095c7b] hover:bg-slate-100 cursor-pointer"
                              >
                                {showAllCreditMemos
                                  ? 'Show fewer credit memos'
                                  : `Show all ${filteredCreditMemoRecords.length} credit memos`}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* RIGHT COLUMN: FLAT SWISS 4-TAB WORKSPACE (7 COLS) */}
        <div className="xl:col-span-7 bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 shadow-sm">
          <Tabs defaultValue="notes_history" value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="grid grid-cols-4 bg-slate-100 p-1 rounded-2xl border border-slate-200/80 mb-5">
              <TabsTrigger
                value="notes_history"
                className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>History ({timelineItems.length})</span>
              </TabsTrigger>
              <TabsTrigger
                value="call_down"
                className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Phone className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>Log Call</span>
              </TabsTrigger>
              <TabsTrigger
                value="call_history"
                className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Headphones className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>Audio ({callActivities.length})</span>
              </TabsTrigger>
              <TabsTrigger
                value="concessions"
                className="rounded-xl py-2 text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-xs text-slate-600 hover:text-slate-900 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Percent className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>Concessions</span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="call_down" className="mt-0 space-y-5">
              <div className="space-y-4">
                {/* AI Call Analysis Ready Banner */}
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
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-7 text-xs rounded-xl gap-1 shadow-2xs cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Apply to Form
                        </Button>
                        <button
                          type="button"
                          onClick={() => setAiAnalysisResult(null)}
                          className="text-xs text-emerald-800 hover:underline cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-emerald-200/80 text-xs">
                      <div>
                        <span className="text-emerald-700 block font-medium">Outcome:</span>
                        <Badge variant="outline" className={`text-xs mt-0.5 ${getOutcomeBadgeStyle(aiAnalysisResult.outcome)}`}>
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
                      <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-200 text-amber-900 text-xs">
                        <strong>Dispute Flagged ({aiAnalysisResult.disputeType}):</strong> {aiAnalysisResult.disputeSummary}
                      </div>
                    )}
                    <div className="bg-white/80 p-3 rounded-xl border border-emerald-200 text-slate-800 font-mono text-xs whitespace-pre-wrap max-h-40 overflow-y-auto">
                      {aiAnalysisResult.structuredNote}
                    </div>
                  </div>
                )}

                {/* Active Reminders Banner */}
                {(account.nextCallbackDate || account.promiseToPayDate) && (
                  <div className="p-4 rounded-2xl bg-amber-50/90 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    {account.nextCallbackDate && (
                      <div className="flex items-center gap-2 text-amber-900">
                        <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          Next Call Back: <strong className="text-slate-900">{account.nextCallbackDate}</strong>
                        </span>
                      </div>
                    )}
                    {account.promiseToPayDate && (
                      <div className="flex items-center gap-2 text-emerald-900">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          Promised Payment: <strong className="font-mono text-slate-900">{formatCurrency(account.promisedAmount ?? account.totalOverdueBalance)}</strong> on <strong className="text-slate-900">{account.promiseToPayDate}</strong>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Note Fill Chips */}
                <QuickNoteTemplatesSection
                  currentUser={{
                    uid: user?.uid || currentUser?.uid,
                    name: currentUser?.name || userProfile?.displayName || userProfile?.firstName,
                    email: currentUser?.email || user?.email || undefined,
                    role: userProfile?.activeRole || userProfile?.role,
                  }}
                  canManageTags={canManageNoteTags}
                  onSelectTemplate={handleApplyTemplate}
                />

                {/* Log Call Form Card */}
                <div className="p-6 rounded-2xl border border-slate-200/90 bg-slate-50/70 space-y-5 shadow-2xs">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-200/70">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center font-bold">
                        <Phone className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                          Record Call Outcome &amp; Schedule
                        </h3>
                        <p className="text-xs text-slate-400">Log customer communication &amp; next follow-up</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-xs bg-white border-slate-200 font-medium text-slate-600 px-3 py-1 shadow-2xs">
                      Collector: <strong className="text-slate-900 ml-1">{currentUser?.name || 'You'}</strong>
                    </Badge>
                  </div>

                  {selectedContact && (
                    <div className="p-3 bg-sky-50/90 rounded-xl border border-sky-200 text-sky-950 text-xs flex items-center justify-between shadow-2xs">
                      <div className="flex items-center gap-2">
                        <User className="w-4 h-4 text-[#095c7b]" />
                        <span>
                          Spoke with: <strong>{selectedContact.name}</strong>
                          {selectedContact.title && <span className="text-slate-500 font-normal"> ({selectedContact.title})</span>}
                          {selectedContact.isAccountsPayable && <Badge variant="outline" className="ml-1 text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300">AP</Badge>}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedContact(null)}
                        className="text-xs text-sky-700 hover:text-sky-900 underline font-semibold cursor-pointer"
                      >
                        Clear Selection
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <Label className="text-xs font-bold text-slate-700 mb-1.5 block">
                        Call Outcome
                      </Label>
                      <Select value={outcome} onValueChange={(val: any) => setOutcome(val)}>
                        <SelectTrigger className="bg-white text-xs border-slate-200 rounded-xl h-10 w-full shadow-2xs">
                          <SelectValue placeholder="Select outcome" />
                        </SelectTrigger>
                        <SelectContent className="bg-white border-slate-200">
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
                        <Label className="text-xs font-bold text-slate-700 block">
                          Next Call Back Date
                        </Label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(1))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            +1d
                          </button>
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(2))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            +2d
                          </button>
                          <button
                            type="button"
                            onClick={() => setNextCallbackDate(getOffsetDate(7))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:border-[#095c7b] hover:text-[#095c7b] text-xs font-semibold transition-colors cursor-pointer"
                          >
                            +1w
                          </button>
                        </div>
                      </div>
                      <DatePicker
                        value={nextCallbackDate}
                        onChange={(_date, dateStr) => setNextCallbackDate(dateStr)}
                        placeholder="DD/MM/YYYY"
                        inputClassName="bg-white text-xs border-slate-200 rounded-xl h-10 shadow-2xs"
                      />
                    </div>
                  </div>

                  {/* Post-Call Contact Update / Confirmation Prompt */}
                  {postCallContactPrompt !== 'none' && (
                    <div
                      className={cn(
                        'p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3',
                        postCallContactPrompt === 'left_company'
                          ? 'bg-rose-50 border-rose-300 text-rose-950'
                          : 'bg-sky-50 border-sky-200 text-sky-950'
                      )}
                    >
                      <div className="text-xs space-y-0.5">
                        <div className="font-bold">
                          {postCallContactPrompt === 'left_company'
                            ? 'Contact marked outdated — add the new contact now?'
                            : 'Did you verify the customer contact details on this call?'}
                        </div>
                        <p className="opacity-85">
                          {postCallContactPrompt === 'left_company'
                            ? 'Capture the replacement contact name, phone, or email while it is fresh.'
                            : 'Confirming keeps the 30-day contact verification schedule up to date.'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setPostCallContactPrompt('none');
                            handleOpenAddContact(`Add or update contact details for ${account.companyName}.`);
                          }}
                          className="h-8 text-xs font-bold bg-[#095c7b] hover:bg-[#074760] text-white gap-1.5 cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Add / Update Contact</span>
                        </Button>
                        {postCallContactPrompt === 'confirm_due' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isConfirmingContacts}
                            onClick={handleConfirmContactsVerified}
                            className="h-8 text-xs font-bold bg-white border-sky-300 text-sky-900 hover:bg-sky-100 gap-1.5 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Confirm Valid</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setPostCallContactPrompt('none')}
                          className="h-8 text-xs cursor-pointer"
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Promise to Pay Container */}
                  <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span className="text-xs font-bold text-emerald-950 uppercase tracking-wide">
                          Promise to Pay Commitment (Optional)
                        </span>
                      </div>
                      <span className="text-xs text-emerald-700 font-semibold">Secures timeline &amp; halts escalation</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <Label className="text-xs font-semibold text-emerald-900 block">
                            Promise to Pay Date
                          </Label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPromiseToPayDate(getUpcomingFriday())}
                              className="px-2.5 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              This Friday
                            </button>
                            <button
                              type="button"
                              onClick={() => setPromiseToPayDate(getEndOfMonth())}
                              className="px-2.5 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              Month End
                            </button>
                          </div>
                        </div>
                        <DatePicker
                          value={promiseToPayDate}
                          onChange={(_date, dateStr) => setPromiseToPayDate(dateStr)}
                          placeholder="DD/MM/YYYY"
                          inputClassName="bg-white text-xs border-emerald-300 focus-visible:ring-emerald-500 rounded-xl h-10 shadow-2xs"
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
                            className="px-2.5 py-0.5 rounded-md bg-white/90 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold transition-colors cursor-pointer"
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
                          className="bg-white text-xs border-emerald-300 focus-visible:ring-emerald-500 font-mono rounded-xl h-10 shadow-2xs"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Notes Textarea with Polish with AI */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <Label className="text-xs font-bold text-slate-700 block">
                        Call Notes &amp; Conversation Details
                      </Label>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleAnalyzeWithAI('rough_notes')}
                        disabled={isAnalyzingAI || !noteText.trim()}
                        className="h-8 text-xs font-bold text-[#095c7b] border-[#095c7b]/30 bg-[#095c7b]/5 hover:bg-[#095c7b]/10 rounded-xl gap-1.5 transition-all shadow-2xs cursor-pointer"
                        title="Transforms rough bullet points or shorthand into a structured credit audit note with auto-detected outcome and dates"
                      >
                        {isAnalyzingAI ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#095c7b]" />
                            <span>Polishing...</span>
                          </>
                        ) : (
                          <>
                            <Wand2 className="w-3.5 h-3.5 text-[#095c7b]" />
                            <span>Polish with AI</span>
                          </>
                        )}
                      </Button>
                    </div>
                    <Textarea
                      rows={5}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="e.g. Spoke to Jane in accounts. Confirmed invoice received. Scheduled EFT payment for Friday... (Or type rough bullet points and click 'Polish with AI')"
                      className="bg-white text-xs border-slate-200 focus-visible:ring-[#095c7b] rounded-2xl resize-y p-3.5 shadow-2xs leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap justify-end items-center gap-3 pt-1">
                    <Button
                      type="button"
                      onClick={handleSaveNote}
                      disabled={isSavingNote || !noteText.trim()}
                      className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 py-2 h-9 gap-2 shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                    >
                      {isSavingNote ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Saving Call Log...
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
              </div>
            </TabsContent>

            {/* TAB 2: CALL HISTORY & AUDIO PLAYBACK */}
            <TabsContent value="call_history" className="space-y-4">
              <div className="p-4 bg-slate-50/80 border border-slate-200/90 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 flex items-center gap-2 uppercase tracking-wider">
                    <Headphones className="w-4 h-4 text-[#095c7b]" />
                    Telephony Calls &amp; Audio Recordings
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Telcode and Dialpad calls with audio recordings, speech-to-text transcripts, and AI extraction.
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
                <div className="p-10 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500 space-y-3">
                  <Phone className="w-10 h-10 text-slate-300 mx-auto" />
                  <div>
                    <p className="font-bold text-slate-700 text-sm">No telephony calls recorded yet</p>
                    <p className="text-slate-400 mt-1">
                      Click &quot;Call Main&quot; or dial any contact in the left pane to place a call via Telcode or Dialpad.
                    </p>
                  </div>
                  {(resolvedPhone || account.phone) && (
                    <Button
                      type="button"
                      onClick={() => handleInitiateCall(resolvedPhone || account.phone)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl h-9 px-4 gap-2 cursor-pointer shadow-xs"
                    >
                      <Phone className="w-4 h-4" />
                      Call {resolvedPhone || account.phone} Now
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {/* Call Logs Filter Bar */}
                  <div className="p-3 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                        <Filter className="w-3.5 h-3.5 text-[#095c7b]" />
                        <span>Filter Call Logs</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500 tabular-nums">
                          Showing <strong className="text-slate-700">{filteredCallActivities.length}</strong> of {callActivities.length}
                        </span>
                        {(callAuthorFilter !== 'all' || callDateFrom || callDateTo) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCallAuthorFilter('all');
                              setCallDateFrom('');
                              setCallDateTo('');
                              setCallPage(1);
                            }}
                            className="text-[11px] font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[11px] font-semibold text-slate-600">Agent / Person</Label>
                        <Select
                          value={callAuthorFilter}
                          onValueChange={(val) => {
                            setCallAuthorFilter(val);
                            setCallPage(1);
                          }}
                        >
                          <SelectTrigger className="h-9 text-xs bg-white border-slate-200 rounded-xl">
                            <SelectValue placeholder="All Agents" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">All Agents ({callActivities.length})</SelectItem>
                            {callAuthorOptions.map((author) => (
                              <SelectItem key={author} value={author}>
                                {author}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] font-semibold text-slate-600">Date From</Label>
                        <DatePicker
                          value={callDateFrom}
                          onChange={(_d, str) => {
                            setCallDateFrom(str);
                            setCallPage(1);
                          }}
                          placeholder="DD/MM/YYYY"
                          inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px] font-semibold text-slate-600">Date To</Label>
                        <DatePicker
                          value={callDateTo}
                          onChange={(_d, str) => {
                            setCallDateTo(str);
                            setCallPage(1);
                          }}
                          placeholder="DD/MM/YYYY"
                          inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                        />
                      </div>
                    </div>
                  </div>

                  {filteredCallActivities.length === 0 ? (
                    <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center space-y-2">
                      <p className="text-xs font-medium text-slate-600">
                        No call logs match your current filters.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCallAuthorFilter('all');
                          setCallDateFrom('');
                          setCallDateTo('');
                          setCallPage(1);
                        }}
                        className="h-7 text-xs rounded-lg cursor-pointer"
                      >
                        Clear filters
                      </Button>
                    </div>
                  ) : (
                    <>
                      {paginatedCallActivities.map((call) => {
                    const hasTranscript = Boolean(call.callId && transcriptsMap[String(call.callId)]);
                    const transcriptDoc = call.callId ? transcriptsMap[String(call.callId)] : null;
                    const isFetchingThis = fetchingTranscriptId === call.callId;

                    return (
                      <div
                        key={call.id}
                        className="p-5 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition-all shadow-2xs space-y-3 text-xs"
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
                                {call.telephonyProvider === 'dialpad' ? 'Dialpad' : call.telephonyProvider === 'telcode' ? 'Telcode' : 'Call'}
                              </Badge>
                            )}
                            <span className="text-xs text-slate-500 font-medium">
                              {call.date ? new Date(call.date).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' }) : 'Unknown date'}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {call.duration && (
                              <span className="font-mono text-xs bg-slate-100 text-slate-700 font-bold px-2.5 py-0.5 rounded-lg border border-slate-200">
                                {call.duration}
                              </span>
                            )}
                            <span className="text-xs text-slate-400">
                              Agent: <strong className="text-slate-700">{call.author || 'You'}</strong>
                            </span>
                          </div>
                        </div>

                        {call.notes && (
                          <p className="text-slate-600 text-xs bg-slate-50 p-3 rounded-xl border border-slate-100 leading-relaxed">
                            {call.notes}
                          </p>
                        )}

                        {/* Audio Player & AI Recording Actions if recording URL exists */}
                        {call.recordingUrl ? (
                          <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/90 flex flex-col gap-2">
                            <CallRecordingActions
                              callId={call.callId}
                              recordingUrl={call.recordingUrl}
                              objectId={(call as any).eightByEightRecordingObjectId}
                              region={(call as any).eightByEightStorageRegion}
                              recordId={call.crmRecordId || call.leadId}
                              collectionType={call.entityCollection === 'companies' ? 'companies' : call.entityCollection === 'leads' ? 'leads' : undefined}
                              author={call.author}
                              callDate={call.date}
                            />
                          </div>
                        ) : (
                          call.callId && (
                            <div className="text-xs text-slate-400 italic flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              <span>Audio recording synchronizing from telephony provider...</span>
                            </div>
                          )
                        )}

                        {/* Transcripts and AI Extraction Actions */}
                        <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {hasTranscript ? (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-semibold bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                Transcript Available
                              </span>
                            ) : call.callId && resolveActivityCallProvider(call) !== '8x8' ? (
                              <span className="text-xs text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200 font-medium">
                                Transcript processing or ready to fetch
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 italic">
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
                                  className="h-8 text-xs rounded-xl bg-white border-slate-200 text-slate-700 hover:text-[#095c7b] gap-1.5 shadow-2xs cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>View Transcript</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => {
                                    handleAnalyzeWithAI('transcript', transcriptDoc.content);
                                  }}
                                  className="h-8 text-xs rounded-xl bg-[#095c7b] hover:bg-[#074760] text-white font-bold gap-1.5 shadow-2xs cursor-pointer"
                                >
                                  <Sparkles className="w-3.5 h-3.5 text-[#eaf143]" />
                                  <span>⚡ Analyze with AI</span>
                                </Button>
                              </>
                            ) : call.callId && resolveActivityCallProvider(call) !== '8x8' ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isFetchingThis}
                                onClick={() => handleFetchTranscript(call.callId)}
                                className="h-8 text-xs rounded-xl bg-white border-slate-200 text-[#095c7b] font-bold hover:bg-slate-50 gap-1.5 shadow-2xs cursor-pointer"
                              >
                                {isFetchingThis ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#095c7b]" />
                                    <span>Checking Telcode/Dialpad...</span>
                                  </>
                                ) : (
                                  <>
                                    <RefreshCw className="w-3.5 h-3.5 text-[#095c7b]" />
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

                      {/* Call Logs Pagination */}
                      {totalCallPages > 1 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                          <span className="text-slate-500 tabular-nums">
                            Showing{' '}
                            <strong className="text-slate-700">
                              {(safeCallPage - 1) * CALL_PAGE_SIZE + 1}–
                              {Math.min(safeCallPage * CALL_PAGE_SIZE, filteredCallActivities.length)}
                            </strong>{' '}
                            of <strong className="text-slate-700">{filteredCallActivities.length}</strong> calls
                          </span>
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={safeCallPage <= 1}
                              onClick={() => setCallPage((p) => Math.max(1, p - 1))}
                              className="h-8 px-2.5 rounded-xl text-xs bg-white border-slate-200 focus-visible:ring-2 focus-visible:ring-[#095c7b] cursor-pointer"
                            >
                              <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
                              Prev
                            </Button>
                            <span className="px-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                              Page {safeCallPage} of {totalCallPages}
                            </span>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={safeCallPage >= totalCallPages}
                              onClick={() => setCallPage((p) => Math.min(totalCallPages, p + 1))}
                              className="h-8 px-2.5 rounded-xl text-xs bg-white border-slate-200 focus-visible:ring-2 focus-visible:ring-[#095c7b] cursor-pointer"
                            >
                              Next
                              <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </TabsContent>

            {/* TAB 3: NOTES & AUDIT HISTORY TIMELINE */}
            <TabsContent value="notes_history" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#095c7b]" />
                    Customer Notes &amp; Activity History
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Unified log of debt collection notes, customer record notes, and account activities
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
                    <button
                      type="button"
                      onClick={() => setHistoryGroupBy('date')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                        historyGroupBy === 'date'
                          ? 'bg-white text-[#095c7b] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      Date &amp; Time
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryGroupBy('user')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                        historyGroupBy === 'user'
                          ? 'bg-white text-[#095c7b] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      By User
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryGroupBy('customer')}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-1',
                        historyGroupBy === 'customer'
                          ? 'bg-white text-[#095c7b] shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      <span>By Customer</span>
                      {linkedAccounts.length > 1 && (
                        <span className="text-[10px] px-1.5 rounded-md bg-[#095c7b]/10 text-[#095c7b] font-bold tabular-nums">
                          {linkedAccounts.length}
                        </span>
                      )}
                    </button>
                  </div>
                  <span className="text-xs px-2.5 py-1 rounded-xl bg-slate-100 text-slate-700 font-bold border border-slate-200 tabular-nums">
                    {filteredTimeline.length}
                  </span>
                </div>
              </div>

              {/* Linked Parent / Sub-Account Family Banner */}
              {linkedAccounts.length > 1 && (
                <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/90 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-slate-700">
                    <Building className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                    <span>
                      Linked Account Family: <strong className="text-slate-900">{linkedAccounts.length} accounts</strong>{' '}
                      (Parent &amp; Sub-Accounts included)
                    </span>
                  </div>
                  {isLoadingLinkedNotes ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[#095c7b] font-medium">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Syncing linked account notes...
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setHistoryGroupBy('customer')}
                      className="text-[11px] font-bold text-[#095c7b] hover:underline cursor-pointer"
                    >
                      Group by Customer Name
                    </button>
                  )}
                </div>
              )}

              {/* Source, Person & Date Filter Panel */}
              <div className="p-3 rounded-2xl bg-slate-50/90 border border-slate-200/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'All Records' },
                        { id: 'debt_note', label: 'Debt Notes' },
                        { id: 'company_note', label: 'Customer Notes' },
                        { id: 'activity', label: 'Activities' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setHistorySourceFilter(f.id);
                          setHistoryPage(1);
                        }}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                          historySourceFilter === f.id
                            ? 'bg-[#095c7b] text-white border-[#095c7b]'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  {(historySourceFilter !== 'all' || historyAuthorFilter !== 'all' || historyDateFrom || historyDateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setHistorySourceFilter('all');
                        setHistoryAuthorFilter('all');
                        setHistoryDateFrom('');
                        setHistoryDateTo('');
                        setHistoryPage(1);
                      }}
                      className="text-[11px] font-semibold text-[#095c7b] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear filters</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-slate-600">Added By</Label>
                    <Select
                      value={historyAuthorFilter}
                      onValueChange={(val) => {
                        setHistoryAuthorFilter(val);
                        setHistoryPage(1);
                      }}
                    >
                      <SelectTrigger className="h-9 text-xs bg-white border-slate-200 rounded-xl">
                        <SelectValue placeholder="All People" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All People ({timelineItems.length})</SelectItem>
                        {historyAuthorOptions.map((author) => (
                          <SelectItem key={author} value={author}>
                            {author}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-slate-600">Date From</Label>
                    <DatePicker
                      value={historyDateFrom}
                      onChange={(_d, str) => {
                        setHistoryDateFrom(str);
                        setHistoryPage(1);
                      }}
                      placeholder="DD/MM/YYYY"
                      inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-slate-600">Date To</Label>
                    <DatePicker
                      value={historyDateTo}
                      onChange={(_d, str) => {
                        setHistoryDateTo(str);
                        setHistoryPage(1);
                      }}
                      placeholder="DD/MM/YYYY"
                      inputClassName="bg-white text-xs border-slate-200 rounded-xl h-9 shadow-2xs"
                    />
                  </div>
                </div>
              </div>

              {isLoadingNotes ? (
                <div className="space-y-3 py-2" aria-busy="true" aria-label="Loading customer history">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 animate-pulse space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="h-4 w-28 bg-slate-200 rounded-md" />
                        <div className="h-3 w-16 bg-slate-200 rounded-md" />
                      </div>
                      <div className="h-3.5 w-full bg-slate-200 rounded-md" />
                      <div className="h-3.5 w-2/3 bg-slate-200 rounded-md" />
                    </div>
                  ))}
                </div>
              ) : filteredTimeline.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                  {account.lastNoteSnippet ? (
                    <div className="text-left bg-slate-50 p-4 rounded-xl border border-slate-200 text-slate-700">
                      <div className="text-xs font-bold text-slate-500 mb-1">
                        Latest Recorded Log:
                      </div>
                      <div className="leading-relaxed">{account.lastNoteSnippet}</div>
                      {account.lastContactOutcome && (
                        <Badge variant="outline" className="mt-2 text-xs">
                          {account.lastContactOutcome}
                        </Badge>
                      )}
                    </div>
                  ) : (
                    'No notes or activities recorded for this filter. Log a call attempt in the "Log Call & Notes" tab.'
                  )}
                </div>
              ) : historyGroupBy === 'date' ? (
                <div className="space-y-5">
                  {visibleDateGroups.map((group) => (
                    <div key={group.dateKey} className="space-y-2.5">
                      <div className="sticky top-0 z-10 flex items-center justify-between bg-slate-50/95 backdrop-blur-xs px-3 py-1.5 rounded-xl border border-slate-200/80">
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-[#095c7b]" />
                          {group.dateLabel}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                          {group.items.length} item{group.items.length !== 1 ? 's' : ''}
                        </span>
                      </div>

                      <div className="relative pl-6 space-y-3 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                        {group.items.map((item) => {
                          const sourceBadge =
                            item.source === 'debt_note'
                              ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25'
                              : item.source === 'company_note'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200';
                          const sourceLabel =
                            item.source === 'debt_note'
                              ? 'Debt Note'
                              : item.source === 'company_note'
                                ? 'Customer Note'
                                : item.activityType
                                  ? `Activity: ${item.activityType}`
                                  : 'Activity';
                          const isOtherLinkedEntity = item.companyId && item.companyId !== account.companyId;

                          return (
                            <div
                              key={item.id}
                              className="relative p-4 rounded-2xl border border-slate-200 bg-white shadow-2xs text-xs space-y-2 hover:border-slate-300 transition-colors"
                            >
                              <span className="absolute -left-[27px] top-4 w-3 h-3 rounded-full bg-[#095c7b] ring-4 ring-white" />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant="outline" className={cn('text-[10px] font-bold', sourceBadge)}>
                                    {sourceLabel}
                                  </Badge>
                                  {isOtherLinkedEntity && item.companyName && (
                                    <Badge variant="outline" className="text-[10px] font-semibold bg-emerald-50 text-emerald-800 border-emerald-200">
                                      {item.accountRole === 'parent' ? 'Parent: ' : 'Sub: '}
                                      {item.companyName}
                                    </Badge>
                                  )}
                                  {item.outcome && (
                                    <Badge variant="outline" className={`text-[11px] font-bold ${getOutcomeBadgeStyle(item.outcome as DebtCallOutcome)}`}>
                                      {item.outcome}
                                    </Badge>
                                  )}
                                  {item.title && !item.outcome && (
                                    <span className="text-xs font-semibold text-slate-700">{item.title}</span>
                                  )}
                                </div>
                                <span className="text-xs text-slate-500 font-medium tabular-nums">
                                  {new Date(item.createdAt).toLocaleTimeString('en-AU', {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="text-slate-800 whitespace-pre-wrap leading-relaxed text-xs">
                                {item.content}
                              </p>
                              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                                <span>
                                  Created by: <strong className="text-slate-800">{item.authorName}</strong>
                                </span>
                                {item.promiseToPayDate && (
                                  <span className="text-emerald-800 font-bold font-mono bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200 tabular-nums">
                                    Promise: {item.promiseToPayDate} ({formatCurrency(item.promisedAmount ?? 0)})
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {/* History Pagination */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                    <span className="text-slate-500 tabular-nums">
                      Showing{' '}
                      <strong className="text-slate-700">
                        {(safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–
                        {Math.min(safeHistoryPage * HISTORY_PAGE_SIZE, filteredTimeline.length)}
                      </strong>{' '}
                      of <strong className="text-slate-700">{filteredTimeline.length}</strong> records
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      {safeHistoryPage >= totalHistoryPages && hasMoreHistory && historyLimit < 200 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={handleLoadOlderHistory}
                          className="h-8 px-2.5 rounded-xl text-xs font-semibold text-[#095c7b] hover:bg-slate-100 cursor-pointer"
                        >
                          Load older
                        </Button>
                      )}
                      {totalHistoryPages > 1 && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={safeHistoryPage <= 1}
                            onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                            className="h-8 px-2.5 rounded-xl text-xs bg-white border-slate-200 focus-visible:ring-2 focus-visible:ring-[#095c7b] cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
                            Prev
                          </Button>
                          <span className="px-2 text-[11px] font-semibold text-slate-600 tabular-nums">
                            Page {safeHistoryPage} of {totalHistoryPages}
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={safeHistoryPage >= totalHistoryPages}
                            onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                            className="h-8 px-2.5 rounded-xl text-xs bg-white border-slate-200 focus-visible:ring-2 focus-visible:ring-[#095c7b] cursor-pointer"
                          >
                            Next
                            <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : historyGroupBy === 'user' ? (
                /* GROUPED BY USER */
                <div className="space-y-4">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#095c7b]" />
                        Select User Group ({groupedTimelineByUser.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setUserGroupSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] hover:underline cursor-pointer"
                      >
                        <ArrowUpDown className="w-3 h-3" />
                        <span>{userGroupSortDir === 'desc' ? 'Newest First' : 'Oldest First'}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {groupedTimelineByUser.map((ug) => {
                        const isSelected = activeUserGroup?.authorName === ug.authorName;
                        return (
                          <button
                            key={ug.authorName}
                            type="button"
                            onClick={() => setSelectedUserGroup(ug.authorName)}
                            className={cn(
                              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer',
                              isSelected
                                ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            )}
                          >
                            <User className="w-3 h-3" />
                            <span>{ug.authorName}</span>
                            <span
                              className={cn(
                                'text-[10px] px-1.5 py-0.2 rounded-md font-bold tabular-nums',
                                isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                              )}
                            >
                              {ug.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {activeUserGroup && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between px-1 text-xs text-slate-500">
                        <span>
                          Showing <strong className="text-slate-900">{activeUserGroup.items.length}</strong> record(s) by{' '}
                          <strong className="text-slate-900">{activeUserGroup.authorName}</strong>
                        </span>
                        <span>Sorted by Date &amp; Time ({userGroupSortDir === 'desc' ? 'Newest first' : 'Oldest first'})</span>
                      </div>
                      <div className="relative pl-6 space-y-3 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                        {activeUserGroup.items.slice(0, visibleHistoryCount).map((item) => {
                          const sourceBadge =
                            item.source === 'debt_note'
                              ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25'
                              : item.source === 'company_note'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200';
                          const sourceLabel =
                            item.source === 'debt_note'
                              ? 'Debt Note'
                              : item.source === 'company_note'
                                ? 'Customer Note'
                                : item.activityType
                                  ? `Activity: ${item.activityType}`
                                  : 'Activity';
                          const isOtherLinkedEntity = item.companyId && item.companyId !== account.companyId;

                          return (
                            <div
                              key={item.id}
                              className="relative p-4 rounded-2xl border border-slate-200 bg-white shadow-2xs text-xs space-y-2 hover:border-slate-300 transition-colors"
                            >
                              <span className="absolute -left-[27px] top-4 w-3 h-3 rounded-full bg-[#095c7b] ring-4 ring-white" />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant="outline" className={cn('text-[10px] font-bold', sourceBadge)}>
                                    {sourceLabel}
                                  </Badge>
                                  {isOtherLinkedEntity && item.companyName && (
                                    <Badge variant="outline" className="text-[10px] font-semibold bg-emerald-50 text-emerald-800 border-emerald-200">
                                      {item.accountRole === 'parent' ? 'Parent: ' : 'Sub: '}
                                      {item.companyName}
                                    </Badge>
                                  )}
                                  {item.outcome && (
                                    <Badge variant="outline" className={`text-[11px] font-bold ${getOutcomeBadgeStyle(item.outcome as DebtCallOutcome)}`}>
                                      {item.outcome}
                                    </Badge>
                                  )}
                                  {item.title && !item.outcome && (
                                    <span className="text-xs font-semibold text-slate-700">{item.title}</span>
                                  )}
                                </div>
                                <span className="text-xs text-slate-500 font-medium tabular-nums">
                                  {new Date(item.createdAt).toLocaleString('en-AU', {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  })}
                                </span>
                              </div>
                              <p className="text-slate-800 whitespace-pre-wrap leading-relaxed text-xs">
                                {item.content}
                              </p>
                              {item.promiseToPayDate && (
                                <div className="pt-2 border-t border-slate-100 flex items-center justify-end">
                                  <span className="text-emerald-800 font-bold font-mono bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200 tabular-nums">
                                    Promise: {item.promiseToPayDate} ({formatCurrency(item.promisedAmount ?? 0)})
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {activeUserGroup.items.length > visibleHistoryCount && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const next = visibleHistoryCount + 25;
                            setVisibleHistoryCount(next);
                            if (next >= activeUserGroup.items.length) {
                              handleLoadOlderHistory();
                            }
                          }}
                          className="w-full h-9 rounded-xl text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-slate-50 cursor-pointer"
                        >
                          Show More ({activeUserGroup.items.length - visibleHistoryCount} remaining)
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* GROUPED BY CUSTOMER NAME (Parent & Sub-Accounts) */
                <div className="space-y-4">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <Building className="w-3.5 h-3.5 text-[#095c7b]" />
                        Customer Accounts ({groupedTimelineByCustomer.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setCustomerGroupSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] hover:underline cursor-pointer"
                      >
                        <ArrowUpDown className="w-3 h-3" />
                        <span>{customerGroupSortDir === 'desc' ? 'Newest First' : 'Oldest First'}</span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {groupedTimelineByCustomer.map((cg) => {
                        const isSelected = activeCustomerGroup?.companyId === cg.companyId;
                        const roleTag =
                          cg.role === 'parent'
                            ? 'Parent'
                            : cg.role === 'current'
                              ? 'Current'
                              : 'Sub-Account';
                        return (
                          <button
                            key={cg.companyId}
                            type="button"
                            onClick={() => setSelectedCustomerGroup(cg.companyId)}
                            className={cn(
                              'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer',
                              isSelected
                                ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                            )}
                          >
                            <span
                              className={cn(
                                'text-[10px] px-1.5 py-0.2 rounded font-bold uppercase',
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : cg.role === 'parent'
                                    ? 'bg-amber-100 text-amber-800'
                                    : cg.role === 'current'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-600'
                              )}
                            >
                              {roleTag}
                            </span>
                            <span className="truncate max-w-[180px]">{cg.companyName}</span>
                            <span
                              className={cn(
                                'text-[10px] px-1.5 py-0.2 rounded-md font-bold tabular-nums',
                                isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                              )}
                            >
                              {cg.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {activeCustomerGroup && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
                        <span>
                          Showing <strong className="text-slate-900">{activeCustomerGroup.items.length}</strong> record(s) for{' '}
                          <strong className="text-slate-900">{activeCustomerGroup.companyName}</strong>
                        </span>
                        <a
                          href={`/companies/${encodeURIComponent(activeCustomerGroup.companyId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#095c7b] font-semibold hover:underline"
                        >
                          <span>Open Profile</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>

                      {activeCustomerGroup.items.length === 0 ? (
                        <div className="p-6 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                          No notes or activities recorded for {activeCustomerGroup.companyName}.
                        </div>
                      ) : (
                        <div className="relative pl-6 space-y-3 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                          {activeCustomerGroup.items.slice(0, visibleHistoryCount).map((item) => {
                            const sourceBadge =
                              item.source === 'debt_note'
                                ? 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25'
                                : item.source === 'company_note'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-slate-100 text-slate-700 border-slate-200';
                            const sourceLabel =
                              item.source === 'debt_note'
                                ? 'Debt Note'
                                : item.source === 'company_note'
                                  ? 'Customer Note'
                                  : item.activityType
                                    ? `Activity: ${item.activityType}`
                                    : 'Activity';

                            return (
                              <div
                                key={item.id}
                                className="relative p-4 rounded-2xl border border-slate-200 bg-white shadow-2xs text-xs space-y-2 hover:border-slate-300 transition-colors"
                              >
                                <span className="absolute -left-[27px] top-4 w-3 h-3 rounded-full bg-[#095c7b] ring-4 ring-white" />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge variant="outline" className={cn('text-[10px] font-bold', sourceBadge)}>
                                      {sourceLabel}
                                    </Badge>
                                    {item.outcome && (
                                      <Badge variant="outline" className={`text-[11px] font-bold ${getOutcomeBadgeStyle(item.outcome as DebtCallOutcome)}`}>
                                        {item.outcome}
                                      </Badge>
                                    )}
                                    {item.title && !item.outcome && (
                                      <span className="text-xs font-semibold text-slate-700">{item.title}</span>
                                    )}
                                  </div>
                                  <span className="text-xs text-slate-500 font-medium tabular-nums">
                                    {new Date(item.createdAt).toLocaleString('en-AU', {
                                      dateStyle: 'medium',
                                      timeStyle: 'short',
                                    })}
                                  </span>
                                </div>
                                <p className="text-slate-800 whitespace-pre-wrap leading-relaxed text-xs">
                                  {item.content}
                                </p>
                                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                                  <span>
                                    Created by: <strong className="text-slate-800">{item.authorName}</strong>
                                  </span>
                                  {item.promiseToPayDate && (
                                    <span className="text-emerald-800 font-bold font-mono bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200 tabular-nums">
                                      Promise: {item.promiseToPayDate} ({formatCurrency(item.promisedAmount ?? 0)})
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {activeCustomerGroup.items.length > visibleHistoryCount && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const next = visibleHistoryCount + 25;
                            setVisibleHistoryCount(next);
                            if (next >= activeCustomerGroup.items.length) {
                              handleLoadOlderHistory();
                            }
                          }}
                          className="w-full h-9 rounded-xl text-xs font-semibold text-[#095c7b] border-slate-200 hover:bg-slate-50 cursor-pointer"
                        >
                          Show More ({activeCustomerGroup.items.length - visibleHistoryCount} remaining)
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </TabsContent>

            {/* TAB 4: RATES & CONCESSIONS (Flat Swiss Layout) */}
            <TabsContent value="concessions" className="mt-0 space-y-5">
              <div className="pb-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <DollarSign className="w-4 h-4 text-[#095c7b]" />
                    <span>Account Admin Fee Concession</span>
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Waiving notifies <strong>mailplusit@mailplus.com.au</strong>. Fuel surcharge changes flow via Accounts Enquiry.
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-xs font-bold',
                    adminFeeWaivedDraft
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  )}
                >
                  {adminFeeWaivedDraft ? 'Waived (Not Applicable)' : 'Active / Charged'}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="text-xs text-slate-600">
                  {adminFeeWaivedDraft
                    ? 'Customer will not be billed future account admin fees.'
                    : 'Customer is currently billed standard account admin fees.'}
                </div>
                <Button
                  type="button"
                  variant={adminFeeWaivedDraft ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setAdminFeeWaivedDraft(!adminFeeWaivedDraft)}
                  className={cn(
                    'text-xs rounded-xl h-9 px-4 cursor-pointer',
                    adminFeeWaivedDraft
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold'
                      : 'bg-white text-slate-700 border-slate-200'
                  )}
                >
                  {adminFeeWaivedDraft ? 'Admin Fee Waived' : 'Waive Admin Fee'}
                </Button>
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
                  className="bg-white text-xs border-slate-200 rounded-xl h-10 shadow-2xs"
                />
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  onClick={handleSavePricing}
                  disabled={isSavingPricing}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold rounded-xl px-5 py-2 h-9 gap-2 shadow-xs cursor-pointer"
                >
                  {isSavingPricing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Saving Concessions...
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      Save Concessions
                    </>
                  )}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>

      </div>

      {/* Escalation to Sarah Hart Modal */}
      <DebtCancellationDialog
        open={showCancelModal}
        onOpenChange={setShowCancelModal}
        account={account}
        onSuccess={() => {
          onUpdated();
          onClose();
        }}
        currentUser={currentUser}
      />

      {/* RTA (ShipMate) Deactivate / Reactivate Modal */}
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

      {account && (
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
      )}

      {account && (
        <DebtContactDialog
          open={isContactDialogOpen}
          onOpenChange={setIsContactDialogOpen}
          companyId={account.companyId}
          companyName={account.companyName}
          initialContact={editingContact}
          promptSubtitle={contactDialogSubtitle}
          currentUser={currentUser}
          onSaved={(updatedContacts, verifiedAt) => {
            setContacts(updatedContacts);
            setContactVerificationMeta({
              contactsLastVerifiedAt: verifiedAt,
              contactVerificationStatus: 'verified',
              contactNeedsUpdateReason: null,
            });
            setPostCallContactPrompt('none');
            onUpdated();
            fetchNotes(account.companyId);
          }}
        />
      )}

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
                onAnalysisComplete={() => { }}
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
    </div>
  );
}
