'use client';
import { authFetch } from '@/lib/auth-fetch';

import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { ManageEnquiryTypesDialog } from './manage-enquiry-types-dialog';
import {
  EmailAttachmentsInput,
  EmailAttachmentItem,
} from './email-attachments-input';
import { ProofAttachmentsInput } from './proof-attachments-input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { canManageAccountsEnquiryTypes } from '@/lib/lead-permissions';
import { getAllFranchisees } from '@/services/firebase';
import {
  AccountsEnquiry,
  AccountsEnquiryChannel,
  AccountsEnquiryProofAttachment,
  AccountsEnquiryStatus,
  AccountsEnquiryType,
  AccountsEnquiryTypeConfig,
  MultiCustomerRole,
  QueriedInvoiceLineItem,
  QueriedLineItemIssueType,
  StraightToSarahReason,
} from '@/lib/accounts-enquiry-types';
import {
  compileEnquiryEmailContent,
  DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
  DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
  ENQUIRY_TYPE_LABELS,
  estimateMonthlyConcessionDollars,
  evaluateParallelTracks,
  evaluateStraightToSarah,
  formatMultiCustomerLabel,
  getEnquiryTypeLabel,
  getEnquiryTypes,
  getStatusMetadata,
  STRAIGHT_TO_SARAH_LABELS,
  wrapEnquiryEmailHtmlForPreview,
} from '@/lib/accounts-enquiry-helper';
import { getDefaultEmailSubject } from '@/lib/accounts-enquiry-email';
import { cn } from '@/lib/utils';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  DollarSign,
  FileText,
  Loader2,
  Mail,
  Network,
  Phone,
  Plus,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

export interface PreselectedEnquiryCustomer {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  franchisee?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  monthlySpend?: number;
  currentFuelSurchargeRate?: number;
  isMultiCustomer?: boolean;
  multiCustomerRole?: MultiCustomerRole;
  parentCompanyName?: string;
}

interface LogEnquiryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedCustomer?: PreselectedEnquiryCustomer | null;
  source?: 'accounts_dashboard' | 'customer_profile' | 'debt_management';
  onCreated?: (enquiry: AccountsEnquiry) => void;
}

type ImmediateAction =
  | 'log_only'
  | 'send_standard'
  | 'resolved_full_rate'
  | 'send_offer'
  | 'apply_new_offer'
  | 'escalate_sarah';

type EmailTemplateOption = string;

interface CampaignEmailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
}

type ComposeMode = 'send_email' | 'apply_offer';

interface CompanyContactOption {
  id?: string;
  email: string;
  name?: string;
  phone?: string;
  role?: string;
  isPrimary?: boolean;
}

interface OpenInvoiceLineItem {
  lineIndex: number;
  itemId?: string;
  service: string;
  itemDetails?: string;
  qty: number;
  rate: number;
  totalAmount: number;
}

interface OpenInvoiceOption {
  id: string;
  invoiceNumber: string;
  total: number;
  balance: number;
  status: string;
  invoiceDate?: string;
  dueDate?: string;
  lineItems?: OpenInvoiceLineItem[];
}

interface CustomerContextOpenEnquiry {
  id: string;
  companyName: string;
  invoiceNumber?: string;
  enquiryType: AccountsEnquiryType;
  enquiryTypes?: AccountsEnquiryType[];
  status: AccountsEnquiryStatus;
  owner: string;
  summary: string;
  createdAt: string;
  isMultiCustomer?: boolean;
  multiCustomerRole?: MultiCustomerRole;
  parentCompanyName?: string;
}

interface CustomerContextSummary {
  isMultiCustomer: boolean;
  multiCustomerRole?: MultiCustomerRole;
  parentCompanyId?: string;
  parentCompanyName?: string;
  accountType?: string;
  childCount?: number;
  openEnquiries: CustomerContextOpenEnquiry[];
}

interface FieldErrors {
  companyName?: string;
  contactEmail?: string;
  invoiceNumber?: string;
  summary?: string;
  toRecipients?: string;
  newToEmail?: string;
  newCcEmail?: string;
}

