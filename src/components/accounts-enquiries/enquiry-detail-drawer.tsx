'use client';
import { authFetch } from '@/lib/auth-fetch';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import {
  EmailAttachmentsInput,
  EmailAttachmentItem,
} from './email-attachments-input';
import { ProofAttachmentsInput } from './proof-attachments-input';
import { InvoiceCreditDrawer } from '@/components/invoices/invoice-credit-drawer';
import type { SearchableInvoiceItem } from '@/app/api/invoices/search/route';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { canDeleteAccountsEnquiry } from '@/lib/lead-permissions';
import {
  AccountsEnquiry,
  AccountsEnquiryTypeConfig,
  SarahFollowUpOutcome,
} from '@/lib/accounts-enquiry-types';
import {
  compileEnquiryEmailContent,
  DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
  ENQUIRY_TYPE_LABELS,
  estimateMonthlyConcessionDollars,
  FINAL_CLOSED_STATUSES,
  formatMultiCustomerLabel,
  formatOwnerWithUserName,
  getEnquiryOwnerUserName,
  getEnquiryTypeLabel,
  getEnquiryTypes,
  getStatusMetadata,
  STRAIGHT_TO_SARAH_LABELS,
  wrapEnquiryEmailHtmlForPreview,
} from '@/lib/accounts-enquiry-helper';
import {
  getTelephonyProviderLabel,
  initiateOutboundCall,
  resolveUserTelephonyProvider,
} from '@/lib/telephony';
import { MobileCallQrButton } from '@/components/telephony/mobile-call-qr-button';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCheck2,
  Loader2,
  Mail,
  Network,
  Phone,
  PhoneCall,
  Plus,
  ReceiptText,
  Send,
  ShieldAlert,
  UserCheck,
  Users,
  Pencil,
  MessageSquarePlus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

export interface EnquiryDetailPanelProps {
  enquiry: AccountsEnquiry | null;
  onUpdated: (updated: AccountsEnquiry) => void;
  onDeleted?: (deletedId: string) => void;
  onClose?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string;
  /** Used when rendered inside an always-mounted drawer; defaults to true for inline panel */
  active?: boolean;
  defaultEditMode?: boolean;
}

interface EnquiryDetailDrawerProps {
  enquiry: AccountsEnquiry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated: (updated: AccountsEnquiry) => void;
  onDeleted?: (deletedId: string) => void;
}

type ActionTab = 'email' | 'escalate' | 'resolve';
type ResolutionMode = 'current_rate' | 'offered_rate' | 'credit_issued' | 'close_no_change';
type ResolutionMethod = 'phone' | 'email_yes' | 'franchisee_honoured';

