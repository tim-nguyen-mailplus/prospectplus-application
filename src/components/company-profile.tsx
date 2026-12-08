'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { cn } from '@/lib/utils'
import { CopyButton } from '@/components/ui/copy-button'
import { DialerInsightsDialog, DialerInsightsData } from '@/components/dialer-insights-dialog'
import { SpecialCustomerBanner } from '@/components/special-customer-banner'
import { isSpecialCustomer, resolveSpecialCustomerInfo, getSpecialCustomerPrefix } from '@/lib/special-customer-utils'

import {
  ArrowLeft,
  Building,
  Calendar as CalendarIcon,
  Clipboard,
  Link as LinkIcon,
  Mail,
  MapPin,
  History,
  Phone,
  Users,
  FileDigit,
  FileText,
  ClipboardEdit,
  TrendingUp,
  Info,
  PhoneCall,
  Key,
  Hash,
  Tag,
  Globe,
  User,
  Briefcase,
  Search,
  Edit,
  FileX,
  ExternalLink,
  Trash2,
  Plus,
  CalendarCheck,
  ShieldCheck,
  Loader2,
  Check,
  XCircle,
  AlertTriangle,
  Package,
  Layers,
  HelpCircle,
  Calendar,
  Clock,
  RefreshCw,
  UserCheck,
  Wrench,
  ShieldAlert,
  Flame,
  Percent,
  Receipt,
  Lock as LockIcon,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  X,
  Power,
  PowerOff,
  CheckSquare,
} from 'lucide-react'
import { RtaShipMateStatusDialog } from '@/components/rta-shipmate-status-dialog'
import { canManageRtaCustomerStatus, isFranchiseeRole } from '@/lib/lead-permissions'
import { OrganiseOnboardingDialog } from '@/components/customer-success/organise-onboarding-dialog'
import { ActiveServiceChangeDialog } from '@/components/customer-success/active-service-change-dialog'
import { getOnboardingRequestByLeadId } from '@/services/onboarding-service'
import type { OnboardingRequest } from '@/lib/types'
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import type { Lead, LeadStatus, Note, Address, Invoice, VisitNote, DiscoveryData, UserProfile } from '@/lib/types'
import { EmailVerificationBadge } from '@/components/ui/email-verification-badge'
import { verifyEmailsClient } from '@/lib/verify-email-client'
import { LocalMileStatusBadge } from './localmile-status-badge'
import { ReactivateLocalMileDialog } from './reactivate-localmile-dialog'
import { TransferLocalMileDialog } from './transfer-localmile-dialog'
import type { LocalMileCompanyStatusResponse } from '@/services/localmile-company-service'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'
import { format, isValid } from 'date-fns'
import { LeadStatusBadge } from '@/components/lead-status-badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useToast } from '@/hooks/use-toast'
import { Loader, FullScreenLoader } from '@/components/ui/loader'
import { MapModal } from '@/components/map-modal'
import { useAuth } from '@/hooks/use-auth'
import { CancelCustomerDialog } from '@/components/cancel-customer-dialog'
import { LogNoteDialog } from './log-note-dialog'
import { LossReasonPicker } from './loss-reason-picker'
import { collection, getDocs, orderBy, query, doc, getDoc, setDoc, where, onSnapshot, updateDoc, addDoc, serverTimestamp } from 'firebase/firestore'
import { firestore } from '@/lib/firebase'
import { canEditSignedCustomerAddress, canEditSignedCustomerIdentity, canFranchiseeAccessLead, canChangeFranchisee, isSignedOrWonCompany, canEditCompanyInvoicingAndFuelRules } from '@/lib/lead-permissions'
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite'
import { AccessDenied } from '@/components/access-denied'
import { RequestAddressChangeDialog } from '@/components/request-address-change-dialog'
import { RequestCompanyIdentityChangeDialog, type IdentityChangeFocus } from '@/components/request-company-identity-change-dialog'
import { NotifyUpsellDialog } from '@/components/notify-upsell-dialog'
import { Badge } from './ui/badge'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { DiscoveryRadarChart } from './discovery-radar-chart'
import { logActivity, updateLeadDetails, getAllUsers, getCompanyFromFirebase, deleteAdditionalAddress, getOperatorsForFranchisee, getAllFranchisees, isLostLeadStatus } from '@/services/firebase'
import { initiateOutboundCall, resolveUserTelephonyProvider, buildInitiatedCallActivity } from '@/lib/telephony'
import { MobileCallQrButton } from '@/components/telephony/mobile-call-qr-button'
import { formatInTimezone, parseDateString, safeFormatDate, getLeadDisplayDateValue, getLeadDisplayDateLabel, getInvoiceLineItems } from '@/lib/utils'
import { filterInvoicesByOwnershipPeriod, isUnrestrictedInvoiceViewer } from '@/lib/invoice-visibility'
import { getMergedCancellationHierarchy, autoMapLostOutcome, getCancellationTypeInfo } from '@/lib/cancellation-reasons-mapper'
import { extractCancellationAttachments, getScheduledCancellationFinishInfo, isScheduledCancellationActive } from '@/lib/scheduled-cancellation-helper'
import { RetentionHistoryCard } from '@/components/customer-success/retention-history-card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Textarea } from './ui/textarea'
import { CreateInvoiceDialog } from '@/components/create-invoice-dialog'
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog'
import { canCreateInvoiceFromCompanyProfile } from '@/lib/invoice-services-catalog'
import { isEligibleCustomerForBillingMonth, resolveCompanyCancellationYmd } from '@/lib/service-period-proration'
import { Input } from './ui/input'
import { CompanyScanMetrics } from './company-scan-metrics'
import { EditAddressDialog } from './edit-address-dialog'
import { ManageAdditionalAddressesDialog } from './manage-additional-addresses-dialog'
import { CustomerRunScheduleCard } from '@/components/operations/customer-run-schedule-card'
import type { TaggedAddress } from '@/lib/types'
import type { ResolvedMonthlyFuelSurcharge } from '@/lib/fuel-surcharge-history'

interface CompanyProfileProps {
  initialCompany: Lead;
  onNoteLogged: (newNote: Note) => void;
}

const formatAddressString = (address?: Address) => {
  if (!address) return 'N/A';
  const parts = [];
  if (address.address1 !== null && address.address1 !== undefined && address.address1 !== 'undefined' && address.address1.trim() !== '') {
    parts.push(address.address1);
  }
  if (address.street) parts.push(address.street);
  if (address.city) parts.push(address.city);
  if (address.state) parts.push(address.state);
  if (address.zip) parts.push(address.zip);
  if (address.country) parts.push(address.country);
  return parts.filter(Boolean).join(', ');
}