const EXPLICIT_SARAH_REASONS: Array<{ id: StraightToSarahReason; label: string }> = [
  { id: 'request_cancellation', label: STRAIGHT_TO_SARAH_LABELS.request_cancellation },
  { id: 'request_service_change', label: STRAIGHT_TO_SARAH_LABELS.request_service_change },
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LogEnquiryDialog({
  open,
  onOpenChange,
  preselectedCustomer,
  source = 'accounts_dashboard',
  onCreated,
}: LogEnquiryDialogProps) {
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const canManageTypes = canManageAccountsEnquiryTypes(userProfile, isSuperAdmin);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const companyInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const invoiceInputRef = useRef<HTMLInputElement>(null);
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'details' | 'compose_email' | 'escalate_cs'>('details');
  const [composeMode, setComposeMode] = useState<ComposeMode>('send_email');
  const [sendCustomerEmail, setSendCustomerEmail] = useState(true);
  const [csRequestChoice, setCsRequestChoice] = useState<
    'request_cancellation' | 'request_service_change'
  >('request_cancellation');
  const [escalationNotes, setEscalationNotes] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [leadId, setLeadId] = useState<string | undefined>();
  const [netsuiteId, setNetsuiteId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [franchisee, setFranchisee] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const contactEmailRef = useRef(contactEmail);
  contactEmailRef.current = contactEmail;
  const contactNameRef = useRef(contactName);
  contactNameRef.current = contactName;
  const [monthlySpend, setMonthlySpend] = useState<string>('0');
  const [currentRate, setCurrentRate] = useState<string>(
    String(DEFAULT_CURRENT_FUEL_SURCHARGE_RATE)
  );
  const [offeredRate, setOfferedRate] = useState<string>(
    String(DEFAULT_OFFERED_FUEL_SURCHARGE_RATE)
  );

  const [channel, setChannel] = useState<AccountsEnquiryChannel>('phone');
  const [enquiryTypes, setEnquiryTypes] = useState<string[]>(['fuel_surcharge']);
  const [typeConfigs, setTypeConfigs] = useState<AccountsEnquiryTypeConfig[]>([]);
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [enableFinanceChaseAlongsideCs, setEnableFinanceChaseAlongsideCs] = useState(false);
  const [franchiseeList, setFranchiseeList] = useState<string[]>([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [firstContactDate, setFirstContactDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [nextStepComments, setNextStepComments] = useState('');
  const [summary, setSummary] = useState('');
  const [proofAttachments, setProofAttachments] = useState<AccountsEnquiryProofAttachment[]>([]);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [explicitReasons, setExplicitReasons] = useState<StraightToSarahReason[]>([]);
  const [csUsers, setCsUsers] = useState<Array<{ uid: string; displayName: string; email: string }>>([
    { uid: 'sarah-hart', displayName: 'Sarah Hart', email: 'sarah.hart@mailplus.com.au' },
  ]);
  const [selectedCsEmail, setSelectedCsEmail] = useState('sarah.hart@mailplus.com.au');
  const [submittingAction, setSubmittingAction] = useState<ImmediateAction | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});

  const [loadingSpendAvg, setLoadingSpendAvg] = useState(false);
  const [spendAvgMeta, setSpendAvgMeta] = useState<{
    avgMonthlyInvoice: number;
    monthsFound: number;
    source: 'invoice_net' | 'no_invoices';
  } | null>(null);
  const [isSpendManuallyEdited, setIsSpendManuallyEdited] = useState(false);

  // Step 2: Email template & multi-recipient composer state
  const [companyContacts, setCompanyContacts] = useState<CompanyContactOption[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [showNewContactForm, setShowNewContactForm] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactTitle, setNewContactTitle] = useState('');
  const [newContactEmail, setNewContactEmail] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [savingNewContact, setSavingNewContact] = useState(false);
  const [newContactError, setNewContactError] = useState<string | null>(null);
  const [openInvoices, setOpenInvoices] = useState<OpenInvoiceOption[]>([]);
  const [loadingOpenInvoices, setLoadingOpenInvoices] = useState(false);
  const [customerContext, setCustomerContext] = useState<CustomerContextSummary | null>(null);
  const [loadingCustomerContext, setLoadingCustomerContext] = useState(false);
  const [queriedLineItems, setQueriedLineItems] = useState<QueriedInvoiceLineItem[]>([]);
  const [matchedInvoicePaidInfo, setMatchedInvoicePaidInfo] = useState<{
    invoiceNumber: string;
    paid: boolean;
    statusLabel?: string;
  } | null>(null);
  const [campaignTemplates, setCampaignTemplates] = useState<CampaignEmailTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplateOption>('standard_explanation');
  const [toRecipients, setToRecipients] = useState<string[]>([]);
  const [ccRecipients, setCcRecipients] = useState<string[]>([]);
  const [newToEmail, setNewToEmail] = useState('');
  const [newCcEmail, setNewCcEmail] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [isSubjectManuallyEdited, setIsSubjectManuallyEdited] = useState(false);
  const [showEmailPreview, setShowEmailPreview] = useState(true);
  const [customMessage, setCustomMessage] = useState('');
  const [emailAttachments, setEmailAttachments] = useState<EmailAttachmentItem[]>([]);

  const submitting = submittingAction !== null;

  useEffect(() => {
    if (!open) return;
    authFetch('/api/accounts-enquiries/types')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.types)) {
          setTypeConfigs(d.types);
        }
      })
      .catch(() => { });

    getAllFranchisees()
      .then((list) => {
        const names = list
          .map((f) => (f.name || '').trim())
          .filter(Boolean);
        setFranchiseeList(names);
      })
      .catch(() => { });

    authFetch('/api/accounts-enquiries/cs-users')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.users) && d.users.length > 0) {
          setCsUsers(d.users);
          const sarah = d.users.find((u: any) => u.email === 'sarah.hart@mailplus.com.au');
          setSelectedCsEmail(sarah ? sarah.email : d.users[0].email);
        }
      })
      .catch(() => { });

    setLoadingTemplates(true);
    authFetch('/api/accounts-enquiries/templates')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.templates)) {
          setCampaignTemplates(d.templates);
          if (d.templates.length > 0) {
            setSelectedTemplate(d.templates[0].id);
          }
        }
      })
      .catch(() => { })
      .finally(() => setLoadingTemplates(false));
  }, [open]);

  const wasOpenRef = useRef(false);
  const preselectedCustomerRef = useRef(preselectedCustomer);
  preselectedCustomerRef.current = preselectedCustomer;

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const customer = preselectedCustomerRef.current;
    if (customer) {
      setLeadId(customer.leadId);
      setNetsuiteId(customer.netsuiteId || '');
      setCompanyName(customer.companyName || '');
      setFranchisee(customer.franchisee || '');
      setContactName(customer.contactName || '');
      setContactEmail(customer.contactEmail || '');
      setContactPhone(customer.contactPhone || '');
      setMonthlySpend(String(customer.monthlySpend ?? 0));
      setCurrentRate(
        String(
          customer?.currentFuelSurchargeRate ?? DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
        )
      );
      setOfferedRate(String(DEFAULT_OFFERED_FUEL_SURCHARGE_RATE));
    } else {
      setLeadId(undefined);
      setNetsuiteId('');
      setCompanyName('');
      setFranchisee('');
      setContactName('');
      setContactEmail('');
      setContactPhone('');
      setMonthlySpend('0');
      setCurrentRate(String(DEFAULT_CURRENT_FUEL_SURCHARGE_RATE));
      setOfferedRate(String(DEFAULT_OFFERED_FUEL_SURCHARGE_RATE));
    }
    setStep('details');
    setComposeMode('send_email');
    setSendCustomerEmail(true);
    setCsRequestChoice('request_cancellation');
    setEscalationNotes('');
    setSearchQuery('');
    setSearchResults([]);
    setHasSearched(false);
    setSearchError(null);
    setActiveSearchIndex(-1);
    setConfirmDiscardOpen(false);
    setChannel('phone');
    setEnquiryTypes(['fuel_surcharge']);
    setEnableFinanceChaseAlongsideCs(false);
    setInvoiceNumber('');
    setFirstContactDate(new Date().toISOString().slice(0, 10));
    setNextStepComments('');
    setSummary('');
    setProofAttachments([]);
    setUploadingProof(false);
    setExplicitReasons([]);
    setErrors({});
    setSubmittingAction(null);
    setSpendAvgMeta(null);
    setIsSpendManuallyEdited(false);
    setCompanyContacts([]);
    setShowNewContactForm(false);
    setNewContactName('');
    setNewContactTitle('');
    setNewContactEmail('');
    setNewContactPhone('');
    setNewContactError(null);
    setOpenInvoices([]);
    setLoadingOpenInvoices(false);
    setCustomerContext(
      customer?.isMultiCustomer
        ? {
            isMultiCustomer: true,
            multiCustomerRole: customer.multiCustomerRole,
            parentCompanyName: customer.parentCompanyName,
            openEnquiries: [],
          }
        : null
    );
    setLoadingCustomerContext(false);
    setQueriedLineItems([]);
    setMatchedInvoicePaidInfo(null);
    setSelectedTemplate('standard_explanation');
    setToRecipients([]);
    setCcRecipients([]);
    setNewToEmail('');
    setNewCcEmail('');
    setEmailSubject('');
    setIsSubjectManuallyEdited(false);
    setCustomMessage('');
    setEmailAttachments([]);
  }, [open]);

  // Fetch 12-month average monthly spend (Inc GST) from customer invoices
  useEffect(() => {
    if (!open) return;
    if (!leadId && !netsuiteId) {
      setSpendAvgMeta(null);
      return;
    }

    let cancelled = false;
    setLoadingSpendAvg(true);

    fetch('/api/cancellations/invoice-mrr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          {
            customerKey: leadId || netsuiteId,
            companyId: leadId,
            leadId,
            netsuiteId: netsuiteId || undefined,
            monthsWindow: 12,
          },
        ],
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.results) return;
        const summaryData = data.results[leadId || netsuiteId];
        if (!summaryData) return;

        setSpendAvgMeta({
          avgMonthlyInvoice: Number(summaryData.avgMonthlyInvoice || 0),
          monthsFound: Number(summaryData.monthsFound || 0),
          source: summaryData.source === 'invoice_net' ? 'invoice_net' : 'no_invoices',
        });

        if (summaryData.source === 'invoice_net' && summaryData.monthsFound > 0) {
          setMonthlySpend(String(Number(summaryData.avgMonthlyInvoice).toFixed(2)));
          setIsSpendManuallyEdited(false);
        }
      })
      .catch(() => {
        // Ignore transient invoice fetch errors; keep fallback spend
      })
      .finally(() => {
        if (!cancelled) setLoadingSpendAvg(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, leadId, netsuiteId]);

  // Fetch multi-customer flag & existing open enquiries for the selected customer
  useEffect(() => {
    if (!open) return;
    const trimmedName = companyName.trim();
    if (!leadId && !netsuiteId && trimmedName.length < 2) {
      setCustomerContext(null);
      setLoadingCustomerContext(false);
      return;
    }

    let cancelled = false;
    const delayMs = leadId || netsuiteId ? 0 : 300;
    const timer = setTimeout(() => {
      setLoadingCustomerContext(true);
      const params = new URLSearchParams();
      if (leadId) params.set('leadId', leadId);
      if (netsuiteId) params.set('netsuiteId', netsuiteId);
      if (trimmedName) params.set('companyName', trimmedName);

      fetch(`/api/accounts-enquiries/customer-context?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data?.success) return;
          setCustomerContext({
            isMultiCustomer: Boolean(data.isMultiCustomer),
            multiCustomerRole: data.multiCustomerRole,
            parentCompanyId: data.parentCompanyId,
            parentCompanyName: data.parentCompanyName,
            accountType: data.accountType,
            childCount: typeof data.childCount === 'number' ? data.childCount : 0,
            openEnquiries: Array.isArray(data.openEnquiries) ? data.openEnquiries : [],
          });
        })
        .catch(() => {
          // Ignore transient context fetch errors
        })
        .finally(() => {
          if (!cancelled) setLoadingCustomerContext(false);
        });
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, leadId, netsuiteId, companyName]);

  // Fetch existing contacts from the company/lead record
  useEffect(() => {
    if (!open) return;
    if (!leadId && !netsuiteId) {
      setCompanyContacts([]);
      return;
    }

    let cancelled = false;
    setLoadingContacts(true);
    const params = new URLSearchParams();
    if (leadId) params.set('leadId', leadId);
    if (netsuiteId) params.set('netsuiteId', netsuiteId);
    if (companyName) params.set('companyName', companyName);

    authFetch(`/api/accounts-enquiries/customer-contacts?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.success) return;
        const contacts: CompanyContactOption[] = Array.isArray(data.contacts) ? data.contacts : [];
        setCompanyContacts(contacts);

        // Backfill missing contact details (e.g. contactName when only email was on the company doc)
        const currentEmail = contactEmailRef.current.trim().toLowerCase();
        const currentName = contactNameRef.current.trim().toLowerCase();
        const matched = contacts.find(
          (c) =>
            (c.email && currentEmail && c.email.toLowerCase() === currentEmail) ||
            (!c.email && c.name && currentName && c.name.toLowerCase() === currentName)
        );
        if (matched) {
          if (matched.name) {
            setContactName((prev) => (prev.trim() ? prev : matched.name || ''));
          }
          if (matched.email) {
            setContactEmail((prev) => (prev.trim() ? prev : matched.email || ''));
          }
          if (matched.phone) {
            setContactPhone((prev) => (prev.trim() ? prev : matched.phone || ''));
          }
        }
      })
      .catch(() => {
        // Ignore transient contact fetch errors
      })
      .finally(() => {
        if (!cancelled) setLoadingContacts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, leadId, netsuiteId, companyName]);

  // Fetch open invoices for the selected customer
  useEffect(() => {
    if (!open) return;
    if (!leadId && !netsuiteId) {
      setOpenInvoices([]);
      return;
    }

    let cancelled = false;
    setLoadingOpenInvoices(true);
    const params = new URLSearchParams();
    if (leadId) params.set('leadId', leadId);
    if (netsuiteId) params.set('netsuiteId', netsuiteId);
    if (companyName) params.set('companyName', companyName);

    authFetch(`/api/accounts-enquiries/customer-invoices?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.success) return;
        setOpenInvoices(Array.isArray(data.invoices) ? data.invoices : []);
      })
      .catch(() => {
        // Ignore transient invoice fetch errors
      })
      .finally(() => {
        if (!cancelled) setLoadingOpenInvoices(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, leadId, netsuiteId]);

  // Fetch multi-customer flag & existing open enquiries for the selected customer
  useEffect(() => {
    if (!open) return;
    const trimmedName = companyName.trim();
    if (!leadId && !netsuiteId && trimmedName.length < 2) {
      setCustomerContext(null);
      setLoadingCustomerContext(false);
      return;
    }

    let cancelled = false;
    const delayMs = leadId || netsuiteId ? 0 : 300;
    const timer = setTimeout(() => {
      setLoadingCustomerContext(true);
      const params = new URLSearchParams();
      if (leadId) params.set('leadId', leadId);
      if (netsuiteId) params.set('netsuiteId', netsuiteId);
      if (trimmedName) params.set('companyName', trimmedName);

      fetch(`/api/accounts-enquiries/customer-context?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (cancelled || !data?.success) return;
          setCustomerContext({
            isMultiCustomer: Boolean(data.isMultiCustomer),
            multiCustomerRole: data.multiCustomerRole,
            parentCompanyId: data.parentCompanyId,
            parentCompanyName: data.parentCompanyName,
            accountType: data.accountType,
            childCount: typeof data.childCount === 'number' ? data.childCount : 0,
            openEnquiries: Array.isArray(data.openEnquiries) ? data.openEnquiries : [],
          });
        })
        .catch(() => {
          // Ignore transient context fetch errors
        })
        .finally(() => {
          if (!cancelled) setLoadingCustomerContext(false);
        });
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, leadId, netsuiteId, companyName]);

  const compileDialogTemplateStrings = React.useCallback(
    (subjectText: string, bodyText: string) => {
      const senderName =
        userProfile?.displayName ||
        `${userProfile?.firstName || ''} ${userProfile?.lastName || ''}`.trim() ||
        user?.displayName ||
        user?.email ||
        'MailPlus Accounts';

      return compileEnquiryEmailContent({
        subject: subjectText,
        body: bodyText,
        companyName: companyName.trim() || 'Customer',
        contactName: contactName.trim() || 'there',
        contactEmail: toRecipients[0] || contactEmail.trim(),
        franchisee: franchisee.trim() || 'MailPlus',
        currentRate: currentRate !== '' ? Number(currentRate) : DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
        offeredRate: offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
        invoiceNumber: invoiceNumber.trim() || undefined,
        customMessage,
        senderName,
        senderEmail: user?.email || undefined,
        leadId,
        acceptUrl: '#accept-offer-preview',
        declineUrl: '#decline-offer-preview',
      });
    },
    [
      userProfile,
      user,
      companyName,
      contactName,
      toRecipients,
      contactEmail,
      franchisee,
      currentRate,
      offeredRate,
      invoiceNumber,
      customMessage,
      leadId,
    ]
  );

  const selectedCampaignTpl = useMemo(
    () => campaignTemplates.find((t) => t.id === selectedTemplate) || null,
    [campaignTemplates, selectedTemplate]
  );

  const compiledDialogEmailPreview = useMemo(() => {
    if (!selectedCampaignTpl) {
      return { subject: emailSubject, html: '' };
    }
    const compiled = compileDialogTemplateStrings(
      emailSubject || selectedCampaignTpl.subject || '',
      selectedCampaignTpl.body || ''
    );
    return {
      subject: compiled.subject || 'No subject',
      html: wrapEnquiryEmailHtmlForPreview(compiled.html),
    };
  }, [selectedCampaignTpl, emailSubject, compileDialogTemplateStrings]);

  // Keep default subject synced with template unless user edited subject manually
  useEffect(() => {
    if (step !== 'compose_email' || isSubjectManuallyEdited) return;
    const matchedCampaignTpl = campaignTemplates.find((t) => t.id === selectedTemplate);
    if (matchedCampaignTpl) {
      setEmailSubject(compileDialogTemplateStrings(matchedCampaignTpl.subject || '', '').subject);
      return;
    }
    const rateNum =
      offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;
    const builtinKey =
      selectedTemplate === 'offer_22_8' || selectedTemplate === 'offer_accepted_confirmation'
        ? selectedTemplate
        : 'standard_explanation';
    setEmailSubject(
      getDefaultEmailSubject(
        builtinKey,
        companyName.trim() || 'Customer',
        rateNum
      )
    );
  }, [
    step,
    selectedTemplate,
    campaignTemplates,
    companyName,
    offeredRate,
    isSubjectManuallyEdited,
    compileDialogTemplateStrings,
  ]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setHasSearched(false);
      setSearchError(null);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError(null);
    const timer = setTimeout(async () => {
      try {
        const res = await authFetch(
          `/api/accounts-enquiries/customer-search?q=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || 'Customer search failed.');
        }
        setSearchResults((data?.results || []).slice(0, 8));
        setHasSearched(true);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setSearchResults([]);
        setSearchError(err?.message || 'Unable to search customers right now.');
        setHasSearched(true);
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchQuery]);

  const primaryEnquiryType = (enquiryTypes[0] || 'fuel_surcharge') as AccountsEnquiryType;

  const matchedOpenInvoice = useMemo(() => {
    const norm = invoiceNumber.trim().toUpperCase();
    if (!norm) return null;
    return openInvoices.find((inv) => inv.invoiceNumber.trim().toUpperCase() === norm) || null;
  }, [openInvoices, invoiceNumber]);

  const defaultLineIssueType = useMemo<QueriedLineItemIssueType>(() => {
    const hasRate = enquiryTypes.includes('rate_dispute');
    const hasQty = enquiryTypes.includes('incorrect_quantity');
    if (hasRate && hasQty) return 'both';
    if (hasQty) return 'incorrect_quantity';
    if (hasRate) return 'incorrect_rate';
    return 'general_query';
  }, [enquiryTypes]);

  const toggleQueriedLineItem = (line: OpenInvoiceLineItem) => {
    setQueriedLineItems((prev) => {
      const exists = prev.some((q) => q.lineIndex === line.lineIndex);
      if (exists) {
        return prev.filter((q) => q.lineIndex !== line.lineIndex);
      }
      return [
        ...prev,
        {
          lineIndex: line.lineIndex,
          ...(line.itemId ? { itemId: line.itemId } : {}),
          service: line.service,
          ...(line.itemDetails ? { itemDetails: line.itemDetails } : {}),
          qty: line.qty,
          rate: line.rate,
          totalAmount: line.totalAmount,
          issueType: defaultLineIssueType,
        },
      ];
    });
  };

  const updateQueriedLineItem = (
    lineIndex: number,
    patch: Partial<QueriedInvoiceLineItem>
  ) => {
    setQueriedLineItems((prev) =>
      prev.map((item) => (item.lineIndex === lineIndex ? { ...item, ...patch } : item))
    );
  };

  const sarahEval = useMemo(
    () =>
      evaluateStraightToSarah({
        monthlySpend: Number(monthlySpend || 0),
        enquiryType: primaryEnquiryType,
        enquiryTypes,
        explicitReasons,
        typeConfigs,
      }),
    [monthlySpend, primaryEnquiryType, enquiryTypes, explicitReasons, typeConfigs]
  );

  const parallelEval = useMemo(
    () =>
      evaluateParallelTracks({
        enquiryTypes,
        typeConfigs,
        isSarahEscalated: sarahEval.isStraightToSarah,
        enableFinanceChaseAlongsideCs,
      }),
    [enquiryTypes, typeConfigs, sarahEval.isStraightToSarah, enableFinanceChaseAlongsideCs]
  );

  const franchiseeOptions = useMemo(() => {
    const set = new Set<string>(franchiseeList);
    if (franchisee.trim() && franchisee.trim() !== 'Unassigned') {
      set.add(franchisee.trim());
    }
    const sorted = Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'Unassigned', label: 'Unassigned' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [franchiseeList, franchisee]);

  const enquiryTypeOptions = useMemo(() => {
    if (typeConfigs.length > 0) {
      return typeConfigs.map((t) => ({ value: t.key, label: t.label }));
    }
    return Object.entries(ENQUIRY_TYPE_LABELS).map(([value, label]) => ({
      value,
      label,
    }));
  }, [typeConfigs]);

  const rateDeltaPoints = useMemo(() => {
    const cur = Number(currentRate || 0);
    const off = Number(offeredRate || 0);
    return Math.max(0, Number((cur - off).toFixed(1)));
  }, [currentRate, offeredRate]);

  const estimatedConcession = useMemo(
    () =>
      estimateMonthlyConcessionDollars(
        Number(monthlySpend || 0),
        Number(currentRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE),
        Number(offeredRate || DEFAULT_OFFERED_FUEL_SURCHARGE_RATE)
      ),
    [monthlySpend, currentRate, offeredRate]
  );

  const surchargeImpact = useMemo(() => {
    const spend = Math.max(0, Number(monthlySpend || 0));
    const cur = Math.max(0, Number(currentRate || 0));
    const off = Math.max(0, Number(offeredRate || 0));
    if (spend <= 0) {
      return {
        hasSpend: false,
        currentFs: 0,
        newFs: 0,
        newMonthlySpend: 0,
        monthlyDiff: 0,
      };
    }
    const baseFreightIncGst = spend / (1 + cur / 100);
    const currentFs = spend - baseFreightIncGst;
    const newFs = baseFreightIncGst * (off / 100);
    const newMonthlySpend = baseFreightIncGst + newFs;
    const monthlyDiff = newFs - currentFs;
    return {
      hasSpend: true,
      currentFs: Number(currentFs.toFixed(2)),
      newFs: Number(newFs.toFixed(2)),
      newMonthlySpend: Number(newMonthlySpend.toFixed(2)),
      monthlyDiff: Number(monthlyDiff.toFixed(2)),
    };
  }, [monthlySpend, currentRate, offeredRate]);

  // Merge fetched company contacts with the Step 1 contactEmail if distinct
  const mergedContactOptions = useMemo(() => {
    const map = new Map<string, CompanyContactOption>();
    for (const c of companyContacts) {
      if (!c.email || !EMAIL_REGEX.test(c.email)) continue;
      map.set(c.email.toLowerCase(), c);
    }
    const trimmed = contactEmail.trim();
    if (trimmed && EMAIL_REGEX.test(trimmed) && !map.has(trimmed.toLowerCase())) {
      map.set(trimmed.toLowerCase(), {
        email: trimmed,
        name: contactName.trim() || undefined,
        role: 'Form Contact',
      });
    }
    return Array.from(map.values());
  }, [companyContacts, contactEmail, contactName]);

  const handleSelectSearchResult = (item: any) => {
    setLeadId(item.id);
    setNetsuiteId(item.netsuiteId || '');
    setCompanyName(item.companyName || '');
    setFranchisee(item.franchisee || item.franchiseeName || '');
    setContactName(item.contactName || item.contacts?.[0]?.name || '');
    setContactEmail(item.customerServiceEmail || item.contacts?.[0]?.email || '');
    setContactPhone(item.customerPhone || item.contacts?.[0]?.phone || '');
    setMonthlySpend(String(item.monthlySpend ?? item.mrr ?? 0));
    if (item.matchedInvoiceNumber) {
      setInvoiceNumber(item.matchedInvoiceNumber);
      setErrors((prev) => ({ ...prev, invoiceNumber: undefined }));
      setMatchedInvoicePaidInfo({
        invoiceNumber: item.matchedInvoiceNumber,
        paid: Boolean(item.matchedInvoicePaid),
        statusLabel: item.matchedInvoiceStatusLabel,
      });
    } else {
      setMatchedInvoicePaidInfo(null);
    }
    if (item.serviceFuelSurchargeValue) {
      setCurrentRate(String(item.serviceFuelSurchargeValue));
    }
    setCustomerContext(
      item.isMultiCustomer
        ? {
            isMultiCustomer: true,
            multiCustomerRole: item.multiCustomerRole,
            parentCompanyId: item.parentCompanyId,
            parentCompanyName: item.parentCompanyName,
            accountType: item.accountType,
            openEnquiries: [],
          }
        : null
    );
    setErrors((prev) => ({ ...prev, companyName: undefined, contactEmail: undefined }));
    setSearchQuery('');
    setSearchResults([]);
    setHasSearched(false);
    setSearchError(null);
    setActiveSearchIndex(-1);
    setConfirmDiscardOpen(false);
    setShowNewContactForm(false);
    setNewContactError(null);
  };

  const handleSelectCompanyContact = (c: CompanyContactOption) => {
    setContactName(c.name || '');
    setContactEmail(c.email || '');
    setContactPhone(c.phone || '');
    setErrors((prev) => ({ ...prev, contactEmail: undefined }));
  };

  const handleSaveNewContact = async () => {
    const trimmedName = newContactName.trim();
    const trimmedEmail = newContactEmail.trim();
    const trimmedPhone = newContactPhone.trim();
    const trimmedTitle = newContactTitle.trim();

    if (!trimmedName) {
      setNewContactError('Enter the contact’s full name.');
      return;
    }
    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
      setNewContactError('Enter a valid email address or leave email blank.');
      return;
    }

    setNewContactError(null);
    setSavingNewContact(true);
    try {
      const actor = userProfile?.displayName || user?.email || 'accounts@mailplus.com.au';
      const res = await authFetch('/api/accounts-enquiries/customer-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId,
          netsuiteId: netsuiteId || undefined,
          companyName: companyName.trim() || undefined,
          name: trimmedName,
          email: trimmedEmail || undefined,
          phone: trimmedPhone || undefined,
          title: trimmedTitle || undefined,
          actor,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data.contact) {
        throw new Error(data?.error || 'Could not save contact to company profile.');
      }

      const saved: CompanyContactOption = data.contact;
      setCompanyContacts((prev) => [saved, ...prev]);
      handleSelectCompanyContact(saved);
      setShowNewContactForm(false);
      setNewContactName('');
      setNewContactTitle('');
      setNewContactEmail('');
      setNewContactPhone('');
      toast({
        title: 'Contact added to company profile',
        description: `${saved.name || saved.email} is now saved and selected for this enquiry.`,
      });
    } catch (err: any) {
      setNewContactError(err?.message || 'Failed to save contact.');
    } finally {
      setSavingNewContact(false);
    }
  };

  const toggleReason = (reason: StraightToSarahReason) => {
    setExplicitReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason]
    );
  };

  const validateEmailOnBlur = () => {
    const trimmed = contactEmail.trim();
    if (trimmed && !EMAIL_REGEX.test(trimmed)) {
      setErrors((prev) => ({
        ...prev,
        contactEmail: 'Enter a valid email address (e.g. accounts@company.com).',
      }));
    } else {
      setErrors((prev) => ({ ...prev, contactEmail: undefined }));
    }
  };

  const validateStepOne = (): boolean => {
    const nextErrors: FieldErrors = {};

    if (!companyName.trim()) {
      nextErrors.companyName = 'Search for a customer or enter a company name.';
    }

    const trimmedEmail = contactEmail.trim();
    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.contactEmail = 'Enter a valid email address.';
    }

    const trimmedInvoice = invoiceNumber.trim();
    if (!trimmedInvoice) {
      nextErrors.invoiceNumber = 'Select an invoice or enter an invoice number.';
    } else if (!/^INV/i.test(trimmedInvoice)) {
      nextErrors.invoiceNumber = 'Invoice number must begin with INV (e.g. INV1349324).';
    }

    if (!summary.trim()) {
      nextErrors.summary = 'Enter a brief summary of what the customer asked or pushed back on.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      if (nextErrors.companyName) {
        companyInputRef.current?.focus();
      } else if (nextErrors.contactEmail) {
        emailInputRef.current?.focus();
      } else if (nextErrors.invoiceNumber) {
        invoiceInputRef.current?.focus();
      } else if (nextErrors.summary) {
        summaryRef.current?.focus();
      }
      toast({
        title: 'Missing required details',
        description:
          nextErrors.companyName ||
          nextErrors.contactEmail ||
          nextErrors.invoiceNumber ||
          nextErrors.summary,
        variant: 'destructive',
      });
      return false;
    }

    return true;
  };

  const handleProceedToEmailStep = (mode: ComposeMode) => {
    if (!validateStepOne()) return;

    const builtinDefault =
      mode === 'apply_offer' ? 'offer_accepted_confirmation' : 'standard_explanation';
    const matchedCampaignDefault =
      campaignTemplates.length > 0
        ? (mode === 'apply_offer'
          ? campaignTemplates.find((t) => /confirm|accept|updated/i.test(t.name))
          : undefined) || campaignTemplates[0]
        : undefined;
    const defaultTpl: EmailTemplateOption = matchedCampaignDefault
      ? matchedCampaignDefault.id
      : builtinDefault;
    setComposeMode(mode);
    setSelectedTemplate(defaultTpl);
    setIsSubjectManuallyEdited(false);

    // Seed To recipients if empty
    let seededTo = [...toRecipients];
    if (seededTo.length === 0) {
      const trimmed = contactEmail.trim();
      if (trimmed && EMAIL_REGEX.test(trimmed)) {
        seededTo = [trimmed];
      } else if (mergedContactOptions.length > 0) {
        seededTo = [mergedContactOptions[0].email];
      }
      setToRecipients(seededTo);
    }

    setSendCustomerEmail(mode === 'send_email' ? true : seededTo.length > 0);

    const rateNum =
      offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;
    setEmailSubject(
      matchedCampaignDefault
        ? matchedCampaignDefault.subject || ''
        : getDefaultEmailSubject(
          builtinDefault,
          companyName.trim() || 'Customer',
          rateNum
        )
    );

    setErrors((prev) => ({
      ...prev,
      toRecipients: undefined,
      newToEmail: undefined,
      newCcEmail: undefined,
    }));
    setStep('compose_email');
    setTimeout(() => toInputRef.current?.focus(), 60);
  };

  const handleProceedToEscalateStep = () => {
    if (!validateStepOne()) return;
    const initialChoice =
      explicitReasons.includes('request_service_change') &&
        !explicitReasons.includes('request_cancellation')
        ? 'request_service_change'
        : 'request_cancellation';
    setCsRequestChoice(initialChoice);
    setEscalationNotes(summary.trim());
    setStep('escalate_cs');
  };

  const addEmailToTarget = (
    raw: string,
    target: 'to' | 'cc'
  ): boolean => {
    const email = raw.trim().replace(/,$/, '');
    if (!email) return false;
    if (!EMAIL_REGEX.test(email)) {
      setErrors((prev) => ({
        ...prev,
        ...(target === 'to'
          ? { newToEmail: 'Enter a valid email address.' }
          : { newCcEmail: 'Enter a valid email address.' }),
      }));
      return false;
    }
    const lower = email.toLowerCase();
    if (target === 'to') {
      if (!toRecipients.some((e) => e.toLowerCase() === lower)) {
        setToRecipients((prev) => [...prev, email]);
      }
      setNewToEmail('');
      setErrors((prev) => ({ ...prev, newToEmail: undefined, toRecipients: undefined }));
    } else {
      if (!ccRecipients.some((e) => e.toLowerCase() === lower)) {
        setCcRecipients((prev) => [...prev, email]);
      }
      setNewCcEmail('');
      setErrors((prev) => ({ ...prev, newCcEmail: undefined }));
    }
    return true;
  };

  const toggleContactInTo = (email: string) => {
    const lower = email.toLowerCase();
    setToRecipients((prev) => {
      const exists = prev.some((e) => e.toLowerCase() === lower);
      const next = exists
        ? prev.filter((e) => e.toLowerCase() !== lower)
        : [...prev, email];
      if (next.length > 0) {
        setErrors((err) => ({ ...err, toRecipients: undefined }));
      }
      return next;
    });
  };

  const addContactToCc = (email: string) => {
    const lower = email.toLowerCase();
    setCcRecipients((prev) =>
      prev.some((e) => e.toLowerCase() === lower) ? prev : [...prev, email]
    );
  };

  const handleSubmit = async (
    immediateAction: ImmediateAction,
    withEmailComposer = false
  ) => {
    if (uploadingProof) {
      toast({
        title: 'Proof upload in progress',
        description: 'Please wait for the customer enquiry proof to finish uploading.',
      });
      return;
    }
    if (!validateStepOne()) return;

    let finalTo = contactEmail.trim();
    let finalCc = '';
    const shouldSendCustomerEmail =
      withEmailComposer && (composeMode === 'send_email' || sendCustomerEmail);

    if (withEmailComposer && shouldSendCustomerEmail) {
      // Auto-commit any pending typed email in the To / CC inputs
      let nextTo = [...toRecipients];
      let nextCc = [...ccRecipients];

      if (newToEmail.trim()) {
        const candidate = newToEmail.trim().replace(/,$/, '');
        if (!EMAIL_REGEX.test(candidate)) {
          setErrors((prev) => ({ ...prev, newToEmail: 'Enter a valid email address.' }));
          return;
        }
        if (!nextTo.some((e) => e.toLowerCase() === candidate.toLowerCase())) {
          nextTo.push(candidate);
        }
        setToRecipients(nextTo);
        setNewToEmail('');
      }

      if (newCcEmail.trim()) {
        const candidate = newCcEmail.trim().replace(/,$/, '');
        if (!EMAIL_REGEX.test(candidate)) {
          setErrors((prev) => ({ ...prev, newCcEmail: 'Enter a valid email address.' }));
          return;
        }
        if (!nextCc.some((e) => e.toLowerCase() === candidate.toLowerCase())) {
          nextCc.push(candidate);
        }
        setCcRecipients(nextCc);
        setNewCcEmail('');
      }

      if (nextTo.length === 0) {
        setErrors((prev) => ({
          ...prev,
          toRecipients: 'Select or add at least one recipient email address.',
        }));
        toInputRef.current?.focus();
        toast({
          title: 'Recipient required',
          description: 'Select an existing contact or enter at least one email address.',
          variant: 'destructive',
        });
        return;
      }

      finalTo = nextTo.join(', ');
      finalCc = nextCc.join(', ');
    }

    setSubmittingAction(immediateAction);
    try {
      const actor =
        userProfile?.displayName || user?.email || 'accounts@mailplus.com.au';
      const finalExplicitReasons =
        immediateAction === 'escalate_sarah'
          ? Array.from(
            new Set([
              ...explicitReasons.filter(
                (r) => r !== 'request_cancellation' && r !== 'request_service_change'
              ),
              csRequestChoice,
            ])
          )
          : explicitReasons;

      const selectedCsName =
        csUsers.find((u) => u.email === selectedCsEmail)?.displayName || 'Sarah Hart';

      const res = await fetch('/api/accounts-enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId,
          netsuiteId: netsuiteId || undefined,
          companyName: companyName.trim(),
          franchisee: franchisee.trim() || 'Unassigned',
          contactName: contactName.trim(),
          contactEmail: withEmailComposer ? toRecipients[0] || contactEmail.trim() : contactEmail.trim(),
          contactPhone: contactPhone.trim(),
          enquiryType: primaryEnquiryType,
          enquiryTypes,
          enableFinanceChaseAlongsideCs:
            enableFinanceChaseAlongsideCs || parallelEval.needsFinanceFranchiseeTrack,
          channel,
          invoiceNumber: invoiceNumber.trim().toUpperCase() || undefined,
          ...(queriedLineItems.length > 0 ? { queriedLineItems } : {}),
          firstCustomerContactAt: firstContactDate
            ? new Date(`${firstContactDate}T09:00:00.000Z`).toISOString()
            : undefined,
          ppPic: actor,
          nextStepComments: nextStepComments.trim() || undefined,
          summary: summary.trim(),
          ...(proofAttachments.length > 0 ? { proofAttachments } : {}),
          monthlySpend: Number(monthlySpend || 0),
          currentFuelSurchargeRate: Number(
            currentRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
          ),
          offeredFuelSurchargeRate:
            offeredRate !== ''
              ? Number(offeredRate)
              : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
          explicitStraightToSarahReasons: finalExplicitReasons,
          assignedCsUserEmail: selectedCsEmail,
          assignedCsUserName: selectedCsName,
          ...(immediateAction === 'escalate_sarah' && escalationNotes.trim()
            ? { escalationNotes: escalationNotes.trim() }
            : {}),
          loggedBy: actor,
          loggedByUid: user?.uid,
          loggedByEmail: user?.email || undefined,
          source,
          immediateAction,
          ...(withEmailComposer
            ? {
              emailOptions: {
                sendToCustomer: shouldSendCustomerEmail,
                template: selectedTemplate,
                ...(campaignTemplates.some((t) => t.id === selectedTemplate)
                  ? { marketingTemplateId: selectedTemplate }
                  : {}),
                to: shouldSendCustomerEmail ? finalTo : undefined,
                cc: shouldSendCustomerEmail && finalCc ? finalCc : undefined,
                subject:
                  shouldSendCustomerEmail && emailSubject.trim()
                    ? emailSubject.trim()
                    : undefined,
                customMessage:
                  shouldSendCustomerEmail && customMessage.trim()
                    ? customMessage.trim()
                    : undefined,
                attachments:
                  shouldSendCustomerEmail && emailAttachments.length > 0
                    ? emailAttachments.map(({ name, url }) => ({ name, url }))
                    : undefined,
              },
            }
            : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to log enquiry');
      }

      toast({
        title:
          immediateAction === 'escalate_sarah'
            ? 'Logged & Escalated to Customer Success'
            : immediateAction === 'apply_new_offer'
              ? `Enquiry Closed & Rate Updated to ${offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE}%`
              : withEmailComposer
                ? selectedTemplate === 'offer_22_8'
                  ? 'Enquiry Logged & Rate Offer Sent'
                  : 'Enquiry Logged & Explanation Sent'
                : 'Enquiry Logged',
        description:
          immediateAction === 'escalate_sarah'
            ? `CS Request created & email sent to ${selectedCsName} (CC: Alexandra Bathman).`
            : immediateAction === 'apply_new_offer'
              ? `${companyName} updated in Firestore & synced to NetSuite (1900).`
              : withEmailComposer
                ? `${companyName} logged and email sent to ${finalTo}.`
                : `${companyName} has been logged on the P+ Accounts Enquiries dashboard.`,
      });
      onCreated?.(data.enquiry);
      onOpenChange(false);
    } catch (err: any) {
      toast({
        title: 'Could not log enquiry',
        description: err?.message || 'Please check your connection and try again.',
        variant: 'destructive',
      });
    } finally {
      setSubmittingAction(null);
    }
  };

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && !submitting) {
      const hasUnsaved =
        Boolean(summary.trim()) ||
        Boolean(invoiceNumber.trim()) ||
        proofAttachments.length > 0 ||
        (!preselectedCustomer && Boolean(companyName.trim()));
      if (hasUnsaved && !confirmDiscardOpen) {
        setConfirmDiscardOpen(true);
        return;
      }
    }
    setConfirmDiscardOpen(false);
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        className="max-w-3xl p-0 gap-0 overflow-hidden flex flex-col max-h-[90vh] bg-white border-slate-200/90"
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            !e.defaultPrevented &&
            (e.target as HTMLElement)?.tagName === 'INPUT'
          ) {
            e.preventDefault();
          }
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (preselectedCustomer) {
            summaryRef.current?.focus();
          } else {
            searchInputRef.current?.focus();
          }
        }}
      >
        {/* Header */}
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-slate-100 shrink-0">
          <div className="flex items-start justify-between gap-3 pr-8">
            <div className="space-y-1 text-left">
              <div className="flex items-center gap-2.5">
                <DialogTitle className="text-xl tracking-tight text-slate-900">
                  {step === 'details'
                    ? 'Log Accounts Enquiry'
                    : step === 'escalate_cs'
                      ? 'Escalate to Customer Success'
                      : composeMode === 'apply_offer'
                        ? 'Verify Rate & Confirmation Email'
                        : 'Select Template & Recipients'}
                </DialogTitle>
                {step !== 'details' && (
                  <Badge
                    variant="outline"
                    className="text-[11px] font-semibold bg-slate-50 text-slate-600 border-slate-200"
                  >
                    Step 2 of 2
                  </Badge>
                )}
              </div>
              <DialogDescription className="text-sm text-slate-500">
                {step === 'details'
                  ? 'Log a Fuel Surcharge or invoicing enquiry received by phone or email.'
                  : step === 'escalate_cs'
                    ? `Create a Customer Success request for ${companyName || 'this customer'} and notify the assigned owner.`
                    : composeMode === 'apply_offer'
                      ? `Confirm ${offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE}% rate update for ${companyName || 'this customer'} (updates company record & NetSuite 1900).`
                      : `Choose the email template and recipients for ${companyName || 'this customer'}.`}
              </DialogDescription>
            </div>
            {(netsuiteId || sarahEval.isHighValue500Plus) && (
              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                {netsuiteId && (
                  <Badge
                    variant="outline"
                    className="font-mono text-[11px] bg-slate-50 text-slate-600 border-slate-200"
                  >
                    NS {netsuiteId}
                  </Badge>
                )}
                {sarahEval.isHighValue500Plus && (
                  <Badge className="bg-amber-100 text-amber-900 border border-amber-200 hover:bg-amber-100 text-[11px] font-semibold">
                    $500+ Account
                  </Badge>
                )}
              </div>
            )}
          </div>
          {confirmDiscardOpen && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs">
              <span className="font-medium text-amber-950">
                Discard unsaved enquiry details?
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => setConfirmDiscardOpen(false)}
                >
                  Keep Editing
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => {
                    setConfirmDiscardOpen(false);
                    onOpenChange(false);
                  }}
                >
                  Discard
                </Button>
              </div>
            </div>
          )}
        </DialogHeader>

        {/* Scrollable Body */}
        {step === 'details' ? (
          <div className="px-6 py-5 overflow-y-auto flex-1 space-y-5">
            {/* Customer Lookup (only when not preselected) */}
            {!preselectedCustomer && (
              <div className="relative">
                <Label
                  htmlFor="enquiry-customer-search"
                  className="text-xs font-semibold text-slate-700"
                >
                  Find Customer
                </Label>
                <div className="relative mt-1.5">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                  />
                  <Input
                    ref={searchInputRef}
                    id="enquiry-customer-search"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setActiveSearchIndex(-1);
                    }}
                    onKeyDown={(e) => {
                      if (searchResults.length === 0) return;
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setActiveSearchIndex((prev) =>
                          prev < searchResults.length - 1 ? prev + 1 : 0
                        );
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActiveSearchIndex((prev) =>
                          prev > 0 ? prev - 1 : searchResults.length - 1
                        );
                      } else if (e.key === 'Enter' && activeSearchIndex >= 0) {
                        e.preventDefault();
                        const target = searchResults[activeSearchIndex];
                        if (target) handleSelectSearchResult(target);
                      } else if (e.key === 'Escape') {
                        setSearchResults([]);
                        setHasSearched(false);
                        setActiveSearchIndex(-1);
                      }
                    }}
                    role="combobox"
                    aria-expanded={
                      searchResults.length > 0 ||
                      (searchQuery.trim().length >= 2 && (searching || hasSearched))
                    }
                    aria-busy={searching}
                    aria-controls="customer-search-listbox"
                    aria-activedescendant={
                      activeSearchIndex >= 0 && searchResults[activeSearchIndex]
                        ? `customer-search-option-${searchResults[activeSearchIndex].id}`
                        : undefined
                    }
                    placeholder="Search by customer name, invoice # (e.g. INV1349324), or NetSuite ID..."
                    className="pl-9 pr-9 bg-slate-50/60 focus:bg-white"
                  />
                  {searching ? (
                    <Loader2
                      aria-hidden="true"
                      className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-slate-400"
                    />
                  ) : searchQuery ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchResults([]);
                        setHasSearched(false);
                        searchInputRef.current?.focus();
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                {(searchResults.length > 0 ||
                  (searchQuery.trim().length >= 2 && (searching || hasSearched))) && (
                    <div
                      id="customer-search-listbox"
                      role="listbox"
                      aria-label="Matching customers"
                      aria-busy={searching}
                      className="absolute z-50 mt-1.5 w-full rounded-xl border border-slate-200 bg-white shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100"
                    >
                      {searching && searchResults.length === 0 ? (
                        <div className="p-2 space-y-1" role="status" aria-live="polite">
                          <div className="flex items-center gap-2 px-2 py-1.5 text-xs font-medium text-[#095c7b]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                            <span>
                              Searching customers &amp; invoices for &ldquo;{searchQuery.trim()}&rdquo;...
                            </span>
                          </div>
                          {[0, 1, 2].map((skeletonIdx) => (
                            <div
                              key={skeletonIdx}
                              className="flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg bg-slate-50/70 animate-pulse"
                            >
                              <div className="space-y-1.5 flex-1 min-w-0">
                                <div className="h-3.5 w-44 rounded bg-slate-200/80" />
                                <div className="h-2.5 w-28 rounded bg-slate-200/60" />
                              </div>
                              <div className="h-5 w-14 rounded-full bg-slate-200/70 shrink-0" />
                            </div>
                          ))}
                        </div>
                      ) : searchResults.length > 0 ? (
                        <>
                          {searching && (
                            <div
                              className="flex items-center gap-2 px-3.5 py-1.5 text-[11px] font-medium text-[#095c7b] bg-sky-50/60"
                              role="status"
                              aria-live="polite"
                            >
                              <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
                              <span>Updating results for &ldquo;{searchQuery.trim()}&rdquo;...</span>
                            </div>
                          )}
                          {searchResults.map((item, idx) => (
                            <button
                              key={item.id}
                              id={`customer-search-option-${item.id}`}
                              role="option"
                              aria-selected={idx === activeSearchIndex}
                              type="button"
                              onClick={() => handleSelectSearchResult(item)}
                              className={cn(
                                'w-full px-3.5 py-2.5 text-left text-sm hover:bg-slate-50 focus:bg-slate-50 focus:outline-none flex items-center justify-between gap-3 transition-colors',
                                idx === activeSearchIndex && 'bg-slate-100',
                                searching && 'opacity-70'
                              )}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 truncate">
                                  {item.companyName}
                                </div>
                                <div className="text-xs text-slate-500 truncate">
                                  {item.franchisee || 'Unassigned'}
                                  {item.netsuiteId ? ` · NS: ${item.netsuiteId}` : ''}
                                  {item.matchedInvoiceNumber ? ` · Inv: ${item.matchedInvoiceNumber}` : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {item.isMultiCustomer && (
                                  <Badge className="bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-50 text-[11px] font-medium gap-1">
                                    <Network className="h-3 w-3" aria-hidden="true" />
                                    Multi-Customer
                                  </Badge>
                                )}
                                {item.matchedInvoiceNumber && item.matchedInvoicePaid && (
                                  <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-medium">
                                    Paid
                                  </Badge>
                                )}
                                {item.monthlySpend ? (
                                  <Badge variant="outline" className="tabular-nums text-xs">
                                    ${Number(item.monthlySpend).toFixed(0)}/mo
                                  </Badge>
                                ) : null}
                              </div>
                            </button>
                          ))}
                        </>
                      ) : searchError ? (
                        <div className="px-3.5 py-3 text-xs text-rose-600" role="alert">
                          {searchError}
                        </div>
                      ) : (
                        <div className="px-3.5 py-3 space-y-1">
                          <p className="text-xs font-medium text-slate-700">
                            No customers or invoices matched &ldquo;{searchQuery.trim()}&rdquo;.
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Try searching by full company name, NetSuite ID, or invoice # (e.g. INV1349324), or enter the company details manually below.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
              </div>
            )}

            {/* Multi-Customer & Existing Open Enquiries Flags */}
            {(loadingCustomerContext && !customerContext) ? (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" aria-hidden="true" />
                <span>Checking customer profile &amp; open enquiries...</span>
              </div>
            ) : null}

            {customerContext?.isMultiCustomer && (
              <div
                role="status"
                className="rounded-lg border border-violet-200 bg-violet-50/70 px-3.5 py-2.5 flex items-start gap-2.5"
              >
                <Network className="h-4 w-4 text-violet-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-violet-950">
                      Multi-Customer Account
                    </span>
                    <Badge className="bg-white text-violet-800 border border-violet-200 hover:bg-white text-[10px] font-medium">
                      {formatMultiCustomerLabel(customerContext)}
                    </Badge>
                    {typeof customerContext.childCount === 'number' && customerContext.childCount > 0 && (
                      <Badge className="bg-violet-100 text-violet-800 border border-violet-200 hover:bg-violet-100 text-[10px] font-medium">
                        {customerContext.childCount} Linked {customerContext.childCount === 1 ? 'Site' : 'Sites'}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-violet-800/90 leading-relaxed">
                    {customerContext.multiCustomerRole === 'child' && customerContext.parentCompanyName
                      ? `Child site linked under parent account "${customerContext.parentCompanyName}".`
                      : customerContext.multiCustomerRole === 'parent'
                      ? 'Parent account for a multi-site customer group. Check whether this enquiry affects other linked sites.'
                      : 'Flagged as a Multi-Site / Corporate customer.'}
                  </p>
                </div>
              </div>
            )}

            {customerContext && customerContext.openEnquiries.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-amber-300 bg-amber-50/85 px-3.5 py-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
                    <span className="text-xs font-semibold text-amber-950">
                      {customerContext.openEnquiries.length} Existing Open{' '}
                      {customerContext.openEnquiries.length === 1 ? 'Enquiry' : 'Enquiries'} Found
                    </span>
                    {customerContext.isMultiCustomer && (
                      <Badge className="bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-50 text-[10px] font-medium gap-1">
                        <Network className="h-2.5 w-2.5" aria-hidden="true" />
                        Multi-Customer
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-amber-800">
                    Review before logging a duplicate
                  </span>
                </div>
                <div className="space-y-1.5">
                  {customerContext.openEnquiries.slice(0, 5).map((oe) => {
                    const oeMeta = getStatusMetadata(oe.status);
                    const oeTypes = getEnquiryTypes(oe)
                      .map((t) => getEnquiryTypeLabel(t))
                      .join(', ');
                    return (
                      <div
                        key={oe.id}
                        className="rounded-md border border-amber-200/90 bg-white/90 px-2.5 py-2 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge className={`${oeMeta.badgeClass} text-[10px] font-medium`}>
                              {oeMeta.label}
                            </Badge>
                            {oe.invoiceNumber && (
                              <Badge variant="outline" className="font-mono text-[10px] bg-slate-50">
                                {oe.invoiceNumber}
                              </Badge>
                            )}
                            <span className="font-medium text-slate-800">{oeTypes}</span>
                          </div>
                          <span className="text-[10px] text-slate-500 tabular-nums">
                            {new Date(oe.createdAt).toLocaleDateString('en-AU')} &bull; {oe.owner}
                          </span>
                        </div>
                        {oe.summary && (
                          <p className="text-[11px] text-slate-600 line-clamp-1">{oe.summary}</p>
                        )}
                      </div>
                    );
                  })}
                  {customerContext.openEnquiries.length > 5 && (
                    <p className="text-[11px] font-medium text-amber-800 pl-0.5">
                      +{customerContext.openEnquiries.length - 5} more open enquiries for this customer
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Section 1: Customer & Contact */}
            <section className="space-y-3" aria-labelledby="section-customer-contact">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Building2 aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b]" />
                <span id="section-customer-contact">Customer &amp; Contact</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <Label htmlFor="enquiry-company-name" className="text-xs font-medium text-slate-700">
                    Company Name <span className="text-rose-600">*</span>
                  </Label>
                  <Input
                    ref={companyInputRef}
                    id="enquiry-company-name"
                    value={companyName}
                    onChange={(e) => {
                      setCompanyName(e.target.value);
                      if (errors.companyName) {
                        setErrors((prev) => ({ ...prev, companyName: undefined }));
                      }
                    }}
                    placeholder="Customer company name"
                    aria-invalid={Boolean(errors.companyName)}
                    className={cn(
                      'mt-1.5',
                      errors.companyName && 'border-rose-500 focus-visible:ring-rose-500'
                    )}
                  />
                  {errors.companyName && (
                    <p className="mt-1 text-xs text-rose-600">{errors.companyName}</p>
                  )}
                </div>

                <div>
                  <Label htmlFor="enquiry-franchisee" className="text-xs font-medium text-slate-700">
                    Franchisee
                  </Label>
                  <div className="mt-1.5">
                    <SearchableSelect
                      id="enquiry-franchisee"
                      value={franchisee || 'Unassigned'}
                      onValueChange={setFranchisee}
                      options={franchiseeOptions}
                      placeholder="Select franchisee..."
                    />
                  </div>
                </div>
              </div>

              {/* Company Contacts Picker & Inline New Contact Creation */}
              {(leadId || netsuiteId) && (
                <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        Company Contacts
                      </span>
                      {loadingContacts ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden="true" />
                      ) : (
                        <Badge
                          variant="outline"
                          className="h-5 px-1.5 text-[10px] font-medium bg-white text-slate-600 tabular-nums"
                        >
                          {companyContacts.length}
                        </Badge>
                      )}
                    </div>
                    {!showNewContactForm && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setNewContactName('');
                          setNewContactTitle('');
                          setNewContactEmail('');
                          setNewContactPhone('');
                          setNewContactError(null);
                          setShowNewContactForm(true);
                        }}
                        className="h-7 px-2.5 text-xs bg-white border-slate-200 text-[#095c7b] hover:bg-[#095c7b]/5 hover:border-[#095c7b]/40 gap-1"
                      >
                        <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        New Contact
                      </Button>
                    )}
                  </div>

                  {showNewContactForm ? (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-800">
                          Add Contact to {companyName.trim() || 'Company Profile'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowNewContactForm(false);
                            setNewContactError(null);
                          }}
                          aria-label="Cancel adding new contact"
                          className="rounded p-0.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <Label htmlFor="new-contact-name" className="text-[11px] font-medium text-slate-700">
                            Full Name <span className="text-rose-600">*</span>
                          </Label>
                          <Input
                            id="new-contact-name"
                            value={newContactName}
                            onChange={(e) => {
                              setNewContactName(e.target.value);
                              if (newContactError) setNewContactError(null);
                            }}
                            placeholder="e.g. Jane Smith"
                            className="mt-1 h-8 text-xs"
                          />
                        </div>
                        <div>
                          <Label htmlFor="new-contact-title" className="text-[11px] font-medium text-slate-700">
                            Role / Title
                          </Label>
                          <Input
                            id="new-contact-title"
                            value={newContactTitle}
                            onChange={(e) => setNewContactTitle(e.target.value)}
                            placeholder="e.g. Accounts Payable"
                            className="mt-1 h-8 text-xs"
                          />
                        </div>
                        <div>
                          <Label htmlFor="new-contact-email" className="text-[11px] font-medium text-slate-700">
                            Email
                          </Label>
                          <Input
                            id="new-contact-email"
                            type="email"
                            value={newContactEmail}
                            onChange={(e) => {
                              setNewContactEmail(e.target.value);
                              if (newContactError) setNewContactError(null);
                            }}
                            placeholder="jane@company.com.au"
                            className="mt-1 h-8 text-xs"
                          />
                        </div>
                        <div>
                          <Label htmlFor="new-contact-phone" className="text-[11px] font-medium text-slate-700">
                            Phone
                          </Label>
                          <Input
                            id="new-contact-phone"
                            type="tel"
                            value={newContactPhone}
                            onChange={(e) => setNewContactPhone(e.target.value)}
                            placeholder="04XX XXX XXX"
                            className="mt-1 h-8 text-xs"
                          />
                        </div>
                      </div>

                      {newContactError && (
                        <p className="text-xs text-rose-600">{newContactError}</p>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={savingNewContact}
                          onClick={() => {
                            setShowNewContactForm(false);
                            setNewContactError(null);
                          }}
                          className="h-7 px-2.5 text-xs text-slate-600"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={savingNewContact}
                          onClick={handleSaveNewContact}
                          className="h-7 px-3 text-xs bg-[#095c7b] hover:bg-[#074861] text-white gap-1.5"
                        >
                          {savingNewContact && (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          )}
                          Save to Company Profile
                        </Button>
                      </div>
                    </div>
                  ) : companyContacts.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5" role="list" aria-label="Company contacts">
                      {companyContacts.map((c, idx) => {
                        const isSelected = Boolean(
                          (c.email && contactEmail.trim().toLowerCase() === c.email.toLowerCase()) ||
                          (!c.email &&
                            c.name &&
                            contactName.trim().toLowerCase() === c.name.toLowerCase())
                        );
                        return (
                          <button
                            key={c.id || `${c.email}-${c.name}-${idx}`}
                            type="button"
                            onClick={() => handleSelectCompanyContact(c)}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                              isSelected
                                ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                            )}
                          >
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#095c7b]" aria-hidden="true" />
                            )}
                            <span className="font-medium truncate max-w-[160px]">
                              {c.name || c.email}
                            </span>
                            {c.role && (
                              <span
                                className={cn(
                                  'text-[10px] px-1.5 py-0.2 rounded-sm',
                                  isSelected
                                    ? 'bg-[#095c7b]/15 text-[#095c7b]'
                                    : 'bg-slate-100 text-slate-500'
                                )}
                              >
                                {c.role}
                              </span>
                            )}
                            {c.name && c.email && (
                              <span className="text-[11px] opacity-70 truncate max-w-[160px] hidden sm:inline">
                                · {c.email}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : !loadingContacts ? (
                    <p className="text-xs text-slate-500">
                      No saved contacts on this company profile yet. Click{' '}
                      <span className="font-medium text-slate-700">New Contact</span> to add one, or enter details below.
                    </p>
                  ) : null}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">

                <div>
                  <Label htmlFor="enquiry-contact-name" className="text-xs font-medium text-slate-700">
                    Contact Name
                  </Label>
                  <Input
                    id="enquiry-contact-name"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Contact full name"
                    className="mt-1.5"
                  />
                </div>

                <div>
                  <Label htmlFor="enquiry-contact-email" className="text-xs font-medium text-slate-700">
                    Contact Email
                  </Label>
                  <Input
                    ref={emailInputRef}
                    id="enquiry-contact-email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => {
                      setContactEmail(e.target.value);
                      if (errors.contactEmail) {
                        setErrors((prev) => ({ ...prev, contactEmail: undefined }));
                      }
                    }}
                    onBlur={validateEmailOnBlur}
                    placeholder="accounts@customer.com.au"
                    aria-invalid={Boolean(errors.contactEmail)}
                    className={cn(
                      'mt-1.5',
                      errors.contactEmail && 'border-rose-500 focus-visible:ring-rose-500'
                    )}
                  />
                  {errors.contactEmail && (
                    <p className="mt-1 text-xs text-rose-600">{errors.contactEmail}</p>
                  )}
                </div>

                <div>
                  <Label htmlFor="enquiry-contact-phone" className="text-xs font-medium text-slate-700">
                    Contact Phone
                  </Label>
                  <Input
                    id="enquiry-contact-phone"
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="e.g. 0412 345 678"
                    className="mt-1.5"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Enquiry Details (What happened?) */}
            <section
              className="space-y-3.5 pt-1 border-t border-slate-100"
              aria-labelledby="section-enquiry-details"
            >
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 pt-3">
                <FileText aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b]" />
                <span id="section-enquiry-details">Enquiry Details</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                <div>
                  <div className="min-h-[20px] flex items-center">
                    <Label className="text-xs font-medium text-slate-700 leading-none">
                      Channel <span className="text-rose-600">*</span>
                    </Label>
                  </div>
                  <div
                    role="group"
                    aria-label="Enquiry channel"
                    className="mt-1.5 grid grid-cols-2 gap-1 h-10 p-1 rounded-lg bg-slate-100 border border-slate-200/80"
                  >
                    <button
                      type="button"
                      aria-pressed={channel === 'phone'}
                      onClick={() => setChannel('phone')}
                      className={cn(
                        'inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        channel === 'phone'
                          ? 'bg-[#095c7b] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      )}
                    >
                      <Phone aria-hidden="true" className="h-3.5 w-3.5" />
                      Phone
                    </button>
                    <button
                      type="button"
                      aria-pressed={channel === 'email'}
                      onClick={() => setChannel('email')}
                      className={cn(
                        'inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        channel === 'email'
                          ? 'bg-[#095c7b] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      )}
                    >
                      <Mail aria-hidden="true" className="h-3.5 w-3.5" />
                      Email
                    </button>
                  </div>
                </div>

                <div>
                  <div className="min-h-[20px] flex items-center">
                    <Label htmlFor="enquiry-invoice-number" className="text-xs font-medium text-slate-700 leading-none">
                      Invoice # <span className="text-rose-600">*</span>
                    </Label>
                  </div>
                  <Input
                    ref={invoiceInputRef}
                    id="enquiry-invoice-number"
                    value={invoiceNumber}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setInvoiceNumber(nextVal);
                      if (
                        matchedOpenInvoice &&
                        nextVal.trim().toUpperCase() !==
                          matchedOpenInvoice.invoiceNumber.trim().toUpperCase()
                      ) {
                        setQueriedLineItems([]);
                      }
                      if (errors.invoiceNumber) {
                        setErrors((prev) => ({ ...prev, invoiceNumber: undefined }));
                      }
                    }}
                    onBlur={() => {
                      const trimmed = invoiceNumber.trim();
                      if (trimmed && trimmed !== invoiceNumber) {
                        setInvoiceNumber(trimmed.toUpperCase());
                      } else if (trimmed && trimmed !== trimmed.toUpperCase()) {
                        setInvoiceNumber(trimmed.toUpperCase());
                      }
                    }}
                    placeholder="e.g. INV1349324"
                    aria-invalid={Boolean(errors.invoiceNumber)}
                    aria-describedby={errors.invoiceNumber ? 'enquiry-invoice-error' : undefined}
                    className={cn(
                      'mt-1.5 h-10',
                      errors.invoiceNumber && 'border-rose-500 focus-visible:ring-rose-500'
                    )}
                  />
                  {errors.invoiceNumber && (
                    <p id="enquiry-invoice-error" className="mt-1 text-xs text-rose-600">
                      {errors.invoiceNumber}
                    </p>
                  )}
                  {matchedInvoicePaidInfo?.paid &&
                    invoiceNumber.trim().toUpperCase() ===
                    matchedInvoicePaidInfo.invoiceNumber.toUpperCase() && (
                      <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                        <span>
                          Invoice {matchedInvoicePaidInfo.invoiceNumber} has already been paid.
                        </span>
                      </p>
                    )}
                </div>
              </div>

              {/* Open Invoices Quick-Pick */}
              {(leadId || netsuiteId) && (loadingOpenInvoices || openInvoices.length > 0) && (
                <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        Open Invoices
                      </span>
                      {loadingOpenInvoices ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden="true" />
                      ) : (
                        <Badge
                          variant="outline"
                          className="h-5 px-1.5 text-[10px] font-medium bg-white text-slate-600 tabular-nums"
                        >
                          {openInvoices.length}
                        </Badge>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Click to populate Invoice #
                    </span>
                  </div>

                  {!loadingOpenInvoices && openInvoices.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto" role="list" aria-label="Open customer invoices">
                      {openInvoices.map((inv) => {
                        const isSelected =
                          invoiceNumber.trim().toUpperCase() === inv.invoiceNumber.toUpperCase();
                        const dateLabel = inv.dueDate || inv.invoiceDate;
                        const formattedDate =
                          dateLabel && !Number.isNaN(Date.parse(dateLabel))
                            ? new Date(dateLabel).toLocaleDateString('en-AU', {
                              day: 'numeric',
                              month: 'short',
                            })
                            : null;
                        return (
                          <button
                            key={inv.id}
                            type="button"
                            onClick={() => {
                              if (
                                invoiceNumber.trim().toUpperCase() !==
                                inv.invoiceNumber.trim().toUpperCase()
                              ) {
                                setQueriedLineItems([]);
                              }
                              setInvoiceNumber(inv.invoiceNumber);
                              if (errors.invoiceNumber) {
                                setErrors((prev) => ({ ...prev, invoiceNumber: undefined }));
                              }
                            }}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                              isSelected
                                ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b]'
                                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                            )}
                          >
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[#095c7b]" aria-hidden="true" />
                            )}
                            <span className="font-semibold tabular-nums">
                              {inv.invoiceNumber}
                            </span>
                            <span
                              className={cn(
                                'tabular-nums text-[11px]',
                                isSelected ? 'text-[#095c7b]' : 'text-slate-600'
                              )}
                            >
                              · ${inv.balance.toFixed(2)}
                            </span>
                            {formattedDate && (
                              <span className="text-[10px] opacity-70 tabular-nums">
                                ({inv.dueDate ? `Due ${formattedDate}` : formattedDate})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Queried Line Items from Selected Invoice */}
              {matchedOpenInvoice?.lineItems && matchedOpenInvoice.lineItems.length > 0 && (
                <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        Queried Invoice Line Items ({matchedOpenInvoice.invoiceNumber})
                      </span>
                      <Badge
                        variant="outline"
                        className="h-5 px-1.5 text-[10px] font-medium bg-white text-slate-600 tabular-nums"
                      >
                        {queriedLineItems.length}/{matchedOpenInvoice.lineItems.length} selected
                      </Badge>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Optional · select line items with incorrect rate, quantity, or customer query
                    </span>
                  </div>

                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {matchedOpenInvoice.lineItems.map((line) => {
                      const selected = queriedLineItems.find(
                        (q) => q.lineIndex === line.lineIndex
                      );
                      const isChecked = Boolean(selected);
                      return (
                        <div
                          key={`${matchedOpenInvoice.id}-line-${line.lineIndex}`}
                          className={cn(
                            'rounded-md border p-2.5 transition-colors',
                            isChecked
                              ? 'border-[#095c7b]/40 bg-white shadow-2xs'
                              : 'border-slate-200 bg-white/80 hover:border-slate-300'
                          )}
                        >
                          <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <Checkbox
                              checked={isChecked}
                              onCheckedChange={() => toggleQueriedLineItem(line)}
                              className="mt-0.5 data-[state=checked]:bg-[#095c7b] data-[state=checked]:border-[#095c7b]"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900 truncate">
                                  {line.service}
                                </span>
                                <span className="text-[11px] font-medium text-slate-700 tabular-nums shrink-0">
                                  Qty: {line.qty} × ${line.rate.toFixed(2)} = $
                                  {line.totalAmount.toFixed(2)}
                                </span>
                              </div>
                              {line.itemDetails && (
                                <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                                  {line.itemDetails}
                                </p>
                              )}
                            </div>
                          </label>

                          {selected && (
                            <div className="mt-2.5 pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <div className="sm:col-span-4">
                                <Label className="text-[10px] font-medium text-slate-600">
                                  Issue Type
                                </Label>
                                <select
                                  value={selected.issueType}
                                  onChange={(e) =>
                                    updateQueriedLineItem(line.lineIndex, {
                                      issueType: e.target.value as QueriedLineItemIssueType,
                                    })
                                  }
                                  className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#095c7b]"
                                >
                                  <option value="incorrect_rate">Incorrect Rate</option>
                                  <option value="incorrect_quantity">Incorrect Quantity</option>
                                  <option value="both">Rate &amp; Quantity</option>
                                  <option value="general_query">Line Item Query</option>
                                </select>
                              </div>

                              {(selected.issueType === 'incorrect_rate' ||
                                selected.issueType === 'both' ||
                                selected.issueType === 'general_query') && (
                                <div className="sm:col-span-2">
                                  <Label className="text-[10px] font-medium text-slate-600">
                                    Expected Rate ($)
                                  </Label>
                                  <Input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={selected.expectedRate ?? ''}
                                    onChange={(e) =>
                                      updateQueriedLineItem(line.lineIndex, {
                                        expectedRate:
                                          e.target.value === ''
                                            ? undefined
                                            : Number(e.target.value),
                                      })
                                    }
                                    placeholder={line.rate.toFixed(2)}
                                    className="mt-1 h-8 text-xs tabular-nums"
                                  />
                                </div>
                              )}

                              {(selected.issueType === 'incorrect_quantity' ||
                                selected.issueType === 'both' ||
                                selected.issueType === 'general_query') && (
                                <div className="sm:col-span-2">
                                  <Label className="text-[10px] font-medium text-slate-600">
                                    Expected Qty
                                  </Label>
                                  <Input
                                    type="number"
                                    step="1"
                                    min="0"
                                    value={selected.expectedQty ?? ''}
                                    onChange={(e) =>
                                      updateQueriedLineItem(line.lineIndex, {
                                        expectedQty:
                                          e.target.value === ''
                                            ? undefined
                                            : Number(e.target.value),
                                      })
                                    }
                                    placeholder={String(line.qty)}
                                    className="mt-1 h-8 text-xs tabular-nums"
                                  />
                                </div>
                              )}

                              <div
                                className={cn(
                                  selected.issueType === 'both' ||
                                    selected.issueType === 'general_query'
                                    ? 'sm:col-span-4'
                                    : 'sm:col-span-6'
                                )}
                              >
                                <Label className="text-[10px] font-medium text-slate-600">
                                  Line Note (Optional)
                                </Label>
                                <Input
                                  value={selected.notes ?? ''}
                                  onChange={(e) =>
                                    updateQueriedLineItem(line.lineIndex, {
                                      notes: e.target.value,
                                    })
                                  }
                                  placeholder="e.g. Customer says 8 pickups, billed 12"
                                  className="mt-1 h-8 text-xs"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="min-h-[20px] flex items-center justify-between gap-2">
                  <Label className="text-xs font-medium text-slate-700 leading-none">
                    Enquiry Type(s) <span className="text-rose-600">*</span>
                  </Label>
                  {canManageTypes && (
                    <button
                      type="button"
                      onClick={() => setManageTypesOpen(true)}
                      className="text-xs font-medium text-[#095c7b] hover:underline leading-none"
                    >
                      + Add / Edit Types
                    </button>
                  )}
                </div>
                <div className="mt-1.5">
                  <MultiSelectCombobox
                    options={enquiryTypeOptions}
                    selected={enquiryTypes}
                    onSelectedChange={(vals) =>
                      setEnquiryTypes(vals.length > 0 ? vals : ['other'])
                    }
                    placeholder="Select one or more types..."
                    searchPlaceholder="Search enquiry types..."
                    sortAlphabetically={false}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                <div>
                  <Label htmlFor="enquiry-first-contact-date" className="text-xs font-medium text-slate-700">
                    Date of 1st Customer Contact
                  </Label>
                  <Input
                    id="enquiry-first-contact-date"
                    type="date"
                    value={firstContactDate}
                    onChange={(e) => setFirstContactDate(e.target.value)}
                    className="mt-1.5 h-10"
                  />
                </div>
                <div>
                  <Label htmlFor="enquiry-next-step" className="text-xs font-medium text-slate-700">
                    Next Step / Comments <span className="text-slate-400 font-normal">(Optional)</span>
                  </Label>
                  <Input
                    id="enquiry-next-step"
                    value={nextStepComments}
                    onChange={(e) => setNextStepComments(e.target.value)}
                    placeholder="e.g. Sent to franchisee to verify pickup..."
                    className="mt-1.5 h-10"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="enquiry-summary" className="text-xs font-medium text-slate-700">
                  What did the customer ask? <span className="text-rose-600">*</span>
                </Label>
                <Textarea
                  ref={summaryRef}
                  id="enquiry-summary"
                  value={summary}
                  onChange={(e) => {
                    setSummary(e.target.value);
                    if (errors.summary) {
                      setErrors((prev) => ({ ...prev, summary: undefined }));
                    }
                  }}
                  placeholder="Briefly describe the invoice question, missed service, rate query, or customer feedback..."
                  rows={3}
                  aria-invalid={Boolean(errors.summary)}
                  aria-describedby={errors.summary ? 'enquiry-summary-error' : undefined}
                  className={cn(
                    'mt-1.5 resize-y',
                    errors.summary && 'border-rose-500 focus-visible:ring-rose-500'
                  )}
                />
                {errors.summary && (
                  <p id="enquiry-summary-error" className="mt-1 text-xs text-rose-600">
                    {errors.summary}
                  </p>
                )}
              </div>

              <ProofAttachmentsInput
                attachments={proofAttachments}
                onChange={setProofAttachments}
                customerKey={leadId || netsuiteId || companyName.trim() || 'general'}
                uploadedBy={userProfile?.displayName || user?.email || undefined}
                disabled={submitting}
                onUploadingChange={setUploadingProof}
              />
            </section>

            {/* Section 3: Account Spend & Fuel Surcharge (Surcharge fields focus when Fuel Surcharge is selected) */}
            <section
              className="space-y-3 pt-1 border-t border-slate-100"
              aria-labelledby="section-financial-rates"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <DollarSign aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b]" />
                  <span id="section-financial-rates">
                    {enquiryTypes.includes('fuel_surcharge')
                      ? 'Account Spend & Fuel Surcharge'
                      : 'Account Spend'}
                  </span>
                </div>

                {enquiryTypes.includes('fuel_surcharge') && rateDeltaPoints > 0 && (
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800 tabular-nums">
                    <span>-{rateDeltaPoints.toFixed(1)}% pts offer</span>
                    {estimatedConcession > 0 && (
                      <span className="text-emerald-700">
                        (est. ${estimatedConcession.toFixed(2)}/mo)
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div
                className={cn(
                  'grid grid-cols-1 gap-3.5 items-start',
                  enquiryTypes.includes('fuel_surcharge') ? 'sm:grid-cols-3' : 'sm:grid-cols-1'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-1 min-h-[18px]">
                    <Label htmlFor="enquiry-monthly-spend" className="text-xs font-medium text-slate-700 leading-none">
                      Monthly Spend <span className="text-slate-400 font-normal">(Inc GST)</span>
                    </Label>
                    {isSpendManuallyEdited && spendAvgMeta?.source === 'invoice_net' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMonthlySpend(String(spendAvgMeta.avgMonthlyInvoice.toFixed(2)));
                          setIsSpendManuallyEdited(false);
                        }}
                        className="text-[11px] font-medium text-[#095c7b] hover:underline cursor-pointer leading-none"
                      >
                        Reset to avg
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400"
                    >
                      $
                    </span>
                    <Input
                      id="enquiry-monthly-spend"
                      type="number"
                      min="0"
                      step="0.01"
                      value={monthlySpend}
                      onChange={(e) => {
                        setMonthlySpend(e.target.value);
                        setIsSpendManuallyEdited(true);
                      }}
                      className="pl-7 pr-8 tabular-nums"
                    />
                    {loadingSpendAvg && (
                      <Loader2
                        aria-hidden="true"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin text-slate-400"
                      />
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 leading-tight">
                    {loadingSpendAvg
                      ? 'Calculating 12-mo avg (Inc GST)...'
                      : spendAvgMeta?.source === 'invoice_net' && spendAvgMeta.monthsFound > 0
                        ? isSpendManuallyEdited
                          ? `Edited · 12-mo avg is $${spendAvgMeta.avgMonthlyInvoice.toFixed(2)}`
                          : `Avg of last ${spendAvgMeta.monthsFound} ${spendAvgMeta.monthsFound === 1 ? 'month' : 'months'} (Inc GST)`
                        : '12-mo avg Inc GST · Accounts at $500+/mo automatically involve Customer Success'}
                  </p>
                </div>

                {enquiryTypes.includes('fuel_surcharge') && (
                  <>
                    <div>
                      <div className="flex items-center min-h-[18px]">
                        <Label htmlFor="enquiry-current-rate" className="text-xs font-medium text-slate-700 leading-none">
                          Current Surcharge
                        </Label>
                      </div>
                      <div className="relative mt-1.5">
                        <Input
                          id="enquiry-current-rate"
                          type="number"
                          min="0"
                          step="0.1"
                          value={currentRate}
                          onChange={(e) => setCurrentRate(e.target.value)}
                          className="pr-7 tabular-nums"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400"
                        >
                          %
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center min-h-[18px]">
                        <Label htmlFor="enquiry-offered-rate" className="text-xs font-medium text-slate-700 leading-none">
                          Offered Surcharge
                        </Label>
                      </div>
                      <div className="relative mt-1.5">
                        <Input
                          id="enquiry-offered-rate"
                          type="number"
                          min="0"
                          step="0.1"
                          value={offeredRate}
                          onChange={(e) => setOfferedRate(e.target.value)}
                          placeholder="22.8"
                          className="pr-7 tabular-nums"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400"
                        >
                          %
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {enquiryTypes.includes('fuel_surcharge') && surchargeImpact.hasSpend && (
                <div
                  role="status"
                  aria-atomic="true"
                  className="rounded-lg border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums"
                >
                  <div>
                    <div className="text-[11px] text-slate-500">
                      Current FS ({Number(currentRate || 0).toFixed(1)}%)
                    </div>
                    <div className="font-semibold text-slate-800 mt-0.5">
                      ${surchargeImpact.currentFs.toFixed(2)}/mo
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">
                      New FS ({Number(offeredRate || 0).toFixed(1)}%)
                    </div>
                    <div className="font-semibold text-[#095c7b] mt-0.5">
                      ${surchargeImpact.newFs.toFixed(2)}/mo
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">New Est. Spend</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      ${surchargeImpact.newMonthlySpend.toFixed(2)}/mo
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Monthly Diff</div>
                    <div
                      className={cn(
                        'font-semibold mt-0.5',
                        surchargeImpact.monthlyDiff <= 0 ? 'text-emerald-700' : 'text-amber-700'
                      )}
                    >
                      {surchargeImpact.monthlyDiff <= 0 ? '-' : '+'}$
                      {Math.abs(surchargeImpact.monthlyDiff).toFixed(2)}/mo
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Section 4: Who Needs to Act? */}
            <section
              aria-labelledby="section-escalation-routing"
              className={cn(
                'rounded-xl border p-4 space-y-3.5 transition-colors',
                sarahEval.isStraightToSarah
                  ? 'border-rose-200 bg-rose-50/40'
                  : 'border-slate-200 bg-slate-50/70'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-700">
                  <ShieldAlert
                    aria-hidden="true"
                    className={cn(
                      'h-3.5 w-3.5',
                      sarahEval.isStraightToSarah ? 'text-rose-600' : 'text-[#095c7b]'
                    )}
                  />
                  <span id="section-escalation-routing">Who Needs to Act?</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {parallelEval.isParallelOwnership && (
                    <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full border bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25">
                      Shared: CS + Finance
                    </span>
                  )}
                  <span
                    className={cn(
                      'text-[11px] font-medium px-2.5 py-0.5 rounded-full border',
                      sarahEval.isStraightToSarah
                        ? 'bg-rose-100 text-rose-800 border-rose-200'
                        : 'bg-white text-slate-700 border-slate-200'
                    )}
                  >
                    {sarahEval.isStraightToSarah ? 'Sends to Customer Success' : 'Handled by Finance'}
                  </span>
                </div>
              </div>

              <div
                className={cn(
                  'rounded-xl border p-3.5 transition-colors',
                  enableFinanceChaseAlongsideCs || parallelEval.needsFinanceFranchiseeTrack
                    ? 'border-[#095c7b]/40 bg-white shadow-2xs'
                    : 'border-slate-200 bg-white/80'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <label
                    htmlFor="parallel-finance-chase"
                    className="space-y-0.5 cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <UserCheck
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          enableFinanceChaseAlongsideCs || parallelEval.needsFinanceFranchiseeTrack
                            ? 'text-[#095c7b]'
                            : 'text-slate-500'
                        )}
                        aria-hidden="true"
                      />
                      <span>Keep following up with the franchisee too</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Finance will keep chasing the franchisee for missed services, extra
                      charges, or rate checks while Customer Success handles the customer.
                    </p>
                  </label>
                  <Switch
                    id="parallel-finance-chase"
                    checked={
                      enableFinanceChaseAlongsideCs || parallelEval.needsFinanceFranchiseeTrack
                    }
                    onCheckedChange={(c) => setEnableFinanceChaseAlongsideCs(Boolean(c))}
                    className="shrink-0 mt-0.5 data-[state=checked]:bg-[#095c7b]"
                  />
                </div>
              </div>

              {sarahEval.isStraightToSarah && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-start gap-2.5 rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 leading-relaxed">
                    <AlertTriangle
                      aria-hidden="true"
                      className="h-4 w-4 text-rose-600 shrink-0 mt-0.5"
                    />
                    <div>
                      <strong className="font-semibold">
                        Customer Success Escalation Recommended:
                      </strong>{' '}
                      {sarahEval.reasons.map((r) => STRAIGHT_TO_SARAH_LABELS[r]).join(', ')}.
                      You can escalate to Customer Success via Resolve / Escalate, or log / email the customer directly.
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="enquiry-cs-assignee" className="text-xs font-medium text-slate-700">
                      Assign to Customer Success User
                    </Label>
                    <div className="mt-1.5">
                      <SearchableSelect
                        id="enquiry-cs-assignee"
                        value={selectedCsEmail}
                        onValueChange={setSelectedCsEmail}
                        options={csUsers.map((u) => ({
                          value: u.email,
                          label: u.displayName,
                          sublabel: u.email,
                        }))}
                        placeholder="Select Customer Success user..."
                        triggerClassName="bg-white"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>
        ) : step === 'compose_email' ? (
          /* Step 2: Email Template & Recipients */
          <div className="px-6 py-5 overflow-y-auto flex-1 space-y-5">
            {composeMode === 'apply_offer' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-center justify-between gap-3">
                <label
                  htmlFor="toggle-send-customer-email"
                  className="flex items-center gap-2.5 cursor-pointer select-none"
                >
                  <Checkbox
                    id="toggle-send-customer-email"
                    checked={sendCustomerEmail}
                    onCheckedChange={(checked) => setSendCustomerEmail(Boolean(checked))}
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      Send confirmation email to customer
                    </div>
                    <div className="text-xs text-slate-500">
                      Uncheck to update Firestore &amp; NetSuite (1900) without emailing the customer.
                    </div>
                  </div>
                </label>
              </div>
            )}

            {(composeMode === 'send_email' || sendCustomerEmail) && (
              <>
                {/* Template Picker (Fuel Surcharge Templates campaign bucket) */}
                <section className="space-y-2.5" aria-labelledby="section-template-picker">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <Mail aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b]" />
                      <span id="section-template-picker">
                        1. Email Template (Fuel Surcharge Templates)
                      </span>
                    </div>
                    {loadingTemplates && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
                        Loading templates...
                      </span>
                    )}
                  </div>

                  {campaignTemplates.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {campaignTemplates.map((tpl) => {
                        const isSelected = selectedTemplate === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSelectedTemplate(tpl.id);
                              setIsSubjectManuallyEdited(false);
                            }}
                            className={cn(
                              'text-left rounded-xl border p-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              isSelected
                                ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]/30'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                            )}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-xs font-semibold text-slate-900 truncate">
                                {tpl.name}
                              </span>
                              {isSelected && (
                                <CheckCircle2
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 text-[#095c7b] shrink-0"
                                />
                              )}
                            </div>
                            <p className="mt-1 text-[11px] text-slate-500 truncate">
                              {tpl.subject
                                ? compileDialogTemplateStrings(tpl.subject, '').subject
                                : 'No subject'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <button
                        type="button"
                        aria-pressed={selectedTemplate === 'standard_explanation'}
                        onClick={() => setSelectedTemplate('standard_explanation')}
                        className={cn(
                          'text-left rounded-xl border p-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          selectedTemplate === 'standard_explanation'
                            ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-slate-900">
                            Standard Explanation
                          </span>
                          {selectedTemplate === 'standard_explanation' && (
                            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                          Explains the {Number(currentRate || 32.8).toFixed(1)}% Fuel Surcharge without a discount.
                        </p>
                      </button>

                      <button
                        type="button"
                        aria-pressed={selectedTemplate === 'offer_22_8'}
                        onClick={() => setSelectedTemplate('offer_22_8')}
                        className={cn(
                          'text-left rounded-xl border p-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          selectedTemplate === 'offer_22_8'
                            ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-slate-900">
                            Rate Offer ({Number(offeredRate || 22.8).toFixed(1)}%)
                          </span>
                          {selectedTemplate === 'offer_22_8' && (
                            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                          Sends the {Number(offeredRate || 22.8).toFixed(1)}% offer with Accept / Decline buttons.
                        </p>
                      </button>

                      <button
                        type="button"
                        aria-pressed={selectedTemplate === 'offer_accepted_confirmation'}
                        onClick={() => setSelectedTemplate('offer_accepted_confirmation')}
                        className={cn(
                          'text-left rounded-xl border p-3 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          selectedTemplate === 'offer_accepted_confirmation'
                            ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]/30'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-slate-900">
                            Rate Updated Confirmation
                          </span>
                          {selectedTemplate === 'offer_accepted_confirmation' && (
                            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                          Confirms the Fuel Surcharge is now updated to {Number(offeredRate || 22.8).toFixed(1)}%.
                        </p>
                      </button>
                    </div>
                  )}
                </section>

                {/* Existing Company Contacts */}
                <section className="space-y-2.5 pt-1 border-t border-slate-100" aria-labelledby="section-company-contacts">
                  <div className="flex items-center justify-between gap-2 pt-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <Users aria-hidden="true" className="h-3.5 w-3.5 text-[#095c7b]" />
                      <span id="section-company-contacts">2. Company Record Contacts</span>
                    </div>
                    {loadingContacts && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" />
                        Loading contacts...
                      </span>
                    )}
                  </div>

                  {mergedContactOptions.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {mergedContactOptions.map((contact) => {
                        const inTo = toRecipients.some(
                          (e) => e.toLowerCase() === contact.email.toLowerCase()
                        );
                        const inCc = ccRecipients.some(
                          (e) => e.toLowerCase() === contact.email.toLowerCase()
                        );
                        return (
                          <div
                            key={contact.email}
                            className={cn(
                              'inline-flex items-center rounded-lg border text-xs transition-colors overflow-hidden',
                              inTo
                                ? 'border-[#1A3D33] bg-[#1A3D33]/5 text-[#1A3D33]'
                                : 'border-slate-200 bg-white text-slate-700'
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => toggleContactInTo(contact.email)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-slate-100/70 cursor-pointer text-left"
                            >
                              <span
                                className={cn(
                                  'inline-flex h-4 w-4 items-center justify-center rounded border text-[10px]',
                                  inTo
                                    ? 'bg-[#1A3D33] border-[#1A3D33] text-white'
                                    : 'border-slate-300 bg-white'
                                )}
                              >
                                {inTo && <Check aria-hidden="true" className="h-2.5 w-2.5" />}
                              </span>
                              <span className="font-medium">
                                {contact.name ? `${contact.name} · ` : ''}
                                {contact.email}
                              </span>
                              {contact.role && (
                                <span className="text-[10px] text-slate-400">({contact.role})</span>
                              )}
                            </button>
                            {!inTo && !inCc && (
                              <button
                                type="button"
                                onClick={() => addContactToCc(contact.email)}
                                className="px-2 py-1.5 border-l border-slate-200 text-[11px] font-medium text-slate-500 hover:text-[#095c7b] hover:bg-slate-50 cursor-pointer"
                                title={`Add ${contact.email} to CC`}
                              >
                                +CC
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    !loadingContacts && (
                      <p className="text-xs text-slate-500">
                        No saved email contacts found on this company record. Add an email address below.
                      </p>
                    )
                  )}
                </section>

                {/* To & CC Recipients */}
                <section className="space-y-3.5 pt-1 border-t border-slate-100" aria-labelledby="section-recipients">
                  <div className="pt-3">
                    <Label htmlFor="enquiry-add-to-email" className="text-xs font-medium text-slate-700">
                      To Recipients <span className="text-rose-600">*</span>
                    </Label>

                    {toRecipients.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {toRecipients.map((email) => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-800"
                          >
                            {email}
                            <button
                              type="button"
                              aria-label={`Remove ${email} from To`}
                              onClick={() =>
                                setToRecipients((prev) => prev.filter((e) => e !== email))
                              }
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2 mt-1.5">
                      <Input
                        ref={toInputRef}
                        id="enquiry-add-to-email"
                        type="email"
                        value={newToEmail}
                        onChange={(e) => {
                          setNewToEmail(e.target.value);
                          if (errors.newToEmail) {
                            setErrors((prev) => ({ ...prev, newToEmail: undefined }));
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            addEmailToTarget(newToEmail, 'to');
                          }
                        }}
                        placeholder="Type a new email address and press Enter..."
                        aria-invalid={Boolean(errors.newToEmail || errors.toRecipients)}
                        className={cn(
                          (errors.newToEmail || errors.toRecipients) &&
                          'border-rose-500 focus-visible:ring-rose-500'
                        )}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="default"
                        onClick={() => addEmailToTarget(newToEmail, 'to')}
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        Add
                      </Button>
                    </div>
                    {(errors.newToEmail || errors.toRecipients) && (
                      <p className="mt-1 text-xs text-rose-600">
                        {errors.newToEmail || errors.toRecipients}
                      </p>
                    )}
                  </div>

                  <EmailAttachmentsInput
                    attachments={emailAttachments}
                    onChange={setEmailAttachments}
                    disabled={submitting}
                  />

                  <div>
                    <Label htmlFor="enquiry-add-cc-email" className="text-xs font-medium text-slate-700">
                      CC Recipients <span className="text-slate-400 font-normal">(Optional)</span>
                    </Label>

                    {ccRecipients.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {ccRecipients.map((email) => (
                          <span
                            key={email}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700"
                          >
                            {email}
                            <button
                              type="button"
                              aria-label={`Remove ${email} from CC`}
                              onClick={() =>
                                setCcRecipients((prev) => prev.filter((e) => e !== email))
                              }
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2 mt-1.5">
                      <Input
                        id="enquiry-add-cc-email"
                        type="email"
                        value={newCcEmail}
                        onChange={(e) => {
                          setNewCcEmail(e.target.value);
                          if (errors.newCcEmail) {
                            setErrors((prev) => ({ ...prev, newCcEmail: undefined }));
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault();
                            addEmailToTarget(newCcEmail, 'cc');
                          }
                        }}
                        placeholder="Add CC email (e.g. franchisee or manager)..."
                        aria-invalid={Boolean(errors.newCcEmail)}
                        className={cn(
                          errors.newCcEmail && 'border-rose-500 focus-visible:ring-rose-500'
                        )}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="default"
                        onClick={() => addEmailToTarget(newCcEmail, 'cc')}
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        Add
                      </Button>
                    </div>
                    {errors.newCcEmail && (
                      <p className="mt-1 text-xs text-rose-600">{errors.newCcEmail}</p>
                    )}
                  </div>

                  <div>
                    <Label htmlFor="enquiry-email-subject" className="text-xs font-medium text-slate-700">
                      Email Subject
                    </Label>
                    <Input
                      id="enquiry-email-subject"
                      value={emailSubject}
                      onChange={(e) => {
                        setEmailSubject(e.target.value);
                        setIsSubjectManuallyEdited(true);
                      }}
                      className="mt-1.5"
                    />
                  </div>

                  <div>
                    <Label htmlFor="enquiry-custom-message" className="text-xs font-medium text-slate-700">
                      Additional Note <span className="text-slate-400 font-normal">(Optional)</span>
                    </Label>
                    <Textarea
                      id="enquiry-custom-message"
                      value={customMessage}
                      onChange={(e) => setCustomMessage(e.target.value)}
                      placeholder="Optional personal note to include in the email..."
                      rows={2}
                      className="mt-1.5 resize-y"
                    />
                  </div>

                  {selectedCampaignTpl && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-medium text-slate-700">
                          Email Preview
                        </Label>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setShowEmailPreview((v) => !v)}
                          className="h-7 px-2 text-xs text-[#095c7b]"
                        >
                          {showEmailPreview ? 'Hide Preview' : 'Show Preview'}
                        </Button>
                      </div>
                      {showEmailPreview && (
                        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                          <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 text-xs flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px] mr-2">
                                Subject:
                              </span>
                              <span className="font-semibold text-slate-900 break-words">
                                {compiledDialogEmailPreview.subject}
                              </span>
                            </div>
                            <span className="shrink-0 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                              Live Preview
                            </span>
                          </div>
                          <iframe
                            title="Email Template Preview"
                            srcDoc={compiledDialogEmailPreview.html}
                            sandbox="allow-same-origin"
                            className="w-full h-[280px] border-0 bg-white"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        ) : (
          /* Step 2 (Escalate): Customer Success Request Type & Assignee */
          <div className="px-6 py-5 overflow-y-auto flex-1 space-y-5">
            <section className="space-y-2.5" aria-labelledby="section-cs-request-type">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5 text-rose-600" />
                <span id="section-cs-request-type">1. Customer Success Request Type</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  aria-pressed={csRequestChoice === 'request_cancellation'}
                  onClick={() => setCsRequestChoice('request_cancellation')}
                  className={cn(
                    'text-left rounded-xl border p-3.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    csRequestChoice === 'request_cancellation'
                      ? 'border-rose-500 bg-rose-50/70 ring-1 ring-rose-300'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      Request Cancellation
                    </span>
                    {csRequestChoice === 'request_cancellation' && (
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-rose-600 shrink-0" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    Logs a Cancellation Request in Customer Success &amp; marks account for CS retention.
                  </p>
                </button>

                <button
                  type="button"
                  aria-pressed={csRequestChoice === 'request_service_change'}
                  onClick={() => setCsRequestChoice('request_service_change')}
                  className={cn(
                    'text-left rounded-xl border p-3.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    csRequestChoice === 'request_service_change'
                      ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      Request Service Change
                    </span>
                    {csRequestChoice === 'request_service_change' && (
                      <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-[#095c7b] shrink-0" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    Logs a Change of Service Request in Customer Success for service adjustments.
                  </p>
                </button>
              </div>
            </section>

            <section className="space-y-3 pt-1 border-t border-slate-100" aria-labelledby="section-cs-assignee">
              <div className="pt-3">
                <Label htmlFor="enquiry-cs-step-assignee" className="text-xs font-medium text-slate-700">
                  2. Assign to Customer Success User
                </Label>
                <div className="mt-1.5">
                  <SearchableSelect
                    id="enquiry-cs-step-assignee"
                    value={selectedCsEmail}
                    onValueChange={setSelectedCsEmail}
                    options={csUsers.map((u) => ({
                      value: u.email,
                      label: u.displayName,
                      sublabel: u.email,
                    }))}
                    placeholder="Select Customer Success user..."
                    triggerClassName="bg-white"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-700">Email Notification Summary</div>
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">To:</span>{' '}
                  {csUsers.find((u) => u.email === selectedCsEmail)?.displayName || 'Sarah Hart'} (
                  {selectedCsEmail})
                </div>
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">CC:</span> Alexandra Bathman
                  (alexandra.bathman@mailplus.com.au)
                </div>
                <div className="text-slate-500 pt-0.5">
                  Creates a{' '}
                  <span className="font-medium text-slate-700">
                    {csRequestChoice === 'request_cancellation'
                      ? 'Cancellation'
                      : 'Change of Service'}
                  </span>{' '}
                  CS Request and sends the <span className="font-mono text-[11px]">[Accounts Escalation]</span> notification email.
                </div>
              </div>

              <div>
                <Label htmlFor="enquiry-cs-escalation-notes" className="text-xs font-medium text-slate-700">
                  Escalation Notes for CS Team
                </Label>
                <Textarea
                  id="enquiry-cs-escalation-notes"
                  value={escalationNotes}
                  onChange={(e) => setEscalationNotes(e.target.value)}
                  placeholder="Context for Sarah & the Customer Success team..."
                  rows={3}
                  className="mt-1.5 resize-y"
                />
              </div>
            </section>
          </div>
        )}

        {/* Sticky Footer */}
        <DialogFooter className="px-6 py-3.5 border-t border-slate-200/80 bg-slate-50/80 shrink-0 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          {step === 'details' ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-3 text-xs font-medium text-slate-500 hover:text-slate-900"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Cancel
              </Button>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 px-3 text-xs font-medium border-slate-200 bg-white text-slate-700 hover:bg-slate-50 gap-1.5"
                      disabled={submitting}
                    >
                      {submittingAction === 'resolved_full_rate' && (
                        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Resolve / Escalate
                      <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72 p-1.5">
                    <DropdownMenuItem
                      onClick={() => handleSubmit('resolved_full_rate')}
                      className="flex items-start gap-2.5 px-2.5 py-2 cursor-pointer rounded-md"
                    >
                      <CheckCircle2
                        aria-hidden="true"
                        className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Resolved at Full Rate
                        </div>
                        <div className="text-[11px] text-slate-500 leading-snug">
                          Customer kept current rate · closes enquiry
                        </div>
                      </div>
                    </DropdownMenuItem>

                    <DropdownMenuItem
                      onClick={() => handleProceedToEmailStep('apply_offer')}
                      className="flex items-start gap-2.5 px-2.5 py-2 cursor-pointer rounded-md"
                    >
                      <Check
                        aria-hidden="true"
                        className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-semibold text-[#095c7b]">
                          Apply{' '}
                          {offeredRate !== ''
                            ? Number(offeredRate)
                            : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE}
                          % &amp; Close
                        </div>
                        <div className="text-[11px] text-slate-500 leading-snug">
                          Updates company record &amp; syncs NetSuite (1900)
                        </div>
                      </div>
                    </DropdownMenuItem>

                    <DropdownMenuSeparator className="my-1" />

                    <DropdownMenuItem
                      onClick={handleProceedToEscalateStep}
                      className="flex items-start gap-2.5 px-2.5 py-2 cursor-pointer rounded-md text-rose-700 focus:text-rose-800 focus:bg-rose-50"
                    >
                      <ShieldAlert
                        aria-hidden="true"
                        className="h-4 w-4 text-rose-600 shrink-0 mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-semibold">
                          Escalate to Customer Success
                        </div>
                        <div className="text-[11px] text-rose-600/80 leading-snug">
                          Creates CS request &amp; emails Sarah (CC: Alex)
                        </div>
                      </div>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 px-3 text-xs font-medium border-slate-200 bg-white text-slate-700 hover:bg-slate-50 gap-1.5"
                  disabled={submitting}
                  onClick={() => handleSubmit('log_only')}
                >
                  {submittingAction === 'log_only' && (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Log Only
                </Button>

                <Button
                  type="button"
                  size="sm"
                  className="h-9 px-3.5 text-xs font-semibold gap-1.5"
                  disabled={submitting}
                  onClick={() => handleProceedToEmailStep('send_email')}
                >
                  <Send aria-hidden="true" className="h-3.5 w-3.5" />
                  Log &amp; Choose Email
                </Button>
              </div>
            </>
          ) : step === 'compose_email' ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep('details')}
                disabled={submitting}
              >
                <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                Back to Details
              </Button>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={submitting}
                  onClick={() =>
                    handleSubmit(
                      composeMode === 'apply_offer'
                        ? 'apply_new_offer'
                        : selectedTemplate === 'offer_22_8'
                          ? 'send_offer'
                          : 'send_standard',
                      true
                    )
                  }
                >
                  {submitting ? (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  ) : composeMode === 'apply_offer' && !sendCustomerEmail ? (
                    <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  ) : (
                    <Send aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                  {composeMode === 'apply_offer'
                    ? sendCustomerEmail
                      ? `Apply ${offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE}% & Send Email`
                      : `Apply ${offeredRate !== '' ? Number(offeredRate) : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE}% & Close (No Email)`
                    : 'Log & Send Email'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStep('details')}
                disabled={submitting}
              >
                <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                Back to Details
              </Button>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  disabled={submitting}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={submitting}
                  onClick={() => handleSubmit('escalate_sarah')}
                >
                  {submitting ? (
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                  Confirm &amp; Escalate to CS
                </Button>
              </div>
            </>
          )}
        </DialogFooter>
      </DialogContent>
      {canManageTypes && (
        <ManageEnquiryTypesDialog
          open={manageTypesOpen}
          onOpenChange={setManageTypesOpen}
          onUpdated={(types) => setTypeConfigs(types)}
        />
      )}
    </Dialog>
  );
}