export function EnquiryDetailPanel({
  enquiry,
  onUpdated,
  onDeleted,
  onClose,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  positionLabel,
  active = true,
  defaultEditMode = false,
}: EnquiryDetailPanelProps) {
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Tab & resolution state
  const [activeTab, setActiveTab] = useState<ActionTab>('email');
  const [resolutionMode, setResolutionMode] = useState<ResolutionMode>('current_rate');
  const [resolutionMethod, setResolutionMethod] = useState<ResolutionMethod>('phone');
  const [sendConfirmEmail, setSendConfirmEmail] = useState(true);
  const [responseDate, setResponseDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [resolveNotes, setResolveNotes] = useState('');
  const [resolveNotesTouched, setResolveNotesTouched] = useState(false);
  const [csFollowUpNotes, setCsFollowUpNotes] = useState('');
  const [franchiseeOutcomeNotes, setFranchiseeOutcomeNotes] = useState('');
  const [escalateNotes, setEscalateNotes] = useState('');
  const [adminOverrideNotes, setAdminOverrideNotes] = useState('');
  const [confirmAdminCancel, setConfirmAdminCancel] = useState(false);

  // Email & offer state
  const [emailTo, setEmailTo] = useState('');
  const [emailCc, setEmailCc] = useState('');
  const [companyContacts, setCompanyContacts] = useState<
    Array<{ email: string; name?: string; role?: string }>
  >([]);
  const [showEmailPreview, setShowEmailPreview] = useState(true);
  const [customerEmailAttachments, setCustomerEmailAttachments] = useState<
    EmailAttachmentItem[]
  >([]);
  const [franchiseeEmailAttachments, setFranchiseeEmailAttachments] = useState<
    EmailAttachmentItem[]
  >([]);
  const [emailTouched, setEmailTouched] = useState(false);
  const [offeredRateInput, setOfferedRateInput] = useState('22.8');
  const [campaignTemplates, setCampaignTemplates] = useState<
    Array<{ id: string; name: string; subject: string; body: string }>
  >([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedCampaignTemplateId, setSelectedCampaignTemplateId] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [isEmailSubjectEdited, setIsEmailSubjectEdited] = useState(false);

  // Close & Resolve optional email composer state
  const [resolveEmailMode, setResolveEmailMode] = useState<'template' | 'custom'>('template');
  const [resolveSelectedTemplateId, setResolveSelectedTemplateId] = useState('');
  const [resolveToRecipients, setResolveToRecipients] = useState<string[]>([]);
  const [resolveCcRecipients, setResolveCcRecipients] = useState<string[]>([]);
  const [resolveNewToEmail, setResolveNewToEmail] = useState('');
  const [resolveNewCcEmail, setResolveNewCcEmail] = useState('');
  const [resolveEmailInputError, setResolveEmailInputError] = useState<{ to?: string; cc?: string }>({});
  const [resolveEmailSubject, setResolveEmailSubject] = useState('');
  const [resolveEmailSubjectEdited, setResolveEmailSubjectEdited] = useState(false);
  const [resolveCustomBody, setResolveCustomBody] = useState('');
  const [resolveCustomBodyEdited, setResolveCustomBodyEdited] = useState(false);
  const [resolveShowPreview, setResolveShowPreview] = useState(true);
  const [resolveEmailAttachments, setResolveEmailAttachments] = useState<EmailAttachmentItem[]>([]);

  // Non-Fuel Surcharge Credit Resolution state
  const [customerInvoices, setCustomerInvoices] = useState<SearchableInvoiceItem[]>([]);
  const [loadingCustomerInvoices, setLoadingCustomerInvoices] = useState(false);
  const [selectedCreditInvoiceDocId, setSelectedCreditInvoiceDocId] = useState('');
  const [creditDrawerOpen, setCreditDrawerOpen] = useState(false);
  const [resolveCreditMemoNumber, setResolveCreditMemoNumber] = useState('');
  const [resolveCreditMemoId, setResolveCreditMemoId] = useState('');
  const [resolveCreditAmount, setResolveCreditAmount] = useState('');

  // Follow-up & escalation state
  const [followUpMethod, setFollowUpMethod] = useState<'phone' | 'email'>('phone');
  const [csUsers, setCsUsers] = useState<
    Array<{ uid: string; displayName: string; email: string }>
  >([
    {
      uid: 'sarah-hart',
      displayName: 'Sarah Hart',
      email: 'sarah.hart@mailplus.com.au',
    },
  ]);
  const [selectedCsEmail, setSelectedCsEmail] = useState('sarah.hart@mailplus.com.au');

  // Franchisee chase & email state
  const [chaseMethod, setChaseMethod] = useState<'phone' | 'email' | 'sms'>('phone');
  const [chaseNotes, setChaseNotes] = useState('');
  const [franchiseeToEmail, setFranchiseeToEmail] = useState('');
  const [franchiseeInfo, setFranchiseeInfo] = useState<{
    franchiseeId?: string;
    franchiseeName?: string;
    franchiseeContact?: string;
    franchiseeEmail?: string;
    franchiseeMobile?: string;
  } | null>(null);
  const [franchiseeEmailFrom, setFranchiseeEmailFrom] = useState('accounts@mailplus.com.au');
  const [franchiseeEmailTemplate, setFranchiseeEmailTemplate] = useState<
    'next_service_followup' | 'urgent_second_chase' | 'custom'
  >('next_service_followup');
  const [franchiseeEmailSubject, setFranchiseeEmailSubject] = useState('');
  const [franchiseeEmailBody, setFranchiseeEmailBody] = useState('');
  const [typeConfigs, setTypeConfigs] = useState<AccountsEnquiryTypeConfig[]>([]);
  const [editingTypes, setEditingTypes] = useState(false);
  const [draftEnquiryTypes, setDraftEnquiryTypes] = useState<string[]>([]);
  const [editEnquiryOpen, setEditEnquiryOpen] = useState(defaultEditMode);
  const [draftSummary, setDraftSummary] = useState('');
  const [draftInvoiceNumber, setDraftInvoiceNumber] = useState('');
  const [draftFirstContactDate, setDraftFirstContactDate] = useState('');
  const [draftFirstReplyDate, setDraftFirstReplyDate] = useState('');
  const [draftDateInvoicePaid, setDraftDateInvoicePaid] = useState('');
  const [draftFinalSurchargeRate, setDraftFinalSurchargeRate] = useState('');
  const [draftCreditIssued, setDraftCreditIssued] = useState('');
  const [draftOtherReduction, setDraftOtherReduction] = useState('');
  const [draftPpPic, setDraftPpPic] = useState('');
  const [draftEmailThreadUrl, setDraftEmailThreadUrl] = useState('');
  const [draftNextStepComments, setDraftNextStepComments] = useState('');
  const [quickNoteText, setQuickNoteText] = useState('');
  const [keepFinanceChaseOpen, setKeepFinanceChaseOpen] = useState(false);

  const applyFranchiseeTemplate = (
    tpl: 'next_service_followup' | 'urgent_second_chase' | 'custom',
    targetEnquiry: AccountsEnquiry
  ) => {
    setFranchiseeEmailTemplate(tpl);
    const rate = targetEnquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;
    const invPart = targetEnquiry.invoiceNumber ? ` (Invoice ${targetEnquiry.invoiceNumber})` : '';
    if (tpl === 'next_service_followup') {
      setFranchiseeEmailSubject(
        `Action Required: Raise ${rate}% Fuel Surcharge Offer with ${targetEnquiry.companyName}${invPart}`
      );
      setFranchiseeEmailBody(
        `Hi ${targetEnquiry.franchisee || 'Team'},\n\nWe have been unable to reach ${targetEnquiry.companyName} after 3 follow-up attempts regarding their recent accounts enquiry${invPart}.\n\nCould you please raise the ${rate}% fuel surcharge offer with them at your next scheduled service and let us know their response?\n\nThank you,\nAccounts Team`
      );
    } else if (tpl === 'urgent_second_chase') {
      setFranchiseeEmailSubject(
        `Follow-up Reminder: ${targetEnquiry.companyName} Enquiry${invPart}`
      );
      setFranchiseeEmailBody(
        `Hi ${targetEnquiry.franchisee || 'Team'},\n\nFollowing up on our previous request regarding ${targetEnquiry.companyName}${invPart}.\n\nHave you had a chance to speak with the customer at their recent service regarding the ${rate}% fuel surcharge offer? Please reply with an update so we can close or escalate this enquiry.\n\nThanks,\nAccounts Team`
      );
    }
  };

  useEffect(() => {
    if (!active) return;
    authFetch('/api/accounts-enquiries/types')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.types)) {
          setTypeConfigs(d.types);
        }
      })
      .catch(() => { });
  }, [active]);

  useEffect(() => {
    if (!enquiry) return;
    setDraftEnquiryTypes(getEnquiryTypes(enquiry));
    setDraftSummary(enquiry.summary || '');
    setDraftInvoiceNumber(enquiry.invoiceNumber || '');
    setDraftFirstContactDate(
      (enquiry.firstCustomerContactAt || enquiry.createdAt || '').slice(0, 10)
    );
    setDraftFirstReplyDate(
      (enquiry.firstAccountsReplyAt || '').slice(0, 10)
    );
    setDraftDateInvoicePaid(
      (enquiry.dateInvoicePaid || '').slice(0, 10)
    );
    setDraftFinalSurchargeRate(
      enquiry.finalSurchargeRate !== undefined ? String(enquiry.finalSurchargeRate) : ''
    );
    setDraftCreditIssued(
      enquiry.creditIssuedAmount !== undefined ? String(enquiry.creditIssuedAmount) : ''
    );
    setDraftOtherReduction(
      enquiry.otherMonthlyReduction !== undefined ? String(enquiry.otherMonthlyReduction) : ''
    );
    setDraftPpPic(enquiry.ppPic || enquiry.currentHandler || '');
    setDraftEmailThreadUrl(enquiry.emailThreadUrl || '');
    setDraftNextStepComments(enquiry.nextStepComments || '');
    setQuickNoteText('');
    setResolveNotes('');
    setResolveNotesTouched(false);
    setDeleteDialogOpen(false);
    setCsFollowUpNotes('');
    setFranchiseeOutcomeNotes('');
    setEscalateNotes('');
    setAdminOverrideNotes('');
    setConfirmAdminCancel(false);
    setEmailCc('');
    setShowEmailPreview(true);
    setCustomerEmailAttachments([]);
    setFranchiseeEmailAttachments([]);
    setKeepFinanceChaseOpen(
      enquiry.status === 'franchisee_followup' ||
      Boolean(
        enquiry.financeFranchiseeTrack?.enabled &&
        enquiry.financeFranchiseeTrack.status !== 'resolved'
      )
    );
    setEditEnquiryOpen(defaultEditMode);

    if (enquiry.leadId || enquiry.companyName) {
      const qs = new URLSearchParams();
      if (enquiry.leadId) qs.set('leadId', enquiry.leadId);
      if (enquiry.netsuiteId) qs.set('netsuiteId', enquiry.netsuiteId);
      if (enquiry.companyName) qs.set('companyName', enquiry.companyName);
      authFetch(`/api/accounts-enquiries/customer-contacts?${qs.toString()}`)
        .then((r) => r.json())
        .then((d) => {
          const fetched: Array<{ email: string; name?: string; role?: string }> =
            d.success && Array.isArray(d.contacts) ? d.contacts : [];
          if (
            enquiry.contactEmail &&
            !fetched.some(
              (c) => c.email.toLowerCase() === enquiry.contactEmail!.trim().toLowerCase()
            )
          ) {
            fetched.unshift({
              email: enquiry.contactEmail.trim(),
              name: enquiry.contactName || undefined,
              role: 'Enquiry Contact',
            });
          }
          setCompanyContacts(fetched);
        })
        .catch(() => {
          setCompanyContacts(
            enquiry.contactEmail
              ? [
                {
                  email: enquiry.contactEmail.trim(),
                  name: enquiry.contactName || undefined,
                  role: 'Enquiry Contact',
                },
              ]
              : []
          );
        });
    } else {
      setCompanyContacts([]);
    }
  }, [enquiry?.id, defaultEditMode]);

  useEffect(() => {
    if (
      !enquiry ||
      (enquiry.status !== 'franchisee_followup' && !enquiry.financeFranchiseeTrack?.enabled)
    ) {
      setFranchiseeInfo(null);
      return;
    }
    setFranchiseeToEmail(enquiry.franchiseeEmail || '');
    setFranchiseeEmailFrom('accounts@mailplus.com.au');
    setChaseNotes('');
    applyFranchiseeTemplate('next_service_followup', enquiry);

    authFetch(`/api/accounts-enquiries/${enquiry.id}/chase-franchisee-email`)
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setFranchiseeInfo({
            franchiseeId: d.franchiseeId || undefined,
            franchiseeName: d.franchiseeName || enquiry.franchisee,
            franchiseeContact: d.franchiseeContact || undefined,
            franchiseeEmail: d.franchiseeEmail || enquiry.franchiseeEmail || undefined,
            franchiseeMobile: d.franchiseeMobile || undefined,
          });
          if (!enquiry.franchiseeEmail && d.franchiseeEmail) {
            setFranchiseeToEmail(d.franchiseeEmail);
          }
        }
      })
      .catch(() => { });
  }, [enquiry?.id, enquiry?.status, enquiry?.financeFranchiseeTrack?.enabled]);

  useEffect(() => {
    if (!active) return;
    authFetch('/api/accounts-enquiries/cs-users')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.users) && d.users.length > 0) {
          setCsUsers(d.users);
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
            setSelectedCampaignTemplateId((prev) =>
              prev && d.templates.some((t: any) => t.id === prev)
                ? prev
                : d.templates[0].id
            );
          }
        }
      })
      .catch(() => { })
      .finally(() => setLoadingTemplates(false));
  }, [active]);

  useEffect(() => {
    if (!enquiry) return;
    const defaultOffered =
      enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;
    const rateStr = String(defaultOffered);

    const isFuel = getEnquiryTypes(enquiry).includes('fuel_surcharge');

    setEmailTo(enquiry.contactEmail || '');
    setEmailTouched(false);
    setOfferedRateInput(rateStr);
    setIsEmailSubjectEdited(false);
    setResolveNotes('');
    setCsFollowUpNotes('');
    setFranchiseeOutcomeNotes('');
    setEscalateNotes('');
    setAdminOverrideNotes('');
    setResponseDate(new Date().toISOString().slice(0, 10));
    setSendConfirmEmail(
      isFuel
        ? enquiry.status === 'offer_sent' && Boolean(enquiry.contactEmail)
        : Boolean(enquiry.contactEmail)
    );
    setResolutionMethod(enquiry.channel === 'email' ? 'email_yes' : 'phone');
    setResolutionMode(
      isFuel
        ? enquiry.status === 'offer_sent'
          ? 'offered_rate'
          : 'current_rate'
        : 'credit_issued'
    );

    setResolveEmailMode(isFuel ? 'template' : 'custom');
    setResolveSelectedTemplateId('');
    setResolveToRecipients(
      enquiry.contactEmail?.trim() ? [enquiry.contactEmail.trim()] : []
    );
    setResolveCcRecipients([]);
    setResolveNewToEmail('');
    setResolveNewCcEmail('');
    setResolveEmailInputError({});
    setResolveEmailSubject('');
    setResolveEmailSubjectEdited(false);
    setResolveCustomBody('');
    setResolveCustomBodyEdited(false);
    setResolveShowPreview(true);
    setResolveEmailAttachments([]);
    setResolveCreditMemoNumber(enquiry.creditMemoNumber || '');
    setResolveCreditMemoId(enquiry.creditMemoId || '');
    setResolveCreditAmount(
      enquiry.creditIssuedAmount !== undefined ? String(enquiry.creditIssuedAmount) : ''
    );
    setCreditDrawerOpen(false);

    const isStageFollowup =
      enquiry.status === 'sarah_followup' ||
      enquiry.status === 'franchisee_followup' ||
      enquiry.status === 'sarah_cancellation_risk';
    setActiveTab(
      isStageFollowup
        ? 'escalate'
        : enquiry.status === 'offer_sent'
          ? 'resolve'
          : 'email'
    );
  }, [enquiry]);

  const compileTemplateStrings = React.useCallback(
    (subjectText: string, bodyText: string) => {
      const senderName =
        userProfile?.displayName ||
        `${userProfile?.firstName || ''} ${userProfile?.lastName || ''}`.trim() ||
        user?.displayName ||
        user?.email ||
        'MailPlus Accounts';
      const effectiveRate =
        offeredRateInput.trim() !== '' && !Number.isNaN(Number(offeredRateInput))
          ? Number(offeredRateInput)
          : enquiry?.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

      const refDate = enquiry?.firstCustomerContactAt || enquiry?.createdAt;
      const parsedRefDate = refDate ? new Date(refDate) : null;
      const invoiceMonth =
        parsedRefDate && !Number.isNaN(parsedRefDate.getTime())
          ? parsedRefDate.toLocaleDateString('en-AU', { month: 'long' })
          : undefined;

      return compileEnquiryEmailContent({
        subject: subjectText,
        body: bodyText,
        companyName: enquiry?.companyName,
        contactName: enquiry?.contactName,
        contactEmail: emailTo.trim() || enquiry?.contactEmail,
        franchisee: enquiry?.franchisee,
        currentRate: enquiry?.currentFuelSurchargeRate,
        offeredRate: effectiveRate,
        invoiceNumber: enquiry?.invoiceNumber,
        invoiceMonth,
        senderName,
        senderEmail: user?.email || undefined,
        accountManagerName: enquiry?.accountManager,
        accountManagerEmail: enquiry?.accountManagerEmail,
        leadId: enquiry?.leadId,
        acceptUrl: '#accept-offer-preview',
        declineUrl: '#decline-offer-preview',
      });
    },
    [
      userProfile,
      user,
      offeredRateInput,
      enquiry,
      emailTo,
    ]
  );

  const selectedCampaignTemplate = useMemo(
    () => campaignTemplates.find((t) => t.id === selectedCampaignTemplateId) || null,
    [campaignTemplates, selectedCampaignTemplateId]
  );

  const compiledEmailPreview = useMemo(() => {
    if (!selectedCampaignTemplate) {
      return { subject: emailSubject, html: '' };
    }
    const compiled = compileTemplateStrings(
      emailSubject || selectedCampaignTemplate.subject || '',
      selectedCampaignTemplate.body || ''
    );
    return {
      subject: compiled.subject || 'No subject',
      html: wrapEnquiryEmailHtmlForPreview(compiled.html),
    };
  }, [selectedCampaignTemplate, emailSubject, compileTemplateStrings]);

  useEffect(() => {
    if (isEmailSubjectEdited || !selectedCampaignTemplateId) return;
    const tpl = campaignTemplates.find((t) => t.id === selectedCampaignTemplateId);
    if (tpl) {
      setEmailSubject(compileTemplateStrings(tpl.subject || '', '').subject);
    }
  }, [
    selectedCampaignTemplateId,
    campaignTemplates,
    isEmailSubjectEdited,
    compileTemplateStrings,
  ]);

  const selectedResolveTemplate = useMemo(
    () => campaignTemplates.find((t) => t.id === resolveSelectedTemplateId) || null,
    [campaignTemplates, resolveSelectedTemplateId]
  );

  const compiledResolveEmailPreview = useMemo(() => {
    if (!selectedResolveTemplate) {
      return { subject: resolveEmailSubject, html: '' };
    }
    const compiled = compileTemplateStrings(
      resolveEmailSubject || selectedResolveTemplate.subject || '',
      selectedResolveTemplate.body || ''
    );
    return {
      subject: compiled.subject || 'No subject',
      html: wrapEnquiryEmailHtmlForPreview(compiled.html),
    };
  }, [selectedResolveTemplate, resolveEmailSubject, compileTemplateStrings]);

  useEffect(() => {
    if (resolveEmailSubjectEdited) return;
    if (resolveEmailMode === 'template' && resolveSelectedTemplateId) {
      const tpl = campaignTemplates.find((t) => t.id === resolveSelectedTemplateId);
      if (tpl) {
        setResolveEmailSubject(compileTemplateStrings(tpl.subject || '', '').subject);
      }
    } else if (resolveEmailMode === 'custom' && enquiry?.companyName) {
      if (resolutionMode === 'credit_issued' && resolveCreditMemoNumber.trim()) {
        const invPart = enquiry.invoiceNumber ? ` (Invoice ${enquiry.invoiceNumber})` : '';
        setResolveEmailSubject(
          `Credit Memo ${resolveCreditMemoNumber.trim()} Issued — ${enquiry.companyName}${invPart}`
        );
      } else if (!resolveEmailSubject) {
        setResolveEmailSubject(`Accounts Enquiry Update — ${enquiry.companyName}`);
      }
    }
  }, [
    resolveEmailMode,
    resolveSelectedTemplateId,
    campaignTemplates,
    resolveEmailSubjectEdited,
    resolveEmailSubject,
    resolveCreditMemoNumber,
    resolutionMode,
    enquiry?.companyName,
    enquiry?.invoiceNumber,
    compileTemplateStrings,
  ]);

  const isFuelSurchargeEnquiry = useMemo(
    () => (enquiry ? getEnquiryTypes(enquiry).includes('fuel_surcharge') : true),
    [enquiry]
  );

  // Load customer creditable invoices for non-fuel-surcharge enquiries
  useEffect(() => {
    if (!active || !enquiry || isFuelSurchargeEnquiry) {
      setCustomerInvoices([]);
      setSelectedCreditInvoiceDocId('');
      return;
    }
    if (!enquiry.leadId && !enquiry.netsuiteId && !enquiry.companyName) {
      setCustomerInvoices([]);
      return;
    }

    let cancelled = false;
    setLoadingCustomerInvoices(true);
    const qs = new URLSearchParams({ mode: 'creditable' });
    if (enquiry.leadId) qs.set('leadId', enquiry.leadId);
    if (enquiry.netsuiteId) qs.set('netsuiteId', enquiry.netsuiteId);
    if (enquiry.companyName) qs.set('companyName', enquiry.companyName);

    authFetch(`/api/accounts-enquiries/customer-invoices?${qs.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const list: SearchableInvoiceItem[] =
          d.success && Array.isArray(d.invoices) ? d.invoices : [];
        setCustomerInvoices(list);

        const targetInvNorm = (enquiry.invoiceNumber || '')
          .trim()
          .replace(/^#/, '')
          .toLowerCase();
        const matched = targetInvNorm
          ? list.find(
            (inv) =>
              inv.invoiceNumber.trim().replace(/^#/, '').toLowerCase() === targetInvNorm
          )
          : undefined;
        setSelectedCreditInvoiceDocId(matched?.docId || list[0]?.docId || '');
      })
      .catch(() => {
        if (!cancelled) setCustomerInvoices([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCustomerInvoices(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    active,
    enquiry?.id,
    enquiry?.leadId,
    enquiry?.netsuiteId,
    enquiry?.companyName,
    enquiry?.invoiceNumber,
    isFuelSurchargeEnquiry,
  ]);

  const selectedCreditInvoice = useMemo(
    () => customerInvoices.find((inv) => inv.docId === selectedCreditInvoiceDocId) || null,
    [customerInvoices, selectedCreditInvoiceDocId]
  );

  const buildCreditEmailDraft = React.useCallback(
    (cmNumber: string, amountStr?: string, invNum?: string) => {
      const contact = enquiry?.contactName?.trim() || 'Team';
      const invRef = invNum || selectedCreditInvoice?.invoiceNumber || enquiry?.invoiceNumber;
      const amtNum = amountStr && !Number.isNaN(Number(amountStr)) ? Number(amountStr) : 0;
      const senderName =
        userProfile?.displayName ||
        `${userProfile?.firstName || ''} ${userProfile?.lastName || ''}`.trim() ||
        user?.displayName ||
        'MailPlus Accounts Team';

      return [
        `Hi ${contact},`,
        '',
        `Further to your accounts enquiry${invRef ? ` regarding Invoice ${invRef}` : ''}, we have processed a credit memo for your account.`,
        '',
        `Credit Memo Number: ${cmNumber}`,
        ...(amtNum > 0 ? [`Credit Amount: $${amtNum.toFixed(2)} (inc. GST)`] : []),
        '',
        'Please allow a short time for this credit to reflect on your statement. If you have any questions, please reply to this email.',
        '',
        'Kind regards,',
        senderName,
      ].join('\n');
    },
    [enquiry?.contactName, enquiry?.invoiceNumber, selectedCreditInvoice?.invoiceNumber, userProfile, user]
  );

  useEffect(() => {
    if (
      isFuelSurchargeEnquiry ||
      resolutionMode !== 'credit_issued' ||
      resolveEmailMode !== 'custom' ||
      resolveCustomBodyEdited ||
      !resolveCreditMemoNumber.trim()
    ) {
      return;
    }
    setResolveCustomBody(
      buildCreditEmailDraft(resolveCreditMemoNumber.trim(), resolveCreditAmount)
    );
  }, [
    isFuelSurchargeEnquiry,
    resolutionMode,
    resolveEmailMode,
    resolveCustomBodyEdited,
    resolveCreditMemoNumber,
    resolveCreditAmount,
    buildCreditEmailDraft,
  ]);

  const parseEmailList = (raw: string): string[] =>
    raw
      .split(/[,;\n]+/)
      .map((e) => e.trim())
      .filter(Boolean);

  const emailError = useMemo(() => {
    const emails = parseEmailList(emailTo);
    if (emails.length === 0) return 'Enter a recipient email address.';
    if (!emails.every((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) {
      return 'Enter valid email address(es), separated by commas.';
    }
    return null;
  }, [emailTo]);

  const ccEmailError = useMemo(() => {
    const emails = parseEmailList(emailCc);
    if (emails.length === 0) return null;
    if (!emails.every((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) {
      return 'Enter valid CC email address(es), separated by commas.';
    }
    return null;
  }, [emailCc]);

  if (!enquiry) return null;

  const isClosed = FINAL_CLOSED_STATUSES.includes(enquiry.status);
  const currentRate = Number(enquiry.currentFuelSurchargeRate ?? 0);
  const offeredRate = Number(
    enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE
  );
  const monthlySpend = Number(enquiry.monthlySpend || 0);
  const effectiveNewRate = offeredRate;
  const estimatedConcession =
    !Number.isNaN(effectiveNewRate) && effectiveNewRate >= 0
      ? estimateMonthlyConcessionDollars(monthlySpend, currentRate, effectiveNewRate)
      : 0;

  const buildRespondedAtIso = (dateStr: string) => {
    const now = new Date();
    if (!dateStr) return now.toISOString();
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return now.toISOString();
    const combined = new Date(
      y,
      m - 1,
      d,
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
      now.getMilliseconds()
    );
    return combined.toISOString();
  };

  const actor =
    userProfile?.displayName || user?.email || 'accounts@mailplus.com.au';
  const senderDisplayName =
    userProfile?.displayName ||
    `${userProfile?.firstName || ''} ${userProfile?.lastName || ''}`.trim() ||
    user?.displayName ||
    '';
  const loggedInFromEmail = user?.email?.trim()
    ? senderDisplayName
      ? `${senderDisplayName} <${user.email.trim()}>`
      : user.email.trim()
    : undefined;
  const meta = getStatusMetadata(
    enquiry.status,
    enquiry.sarahFollowUpAttempts.length
  );

  const callEndpoint = async (
    url: string,
    body: Record<string, any>,
    successTitle: string
  ) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...body,
          actor,
          ...(loggedInFromEmail ? { fromEmail: loggedInFromEmail } : {}),
        }),
      });
      const rawText = await res.text();
      let data: any = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
        }
      }
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Action failed (${res.status})`);
      }
      toast({ title: successTitle });
      onUpdated(data.enquiry);
    } catch (err: any) {
      toast({
        title: 'Action could not be completed',
        description: err?.message || 'Please try again or check your connection.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const patchStatus = async (
    status: AccountsEnquiry['status'],
    label: string,
    notesOverride?: string,
    customerEmailOptions?: Record<string, any>,
    extraPayload?: Record<string, any>
  ) => {
    setBusy(true);
    try {
      const res = await authFetch(`/api/accounts-enquiries/${enquiry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          notes: notesOverride ?? adminOverrideNotes,
          actor,
          ...(loggedInFromEmail ? { fromEmail: loggedInFromEmail } : {}),
          ...(customerEmailOptions ? { customerEmailOptions } : {}),
          ...(extraPayload || {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Update failed');
      }
      toast({ title: `Enquiry updated: ${label}` });
      onUpdated(data.enquiry);
    } catch (err: any) {
      toast({
        title: 'Update failed',
        description: err?.message || 'Could not update enquiry status.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const isValidEmailAddress = (val: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const addResolveEmailToTarget = (raw: string, target: 'to' | 'cc') => {
    const email = raw.trim().replace(/,+$/, '');
    if (!email) return;
    if (!isValidEmailAddress(email)) {
      setResolveEmailInputError((prev) => ({
        ...prev,
        [target]: 'Enter a valid email address.',
      }));
      return;
    }
    const lower = email.toLowerCase();
    if (target === 'to') {
      if (!resolveToRecipients.some((e) => e.toLowerCase() === lower)) {
        setResolveToRecipients((prev) => [...prev, email]);
      }
      setResolveNewToEmail('');
    } else {
      if (!resolveCcRecipients.some((e) => e.toLowerCase() === lower)) {
        setResolveCcRecipients((prev) => [...prev, email]);
      }
      setResolveNewCcEmail('');
    }
    setResolveEmailInputError((prev) => ({ ...prev, [target]: undefined }));
  };

  const toggleResolveContactInTo = (email: string) => {
    const lower = email.toLowerCase();
    setResolveToRecipients((prev) =>
      prev.some((e) => e.toLowerCase() === lower)
        ? prev.filter((e) => e.toLowerCase() !== lower)
        : [...prev, email]
    );
    setResolveEmailInputError((prev) => ({ ...prev, to: undefined }));
  };

  const addResolveContactToCc = (email: string) => {
    const lower = email.toLowerCase();
    if (!resolveCcRecipients.some((e) => e.toLowerCase() === lower)) {
      setResolveCcRecipients((prev) => [...prev, email]);
    }
  };

  const resolveEmailValidationError = useMemo(() => {
    if (!sendConfirmEmail) return null;
    if (resolveToRecipients.length === 0) {
      return 'Add at least one recipient email in "To".';
    }
    if (resolveEmailMode === 'template' && !resolveSelectedTemplateId) {
      return 'Select an email template or switch to Write Custom Email.';
    }
    if (resolveEmailMode === 'custom') {
      if (!resolveEmailSubject.trim()) return 'Enter an email subject.';
      if (!resolveCustomBody.trim()) return 'Enter a message for the custom email.';
    }
    return null;
  }, [
    sendConfirmEmail,
    resolveToRecipients.length,
    resolveEmailMode,
    resolveSelectedTemplateId,
    resolveEmailSubject,
    resolveCustomBody,
  ]);

  const handleResolveSubmit = () => {
    if (sendConfirmEmail && resolveEmailValidationError) {
      toast({
        title: 'Check email details',
        description: resolveEmailValidationError,
        variant: 'destructive',
      });
      return;
    }

    const customerEmailOptions = sendConfirmEmail
      ? {
        to: resolveToRecipients.join(', '),
        cc:
          resolveCcRecipients.length > 0
            ? resolveCcRecipients.join(', ')
            : undefined,
        subject: resolveEmailSubject.trim() || undefined,
        template:
          resolveEmailMode === 'template'
            ? resolveSelectedTemplateId
            : 'custom',
        ...(resolveEmailMode === 'template'
          ? { marketingTemplateId: resolveSelectedTemplateId }
          : { customMessage: resolveCustomBody.trim() }),
        attachments:
          resolveEmailAttachments.length > 0
            ? resolveEmailAttachments.map(({ name, url }) => ({ name, url }))
            : undefined,
      }
      : undefined;

    if (resolutionMode === 'close_no_change') {
      setResolveNotesTouched(true);
      if (!resolveNotes.trim()) return;
      patchStatus(
        'closed_no_change',
        'Closed (No Change)',
        resolveNotes.trim(),
        customerEmailOptions
      );
      return;
    }

    if (resolutionMode === 'credit_issued') {
      const cmNumber = resolveCreditMemoNumber.trim();
      if (!cmNumber) {
        toast({
          title: 'Credit memo number required',
          description: 'Create a credit memo for an invoice or enter an existing credit number before closing.',
          variant: 'destructive',
        });
        return;
      }
      const amt =
        resolveCreditAmount.trim() !== '' && !Number.isNaN(Number(resolveCreditAmount))
          ? Number(resolveCreditAmount)
          : undefined;
      const linkedInv =
        selectedCreditInvoice?.invoiceNumber || enquiry.invoiceNumber || undefined;
      const defaultNote = `Closed with Credit Memo ${cmNumber}${linkedInv ? ` for Invoice ${linkedInv}` : ''}${amt ? ` ($${amt.toFixed(2)})` : ''}`;
      patchStatus(
        'closed_credit_issued',
        'Closed (Credit Issued)',
        resolveNotes.trim() || defaultNote,
        customerEmailOptions,
        {
          creditMemoNumber: cmNumber,
          ...(resolveCreditMemoId.trim() ? { creditMemoId: resolveCreditMemoId.trim() } : {}),
          ...(amt !== undefined ? { creditIssuedAmount: amt } : {}),
          ...(linkedInv ? { invoiceNumber: linkedInv } : {}),
        }
      );
      return;
    }

    if (resolutionMode === 'current_rate') {
      const defaultNote = `Resolved at current rate (${currentRate}%)`;
      patchStatus(
        'resolved_full_rate',
        `Resolved at ${currentRate}%`,
        resolveNotes.trim() || defaultNote,
        customerEmailOptions
      );
      return;
    }

    const rateToApply = offeredRate;

    callEndpoint(
      `/api/accounts-enquiries/${enquiry.id}/accept-offer`,
      {
        method: resolutionMethod,
        notes:
          resolveNotes.trim() ||
          `Resolved at offered fuel surcharge rate (${rateToApply}%)`,
        respondedAt: buildRespondedAtIso(responseDate),
        offeredRate: rateToApply,
        sendConfirmationToCustomer: sendConfirmEmail,
        ...(customerEmailOptions ? { customerEmailOptions } : {}),
      },
      `Resolved at ${rateToApply}% & rate synced`
    );
  };

  const canDelete = canDeleteAccountsEnquiry(userProfile, isSuperAdmin);

  const handleDeleteEnquiry = async () => {
    if (!canDelete || !user) return;
    setDeleting(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/accounts-enquiries/${enquiry.id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete enquiry');
      }
      setDeleteDialogOpen(false);
      toast({ title: 'Enquiry deleted permanently' });
      onDeleted?.(enquiry.id);
    } catch (err: any) {
      toast({
        title: 'Delete failed',
        description: err?.message || 'Could not delete this enquiry.',
        variant: 'destructive',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="border-b border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            {onClose && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
                className="lg:hidden h-7 px-2 text-xs text-slate-700"
              >
                <ArrowLeft className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                Queue
              </Button>
            )}
            {positionLabel && (
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                {positionLabel}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant={editEnquiryOpen ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setEditEnquiryOpen((v) => !v)}
              className="h-7 px-2.5 text-xs gap-1"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              {editEnquiryOpen ? 'Close Edit' : 'Edit Enquiry'}
            </Button>
            {canDelete && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || deleting}
                onClick={() => setDeleteDialogOpen(true)}
                className="h-7 px-2.5 text-xs gap-1 text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                Delete
              </Button>
            )}
            {(onPrev || onNext) && (
              <div className="flex items-center border border-slate-200 rounded-md overflow-hidden mr-1">
                <button
                  type="button"
                  onClick={onPrev}
                  disabled={!hasPrev}
                  aria-label="Previous enquiry"
                  className="p-1.5 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                >
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onNext}
                  disabled={!hasNext}
                  aria-label="Next enquiry"
                  className="p-1.5 text-slate-700 hover:bg-slate-100 border-l border-slate-200 disabled:opacity-40 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
                >
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close detail view"
                className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex flex-wrap items-center gap-2">
            <h2 className="font-sans text-lg font-bold tracking-tight text-slate-900 leading-snug">
              {enquiry.companyName}
            </h2>
            {enquiry.isMultiCustomer && (
              <Badge
                title={formatMultiCustomerLabel(enquiry)}
                className="bg-violet-50 text-violet-700 border border-violet-200 hover:bg-violet-50 text-[11px] font-medium gap-1"
              >
                <Network className="h-3 w-3" aria-hidden="true" />
                {formatMultiCustomerLabel(enquiry)}
              </Badge>
            )}
          </div>
          <Badge className={`${meta.badgeClass} shrink-0 font-medium`}>
            {meta.label}
          </Badge>
        </div>
        <div className="mt-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            {getEnquiryTypes(enquiry).map((t) => (
              <Badge key={t} variant="outline" className="text-[11px] bg-white font-normal">
                {getEnquiryTypeLabel(
                  t,
                  Object.fromEntries(typeConfigs.map((c) => [c.key, c.label]))
                )}
              </Badge>
            ))}
            <span>&bull; Logged via {enquiry.channel.toUpperCase()} &bull; Owner:</span>
            <span className="font-semibold text-slate-800">
              {formatOwnerWithUserName(meta.owner, getEnquiryOwnerUserName(enquiry))}
            </span>
          </div>
        </div>
      </div>

      <div className="px-5 py-5 space-y-5">
        {/* Edit Enquiry & Add Note Panel */}
        {editEnquiryOpen && (
          <div className="rounded-xl border border-[#095c7b]/30 bg-sky-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#095c7b]">
                Edit Enquiry Details / Add Note
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-medium text-slate-700">
                  Enquiry Type(s)
                </Label>
                <MultiSelectCombobox
                  options={
                    typeConfigs.length > 0
                      ? typeConfigs.map((t) => ({ value: t.key, label: t.label }))
                      : Object.entries(ENQUIRY_TYPE_LABELS).map(([value, label]) => ({
                        value,
                        label,
                      }))
                  }
                  selected={draftEnquiryTypes}
                  onSelectedChange={setDraftEnquiryTypes}
                  placeholder="Select enquiry types..."
                  sortAlphabetically={false}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-medium text-slate-700">
                  Invoice # <span className="text-rose-600">*</span>
                </Label>
                <Input
                  value={draftInvoiceNumber}
                  onChange={(e) => setDraftInvoiceNumber(e.target.value)}
                  placeholder="e.g. INV-12345"
                  className="bg-white h-9 text-xs"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-medium text-slate-700">
                Enquiry Summary
              </Label>
              <Textarea
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value)}
                rows={2}
                className="bg-white text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  Date 1st Contact
                </Label>
                <Input
                  type="date"
                  value={draftFirstContactDate}
                  onChange={(e) => setDraftFirstContactDate(e.target.value)}
                  className="bg-white h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  Date Accounts Replied
                </Label>
                <Input
                  type="date"
                  value={draftFirstReplyDate}
                  onChange={(e) => setDraftFirstReplyDate(e.target.value)}
                  className="bg-white h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  Date Invoice Paid
                </Label>
                <Input
                  type="date"
                  value={draftDateInvoicePaid}
                  onChange={(e) => setDraftDateInvoicePaid(e.target.value)}
                  className="bg-white h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  Final Surcharge (%)
                </Label>
                <Input
                  type="number"
                  step="0.1"
                  value={draftFinalSurchargeRate}
                  onChange={(e) => setDraftFinalSurchargeRate(e.target.value)}
                  placeholder="e.g. 22.8"
                  className="bg-white h-8 text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  One-Off Credit ($)
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draftCreditIssued}
                  onChange={(e) => setDraftCreditIssued(e.target.value)}
                  placeholder="0.00"
                  className="bg-white h-8 text-xs tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  Other Reduction ($/mo)
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  value={draftOtherReduction}
                  onChange={(e) => setDraftOtherReduction(e.target.value)}
                  placeholder="0.00"
                  className="bg-white h-8 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  PP PIC
                </Label>
                <Input
                  value={draftPpPic}
                  onChange={(e) => setDraftPpPic(e.target.value)}
                  placeholder="Person in charge..."
                  className="bg-white h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-slate-700">
                  Email Thread Link
                </Label>
                <Input
                  value={draftEmailThreadUrl}
                  onChange={(e) => setDraftEmailThreadUrl(e.target.value)}
                  placeholder="https://..."
                  className="bg-white h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-700">
                Next Step / Comments
              </Label>
              <Input
                value={draftNextStepComments}
                onChange={(e) => setDraftNextStepComments(e.target.value)}
                placeholder="Next action or reporting comment..."
                className="bg-white h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-medium text-slate-700">
                Add Note to Timeline <span className="text-slate-400 font-normal">(Optional)</span>
              </Label>
              <Textarea
                value={quickNoteText}
                onChange={(e) => setQuickNoteText(e.target.value)}
                placeholder="Add an update, customer call note, or additional issue on this invoice..."
                rows={2}
                className="bg-white text-xs"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setEditEnquiryOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-[#095c7b] hover:bg-[#074861] text-white"
                disabled={
                  busy ||
                  draftEnquiryTypes.length === 0 ||
                  !draftSummary.trim() ||
                  !draftInvoiceNumber.trim()
                }
                onClick={async () => {
                  await callEndpoint(
                    `/api/accounts-enquiries/${enquiry.id}`,
                    {
                      summary: draftSummary.trim(),
                      invoiceNumber: draftInvoiceNumber.trim(),
                      enquiryTypes: draftEnquiryTypes,
                      ...(draftFirstContactDate
                        ? {
                          firstCustomerContactAt: new Date(
                            `${draftFirstContactDate}T09:00:00.000Z`
                          ).toISOString(),
                        }
                        : {}),
                      ...(draftFirstReplyDate
                        ? {
                          firstAccountsReplyAt: new Date(
                            `${draftFirstReplyDate}T09:00:00.000Z`
                          ).toISOString(),
                        }
                        : {}),
                      ...(draftDateInvoicePaid
                        ? {
                          dateInvoicePaid: new Date(
                            `${draftDateInvoicePaid}T09:00:00.000Z`
                          ).toISOString(),
                        }
                        : {}),
                      ...(draftFinalSurchargeRate !== ''
                        ? { finalSurchargeRate: Number(draftFinalSurchargeRate) }
                        : {}),
                      ...(draftCreditIssued !== ''
                        ? { creditIssuedAmount: Number(draftCreditIssued) }
                        : {}),
                      ...(draftOtherReduction !== ''
                        ? { otherMonthlyReduction: Number(draftOtherReduction) }
                        : {}),
                      ppPic: draftPpPic.trim(),
                      emailThreadUrl: draftEmailThreadUrl.trim(),
                      nextStepComments: draftNextStepComments.trim(),
                      ...(quickNoteText.trim() ? { note: quickNoteText.trim() } : {}),
                    },
                    'Enquiry updated'
                  );
                  setQuickNoteText('');
                  setEditEnquiryOpen(false);
                }}
              >
                Save Changes
              </Button>
            </div>
          </div>
        )}

        {/* Quick Add Note Bar (always visible for open enquiries) */}
        {!isClosed && !editEnquiryOpen && (
          <div className="flex items-center gap-2">
            <Input
              value={quickNoteText}
              onChange={(e) => setQuickNoteText(e.target.value)}
              placeholder="Add a quick note to this enquiry..."
              aria-label="Quick note"
              className="h-8 text-xs bg-white"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !quickNoteText.trim()}
              onClick={async () => {
                await callEndpoint(
                  `/api/accounts-enquiries/${enquiry.id}`,
                  { note: quickNoteText.trim() },
                  'Note added to enquiry'
                );
                setQuickNoteText('');
              }}
              className="h-8 px-3 text-xs shrink-0 gap-1"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Note
            </Button>
          </div>
        )}

        {/* Undo Last Action Bar */}
        {enquiry.previousState && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 px-3.5 py-2 text-xs">
            <span className="text-slate-800">
              Last change:{' '}
              <strong className="font-semibold text-slate-900">
                {enquiry.previousState.actionLabel}
              </strong>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                callEndpoint(
                  `/api/accounts-enquiries/${enquiry.id}/tracks`,
                  { action: 'undo_last' },
                  `Reverted: ${enquiry.previousState?.actionLabel}`
                )
              }
              className="h-7 px-2.5 text-xs bg-white border-amber-300 text-slate-800 hover:bg-amber-100/60 gap-1.5"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Undo
            </Button>
          </div>
        )}

        {/* Account & Rate Snapshot (single tonal container, no nested cards) */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 divide-y divide-slate-200">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3">
            <div>
              <div className="text-[11px] font-medium text-slate-600">
                Monthly Spend
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="text-sm font-bold text-slate-900 tabular-nums">
                  ${monthlySpend.toFixed(2)}
                </span>
                {enquiry.isHighValue500Plus && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                    $500+
                  </Badge>
                )}
              </div>
            </div>
            {isFuelSurchargeEnquiry ? (
              <>
                <div>
                  <div className="text-[11px] font-medium text-slate-600">
                    Current Rate
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                    {currentRate}%
                  </div>
                </div>
                <div>
                  {Boolean(
                    enquiry.offerSentAt ||
                      enquiry.status === 'offer_sent' ||
                      enquiry.offerDecision ||
                      (enquiry.emailsSent || []).some((e) => e.template === 'offer_228')
                  ) ? (
                    <>
                      <div className="text-[11px] font-medium text-slate-600">
                        Offered Rate
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-emerald-700 tabular-nums">
                        {offeredRate}%
                      </div>
                    </>
                  ) : enquiry.finalSurchargeRate !== undefined ? (
                    <>
                      <div className="text-[11px] font-medium text-slate-600">
                        Agreed Rate
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-teal-700 tabular-nums">
                        {enquiry.finalSurchargeRate}%
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[11px] font-medium text-slate-600">
                        Offered Rate
                      </div>
                      <div className="mt-0.5 text-sm font-medium text-slate-500">
                        Not offered
                      </div>
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-600">
                    Invoice #
                  </div>
                  <div
                    className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums truncate"
                    title={enquiry.invoiceNumber || 'Not linked'}
                  >
                    {enquiry.invoiceNumber || 'Not linked'}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-600">
                    Credit Issued
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-teal-800 tabular-nums truncate">
                    {enquiry.creditMemoNumber
                      ? `${enquiry.creditMemoNumber}${enquiry.creditIssuedAmount ? ` ($${Number(enquiry.creditIssuedAmount).toFixed(2)})` : ''}`
                      : enquiry.creditIssuedAmount
                        ? `$${Number(enquiry.creditIssuedAmount).toFixed(2)}`
                        : 'None'}
                  </div>
                </div>
              </>
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-600">
                Franchisee
              </div>
              <div
                className="mt-0.5 text-sm font-semibold text-slate-900 truncate"
                title={enquiry.franchisee}
              >
                {enquiry.franchisee || 'N/A'}
              </div>
            </div>
          </div>

          <div className="px-4 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">
              {enquiry.contactName || 'No contact name'}
            </span>
            {enquiry.contactEmail ? (
              <a
                href={`mailto:${enquiry.contactEmail}`}
                className="inline-flex items-center gap-1 text-[#095c7b] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{enquiry.contactEmail}</span>
              </a>
            ) : (
              <span className="text-slate-500">No email</span>
            )}
            {enquiry.contactPhone ? (
              <a
                href={`tel:${enquiry.contactPhone}`}
                className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 hover:underline tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{enquiry.contactPhone}</span>
              </a>
            ) : (
              <span className="text-slate-500">No phone</span>
            )}
          </div>

          {enquiry.summary && (
            <div className="px-4 py-3 text-sm text-slate-800 leading-relaxed">
              {enquiry.summary}
            </div>
          )}

          {Array.isArray(enquiry.queriedLineItems) && enquiry.queriedLineItems.length > 0 && (
            <div className="px-4 py-3 space-y-2 bg-slate-50/60">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Queried Invoice Line Items ({enquiry.queriedLineItems.length})
              </div>
              <div className="space-y-1.5">
                {enquiry.queriedLineItems.map((line) => {
                  const issueLabel =
                    line.issueType === 'incorrect_rate'
                      ? 'Incorrect Rate'
                      : line.issueType === 'incorrect_quantity'
                        ? 'Incorrect Quantity'
                        : line.issueType === 'both'
                          ? 'Rate & Quantity'
                          : 'Line Item Query';
                  return (
                    <div
                      key={`drawer-qline-${line.lineIndex}-${line.service}`}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{line.service}</span>
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-semibold bg-amber-50 text-amber-800 border-amber-200"
                          >
                            {issueLabel}
                          </Badge>
                          <span className="text-[11px] text-slate-600 tabular-nums">
                            Billed: {line.qty} × ${Number(line.rate || 0).toFixed(2)} = $
                            {Number(line.totalAmount || 0).toFixed(2)}
                          </span>
                        </div>
                      </div>
                      {(line.expectedRate !== undefined ||
                        line.expectedQty !== undefined ||
                        line.notes) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                            {line.expectedRate !== undefined && (
                              <span>
                                Expected Rate:{' '}
                                <strong className="text-slate-900 tabular-nums">
                                  ${Number(line.expectedRate).toFixed(2)}
                                </strong>
                              </span>
                            )}
                            {line.expectedQty !== undefined && (
                              <span>
                                Expected Qty:{' '}
                                <strong className="text-slate-900 tabular-nums">
                                  {line.expectedQty}
                                </strong>
                              </span>
                            )}
                            {line.notes && <span className="text-slate-700">· {line.notes}</span>}
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-50/40">
            <ProofAttachmentsInput
              attachments={enquiry.proofAttachments || []}
              customerKey={enquiry.leadId || enquiry.netsuiteId || enquiry.id}
              uploadedBy={actor}
              label="Customer Enquiry Proof"
              compact
              disabled={busy}
              onChange={(next) => {
                void callEndpoint(
                  `/api/accounts-enquiries/${enquiry.id}`,
                  { proofAttachments: next },
                  next.length > (enquiry.proofAttachments?.length || 0)
                    ? 'Customer enquiry proof attached'
                    : 'Proof attachment removed'
                );
              }}
            />
          </div>
        </div>

        {/* Contextual Alerts */}
        {enquiry.offerDecision && (
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
            <span className="text-slate-800">
              <strong className="font-semibold">Customer Email Response:</strong>{' '}
              {enquiry.offerDecision === 'accepted' ? 'Accepted' : 'Declined'}
            </span>
            {enquiry.offerRespondedAt && (
              <span className="text-slate-600 tabular-nums">
                {new Date(enquiry.offerRespondedAt).toLocaleString('en-AU')}
              </span>
            )}
          </div>
        )}

        {enquiry.straightToSarahReasons?.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-2.5 text-xs text-rose-900">
            <AlertTriangle
              className="h-4 w-4 text-rose-600 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>
              <strong className="font-semibold">Escalation Triggers:</strong>{' '}
              {enquiry.straightToSarahReasons
                .map((r) => STRAIGHT_TO_SARAH_LABELS[r])
                .join(', ')}
            </span>
          </div>
        )}

        {(enquiry.isParallelOwnership ||
          enquiry.csTrack?.enabled ||
          enquiry.amTrack?.enabled ||
          enquiry.financeFranchiseeTrack?.enabled) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900">
                  Who&rsquo;s Working This Enquiry
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(enquiry.csTrack?.enabled || enquiry.isStraightToSarah) && enquiry.amTrack?.enabled && (
                    <Badge className="bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-medium">
                      Accounts → {enquiry.csTrack?.assignedToName || enquiry.assignedCsUserName || 'Sarah'} → AM ({enquiry.amTrack.assignedToName || enquiry.accountManager || 'Assigned'})
                    </Badge>
                  )}
                  {enquiry.isParallelOwnership && (
                    <Badge className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 text-[11px] font-medium">
                      Shared: CS + Finance
                    </Badge>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Customer Success ({enquiry.csTrack?.assignedToName || enquiry.assignedCsUserName || 'Sarah Hart'})
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        enquiry.csTrack?.status === 'resolved'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                          : enquiry.csTrack?.enabled
                            ? 'bg-rose-50 text-rose-800 border-rose-200 text-[10px]'
                            : 'bg-slate-50 text-slate-500 text-[10px]'
                      }
                    >
                      {enquiry.csTrack?.status === 'resolved'
                        ? 'Done'
                        : enquiry.csTrack?.enabled
                          ? 'In Progress'
                          : 'Not Needed'}
                    </Badge>
                  </div>
                  {enquiry.csTrack?.enabled && enquiry.csTrack.status !== 'resolved' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        callEndpoint(
                          `/api/accounts-enquiries/${enquiry.id}/tracks`,
                          { action: 'resolve_cs', outcome: 'saved' },
                          'Customer Success part marked done'
                        )
                      }
                      className="h-7 text-[11px] w-full"
                    >
                      Mark CS Done
                    </Button>
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      Finance (Franchisee Follow-up)
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        enquiry.financeFranchiseeTrack?.status === 'resolved'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                          : enquiry.financeFranchiseeTrack?.enabled
                            ? 'bg-sky-50 text-sky-800 border-sky-200 text-[10px]'
                            : 'bg-slate-50 text-slate-500 text-[10px]'
                      }
                    >
                      {enquiry.financeFranchiseeTrack?.status === 'resolved'
                        ? 'Done'
                        : enquiry.financeFranchiseeTrack?.status === 'chasing_franchisee'
                          ? 'Chasing Franchisee'
                          : enquiry.financeFranchiseeTrack?.enabled
                            ? 'Needs Follow-up'
                            : 'Not Needed'}
                    </Badge>
                  </div>
                  {enquiry.financeFranchiseeTrack?.enabled ? (
                    enquiry.financeFranchiseeTrack.status !== 'resolved' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          callEndpoint(
                            `/api/accounts-enquiries/${enquiry.id}/tracks`,
                            {
                              action: 'resolve_finance_chase',
                              outcome: 'franchisee_chase_resolved',
                            },
                            'Franchisee follow-up marked done'
                          )
                        }
                        className="h-7 text-[11px] w-full"
                      >
                        Mark Franchisee Follow-up Done
                      </Button>
                    )
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        callEndpoint(
                          `/api/accounts-enquiries/${enquiry.id}/tracks`,
                          { action: 'enable_finance_chase' },
                          'Franchisee follow-up added for Finance'
                        )
                      }
                      className="h-7 text-[11px] w-full text-[#095c7b] border-[#095c7b]/30 hover:bg-sky-50"
                    >
                      Also Follow Up with Franchisee
                    </Button>
                  )}
                </div>
              </div>

              {enquiry.amTrack?.enabled && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-amber-950">
                      Account Manager ({enquiry.amTrack.assignedToName || enquiry.accountManager || 'Assigned AM'})
                    </span>
                    <Badge
                      variant="outline"
                      className={
                        enquiry.amTrack.status === 'resolved'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                          : 'bg-amber-100 text-amber-900 border-amber-300 text-[10px]'
                      }
                    >
                      {enquiry.amTrack.status === 'resolved'
                        ? 'AM Resolved'
                        : enquiry.amTrack.status === 'in_progress'
                          ? 'AM In Progress'
                          : 'Pending AM Review'}
                    </Badge>
                  </div>
                  {enquiry.amTrack.reasons && enquiry.amTrack.reasons.length > 0 && (
                    <p className="text-[11px] text-amber-900">
                      <span className="font-semibold">Reasons:</span> {enquiry.amTrack.reasons.join(', ')}
                    </p>
                  )}
                  {enquiry.amTrack.notes && (
                    <p className="text-[11px] text-amber-900/90">{enquiry.amTrack.notes}</p>
                  )}
                  {enquiry.csRequestDocId && (
                    <div className="pt-1">
                      <a
                        href={`/account-manager/escalations/${encodeURIComponent(enquiry.csRequestDocId)}`}
                        className="text-[11px] font-semibold text-[#095c7b] hover:underline"
                      >
                        Open AM Escalation Workspace →
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        {/* Closed Banner OR Action Workspace */}
        {isClosed ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 flex items-start gap-3">
            <CheckCircle2
              className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="text-xs space-y-1">
              <div className="font-semibold text-sm text-slate-900">
                Enquiry Closed — {meta.label}
              </div>
              <p className="text-slate-700">
                {enquiry.closedBy ? `Closed by ${enquiry.closedBy}` : 'Resolved'}
                {(enquiry.closedAt || enquiry.resolvedAt) && (
                  <span className="tabular-nums">
                    {' '}
                    on{' '}
                    {new Date(
                      enquiry.closedAt || enquiry.resolvedAt || ''
                    ).toLocaleString('en-AU')}
                  </span>
                )}
                .
              </p>
            </div>
          </div>
        ) : (
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as ActionTab)}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-3 h-auto p-1 rounded-xl bg-slate-100 border border-slate-200/80 gap-1">
              <TabsTrigger
                value="email"
                className="min-h-[38px] rounded-lg py-2 px-2.5 text-xs sm:text-sm font-medium text-slate-700 transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1 inline-flex items-center justify-center gap-1.5"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Email Customer</span>
              </TabsTrigger>
              <TabsTrigger
                value="escalate"
                title="Escalate to Customer Success or assign for Franchisee follow-up"
                className="min-h-[38px] rounded-lg py-2 px-2.5 text-xs sm:text-sm font-medium text-slate-700 transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1 inline-flex items-center justify-center gap-1.5"
              >
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Escalate / Follow-up</span>
                {(enquiry.status === 'sarah_followup' ||
                  enquiry.status === 'franchisee_followup' ||
                  enquiry.status === 'sarah_cancellation_risk' ||
                  enquiry.financeFranchiseeTrack?.enabled) && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full shrink-0 ${activeTab === 'escalate' ? 'bg-white' : 'bg-amber-500'
                        }`}
                    />
                  )}
              </TabsTrigger>
              <TabsTrigger
                value="resolve"
                className="min-h-[38px] rounded-lg py-2 px-2.5 text-xs sm:text-sm font-medium text-slate-700 transition-all data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1 inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Close &amp; Resolve</span>
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: RESOLVE */}
            <TabsContent value="resolve" className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Resolve &amp; Close Enquiry
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {isFuelSurchargeEnquiry
                      ? 'Close this enquiry by keeping the current rate, applying a new agreed rate, or closing without any change.'
                      : 'Close this enquiry by issuing an invoice credit and emailing the credit number to the customer, or closing without any change to the invoice.'}
                  </p>
                </div>

                {/* Mode Selector */}
                {isFuelSurchargeEnquiry ? (
                  <div
                    role="radiogroup"
                    aria-label="Resolution rate option"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'current_rate'}
                      onClick={() => setResolutionMode('current_rate')}
                      className={`text-left rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${resolutionMode === 'current_rate'
                        ? 'border-[#095c7b] bg-[#095c7b]/5'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        Current Rate
                      </div>
                      <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                        {currentRate}%
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Keep existing rate
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'offered_rate'}
                      onClick={() => setResolutionMode('offered_rate')}
                      className={`text-left rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${resolutionMode === 'offered_rate'
                        ? 'border-emerald-600 bg-emerald-50/60'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        Offered Rate
                      </div>
                      <div className="text-base font-bold text-emerald-700 tabular-nums mt-0.5">
                        {offeredRate}%
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Apply standard offer
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'close_no_change'}
                      onClick={() => setResolutionMode('close_no_change')}
                      className={`text-left rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${resolutionMode === 'close_no_change'
                        ? 'border-slate-700 bg-slate-100/80'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        Close / Cancel
                      </div>
                      <div className="text-base font-bold text-slate-700 mt-0.5">
                        No Change
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Close without any change
                      </p>
                    </button>
                  </div>
                ) : (
                  <div
                    role="radiogroup"
                    aria-label="Enquiry resolution option"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'credit_issued'}
                      onClick={() => setResolutionMode('credit_issued')}
                      className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${resolutionMode === 'credit_issued'
                        ? 'border-[#095c7b] bg-[#095c7b]/5'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <ReceiptText className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                        <span>Issue Credit &amp; Close</span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                        Create a credit memo for an invoice, add the credit # to the customer email, and close.
                      </p>
                    </button>

                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolutionMode === 'close_no_change'}
                      onClick={() => setResolutionMode('close_no_change')}
                      className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${resolutionMode === 'close_no_change'
                        ? 'border-slate-700 bg-slate-100/80'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <CheckCircle2 className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                        <span>Close (No Change)</span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                        Close enquiry without any credit or change to the invoice.
                      </p>
                    </button>
                  </div>
                )}

                {resolutionMode === 'close_no_change' ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                    {isFuelSurchargeEnquiry
                      ? 'Closes this enquiry without changing any rate, NetSuite record, or creating a cancellation ticket. Notes are required.'
                      : 'Closes this enquiry without issuing a credit memo or changing any invoice. Resolution notes are required.'}
                  </div>
                ) : resolutionMode === 'credit_issued' ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-slate-900">
                          Step 1: Invoice &amp; Credit Memo
                        </h4>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          Select an invoice to raise a new NetSuite credit memo, or enter an existing credit number.
                        </p>
                      </div>
                      {resolveCreditMemoNumber.trim() && (
                        <Badge className="bg-teal-100 text-teal-900 border border-teal-300 text-[11px] shrink-0">
                          <FileCheck2 className="h-3 w-3 mr-1" aria-hidden="true" />
                          {resolveCreditMemoNumber.trim()}
                        </Badge>
                      )}
                    </div>

                    {/* Customer Invoice Picker + Create Credit Memo Button */}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-medium text-slate-700">
                        Customer Invoice
                      </Label>
                      {loadingCustomerInvoices ? (
                        <div className="h-9 rounded-md border border-slate-200 bg-white px-3 flex items-center gap-2 text-xs text-slate-600">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          Loading customer invoices...
                        </div>
                      ) : customerInvoices.length === 0 ? (
                        <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                          No synced invoices found for this customer. You can still enter a credit memo number manually below.
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <div className="flex-1 min-w-0">
                            <SearchableSelect
                              value={selectedCreditInvoiceDocId}
                              onValueChange={setSelectedCreditInvoiceDocId}
                              options={customerInvoices.map((inv) => ({
                                value: inv.docId,
                                label: `${inv.invoiceNumber} (${inv.status})`,
                                sublabel: `Total $${inv.totalAmountIncGst.toFixed(2)} · Bal $${inv.balanceDue.toFixed(2)}${inv.invoiceDate ? ` · ${inv.invoiceDate}` : ''}`,
                              }))}
                              placeholder="Select customer invoice..."
                            />
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setCreditDrawerOpen(true)}
                            disabled={
                              busy ||
                              !selectedCreditInvoice ||
                              !selectedCreditInvoice.invoiceInternalId ||
                              selectedCreditInvoice.status === 'Credited' ||
                              selectedCreditInvoice.status === 'Voided'
                            }
                            className="h-9 bg-[#095c7b] hover:bg-[#07475f] text-white text-xs shrink-0 gap-1.5"
                          >
                            <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                            Create Credit Memo
                          </Button>
                        </div>
                      )}
                      {selectedCreditInvoice && !selectedCreditInvoice.invoiceInternalId && (
                        <p className="text-[11px] text-amber-700">
                          Selected invoice has no NetSuite Internal ID and cannot be credited via API. Enter a manual credit number below if raised in NetSuite.
                        </p>
                      )}
                      {selectedCreditInvoice && selectedCreditInvoice.creditMemos.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="text-[11px] text-slate-500">Existing credits:</span>
                          {selectedCreditInvoice.creditMemos.map((cm) => (
                            <button
                              key={cm.creditMemoId || cm.creditMemoNumber}
                              type="button"
                              onClick={() => {
                                setResolveCreditMemoNumber(cm.creditMemoNumber);
                                if (cm.creditMemoId) setResolveCreditMemoId(cm.creditMemoId);
                                if (cm.amountIncGst !== undefined) {
                                  setResolveCreditAmount(String(Number(cm.amountIncGst).toFixed(2)));
                                }
                                if (sendConfirmEmail && resolveEmailMode === 'custom') {
                                  setResolveEmailSubject(
                                    `Credit Memo ${cm.creditMemoNumber} Issued — ${enquiry.companyName} (Invoice ${selectedCreditInvoice.invoiceNumber})`
                                  );
                                  setResolveEmailSubjectEdited(true);
                                  setResolveCustomBody(
                                    buildCreditEmailDraft(
                                      cm.creditMemoNumber,
                                      cm.amountIncGst !== undefined ? String(cm.amountIncGst) : '',
                                      selectedCreditInvoice.invoiceNumber
                                    )
                                  );
                                  setResolveCustomBodyEdited(false);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100 cursor-pointer"
                            >
                              Use {cm.creditMemoNumber} (${Number(cm.amountIncGst || 0).toFixed(2)})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Credit Memo Number & Amount */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <Label
                          htmlFor="resolve-credit-memo-number"
                          className="text-xs font-medium text-slate-700"
                        >
                          Credit Memo Number <span className="text-rose-600">*</span>
                        </Label>
                        <Input
                          id="resolve-credit-memo-number"
                          value={resolveCreditMemoNumber}
                          onChange={(e) => setResolveCreditMemoNumber(e.target.value)}
                          placeholder="e.g. CM12345"
                          className="mt-1 h-8 text-xs bg-white font-mono"
                        />
                      </div>
                      <div>
                        <Label
                          htmlFor="resolve-credit-amount"
                          className="text-xs font-medium text-slate-700"
                        >
                          Credit Amount (inc. GST) <span className="text-slate-400 font-normal">(Optional)</span>
                        </Label>
                        <Input
                          id="resolve-credit-amount"
                          type="number"
                          min="0"
                          step="0.01"
                          value={resolveCreditAmount}
                          onChange={(e) => setResolveCreditAmount(e.target.value)}
                          placeholder="0.00"
                          className="mt-1 h-8 text-xs bg-white tabular-nums"
                        />
                      </div>
                    </div>

                    {resolveCreditMemoNumber.trim() && sendConfirmEmail && resolveEmailMode === 'custom' && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2 text-xs text-teal-900">
                        <span>
                          Credit <strong>{resolveCreditMemoNumber.trim()}</strong> is ready to include in the customer email below.
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px] bg-white border-teal-300 text-teal-900 hover:bg-teal-100 shrink-0"
                          onClick={() => {
                            const cm = resolveCreditMemoNumber.trim();
                            const invRef = selectedCreditInvoice?.invoiceNumber || enquiry.invoiceNumber;
                            setResolveEmailSubject(
                              `Credit Memo ${cm} Issued — ${enquiry.companyName}${invRef ? ` (Invoice ${invRef})` : ''}`
                            );
                            setResolveEmailSubjectEdited(true);
                            setResolveCustomBody(buildCreditEmailDraft(cm, resolveCreditAmount, invRef));
                            setResolveCustomBodyEdited(false);
                          }}
                        >
                          Sync to Email
                        </Button>
                      </div>
                    )}
                  </div>
                ) : resolutionMode === 'current_rate' ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <span className="text-emerald-900 font-medium">
                      Revenue retained at current {currentRate}% rate
                    </span>
                    <span className="font-bold text-emerald-800 tabular-nums">
                      ${monthlySpend.toFixed(2)}/mo
                    </span>
                  </div>
                ) : (
                  <div className="space-y-3.5 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <Label
                          htmlFor="resolve-response-date"
                          className="text-xs font-medium text-slate-700"
                        >
                          Agreement Date
                        </Label>
                        <Input
                          id="resolve-response-date"
                          type="date"
                          value={responseDate}
                          onChange={(e) => setResponseDate(e.target.value)}
                          className="mt-1 h-9 text-sm tabular-nums"
                        />
                      </div>
                    </div>

                    {/* Impact preview */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 tabular-nums">
                        <span>{currentRate}%</span>
                        <ArrowRight
                          className="h-3.5 w-3.5 text-slate-500"
                          aria-hidden="true"
                        />
                        <span className="font-bold text-emerald-700">
                          {effectiveNewRate}%
                        </span>
                      </span>
                      <span className="text-slate-700 tabular-nums">
                        Est. monthly concession:{' '}
                        <strong className="text-slate-900">
                          ${estimatedConcession.toFixed(2)}/mo
                        </strong>
                      </span>
                    </div>

                    {/* Resolution Channel */}
                    <div>
                      <Label className="text-xs font-medium text-slate-700">
                        Agreed Via
                      </Label>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {(
                          [
                            { id: 'phone', label: 'Phone' },
                            { id: 'email_yes', label: 'Email' },
                            { id: 'franchisee_honoured', label: 'Franchisee' },
                          ] as const
                        ).map((opt) => (
                          <Button
                            key={opt.id}
                            type="button"
                            size="sm"
                            variant={
                              resolutionMethod === opt.id ? 'default' : 'outline'
                            }
                            className={
                              resolutionMethod === opt.id
                                ? 'bg-[#095c7b] hover:bg-[#07475f] text-white h-8 text-xs'
                                : 'h-8 text-xs'
                            }
                            onClick={() => setResolutionMethod(opt.id)}
                          >
                            {opt.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Optional Email to Customer (Available for all resolution buttons) */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="pr-2">
                      <Label
                        htmlFor="send-confirm-switch"
                        className="text-xs font-semibold text-slate-900 cursor-pointer flex items-center gap-1.5"
                      >
                        <Mail className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
                        {resolutionMode === 'offered_rate'
                          ? 'Email rate confirmation to customer (Optional)'
                          : resolutionMode === 'credit_issued'
                            ? 'Step 2: Email credit confirmation to customer'
                            : 'Send email to customer (Optional)'}
                      </Label>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {user?.email
                          ? `Sends from your account (${user.email})`
                          : 'Choose a template or write a custom email to send on resolve.'}
                      </p>
                    </div>
                    <Switch
                      id="send-confirm-switch"
                      checked={sendConfirmEmail}
                      onCheckedChange={setSendConfirmEmail}
                    />
                  </div>

                  {sendConfirmEmail && (
                    <div className="pt-3 border-t border-slate-200 space-y-3 bg-white rounded-lg p-3 border">
                      {/* Template vs Custom mode toggle */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div
                          role="radiogroup"
                          aria-label="Email format"
                          className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200"
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={resolveEmailMode === 'template'}
                            onClick={() => setResolveEmailMode('template')}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${resolveEmailMode === 'template'
                                ? 'bg-[#095c7b] text-white shadow-2xs'
                                : 'text-slate-700 hover:text-slate-900'
                              }`}
                          >
                            Select Template
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={resolveEmailMode === 'custom'}
                            onClick={() => setResolveEmailMode('custom')}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${resolveEmailMode === 'custom'
                                ? 'bg-[#095c7b] text-white shadow-2xs'
                                : 'text-slate-700 hover:text-slate-900'
                              }`}
                          >
                            Write Custom Email
                          </button>
                        </div>

                        {resolveEmailMode === 'template' && resolveSelectedTemplateId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setResolveShowPreview((v) => !v)}
                            className="h-7 px-2 text-xs text-[#095c7b]"
                          >
                            {resolveShowPreview ? 'Hide Preview' : 'Show Preview'}
                          </Button>
                        )}
                      </div>

                      {/* Company Contacts & Profile Emails */}
                      {companyContacts.filter((c) => Boolean(c.email)).length > 0 && (
                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-medium text-slate-600">
                            Company &amp; Contact Emails (click to add to To, or +CC)
                          </Label>
                          <div className="flex flex-wrap gap-1.5">
                            {companyContacts
                              .filter((c) => Boolean(c.email))
                              .map((c) => {
                                const inTo = resolveToRecipients.some(
                                  (e) => e.toLowerCase() === c.email.toLowerCase()
                                );
                                const inCc = resolveCcRecipients.some(
                                  (e) => e.toLowerCase() === c.email.toLowerCase()
                                );
                                return (
                                  <div
                                    key={c.email}
                                    className={`inline-flex items-center rounded-lg border text-[11px] overflow-hidden ${inTo
                                        ? 'border-[#095c7b] bg-[#095c7b]/5 text-[#095c7b]'
                                        : 'border-slate-200 bg-slate-50 text-slate-700'
                                      }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => toggleResolveContactInTo(c.email)}
                                      className="inline-flex items-center gap-1 px-2 py-1 hover:bg-slate-100/80 cursor-pointer"
                                    >
                                      <span
                                        className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded border text-[9px] ${inTo
                                            ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                            : 'border-slate-300 bg-white'
                                          }`}
                                      >
                                        {inTo && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                                      </span>
                                      <span className="font-medium">
                                        {c.name ? `${c.name} · ` : ''}
                                        {c.email}
                                      </span>
                                    </button>
                                    {!inTo && !inCc && (
                                      <button
                                        type="button"
                                        onClick={() => addResolveContactToCc(c.email)}
                                        className="px-1.5 py-1 border-l border-slate-200 font-medium text-slate-500 hover:text-[#095c7b] hover:bg-white cursor-pointer"
                                        title={`Add ${c.email} to CC`}
                                      >
                                        +CC
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      )}

                      {/* To Recipients */}
                      <div className="space-y-1">
                        <Label htmlFor="resolve-add-to-email" className="text-xs font-medium text-slate-700">
                          To Recipients <span className="text-rose-600">*</span>
                        </Label>
                        {resolveToRecipients.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {resolveToRecipients.map((email) => (
                              <span
                                key={email}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800"
                              >
                                {email}
                                <button
                                  type="button"
                                  aria-label={`Remove ${email} from To`}
                                  onClick={() =>
                                    setResolveToRecipients((prev) => prev.filter((e) => e !== email))
                                  }
                                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex gap-1.5">
                          <Input
                            id="resolve-add-to-email"
                            type="email"
                            value={resolveNewToEmail}
                            onChange={(e) => {
                              setResolveNewToEmail(e.target.value);
                              if (resolveEmailInputError.to) {
                                setResolveEmailInputError((prev) => ({ ...prev, to: undefined }));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ',') {
                                e.preventDefault();
                                addResolveEmailToTarget(resolveNewToEmail, 'to');
                              }
                            }}
                            placeholder="Add recipient email and press Enter..."
                            className="h-8 text-xs"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => addResolveEmailToTarget(resolveNewToEmail, 'to')}
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                            Add
                          </Button>
                        </div>
                        {resolveEmailInputError.to && (
                          <p className="text-xs text-rose-600">{resolveEmailInputError.to}</p>
                        )}
                      </div>

                      {/* CC Recipients */}
                      <div className="space-y-1">
                        <Label htmlFor="resolve-add-cc-email" className="text-xs font-medium text-slate-700">
                          CC Recipients <span className="text-slate-400 font-normal">(Optional)</span>
                        </Label>
                        {resolveCcRecipients.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {resolveCcRecipients.map((email) => (
                              <span
                                key={email}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700"
                              >
                                {email}
                                <button
                                  type="button"
                                  aria-label={`Remove ${email} from CC`}
                                  onClick={() =>
                                    setResolveCcRecipients((prev) => prev.filter((e) => e !== email))
                                  }
                                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex gap-1.5">
                          <Input
                            id="resolve-add-cc-email"
                            type="email"
                            value={resolveNewCcEmail}
                            onChange={(e) => {
                              setResolveNewCcEmail(e.target.value);
                              if (resolveEmailInputError.cc) {
                                setResolveEmailInputError((prev) => ({ ...prev, cc: undefined }));
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ',') {
                                e.preventDefault();
                                addResolveEmailToTarget(resolveNewCcEmail, 'cc');
                              }
                            }}
                            placeholder="Add CC email and press Enter..."
                            className="h-8 text-xs"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => addResolveEmailToTarget(resolveNewCcEmail, 'cc')}
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                            Add
                          </Button>
                        </div>
                        {resolveEmailInputError.cc && (
                          <p className="text-xs text-rose-600">{resolveEmailInputError.cc}</p>
                        )}
                      </div>

                      {/* Template Selector (when in Template mode) */}
                      {resolveEmailMode === 'template' && (
                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-slate-700">
                            Email Template (Fuel Surcharge Templates)
                          </Label>
                          {loadingTemplates ? (
                            <div className="h-8 rounded-md border border-slate-200 px-3 flex items-center gap-2 text-xs text-slate-600">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              Loading templates...
                            </div>
                          ) : campaignTemplates.length === 0 ? (
                            <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                              No templates found in Fuel Surcharge Templates. Switch to{' '}
                              <strong>Write Custom Email</strong> above.
                            </div>
                          ) : (
                            <SearchableSelect
                              value={resolveSelectedTemplateId}
                              onValueChange={(val) => {
                                setResolveSelectedTemplateId(val);
                                setResolveEmailSubjectEdited(false);
                                setResolveShowPreview(true);
                              }}
                              options={campaignTemplates.map((t) => ({
                                value: t.id,
                                label: t.name,
                                sublabel: t.subject
                                  ? compileTemplateStrings(t.subject, '').subject
                                  : 'No subject',
                              }))}
                              placeholder="Select an email template..."
                            />
                          )}
                        </div>
                      )}

                      {/* Email Subject */}
                      <div className="space-y-1">
                        <Label htmlFor="resolve-email-subject" className="text-xs font-medium text-slate-700">
                          Email Subject
                        </Label>
                        <Input
                          id="resolve-email-subject"
                          value={resolveEmailSubject}
                          onChange={(e) => {
                            setResolveEmailSubject(e.target.value);
                            setResolveEmailSubjectEdited(true);
                          }}
                          placeholder="Email subject line..."
                          className="h-8 text-xs"
                        />
                      </div>

                      {/* Template Preview */}
                      {resolveEmailMode === 'template' &&
                        resolveShowPreview &&
                        resolveSelectedTemplateId && (
                          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                            <div className="bg-slate-50 border-b border-slate-200 px-3 py-1.5 text-xs flex items-center justify-between gap-2">
                              <div className="min-w-0 truncate">
                                <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px] mr-1.5">
                                  Preview:
                                </span>
                                <span className="font-medium text-slate-800">
                                  {compiledResolveEmailPreview.subject}
                                </span>
                              </div>
                              <span className="shrink-0 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                                Live Preview
                              </span>
                            </div>
                            <iframe
                              title="Resolve Email Template Preview"
                              srcDoc={compiledResolveEmailPreview.html}
                              sandbox="allow-same-origin"
                              className="w-full h-[260px] border-0 bg-white"
                            />
                          </div>
                        )}

                      {/* Custom Email Body */}
                      {resolveEmailMode === 'custom' && (
                        <div className="space-y-1">
                          <Label htmlFor="resolve-custom-body" className="text-xs font-medium text-slate-700">
                            Email Message <span className="text-rose-600">*</span>
                          </Label>
                          <Textarea
                            id="resolve-custom-body"
                            value={resolveCustomBody}
                            onChange={(e) => {
                              setResolveCustomBody(e.target.value);
                              setResolveCustomBodyEdited(true);
                            }}
                            placeholder="Write your message to the customer..."
                            rows={6}
                            className="text-xs"
                          />
                        </div>
                      )}

                      {/* Attachments */}
                      <EmailAttachmentsInput
                        attachments={resolveEmailAttachments}
                        onChange={setResolveEmailAttachments}
                        disabled={busy}
                      />

                      {resolveEmailValidationError && (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                          {resolveEmailValidationError}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <Label
                    htmlFor="resolve-notes"
                    className="text-xs font-medium text-slate-700"
                  >
                    Resolution Notes
                    {resolutionMode === 'close_no_change' && (
                      <span className="text-rose-600 ml-0.5">*</span>
                    )}
                  </Label>
                  <Textarea
                    id="resolve-notes"
                    value={resolveNotes}
                    onChange={(e) => setResolveNotes(e.target.value)}
                    onBlur={() => setResolveNotesTouched(true)}
                    aria-invalid={
                      resolutionMode === 'close_no_change' &&
                      resolveNotesTouched &&
                      !resolveNotes.trim()
                    }
                    placeholder={
                      resolutionMode === 'close_no_change'
                        ? isFuelSurchargeEnquiry
                          ? 'Required: explain why this enquiry is being closed/cancelled without changes...'
                          : 'Required: explain why this enquiry is being closed without changing the invoice...'
                        : resolutionMode === 'credit_issued'
                          ? 'e.g. Raised credit memo for missed service and emailed customer.'
                          : resolutionMode === 'current_rate'
                            ? 'e.g. Explained surcharge calculation on phone; customer happy to continue.'
                            : 'e.g. Customer agreed to revised rate via phone/email.'
                    }
                    rows={2}
                    className="mt-1 text-sm"
                  />
                  {resolutionMode === 'close_no_change' &&
                    resolveNotesTouched &&
                    !resolveNotes.trim() && (
                      <p className="mt-1 text-xs text-rose-600">
                        Notes are required when closing an enquiry without any change.
                      </p>
                    )}
                </div>

                <Button
                  type="button"
                  disabled={
                    busy ||
                    (resolutionMode === 'close_no_change' && !resolveNotes.trim()) ||
                    (resolutionMode === 'credit_issued' && !resolveCreditMemoNumber.trim()) ||
                    Boolean(resolveEmailValidationError)
                  }
                  onClick={handleResolveSubmit}
                  className={`w-full text-white ${resolutionMode === 'close_no_change'
                    ? 'bg-slate-800 hover:bg-slate-900'
                    : resolutionMode === 'current_rate' || resolutionMode === 'credit_issued'
                      ? 'bg-[#095c7b] hover:bg-[#07475f]'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                >
                  {busy ? (
                    <Loader2
                      className="h-4 w-4 mr-2 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden="true" />
                  )}
                  {resolutionMode === 'close_no_change'
                    ? 'Close Enquiry (No Change)'
                    : resolutionMode === 'credit_issued'
                      ? !resolveCreditMemoNumber.trim()
                        ? 'Enter or Create Credit Memo to Close'
                        : sendConfirmEmail
                          ? 'Send Email & Close Enquiry'
                          : 'Close Enquiry (Credit Issued)'
                      : resolutionMode === 'current_rate'
                        ? `Resolve at ${currentRate}% (Current Rate)`
                        : `Apply ${offeredRate}% & Resolve`}
                </Button>
              </div>
            </TabsContent>

            {/* TAB 2: EMAIL & OFFER */}
            <TabsContent value="email" className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Mail
                      className="h-4 w-4 text-[#095c7b]"
                      aria-hidden="true"
                    />
                    Fuel Surcharge Templates
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Select a predefined email template from the{' '}
                    <strong className="font-semibold">
                      Fuel Surcharge Templates
                    </strong>{' '}
                    campaign bucket.
                  </p>
                </div>

                {/* Campaign Bucket Template Selector */}
                <div>
                  <Label className="text-xs font-medium text-slate-700">
                    Email Template (Fuel Surcharge Templates)
                  </Label>
                  <div className="mt-1">
                    {loadingTemplates ? (
                      <div className="h-9 rounded-md border border-slate-200 px-3 flex items-center gap-2 text-xs text-slate-600">
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                        Loading Fuel Surcharge Templates...
                      </div>
                    ) : campaignTemplates.length === 0 ? (
                      <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                        No templates found in the{' '}
                        <strong>Fuel Surcharge Templates</strong> campaign bucket.
                      </div>
                    ) : (
                      <SearchableSelect
                        value={selectedCampaignTemplateId}
                        onValueChange={(val) => {
                          setSelectedCampaignTemplateId(val);
                          setIsEmailSubjectEdited(false);
                          setShowEmailPreview(true);
                        }}
                        options={campaignTemplates.map((t) => ({
                          value: t.id,
                          label: t.name,
                          sublabel: t.subject
                            ? compileTemplateStrings(t.subject, '').subject
                            : 'No subject',
                        }))}
                        placeholder="Select a template from Fuel Surcharge Templates..."
                      />
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label
                      htmlFor="email-recipient"
                      className="text-xs font-medium text-slate-700"
                    >
                      Recipient Email
                    </Label>
                    {companyContacts.filter((c) => Boolean(c.email)).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1 mb-1">
                        {companyContacts
                          .filter((c) => Boolean(c.email))
                          .map((c) => {
                            const selected = parseEmailList(emailTo)
                              .map((e) => e.toLowerCase())
                              .includes(c.email.toLowerCase());
                            const label = c.name
                              ? `${c.name} (${c.email})`
                              : c.role
                                ? `${c.role} (${c.email})`
                                : c.email;
                            return (
                              <button
                                key={c.email}
                                type="button"
                                onClick={() => {
                                  const current = parseEmailList(emailTo);
                                  const lower = c.email.toLowerCase();
                                  const exists = current.some(
                                    (e) => e.toLowerCase() === lower
                                  );
                                  const next = exists
                                    ? current.filter(
                                      (e) => e.toLowerCase() !== lower
                                    )
                                    : [...current, c.email];
                                  setEmailTo(next.join(', '));
                                }}
                                className={`text-[11px] px-2 py-0.5 rounded-full border transition-colors ${selected
                                  ? 'bg-[#095c7b] text-white border-[#095c7b]'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                      </div>
                    )}
                    <Input
                      id="email-recipient"
                      type="text"
                      value={emailTo}
                      onChange={(e) => setEmailTo(e.target.value)}
                      onBlur={() => setEmailTouched(true)}
                      placeholder="customer@company.com, other@company.com"
                      aria-invalid={Boolean(emailTouched && emailError)}
                      aria-describedby={
                        emailTouched && emailError
                          ? 'email-recipient-error'
                          : undefined
                      }
                      className="mt-1 h-9 text-sm"
                    />
                    {emailTouched && emailError && (
                      <p
                        id="email-recipient-error"
                        className="mt-1 text-xs text-rose-600"
                      >
                        {emailError}
                      </p>
                    )}
                  </div>

                  <div>
                    <Label
                      htmlFor="email-cc"
                      className="text-xs font-medium text-slate-700"
                    >
                      CC <span className="text-slate-400 font-normal">(Optional)</span>
                    </Label>
                    <Input
                      id="email-cc"
                      type="text"
                      value={emailCc}
                      onChange={(e) => setEmailCc(e.target.value)}
                      placeholder="colleague@company.com, other@company.com"
                      aria-invalid={Boolean(ccEmailError)}
                      aria-describedby={
                        ccEmailError ? 'email-cc-error' : undefined
                      }
                      className="mt-1 h-9 text-sm"
                    />
                    {ccEmailError && (
                      <p
                        id="email-cc-error"
                        className="mt-1 text-xs text-rose-600"
                      >
                        {ccEmailError}
                      </p>
                    )}
                  </div>

                  <div>
                    <Label
                      htmlFor="offer-rate-input"
                      className="text-xs font-medium text-slate-700"
                    >
                      Offered Rate (%)
                    </Label>
                    <Input
                      id="offer-rate-input"
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      value={offeredRateInput}
                      onChange={(e) => setOfferedRateInput(e.target.value)}
                      disabled={Boolean(enquiry.offerSentAt)}
                      className="mt-1 h-9 text-sm tabular-nums"
                    />
                  </div>

                  {selectedCampaignTemplateId && (
                    <div className="flex items-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowEmailPreview((v) => !v)}
                        className="h-9 text-xs text-[#095c7b]"
                      >
                        {showEmailPreview ? 'Hide Template Preview' : 'Preview Template'}
                      </Button>
                    </div>
                  )}

                  {campaignTemplates.length > 0 && (
                    <div className="sm:col-span-2">
                      <Label
                        htmlFor="campaign-email-subject"
                        className="text-xs font-medium text-slate-700"
                      >
                        Email Subject
                      </Label>
                      <Input
                        id="campaign-email-subject"
                        value={emailSubject}
                        onChange={(e) => {
                          setEmailSubject(e.target.value);
                          setIsEmailSubjectEdited(true);
                        }}
                        placeholder="Email subject line..."
                        className="mt-1 h-9 text-sm"
                      />
                    </div>
                  )}

                  {showEmailPreview && selectedCampaignTemplateId && (
                    <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-white overflow-hidden">
                      <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 text-xs flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px] mr-2">
                            Subject:
                          </span>
                          <span className="font-semibold text-slate-900 break-words">
                            {compiledEmailPreview.subject}
                          </span>
                        </div>
                        <span className="shrink-0 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                          Live Preview
                        </span>
                      </div>
                      <iframe
                        title="Email Template Preview"
                        srcDoc={compiledEmailPreview.html}
                        sandbox="allow-same-origin"
                        className="w-full h-[320px] border-0 bg-white"
                      />
                    </div>
                  )}
                </div>

                <EmailAttachmentsInput
                  attachments={customerEmailAttachments}
                  onChange={setCustomerEmailAttachments}
                  disabled={busy}
                />

                {enquiry.offerSentAt && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                    A {offeredRate}% offer was already sent on{' '}
                    <span className="tabular-nums">
                      {new Date(enquiry.offerSentAt).toLocaleDateString('en-AU')}
                    </span>
                    . Use the <strong>Resolve</strong> tab to record their
                    acceptance or apply a new rate.
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    className="bg-[#095c7b] hover:bg-[#07475f] text-white"
                    disabled={
                      busy ||
                      Boolean(emailError) ||
                      Boolean(ccEmailError) ||
                      !selectedCampaignTemplateId
                    }
                    onClick={() => {
                      setEmailTouched(true);
                      if (emailError || ccEmailError || !selectedCampaignTemplateId) return;
                      const tpl = campaignTemplates.find(
                        (t) => t.id === selectedCampaignTemplateId
                      );
                      callEndpoint(
                        `/api/accounts-enquiries/${enquiry.id}/send-email`,
                        {
                          template: selectedCampaignTemplateId,
                          marketingTemplateId: selectedCampaignTemplateId,
                          to: parseEmailList(emailTo).join(', '),
                          cc: parseEmailList(emailCc).join(', ') || undefined,
                          subject: emailSubject.trim() || undefined,
                          offeredRate:
                            offeredRateInput !== ''
                              ? Number(offeredRateInput)
                              : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
                          attachments:
                            customerEmailAttachments.length > 0
                              ? customerEmailAttachments.map(({ name, url }) => ({
                                name,
                                url,
                              }))
                              : undefined,
                        },
                        `Sent "${tpl?.name || 'Template'}"`
                      );
                    }}
                  >
                    <Send className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                    Send Selected Template
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* TAB 3: FOLLOW-UP & ESCALATE */}
            <TabsContent value="escalate" className="mt-4 space-y-4">
              {/* Direct move to Franchisee Follow-up / Chase */}
              {enquiry.status !== 'franchisee_followup' &&
                !enquiry.financeFranchiseeTrack?.enabled &&
                enquiry.status !== 'sarah_cancellation_risk' && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-2xs">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <UserCheck className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                      Follow Up with {enquiry.franchisee}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Need the franchisee to check a missed service, extra charge, or
                      rate? Move this enquiry to <strong>Franchisee Follow-up</strong> to
                      log calls and email them directly.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        patchStatus('franchisee_followup', 'Franchisee Follow-up')
                      }
                      className="bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50"
                    >
                      Move to Franchisee Follow-up
                    </Button>
                  </div>
                )}

              {/* Offer Sent -> No response handoff */}
              {enquiry.status === 'offer_sent' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Clock
                      className="h-4 w-4 text-amber-700"
                      aria-hidden="true"
                    />
                    Awaiting Customer Response
                  </div>
                  <p className="text-xs text-slate-700">
                    If the customer has not responded to the {offeredRate}% offer,
                    hand off to Customer Success for 3-attempt follow-up.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      patchStatus('sarah_followup', 'CS Follow-up')
                    }
                  >
                    No Response &rarr; Hand to CS Follow-up
                  </Button>
                </div>
              )}

              {/* Sarah 3 Follow-Up Attempts */}
              {enquiry.status === 'sarah_followup' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm text-slate-900">
                      CS Follow-up Tracker (3 Attempts)
                    </h3>
                    <Badge variant="outline" className="tabular-nums">
                      {enquiry.sarahFollowUpAttempts.length} / 3 Attempts
                    </Badge>
                  </div>

                  {enquiry.sarahFollowUpAttempts.length > 0 && (
                    <div className="space-y-1.5">
                      {enquiry.sarahFollowUpAttempts.map((att) => (
                        <div
                          key={att.attemptNumber}
                          className="text-xs bg-white border border-slate-200 rounded-md px-3 py-2 flex justify-between gap-2"
                        >
                          <span className="text-slate-800">
                            <strong>Attempt {att.attemptNumber}:</strong>{' '}
                            {att.method.toUpperCase()} &mdash;{' '}
                            {att.outcome.replace('_', ' ')}
                            {att.notes ? ` (${att.notes})` : ''}
                          </span>
                          <span className="text-slate-600 tabular-nums shrink-0">
                            {new Date(att.attemptedAt).toLocaleDateString('en-AU')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      aria-pressed={followUpMethod === 'phone'}
                      variant={followUpMethod === 'phone' ? 'default' : 'outline'}
                      className={
                        followUpMethod === 'phone'
                          ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                          : ''
                      }
                      onClick={() => setFollowUpMethod('phone')}
                    >
                      <Phone className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Phone
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      aria-pressed={followUpMethod === 'email'}
                      variant={followUpMethod === 'email' ? 'default' : 'outline'}
                      className={
                        followUpMethod === 'email'
                          ? 'bg-[#095c7b] hover:bg-[#07475f] text-white'
                          : ''
                      }
                      onClick={() => setFollowUpMethod('email')}
                    >
                      <Mail className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Email
                    </Button>
                  </div>

                  <Textarea
                    value={csFollowUpNotes}
                    onChange={(e) => setCsFollowUpNotes(e.target.value)}
                    placeholder="Notes from this contact attempt..."
                    aria-label="CS contact attempt notes"
                    rows={2}
                    className="bg-white text-sm"
                  />

                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        {
                          outcome: 'no_answer',
                          label: 'Log No Answer',
                          variant: 'outline',
                        },
                        {
                          outcome: 'voicemail',
                          label: 'Log Voicemail',
                          variant: 'outline',
                        },
                        {
                          outcome: 'accepted',
                          label: `Customer Accepted (${offeredRate}%)`,
                          variant: 'default',
                        },
                        {
                          outcome: 'declined',
                          label: 'Declined (Cancellation Risk)',
                          variant: 'destructive',
                        },
                      ] as Array<{
                        outcome: SarahFollowUpOutcome;
                        label: string;
                        variant: any;
                      }>
                    ).map((btn) => (
                      <Button
                        key={btn.outcome}
                        type="button"
                        size="sm"
                        variant={btn.variant}
                        disabled={busy}
                        onClick={() =>
                          callEndpoint(
                            `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                            {
                              stage: 'sarah',
                              method: followUpMethod,
                              outcome: btn.outcome,
                              notes: csFollowUpNotes,
                            },
                            `Recorded: ${btn.label}`
                          )
                        }
                      >
                        {btn.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {/* Franchisee Step */}
              {(enquiry.status === 'franchisee_followup' ||
                (enquiry.financeFranchiseeTrack?.enabled &&
                  enquiry.financeFranchiseeTrack.status !== 'resolved')) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                        <UserCheck
                          className="h-4 w-4 text-amber-700"
                          aria-hidden="true"
                        />
                        Franchisee Follow-up ({enquiry.franchisee})
                      </h3>
                      <div className="flex items-center gap-1.5">
                        {enquiry.previousState ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              callEndpoint(
                                `/api/accounts-enquiries/${enquiry.id}/tracks`,
                                { action: 'undo_last' },
                                `Reverted: ${enquiry.previousState?.actionLabel}`
                              )
                            }
                            className="h-6 px-2 text-[11px] text-slate-700 hover:bg-amber-100 gap-1"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Undo
                          </Button>
                        ) : (
                          enquiry.status === 'franchisee_followup' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busy}
                              onClick={() =>
                                patchStatus('logged_explaining', 'Logged / Explaining')
                              }
                              className="h-6 px-2 text-[11px] text-slate-700 hover:bg-amber-100 gap-1"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              Return to Finance
                            </Button>
                          )
                        )}
                        <Badge
                          variant="outline"
                          className={
                            (enquiry.franchiseeChaseCount || 0) > 0
                              ? 'bg-sky-50 text-sky-800 border-sky-200 text-[11px]'
                              : 'bg-white text-slate-600 border-slate-200 text-[11px]'
                          }
                        >
                          {(enquiry.franchiseeChaseCount || 0) > 0
                            ? `Chased ${enquiry.franchiseeChaseCount}×${enquiry.lastFranchiseeChasedAt
                              ? ` • Last ${new Date(enquiry.lastFranchiseeChasedAt).toLocaleDateString('en-AU')}`
                              : ''
                            }`
                            : 'Not Chased Yet'}
                        </Badge>
                      </div>
                    </div>
                    <p className="text-xs text-slate-700">
                      3 CS contact attempts had no response. The assigned franchisee
                      should raise the {offeredRate}% offer at the next service.
                    </p>

                    {/* Linked Franchisee Details & Telephony Click-to-Dial */}
                    <div className="rounded-lg border border-amber-200/80 bg-white p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          Linked Franchisee Details
                        </div>
                        {franchiseeInfo?.franchiseeMobile && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busy}
                            onClick={async () => {
                              const mobile = franchiseeInfo.franchiseeMobile!;
                              const provider = resolveUserTelephonyProvider(userProfile);
                              const providerLabel = getTelephonyProviderLabel(provider);
                              const franName = franchiseeInfo.franchiseeContact || franchiseeInfo.franchiseeName || enquiry.franchisee || 'Franchisee';
                              initiateOutboundCall(mobile, userProfile, undefined, {
                                contactName: franName,
                                contactType: 'franchisee',
                                description: 'Franchisee',
                                ...(franchiseeInfo.franchiseeId ? { entityCollection: 'franchisees', entityId: String(franchiseeInfo.franchiseeId) } : {}),
                                enquiryId: String(enquiry.id),
                                sourceLabel: 'Accounts Enquiry',
                              });
                              await callEndpoint(
                                `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                                {
                                  stage: 'franchisee_chase',
                                  method: 'phone',
                                  outcome: 'chased',
                                  notes: `Initiated ${providerLabel} call to ${franchiseeInfo.franchiseeContact || franchiseeInfo.franchiseeName || enquiry.franchisee} (${mobile})`,
                                  phoneNumber: mobile,
                                  telephonyProvider: provider,
                                  franchiseeId: franchiseeInfo.franchiseeId,
                                  franchiseeName: franchiseeInfo.franchiseeName || enquiry.franchisee,
                                  actorEmail: user?.email || undefined,
                                },
                                `Calling ${mobile} via ${providerLabel}`
                              );
                            }}
                            className="h-7 px-2.5 text-xs bg-[#095c7b] hover:bg-[#074760] text-white gap-1.5"
                          >
                            <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Call ({franchiseeInfo.franchiseeMobile})</span>
                          </Button>
                        )}
                        {franchiseeInfo?.franchiseeMobile && (
                          <MobileCallQrButton
                            phoneNumber={franchiseeInfo.franchiseeMobile}
                            recipientName={franchiseeInfo.franchiseeContact || franchiseeInfo.franchiseeName || enquiry.franchisee || 'Franchisee'}
                            userProfile={userProfile}
                            entityCollection={franchiseeInfo.franchiseeId ? 'franchisees' : undefined}
                            entityId={franchiseeInfo.franchiseeId ? String(franchiseeInfo.franchiseeId) : undefined}
                            contactType="franchisee"
                            enquiryId={String(enquiry.id)}
                            sourceLabel="Accounts Enquiry"
                            className="h-7 w-7"
                          />
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <div className="text-[10px] font-medium text-slate-500">Franchisee</div>
                          <div className="font-semibold text-slate-900 truncate">
                            {franchiseeInfo?.franchiseeName || enquiry.franchisee || 'N/A'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-medium text-slate-500">Contact</div>
                          <div className="font-medium text-slate-800 truncate">
                            {franchiseeInfo?.franchiseeContact || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-medium text-slate-500">Email</div>
                          <div className="font-medium text-slate-800 truncate">
                            {franchiseeInfo?.franchiseeEmail || enquiry.franchiseeEmail || '—'}
                          </div>
                        </div>
                      </div>
                      {!franchiseeInfo?.franchiseeMobile && (
                        <div className="text-[11px] text-slate-500">
                          No mobile number found on the linked franchisee record.
                        </div>
                      )}
                    </div>

                    {/* Chase History */}
                    {(enquiry.franchiseeChaseLogs?.length || 0) > 0 && (
                      <div className="rounded-lg border border-amber-200/80 bg-white p-2.5 space-y-1.5">
                        <div className="text-[11px] font-semibold uppercase text-slate-500">
                          Franchisee Chase History
                        </div>
                        <div className="space-y-1 max-h-28 overflow-y-auto">
                          {enquiry.franchiseeChaseLogs!.map((log) => (
                            <div
                              key={log.id}
                              className="text-xs text-slate-700 flex items-start justify-between gap-2 border-b border-slate-100 last:border-0 pb-1 last:pb-0"
                            >
                              <div>
                                <span className="font-medium uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 mr-1.5">
                                  {log.method}
                                </span>
                                {log.subject ? (
                                  <span className="font-medium">{log.subject}</span>
                                ) : (
                                  <span>{log.notes || 'Chased franchisee'}</span>
                                )}
                                <div className="text-[11px] text-slate-500">
                                  By {log.chasedBy}
                                  {log.toEmail ? ` → ${log.toEmail}` : ''}
                                </div>
                              </div>
                              <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                                {new Date(log.chasedAt).toLocaleDateString('en-AU')}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Log Franchisee Chase (Phone / Email / SMS) */}
                    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-800">
                        Log Franchisee Chase
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['phone', 'email', 'sms'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setChaseMethod(m)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium uppercase transition-colors ${chaseMethod === m
                              ? 'bg-[#095c7b] text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                              }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                      <Textarea
                        value={chaseNotes}
                        onChange={(e) => setChaseNotes(e.target.value)}
                        placeholder="Notes from chasing the franchisee (e.g., left voicemail, promised to visit Thursday)..."
                        rows={2}
                        className="bg-white text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          callEndpoint(
                            `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                            {
                              stage: 'franchisee_chase',
                              method: chaseMethod,
                              outcome: 'chased',
                              notes: chaseNotes,
                            },
                            'Franchisee chase logged'
                          )
                        }
                      >
                        Log Franchisee Chase
                      </Button>
                    </div>

                    {/* Email Linked Franchisee Directly */}
                    <div className="rounded-lg border border-sky-200 bg-white p-3 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-[#095c7b]" />
                        Email Linked Franchisee ({enquiry.franchisee})
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[11px] text-slate-600">To (Franchisee Email)</Label>
                          <Input
                            value={franchiseeToEmail}
                            onChange={(e) => setFranchiseeToEmail(e.target.value)}
                            placeholder="franchisee@mailplus.com.au"
                            className="h-8 text-xs bg-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[11px] text-slate-600">From</Label>
                          <SearchableSelect
                            value={franchiseeEmailFrom}
                            onValueChange={setFranchiseeEmailFrom}
                            options={[
                              { value: 'accounts@mailplus.com.au', label: 'accounts@mailplus.com.au (Default)' },
                              ...(user?.email && user.email !== 'accounts@mailplus.com.au'
                                ? [{ value: user.email, label: `${user.email} (My Email)` }]
                                : []),
                            ]}
                            placeholder="Select sender email"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px] text-slate-600">Template</Label>
                        <SearchableSelect
                          value={franchiseeEmailTemplate}
                          onValueChange={(val) =>
                            applyFranchiseeTemplate(
                              val as 'next_service_followup' | 'urgent_second_chase' | 'custom',
                              enquiry
                            )
                          }
                          options={[
                            { value: 'next_service_followup', label: 'Next-Service Offer Follow-up' },
                            { value: 'urgent_second_chase', label: 'Urgent Second Chase' },
                            { value: 'custom', label: 'Custom Email' },
                          ]}
                          placeholder="Choose template"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px] text-slate-600">Subject</Label>
                        <Input
                          value={franchiseeEmailSubject}
                          onChange={(e) => {
                            setFranchiseeEmailTemplate('custom');
                            setFranchiseeEmailSubject(e.target.value);
                          }}
                          placeholder="Email subject..."
                          className="h-8 text-xs bg-white"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[11px] text-slate-600">Message</Label>
                        <Textarea
                          value={franchiseeEmailBody}
                          onChange={(e) => {
                            setFranchiseeEmailTemplate('custom');
                            setFranchiseeEmailBody(e.target.value);
                          }}
                          rows={4}
                          placeholder="Write message to franchisee..."
                          className="text-xs bg-white"
                        />
                      </div>

                      <EmailAttachmentsInput
                        attachments={franchiseeEmailAttachments}
                        onChange={setFranchiseeEmailAttachments}
                        disabled={busy}
                      />

                      <Button
                        type="button"
                        size="sm"
                        className="bg-[#095c7b] hover:bg-[#074861] text-white"
                        disabled={
                          busy ||
                          !franchiseeToEmail.trim() ||
                          !franchiseeEmailSubject.trim() ||
                          !franchiseeEmailBody.trim()
                        }
                        onClick={() =>
                          callEndpoint(
                            `/api/accounts-enquiries/${enquiry.id}/chase-franchisee-email`,
                            {
                              to: franchiseeToEmail.trim(),
                              fromEmail: franchiseeEmailFrom,
                              subject: franchiseeEmailSubject.trim(),
                              bodyText: franchiseeEmailBody.trim(),
                              templateKey: franchiseeEmailTemplate,
                              attachments:
                                franchiseeEmailAttachments.length > 0
                                  ? franchiseeEmailAttachments.map(({ name, url }) => ({
                                    name,
                                    url,
                                  }))
                                  : undefined,
                            },
                            `Chase email sent to ${franchiseeToEmail.trim()}`
                          )
                        }
                      >
                        <Send className="h-3.5 w-3.5 mr-1.5" />
                        Send &amp; Log Chase Email
                      </Button>
                    </div>

                    {/* Franchisee Outcome Resolution */}
                    <div className="pt-2 border-t border-amber-200 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-800">
                        Record Franchisee Outcome
                      </div>
                      <Textarea
                        value={franchiseeOutcomeNotes}
                        onChange={(e) => setFranchiseeOutcomeNotes(e.target.value)}
                        placeholder="Franchisee feedback / outcome notes..."
                        aria-label="Franchisee outcome notes"
                        rows={2}
                        className="bg-white text-sm"
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={busy}
                          onClick={() =>
                            callEndpoint(
                              `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                              {
                                stage: 'franchisee',
                                outcome: 'offer_honoured',
                                notes: franchiseeOutcomeNotes,
                              },
                              `Offer honoured! Rate updated to ${offeredRate}%.`
                            )
                          }
                        >
                          Offer Honoured (Apply {offeredRate}%)
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() =>
                            callEndpoint(
                              `/api/accounts-enquiries/${enquiry.id}/follow-up`,
                              {
                                stage: 'franchisee',
                                outcome: 'declined',
                                notes: franchiseeOutcomeNotes,
                              },
                              'Escalated to CS cancellation risk'
                            )
                          }
                        >
                          Declined &rarr; CS Takes Over
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

              {/* Sarah Cancellation Risk (Red) -> Handed off to CS (Finance work complete) */}
              {enquiry.status === 'sarah_cancellation_risk' && (
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert
                      className="h-5 w-5 text-rose-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <h3 className="font-semibold text-sm text-rose-950">
                        With Customer Success &mdash; Finance Work Complete
                      </h3>
                      <p className="text-xs text-rose-900 leading-relaxed">
                        This enquiry has been handed off to{' '}
                        <strong>{enquiry.assignedCsUserName || 'Sarah Hart'}</strong>{' '}
                        (Customer Success). No further Finance action is required—when CS
                        processes the cancellation or service change in Customer Success, this
                        enquiry will update automatically.
                      </p>
                    </div>
                  </div>
                  {(enquiry.csRequestDocId || enquiry.cancellationDocId) && (
                    <div className="flex flex-wrap gap-2 text-xs text-rose-800">
                      {enquiry.csRequestDocId && (
                        <span>
                          CS Request ID:{' '}
                          <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded border border-rose-200">
                            {enquiry.csRequestDocId}
                          </code>
                        </span>
                      )}
                      {enquiry.cancellationDocId && (
                        <span>
                          Cancellation Ticket:{' '}
                          <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded border border-rose-200">
                            {enquiry.cancellationDocId}
                          </code>
                        </span>
                      )}
                    </div>
                  )}
                  <details className="pt-2 border-t border-rose-200/70">
                    <summary className="text-xs font-medium text-rose-800 cursor-pointer hover:underline">
                      Admin / Manual Status Override
                    </summary>
                    <div className="mt-2.5 space-y-2.5">
                      <Textarea
                        value={adminOverrideNotes}
                        onChange={(e) => setAdminOverrideNotes(e.target.value)}
                        placeholder="Resolution notes (Saved or Cancelled)..."
                        aria-label="Admin override notes"
                        rows={2}
                        className="bg-white text-sm"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white"
                          disabled={busy}
                          onClick={() =>
                            patchStatus('saved', 'Saved (Same Rate)', adminOverrideNotes)
                          }
                        >
                          Mark Saved
                        </Button>
                        {confirmAdminCancel ? (
                          <div className="flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs">
                            <span className="font-medium text-rose-900">
                              Mark as Cancelled?
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              className="h-6 px-2 text-xs"
                              disabled={busy}
                              onClick={() => {
                                setConfirmAdminCancel(false);
                                patchStatus(
                                  'cancelled',
                                  'Processed for Cancellation',
                                  adminOverrideNotes
                                );
                              }}
                            >
                              Confirm Cancel
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-6 px-2 text-xs"
                              onClick={() => setConfirmAdminCancel(false)}
                            >
                              Keep Open
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => setConfirmAdminCancel(true)}
                          >
                            Mark Cancelled
                          </Button>
                        )}
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* Escalate to Customer Success */}
              {enquiry.status !== 'sarah_cancellation_risk' && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Escalate to Customer Success
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Hand this enquiry over if the customer requests
                      cancellation, mentions a competitor, or declines an offer.
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-slate-700">
                      Customer Success Assignee
                    </Label>
                    <div className="mt-1">
                      <SearchableSelect
                        value={selectedCsEmail}
                        onValueChange={setSelectedCsEmail}
                        options={csUsers.map((u) => ({
                          value: u.email,
                          label: u.displayName,
                          sublabel: u.email,
                        }))}
                        placeholder="Select Customer Success user..."
                      />
                    </div>
                  </div>

                  <div>
                    <Label
                      htmlFor="escalate-notes"
                      className="text-xs font-medium text-slate-700"
                    >
                      Escalation Notes
                    </Label>
                    <Textarea
                      id="escalate-notes"
                      value={escalateNotes}
                      onChange={(e) => setEscalateNotes(e.target.value)}
                      placeholder="Context for Customer Success (reason, customer feedback)..."
                      rows={2}
                      className="mt-1 text-sm"
                    />
                  </div>

                  <div
                    className={`rounded-xl border p-3.5 transition-colors ${keepFinanceChaseOpen
                      ? 'border-[#095c7b]/40 bg-[#095c7b]/[0.04]'
                      : 'border-slate-200 bg-slate-50/70'
                      }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <label
                        htmlFor="escalate-keep-finance-chase"
                        className="space-y-1 cursor-pointer select-none"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                          <UserCheck
                            className={`h-3.5 w-3.5 shrink-0 ${keepFinanceChaseOpen ? 'text-[#095c7b]' : 'text-slate-500'
                              }`}
                            aria-hidden="true"
                          />
                          <span>Keep following up with the franchisee too</span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Leave this on if Finance still needs to check a missed service,
                          extra charge, or rate with{' '}
                          <span className="font-medium text-slate-800">
                            {enquiry.franchisee || 'the franchisee'}
                          </span>{' '}
                          while{' '}
                          <span className="font-medium text-slate-800">
                            {csUsers.find((u) => u.email === selectedCsEmail)?.displayName ||
                              'Sarah Hart'}
                          </span>{' '}
                          speaks with the customer.
                        </p>
                      </label>
                      <Switch
                        id="escalate-keep-finance-chase"
                        checked={keepFinanceChaseOpen}
                        onCheckedChange={setKeepFinanceChaseOpen}
                        className="shrink-0 mt-0.5 data-[state=checked]:bg-[#095c7b]"
                      />
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full border-rose-300 text-rose-700 hover:bg-rose-50 hover:text-rose-800 font-medium"
                    disabled={busy}
                    onClick={() =>
                      callEndpoint(
                        `/api/accounts-enquiries/${enquiry.id}/escalate-sarah`,
                        {
                          notes:
                            escalateNotes.trim() ||
                            'Escalated to Customer Success',
                          assignedCsUserEmail: selectedCsEmail,
                          assignedCsUserName:
                            csUsers.find((u) => u.email === selectedCsEmail)
                              ?.displayName || 'Sarah Hart',
                          keepFinanceFranchiseeChaseOpen: keepFinanceChaseOpen,
                        },
                        keepFinanceChaseOpen
                          ? 'Sent to Customer Success — Finance will keep following up with the franchisee'
                          : 'Handed over to Customer Success'
                      )
                    }
                  >
                    {busy && (
                      <Loader2
                        className="h-3.5 w-3.5 mr-1.5 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    {keepFinanceChaseOpen
                      ? `Send to ${csUsers.find((u) => u.email === selectedCsEmail)?.displayName ||
                      'Sarah Hart'
                      } & Keep Chasing Franchisee`
                      : `Hand Over to ${csUsers.find((u) => u.email === selectedCsEmail)?.displayName ||
                      'Sarah Hart'
                      }`}
                  </Button>
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}

        {/* Activity Timeline */}
        <div className="border-t border-slate-200 pt-5">
          <h3 className="font-semibold text-xs uppercase tracking-wider text-slate-600 mb-3">
            Activity Timeline
          </h3>
          <div className="border-l border-slate-200 ml-1.5 pl-4 space-y-3">
            {(enquiry.timeline || [])
              .filter(
                (entry) =>
                  entry.actor !== 'System Reconciliation' &&
                  entry.actor !== 'Customer Success / Service Update'
              )
              .slice()
              .reverse()
              .map((entry) => (
                <div key={entry.id} className="relative text-xs">
                  <span
                    className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-slate-400 ring-2 ring-white"
                    aria-hidden="true"
                  />
                  <div className="flex items-baseline justify-between gap-2">
                    <strong className="text-slate-900 font-semibold">
                      {entry.action}
                    </strong>
                    <span className="text-slate-600 tabular-nums shrink-0 text-[11px]">
                      {new Date(entry.timestamp).toLocaleString('en-AU')}
                    </span>
                  </div>
                  <div className="text-slate-600 mt-0.5">By: {entry.actor}</div>
                  {entry.details && (
                    <div className="text-slate-700 mt-1 leading-relaxed">
                      {entry.details}
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      </div>

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Account Enquiry</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to permanently delete the enquiry for{' '}
              <span className="font-semibold text-slate-900">
                {enquiry.companyName}
              </span>
              ? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                handleDeleteEnquiry();
              }}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {deleting ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="h-4 w-4 mr-2" aria-hidden="true" />
              )}
              Delete Enquiry
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <InvoiceCreditDrawer
        open={creditDrawerOpen}
        onOpenChange={setCreditDrawerOpen}
        invoice={selectedCreditInvoice}
        onSuccess={(result) => {
          const cmNumber = result.creditMemoNumber;
          const prevCredited = Number(selectedCreditInvoice?.creditedAmount || 0);
          const nextCredited = Number(result.invoicePatch?.creditedAmount ?? prevCredited);
          const delta =
            nextCredited > prevCredited
              ? Number((nextCredited - prevCredited).toFixed(2))
              : undefined;
          const amtStr = delta !== undefined ? delta.toFixed(2) : '';

          setResolveCreditMemoNumber(cmNumber);
          setResolveCreditMemoId(result.creditMemoId);
          if (amtStr) {
            setResolveCreditAmount(amtStr);
          }

          if (selectedCreditInvoice) {
            const creditDateIso = new Date().toISOString().slice(0, 10);
            const incGst = delta ?? 0;
            const exGst = Number((incGst / 1.1).toFixed(2));
            const gst = Number((incGst - exGst).toFixed(2));
            setCustomerInvoices((prev) =>
              prev.map((inv) =>
                inv.docId === result.invoiceDocId
                  ? {
                    ...inv,
                    ...result.invoicePatch,
                    creditMemos: Array.isArray(result.invoicePatch?.creditMemos)
                      ? result.invoicePatch.creditMemos
                      : [
                        ...(inv.creditMemos || []),
                        {
                          creditMemoId: result.creditMemoId,
                          creditMemoInternalId: result.creditMemoId,
                          creditMemoNumber: cmNumber,
                          creditDate: creditDateIso,
                          creditMonth: creditDateIso.slice(0, 7),
                          amountExGst: exGst,
                          gstAmount: gst,
                          amountIncGst: incGst,
                          creditType:
                            inv.totalAmountIncGst > 0 && incGst >= inv.totalAmountIncGst - 0.01
                              ? 'Full'
                              : 'Partial',
                        },
                      ],
                  }
                  : inv
              )
            );
          }

          const invRef = selectedCreditInvoice?.invoiceNumber || enquiry.invoiceNumber;
          if (!resolveEmailSubjectEdited) {
            setResolveEmailSubject(
              `Credit Memo ${cmNumber} Issued — ${enquiry.companyName}${invRef ? ` (Invoice ${invRef})` : ''}`
            );
            setResolveEmailSubjectEdited(true);
          }
          if (!resolveCustomBodyEdited) {
            setResolveCustomBody(buildCreditEmailDraft(cmNumber, amtStr, invRef));
          }
        }}
      />
    </div>
  );
}

export function EnquiryDetailDrawer({
  enquiry,
  open,
  onOpenChange,
  onUpdated,
  onDeleted,
}: EnquiryDetailDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto bg-white p-0">
        <SheetHeader className="sr-only">
          <SheetTitle>{enquiry?.companyName || 'Enquiry Details'}</SheetTitle>
          <SheetDescription>Manage accounts enquiry</SheetDescription>
        </SheetHeader>
        <EnquiryDetailPanel
          enquiry={enquiry}
          active={open}
          onUpdated={onUpdated}
          onDeleted={onDeleted}
        />
      </SheetContent>
    </Sheet>
  );
}