export function CompanyProfile({ initialCompany, onNoteLogged }: CompanyProfileProps) {
  const { user, userProfile, isSuperAdmin } = useAuth();

  if (userProfile && initialCompany && !canFranchiseeAccessLead(initialCompany, userProfile)) {
    return <AccessDenied customPageName={initialCompany.companyName ? `Company: ${initialCompany.companyName}` : 'Company Details'} />;
  }

  const { toast } = useToast();
  const isAdmin = userProfile?.activeRole === 'admin' || userProfile?.role === 'admin' || isSuperAdmin;
  const isFinance = Boolean(
    userProfile?.activeRole && ['finance', 'debt management', 'finance manager', 'finanace manager'].includes(userProfile.activeRole.toLowerCase())
  );
  const canManageInvoicingRules = canEditCompanyInvoicingAndFuelRules(userProfile, isSuperAdmin);
  const [company, setCompany] = useState<Lead>(initialCompany);
  const hasInvoiceRolePermission = canCreateInvoiceFromCompanyProfile(userProfile, isSuperAdmin);
  const canCreateInvoice =
    hasInvoiceRolePermission &&
    (isSignedOrWonCompany(company) ||
      isEligibleCustomerForBillingMonth(
        company,
        resolveCompanyCancellationYmd(company)?.slice(0, 7)
      ));

  const [isEditInvoicingRulesOpen, setIsEditInvoicingRulesOpen] = useState(false);
  const [adminFeeNotApplicableDraft, setAdminFeeNotApplicableDraft] = useState('');
  const [customerInvoiceTermsDraft, setCustomerInvoiceTermsDraft] = useState('');
  const [fuelSurchargeDraft, setFuelSurchargeDraft] = useState('');
  const [fuelSurchargeValueDraft, setFuelSurchargeValueDraft] = useState('');
  const [fixedFuelSurchargeDraft, setFixedFuelSurchargeDraft] = useState(false);
  const [maapBankAcctNoDraft, setMaapBankAcctNoDraft] = useState('');
  const [customerPoDraft, setCustomerPoDraft] = useState('');
  const [requiresPortalInvoiceDraft, setRequiresPortalInvoiceDraft] = useState(false);
  const [invoicePortalUrlDraft, setInvoicePortalUrlDraft] = useState('');
  const [rtaDisplayNameDraft, setRtaDisplayNameDraft] = useState('');
  const [updateInvoiceDateDraft, setUpdateInvoiceDateDraft] = useState(false);
  const [invoiceMethodDraft, setInvoiceMethodDraft] = useState('');
  const [invoiceConsolidationMethodDraft, setInvoiceConsolidationMethodDraft] = useState('');
  const [invoiceByEmailDraft, setInvoiceByEmailDraft] = useState(false);
  const [excludeFromBatchPrintingDraft, setExcludeFromBatchPrintingDraft] = useState(false);
  const [excludeFromDebtorCampaignDraft, setExcludeFromDebtorCampaignDraft] = useState(false);
  const [consolidatedInvoicesDraft, setConsolidatedInvoicesDraft] = useState(false);
  const [nationalAccountsDraft, setNationalAccountsDraft] = useState(false);
  const [useHosNameDraft, setUseHosNameDraft] = useState(false);
  const [savingInvoicingRules, setSavingInvoicingRules] = useState(false);

  const [isFuelHistoryOpen, setIsFuelHistoryOpen] = useState(false);
  const [fuelHistoryLoading, setFuelHistoryLoading] = useState(false);
  const [fuelHistoryTimeline, setFuelHistoryTimeline] = useState<ResolvedMonthlyFuelSurcharge[]>([]);
  const [fuelHistoryError, setFuelHistoryError] = useState<string | null>(null);

  const handleOpenFuelHistory = async () => {
    setIsFuelHistoryOpen(true);
    setFuelHistoryLoading(true);
    setFuelHistoryError(null);
    try {
      const token = user ? await user.getIdToken() : '';
      const res = await fetch(`/api/companies/${company.id}/fuel-surcharge-history`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to fetch fuel surcharge history');
      }
      setFuelHistoryTimeline(data.timeline || []);
    } catch (err: any) {
      setFuelHistoryError(err?.message || 'Unable to load fuel surcharge history');
    } finally {
      setFuelHistoryLoading(false);
    }
  };

  const [isRequestIdentityChangeOpen, setIsRequestIdentityChangeOpen] = useState(false);
  const [requestIdentityChangeFocus, setRequestIdentityChangeFocus] = useState<IdentityChangeFocus>('both');
  const openRequestIdentityChange = (focus: IdentityChangeFocus = 'both') => {
    setRequestIdentityChangeFocus(focus);
    setIsRequestIdentityChangeOpen(true);
  };

  const handleOpenEditInvoicingRules = () => {
    if (!canManageInvoicingRules) {
      toast({
        title: 'Access Denied',
        description: 'Only Admins, Super Admins, and Finance users can edit the fuel surcharge rate and invoicing rules.',
        variant: 'destructive',
      });
      return;
    }
    setAdminFeeNotApplicableDraft(company.accountAdminFeeNotApplicable ?? '');
    setCustomerInvoiceTermsDraft(company.customerInvoiceTerms || company.invoiceTerms || 'Net 15 Days');
    setFuelSurchargeDraft(company.serviceFuelSurcharge ?? '');
    setFuelSurchargeValueDraft(
      company.serviceFuelSurchargeValue !== undefined && company.serviceFuelSurchargeValue !== null
        ? String(company.serviceFuelSurchargeValue)
        : ''
    );
    const hasCustomVal =
      company.serviceFuelSurchargeValue !== undefined &&
      company.serviceFuelSurchargeValue !== null &&
      String(company.serviceFuelSurchargeValue).trim() !== '';
    const isFuelExempt = (company.serviceFuelSurcharge || '').toLowerCase() === 'no';
    setFixedFuelSurchargeDraft(
      typeof company.fixedFuelSurcharge === 'boolean'
        ? company.fixedFuelSurcharge
        : !isFuelExempt && hasCustomVal
    );
    setMaapBankAcctNoDraft(company.maapBankAcctNo || (company as any)?.maap_bank_acct_no || (company as any)?.maapBankAccountNo || '');
    setCustomerPoDraft(
      company.customerPO ||
      company.customerPo ||
      company.poNumber ||
      (company as any)?.purchaseOrderNumber ||
      ''
    );
    setRequiresPortalInvoiceDraft(Boolean(company.requiresPortalInvoiceSubmission));
    setInvoicePortalUrlDraft(company.invoicePortalUrl || '');
    setRtaDisplayNameDraft(company.rtaDisplayName || '');
    setUpdateInvoiceDateDraft(Boolean(company.updateInvoiceDate));
    setInvoiceMethodDraft(company.invoiceMethod || '');
    setInvoiceConsolidationMethodDraft(company.invoiceConsolidationMethod || '');
    setInvoiceByEmailDraft(Boolean(company.invoiceByEmail));
    setExcludeFromBatchPrintingDraft(Boolean(company.excludeFromBatchPrinting));
    setExcludeFromDebtorCampaignDraft(Boolean(company.excludeFromDebtorCampaign));
    setConsolidatedInvoicesDraft(Boolean(company.consolidatedInvoices));
    setNationalAccountsDraft(Boolean(company.nationalAccounts));
    setUseHosNameDraft(Boolean(company.useHosName));
    setIsEditInvoicingRulesOpen(true);
  };

  const refreshCompanyActivities = async () => {
    try {
      const actSnap = await getDocs(collection(firestore, 'companies', company.id, 'activity'));
      const activitiesData = actSnap.docs.map(d => ({ id: d.id, ...d.data() } as Activity));
      setCompany(prev => ({ ...prev, activity: activitiesData }));
    } catch { }
  };

  const handleSaveInvoicingRules = async () => {
    if (!canManageInvoicingRules) {
      toast({
        title: 'Access Denied',
        description: 'Only Admins, Super Admins, and Finance users can edit the fuel surcharge rate and invoicing rules.',
        variant: 'destructive',
      });
      return;
    }
    try {
      const isFuelExempt = fuelSurchargeDraft.toLowerCase() === 'no';
      const effectiveFixed = !isFuelExempt && fixedFuelSurchargeDraft;
      let effectiveFuelValue: number | null = null;
      if (effectiveFixed) {
        const cleanedRate = fuelSurchargeValueDraft.replace('%', '').trim();
        const parsedRate = parseFloat(cleanedRate);
        if (!cleanedRate || isNaN(parsedRate) || parsedRate < 0 || parsedRate > 100) {
          toast({
            title: 'Invalid Fixed Fuel Surcharge Rate',
            description: 'Please enter a valid percentage (0–100) when Fixed Fuel Surcharge is enabled.',
            variant: 'destructive',
          });
          setSavingInvoicingRules(false);
          return;
        }
        effectiveFuelValue = Number(parsedRate.toFixed(2));
      }

      setSavingInvoicingRules(true);
      const trimmedPo = customerPoDraft.trim();
      const trimmedPortalUrl = invoicePortalUrlDraft.trim();
      const updates: any = {
        accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
        customerInvoiceTerms: customerInvoiceTermsDraft,
        serviceFuelSurcharge: fuelSurchargeDraft,
        serviceFuelSurchargeValue: effectiveFuelValue,
        fixedFuelSurcharge: effectiveFixed,
        maapBankAcctNo: maapBankAcctNoDraft.trim(),
        customerPO: trimmedPo,
        customerPo: trimmedPo,
        poNumber: trimmedPo,
        requiresPortalInvoiceSubmission: requiresPortalInvoiceDraft,
        invoicePortalUrl: trimmedPortalUrl,
        rtaDisplayName: rtaDisplayNameDraft.trim(),
        updateInvoiceDate: updateInvoiceDateDraft,
        invoiceMethod: invoiceMethodDraft.trim(),
        invoiceConsolidationMethod: invoiceConsolidationMethodDraft.trim(),
        invoiceByEmail: invoiceByEmailDraft,
        excludeFromBatchPrinting: excludeFromBatchPrintingDraft,
        excludeFromDebtorCampaign: excludeFromDebtorCampaignDraft,
        consolidatedInvoices: consolidatedInvoicesDraft,
        nationalAccounts: nationalAccountsDraft,
        useHosName: useHosNameDraft,
      };

      await updateLeadDetails(company.id, company, updates);
      try {
        const leadRef = doc(firestore, 'leads', company.id);
        const leadSnap = await getDoc(leadRef);
        if (leadSnap.exists()) {
          await updateDoc(leadRef, updates);
        }
      } catch { }
      refreshCompanyActivities();

      // Record fuel surcharge history entry if rate/mode changed
      try {
        const token = user ? await user.getIdToken() : '';
        if (token) {
          await fetch(`/api/companies/${company.id}/fuel-surcharge-history`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              serviceFuelSurcharge: fuelSurchargeDraft,
              serviceFuelSurchargeValue: updates.serviceFuelSurchargeValue,
              fixedFuelSurcharge: effectiveFixed,
              source: 'profile_edit',
              reason: 'Updated via Company Profile Invoicing Rules',
            }),
          });
        }
      } catch (histErr) {
        console.warn('[CompanyProfile] Failed to record fuel surcharge history:', histErr);
      }

      setCompany(prev => ({
        ...prev,
        accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
        customerInvoiceTerms: customerInvoiceTermsDraft,
        serviceFuelSurcharge: fuelSurchargeDraft,
        serviceFuelSurchargeValue: effectiveFuelValue !== null ? effectiveFuelValue : undefined,
        fixedFuelSurcharge: effectiveFixed,
        maapBankAcctNo: maapBankAcctNoDraft.trim(),
        customerPO: trimmedPo,
        customerPo: trimmedPo,
        poNumber: trimmedPo,
        requiresPortalInvoiceSubmission: requiresPortalInvoiceDraft,
        invoicePortalUrl: trimmedPortalUrl,
        rtaDisplayName: rtaDisplayNameDraft.trim(),
        updateInvoiceDate: updateInvoiceDateDraft,
        invoiceMethod: invoiceMethodDraft.trim(),
        invoiceConsolidationMethod: invoiceConsolidationMethodDraft.trim(),
        invoiceByEmail: invoiceByEmailDraft,
        excludeFromBatchPrinting: excludeFromBatchPrintingDraft,
        excludeFromDebtorCampaign: excludeFromDebtorCampaignDraft,
        consolidatedInvoices: consolidatedInvoicesDraft,
        nationalAccounts: nationalAccountsDraft,
        useHosName: useHosNameDraft,
      }));

      // Sync all company params + updated Invoicing & Fee Rules to NetSuite (Script 1900)
      try {
        await sendCompanyCustomerUpdateToNetSuite({
          internalId: (company as any).netsuiteId || company.id,
          companyName: company.companyName || '',
          email: company.customerServiceEmail || '',
          serviceEmail: company.customerServiceEmail || '',
          accountsEmail: company.customerEmail || '',
          phone: company.customerPhone || '',
          accountsPhone: (company as any).accountsPhone || '',
          website: company.websiteUrl || '',
          industry: company.industryCategory || '',
          franchiseeId: (company as any).franchisee_id || (company as any).franchiseeId || '',
          prospectPlusId: company.id,
          abn: (company as any).abn || '',
          accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
          customerInvoiceTerms: customerInvoiceTermsDraft,
          invoiceTerms: (company as any).invoiceTerms || customerInvoiceTermsDraft,
          serviceFuelSurcharge: fuelSurchargeDraft,
          serviceFuelSurchargeValue: updates.serviceFuelSurchargeValue,
          maapBankAcctNo: maapBankAcctNoDraft.trim(),
          customerPO: trimmedPo,
          userEmail: user?.email || userProfile?.email || undefined,
        });
      } catch (nsErr) {
        console.warn('[CompanyProfile] Failed to sync invoicing & fee rules to NetSuite 1900:', nsErr);
      }

      toast({
        title: 'Invoicing & Fee Rules Updated',
        description: 'Customer payment terms and fee rules have been saved successfully.',
      });
      setIsEditInvoicingRulesOpen(false);
    } catch (e: any) {
      console.error(e);
      toast({
        title: 'Update Failed',
        description: e.message || 'Failed to update invoicing rules.',
        variant: 'destructive',
      });
    } finally {
      setSavingInvoicingRules(false);
    }
  };
  const [localMileJobs, setLocalMileJobs] = useState<any[]>([]);
  const [localMileStatus, setLocalMileStatus] = useState<LocalMileCompanyStatusResponse | null>(null);
  const [loadingLocalMileStatus, setLoadingLocalMileStatus] = useState(false);
  const [isReactivateLocalMileOpen, setIsReactivateLocalMileOpen] = useState(false);
  const [isTransferLocalMileOpen, setIsTransferLocalMileOpen] = useState(false);
  const [rtaStatusModalMode, setRtaStatusModalMode] = useState<'deactivate' | 'activate' | null>(null);
  const [isRtaDeactivated, setIsRtaDeactivated] = useState<boolean>(
    Boolean((initialCompany as any).mailplusCustomerDeactivated)
  );
  const [shipMateJobs, setShipMateJobs] = useState<any[]>([]);
  const [loadingShipMateJobs, setLoadingShipMateJobs] = useState<boolean>(true);
  const [selectedShipMateJob, setSelectedShipMateJob] = useState<any | null>(null);
  const [shipMateSearchQuery, setShipMateSearchQuery] = useState<string>('');
  const [shipMateStatusFilter, setShipMateStatusFilter] = useState<string>('all');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [showAllInvoices, setShowAllInvoices] = useState(false);
  const [isCreateInvoiceOpen, setIsCreateInvoiceOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);

  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [activeCsRequest, setActiveCsRequest] = useState<any | null>(null);
  const [activeCancellationRequest, setActiveCancellationRequest] = useState<any | null>(null);
  const [processedCancellationRecord, setProcessedCancellationRecord] = useState<any | null>(null);
  const [savedCancellationHistory, setSavedCancellationHistory] = useState<any[]>([]);
  const [isWithdrawingCancelReq, setIsWithdrawingCancelReq] = useState(false);
  const [isActiveCsDialogOpen, setIsActiveCsDialogOpen] = useState(false);

  useEffect(() => {
    if (!company?.id) return;
    let isMounted = true;
    const fetchActiveCs = async () => {
      try {
        const res = await fetch(`/api/cs-requests?leadId=${encodeURIComponent(company.id)}&prospectPlusId=${encodeURIComponent(company.prospectPlusId || '')}`);
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data.success) {
            setActiveCsRequest(data.activeRequest || null);
            setActiveCancellationRequest(data.activeCancellationRequest || null);
            setProcessedCancellationRecord(data.processedCancellationRequest || null);
            setSavedCancellationHistory(Array.isArray(data.savedCancellationHistory) ? data.savedCancellationHistory : []);
          }
        }
      } catch (e) {
        console.warn('[CompanyProfile] Could not fetch active CS request:', e);
      }
    };
    fetchActiveCs();
    return () => { isMounted = false; };
  }, [company?.id, company?.prospectPlusId, company?.serviceChangeRequested, company?.cancellationRequested]);

  useEffect(() => {
    const fetchThemes = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'cancellationThemes'));
        if (!snap.empty) {
          setCancellationThemes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }
      } catch (e) {
        console.warn('[CompanyProfile] Could not fetch cancellationThemes:', e);
      }
    };
    fetchThemes();
  }, []);

  const resolvedCancellation = useMemo(() => {
    if (!company) return null;

    const isLostStatus =
      company.status === 'Lost' ||
      company.customerStatus === 'Lost' ||
      company.status === 'Lost Customer' ||
      company.customerStatus === 'Lost Customer' ||
      company.status?.toLowerCase().includes('lost') ||
      company.customerStatus?.toLowerCase().includes('lost');

    const procReq = processedCancellationRecord || {};
    const sched = (company as any).scheduledCancellation || {};
    const isScheduled = !isLostStatus && isScheduledCancellationActive(company, processedCancellationRecord);

    const activeHierarchy = getMergedCancellationHierarchy(cancellationThemes);
    const autoMatch = isLostStatus
      ? autoMapLostOutcome(company.statusReason || company.status || company.customerStatus || '')
      : null;

    // 1. Theme
    let themeName = company.cancellationTheme || sched.cancellationTheme || procReq.cancellationTheme || '';
    const resolvedThemeId = company.cancellationThemeId || sched.cancellationThemeId || procReq.cancellationThemeId || '';
    if (!themeName && resolvedThemeId) {
      const foundTheme = activeHierarchy.find((t: any) => String(t.id) === String(resolvedThemeId));
      if (foundTheme) themeName = foundTheme.name;
    }
    if (!themeName && autoMatch) {
      themeName = autoMatch.themeName;
    }

    // 2. Category / Why
    let categoryName = company.cancellationCategory || sched.cancellationCategory || procReq.cancellationWhy || procReq.cancellationCategory || '';
    const resolvedWhyId = company.cancellationWhyId || sched.cancellationWhyId || procReq.cancellationWhyId || '';
    if (!categoryName && resolvedWhyId) {
      for (const t of activeHierarchy) {
        const foundWhy = t.whys?.find((w: any) => String(w.id) === String(resolvedWhyId));
        if (foundWhy) {
          categoryName = foundWhy.name;
          if (!themeName) themeName = t.name;
          break;
        }
      }
    }
    if (!categoryName && autoMatch) {
      categoryName = autoMatch.whyName;
    }

    // 3. Reason
    let reasonName = company.cancellationReason || sched.cancellationReason || procReq.cancellationReason || '';
    const resolvedReasonId = company.cancellationReasonId || sched.cancellationReasonId || procReq.cancellationReasonId || '';
    if (!reasonName && resolvedReasonId) {
      for (const t of activeHierarchy) {
        for (const w of t.whys || []) {
          const foundReason = w.reasons?.find((r: any) => String(r.id) === String(resolvedReasonId));
          if (foundReason) {
            reasonName = foundReason.name;
            if (!categoryName) categoryName = w.name;
            if (!themeName) themeName = t.name;
            break;
          }
        }
      }
    }
    if (!reasonName && autoMatch) {
      reasonName = autoMatch.reasonName;
    }
    if (!reasonName && isLostStatus && company.statusReason) {
      reasonName = company.statusReason;
    }

    const hasSpecificDetails = Boolean(
      company.cancellationTheme ||
      company.cancellationCategory ||
      company.cancellationReason ||
      company.cancellationThemeId ||
      company.cancellationWhyId ||
      company.cancellationReasonId ||
      themeName ||
      categoryName ||
      reasonName ||
      isScheduled
    );

    if (!isLostStatus && !isScheduled) return null;
    if (!hasSpecificDetails) return null;

    const cancellationDateStr =
      sched.cancellationDate ||
      sched.effectiveDate ||
      company.cancellationdate ||
      (company as any).cancellationDate ||
      procReq.trueServiceCancellationDate ||
      procReq.cancellationDate ||
      null;
    let processedAt: any =
      procReq.processedAt ||
      procReq.cancelledAt ||
      (company as any).cancellationProcessedAt ||
      (company as any).processedAt ||
      (company as any).cancelledAt ||
      company.serviceCancelledOnDate ||
      procReq.serviceCancelledOnDate ||
      (company as any).scheduledCancellation?.processedAt ||
      null;

    let processedBy: string =
      procReq.processedBy ||
      procReq.cancelledBy ||
      (company as any).cancellationProcessedBy ||
      (company as any).processedBy ||
      (company as any).cancelledBy ||
      company.serviceCancelledBy ||
      procReq.serviceCancelledBy ||
      (company as any).scheduledCancellation?.processedBy ||
      '';

    if (!processedAt && Array.isArray(company.activity) && company.activity.length > 0) {
      const sortedActs = [...company.activity].sort(
        (a, b) => new Date(b.date || (b as any).createdAt || 0).getTime() - new Date(a.date || (a as any).createdAt || 0).getTime()
      );
      const lossAct =
        sortedActs.find(a => {
          const txt = String(a.notes || '').toLowerCase();
          return (
            txt.includes('cancellation processed') ||
            txt.includes('cancellation completed') ||
            txt.includes('marked as lost') ||
            txt.includes('scheduled customer cancellation') ||
            txt.includes('status updated to lost') ||
            (reasonName && txt.includes(reasonName.toLowerCase())) ||
            /outcome:\s*.*(lost|disqualified|not interested|wrong|invalid|duplicate|no longer trading|unqualified|do not call|dnc)/i.test(txt)
          );
        }) || sortedActs.find(a => String(a.notes || '').toLowerCase().includes('outcome:'));

      if (lossAct) {
        processedAt = lossAct.date || (lossAct as any).createdAt || null;
        if (!processedBy && lossAct.author) {
          processedBy = lossAct.author;
        }
      }
    }

    if (!processedAt) {
      processedAt =
        (procReq.status === 'Cancelled' ? procReq.updatedAt || procReq.requestedDate || procReq.createdAt : null) ||
        (company as any).updatedAt ||
        company.lastProspected ||
        cancellationDateStr ||
        null;
    }

    const typeInfo = getCancellationTypeInfo({
      cancellationReason: reasonName,
      cancellationType: (company as any).cancellationType || sched.cancellationType || procReq.cancellationType,
      cancelledByFranchisee: (company as any).cancelledByFranchisee ?? sched.cancelledByFranchisee ?? procReq.cancelledByFranchisee,
      isFranchiseeCancelled: (company as any).isFranchiseeCancelled ?? sched.isFranchiseeCancelled ?? procReq.isFranchiseeCancelled
    });

    const finishInfo = isScheduled
      ? getScheduledCancellationFinishInfo(cancellationDateStr)
      : null;

    const attachments = extractCancellationAttachments(procReq, sched, company);

    return {
      isLost: isLostStatus,
      isScheduled,
      finishInfo,
      attachments,
      themeName: themeName || 'Uncategorized Theme',
      categoryName: categoryName || 'Uncategorized Category',
      reasonName: reasonName || 'No specific reason specified',
      cancellationDate: cancellationDateStr,
      processedAt,
      processedBy,
      statusReason: company.statusReason || sched.notes || procReq.notes || company.cancellationNotes || '',
      typeInfo,
    };
  }, [company, cancellationThemes, processedCancellationRecord]);

  const pendingCancellationRequest = useMemo(() => {
    if (!company) return null;
    const isLostStatus =
      company.status === 'Lost' ||
      company.customerStatus === 'Lost' ||
      company.status === 'Lost Customer' ||
      company.customerStatus === 'Lost Customer' ||
      company.status?.toLowerCase().includes('lost') ||
      company.customerStatus?.toLowerCase().includes('lost');

    if (isLostStatus) return null;

    const scheduled = (company as any).scheduledCancellation;
    const hasPendingFlag = Boolean(
      activeCancellationRequest ||
      company.cancellationRequested ||
      (company.customerStatus as string) === 'Cancellation Requested' ||
      (company.status as string) === 'Cancellation Requested' ||
      (scheduled && scheduled.status === 'Scheduled')
    );

    if (!hasPendingFlag) return null;

    const activeHierarchy = getMergedCancellationHierarchy(cancellationThemes);
    const reqObj = activeCancellationRequest || {};

    let themeName = reqObj.cancellationTheme || company.cancellationTheme || scheduled?.themeName || '';
    const themeId = reqObj.cancellationThemeId || company.cancellationThemeId || scheduled?.themeId || '';
    if (!themeName && themeId) {
      const foundTheme = activeHierarchy.find((t: any) => String(t.id) === String(themeId));
      if (foundTheme) themeName = foundTheme.name;
    }

    let categoryName = reqObj.cancellationWhy || reqObj.cancellationCategory || company.cancellationCategory || (company as any).cancellationWhy || scheduled?.whyName || '';
    const whyId = reqObj.cancellationWhyId || company.cancellationWhyId || scheduled?.whyId || '';
    if (!categoryName && whyId) {
      for (const t of activeHierarchy) {
        const foundWhy = t.whys?.find((w: any) => String(w.id) === String(whyId));
        if (foundWhy) {
          categoryName = foundWhy.name;
          if (!themeName) themeName = t.name;
          break;
        }
      }
    }

    let reasonName = reqObj.cancellationReason || company.cancellationReason || scheduled?.reasonName || '';
    const reasonId = reqObj.cancellationReasonId || company.cancellationReasonId || scheduled?.reasonId || '';
    if (!reasonName && reasonId) {
      for (const t of activeHierarchy) {
        for (const w of t.whys || []) {
          const foundReason = w.reasons?.find((r: any) => String(r.id) === String(reasonId));
          if (foundReason) {
            reasonName = foundReason.name;
            if (!categoryName) categoryName = w.name;
            if (!themeName) themeName = t.name;
            break;
          }
        }
      }
    }

    const cancellationDate =
      reqObj.cancellationDate ||
      reqObj.effectiveDate ||
      scheduled?.effectiveDate ||
      company.cancellationdate ||
      (company as any).cancellationDate ||
      '';

    const requestedDate = reqObj.requestedDate || reqObj.createdAt || scheduled?.scheduledAt || '';
    const requestedBy = reqObj.requestedBy || '';
    const capturedBy = reqObj.capturedBy || reqObj.processedBy || scheduled?.scheduledBy || '';
    const notes = reqObj.notes || reqObj.cancellationNotes || company.cancellationNotes || scheduled?.notes || '';
    const statusLabel = scheduled?.status === 'Scheduled' ? 'Scheduled Cancellation' : (reqObj.status || 'Pending Review');
    const requestId = reqObj.id || `doc-${company.id}`;

    return {
      requestId,
      statusLabel,
      themeName: themeName || 'Uncategorized Theme',
      categoryName: categoryName || 'Uncategorized Category',
      reasonName: reasonName || 'Not specified',
      cancellationDate,
      requestedDate,
      requestedBy,
      capturedBy,
      notes,
    };
  }, [company, activeCancellationRequest, cancellationThemes]);

  const handleWithdrawCancellationRequest = async () => {
    if (!company?.id || !pendingCancellationRequest) return;
    setIsWithdrawingCancelReq(true);
    try {
      const res = await fetch('/api/cs-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: pendingCancellationRequest.requestId,
          leadId: company.id,
          prospectPlusId: company.prospectPlusId || '',
          requestType: 'cancellation',
          action: 'cancel',
          userDisplayName: userProfile?.displayName || userProfile?.email || 'Staff User',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to withdraw cancellation request');
      }
      setActiveCancellationRequest(null);
      setProcessedCancellationRecord(null);
      setCompany(prev => ({
        ...prev,
        cancellationRequested: false,
        cancellationReason: undefined,
        cancellationReasonId: undefined,
        cancellationTheme: undefined,
        cancellationThemeId: undefined,
        cancellationWhy: undefined,
        cancellationWhyId: undefined,
        cancellationCategory: undefined,
        cancellationNotes: undefined,
        cancellationDate: undefined,
        cancellationdate: undefined,
        trueServiceCancellationDate: undefined,
        cancellationProcessedAt: undefined,
        cancellationProcessedBy: undefined,
        serviceCancelledOnDate: undefined,
        serviceCancelledBy: undefined,
        cancellationType: undefined,
        scheduledCancellation: undefined,
        customerStatus: prev.customerStatus === 'Cancellation Requested' ? 'Signed' : prev.customerStatus,
      }));
      toast({
        title: 'Cancellation Request Withdrawn',
        description: 'The cancellation request has been withdrawn, all cancellation details deleted, and the withdrawal recorded in activity history.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: err?.message || 'Could not withdraw cancellation request.',
      });
    } finally {
      setIsWithdrawingCancelReq(false);
    }
  };

  const sortedNotes = useMemo(() => {
    return [...(company.notes || [])].sort((a, b) => {
      const timeA = new Date(a.date || (a as any).createdAt || 0).getTime();
      const timeB = new Date(b.date || (b as any).createdAt || 0).getTime();
      return timeB - timeA;
    });
  }, [company.notes]);

  const sortedCalls = useMemo(() => {
    const calls = (company.activity || []).filter(a => a.type === 'Call' || a.notes?.includes('Initiated call') || a.aircallStatus === 'initiated' || a.telephonyStatus === 'initiated' || a.callId);
    return [...calls].sort((a, b) => {
      const timeA = new Date(a.date || (a as any).createdAt || 0).getTime();
      const timeB = new Date(b.date || (b as any).createdAt || 0).getTime();
      return timeB - timeA;
    });
  }, [company.activity]);

  const sortedActivities = useMemo(() => {
    return [...(company.activity || [])].sort((a, b) => {
      const timeA = new Date(a.date || (a as any).createdAt || 0).getTime();
      const timeB = new Date(b.date || (b as any).createdAt || 0).getTime();
      return timeB - timeA;
    });
  }, [company.activity]);

  const sortedEmails = useMemo(() => {
    return [...(company.emails || [])].sort((a, b) => {
      const timeA = new Date(a.sentAt || (a as any).date || (a as any).createdAt || 0).getTime();
      const timeB = new Date(b.sentAt || (b as any).date || (b as any).createdAt || 0).getTime();
      return timeB - timeA;
    });
  }, [company.emails]);

  useEffect(() => {
    if (!company?.id) return;

    let leadsJobs: any[] = [];
    let companiesJobs: any[] = [];

    const updateCombinedJobs = () => {
      const jobMap = new Map<string, any>();
      leadsJobs.forEach(job => {
        const key = String(job.jobId || job.id);
        jobMap.set(key, { ...job, id: key });
      });
      companiesJobs.forEach(job => {
        const key = String(job.jobId || job.id);
        const existing = jobMap.get(key);
        jobMap.set(key, { ...(existing || {}), ...job, id: key });
      });

      const jobsList = Array.from(jobMap.values());
      jobsList.sort((a: any, b: any) => {
        const aTime = a.updatedAt?.seconds ? a.updatedAt.seconds * 1000 : new Date(a.updatedAt || a.createdAt || 0).getTime();
        const bTime = b.updatedAt?.seconds ? b.updatedAt.seconds * 1000 : new Date(b.updatedAt || b.createdAt || 0).getTime();
        return bTime - aTime;
      });
      setLocalMileJobs(jobsList);

      if (jobsList.length > 0) {
        const validJobsCount = jobsList.filter(j => j.status !== 'recredited' && j.status !== 'cancelled').length;
        const computedTrials = Math.max(0, 5 - validJobsCount);
        const computedJobCount = jobsList.length;

        if (company.jobCount !== computedJobCount || company.localMileTrialsRemaining !== computedTrials || !company.hasCreatedJob) {
          const statsUpdate = {
            jobCount: computedJobCount,
            hasCreatedJob: true,
            localMileTrialsRemaining: computedTrials,
          };

          updateDoc(doc(firestore, 'leads', company.id), statsUpdate).catch(() => { });
          updateDoc(doc(firestore, 'companies', company.id), statsUpdate).catch(() => { });

          setCompany(prev => prev ? {
            ...prev,
            jobCount: computedJobCount,
            hasCreatedJob: true,
            localMileTrialsRemaining: computedTrials
          } : prev);
        }
      }
    };

    const qLeads = query(collection(firestore, 'leads', company.id, 'localMileJobs'));
    const qCompanies = query(collection(firestore, 'companies', company.id, 'localMileJobs'));

    const unsubLeads = onSnapshot(qLeads, (snapshot) => {
      leadsJobs = snapshot.docs.map(doc => ({ ...(doc.data() as any), id: doc.id }));
      updateCombinedJobs();
    }, (err) => console.warn('Error listening to leads localMileJobs:', err));

    const unsubCompanies = onSnapshot(qCompanies, (snapshot) => {
      companiesJobs = snapshot.docs.map(doc => ({ ...(doc.data() as any), id: doc.id }));
      updateCombinedJobs();
    }, (err) => console.warn('Error listening to companies localMileJobs:', err));

    return () => {
      unsubLeads();
      unsubCompanies();
    };
  }, [company?.id, company?.jobCount, company?.localMileTrialsRemaining, company?.hasCreatedJob]);

  const fetchLocalMileStatus = useCallback(async () => {
    if (!company?.id) return;
    try {
      setLoadingLocalMileStatus(true);
      const res = await fetch(`/api/localmile/company-status?companyId=${encodeURIComponent(company.id)}`);
      if (res.ok) {
        const data = await res.json();
        setLocalMileStatus(data);
      }
    } catch (e) {
      console.warn('[CompanyProfile] Failed to fetch LocalMile status:', e);
    } finally {
      setLoadingLocalMileStatus(false);
    }
  }, [company?.id]);

  useEffect(() => {
    if (company?.id) {
      fetchLocalMileStatus();
    }
  }, [company?.id, fetchLocalMileStatus]);

  useEffect(() => {
    if (!company?.id) return;
    const q = query(collection(firestore, 'companies', company.id, 'shipMateJobs'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const jobsList = snapshot.docs.map(docSnap => ({ ...(docSnap.data() as any), id: docSnap.id }));
      jobsList.sort((a: any, b: any) => {
        const aTime = a.updatedAt?.seconds ? a.updatedAt.seconds * 1000 : new Date(a.dateCreated || a.createdAt || 0).getTime();
        const bTime = b.updatedAt?.seconds ? b.updatedAt.seconds * 1000 : new Date(b.dateCreated || b.createdAt || 0).getTime();
        return bTime - aTime;
      });
      setShipMateJobs(jobsList);
      setLoadingShipMateJobs(false);
    }, (err) => {
      console.error('Error fetching shipMateJobs subcollection:', err);
      setLoadingShipMateJobs(false);
    });
    return () => unsubscribe();
  }, [company?.id]);

  const filteredShipMateJobs = useMemo(() => {
    return shipMateJobs.filter(job => {
      const matchesSearch = !shipMateSearchQuery.trim() ||
        (job.jobId || '').toLowerCase().includes(shipMateSearchQuery.toLowerCase().trim()) ||
        (job.customerId || '').toLowerCase().includes(shipMateSearchQuery.toLowerCase().trim()) ||
        JSON.stringify(job.rawPayload || {}).toLowerCase().includes(shipMateSearchQuery.toLowerCase().trim());
      const matchesStatus = shipMateStatusFilter === 'all' || (job.status || '').toLowerCase() === shipMateStatusFilter.toLowerCase();
      return matchesSearch && matchesStatus;
    });
  }, [shipMateJobs, shipMateSearchQuery, shipMateStatusFilter]);

  const [invoiceSortBy, setInvoiceSortBy] = useState<'date' | 'invoiceId'>('date');
  const [invoiceSortOrder, setInvoiceSortOrder] = useState<'desc' | 'asc'>('desc');
  const [invoiceIdFilter, setInvoiceIdFilter] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('all');
  const [invoiceDateFrom, setInvoiceDateFrom] = useState('');
  const [invoiceDateTo, setInvoiceDateTo] = useState('');

  const getInvoiceTimestampMs = useCallback((inv: any): number => {
    if (!inv) return 0;
    const raw = inv.invoiceDate || inv.tranDate || inv.periodEndDate || inv.createdAt || inv.updatedAt;
    if (!raw) return 0;
    const parsed = parseDateString(raw);
    if (parsed && isValid(parsed)) {
      return parsed.getTime();
    }
    if (typeof raw === 'object' && 'seconds' in raw) {
      return Number(raw.seconds) * 1000;
    }
    const s = String(raw).trim();
    if (s.includes('/')) {
      const parts = s.split('/');
      if (parts.length === 3) {
        const d = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const y = parts[2].length === 2 ? 2000 + parseInt(parts[2], 10) : parseInt(parts[2], 10);
        const dt = new Date(y, m, d);
        if (!isNaN(dt.getTime())) return dt.getTime();
      }
    }
    const fallback = Date.parse(s);
    return isNaN(fallback) ? 0 : fallback;
  }, []);

  const getInvoiceCreatedTimestampMs = useCallback((inv: any): number => {
    if (!inv) return 0;
    const raw = inv.createdAt || inv.updatedAt;
    if (!raw) return 0;
    const parsed = parseDateString(raw);
    if (parsed && isValid(parsed)) return parsed.getTime();
    if (typeof raw === 'object' && 'seconds' in raw) return Number(raw.seconds) * 1000;
    const fallback = Date.parse(String(raw));
    return isNaN(fallback) ? 0 : fallback;
  }, []);

  const getInvoiceDisplayId = useCallback((inv: any): string => {
    return String(inv?.invoiceDocumentID || inv?.documentId || inv?.id || '').trim();
  }, []);

  const compareInvoicesByDateDesc = useCallback((a: any, b: any): number => {
    const diff = getInvoiceTimestampMs(b) - getInvoiceTimestampMs(a);
    if (diff !== 0) return diff;
    const createdDiff = getInvoiceCreatedTimestampMs(b) - getInvoiceCreatedTimestampMs(a);
    if (createdDiff !== 0) return createdDiff;
    return getInvoiceDisplayId(b).localeCompare(getInvoiceDisplayId(a), undefined, { numeric: true, sensitivity: 'base' });
  }, [getInvoiceTimestampMs, getInvoiceCreatedTimestampMs, getInvoiceDisplayId]);

  const sortedInvoices = useMemo(() => {
    if (!invoices || invoices.length === 0) return [];
    const copy = [...invoices];
    copy.sort((a, b) => {
      if (invoiceSortBy === 'invoiceId') {
        const idCompare = getInvoiceDisplayId(a).localeCompare(getInvoiceDisplayId(b), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
        if (idCompare !== 0) {
          return invoiceSortOrder === 'asc' ? idCompare : -idCompare;
        }
        return compareInvoicesByDateDesc(a, b);
      }
      const dateDesc = compareInvoicesByDateDesc(a, b);
      return invoiceSortOrder === 'asc' ? -dateDesc : dateDesc;
    });
    return copy;
  }, [invoices, invoiceSortBy, invoiceSortOrder, getInvoiceDisplayId, compareInvoicesByDateDesc]);

  const { recentInvoices, olderInvoices } = useMemo(() => {
    if (!sortedInvoices || sortedInvoices.length === 0) return { recentInvoices: [], olderInvoices: [] };
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    const cutoffTime = oneYearAgo.getTime();

    const recent: Invoice[] = [];
    const older: Invoice[] = [];

    sortedInvoices.forEach(inv => {
      const invTime = getInvoiceTimestampMs(inv);
      if (!invTime || invTime >= cutoffTime) {
        recent.push(inv);
      } else {
        older.push(inv);
      }
    });

    return { recentInvoices: recent, olderInvoices: older };
  }, [sortedInvoices, getInvoiceTimestampMs]);

  const availableInvoiceStatuses = useMemo(() => {
    const statusSet = new Set<string>();
    (invoices || []).forEach(inv => {
      const s = String(inv?.invoiceStatus || inv?.status || '').trim();
      if (s) statusSet.add(s);
    });
    return Array.from(statusSet).sort((a, b) => a.localeCompare(b));
  }, [invoices]);

  const hasActiveInvoiceFilters = Boolean(
    invoiceIdFilter.trim() ||
    invoiceStatusFilter !== 'all' ||
    invoiceDateFrom ||
    invoiceDateTo
  );

  const displayedInvoices = useMemo(() => {
    const baseList = showAllInvoices || hasActiveInvoiceFilters ? sortedInvoices : recentInvoices;
    if (!hasActiveInvoiceFilters) return baseList;

    const idQuery = invoiceIdFilter.trim().toLowerCase();
    const fromTime = invoiceDateFrom ? new Date(`${invoiceDateFrom}T00:00:00`).getTime() : null;
    const toTime = invoiceDateTo ? new Date(`${invoiceDateTo}T23:59:59.999`).getTime() : null;

    return baseList.filter(inv => {
      if (idQuery) {
        const displayId = getInvoiceDisplayId(inv).toLowerCase();
        const internalId = String(inv?.invoiceInternalID || inv?.id || '').toLowerCase();
        if (!displayId.includes(idQuery) && !internalId.includes(idQuery)) {
          return false;
        }
      }
      if (invoiceStatusFilter !== 'all') {
        const statusStr = String(inv?.invoiceStatus || inv?.status || 'N/A').trim().toLowerCase();
        if (statusStr !== invoiceStatusFilter.toLowerCase()) {
          return false;
        }
      }
      if (fromTime !== null || toTime !== null) {
        const invTime = getInvoiceTimestampMs(inv);
        if (!invTime) return false;
        if (fromTime !== null && !isNaN(fromTime) && invTime < fromTime) return false;
        if (toTime !== null && !isNaN(toTime) && invTime > toTime) return false;
      }
      return true;
    });
  }, [
    showAllInvoices,
    hasActiveInvoiceFilters,
    sortedInvoices,
    recentInvoices,
    invoiceIdFilter,
    invoiceStatusFilter,
    invoiceDateFrom,
    invoiceDateTo,
    getInvoiceDisplayId,
    getInvoiceTimestampMs,
  ]);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [loadingBack, setLoadingBack] = useState(false);
  const [isLogNoteOpen, setIsLogNoteOpen] = useState(false);
  const [linkedVisitNote, setLinkedVisitNote] = useState<VisitNote | null>(null);
  const [isDiscoveryLoading, setIsDiscoveryLoading] = useState(false);

  // Cancellation Request Dialog State
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [cancelMode, setCancelMode] = useState<'request' | 'cancel'>('request');

  // Onboarding Request state
  const [isOnboardingDialogOpen, setIsOnboardingDialogOpen] = useState(false);
  const [existingOnboardingRequest, setExistingOnboardingRequest] = useState<OnboardingRequest | null>(null);

  useEffect(() => {
    if (company?.id) {
      getOnboardingRequestByLeadId(company.id)
        .then(req => setExistingOnboardingRequest(req))
        .catch(err => console.error('Error fetching onboarding request for company:', err));
    }
  }, [company?.id]);

  // LPO.Plus Provisioning state & Suburb Validation
  const [isProvisioningLpoPlus, setIsProvisioningLpoPlus] = useState(false);
  const [lpoSuburbs, setLpoSuburbs] = useState<any[]>([]);
  const [loadingLpoSuburbs, setLoadingLpoSuburbs] = useState(false);
  const [linkedLpoDoc, setLinkedLpoDoc] = useState<{
    id: string;
    lpoName?: string;
    status?: string;
    defaultPassword?: string;
    email?: string;
    lpoPlusStatus?: string;
    notUsingLpoPlus?: boolean;
  } | null>(null);

  const [lpoDbRecord, setLpoDbRecord] = useState<{
    existsInLpoCollection: boolean;
    isActive: boolean;
    hasLoggedIn?: boolean;
    userEmail?: string | null;
  } | null>(null);

  const isLpoParentAccount = Boolean(
    company?.isParentLead ||
    company?.bucket === 'lpo_network' ||
    company?.bucket === 'lpo_plus' ||
    (company as any)?.source === 'LPO Lead Conversion' ||
    company?.leadSource === 'LPO Expressions of Interest' ||
    company?.lpoLeadId ||
    (company as any)?.linkedLpoLeadId ||
    (company as any)?.parent_lpo_id ||
    company?.companyName?.includes(' - Parent') ||
    linkedLpoDoc
  );

  // Check if LPO document already exists in lpoconnect 'lpo' collection
  useEffect(() => {
    if (!company?.id || !isLpoParentAccount) return;
    let cancelled = false;
    fetch(`/api/lpo/${encodeURIComponent(company.id)}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled || !data?.success) return;
        const exists = Boolean(data.existsInLpoCollection);
        const active = Boolean(data.isActive);
        setLpoDbRecord({
          existsInLpoCollection: exists,
          isActive: active,
          hasLoggedIn: Boolean(data.hasLoggedIn),
          userEmail: data.userEmail || null,
        });

        if (exists && active && ((company as any).notUsingLpoPlus || (company as any).not_using_lpo_plus || company.lpoPlusStatus !== 'Provisioned')) {
          updateDoc(doc(firestore, 'companies', company.id), {
            lpoPlusStatus: 'Provisioned',
            notUsingLpoPlus: false,
          }).catch(() => { });
          setCompany((prev: any) =>
            prev ? { ...prev, lpoPlusStatus: 'Provisioned', notUsingLpoPlus: false, not_using_lpo_plus: false } : prev
          );
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [company?.id, isLpoParentAccount]);

  useEffect(() => {
    if (!company?.id) return;
    const fetchLinkedLpoLead = async () => {
      try {
        const buildLpoData = (docId: string, d: any) => ({
          id: docId,
          lpoName: d.lpoName || d.companyName || 'LPO Lead',
          status: d.status,
          defaultPassword: d.defaultPassword,
          email: d.email || d.lpoContactEmail,
          lpoPlusStatus: d.lpoPlusStatus,
          notUsingLpoPlus: Boolean(
            d.status === 'Not Using LPO.Plus' ||
            (!['LPO.Plus Access Sent', 'LPO.Plus Logged In'].includes(String(d.status || '')) && d.notUsingLpoPlus)
          ),
        });

        const directId = company.lpoLeadId || (company as any).linkedLpoLeadId || (company as any).parent_lpo_id;
        if (directId) {
          const docSnap = await getDoc(doc(firestore, 'lpo_leads', directId));
          if (docSnap.exists()) {
            setLinkedLpoDoc(buildLpoData(docSnap.id, docSnap.data()));
            return;
          }
        }

        const q1 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', company.id));
        const snap1 = await getDocs(q1);
        if (!snap1.empty) {
          const d = snap1.docs[0];
          setLinkedLpoDoc(buildLpoData(d.id, d.data()));
          return;
        }

        const q2 = query(collection(firestore, 'lpo_leads'), where('linkedLeadId', '==', company.id));
        const snap2 = await getDocs(q2);
        if (!snap2.empty) {
          const d = snap2.docs[0];
          setLinkedLpoDoc(buildLpoData(d.id, d.data()));
          return;
        }
      } catch (err) {
        console.warn('Error fetching linked LPO lead document for company:', err);
      }
    };
    fetchLinkedLpoLead();
  }, [company?.id, company?.lpoLeadId, (company as any)?.linkedLpoLeadId, (company as any)?.parent_lpo_id]);

  useEffect(() => {
    if (!company?.id || !isLpoParentAccount) return;

    async function checkLpoSuburbs() {
      setLoadingLpoSuburbs(true);
      try {
        const franchiseeRefs = new Set<string>();
        const parentLpoId = (company as any).ausPostParentLpoId || company.lpoLeadId || company.linkedLpoLeadId || company.id;
        const extractedSuburbs: any[] = [];

        if (company.franchisee_id) franchiseeRefs.add(String(company.franchisee_id));
        if ((company as any).franchiseeInternalId) franchiseeRefs.add(String((company as any).franchiseeInternalId));
        if ((company as any).franchisee) franchiseeRefs.add(String((company as any).franchisee));

        // Check linkedFranchisees array on company
        const linkedFrans = (company as any).linkedFranchisees;
        if (Array.isArray(linkedFrans)) {
          linkedFrans.forEach((lf: any) => {
            if (!lf) return;
            if (lf.franchiseeId) franchiseeRefs.add(String(lf.franchiseeId));
            if (lf.internalId) franchiseeRefs.add(String(lf.internalId));
            if (lf.id) franchiseeRefs.add(String(lf.id));
            if (lf.name) franchiseeRefs.add(String(lf.name));
            if (lf.franchiseeName) franchiseeRefs.add(String(lf.franchiseeName));

            let embedded = lf.ausPostSuburbsJson || lf.ausPostTerritoryJson || lf.suburbs;
            if (typeof embedded === 'string') {
              try { embedded = JSON.parse(embedded); } catch (e) { }
            }
            if (Array.isArray(embedded) && embedded.length > 0) {
              extractedSuburbs.push(...embedded);
            }
          });
        }

        // Check linkedFranchiseeIds array on company
        const linkedFranIds = (company as any).linkedFranchiseeIds;
        if (Array.isArray(linkedFranIds)) {
          linkedFranIds.forEach((id: any) => {
            if (id) franchiseeRefs.add(String(id));
          });
        }

        // Candidate parent IDs to match child companies / leads
        const parentIdSet = new Set<string>();
        if (company.id) parentIdSet.add(String(company.id));
        if ((company as any).internalId) parentIdSet.add(String((company as any).internalId));
        if ((company as any).prospectPlusId) parentIdSet.add(String((company as any).prospectPlusId));
        if (company.lpoLeadId) parentIdSet.add(String(company.lpoLeadId));
        if ((company as any).linkedLpoLeadId) parentIdSet.add(String((company as any).linkedLpoLeadId));
        if ((company as any).ausPostParentLpoId) parentIdSet.add(String((company as any).ausPostParentLpoId));
        if (parentLpoId) parentIdSet.add(String(parentLpoId));

        // Build queries across leads and companies collections
        const childQueries: any[] = [];
        for (const pId of Array.from(parentIdSet)) {
          childQueries.push(
            query(collection(firestore, 'leads'), where('parentLeadId', '==', pId)),
            query(collection(firestore, 'leads'), where('parentCompanyId', '==', pId)),
            query(collection(firestore, 'leads'), where('createdParentLeadId', '==', pId)),
            query(collection(firestore, 'leads'), where('ausPostParentLpoId', '==', pId)),
            query(collection(firestore, 'companies'), where('parentCompanyId', '==', pId)),
            query(collection(firestore, 'companies'), where('parentLeadId', '==', pId)),
            query(collection(firestore, 'companies'), where('createdParentLeadId', '==', pId)),
            query(collection(firestore, 'companies'), where('ausPostParentLpoId', '==', pId))
          );
        }

        const childSnaps = await Promise.all(childQueries.map(q => getDocs(q).catch(() => ({ docs: [] }))));

        childSnaps.forEach(snap => {
          snap.docs.forEach((docSnap: any) => {
            const d = docSnap.data();
            if (!d) return;

            if (d.franchisee_id) franchiseeRefs.add(String(d.franchisee_id));
            if (d.franchiseeInternalId) franchiseeRefs.add(String(d.franchiseeInternalId));
            if (d.franchisee) franchiseeRefs.add(String(d.franchisee));
            if (Array.isArray(d.linkedFranchiseeIds)) {
              d.linkedFranchiseeIds.forEach((id: any) => { if (id) franchiseeRefs.add(String(id)); });
            }
            if (Array.isArray(d.linkedFranchisees)) {
              d.linkedFranchisees.forEach((lf: any) => {
                if (!lf) return;
                if (lf.franchiseeId) franchiseeRefs.add(String(lf.franchiseeId));
                if (lf.internalId) franchiseeRefs.add(String(lf.internalId));
                if (lf.id) franchiseeRefs.add(String(lf.id));
                if (lf.name) franchiseeRefs.add(String(lf.name));
                if (lf.franchiseeName) franchiseeRefs.add(String(lf.franchiseeName));

                let embedded = lf.ausPostSuburbsJson || lf.ausPostTerritoryJson || lf.suburbs;
                if (typeof embedded === 'string') {
                  try { embedded = JSON.parse(embedded); } catch (e) { }
                }
                if (Array.isArray(embedded) && embedded.length > 0) {
                  extractedSuburbs.push(...embedded);
                }
              });
            }
          });
        });

        // Load all franchisees from franchisees collection
        const allFranchisees = await getAllFranchisees();

        for (const ref of Array.from(franchiseeRefs)) {
          if (!ref) continue;
          const cleanRef = String(ref).trim().toLowerCase();

          // Match franchisee document from franchisees collection
          const fData = allFranchisees.find(f => {
            if (!f) return false;
            return (
              String(f.id || '').trim().toLowerCase() === cleanRef ||
              String(f.internalId || '').trim().toLowerCase() === cleanRef ||
              String((f as any).prospectPlusId || '').trim().toLowerCase() === cleanRef ||
              String(f.name || '').trim().toLowerCase() === cleanRef ||
              String((f as any).code || '').trim().toLowerCase() === cleanRef
            );
          });

          if (fData) {
            let suburbs = fData.ausPostSuburbsJson || (fData as any).ausPostTerritoryJson || (fData as any).territoryJson || (fData as any).ausPostSuburbsRaw || (fData as any).custentity_ap_suburbs_json;
            if (typeof suburbs === 'string') {
              try { suburbs = JSON.parse(suburbs); } catch (e) { }
            }
            if (Array.isArray(suburbs) && suburbs.length > 0) {
              const matchingByParentLpo = suburbs.filter((s: any) =>
                s?.parent_lpo_id && parentIdSet.has(String(s.parent_lpo_id).trim())
              );
              const suburbsToUse =
                matchingByParentLpo.length > 0
                  ? matchingByParentLpo
                  : suburbs.filter((s: any) => !s?.parent_lpo_id || s.parent_lpo_id === '- None -');
              extractedSuburbs.push(...suburbsToUse);
            }
          }
        }

        const seenSuburbs = new Set<string>();
        const uniqueSuburbs = extractedSuburbs.filter((item: any) => {
          if (!item) return false;
          const key = `${item.suburbs || item.suburb || ''}|${item.state || ''}|${item.post_code || item.postcode || ''}`.toLowerCase();
          if (seenSuburbs.has(key)) return false;
          seenSuburbs.add(key);
          return true;
        });

        setLpoSuburbs(uniqueSuburbs);
      } catch (err) {
        console.error('Error checking LPO franchisee suburbs:', err);
      } finally {
        setLoadingLpoSuburbs(false);
      }
    }

    checkLpoSuburbs();
  }, [company?.id, isLpoParentAccount]);

  const handleProvisionLpoPlus = async () => {
    if (!company || lpoSuburbs.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Suburbs Required',
        description: 'Linked franchisee does not have active Australia Post suburb mappings (ausPostSuburbsJson).'
      });
      return;
    }

    setIsProvisioningLpoPlus(true);
    try {
      const primaryContact = company.contacts?.find((c: any) => c.isPrimary) || company.contacts?.[0];
      const nameParts = (primaryContact?.name || company.companyName || 'LPO Contact').trim().split(' ');
      const firstName = primaryContact?.firstName || nameParts[0] || 'LPO';
      const lastName = primaryContact?.lastName || nameParts.slice(1).join(' ') || 'Contact';
      const email = primaryContact?.email || company.customerServiceEmail || '';
      const phone = primaryContact?.phone || company.customerPhone || '';

      const res = await fetch('/api/lpo-plus/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          netsuiteId: company.id, // Document ID matches Parent Lead / Company Doc ID in ProspectPlus!
          lpoName: company.companyName,
          contactFirstName: firstName,
          contactLastName: lastName,
          contactEmail: email,
          contactPhone: phone,
          defaultPassword: 'MailPlus2026!',
          address1: company.address?.address1 || '',
          street: company.address?.street || company.street || '',
          city: company.address?.city || company.city || '',
          state: company.address?.state || company.state || '',
          zip: company.address?.zip || company.zip || '',
          latitude: company.address?.lat ?? company.latitude ?? '',
          longitude: company.address?.lng ?? company.longitude ?? '',
          ampoRate: (company as any).ampoRate || '0',
          pmpoRate: (company as any).pmpoRate || '0',
          packageRate: (company as any).packageRate || '0',
          additionalBagRate: (company as any).additionalBagRate || '0',
          territorySuburbs: lpoSuburbs
        })
      });

      const data = await res.json();
      if (data.success) {
        const updatedFields = {
          lpoPlusStatus: 'Provisioned',
          notUsingLpoPlus: false,
          defaultPassword: 'MailPlus2026!',
          lpoPlusProvisionedAt: new Date().toISOString(),
          status: 'LPO.Plus Access Sent' as LeadStatus
        };
        setLpoDbRecord({
          existsInLpoCollection: true,
          isActive: true,
          userEmail: email,
        });

        try {
          const compRef = doc(firestore, 'companies', company.id);
          const leadRef = doc(firestore, 'leads', company.id);
          await setDoc(compRef, updatedFields, { merge: true });

          try {
            const leadSnap = await getDoc(leadRef);
            if (leadSnap.exists()) {
              await updateDoc(leadRef, updatedFields);
            }
          } catch (e) { }

          await logActivity(
            company.id,
            {
              type: 'Update',
              notes: `LPO.Plus account created. Auth User (UID: ${data.authId}) and 'lpo' document (${company.id}) created in lpoconnect DB. Welcome email dispatched to ${email}.`,
              author: userProfile?.displayName || userProfile?.email || 'System User',
            },
            'companies'
          );
        } catch (clientErr) {
          console.warn('[LPO.Plus Client Sync Warning] Already provisioned on server:', clientErr);
        }

        setCompany(prev => ({ ...prev, ...updatedFields }));
        toast({
          title: 'LPO.Plus Account Created',
          description: `Auth user and documents created in LPO.Plus DB. Welcome email sent to ${email}.`,
        });
      } else {
        throw new Error(data.error || 'Provisioning failed');
      }
    } catch (err: any) {
      console.error('Error creating LPO.Plus account:', err);
      toast({
        variant: 'destructive',
        title: 'Provisioning Error',
        description: err.message || 'Failed to create LPO.Plus account.',
      });
    } finally {
      setIsProvisioningLpoPlus(false);
    }
  };

  const [isSyncingLpoSuburbs, setIsSyncingLpoSuburbs] = useState(false);

  const handleSyncLpoSuburbs = async () => {
    if (!company?.id) return;

    setIsSyncingLpoSuburbs(true);
    try {
      const res = await fetch('/api/lpo-plus/resync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerInternalId: company.id,
          netsuiteId: company.id,
          lpoName: company.companyName,
          address1: company.address?.address1 || '',
          street: company.address?.street || company.street || '',
          city: company.address?.city || company.city || '',
          state: company.address?.state || company.state || '',
          zip: company.address?.zip || company.zip || '',
          latitude: company.address?.lat ?? company.latitude ?? '',
          longitude: company.address?.lng ?? company.longitude ?? '',
          ampoRate: (company as any).ampoRate,
          pmpoRate: (company as any).pmpoRate,
          packageRate: (company as any).packageRate,
          additionalBagRate: (company as any).additionalBagRate,
          territorySuburbs: lpoSuburbs,
          upsert: true,
        })
      });

      const data = await res.json();
      if (data.success) {
        toast({
          title: 'Parent LPO Details Resynced',
          description: `Successfully resynced Parent LPO details, rates, address, and ${data.count ?? lpoSuburbs.length} suburb mapping(s) into mp-lpo-connect database.`
        });
      } else {
        throw new Error(data.error || data.message || 'Failed to resync Parent LPO details');
      }
    } catch (err: any) {
      console.error('Error resyncing LPO details:', err);
      toast({
        variant: 'destructive',
        title: 'Resync Error',
        description: err.message || 'Failed to resync Parent LPO details to LPO.Plus database.'
      });
    } finally {
      setIsSyncingLpoSuburbs(false);
    }
  };

  // Reset Password State
  const [isResetPasswordDialogOpen, setIsResetPasswordDialogOpen] = useState(false);
  const [resetPasswordInput, setResetPasswordInput] = useState('MailPlus2026!');
  const [isResettingLpoPassword, setIsResettingLpoPassword] = useState(false);

  const handleResetLpoPlusPassword = async () => {
    try {
      setIsResettingLpoPassword(true);
      const primaryContact = company.contacts?.find((c: any) => c.isPrimary) || company.contacts?.[0];
      const email = primaryContact?.email || company.customerServiceEmail || '';

      if (!email) {
        toast({
          variant: 'destructive',
          title: 'Missing Email',
          description: 'No email address found for this company to send password reset notification.',
        });
        return;
      }

      const res = await fetch('/api/lpo-plus/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          netsuiteId: company.id,
          contactEmail: email,
          newPassword: resetPasswordInput || 'MailPlus2026!',
          contactFirstName: primaryContact?.firstName || 'LPO Partner'
        })
      });

      const data = await res.json();
      if (data.success) {
        const updatedFields = {
          defaultPassword: resetPasswordInput || 'MailPlus2026!'
        };
        setCompany(prev => ({ ...prev, ...updatedFields }));
        toast({
          title: 'Password Reset Successfully',
          description: `Password updated to "${resetPasswordInput || 'MailPlus2026!'}" and notification email dispatched to ${email}.`,
        });
        setIsResetPasswordDialogOpen(false);
      } else {
        throw new Error(data.error || 'Failed to reset password');
      }
    } catch (err: any) {
      console.error('Error resetting LPO.Plus password:', err);
      toast({
        variant: 'destructive',
        title: 'Reset Password Error',
        description: err.message || 'Failed to reset password.',
      });
    } finally {
      setIsResettingLpoPassword(false);
    }
  };

  const [isNotifyUpsellDialogOpen, setIsNotifyUpsellDialogOpen] = useState(false);
  const [isReqAddressDialogOpen, setIsReqAddressDialogOpen] = useState(false);

  // Franchisee Lookup State
  const [isFranchiseeLookupOpen, setIsFranchiseeLookupOpen] = useState(false);
  const [isLookingUpFranchisee, setIsLookingUpFranchisee] = useState(false);
  const [franchiseeMatches, setFranchiseeMatches] = useState<any[]>([]);
  const [showAllFranchiseesInLookup, setShowAllFranchiseesInLookup] = useState(false);
  const [lookupSearchQuery, setLookupSearchQuery] = useState('');

  // Franchisee & Operators state
  const [franchiseeDetails, setFranchiseeDetails] = useState<any | null>(null);
  const [loadingFranchisee, setLoadingFranchisee] = useState(false);
  const [operators, setOperators] = useState<any[]>([]);
  const [loadingOperators, setLoadingOperators] = useState(false);
  const [isOperatorsModalOpen, setIsOperatorsModalOpen] = useState(false);
  const [isSuburbsModalOpen, setIsSuburbsModalOpen] = useState(false);
  const [operatorMap, setOperatorMap] = useState<Record<string, string>>({});
  const [checkingShipmateId, setCheckingShipmateId] = useState<string | null>(null);
  const [grantingShipmateId, setGrantingShipmateId] = useState<string | null>(null);
  const [verifyingEmails, setVerifyingEmails] = useState<Record<string, boolean>>({});
  const autoVerifiedCompanyRef = useRef<Set<string>>(new Set());

  const handleManageAdditionalAddresses = () => {
    setIsAdditionalAddressDialogOpen(true);
  };

  const handleFranchiseeLookup = async () => {
    if (!canChangeFranchisee(company, userProfile, isSuperAdmin)) {
      toast({
        variant: 'destructive',
        title: 'Action Denied',
        description: 'For signed customers, only admins or superadmins can change the franchisee.'
      });
      return;
    }
    setIsLookingUpFranchisee(true);
    setFranchiseeMatches([]);
    setShowAllFranchiseesInLookup(false);
    setLookupSearchQuery('');
    setIsFranchiseeLookupOpen(true);
    try {
      const snap = await getDocs(collection(firestore, 'franchisees'));
      const franchisees = snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
      const matches = franchisees.filter(f => {
        if (!f.territoryJson) return false;
        const companyCity = company.address?.city?.toLowerCase().trim();
        const companyState = company.address?.state?.toLowerCase().trim();
        const companyZip = company.address?.zip?.toLowerCase().trim();

        if (!companyCity || !companyState || !companyZip) return false;

        return f.territoryJson.some((t: any) =>
          t.suburbs?.toLowerCase().trim() === companyCity &&
          t.state?.toLowerCase().trim() === companyState &&
          t.post_code?.toLowerCase().trim() === companyZip
        );
      });
      setFranchiseeMatches(matches);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Lookup Error', description: 'Failed to fetch franchisees.' });
    } finally {
      setIsLookingUpFranchisee(false);
    }
  };

  const handleFranchiseeSelection = async (franchisee: any) => {
    if (!canChangeFranchisee(company, userProfile, isSuperAdmin)) {
      toast({
        variant: 'destructive',
        title: 'Action Denied',
        description: 'For signed customers, only admins or superadmins can change the franchisee.'
      });
      return;
    }
    try {
      const franchiseeId = String(franchisee.internalId || franchisee.id);
      const oldFranchisee = company.franchisee || 'Unassigned';
      const newFranchisee = franchisee.name;
      const compRef = doc(firestore, 'companies', company.id);

      // Log activity before updating and calling NetSuite API
      try {
        await logActivity(
          company.id,
          {
            type: 'Update',
            notes: `Franchisee updated from "${oldFranchisee}" to "${newFranchisee}" (Internal ID: ${franchiseeId})`,
            author: userProfile?.displayName || userProfile?.email || 'System User',
          },
          'companies'
        );
      } catch (actErr) {
        console.warn('[Activity Log Warning] Failed to log franchisee change activity:', actErr);
      }

      await updateDoc(compRef, { franchisee: franchisee.name, franchisee_id: franchiseeId });

      try {
        const leadRef = doc(firestore, 'leads', company.id);
        await updateDoc(leadRef, { franchisee: franchisee.name, franchisee_id: franchiseeId });
      } catch (_) { }

      setCompany(prev => ({ ...prev, franchisee: franchisee.name, franchisee_id: franchiseeId }));

      await sendCompanyCustomerUpdateToNetSuite({
        internalId: company.id,
        companyName: company.companyName || '',
        email: company.customerServiceEmail || '',
        serviceEmail: company.customerServiceEmail || '',
        accountsEmail: company.customerEmail || '',
        phone: company.customerPhone || '',
        website: company.websiteUrl || '',
        industry: company.industryCategory || '',
        franchiseeId: franchiseeId,
        prospectPlusId: company.id,
        abn: (company as any).abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      });

      toast({ title: 'Franchisee Updated', description: `Customer mapped to ${franchisee.name} and synced with NetSuite.` });
      setIsFranchiseeLookupOpen(false);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Update Error', description: 'Failed to update customer franchisee.' });
    }
  };

  const handleVerifySingleEmail = async (contact: any) => {
    if (!contact.email) return;
    const normEmail = contact.email.toLowerCase().trim();
    setVerifyingEmails((prev) => ({ ...prev, [normEmail]: true }));

    try {
      const results = await verifyEmailsClient({
        emails: [contact.email],
        companyId: company.id,
        contactId: contact.id,
        forceRefresh: true,
      });

      if (results.length > 0) {
        const res = results[0];
        setCompany((prev) => ({
          ...prev,
          contacts: (prev.contacts || []).map((c: any) => {
            if ((c.email && c.email.toLowerCase().trim() === normEmail) || (contact.id && c.id === contact.id)) {
              return {
                ...c,
                verificationStatus: res.status,
                verificationScore: res.score,
                verifiedAt: res.verifiedAt,
              };
            }
            return c;
          }),
        }));

        toast({
          title: res.cached ? 'Verification Result (Cached)' : 'Email Verified',
          description: `${contact.email} is ${res.status.toUpperCase()} (${res.score}% deliverability score).`,
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Verification Failed',
        description: err.message || 'Could not verify email',
      });
    } finally {
      setVerifyingEmails((prev) => ({ ...prev, [normEmail]: false }));
    }
  };

  // Automatically verify unverified company contact emails in the background on load
  useEffect(() => {
    if (!company?.id || autoVerifiedCompanyRef.current.has(company.id)) return;

    const unverifiedContacts = (company.contacts || []).filter(
      (c: any) => c.email && c.email.includes('@') && (!c.verificationStatus || c.verificationStatus === 'unknown')
    );

    if (unverifiedContacts.length === 0) return;

    autoVerifiedCompanyRef.current.add(company.id);
    const emailList = unverifiedContacts.map((c: any) => (c.email as string).trim());

    setVerifyingEmails((prev) => {
      const next = { ...prev };
      emailList.forEach((e) => {
        next[e.toLowerCase()] = true;
      });
      return next;
    });

    verifyEmailsClient({
      emails: emailList,
      companyId: company.id,
      forceRefresh: false, // Check Firestore cache first for instant resolution & 0 API cost
    })
      .then((results) => {
        if (results && results.length > 0) {
          setCompany((prev) => ({
            ...prev,
            contacts: (prev.contacts || []).map((c: any) => {
              if (!c.email) return c;
              const norm = c.email.toLowerCase().trim();
              const match = results.find((r) => r.email.toLowerCase().trim() === norm);
              if (match) {
                return {
                  ...c,
                  verificationStatus: match.status,
                  verificationScore: match.score,
                  verifiedAt: match.verifiedAt,
                };
              }
              return c;
            }),
          }));
        }
      })
      .catch((err) => {
        console.warn('[CompanyProfile] Background email verification failed:', err);
      })
      .finally(() => {
        setVerifyingEmails((prev) => {
          const next = { ...prev };
          emailList.forEach((e) => {
            delete next[e.toLowerCase()];
          });
          return next;
        });
      });
  }, [company?.id, company?.contacts]);

  const [isEditingWebsite, setIsEditingWebsite] = useState(false);
  const [websiteValue, setWebsiteValue] = useState(initialCompany.websiteUrl || (initialCompany as any).website || '');
  const [isSavingWebsite, setIsSavingWebsite] = useState(false);

  const [isEditingServiceEmail, setIsEditingServiceEmail] = useState(false);
  const [serviceEmailValue, setServiceEmailValue] = useState(initialCompany.customerServiceEmail || '');
  const [isSavingServiceEmail, setIsSavingServiceEmail] = useState(false);

  const [isEditingAccountsEmail, setIsEditingAccountsEmail] = useState(false);
  const [accountsEmailValue, setAccountsEmailValue] = useState(initialCompany.customerEmail || '');
  const [isSavingAccountsEmail, setIsSavingAccountsEmail] = useState(false);

  const handleSaveServiceEmail = async () => {
    const cleaned = serviceEmailValue.trim();
    if (cleaned !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      toast({ variant: 'destructive', title: 'Invalid Email', description: 'Please enter a valid Service Email address.' });
      return;
    }
    setIsSavingServiceEmail(true);
    try {
      const oldEmail = company.customerServiceEmail || '';
      const compRef = doc(firestore, 'companies', company.id);
      await setDoc(compRef, { customerServiceEmail: cleaned, updatedAt: new Date().toISOString() }, { merge: true });

      if (cleaned !== oldEmail) {
        await logActivity(
          company.id,
          {
            type: 'Update',
            notes: `Details updated: Service Email ("${oldEmail || 'None'}" → "${cleaned || 'None'}")`,
            author: userProfile?.displayName || userProfile?.email || user?.email || 'System User',
          },
          'companies'
        ).catch(() => { });
        refreshCompanyActivities();
      }

      sendCompanyCustomerUpdateToNetSuite({
        internalId: company.id,
        companyName: company.companyName || '',
        email: cleaned,
        serviceEmail: cleaned,
        accountsEmail: company.customerEmail || '',
        phone: company.customerPhone || '',
        website: company.websiteUrl || '',
        industry: company.industryCategory || '',
        franchiseeId: company.franchisee_id ?? company.franchisee ?? '',
        prospectPlusId: company.id,
        abn: (company as any).abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setCompany(prev => ({ ...prev, customerServiceEmail: cleaned }));
      setServiceEmailValue(cleaned);
      setIsEditingServiceEmail(false);
      toast({ title: 'Service Email Updated', description: 'Service email address has been saved and synced with NetSuite.' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error?.message || 'Failed to save Service Email.' });
    } finally {
      setIsSavingServiceEmail(false);
    }
  };

  const handleSaveAccountsEmail = async () => {
    const cleaned = accountsEmailValue.trim();
    if (cleaned !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      toast({ variant: 'destructive', title: 'Invalid Email', description: 'Please enter a valid Accounts Email address.' });
      return;
    }
    setIsSavingAccountsEmail(true);
    try {
      const oldEmail = company.customerEmail || '';
      const compRef = doc(firestore, 'companies', company.id);
      await setDoc(compRef, { customerEmail: cleaned, updatedAt: new Date().toISOString() }, { merge: true });

      if (cleaned !== oldEmail) {
        await logActivity(
          company.id,
          {
            type: 'Update',
            notes: `Details updated: Accounts Email ("${oldEmail || 'None'}" → "${cleaned || 'None'}")`,
            author: userProfile?.displayName || userProfile?.email || user?.email || 'System User',
          },
          'companies'
        ).catch(() => { });
        refreshCompanyActivities();
      }

      sendCompanyCustomerUpdateToNetSuite({
        internalId: company.id,
        companyName: company.companyName || '',
        email: company.customerServiceEmail || '',
        serviceEmail: company.customerServiceEmail || '',
        accountsEmail: cleaned,
        phone: company.customerPhone || '',
        website: company.websiteUrl || '',
        industry: company.industryCategory || '',
        franchiseeId: company.franchisee_id ?? company.franchisee ?? '',
        prospectPlusId: company.id,
        abn: (company as any).abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setCompany(prev => ({ ...prev, customerEmail: cleaned }));
      setAccountsEmailValue(cleaned);
      setIsEditingAccountsEmail(false);
      toast({ title: 'Accounts Email Updated', description: 'Accounts email address has been saved and synced with NetSuite.' });
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error?.message || 'Failed to save Accounts Email.' });
    } finally {
      setIsSavingAccountsEmail(false);
    }
  };

  const handleSaveWebsite = async (urlOverride?: string) => {
    const rawVal = (urlOverride !== undefined ? urlOverride : websiteValue).trim();
    if (!rawVal) {
      toast({ variant: 'destructive', title: 'No Website URL', description: 'Please enter a website URL to save.' });
      return;
    }
    let formattedUrl = rawVal;
    if (!/^https?:\/\//i.test(formattedUrl)) {
      formattedUrl = `https://${formattedUrl}`;
    }

    setIsSavingWebsite(true);
    try {
      const oldWebsite = company.websiteUrl || '';
      const compRef = doc(firestore, 'companies', company.id);
      const leadRef = doc(firestore, 'leads', company.id);
      await Promise.all([
        setDoc(compRef, { websiteUrl: formattedUrl, website: formattedUrl, updatedAt: new Date().toISOString() }, { merge: true }),
        setDoc(leadRef, { websiteUrl: formattedUrl, website: formattedUrl, updatedAt: new Date().toISOString() }, { merge: true }),
      ]);

      if (formattedUrl !== oldWebsite) {
        await logActivity(
          company.id,
          {
            type: 'Update',
            notes: `Details updated: Website ("${oldWebsite || 'None'}" → "${formattedUrl}")`,
            author: userProfile?.displayName || userProfile?.email || user?.email || 'System User',
          },
          'companies'
        ).catch(() => { });
        refreshCompanyActivities();
      }

      sendCompanyCustomerUpdateToNetSuite({
        internalId: company.id,
        companyName: company.companyName || '',
        email: company.customerServiceEmail || '',
        serviceEmail: company.customerServiceEmail || '',
        accountsEmail: company.customerEmail || '',
        phone: company.customerPhone || '',
        website: formattedUrl,
        industry: company.industryCategory || '',
        franchiseeId: company.franchisee_id ?? company.franchisee ?? '',
        prospectPlusId: company.id,
        abn: (company as any).abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setCompany(prev => ({ ...prev, websiteUrl: formattedUrl, website: formattedUrl } as any));
      setWebsiteValue(formattedUrl);
      setIsEditingWebsite(false);

      toast({
        title: 'Website URL Saved to Record',
        description: `Saved "${formattedUrl}" under websiteUrl field.`,
      });
    } catch (error: any) {
      console.error('Failed to update websiteUrl:', error);
      toast({
        variant: 'destructive',
        title: 'Error Saving Website',
        description: error?.message || 'Failed to save website URL.',
      });
    } finally {
      setIsSavingWebsite(false);
    }
  };

  const handleCheckShipmateStatus = async (contact: any) => {
    if (!contact.email) return;
    setCheckingShipmateId(contact.id);
    try {
      const res = await fetch('/api/contacts/check-shipmate-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentId: company.id,
          parentType: 'companies',
          contactId: contact.id,
          email: contact.email,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to check ShipMate status');
      }

      setCompany(prev => ({
        ...prev,
        contacts: prev.contacts?.map(c =>
          c.id === contact.id
            ? {
              ...c,
              accessToShipMate: data.accessToShipMate,
              accountActivated: data.accountActivated,
              createPasswordEmailSent: data.createPasswordEmailSent,
              shipmateStatus: data.shipmateStatus,
              shipmateCheckedAt: data.shipmateCheckedAt,
            }
            : c
        ),
      }));

      if (data.accountActivated) {
        toast({
          title: 'ShipMate Account Activated',
          description: `${contact.name} (${contact.email}) has an active ShipMate portal account.`,
        });
      } else if (data.createPasswordEmailSent) {
        toast({
          title: 'Not Activated (Password Setup Email Sent)',
          description: `${contact.name} (${contact.email}) has NOT activated their account, but HAS received the password setup email.`,
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Not Activated (Password Email Not Received)',
          description: `${contact.name} (${contact.email}) has NOT activated their account and has NOT received the password setup email.`,
        });
      }
    } catch (err: any) {
      console.error('Error checking ShipMate status:', err);
      toast({
        variant: 'destructive',
        title: 'Check Failed',
        description: err.message || 'Could not verify ShipMate portal status.',
      });
    } finally {
      setCheckingShipmateId(null);
    }
  };

  const handleGrantShipmateAccess = async (contact: any) => {
    if (!contact.email) {
      toast({
        variant: 'destructive',
        title: 'Missing Email',
        description: 'Contact must have a valid email address to receive ShipMate access.',
      });
      return;
    }

    setGrantingShipmateId(contact.id);
    try {
      const res = await fetch('/api/contacts/grant-shipmate-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentId: company.id,
          parentType: 'companies',
          contactId: contact.id,
          customerNsId: company.internalid || (company as any).netsuiteId || company.id,
          firstName: contact.firstName,
          lastName: contact.lastName,
          email: contact.email,
          phone: contact.phone || company.customerPhone || (company as any).phone || '',
          userName: userProfile?.name || '',
          userEmail: userProfile?.email || '',
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to grant ShipMate access');
      }

      setCompany(prev => ({
        ...prev,
        contacts: prev.contacts?.map(c =>
          c.id === contact.id
            ? {
              ...c,
              accessToShipMate: data.accessToShipMate,
              accountActivated: data.accountActivated,
              createPasswordEmailSent: data.createPasswordEmailSent,
              shipmateStatus: data.shipmateStatus,
              shipmateCheckedAt: data.shipmateCheckedAt,
              shipmateGrantedAt: data.shipmateGrantedAt,
            }
            : c
        ),
      }));

      toast({
        title: data.alreadyExisted ? 'ShipMate Account Linked' : 'ShipMate Access Granted',
        description: data.message || `ShipMate access configured for ${contact.name || contact.email}.`,
      });
    } catch (err: any) {
      console.error('Failed to grant ShipMate access:', err);
      toast({
        variant: 'destructive',
        title: 'Grant ShipMate Access Failed',
        description: err?.message || 'Could not connect to ShipMate API.',
      });
    } finally {
      setGrantingShipmateId(null);
    }
  };

  useEffect(() => {
    const fetchOperators = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'operators'));
        const mapping: Record<string, string> = {};
        snap.docs.forEach(doc => {
          const data = doc.data();
          const fullName = `${data.givenNames || ''} ${data.surname || ''}`.trim() || data.name || doc.id;
          mapping[doc.id] = fullName;
          if (data.internalId) {
            mapping[String(data.internalId)] = fullName;
          }
        });
        setOperatorMap(mapping);
      } catch (error) {
        console.error("Failed to fetch operators mapping:", error);
      }
    };
    fetchOperators();
  }, []);

  useEffect(() => {
    const fetchFranchiseeData = async () => {
      if (!company.franchisee_id && !company.franchisee) {
        setFranchiseeDetails(null);
        return;
      }
      setLoadingFranchisee(true);
      try {
        let franchiseeDoc = null;

        // 1. Fetch by franchisee_id doc ID
        if (company.franchisee_id) {
          const fDoc = await getDoc(doc(firestore, 'franchisees', company.franchisee_id));
          if (fDoc.exists()) {
            franchiseeDoc = { id: fDoc.id, ...fDoc.data() };
          } else {
            // 2. Fetch by internalId matching franchisee_id
            const q = query(collection(firestore, 'franchisees'), where('internalId', '==', company.franchisee_id));
            const qSnap = await getDocs(q);
            if (!qSnap.empty) {
              franchiseeDoc = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
            }
          }
        }

        // 3. Fallback: fetch by name matching company.franchisee
        if (!franchiseeDoc && company.franchisee) {
          const q = query(collection(firestore, 'franchisees'), where('name', '==', company.franchisee));
          const qSnap = await getDocs(q);
          if (!qSnap.empty) {
            franchiseeDoc = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
          }
        }

        setFranchiseeDetails(franchiseeDoc);
      } catch (error) {
        console.error("Error fetching franchisee details:", error);
      } finally {
        setLoadingFranchisee(false);
      }
    };

    fetchFranchiseeData();
  }, [company.franchisee_id, company.franchisee]);

  const handleViewOperators = async () => {
    setIsOperatorsModalOpen(true);
    const fId = franchiseeDetails?.internalId || franchiseeDetails?.id || company.franchisee_id;
    if (!fId) return;
    setLoadingOperators(true);
    try {
      const ops = await getOperatorsForFranchisee(String(fId));
      setOperators(ops);
    } catch (error) {
      console.error("Error fetching operators:", error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to fetch operators. Please try again.",
      });
    } finally {
      setLoadingOperators(false);
    }
  };

  const [isAddressDialogOpen, setIsAddressDialogOpen] = useState(false);
  const [isSyncingLocalMileAddress, setIsSyncingLocalMileAddress] = useState(false);
  const [isAdditionalAddressDialogOpen, setIsAdditionalAddressDialogOpen] = useState(false);
  const [additionalAddressToEdit, setAdditionalAddressToEdit] = useState<TaggedAddress | null>(null);

  const handleAddAdditionalAddress = () => {
    if (!canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Only admins can edit addresses for signed customers.' });
      return;
    }
    setAdditionalAddressToEdit(null);
    setIsAdditionalAddressDialogOpen(true);
  };

  const handleEditAdditionalAddress = (addr: TaggedAddress) => {
    if (!canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Only admins can edit addresses for signed customers.' });
      return;
    }
    setAdditionalAddressToEdit(addr);
    setIsAdditionalAddressDialogOpen(true);
  };

  const handleDeleteAdditionalAddress = async (addrId: string) => {
    if (!canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Only admins can edit addresses for signed customers.' });
      return;
    }
    if (!confirm("Are you sure you want to delete this address?")) return;
    try {
      await deleteAdditionalAddress(company.id, addrId, true);
      toast({
        title: "Address Deleted",
        description: "The address has been successfully deleted.",
      });
      const updatedCompany = await getCompanyFromFirebase(company.id, true);
      if (updatedCompany) setCompany(updatedCompany);
    } catch (error) {
      console.error("Failed to delete address:", error);
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to delete address. Please try again.",
      });
    }
  };

  const handleAddressSaved = async () => {
    const updatedCompany = await getCompanyFromFirebase(company.id, true);
    if (updatedCompany) setCompany(updatedCompany);
  };

  const router = useRouter();


  useEffect(() => {
    setCompany(initialCompany);

    const visitNoteId = initialCompany.visitNoteID;
    if (visitNoteId) {
      setIsDiscoveryLoading(true);
      const noteRef = doc(firestore, 'visitnotes', visitNoteId);
      getDoc(noteRef).then(noteSnap => {
        if (noteSnap.exists()) {
          setLinkedVisitNote({ id: noteSnap.id, ...noteSnap.data() } as VisitNote);
        }
      }).finally(() => setIsDiscoveryLoading(false));
    }
  }, [initialCompany]);

  useEffect(() => {
    const fetchInvoices = async () => {
      if (!company.id) return;
      setLoadingInvoices(true);
      try {
        const invoicesRef = collection(firestore, 'companies', company.id, 'invoices');
        const invoicesSnapshot = await getDocs(query(invoicesRef));

        // Defensive deduplication by Document Number / ID:
        // Consolidates any duplicate documents (e.g. one keyed by internal ID and one by Document Number),
        // prioritizing the document with populated line items and the proper Document Number key.
        const dedupedMap = new Map<string, Invoice>();
        for (const doc of invoicesSnapshot.docs) {
          const data = doc.data() as Invoice;
          const invoiceItem: Invoice = {
            id: doc.id,
            ...data
          };
          const docNum = String(
            data.invoiceDocumentID || data.documentId || (data as any).documentNumber || doc.id || ''
          ).trim();
          const key = docNum || doc.id;

          if (!dedupedMap.has(key)) {
            dedupedMap.set(key, invoiceItem);
          } else {
            const existing = dedupedMap.get(key)!;
            const existingItems = Array.isArray(existing.items) ? existing.items.length : 0;
            const newItems = Array.isArray(invoiceItem.items) ? invoiceItem.items.length : 0;
            if (doc.id === docNum || newItems > existingItems) {
              dedupedMap.set(key, {
                ...existing,
                ...invoiceItem,
                id: doc.id === docNum ? doc.id : existing.id
              });
            }
          }
        }

        let invoicesData = Array.from(dedupedMap.values());
        if (userProfile && !isUnrestrictedInvoiceViewer(userProfile)) {
          const allFranchisees = await getAllFranchisees();
          invoicesData = filterInvoicesByOwnershipPeriod(
            invoicesData,
            userProfile,
            allFranchisees,
            company
          );
        }
        invoicesData.sort(compareInvoicesByDateDesc);
        setInvoices(invoicesData);
      } catch (error) {
        console.error("Failed to fetch invoices:", error);
      } finally {
        setLoadingInvoices(false);
      }
    };

    fetchInvoices();
  }, [company.id, compareInvoicesByDateDesc]);





  const handleNoteLoggedAndClose = (newNote: Note) => {
    setCompany(prev => ({ ...prev, notes: [newNote, ...(prev.notes || [])] }));
    onNoteLogged(newNote);
    setIsLogNoteOpen(false);
  };

  const handleCopy = (text: string | null | undefined, fieldName: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast({ title: "Copied", description: `${fieldName} copied.` });
  };

  const handleBackToLeads = () => {
    setLoadingBack(true);
    router.push('/signed-customers');
  };

  const [dialerInsightsOpen, setDialerInsightsOpen] = useState(false);
  const [pendingDialData, setPendingDialData] = useState<DialerInsightsData | null>(null);

  const executeCall = (phoneNumber: string) => {
    if (!phoneNumber) return;
    initiateOutboundCall(phoneNumber, userProfile);
    const provider = resolveUserTelephonyProvider(userProfile);
    const providerLabel = provider === 'dialpad' ? 'Dialpad' : 'AirCall';
    logActivity(company.id, {
      type: 'Call',
      notes: `Initiated call to ${phoneNumber} via ${providerLabel} app.`,
      author: user?.displayName || 'Unknown',
      email: user?.email || undefined,
      telephonyProvider: provider,
      telephonyStatus: 'initiated',
      aircallStatus: provider === 'aircall' ? 'initiated' : undefined,
      phoneNumber,
    }, 'companies');
  };

  const logMobileCallInitiated = (phoneNumber: string) => {
    if (!phoneNumber) return;
    logActivity(
      company.id,
      buildInitiatedCallActivity(phoneNumber, userProfile, {
        author: user?.displayName || 'Unknown',
        email: user?.email || undefined,
        sourceLabel: 'Mobile QR',
      }),
      'companies'
    );
  };

  const handleInitiateFranchiseeCall = (phoneNumber: string) => {
    if (!phoneNumber || phoneNumber === '-') return;
    initiateOutboundCall(phoneNumber, userProfile);
    const franId = String(franchiseeDetails?.id || franchiseeDetails?.internalId || company.franchisee_id || '').trim();
    const franName = franchiseeDetails?.name || company.franchisee || 'Franchisee';
    logActivity(
      company.id,
      buildInitiatedCallActivity(phoneNumber, userProfile, {
        author: user?.displayName || 'Unknown',
        email: user?.email || undefined,
        callTargetType: 'franchisee',
        franchiseeId: franId || undefined,
        franchiseeName: franName,
        relatedCompanyId: company.id,
        relatedCompanyName: company.companyName,
        sourceLabel: company.companyName ? `re: ${company.companyName}` : undefined,
      }),
      'companies'
    );
  };

  const handleInitiateCall = (phoneNumber: string) => {
    if (!phoneNumber) return;

    const opener = company.suggestedOpener || company.discoveryData?.suggestedOpener || (company as any)['Suggessted Opener'] || (company as any)['Suggested Opener'];
    const personalisation = company.suggestedPersonalisation || company.discoveryData?.suggestedPersonalisation || (company as any)['Suggested Personalisation'];
    const apRel = company.apRelationship || company.discoveryData?.apRelationship || (company as any)['AP Relationship'] || (company as any)['AP Relationship '];

    const hasInsights = Boolean(
      (opener && opener.trim().length > 0) ||
      (personalisation && personalisation.trim().length > 0) ||
      (apRel && apRel.trim().length > 0)
    );

    if (!hasInsights) {
      executeCall(phoneNumber);
    } else {
      setPendingDialData({
        leadId: company.id,
        companyName: company.companyName,
        phoneNumber,
        suggestedOpener: opener,
        suggestedPersonalisation: personalisation,
        apRelationship: apRel
      });
      setDialerInsightsOpen(true);
    }
  };



  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    const date = parseDateString(dateStr);
    return date && isValid(date) ? format(date, 'MMM d, yyyy') : '-';
  };

  const DetailItem = ({ icon: Icon, label, value, copyable, isLink, linkUrl, isWebsite, callable, onCallClick, leadId, emailClickable, actionIcon: ActionIcon, onActionClick, isActionLoading, actionClassName }: any) => {
    return (
      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 sm:p-4 shadow-2xs flex flex-col justify-between gap-2 min-w-0">
        <div className="flex items-start justify-between gap-1.5 text-muted-foreground min-w-0">
          <div className="flex items-start gap-2 min-w-0">
            <Icon className="h-4 w-4 shrink-0 mt-0.5 text-[#095c7b]" />
            <span className="text-[11px] font-bold uppercase tracking-wider leading-snug break-words" title={typeof label === 'string' ? label : undefined}>{label}</span>
          </div>
          <div className="flex items-center gap-0.5 shrink-0 -mt-0.5 -mr-1">
            {ActionIcon && onActionClick && (
              <Button
                variant="ghost"
                size="icon"
                className={`h-6 w-6 rounded-md ${actionClassName || 'text-muted-foreground hover:text-foreground'}`}
                onClick={onActionClick}
                disabled={isActionLoading}
              >
                {isActionLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <ActionIcon className="h-3.5 w-3.5" />}
              </Button>
            )}

            {copyable && value && (
              <CopyButton
                textToCopy={value}
                size="icon"
                className="h-6 w-6 rounded-md"
                iconClassName="h-3.5 w-3.5"
              />
            )}

            {callable && value && (
              <>
                <Button variant="ghost" size="icon" className="h-6 w-6 rounded-md text-muted-foreground hover:text-foreground" onClick={() => (onCallClick ? onCallClick(value) : handleInitiateCall(value))}>
                  <PhoneCall className="h-3 w-3" />
                </Button>
                <MobileCallQrButton
                  phoneNumber={value}
                  recipientName={company.companyName}
                  userProfile={userProfile}
                  onInitiateMobileCall={() => logMobileCallInitiated(value)}
                />
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 min-h-[1.5rem] min-w-0">
          {isWebsite ? (
            value ? (
              <a href={value} target="_blank" className="text-xs sm:text-sm font-semibold text-primary hover:underline break-all sm:break-words min-w-0">
                {value}
              </a>
            ) : <span className="text-sm text-muted-foreground">-</span>
          ) : emailClickable && value ? (
            <a href={`mailto:${value}`} className="text-xs sm:text-sm font-semibold text-primary hover:underline text-left break-all sm:break-words min-w-0">
              {value}
            </a>
          ) : isLink ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs sm:text-sm font-semibold break-words leading-snug">{value || '-'}</span>
              {value && linkUrl && (
                <a href={linkUrl} target="_blank" className="text-primary hover:text-primary/80 shrink-0">
                  <LinkIcon className="h-3 w-3" />
                </a>
              )}
            </div>
          ) : (
            <span className="text-xs sm:text-sm font-semibold break-words leading-snug">{value || '-'}</span>
          )}
        </div>
      </div>
    );
  };

  if (!user) return <FullScreenLoader />;

  const fullAddressStr = formatAddressString(company.address);
  const hasCancellationDetails = company.status === 'Lost Customer' || company.cancellationTheme || company.cancellationCategory || company.cancellationReason || company.cancellationdate;

  return (
    <>
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={handleBackToLeads} disabled={loadingBack}>
            {loadingBack ? <Loader /> : <ArrowLeft className="mr-2 h-4 w-4" />}
            Back to Signed Customers
          </Button>
        </div>

        <SpecialCustomerBanner
          leadOrCompany={company}
          collectionType="companies"
          onUpdated={async () => {
            const updated = await getCompanyFromFirebase(company.id, true);
            if (updated) setCompany(updated);
          }}
        />

        <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold">{company.companyName}</h1>
            <div className="flex wrap items-center gap-x-2 gap-y-1 mt-1">
              <LeadStatusBadge status={company.status} />
              {company.bucket === 'lpo_network' && (
                <Badge variant="outline" className="bg-teal-50 text-teal-700 border-teal-200">LPO Network</Badge>
              )}
              {company.bucket === 'inbound' && (
                <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">Inbound</Badge>
              )}
              {(company.bucket === 'outbound' || (!company.bucket && company.bucket !== 'lpo_network' && !company.fieldSales)) && (
                <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200">Outbound</Badge>
              )}
              {(company.bucket === 'field_sales' || (!company.bucket && company.fieldSales)) && (
                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">Field Sales</Badge>
              )}
              {company.bucket === 'multisite' && (
                <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-300">MultiSite</Badge>
              )}
              {company.bucket === 'account_manager' && (
                <Badge variant="outline" className="bg-purple-50 text-purple-700 border-purple-200">Account Manager</Badge>
              )}
              {company.bucket === 'customer_success' && (
                <Badge variant="outline" className="bg-indigo-50 text-indigo-700 border-indigo-200">Customer Success</Badge>
              )}
              {company.bucket === 'nurture' && (
                <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-200">Nurture</Badge>
              )}
              {company.bucket === 'marketing' && (
                <Badge variant="outline" className="bg-orange-50 text-orange-700 border-orange-200">Marketing</Badge>
              )}
              {company.bucket === 'lpo_plus' && (
                <Badge variant="outline" className="bg-sky-50 text-sky-700 border-sky-200">LPO.Plus</Badge>
              )}
              <span className="text-xs text-muted-foreground">&bull;</span>
              <div className="text-muted-foreground text-sm font-medium flex items-center">
                {(() => {
                  const b = company.bucket;
                  if (b === 'outbound' || (!b && !company.fieldSales)) return <span>Dialer: {company.dialerAssigned || 'Unassigned'}</span>;
                  if (b === 'inbound' || b === 'account_manager' || (b as any) === 'multisite' || b === 'customer_success' || b === 'nurture' || b === 'marketing') return <span>AM: {company.accountManagerAssigned || 'Unassigned'}</span>;
                  if (b === 'field_sales' || (!b && company.fieldSales)) return <span>Field Rep: {company.salesRepAssigned || (company as any).fieldRepAssigned || 'Unassigned'}</span>;
                  return <span>Owner: Unassigned</span>;
                })()}
              </div>
              <span className="text-xs text-muted-foreground">&bull;</span>
              <p className="text-muted-foreground text-sm font-medium">{company.contacts?.length || 0} Contacts</p>
            </div>

            {(() => {
              const actualJobCount = localMileJobs.length > 0 ? localMileJobs.length : (company.jobCount || 0);
              const validJobsCount = localMileJobs.filter(j => j.status !== 'recredited' && j.status !== 'cancelled').length;
              const actualTrialsRemaining = localMileJobs.length > 0 ? Math.max(0, 5 - validJobsCount) : (company.localMileTrialsRemaining ?? 5);
              const hasJobs = company.hasCreatedJob === true || String(company.hasCreatedJob) === 'true' || actualJobCount > 0;

              const hasLocalMileAccount = Boolean(localMileStatus?.exists);

              return (
                <div className="flex wrap items-center gap-x-2 gap-y-1 mt-2">
                  <LocalMileStatusBadge
                    status={localMileStatus}
                    loading={loadingLocalMileStatus}
                    onRefresh={fetchLocalMileStatus}
                    onReactivateClick={isFranchiseeRole(userProfile) ? undefined : () => setIsReactivateLocalMileOpen(true)}
                    onTransferClick={isFranchiseeRole(userProfile) ? undefined : () => setIsTransferLocalMileOpen(true)}
                  />
                  {userProfile?.activeRole?.toLowerCase() !== 'user' && (() => {
                    const canDirectlyManageRta = canManageRtaCustomerStatus(userProfile, isSuperAdmin);
                    return isRtaDeactivated ? (
                      <>
                        <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300 font-semibold text-xs">
                          <PowerOff className="mr-1 h-3 w-3" />
                          RTA (ShipMate): Deactivated
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setRtaStatusModalMode('activate')}
                          className="border-emerald-500 text-emerald-700 hover:bg-emerald-50 font-semibold h-7 text-xs shadow-2xs"
                        >
                          <Power className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                          {canDirectlyManageRta ? 'Reactivate in RTA (ShipMate)' : 'Request RTA Reactivation'}
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setRtaStatusModalMode('deactivate')}
                        className="border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold h-7 text-xs shadow-2xs"
                      >
                        <PowerOff className="mr-1.5 h-3.5 w-3.5 text-amber-700" />
                        {canDirectlyManageRta ? 'Deactivate in RTA (ShipMate)' : 'Request RTA Deactivation'}
                      </Button>
                    );
                  })()}
                  {hasLocalMileAccount && (
                    <>
                      {localMileStatus?.canReactivate && !isFranchiseeRole(userProfile) && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setIsReactivateLocalMileOpen(true)}
                          className="border-emerald-500 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-950 font-semibold h-7 text-xs shadow-2xs"
                        >
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                          Reactivate in LocalMile
                        </Button>
                      )}
                      {hasJobs ? (
                        <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800" title={`First job created on ${company.firstJobCreatedAt ? new Date(company.firstJobCreatedAt).toLocaleDateString() : 'N/A'}`}>
                          Jobs Created: {actualJobCount}
                        </Badge>
                      ) : (
                        company.status === 'LocalMile Pending' && (
                          <Badge variant="outline" className="bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-900/30 dark:text-yellow-300 dark:border-yellow-800">
                            Pending First Job
                          </Badge>
                        )
                      )}
                      <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200">
                        Trials Remaining: {actualTrialsRemaining}
                      </Badge>
                      {company.lastLocalMileJobCreatedAt && (
                        <Badge variant="outline" className="bg-indigo-50 text-indigo-800 border-indigo-200">
                          Last Job: {safeFormatDate(company.lastLocalMileJobCreatedAt, 'MMM d, h:mm a')}
                        </Badge>
                      )}
                    </>
                  )}
                </div>
              );
            })()}
          </div>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 flex flex-col gap-6">
            {savedCancellationHistory.length > 0 && (
              <RetentionHistoryCard savedRecords={savedCancellationHistory} />
            )}
            {resolvedCancellation && (resolvedCancellation.isLost || resolvedCancellation.isScheduled) && (
              <Card className="border-rose-200 bg-gradient-to-br from-rose-50/70 via-slate-50/50 to-amber-50/30 dark:from-rose-950/20 dark:via-slate-900/30 dark:to-amber-950/10 shadow-sm overflow-hidden">
                <CardHeader className="pb-3 border-b border-rose-100 dark:border-rose-900/40 flex flex-row items-center justify-between flex-wrap gap-2 bg-white/60 dark:bg-slate-900/60">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 rounded-lg">
                      <FileX className="w-5 h-5" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-bold text-rose-950 dark:text-rose-200 flex items-center gap-2">
                        {resolvedCancellation.isScheduled ? 'Scheduled Cancellation Details' : 'Loss & Cancellation Details'}
                      </CardTitle>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {resolvedCancellation.isScheduled
                          ? 'Cancellation processed — customer remains active until their final service date'
                          : 'Recorded loss reason and classification parameters'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {resolvedCancellation.isScheduled && (
                      <Badge className="text-xs font-semibold px-2.5 py-1 border bg-amber-100 text-amber-900 border-amber-300">
                        Scheduled
                      </Badge>
                    )}
                    {resolvedCancellation.typeInfo && (
                      <Badge className={`text-xs font-semibold px-2.5 py-1 border ${resolvedCancellation.typeInfo.badgeClass}`}>
                        {resolvedCancellation.typeInfo.label}
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="pt-5 pb-5">
                  {resolvedCancellation.isScheduled && (
                    <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 flex items-start gap-2.5">
                      <Calendar className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-950">
                        <p className="font-bold">
                          Finishing Up{resolvedCancellation.finishInfo?.formattedDate ? `: ${resolvedCancellation.finishInfo.formattedDate}` : ''}
                          {resolvedCancellation.finishInfo?.countdownLabel ? ` (${resolvedCancellation.finishInfo.countdownLabel})` : ''}
                        </p>
                        <p className="text-amber-900/85 mt-0.5">
                          This cancellation has been processed. Customer status remains active until the day before the final service date, when it will automatically update to Lost Customer.
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

                    {/* Cancellation Theme */}
                    <div className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-indigo-500" />
                          Cancellation Theme
                        </span>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-1">
                          {resolvedCancellation.themeName}
                        </div>
                      </div>
                      <Badge variant="outline" className="w-fit text-[10px] mt-2 bg-indigo-50 text-indigo-700 border-indigo-200">
                        Top-level Theme
                      </Badge>
                    </div>

                    {/* Cancellation Category (Why) */}
                    <div className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-amber-500" />
                          Cancellation Category
                        </span>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-1">
                          {resolvedCancellation.categoryName}
                        </div>
                      </div>
                      <Badge variant="outline" className="w-fit text-[10px] mt-2 bg-amber-50 text-amber-800 border-amber-200">
                        Category / Driver
                      </Badge>
                    </div>

                    {/* Specific Reason */}
                    <div className="bg-white/80 dark:bg-slate-900/80 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5 text-rose-500" />
                          Specific Loss Reason
                        </span>
                        <div className="text-sm font-semibold text-rose-950 dark:text-rose-200 pt-1">
                          {resolvedCancellation.reasonName}
                        </div>
                      </div>
                      <Badge variant="outline" className="w-fit text-[10px] mt-2 bg-rose-50 text-rose-800 border-rose-200">
                        Root Cause
                      </Badge>
                    </div>

                  </div>

                  {/* Row 2: Cancellation Date, Processed Timestamp & Recorded Notes / Status Reason */}
                  {(resolvedCancellation.cancellationDate || resolvedCancellation.processedAt || (resolvedCancellation.statusReason && resolvedCancellation.statusReason !== resolvedCancellation.reasonName)) && (
                    <div className="mt-4 pt-3.5 border-t border-rose-100 dark:border-rose-900/40 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                      {resolvedCancellation.cancellationDate && (
                        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="font-medium text-slate-500">Cancellation Date:</span>
                          <span className="font-semibold">{safeFormatDate(resolvedCancellation.cancellationDate, 'MMM d, yyyy')}</span>
                        </div>
                      )}
                      {resolvedCancellation.processedAt && (
                        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                          <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="font-medium text-slate-500">Processed On:</span>
                          <span className="font-semibold">
                            {safeFormatDate(
                              resolvedCancellation.processedAt,
                              typeof resolvedCancellation.processedAt === 'object' || String(resolvedCancellation.processedAt).includes('T') || String(resolvedCancellation.processedAt).includes(':')
                                ? 'MMM d, yyyy, h:mm a'
                                : 'MMM d, yyyy'
                            )}
                          </span>
                          {resolvedCancellation.processedBy && (
                            <span className="text-slate-500">
                              by <span className="font-semibold text-slate-700 dark:text-slate-300">{resolvedCancellation.processedBy}</span>
                            </span>
                          )}
                        </div>
                      )}
                      {resolvedCancellation.statusReason && resolvedCancellation.statusReason !== resolvedCancellation.reasonName && (
                        <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
                          <Clipboard className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-medium text-slate-500">Recorded Notes / Status Reason: </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{resolvedCancellation.statusReason}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {resolvedCancellation.attachments && resolvedCancellation.attachments.length > 0 && (
                    <div className="mt-4 rounded-xl border border-slate-200/80 bg-white/80 dark:bg-slate-900/80 p-4 text-xs">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-2">
                        Supporting Attachments ({resolvedCancellation.attachments.length})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {resolvedCancellation.attachments.map((att, idx) => (
                          <a
                            key={idx}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-800 hover:bg-rose-50 font-semibold text-xs shadow-2xs transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            <span className="truncate max-w-[220px]">{att.name}</span>
                            <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            {pendingCancellationRequest && (
              <Card id="company-cancellation-request-section" className="bg-white border-rose-200/90 shadow-xs overflow-hidden">
                <CardHeader className="pb-3 border-b border-rose-200/80 bg-rose-50/85 flex flex-row items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 bg-rose-100 text-rose-700 border border-rose-200 rounded-lg">
                      <FileX className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base font-bold text-rose-950">
                          Cancellation Request
                        </CardTitle>
                        <Badge variant="outline" className="bg-rose-100 text-rose-900 border-rose-300 text-[10px] uppercase font-bold">
                          {pendingCancellationRequest.statusLabel}
                        </Badge>
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-semibold">
                          Customer Status: Signed
                        </Badge>
                      </div>
                      <p className="text-xs text-rose-900/80 mt-0.5">
                        Submitted cancellation request stored separately — customer status remains active &amp; Signed until processed.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isWithdrawingCancelReq}
                      className="h-8 text-xs font-semibold bg-white border-rose-200 text-rose-700 hover:bg-rose-50"
                      onClick={handleWithdrawCancellationRequest}
                    >
                      {isWithdrawingCancelReq ? (
                        <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5 mr-1.5" />
                      )}
                      Withdraw Request
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="pt-5 pb-5 bg-white space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="bg-slate-50/50 p-3.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-indigo-500" />
                        Cancellation Theme
                      </span>
                      <div className="text-sm font-semibold text-slate-900 pt-1">
                        {pendingCancellationRequest.themeName}
                      </div>
                    </div>
                    <div className="bg-slate-50/50 p-3.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-amber-500" />
                        Cancellation Category (Why)
                      </span>
                      <div className="text-sm font-semibold text-slate-900 pt-1">
                        {pendingCancellationRequest.categoryName}
                      </div>
                    </div>
                    <div className="bg-slate-50/50 p-3.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <HelpCircle className="w-3.5 h-3.5 text-rose-500" />
                        Specific Reason
                      </span>
                      <div className="text-sm font-semibold text-slate-900 pt-1">
                        {pendingCancellationRequest.reasonName}
                      </div>
                    </div>
                  </div>
                  {pendingCancellationRequest.notes && (
                    <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3 text-xs text-slate-700">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Cancellation Request Notes</span>
                      <p className="whitespace-pre-wrap leading-relaxed">{pendingCancellationRequest.notes}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            {(() => {
              const companyStatus = String(company.status || '');
              const lpoExistsAndActive = Boolean(lpoDbRecord?.existsInLpoCollection && lpoDbRecord?.isActive);

              const isPositiveLpoPlusStatus =
                lpoExistsAndActive ||
                companyStatus === 'LPO.Plus Logged In' ||
                companyStatus === 'LPO.Plus Access Sent' ||
                linkedLpoDoc?.status === 'LPO.Plus Logged In' ||
                linkedLpoDoc?.status === 'LPO.Plus Access Sent' ||
                (company.lpoPlusStatus === 'Provisioned' &&
                  !['Operations Setup', 'SCF Sent', 'Quote Accepted', 'Lost', 'Lost Customer', 'Not Using LPO.Plus'].includes(companyStatus)) ||
                (linkedLpoDoc?.lpoPlusStatus === 'Provisioned' &&
                  !['Operations Setup', 'SCF Sent', 'Not Using LPO.Plus'].includes(linkedLpoDoc?.status || ''));

              const isNotUsingLpoPlus =
                !isPositiveLpoPlusStatus &&
                (companyStatus === 'Not Using LPO.Plus' ||
                  linkedLpoDoc?.status === 'Not Using LPO.Plus' ||
                  (!linkedLpoDoc?.status && (Boolean((company as any).notUsingLpoPlus) || Boolean((company as any).not_using_lpo_plus))));

              const isSignedUp =
                isPositiveLpoPlusStatus ||
                (company.status as string) === 'Signed' ||
                (company.customerStatus as string) === 'Signed' ||
                company.status === 'Won' ||
                company.customerStatus === 'Won' ||
                (company.status as string) === 'Active' ||
                (company.customerStatus as string) === 'Active' ||
                company.lpoPlusStatus === 'Provisioned' ||
                isNotUsingLpoPlus ||
                isLpoParentAccount;

              if (!isLpoParentAccount || !isSignedUp) return null;

              const isAccountActive = isPositiveLpoPlusStatus;

              const displayEmail =
                lpoDbRecord?.userEmail ||
                company.contacts?.[0]?.email ||
                company.customerServiceEmail ||
                (company as any).customerEmail ||
                (company as any).email ||
                linkedLpoDoc?.email ||
                'N/A';
              const displayPassword = company.defaultPassword || linkedLpoDoc?.defaultPassword || 'MailPlus2026!';

              return (
                <Card className="border-[#095c7b]/30 bg-gradient-to-r from-slate-50 via-sky-50/20 to-white shadow-sm">
                  <CardHeader className="pb-3 border-b border-[#095c7b]/10 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base font-bold text-[#095c7b] flex items-center gap-2">
                        <Key className="w-4 h-4 text-[#095c7b]" />
                        LPO.PLUS Account & Access Credentials
                      </CardTitle>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        LPO.PLUS Portal access and sign-in details for this participating LPO contact.
                      </p>
                    </div>
                    {isNotUsingLpoPlus ? (
                      <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 font-semibold px-2.5 py-1">
                        Not Using LPO.Plus
                      </Badge>
                    ) : isAccountActive ? (
                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold px-2.5 py-1">
                        <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" /> {companyStatus === 'LPO.Plus Logged In' || linkedLpoDoc?.status === 'LPO.Plus Logged In' ? 'LPO.Plus Logged In' : 'LPO.Plus Access Active'}
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-300 font-semibold px-2.5 py-1">
                        Not Created Yet
                      </Badge>
                    )}
                  </CardHeader>

                  <CardContent className="pt-4">
                    {isAccountActive ? (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-white p-3.5 rounded-lg border border-slate-200">
                          <div>
                            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground block">
                              Portal Sign-In URL
                            </span>
                            <a
                              href="https://lpo.plus/signin"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-semibold text-[#095c7b] hover:underline flex items-center gap-1 mt-0.5"
                            >
                              https://lpo.plus/signin <ExternalLink className="w-3 h-3 inline" />
                            </a>
                          </div>

                          <div>
                            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground block">
                              Username (Email)
                            </span>
                            <span className="text-xs font-semibold text-foreground mt-0.5 block">
                              {displayEmail}
                            </span>
                          </div>

                          <div>
                            <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground block">
                              Default Password
                            </span>
                            <span className="text-xs font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 inline-block mt-0.5">
                              {displayPassword}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <p className="text-xs text-slate-500 italic">
                            Account created in <code>lpoconnect</code> DB (Doc ID: <strong>{company.id}</strong>).
                          </p>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={handleSyncLpoSuburbs}
                              disabled={isSyncingLpoSuburbs || loadingLpoSuburbs}
                              className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 font-medium text-xs h-8"
                            >
                              {isSyncingLpoSuburbs ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                                  Resyncing LPO Details...
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="w-3.5 h-3.5 mr-1.5 text-[#095c7b]" />
                                  Resync LPO Details ({lpoSuburbs.length} Suburbs)
                                </>
                              )}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setResetPasswordInput(displayPassword);
                                setIsResetPasswordDialogOpen(true);
                              }}
                              className="border-amber-300 text-amber-800 hover:bg-amber-50 font-medium text-xs h-8"
                            >
                              <Key className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                              Reset Password
                            </Button>
                            <CopyButton
                              textToCopy={`Portal: https://lpo.plus/signin\nUsername: ${displayEmail !== 'N/A' ? displayEmail : ''}\nPassword: ${displayPassword}`}
                              label="Copy Sign-in Details"
                              variant="outline"
                              size="sm"
                              className="border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 h-8 text-xs"
                            />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {isNotUsingLpoPlus && (
                          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex items-start gap-2.5">
                            <Info className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-xs font-semibold text-slate-800">
                                This LPO is designated as <span className="font-bold text-slate-900">Not Using LPO.Plus</span> (Opted Out)
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                No account or user has been created in the LPO.Plus (<code>lpoconnect</code>) database for <strong>{displayEmail !== 'N/A' ? displayEmail : 'this contact'}</strong>. If this LPO changes their mind, you can create their LPO.Plus account below.
                              </p>
                            </div>
                          </div>
                        )}
                        {loadingLpoSuburbs ? (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                            <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
                            Checking linked franchisee Australia Post suburb mappings...
                          </div>
                        ) : lpoSuburbs.length === 0 ? (
                          <Alert variant="destructive" className="bg-amber-50 border-amber-200 text-amber-900 py-2.5">
                            <AlertTriangle className="h-4 w-4 text-amber-600" />
                            <AlertTitle className="font-bold text-xs uppercase tracking-wider text-amber-900">
                              Cannot Create LPO.Plus Account
                            </AlertTitle>
                            <AlertDescription className="text-xs text-amber-800 mt-1">
                              The linked franchisee(s) do not have active Australia Post suburb mappings (<code>ausPostSuburbsJson</code>) assigned. Please assign Australia Post suburb mappings to the franchisee first before creating the LPO.Plus account.
                            </AlertDescription>
                          </Alert>
                        ) : (
                          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-white p-3.5 rounded-lg border border-slate-200">
                            <div>
                              <p className="text-xs text-slate-700 font-medium">
                                Ready to create LPO.Plus Account with <strong>{lpoSuburbs.length}</strong> Australia Post suburb mapping(s) from linked franchisee(s).
                              </p>
                              <p className="text-[11px] text-muted-foreground mt-0.5">
                                Document ID in <code>lpoconnect</code> database will match Parent Lead ID: <strong>{company.id}</strong>.
                              </p>
                            </div>
                            <Button
                              onClick={handleProvisionLpoPlus}
                              disabled={isProvisioningLpoPlus}
                              className="bg-[#095c7b] hover:bg-[#053647] text-white font-bold text-sm shadow-sm shrink-0"
                            >
                              {isProvisioningLpoPlus ? (
                                <>
                                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                  Creating LPO.Plus Account...
                                </>
                              ) : (
                                <>
                                  <Key className="w-4 h-4 mr-2 text-[#EAF044]" />
                                  Create LPO.Plus Account
                                </>
                              )}
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })()}

            <Card>
              <CardHeader className="pb-4 border-b flex flex-row items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2"><Building className="w-5 h-5 text-muted-foreground" />Company Details</CardTitle>
                {!canEditSignedCustomerIdentity(userProfile, isSuperAdmin) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                    onClick={() => openRequestIdentityChange('both')}
                  >
                    <Mail className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                    Request Name / ABN Change
                  </Button>
                )}
              </CardHeader>
              <CardContent className="pt-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-8">
                  <div className="space-y-8">
                    <DetailItem icon={Key} label="Customer ID" value={company.entityId} copyable />
                    <DetailItem icon={Hash} label="NetSuite Internal ID" value={(company as any).internalid || company.salesRecordInternalId} copyable />
                    <DetailItem
                      icon={Building}
                      label="RTA - Display Name"
                      value={company.rtaDisplayName || '-'}
                      copyable={Boolean(company.rtaDisplayName)}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem icon={CalendarIcon} label={getLeadDisplayDateLabel(company)} value={formatDate(getLeadDisplayDateValue(company))} />
                    {isEditingWebsite ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Globe className="h-4 w-4" />
                          <span className="text-[11px] font-medium uppercase tracking-wider">Website URL</span>
                        </div>
                        <div className="flex items-center gap-2 min-h-[1.5rem]">
                          <Input
                            value={websiteValue}
                            onChange={(e) => setWebsiteValue(e.target.value)}
                            placeholder="https://example.com"
                            className="h-8 flex-1 text-xs bg-white"
                            disabled={isSavingWebsite}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                            onClick={() => handleSaveWebsite()}
                            disabled={isSavingWebsite}
                          >
                            {isSavingWebsite ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              setIsEditingWebsite(false);
                              setWebsiteValue(company.websiteUrl || '');
                            }}
                            disabled={isSavingWebsite}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <DetailItem
                        icon={Globe}
                        label="Website"
                        value={company.websiteUrl}
                        isWebsite
                        actionIcon={Edit}
                        onActionClick={() => {
                          setIsEditingWebsite(true);
                          setWebsiteValue(company.websiteUrl || '');
                        }}
                        actionClassName="text-primary hover:text-primary/80 hover:bg-primary/5 h-6 w-6"
                      />
                    )}
                    <DetailItem
                      icon={Hash}
                      label="ABN"
                      value={company.abn || '- None -'}
                      copyable
                      actionIcon={!canEditSignedCustomerIdentity(userProfile, isSuperAdmin) ? Mail : undefined}
                      onActionClick={!canEditSignedCustomerIdentity(userProfile, isSuperAdmin) ? () => openRequestIdentityChange('abn') : undefined}
                      actionClassName="text-[#095c7b] hover:text-[#074a63] hover:bg-[#095c7b]/5 h-6 w-6"
                    />
                    <DetailItem icon={Tag} label="Industry" value={company.industryCategory} />
                  </div>
                  <div className="space-y-8">
                    {isEditingServiceEmail ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Mail className="h-4 w-4" />
                          <span className="text-[11px] font-medium uppercase tracking-wider">Service Email</span>
                        </div>
                        <div className="flex items-center gap-2 min-h-[1.5rem]">
                          <Input
                            type="email"
                            value={serviceEmailValue}
                            onChange={(e) => setServiceEmailValue(e.target.value)}
                            placeholder="service@example.com"
                            className="h-8 flex-1 text-xs bg-white"
                            disabled={isSavingServiceEmail}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                            onClick={handleSaveServiceEmail}
                            disabled={isSavingServiceEmail}
                          >
                            {isSavingServiceEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              setIsEditingServiceEmail(false);
                              setServiceEmailValue(company.customerServiceEmail || '');
                            }}
                            disabled={isSavingServiceEmail}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <DetailItem
                        icon={Mail}
                        label="Service Email"
                        value={company.customerServiceEmail}
                        copyable
                        emailClickable
                        actionIcon={Edit}
                        onActionClick={() => {
                          setIsEditingServiceEmail(true);
                          setServiceEmailValue(company.customerServiceEmail || '');
                        }}
                        actionClassName="text-primary hover:text-primary/80 hover:bg-primary/5 h-6 w-6"
                      />
                    )}
                    {isEditingAccountsEmail ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Mail className="h-4 w-4" />
                          <span className="text-[11px] font-medium uppercase tracking-wider">Accounts Email</span>
                        </div>
                        <div className="flex items-center gap-2 min-h-[1.5rem]">
                          <Input
                            type="email"
                            value={accountsEmailValue}
                            onChange={(e) => setAccountsEmailValue(e.target.value)}
                            placeholder="accounts@example.com"
                            className="h-8 flex-1 text-xs bg-white"
                            disabled={isSavingAccountsEmail}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                            onClick={handleSaveAccountsEmail}
                            disabled={isSavingAccountsEmail}
                          >
                            {isSavingAccountsEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                            onClick={() => {
                              setIsEditingAccountsEmail(false);
                              setAccountsEmailValue(company.customerEmail || '');
                            }}
                            disabled={isSavingAccountsEmail}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <DetailItem
                        icon={Mail}
                        label="Accounts Email"
                        value={company.customerEmail}
                        copyable
                        emailClickable
                        actionIcon={Edit}
                        onActionClick={() => {
                          setIsEditingAccountsEmail(true);
                          setAccountsEmailValue(company.customerEmail || '');
                        }}
                        actionClassName="text-primary hover:text-primary/80 hover:bg-primary/5 h-6 w-6"
                      />
                    )}
                    <DetailItem icon={Phone} label="Phone" value={company.customerPhone} copyable callable leadId={company.id} />
                    <DetailItem icon={User} label="Account Manager Assigned" value={company.accountManagerAssigned} />
                    <DetailItem icon={Briefcase} label="Lead Source" value={company.campaign || company.customerSource} />
                    <DetailItem icon={Tag} label="Sub-Industry" value={company.industrySubCategory || '- None -'} />
                  </div>
                </div>

                {/* Special Customer Program Details */}
                {isSpecialCustomer(company) && (() => {
                  const specInfo = resolveSpecialCustomerInfo(company);
                  const targetRole = company.specialBillingRole || (specInfo.hasPrefix ? 'Parent Company' : 'End Customer');
                  const linkedId = company.linkedSpecialAccountId ? String(company.linkedSpecialAccountId) : undefined;
                  const linkedCol = company.linkedSpecialAccountCollection || 'companies';
                  const counterpartFallbackName = targetRole === 'Parent Company'
                    ? specInfo.cleanName
                    : `${getSpecialCustomerPrefix(specInfo.type)}${specInfo.cleanName}`;
                  const displayLinkedName = company.linkedSpecialAccountName || counterpartFallbackName || `Account (${linkedId})`;

                  return (
                    <div className="pt-6 mt-6 border-t border-slate-100/60 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
                          Special Customer Program Details
                        </span>
                        <Badge variant="outline" className="text-xs font-semibold bg-emerald-50 text-emerald-700 border-emerald-300">
                          {specInfo.type || 'Special Customer'}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <DetailItem
                          icon={ShieldCheck}
                          label="Special Program"
                          value={specInfo.type || '- None -'}
                        />
                        <DetailItem
                          icon={Briefcase}
                          label="Billing Role"
                          value={targetRole === 'Parent Company' ? 'Parent Company (Billed to Partner)' : 'End Customer (Direct Invoicing)'}
                        />
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 text-muted-foreground">
                            <LinkIcon className="h-4 w-4 text-primary" />
                            <span className="text-[11px] font-medium uppercase tracking-wider">Linked Account</span>
                          </div>
                          {linkedId ? (
                            <a
                              href={`/${linkedCol}/${linkedId}`}
                              className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 mt-1"
                            >
                              <span>{displayLinkedName}</span>
                              <ExternalLink className="w-3.5 h-3.5 inline ml-0.5" />
                            </a>
                          ) : (
                            <span className="text-xs text-amber-600 font-medium">Unlinked Counterpart</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-4 border-b">
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-muted-foreground" />
                  Franchisee Details
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-6">
                {loadingFranchisee ? (
                  <div className="flex items-center justify-center py-6">
                    <Loader className="h-6 w-6 animate-spin text-muted-foreground" />
                    <span className="ml-2 text-sm text-muted-foreground">Loading franchisee details...</span>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-8">
                      <div className="space-y-8">
                        <DetailItem
                          icon={Tag}
                          label="Franchisee Name"
                          value={franchiseeDetails?.name || company.franchisee || 'Unassigned'}
                          actionIcon={canChangeFranchisee(company, userProfile, isSuperAdmin) ? Search : undefined}
                          onActionClick={canChangeFranchisee(company, userProfile, isSuperAdmin) ? handleFranchiseeLookup : undefined}
                          isActionLoading={isLookingUpFranchisee}
                          actionClassName="text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                        />
                        <DetailItem icon={User} label="Main Contact" value={franchiseeDetails?.mainContact || '-'} />
                      </div>
                      <div className="space-y-8">
                        <DetailItem icon={Mail} label="Email" value={franchiseeDetails?.email || '-'} copyable emailClickable />
                        <DetailItem icon={Phone} label="Mobile" value={franchiseeDetails?.mobile || '-'} copyable={Boolean(franchiseeDetails?.mobile)} callable={Boolean(franchiseeDetails?.mobile)} onCallClick={handleInitiateFranchiseeCall} leadId={company.id} />
                      </div>
                    </div>
                    {(company.franchisee_id || company.franchisee) && (company.franchisee !== 'Unassigned') && (
                      <div className="pt-4 border-t flex justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setIsSuburbsModalOpen(true)}
                          className="flex items-center gap-2"
                        >
                          <MapPin className="h-4 w-4" />
                          View Suburb Mappings
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={handleViewOperators}
                          className="flex items-center gap-2"
                        >
                          <Users className="h-4 w-4" />
                          View Linked Operators
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <CustomerRunScheduleCard
              customer={company}
              onScheduleUpdated={(updates) => setCompany((prev) => ({ ...prev, ...updates }))}
            />

            {linkedVisitNote && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2"><Info className="w-5 h-5 text-muted-foreground" />Field Discovery from Visit Note</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {linkedVisitNote.outcome && (
                    <div className="p-3 bg-muted rounded-md border text-sm font-semibold flex items-center justify-between">
                      <span>Visit Outcome:</span>
                      <Badge variant="secondary">{linkedVisitNote.outcome.type}</Badge>
                    </div>
                  )}
                  {linkedVisitNote.scheduledDate && (
                    <Alert className="bg-primary/5 border-primary/20">
                      <CalendarIcon className="h-4 w-4 text-primary" />
                      <AlertTitle>Scheduled Follow-up</AlertTitle>
                      <AlertDescription>{formatInTimezone(linkedVisitNote.scheduledDate, linkedVisitNote.capturedTimezone || 'Australia/Sydney', 'PPP')} {linkedVisitNote.scheduledTime && `@ ${linkedVisitNote.scheduledTime}`}</AlertDescription>
                    </Alert>
                  )}
                  <div className="flex items-center justify-center gap-6 p-4 rounded-lg bg-muted">
                    <div className="text-center"><p className="text-xs text-muted-foreground">Score</p><p className="text-xl font-bold">{linkedVisitNote.discoveryData?.score ?? 'N/A'}</p></div>
                    <div className="text-center"><p className="text-xs text-muted-foreground">Routing</p><Badge variant="outline">{linkedVisitNote.discoveryData?.routingTag ?? 'N/A'}</Badge></div>
                  </div>
                  {linkedVisitNote.discoveryData && <DiscoveryRadarChart discoveryData={linkedVisitNote.discoveryData as DiscoveryData} />}

                  <div className="space-y-2 pt-4 border-t">
                    <h4 className="font-semibold text-sm">Visit Note Content:</h4>
                    <div className="p-3 bg-muted/50 rounded-md text-sm whitespace-pre-wrap italic text-muted-foreground">
                      {linkedVisitNote.content}
                    </div>
                  </div>

                  <div className="text-sm space-y-3 pt-4 border-t">
                    <h4 className="font-semibold text-primary">Captured Details:</h4>
                    <div className="grid grid-cols-1 gap-y-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Metadata</span>
                        <p className="text-muted-foreground"><strong>By:</strong> {linkedVisitNote.capturedBy} &bull; <strong>Outcome:</strong> {linkedVisitNote.outcome?.type || 'N/A'}</p>
                      </div>

                      {linkedVisitNote.discoveryData?.personSpokenWithName && (
                        <div className="flex flex-col gap-0.5">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Contact Spoken With</span>
                          <p className="text-muted-foreground">{linkedVisitNote.discoveryData.personSpokenWithName} ({linkedVisitNote.discoveryData.personSpokenWithTitle || 'Contact'})</p>
                        </div>
                      )}

                      {linkedVisitNote.discoveryData?.discoveryAnswers && linkedVisitNote.discoveryData.discoveryAnswers.length > 0 && (
                        <div className="flex flex-col gap-2 mt-1">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Field Discovery Answers</span>
                          <div className="space-y-3">
                            {linkedVisitNote.discoveryData.discoveryAnswers.map((ans, idx) => (
                              <div key={idx} className="bg-muted/30 p-2 rounded-md border-l-2 border-primary/20">
                                <p className="text-[11px] font-semibold text-foreground/80 leading-tight">{ans.question}</p>
                                <p className="text-sm mt-1 text-foreground font-medium">{ans.answer}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {linkedVisitNote.discoveryData?.discoverySignals && linkedVisitNote.discoveryData.discoverySignals.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">Signals Observed</span>
                          <div className="flex flex-wrap gap-1.5">
                            {linkedVisitNote.discoveryData.discoverySignals.map(s => (
                              <Badge key={s} variant="secondary" className="text-[10px] px-1.5 py-0">{s}</Badge>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2"><Users className="w-5 h-5 text-muted-foreground" />Contacts</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  {company.contacts?.map(contact => (
                    <div key={contact.id} className="p-3 border rounded-md text-sm space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{contact.name}</p>
                          <p className="text-xs text-muted-foreground">{contact.title}</p>
                        </div>
                        {contact.email && (
                          <div className="flex items-center gap-1 shrink-0">
                            {contact.shipmateStatus !== 'Activated' && !isFranchiseeRole(userProfile) && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50 px-2 flex items-center gap-1"
                                disabled={grantingShipmateId === contact.id || checkingShipmateId === contact.id}
                                onClick={() => handleGrantShipmateAccess(contact)}
                              >
                                {grantingShipmateId === contact.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                                )}
                                Grant ShipMate Access
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs text-blue-600 border-blue-200 hover:bg-blue-50 px-2 flex items-center gap-1"
                              disabled={checkingShipmateId === contact.id || grantingShipmateId === contact.id}
                              onClick={() => handleCheckShipmateStatus(contact)}
                            >
                              {checkingShipmateId === contact.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
                              )}
                              Check ShipMate
                            </Button>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {contact.isPrimary && (
                          <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200 py-0 h-4 font-bold">Primary</Badge>
                        )}
                        {contact.shipmateStatus === 'Activated' ? (
                          <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300 py-0 h-4 font-semibold">ShipMate Activated</Badge>
                        ) : contact.shipmateStatus === 'Password Sent' ? (
                          <Badge variant="outline" className="text-[10px] bg-sky-50 text-sky-700 border-sky-300 py-0 h-4 font-semibold">ShipMate Password Sent (Not Activated)</Badge>
                        ) : contact.shipmateStatus === 'No Access' ? (
                          <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-300 py-0 h-4 font-semibold">ShipMate Not Activated & No Email</Badge>
                        ) : contact.accessToShipMate === 'yes' ? (
                          <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 py-0 h-4">ShipMate Access</Badge>
                        ) : null}
                      </div>

                      <div className="space-y-1.5 pt-1 border-t text-xs">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5 text-muted-foreground" />
                            {contact.email ? (
                              <>
                                <span>{contact.email}</span>
                                <CopyButton
                                  textToCopy={contact.email}
                                  className="h-5 w-5 text-muted-foreground hover:text-foreground"
                                  iconClassName="h-3 w-3"
                                  toastTitle="Copied"
                                  toastDescription="Email copied to clipboard."
                                />
                              </>
                            ) : (
                              <span className="text-muted-foreground">-</span>
                            )}
                          </div>
                          {contact.email && (
                            <EmailVerificationBadge
                              status={contact.verificationStatus}
                              score={contact.verificationScore}
                              verifiedAt={contact.verifiedAt}
                              onVerify={() => handleVerifySingleEmail(contact)}
                              loading={!!verifyingEmails[contact.email?.toLowerCase().trim()]}
                              size="sm"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                          {contact.phone ? (
                            <>
                              <span>{contact.phone}</span>
                              <CopyButton
                                textToCopy={contact.phone}
                                className="h-5 w-5 text-muted-foreground hover:text-foreground"
                                iconClassName="h-3 w-3"
                                toastTitle="Copied"
                                toastDescription="Phone number copied to clipboard."
                              />
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 ml-1 text-muted-foreground hover:text-foreground"
                                onClick={() => handleInitiateCall(contact.phone)}
                                title="Call"
                              >
                                <PhoneCall className="h-3 w-3" />
                              </Button>
                              <MobileCallQrButton
                                phoneNumber={contact.phone}
                                recipientName={contact.name || company.companyName}
                                userProfile={userProfile}
                                onInitiateMobileCall={() => logMobileCallInitiated(contact.phone)}
                              />
                            </>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </div>
                        {(contact as any).mobile && (contact as any).mobile !== contact.phone && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                            <span className="text-muted-foreground">Mobile:</span>
                            <span>{(contact as any).mobile}</span>
                            <CopyButton
                              textToCopy={(contact as any).mobile}
                              className="h-5 w-5 text-muted-foreground hover:text-foreground"
                              iconClassName="h-3 w-3"
                              toastTitle="Copied"
                              toastDescription="Mobile number copied to clipboard."
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 ml-1 text-muted-foreground hover:text-foreground"
                              onClick={() => handleInitiateCall((contact as any).mobile)}
                              title="Call"
                            >
                              <PhoneCall className="h-3 w-3" />
                            </Button>
                            <MobileCallQrButton
                              phoneNumber={(contact as any).mobile}
                              recipientName={contact.name || company.companyName}
                              userProfile={userProfile}
                              onInitiateMobileCall={() => logMobileCallInitiated((contact as any).mobile)}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-xl font-bold">
                    <MapPin className="w-6 h-6 text-muted-foreground" />
                    Address
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-muted-foreground mt-1 shrink-0" />
                      <p className="text-sm text-muted-foreground leading-relaxed">{fullAddressStr}</p>
                    </div>
                    <div className="flex items-center gap-3 pl-6">
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground" onClick={() => setSelectedAddress(fullAddressStr)}>
                        <Search className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-foreground" onClick={() => handleCopy(fullAddressStr, 'Address')}>
                        <Clipboard className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {company.address?.lat && (
                    <div className="h-48 rounded-xl border overflow-hidden shadow-inner bg-muted">
                      <iframe
                        width="100%"
                        height="100%"
                        frameBorder="0"
                        style={{ border: 0 }}
                        src={`https://maps.google.com/maps?q=${encodeURIComponent(fullAddressStr)}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                        allowFullScreen
                      ></iframe>
                    </div>
                  )}

                  <Button
                    variant="outline"
                    className="w-full bg-sidebar-accent/20 border-none hover:bg-sidebar-accent/30 text-foreground font-medium py-6 rounded-full"
                    onClick={() => {
                      if (canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
                        setIsAddressDialogOpen(true);
                      } else {
                        setIsReqAddressDialogOpen(true);
                      }
                    }}
                  >
                    <Edit className="mr-2 h-4 w-4" />
                    {canEditSignedCustomerAddress(userProfile, isSuperAdmin) ? 'Edit Site Address' : 'Request Address Change'}
                  </Button>

                  {(() => {
                    const lmAddr = localMileStatus?.address;
                    const cleanCmp = (v?: string) => (v && v !== 'undefined' ? v.trim().toLowerCase() : '');
                    const compAddrObj: any = typeof company.address === 'object' && company.address ? company.address : {};
                    const isLmOutOfSync = Boolean(
                      localMileStatus?.exists &&
                      lmAddr &&
                      (
                        cleanCmp(lmAddr.street) !== cleanCmp(compAddrObj.street || (company as any).street) ||
                        cleanCmp(lmAddr.address1) !== cleanCmp(compAddrObj.address1) ||
                        cleanCmp(lmAddr.city) !== cleanCmp(compAddrObj.city || (company as any).city) ||
                        cleanCmp(lmAddr.state) !== cleanCmp(compAddrObj.state || (company as any).state) ||
                        cleanCmp(lmAddr.zip) !== cleanCmp(compAddrObj.zip || (company as any).zip)
                      )
                    );
                    const lmFormattedStr = lmAddr
                      ? [lmAddr.address1, lmAddr.street, [lmAddr.city, lmAddr.state, lmAddr.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
                      : '';

                    return (
                      <div className="space-y-2 mt-2">
                        {isLmOutOfSync && (
                          <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 dark:bg-amber-950/30 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                            <div>
                              <span className="font-semibold">LocalMile address out of sync:</span>{' '}
                              <span>{lmFormattedStr || 'Blank'}</span>
                            </div>
                          </div>
                        )}
                        <Button
                          variant="outline"
                          disabled={isSyncingLocalMileAddress}
                          className={cn(
                            "w-full font-medium py-5 rounded-full transition-all",
                            isLmOutOfSync
                              ? "border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                              : "bg-primary/5 hover:bg-primary/10 border-primary/20 text-primary"
                          )}
                          onClick={async () => {
                            setIsSyncingLocalMileAddress(true);
                            try {
                              const res = await fetch('/api/localmile/sync-address', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  companyId: company.id,
                                  syncedBy: userProfile?.displayName || userProfile?.name || 'ProspectPlus Staff',
                                  address: company.address,
                                }),
                              });
                              const data = await res.json();
                              if (!res.ok || !data.success) {
                                throw new Error(data.message || 'Failed to sync address with LocalMile.');
                              }
                              toast({
                                title: 'LocalMile Address Synced',
                                description: data.message || 'Site address has been synced with the LocalMile database.',
                              });
                              await fetchLocalMileStatus();
                            } catch (err: any) {
                              toast({
                                variant: 'destructive',
                                title: 'Sync Error',
                                description: err.message || 'Could not sync address with LocalMile database.',
                              });
                            } finally {
                              setIsSyncingLocalMileAddress(false);
                            }
                          }}
                        >
                          <RefreshCw className={cn("mr-2 h-4 w-4", isSyncingLocalMileAddress && "animate-spin")} />
                          {isSyncingLocalMileAddress ? 'Syncing with LocalMile...' : 'Sync Address with LocalMile'}
                        </Button>
                      </div>
                    );
                  })()}

                  {/* Additional Tagged Addresses */}
                  {company.additionalAddresses && company.additionalAddresses.length > 0 && (
                    <div className="space-y-3 pt-3 border-t mt-4">
                      <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Additional Addresses</h4>
                      <div className="space-y-2">
                        {company.additionalAddresses.map((addr) => {
                          const addrStr = formatAddressString(addr);
                          return (
                            <div key={addr.id} className="flex items-start justify-between gap-2 p-2 rounded-lg border bg-card text-card-foreground">
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-inset ring-primary/20">
                                    {addr.tag}
                                  </span>
                                </div>
                                <p className="text-xs text-muted-foreground break-words">{addrStr}</p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => setSelectedAddress(addrStr)}>
                                  <Search className="h-3.5 w-3.5" />
                                </Button>
                                {canEditSignedCustomerAddress(userProfile, isSuperAdmin) && (
                                  <>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => handleEditAdditionalAddress(addr)}>
                                      <Edit className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10" onClick={() => handleDeleteAdditionalAddress(addr.id!)}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {canEditSignedCustomerAddress(userProfile, isSuperAdmin) && (
                    <Button variant="outline" className="w-full bg-sidebar-accent/10 border border-dashed hover:bg-sidebar-accent/20 text-foreground font-medium py-3 rounded-xl mt-4 flex items-center justify-center gap-1.5" onClick={() => handleAddAdditionalAddress()}>
                      <Plus className="h-4 w-4" />
                      Add Tagged Address
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>

            <CompanyScanMetrics companyId={company.id} />
          </div>

          {/* Right Sidebar */}
          <div className="flex flex-col gap-6">
            <Card className="border-primary bg-primary/5">
              <CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-lg">Quick Actions</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {['user', 'Customer Success', 'customer success', 'Customer Service', 'customer service'].includes(userProfile?.activeRole || '') && company.bucket !== 'lpo_network' && (
                  <Button className="w-full justify-start bg-background hover:bg-muted font-medium text-emerald-700 border-emerald-200" variant="outline" onClick={() => setIsNotifyUpsellDialogOpen(true)}>
                    <TrendingUp className="mr-2 h-4 w-4" />Notify AM for Upsell
                  </Button>
                )}
                <Button className="w-full justify-start bg-background hover:bg-muted font-medium text-primary border-primary/20" variant="outline" onClick={() => setIsOnboardingDialogOpen(true)}>
                  <CalendarCheck className="mr-2 h-4 w-4 text-primary" />Organise Onboarding Request
                </Button>
                {activeCsRequest ? (
                  <Button
                    className="w-full justify-between font-semibold bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 hover:border-amber-400 shadow-sm transition-all"
                    variant="outline"
                    onClick={() => setIsActiveCsDialogOpen(true)}
                    title="Click to view, edit, or cancel this active service change request"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <Wrench className="h-4 w-4 text-amber-700 shrink-0" />
                      <span className="truncate">Service Change Request</span>
                    </div>
                    <Badge variant="outline" className="bg-amber-200/90 text-amber-900 border-amber-400 text-[10px] uppercase font-bold shrink-0">
                      Pending
                    </Badge>
                  </Button>
                ) : (
                  <Button
                    className="w-full justify-start font-medium bg-background hover:bg-sky-50 text-sky-800 border-sky-200 hover:border-sky-300"
                    variant="outline"
                    onClick={() => window.open(`/customer-request/${company.id}`, '_blank')}
                  >
                    <Wrench className="mr-2 h-4 w-4 text-[#095c7b]" />Request Service Change
                  </Button>
                )}
                <Button className="w-full justify-start bg-background hover:bg-muted" variant="outline" onClick={() => setIsLogNoteOpen(true)}>
                  <ClipboardEdit className="mr-2 h-4 w-4" />Log a Note
                </Button>
                {company.status !== 'Lost Customer' ? (
                  <>
                    {company.bucket !== 'lpo_network' && (
                      <Button
                        className="w-full justify-start bg-background hover:bg-amber-50 text-amber-700 border-amber-200 hover:border-amber-300 font-medium"
                        variant="outline"
                        onClick={() => {
                          setCancelMode('request');
                          setIsCancelDialogOpen(true);
                        }}
                      >
                        <FileX className="mr-2 h-4 w-4 text-amber-600" />
                        Request Cancellation
                      </Button>
                    )}
                    {isAdmin && (
                      <Button
                        className="w-full justify-start bg-background hover:bg-destructive/10 text-destructive border-destructive/20 hover:border-destructive/30 font-medium"
                        variant="outline"
                        onClick={() => {
                          setCancelMode('cancel');
                          setIsCancelDialogOpen(true);
                        }}
                      >
                        <FileX className="mr-2 h-4 w-4 text-destructive" />
                        Cancel Customer Directly
                      </Button>
                    )}
                  </>
                ) : (
                  <div className="text-xs text-center py-1.5 px-3 bg-muted rounded-lg text-muted-foreground border">
                    Customer status: Lost Customer
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Invoicing, Fee & Surcharge Settings */}
            <Card className="w-full">
              <CardContent className="p-5 sm:p-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-[#095c7b]" />
                      Invoicing &amp; Fee Rules
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleOpenFuelHistory}
                        className="h-7 text-xs border-slate-300 hover:bg-slate-50 gap-1.5 font-medium text-slate-700"
                      >
                        <History className="w-3.5 h-3.5 text-[#095c7b]" />
                        Fuel History
                      </Button>
                      {canManageInvoicingRules ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleOpenEditInvoicingRules}
                          className="h-7 text-xs border-slate-300 hover:bg-slate-50 gap-1.5 font-semibold text-[#095c7b]"
                        >
                          <Edit className="w-3.5 h-3.5 text-[#095c7b]" />
                          Edit Invoicing Rules
                        </Button>
                      ) : (
                        <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-500 border-slate-200 gap-1 font-normal">
                          <LockIcon className="w-2.5 h-2.5 text-slate-400" /> Admin &amp; Finance Managed
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3.5 sm:gap-4">
                    <DetailItem
                      icon={ShieldAlert}
                      label="Account Admin Fee Not Applicable"
                      value={
                        company.accountAdminFeeNotApplicable?.toLowerCase() === 'yes'
                          ? 'Yes (Fee Exempt)'
                          : 'No (Fee Applicable)'
                      }
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CalendarIcon}
                      label="Customer Invoice Terms"
                      value={company.customerInvoiceTerms || company.invoiceTerms || 'Net 15 Days (Default)'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={Flame}
                      label="Service Fuel Surcharge"
                      value={
                        company.serviceFuelSurcharge?.toLowerCase() === 'no'
                          ? 'No (Exempt)'
                          : 'Yes (Applied)'
                      }
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={Percent}
                      label="Fuel Surcharge Rate"
                      value={
                        company.serviceFuelSurcharge?.toLowerCase() === 'no'
                          ? '0% (Exempt)'
                          : (company.fixedFuelSurcharge === true || (company.fixedFuelSurcharge !== false && company.serviceFuelSurchargeValue !== undefined && company.serviceFuelSurchargeValue !== null && String(company.serviceFuelSurchargeValue).trim() !== '')) &&
                            company.serviceFuelSurchargeValue !== undefined &&
                            company.serviceFuelSurchargeValue !== null &&
                            String(company.serviceFuelSurchargeValue).trim() !== ''
                            ? `${String(company.serviceFuelSurchargeValue).replace('%', '')}% (Fixed Rate)`
                            : 'MailPlus Monthly Default'
                      }
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={LockIcon}
                      label="Fixed Fuel Surcharge"
                      value={
                        company.serviceFuelSurcharge?.toLowerCase() === 'no'
                          ? 'No (Exempt)'
                          : company.fixedFuelSurcharge === true || (company.fixedFuelSurcharge !== false && company.serviceFuelSurchargeValue !== undefined && company.serviceFuelSurchargeValue !== null && String(company.serviceFuelSurchargeValue).trim() !== '')
                            ? 'Yes (Fixed — Not updated from website)'
                            : 'No (Follows monthly website rate)'
                      }
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={Hash}
                      label="MAAP Bank Account No."
                      value={company.maapBankAcctNo || (company as any)?.maap_bank_acct_no || (company as any)?.maapBankAccountNo || '-'}
                      copyable={Boolean(company.maapBankAcctNo || (company as any)?.maap_bank_acct_no || (company as any)?.maapBankAccountNo)}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={FileText}
                      label="Customer PO#"
                      value={company.customerPO || company.customerPo || company.poNumber || (company as any)?.purchaseOrderNumber || '-'}
                      copyable={Boolean(company.customerPO || company.customerPo || company.poNumber || (company as any)?.purchaseOrderNumber)}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={Globe}
                      label="Portal Invoice Submission"
                      value={
                        company.requiresPortalInvoiceSubmission
                          ? company.invoicePortalUrl
                            ? (
                              <a
                                href={
                                  /^(https?:\/\/)/i.test(company.invoicePortalUrl.trim())
                                    ? company.invoicePortalUrl.trim()
                                    : `https://${company.invoicePortalUrl.trim()}`
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#095c7b] hover:underline font-medium break-all"
                              >
                                <span>Required — Open Portal</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            )
                            : 'Required (No link added)'
                          : 'No (Standard Email)'
                      }
                      copyable={Boolean(company.invoicePortalUrl)}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={Mail}
                      label="Invoice Method"
                      value={company.invoiceMethod || '-'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={FileText}
                      label="Invoice Consolidation Method"
                      value={company.invoiceConsolidationMethod || '-'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CheckSquare}
                      label="Update Invoice Date"
                      value={company.updateInvoiceDate ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={Mail}
                      label="Invoice By Email"
                      value={company.invoiceByEmail ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CheckSquare}
                      label="Exclude From Batch Printing"
                      value={company.excludeFromBatchPrinting ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CheckSquare}
                      label="Exclude From Debtor Campaign"
                      value={company.excludeFromDebtorCampaign ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CheckSquare}
                      label="Consolidated Invoices"
                      value={company.consolidatedInvoices ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CheckSquare}
                      label="National Accounts"
                      value={company.nationalAccounts ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                    <DetailItem
                      icon={CheckSquare}
                      label="Use HO's Name"
                      value={company.useHosName ? 'Yes' : 'No'}
                      actionIcon={canManageInvoicingRules ? Edit : undefined}
                      onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Edit Invoicing Rules Dialog (Admin, Super Admin & Finance Roles Only) */}
            <Dialog open={isEditInvoicingRulesOpen && canManageInvoicingRules} onOpenChange={setIsEditInvoicingRulesOpen}>
              <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-800">
                    <Receipt className="w-4 h-4 text-[#095c7b]" />
                    Edit Invoicing &amp; Fee Rules
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    Configure customer payment terms, admin fee exemption, fuel surcharge settings, and Customer PO#. Restricted to Admin, Super Admin, and Finance roles.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2">
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Customer Invoice Terms</Label>
                    <Select
                      value={customerInvoiceTermsDraft}
                      onValueChange={setCustomerInvoiceTermsDraft}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 bg-white border-slate-300">
                        <SelectValue placeholder="Select terms" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Net 15 Days">Net 15 Days (Default - Due in 15 days)</SelectItem>
                        <SelectItem value="Net 7 Days">Net 7 Days (Due in 7 days)</SelectItem>
                        <SelectItem value="Net 14 Days">Net 14 Days (Due in 14 days)</SelectItem>
                        <SelectItem value="Net 30 Days">Net 30 Days (Due in 30 days)</SelectItem>
                        <SelectItem value="Net 45 Days">Net 45 Days (Due in 45 days)</SelectItem>
                        <SelectItem value="Net 60 Days">Net 60 Days (Due in 60 days)</SelectItem>
                        <SelectItem value="Due on Receipt">Due on Receipt / COD (Immediate)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Calculates the invoice payment due date automatically from the invoice date.
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Account Admin Fee Not Applicable</Label>
                    <Select
                      value={adminFeeNotApplicableDraft || 'No'}
                      onValueChange={setAdminFeeNotApplicableDraft}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 bg-white border-slate-300">
                        <SelectValue placeholder="Select admin fee status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="No">No - Fee Applicable (Add $9.00 Standard Fee)</SelectItem>
                        <SelectItem value="Yes">Yes - Fee Not Applicable (Do NOT add $9.00 Fee)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-slate-500 mt-1">
                      If set to <strong>Yes</strong>, the $9.00 Account Administration Fee is not added to invoices.
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Service Fuel Surcharge</Label>
                    <Select
                      value={fuelSurchargeDraft || 'Yes'}
                      onValueChange={(val) => {
                        setFuelSurchargeDraft(val);
                        if (val.toLowerCase() === 'no') {
                          setFixedFuelSurchargeDraft(false);
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1 bg-white border-slate-300">
                        <SelectValue placeholder="Select surcharge status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Yes">Yes - Apply Fuel Surcharge (Default)</SelectItem>
                        <SelectItem value="No">No - Exempt from Fuel Surcharge</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {(fuelSurchargeDraft || 'Yes').toLowerCase() !== 'no' && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <Label className="text-xs font-semibold text-slate-800">Fixed Fuel Surcharge</Label>
                          <p className="text-[10px] text-slate-500">
                            When enabled, FS is locked at the rate below and will not be updated from the monthly website rate.
                          </p>
                        </div>
                        <Switch
                          checked={fixedFuelSurchargeDraft}
                          onCheckedChange={(checked) => {
                            setFixedFuelSurchargeDraft(checked);
                            if (!checked) {
                              setFuelSurchargeValueDraft('');
                            }
                          }}
                        />
                      </div>

                      {fixedFuelSurchargeDraft ? (
                        <div>
                          <Label className="text-xs font-semibold text-slate-700">Fixed Fuel Surcharge Rate (%)</Label>
                          <Input
                            value={fuelSurchargeValueDraft}
                            onChange={e => setFuelSurchargeValueDraft(e.target.value)}
                            placeholder="e.g. 28.60"
                            className="h-8 text-xs mt-1 bg-white border-slate-300"
                          />
                        </div>
                      ) : (
                        <p className="text-[10px] text-emerald-700 font-medium">
                          Uses the official monthly rate from mailplus.com.au/surcharges.
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <Label className="text-xs font-semibold text-slate-700">MAAP Bank Account No.</Label>
                    <Input
                      value={maapBankAcctNoDraft}
                      onChange={e => setMaapBankAcctNoDraft(e.target.value)}
                      placeholder="Enter MAAP Bank Account No."
                      className="h-8 text-xs mt-1 bg-white border-slate-300"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Customer direct deposit MAAP bank account number displayed on invoices.
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-semibold text-slate-700">Customer PO#</Label>
                    <Input
                      value={customerPoDraft}
                      onChange={e => setCustomerPoDraft(e.target.value)}
                      placeholder="e.g. PO-98421"
                      className="h-8 text-xs mt-1 bg-white border-slate-300"
                    />
                    <p className="text-[10px] text-slate-500 mt-1">
                      Customer purchase order number pre-filled and displayed when creating an invoice.
                    </p>
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-2.5">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">Portal Invoice Submission</Label>
                      <Select
                        value={requiresPortalInvoiceDraft ? 'Yes' : 'No'}
                        onValueChange={(v) => setRequiresPortalInvoiceDraft(v === 'Yes')}
                      >
                        <SelectTrigger className="h-8 text-xs mt-1 bg-white border-slate-300">
                          <SelectValue placeholder="Select portal requirement" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="No">No — Standard Email Submission</SelectItem>
                          <SelectItem value="Yes">Yes — Requires Portal Submission</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {requiresPortalInvoiceDraft && (
                      <div>
                        <Label className="text-xs font-semibold text-slate-700">Invoice Portal Link (URL)</Label>
                        <Input
                          type="url"
                          value={invoicePortalUrlDraft}
                          onChange={e => setInvoicePortalUrlDraft(e.target.value)}
                          placeholder="https://portal.customer.com/invoices"
                          className="h-8 text-xs mt-1 bg-white border-slate-300"
                        />
                        <p className="text-[10px] text-slate-500 mt-1">
                          Link used by the accounts team to submit invoices for this customer.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-3">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">RTA - Display Name</Label>
                      <Input
                        value={rtaDisplayNameDraft}
                        onChange={e => setRtaDisplayNameDraft(e.target.value)}
                        placeholder="e.g. Trax Distribution"
                        className="h-8 text-xs mt-1 bg-white border-slate-300"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-slate-700">Invoice Method</Label>
                        <Input
                          value={invoiceMethodDraft}
                          onChange={e => setInvoiceMethodDraft(e.target.value)}
                          placeholder="e.g. Email"
                          className="h-8 text-xs mt-1 bg-white border-slate-300"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-slate-700">Invoice Consolidation Method</Label>
                        <Input
                          value={invoiceConsolidationMethodDraft}
                          onChange={e => setInvoiceConsolidationMethodDraft(e.target.value)}
                          placeholder="Enter consolidation method"
                          className="h-8 text-xs mt-1 bg-white border-slate-300"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={updateInvoiceDateDraft} onCheckedChange={c => setUpdateInvoiceDateDraft(!!c)} />
                        <span>Update Invoice Date</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={invoiceByEmailDraft} onCheckedChange={c => setInvoiceByEmailDraft(!!c)} />
                        <span>Invoice By Email</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={excludeFromBatchPrintingDraft} onCheckedChange={c => setExcludeFromBatchPrintingDraft(!!c)} />
                        <span>Exclude From Batch Printing</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={excludeFromDebtorCampaignDraft} onCheckedChange={c => setExcludeFromDebtorCampaignDraft(!!c)} />
                        <span>Exclude From Debtor Campaign</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={consolidatedInvoicesDraft} onCheckedChange={c => setConsolidatedInvoicesDraft(!!c)} />
                        <span>Consolidated Invoices</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={nationalAccountsDraft} onCheckedChange={c => setNationalAccountsDraft(!!c)} />
                        <span>National Accounts</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <Checkbox checked={useHosNameDraft} onCheckedChange={c => setUseHosNameDraft(!!c)} />
                        <span>Use HO&apos;s Name</span>
                      </label>
                    </div>
                  </div>
                </div>

                <DialogFooter className="gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditInvoicingRulesOpen(false)}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveInvoicingRules}
                    disabled={savingInvoicingRules}
                    className="text-xs bg-[#095c7b] hover:bg-[#074760] text-white"
                  >
                    {savingInvoicingRules ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                    Save Invoicing Rules
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* Fuel Surcharge History Dialog */}
            <Dialog open={isFuelHistoryOpen} onOpenChange={setIsFuelHistoryOpen}>
              <DialogContent className="sm:max-w-2xl bg-white max-h-[85vh] flex flex-col">
                <DialogHeader>
                  <DialogTitle className="text-base font-bold text-[#095c7b] flex items-center gap-2">
                    <History className="w-4 h-4" />
                    Fuel Surcharge History
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    Monthly resolved fuel surcharge rates for {company.companyName || 'this customer'}, combining customer-level overrides with the official MailPlus monthly rate archive.
                  </DialogDescription>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto py-2">
                  {fuelHistoryLoading ? (
                    <div className="flex items-center justify-center py-10 text-xs text-slate-500 gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
                      Loading fuel surcharge history...
                    </div>
                  ) : fuelHistoryError ? (
                    <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                      {fuelHistoryError}
                    </div>
                  ) : fuelHistoryTimeline.length === 0 ? (
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                      No historical fuel surcharge records found yet.
                    </div>
                  ) : (
                    <div className="rounded-md border border-slate-200 overflow-hidden">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="text-left font-semibold px-3 py-2">Month</th>
                            <th className="text-left font-semibold px-3 py-2">Rule / Mode</th>
                            <th className="text-right font-semibold px-3 py-2">Rate</th>
                            <th className="text-left font-semibold px-3 py-2">Source</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {fuelHistoryTimeline.map(row => (
                            <tr key={row.monthKey} className="hover:bg-slate-50/60">
                              <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                                {row.monthLabel}
                              </td>
                              <td className="px-3 py-2">
                                {row.mode === 'mailplus_standard' ? (
                                  <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                                    MailPlus Monthly
                                  </Badge>
                                ) : row.mode === 'custom' ? (
                                  <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                                    Custom Override
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-600 border-slate-200">
                                    Exempt
                                  </Badge>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">
                                {row.rate !== null ? `${row.rate.toFixed(2)}%` : '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-500">
                                {row.rateSource === 'mailplus_website'
                                  ? 'mailplus.com.au/surcharges'
                                  : row.rateSource === 'custom_override'
                                    ? row.reason || 'Customer Override'
                                    : row.rateSource === 'invoice_snapshot'
                                      ? 'Historical Invoice'
                                      : row.rateSource === 'exempt'
                                        ? 'Exempt (0%)'
                                        : 'Website rate unavailable'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsFuelHistoryOpen(false)}
                    className="text-xs"
                  >
                    Close
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
                <CardTitle className="flex items-center gap-2">
                  <FileDigit className="w-5 h-5 text-muted-foreground" />
                  Invoices {invoices.length > 0 && <span className="text-xs font-normal text-muted-foreground">({invoices.length})</span>}
                </CardTitle>
                {canCreateInvoice && (
                  <Button
                    size="sm"
                    onClick={() => router.push(`/companies/${company.id}/invoices/create`)}
                    className="h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5 shadow-sm font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" /> Create Invoice
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                {!loadingInvoices && invoices.length > 0 && (
                  <div className="flex flex-wrap items-end gap-3 p-3 rounded-xl border bg-muted/20">
                    <div className="flex-1 min-w-[180px]">
                      <Label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
                        Filter by Invoice ID
                      </Label>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          value={invoiceIdFilter}
                          onChange={(e) => setInvoiceIdFilter(e.target.value)}
                          placeholder="e.g. INV1368520 or 5514789..."
                          className="h-8 pl-8 text-xs bg-white"
                        />
                      </div>
                    </div>

                    <div className="w-full sm:w-[155px]">
                      <Label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
                        Status
                      </Label>
                      <Select value={invoiceStatusFilter} onValueChange={setInvoiceStatusFilter}>
                        <SelectTrigger className="h-8 text-xs bg-white">
                          <SelectValue placeholder="All Statuses" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Statuses</SelectItem>
                          {availableInvoiceStatuses.map((statusOption) => (
                            <SelectItem key={statusOption} value={statusOption}>
                              {statusOption}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="w-[140px]">
                      <Label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
                        From Date
                      </Label>
                      <Input
                        type="date"
                        value={invoiceDateFrom}
                        onChange={(e) => setInvoiceDateFrom(e.target.value)}
                        className="h-8 text-xs bg-white"
                      />
                    </div>

                    <div className="w-[140px]">
                      <Label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
                        To Date
                      </Label>
                      <Input
                        type="date"
                        value={invoiceDateTo}
                        onChange={(e) => setInvoiceDateTo(e.target.value)}
                        className="h-8 text-xs bg-white"
                      />
                    </div>

                    <div className="w-full sm:w-[195px]">
                      <Label className="text-[11px] font-semibold text-muted-foreground mb-1 block">
                        Sort By
                      </Label>
                      <Select
                        value={`${invoiceSortBy}:${invoiceSortOrder}`}
                        onValueChange={(val) => {
                          const [by, order] = val.split(':') as ['date' | 'invoiceId', 'desc' | 'asc'];
                          setInvoiceSortBy(by);
                          setInvoiceSortOrder(order);
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs bg-white">
                          <SelectValue placeholder="Sort invoices" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="date:desc">Date: Latest First</SelectItem>
                          <SelectItem value="date:asc">Date: Oldest First</SelectItem>
                          <SelectItem value="invoiceId:desc">Invoice ID: High → Low</SelectItem>
                          <SelectItem value="invoiceId:asc">Invoice ID: Low → High</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {hasActiveInvoiceFilters && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setInvoiceIdFilter('');
                          setInvoiceStatusFilter('all');
                          setInvoiceDateFrom('');
                          setInvoiceDateTo('');
                        }}
                        className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1 px-2.5"
                      >
                        <X className="w-3.5 h-3.5" />
                        Clear
                      </Button>
                    )}
                  </div>
                )}
                {loadingInvoices ? <Loader /> : displayedInvoices.length > 0 ? (
                  <div className="space-y-4">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>
                            <button
                              type="button"
                              onClick={() => {
                                if (invoiceSortBy === 'date') {
                                  setInvoiceSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'));
                                } else {
                                  setInvoiceSortBy('date');
                                  setInvoiceSortOrder('desc');
                                }
                              }}
                              className="inline-flex items-center gap-1.5 font-semibold hover:text-foreground transition-colors cursor-pointer"
                            >
                              <span>Date</span>
                              {invoiceSortBy === 'date' ? (
                                invoiceSortOrder === 'desc' ? (
                                  <ArrowDown className="h-3.5 w-3.5 text-primary" />
                                ) : (
                                  <ArrowUp className="h-3.5 w-3.5 text-primary" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground/60" />
                              )}
                            </button>
                          </TableHead>
                          <TableHead>
                            <button
                              type="button"
                              onClick={() => {
                                if (invoiceSortBy === 'invoiceId') {
                                  setInvoiceSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'));
                                } else {
                                  setInvoiceSortBy('invoiceId');
                                  setInvoiceSortOrder('desc');
                                }
                              }}
                              className="inline-flex items-center gap-1.5 font-semibold hover:text-foreground transition-colors cursor-pointer"
                            >
                              <span>Invoice ID</span>
                              {invoiceSortBy === 'invoiceId' ? (
                                invoiceSortOrder === 'desc' ? (
                                  <ArrowDown className="h-3.5 w-3.5 text-primary" />
                                ) : (
                                  <ArrowUp className="h-3.5 w-3.5 text-primary" />
                                )
                              ) : (
                                <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground/60" />
                              )}
                            </button>
                          </TableHead>
                          <TableHead>Invoice Type</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Total</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {displayedInvoices.map(inv => {
                          const rawInvoiceType = String(inv.invoiceType || (inv as any).type || (inv as any).invoice_type || '').trim();
                          const lowerInvoiceType = rawInvoiceType.toLowerCase();
                          const invoiceTypeStr =
                            !rawInvoiceType ||
                              rawInvoiceType === '- None -' ||
                              lowerInvoiceType === 'service invoice' ||
                              lowerInvoiceType === 'serivce invoice' ||
                              lowerInvoiceType === 'serivce' ||
                              lowerInvoiceType === 'standard service'
                              ? 'Service'
                              : rawInvoiceType;
                          return (
                            <React.Fragment key={inv.id}>
                              <TableRow>
                                <TableCell>{inv.invoiceDate ? safeFormatDate(inv.invoiceDate, 'PP') : 'N/A'}</TableCell>
                                <TableCell className="font-medium">{inv.invoiceDocumentID || inv.documentId}</TableCell>
                                <TableCell>
                                  <Badge variant="outline" className="text-[11px] font-medium bg-slate-50 text-slate-700 border-slate-200">
                                    {invoiceTypeStr}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  {(() => {
                                    const statusStr = inv.invoiceStatus || inv.status;
                                    if (!statusStr) return <span className="text-xs text-muted-foreground">-</span>;
                                    const lower = statusStr.toLowerCase();
                                    let badgeClass = "bg-slate-50 text-slate-700 border-slate-200";
                                    if (lower.includes('paid')) {
                                      badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200";
                                    } else if (lower.includes('overdue')) {
                                      badgeClass = "bg-rose-50 text-rose-700 border-rose-200";
                                    } else if (lower.includes('open') || lower.includes('unpaid') || lower.includes('pending')) {
                                      badgeClass = "bg-amber-50 text-amber-700 border-amber-200";
                                    }
                                    return (
                                      <Badge variant="outline" className={`text-[11px] font-medium ${badgeClass}`}>
                                        {statusStr}
                                      </Badge>
                                    );
                                  })()}
                                </TableCell>
                                <TableCell className="text-right">${Number(inv.invoiceTotal).toFixed(2)}</TableCell>
                                <TableCell className="text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      asChild
                                      className="h-7 text-xs font-semibold gap-1 text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/5"
                                    >
                                      <Link
                                        href={`/companies/${encodeURIComponent(
                                          company.id
                                        )}/invoices/${encodeURIComponent(
                                          String(
                                            inv.id ||
                                            inv.invoiceDocumentID ||
                                            inv.documentId ||
                                            inv.invoiceInternalID ||
                                            ''
                                          )
                                        )}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <FileText className="h-3.5 w-3.5" />
                                        View Invoice
                                      </Link>
                                    </Button>
                                    {inv.invoiceURL && (
                                      <Button size="sm" variant="ghost" asChild className="h-7 w-7 p-0 text-slate-500" title="Open NetSuite Invoice">
                                        <a href={inv.invoiceURL} target="_blank" rel="noopener noreferrer">
                                          <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                      </Button>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                              {(() => {
                                const lineItems = getInvoiceLineItems(inv);
                                if (lineItems.length === 0) return null;
                                return (
                                  <TableRow key={`${inv.id}-items`} className="bg-slate-50/50 hover:bg-slate-50/50">
                                    <TableCell colSpan={6} className="py-2 pl-8 pr-4">
                                      <div className="text-xs font-semibold text-slate-700 mb-1">Line Items ({lineItems.length}):</div>
                                      <div className="rounded-md border border-slate-200 overflow-hidden bg-white">
                                        <Table className="text-xs">
                                          <TableHeader className="bg-slate-100/70">
                                            <TableRow>
                                              <TableHead className="h-7 text-xs font-semibold text-slate-600">Service / Item</TableHead>
                                              <TableHead className="h-7 text-xs font-semibold text-slate-600 text-right">Rate</TableHead>
                                              <TableHead className="h-7 text-xs font-semibold text-slate-600 text-center">Qty</TableHead>
                                              <TableHead className="h-7 text-xs font-semibold text-slate-600 text-right">Amount</TableHead>
                                            </TableRow>
                                          </TableHeader>
                                          <TableBody>
                                            {lineItems.map((item, idx) => (
                                              <TableRow key={idx} className="h-7 border-slate-100">
                                                <TableCell className="py-1 font-medium">{item.service}</TableCell>
                                                <TableCell className="py-1 text-right">${item.rate.toFixed(2)}</TableCell>
                                                <TableCell className="py-1 text-center">{item.qty}</TableCell>
                                                <TableCell className="py-1 text-right font-medium">${item.totalAmount.toFixed(2)}</TableCell>
                                              </TableRow>
                                            ))}
                                          </TableBody>
                                        </Table>
                                      </div>
                                    </TableCell>
                                  </TableRow>
                                );
                              })()}
                            </React.Fragment>
                          );
                        })}
                      </TableBody>
                    </Table>
                    {olderInvoices.length > 0 && !hasActiveInvoiceFilters && (
                      <div className="pt-2 flex justify-center">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowAllInvoices(!showAllInvoices)}
                          className="text-xs font-medium gap-1.5"
                        >
                          <History className="h-3.5 w-3.5" />
                          {showAllInvoices ? 'Show Last 1 Year Only' : `Show Older Invoices (${olderInvoices.length})`}
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-10 text-muted-foreground">
                    {hasActiveInvoiceFilters ? 'No invoices match your active filters.' : 'No invoices found.'}
                  </div>
                )}
              </CardContent>
            </Card>

            {isCreateInvoiceOpen && (
              <CreateInvoiceDialog
                open={isCreateInvoiceOpen}
                onOpenChange={setIsCreateInvoiceOpen}
                company={company}
                onInvoiceCreated={() => {
                  const invoicesRef = collection(firestore, 'companies', company.id, 'invoices');
                  getDocs(query(invoicesRef)).then(snapshot => {
                    const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Invoice));
                    list.sort(compareInvoicesByDateDesc);
                    setInvoices(list);
                  });
                  getDocs(collection(firestore, 'companies', company.id, 'activity'))
                    .then(actSnap => {
                      const activitiesData = actSnap.docs.map(doc => ({ id: doc.id, ...doc.data() } as Activity));
                      setCompany(prev => ({ ...prev, activity: activitiesData }));
                    })
                    .catch(() => { });
                }}
              />
            )}

            {selectedInvoice && (
              <InvoiceDetailsDialog
                isOpen={!!selectedInvoice}
                onOpenChange={(open) => !open && setSelectedInvoice(null)}
                invoice={selectedInvoice}
                companyId={company.id}
                companyName={company.companyName}
                companyAbn={company.abn}
                maapBankAcctNo={company.maapBankAcctNo || (company as any).maap_bank_acct_no || (company as any).maapBankAccountNo}
                companyAddress={company.address || (company as any).customerAddress}
                franchiseeName={company.franchisee || (company as any).franchiseeName}
                onInvoiceDeleted={(deletedId) => {
                  const clean = String(deletedId || '').trim().replace(/^#/, '');
                  setInvoices(prev => prev.filter(inv => {
                    const candidates = [inv.id, inv.documentId, inv.invoiceDocumentID, inv.invoiceInternalID]
                      .map(v => String(v || '').trim().replace(/^#/, ''));
                    return !candidates.includes(clean);
                  }));
                }}
                onInvoiceUpdated={(updatedInv) => {
                  setSelectedInvoice(updatedInv);
                  const targetId = String(updatedInv.id || updatedInv.documentId || updatedInv.invoiceDocumentID || '').trim().replace(/^#/, '');
                  setInvoices(prev => prev.map(inv => {
                    const candidates = [inv.id, inv.documentId, inv.invoiceDocumentID, inv.invoiceInternalID]
                      .map(v => String(v || '').trim().replace(/^#/, ''));
                    return candidates.includes(targetId) ? { ...inv, ...updatedInv } : inv;
                  }));
                }}
              />
            )}

            <Card>
              <CardHeader className="pb-3 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg font-bold">
                    <Package className="w-5 h-5 text-sky-600" />
                    ShipMate Jobs ({shipMateJobs.length})
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Jobs recorded from ShipMate platform for this customer.
                  </p>
                </div>
              </CardHeader>
              <CardContent className="pt-6">
                {loadingShipMateJobs ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <Loader className="w-6 h-6 text-primary animate-spin mb-2" />
                    <p className="text-xs text-muted-foreground">Loading ShipMate jobs...</p>
                  </div>
                ) : shipMateJobs.length > 0 ? (
                  <div className="rounded-xl border overflow-hidden bg-card">
                    <Table>
                      <TableHeader className="bg-muted/50">
                        <TableRow>
                          <TableHead>Job ID</TableHead>
                          <TableHead>Date Created</TableHead>
                          <TableHead>Scheduled Date</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Platform</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {shipMateJobs.map((job) => {
                          const statusLower = (job.status || 'created').toLowerCase();
                          let statusBadgeStyle = "bg-sky-50 text-sky-700 border-sky-200";
                          if (['completed', 'delivered'].includes(statusLower)) {
                            statusBadgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-200";
                          } else if (['cancelled', 'failed'].includes(statusLower)) {
                            statusBadgeStyle = "bg-rose-50 text-rose-700 border-rose-200";
                          } else if (['in-transit', 'scheduled'].includes(statusLower)) {
                            statusBadgeStyle = "bg-amber-50 text-amber-700 border-amber-200";
                          }

                          return (
                            <TableRow key={job.id || job.jobId}>
                              <TableCell className="font-mono font-medium text-xs">
                                <div className="flex items-center gap-1.5">
                                  <span>{job.jobId}</span>
                                  <CopyButton textToCopy={job.jobId} className="h-6 w-6" />
                                </div>
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {safeFormatDate(job.dateCreated, 'MMM d, yyyy')}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {safeFormatDate(job.dateScheduled, 'MMM d, yyyy')}
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline" className={`font-semibold capitalize text-[11px] ${statusBadgeStyle}`}>
                                  {job.status || 'created'}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs">
                                <Badge variant="secondary" className="bg-slate-100 text-slate-700 font-mono text-[10px]">
                                  {job.platform || 'ShipMate'}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                ) : (
                  <div className="text-center py-8 text-xs text-muted-foreground border border-dashed rounded-lg">
                    No ShipMate jobs recorded for this company yet.
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><History className="w-5 h-5 text-muted-foreground" />History</CardTitle></CardHeader>
              <CardContent>
                <Tabs defaultValue="notes">
                  <TabsList>
                    <TabsTrigger value="notes">Notes ({sortedNotes.length})</TabsTrigger>
                    <TabsTrigger value="calls">Calls ({sortedCalls.length})</TabsTrigger>
                    <TabsTrigger value="activity">Activity ({sortedActivities.length})</TabsTrigger>
                    <TabsTrigger value="emails">Emails ({sortedEmails.length})</TabsTrigger>
                  </TabsList>
                  <TabsContent value="notes" className="space-y-4 pt-4">
                    {sortedNotes.map(note => (
                      <div key={note.id} className="text-sm border-l-2 pl-4 py-1 border-primary/40">
                        <p className="whitespace-pre-wrap">{note.content}</p>
                        <p className="text-xs text-muted-foreground mt-1">{safeFormatDate(note.date, 'PPpp')} by {note.author}</p>
                      </div>
                    ))}
                    {sortedNotes.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No notes found.</p>}
                  </TabsContent>
                  <TabsContent value="calls" className="space-y-3 pt-4">
                    {sortedCalls.map(call => (
                      <div key={call.id} className="text-sm border-b pb-3 last:border-b-0 space-y-1">
                        <div className="flex justify-between items-start gap-4">
                          <div>
                            <p className="font-medium text-foreground">{call.notes}</p>
                            <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground mt-0.5">
                              {call.author && <span>By: {call.author}</span>}
                              {call.callId && <span>• {(call.telephonyProvider === 'dialpad' || call.notes?.toLowerCase().includes('dialpad')) ? 'Dialpad' : 'AirCall'} ID: <code className="bg-muted px-1 rounded font-mono text-[10px]">{call.callId}</code></span>}
                              {call.duration && <span>• Duration: {call.duration}</span>}
                            </div>
                          </div>
                          <span className="text-xs text-muted-foreground shrink-0 text-right">
                            {safeFormatDate(call.date, 'PPpp')}
                          </span>
                        </div>
                      </div>
                    ))}
                    {sortedCalls.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No calls found.</p>}
                  </TabsContent>
                  <TabsContent value="activity" className="space-y-2 pt-4">
                    {sortedActivities.map(a => (
                      <div key={a.id} className="text-xs flex justify-between border-b pb-2 last:border-b-0 gap-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-foreground">{a.notes}</span>
                          {a.author && (
                            <span className="text-[11px] text-muted-foreground">Performed by: {a.author}</span>
                          )}
                        </div>
                        <span className="text-muted-foreground shrink-0">{safeFormatDate(a.date, 'PPpp')}</span>
                      </div>
                    ))}
                    {sortedActivities.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No activity found.</p>}
                  </TabsContent>
                  <TabsContent value="emails" className="space-y-4 pt-4">
                    {sortedEmails.map(email => {
                      const isReceived = email.status === 'received';
                      return (
                        <div key={email.id} className="text-sm border-b pb-2 flex justify-between items-start gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-medium text-slate-800 dark:text-slate-100">{email.subject}</p>
                              {isReceived ? (
                                <Badge variant="outline" className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border-emerald-300">
                                  Inbound Reply
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] font-semibold text-blue-700 bg-blue-50 border-blue-200">
                                  Outbound
                                </Badge>
                              )}
                              {(email as any).intent && (
                                <Badge variant="secondary" className="text-[10px] font-medium bg-slate-100 text-slate-700">
                                  {(email as any).intent}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {safeFormatDate(email.sentAt || (email as any).date, 'PPpp')} {isReceived ? `from ${email.sender || 'Lead'}` : `to ${email.recipient}`}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                    {sortedEmails.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No emails sent yet.</p>}
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </main>
      </div>



      <CancelCustomerDialog
        isOpen={isCancelDialogOpen}
        onOpenChange={setIsCancelDialogOpen}
        lead={company}
        mode={cancelMode}
        onSuccess={(updates) => {
          if (updates) {
            setCompany(prev => ({ ...prev, ...updates }));
          }
        }}
      />

      <ReactivateLocalMileDialog
        isOpen={isReactivateLocalMileOpen}
        onOpenChange={setIsReactivateLocalMileOpen}
        lead={company}
        localMileStatus={localMileStatus}
        onSuccess={async () => {
          await fetchLocalMileStatus();
        }}
      />
      <TransferLocalMileDialog
        isOpen={isTransferLocalMileOpen}
        onOpenChange={setIsTransferLocalMileOpen}
        lead={company}
        onSuccess={async () => {
          await fetchLocalMileStatus();
        }}
      />

      <MapModal isOpen={!!selectedAddress} onClose={() => setSelectedAddress(null)} address={selectedAddress || ''} />
      <LogNoteDialog lead={company} onNoteLogged={handleNoteLoggedAndClose} isOpen={isLogNoteOpen} onOpenChange={setIsLogNoteOpen} collectionName="companies" />
      <EditAddressDialog lead={company} isOpen={isAddressDialogOpen} onOpenChange={setIsAddressDialogOpen} onLeadUpdated={(updates) => { setCompany(prev => ({ ...prev, ...updates })); refreshCompanyActivities(); }} userProfile={userProfile} isSuperAdmin={isSuperAdmin} />
      <RequestAddressChangeDialog company={company} isOpen={isReqAddressDialogOpen} onOpenChange={setIsReqAddressDialogOpen} />
      <NotifyUpsellDialog company={company} isOpen={isNotifyUpsellDialogOpen} onOpenChange={setIsNotifyUpsellDialogOpen} />

      <Dialog open={isResetPasswordDialogOpen} onOpenChange={setIsResetPasswordDialogOpen}>
        <DialogContent className="max-w-md p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <Key className="w-5 h-5 text-[#095c7b]" />
              Reset LPO.Plus Password
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 mt-1">
              Set a new password for <strong>{company.contacts?.[0]?.email || company.customerServiceEmail || 'this user'}</strong>. This will update their login password and send a reset notification email.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Account Email (Username)</Label>
              <Input
                value={company.contacts?.[0]?.email || company.customerServiceEmail || ''}
                disabled
                className="bg-slate-100 font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">New Password</Label>
              <Input
                value={resetPasswordInput}
                onChange={(e) => setResetPasswordInput(e.target.value)}
                placeholder="e.g. MailPlus2026!"
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">Default recommended format: <code>MailPlus2026!</code></p>
            </div>
          </div>

          <DialogFooter className="pt-3 border-t flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setIsResetPasswordDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleResetLpoPlusPassword}
              disabled={isResettingLpoPassword || !resetPasswordInput.trim()}
              className="bg-[#095c7b] hover:bg-[#053647] text-white font-bold text-xs"
            >
              {isResettingLpoPassword ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Updating & Emailing...
                </>
              ) : (
                'Reset Password & Send Email'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ManageAdditionalAddressesDialog
        leadId={company.id}
        isCompany={true}
        addressToEdit={additionalAddressToEdit}
        isOpen={isAdditionalAddressDialogOpen}
        onOpenChange={setIsAdditionalAddressDialogOpen}
        onAddressSaved={handleAddressSaved}
      />

      <Dialog open={isOperatorsModalOpen} onOpenChange={setIsOperatorsModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Operators for {franchiseeDetails?.name || company.franchisee || 'Franchisee'}
            </DialogTitle>
            <DialogDescription>
              List of operators linked to this franchisee.
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto py-4">
            {loadingOperators ? (
              <div className="flex flex-col items-center justify-center py-12">
                <Loader className="h-8 w-8 animate-spin text-primary" />
                <p className="mt-2 text-sm text-muted-foreground">Loading operators...</p>
              </div>
            ) : operators.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground text-sm">
                No operators found for this franchisee.
              </div>
            ) : (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Operator ID</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Role/Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {operators.map((op: any) => (
                      <TableRow key={op.internalId || op.id}>
                        <TableCell className="font-mono text-xs">{op.internalId || op.id}</TableCell>
                        <TableCell className="font-medium">
                          {`${op.title || ''} ${op.givenNames || ''} ${op.surname || ''}`.trim() || 'Unnamed'}
                        </TableCell>
                        <TableCell className="text-sm">{op.contactEmail || '-'}</TableCell>
                        <TableCell className="text-sm">{op.contactPhone || '-'}</TableCell>
                        <TableCell className="text-xs">
                          {op.operatorStatus && (
                            <Badge variant="secondary" className="mr-1">
                              {op.operatorStatus}
                            </Badge>
                          )}
                          {op.employment && (
                            <Badge variant="outline">
                              {op.employment}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
          <DialogFooter className="mt-auto pt-4 border-t">
            <Button variant="secondary" onClick={() => setIsOperatorsModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isSuburbsModalOpen} onOpenChange={setIsSuburbsModalOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-primary" />
              Suburb Mappings for {franchiseeDetails?.name || company.franchisee || 'Franchisee'}
            </DialogTitle>
            <DialogDescription>
              View mapped suburbs, post codes, and operators by delivery network.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-hidden py-4 flex flex-col min-h-0">
            <Tabs defaultValue="ausPost" className="flex-1 flex flex-col min-h-0">
              <TabsList className="grid w-full grid-cols-3 mb-4">
                <TabsTrigger value="ausPost">AusPost ({franchiseeDetails?.ausPostSuburbsJson?.length || 0})</TabsTrigger>
                <TabsTrigger value="territory">Territory ({franchiseeDetails?.territoryJson?.length || 0})</TabsTrigger>
                <TabsTrigger value="starTrack">StarTrack ({franchiseeDetails?.starTrackSuburbsJson?.length || 0})</TabsTrigger>
              </TabsList>

              {['ausPost', 'territory', 'starTrack'].map((tabKey) => {
                const jsonField =
                  tabKey === 'ausPost' ? 'ausPostSuburbsJson' :
                    tabKey === 'territory' ? 'territoryJson' :
                      'starTrackSuburbsJson';
                const list = franchiseeDetails?.[jsonField] || [];

                return (
                  <TabsContent key={tabKey} value={tabKey} className="flex-1 overflow-hidden flex flex-col min-h-0">
                    {list.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm py-12">
                        No suburb mappings defined for this network.
                      </div>
                    ) : (
                      <div className="flex-1 overflow-y-auto border rounded-lg">
                        <Table>
                          <TableHeader className="sticky top-0 bg-background z-10">
                            <TableRow>
                              <TableHead>Suburb</TableHead>
                              <TableHead>Post Code</TableHead>
                              <TableHead>State</TableHead>
                              <TableHead>Primary Op</TableHead>
                              <TableHead>Secondary Op</TableHead>
                              <TableHead>Next Day</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {list.map((item: any, idx: number) => (
                              <TableRow key={idx}>
                                <TableCell className="font-semibold">{item.suburbs || item.suburb || '-'}</TableCell>
                                <TableCell>{item.post_code || item.postcode || '-'}</TableCell>
                                <TableCell className="uppercase">{item.state || '-'}</TableCell>
                                <TableCell>
                                  {(() => {
                                    const ops = Array.isArray(item.primary_op)
                                      ? item.primary_op
                                      : item.primary_op ? [item.primary_op] : [];
                                    return ops.map((opId: any) => operatorMap[String(opId)] || opId).join(', ') || '-';
                                  })()}
                                </TableCell>
                                <TableCell>
                                  {(() => {
                                    const sec = item.secondary_op;
                                    if (!sec) return '-';
                                    if (Array.isArray(sec)) {
                                      return sec.map((op: any) => typeof op === 'object' && op !== null ? (op.name || op.franchisee || op.id || JSON.stringify(op)) : (operatorMap[String(op)] || op)).join(', ') || '-';
                                    }
                                    if (typeof sec === 'object') {
                                      return (sec as any).name || (sec as any).franchisee || JSON.stringify(sec);
                                    }
                                    return operatorMap[String(sec)] || String(sec);
                                  })()}
                                </TableCell>
                                <TableCell>{item.next_day ? 'Yes' : 'No'}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </TabsContent>
                );
              })}
            </Tabs>
          </div>

          <DialogFooter className="mt-auto pt-4 border-t">
            <Button variant="secondary" onClick={() => setIsSuburbsModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <OrganiseOnboardingDialog
        open={isOnboardingDialogOpen}
        onOpenChange={setIsOnboardingDialogOpen}
        lead={company}
        onSuccess={() => {
          if (company?.id) {
            getOnboardingRequestByLeadId(company.id).then(req => setExistingOnboardingRequest(req));
          }
        }}
      />

      <Dialog open={isFranchiseeLookupOpen} onOpenChange={setIsFranchiseeLookupOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="h-5 w-5 text-primary" />
              Territory Franchisee Lookup
            </DialogTitle>
            <DialogDescription>
              Automated territory lookup based on company site address ({company.address?.city || 'No City'}, {company.address?.state || 'No State'} {company.address?.zip || 'No Zip'}).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {isLookingUpFranchisee ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="h-6 w-6 animate-spin text-primary" />
                <span className="ml-2 text-sm text-muted-foreground">Matching territory...</span>
              </div>
            ) : (
              <>
                {franchiseeMatches.length > 0 && !showAllFranchiseesInLookup && (
                  <div className="space-y-3">
                    <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Matched Territory Franchisee(s)
                    </Label>
                    <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                      {franchiseeMatches.map((f: any) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between p-3 border rounded-lg hover:border-primary/50 hover:bg-muted/50 cursor-pointer transition-colors"
                          onClick={() => handleFranchiseeSelection(f)}
                        >
                          <div>
                            <div className="font-semibold text-sm">{f.name}</div>
                            <div className="text-xs text-muted-foreground">ID: {f.internalId || f.id} • {f.mainContact || 'No contact'}</div>
                          </div>
                          <Button size="sm" variant="secondary">Select</Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {franchiseeMatches.length === 0 && !showAllFranchiseesInLookup && (
                  <div className="text-center py-6 border rounded-lg bg-muted/20 space-y-2">
                    <p className="text-sm font-medium text-destructive">No exact territory match found</p>
                    <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                      No franchisee territory matched postcode {company.address?.zip || 'N/A'}. You can browse all franchisees below.
                    </p>
                  </div>
                )}

                <div className="pt-2 border-t flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full text-xs"
                    onClick={async () => {
                      if (!showAllFranchiseesInLookup) {
                        setShowAllFranchiseesInLookup(true);
                        if (franchiseeMatches.length === 0) {
                          const snap = await getDocs(collection(firestore, 'franchisees'));
                          setFranchiseeMatches(snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)));
                        }
                      } else {
                        setShowAllFranchiseesInLookup(false);
                      }
                    }}
                  >
                    {showAllFranchiseesInLookup ? 'Show Matched Territory Only' : 'Search / Select From All Franchisees'}
                  </Button>

                  {showAllFranchiseesInLookup && (
                    <div className="space-y-3 pt-2">
                      <Input
                        placeholder="Search franchisee by name or ID..."
                        value={lookupSearchQuery}
                        onChange={(e) => setLookupSearchQuery(e.target.value)}
                        className="h-8 text-xs"
                      />
                      <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                        {franchiseeMatches
                          .filter(f => !lookupSearchQuery || f.name?.toLowerCase().includes(lookupSearchQuery.toLowerCase()) || String(f.internalId || f.id).includes(lookupSearchQuery))
                          .map((f: any) => (
                            <div
                              key={f.id}
                              className="flex items-center justify-between p-2.5 border rounded-lg hover:border-primary/50 hover:bg-muted/50 cursor-pointer transition-colors text-xs"
                              onClick={() => handleFranchiseeSelection(f)}
                            >
                              <div>
                                <div className="font-semibold">{f.name}</div>
                                <div className="text-[11px] text-muted-foreground">ID: {f.internalId || f.id}</div>
                              </div>
                              <Button size="sm" variant="ghost" className="h-7 text-xs">Assign</Button>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsFranchiseeLookupOpen(false)}>Cancel</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DialerInsightsDialog
        open={dialerInsightsOpen}
        onOpenChange={setDialerInsightsOpen}
        data={pendingDialData}
        onConfirmDial={() => {
          if (pendingDialData) {
            executeCall(pendingDialData.phoneNumber || '');
          }
        }}
      />

      {activeCsRequest && (
        <ActiveServiceChangeDialog
          open={isActiveCsDialogOpen}
          onOpenChange={setIsActiveCsDialogOpen}
          request={activeCsRequest}
          leadId={company.id}
          companyName={company.companyName}
          userDisplayName={userProfile?.displayName || userProfile?.email || 'Staff User'}
          onRequestCancelled={() => {
            setActiveCsRequest(null);
            setCompany(prev => ({
              ...prev,
              serviceChangeRequested: false,
              customerStatus: prev.customerStatus === 'Service Change Requested' ? 'Signed' : prev.customerStatus,
              status: (prev.status as string) === 'Service Change Requested' ? ('Signed' as any) : prev.status,
            }));
          }}
          onRequestUpdated={(updatedReq) => {
            setActiveCsRequest(updatedReq);
          }}
        />
      )}
      <RtaShipMateStatusDialog
        open={rtaStatusModalMode !== null}
        onOpenChange={(open) => {
          if (!open) setRtaStatusModalMode(null);
        }}
        mode={rtaStatusModalMode || 'deactivate'}
        companyId={company.id}
        companyName={company.companyName}
        nsId={company.id}
        triggeredBy={userProfile?.displayName || userProfile?.name || userProfile?.email || 'Staff User'}
        requestOnly={!canManageRtaCustomerStatus(userProfile, isSuperAdmin)}
        requesterInfo={{
          uid: user?.uid || userProfile?.uid,
          name: userProfile?.displayName || userProfile?.name || user?.displayName || userProfile?.email || 'Staff User',
          email: user?.email || userProfile?.email,
          role: String(userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''),
        }}
        onSuccess={(nowDeactivated) => {
          setIsRtaDeactivated(nowDeactivated);
          setCompany((prev) => ({
            ...prev,
            mailplusCustomerDeactivated: nowDeactivated,
          } as any));
        }}
      />
      <RequestCompanyIdentityChangeDialog
        company={company}
        isOpen={isRequestIdentityChangeOpen}
        onOpenChange={setIsRequestIdentityChangeOpen}
        initialFocus={requestIdentityChangeFocus}
      />
    </>
  )
}
