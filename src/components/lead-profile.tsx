'use client'

import React from 'react'
import { usePermissions } from '@/hooks/use-permissions'
import { CopyButton } from '@/components/ui/copy-button'
import { DialerInsightsDialog, DialerInsightsData } from '@/components/dialer-insights-dialog'
import { ReassignCallDialog, type ReassignCallTarget } from '@/components/reassign-call-dialog'
import { canManageCallLink } from '@/lib/telephony'
import { replaceTemplatePlaceholders, extractUserMobile, extractUserName, extractUserAircallNumber } from '@/lib/template-replacer'
import { getAustralianTimezoneFromAddress } from '@/lib/australian-timezones'

import { usePathname, useRouter } from 'next/navigation'
import { SpecialCustomerBanner } from '@/components/special-customer-banner'
import { isSpecialCustomer, resolveSpecialCustomerInfo, getSpecialCustomerPrefix } from '@/lib/special-customer-utils'
import { extractCancellationAttachments, getScheduledCancellationFinishInfo, isScheduledCancellationActive } from '@/lib/scheduled-cancellation-helper'
import { RetentionHistoryCard } from '@/components/customer-success/retention-history-card'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Legend } from 'recharts'
import Link from 'next/link'
import {
  ArrowLeft,
  Building,
  Building2,
  Calendar as CalendarIcon,
  CalendarCheck,
  Clipboard,
  Edit,
  Link as LinkIcon,
  PhoneCall,
  ListTodo,
  Route,
  History,
  XCircle,
  Move,
  Sparkles,
  Users,
  PlusCircle,
  ClipboardEdit,
  Trash2,
  Paperclip,
  Plus,
  CheckSquare,
  Star,
  Info,
  TrendingUp,
  Briefcase,
  Layers,
  HelpCircle,
  Calendar,
  Mail,
  Phone,
  Search,
  SkipForward,
  MapPin,
  Inbox,
  Key,
  Hash,
  Tag,
  Globe,
  User,
  MoreHorizontal,
  Activity as ActivityIcon,
  RefreshCw,
  MessageSquare,
  ListFilter,
  Package,
  AlertCircle,
  AlertTriangle,
  Check,
  UserCheck,
  Clock,
  CheckCircle2,
  ExternalLink,
  ArrowUpRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  X,
  FileText,
  Loader2,
  ArrowRight,
  ArrowRightLeft,
  Share2,
  Shield,
  Wrench,
  ShieldCheck,
  ShieldOff,
  Download,
  Upload,
  FileAudio,
  FileX,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  GitMerge,
  Zap,
  Bell,
  Megaphone,
  Store,
  ShoppingBag,
  Receipt,
  Headphones,
  ShieldAlert,
  Flame,
  Percent,
  RotateCcw,
  Lock as LockIcon,
  Video,
} from 'lucide-react'
import { rekeyLeadToNetSuite } from '@/services/rekey-lead'
import { OrganiseOnboardingDialog } from '@/components/customer-success/organise-onboarding-dialog'
import { ActiveServiceChangeDialog } from '@/components/customer-success/active-service-change-dialog'
import { encryptLeadId } from '@/lib/localmile-security'
import { isLeadActionableForUser, canReassignLead, canChangeBucket, isSaleDealsVisible, isAccountManagerUser, canFranchiseeAccessLead, canChangeFranchisee, isSignedCustomer, isLostCustomerOrLead, isSignedOrWonCompany, isFranchiseeRole, isAccountOrSalesManager, isDialerRole, isOutboundLead, canManageCompanyInvoicingRules, canAccessDebtManagement, canAccessAccountingAndFinance, canEditSignedCustomerAddress, canEditOrDeleteSignedCustomerContacts, canEditSignedCustomerIdentity, getContactPortalAccess, canManageRtaCustomerStatus, isMarketingSpecialistRole } from '@/lib/lead-permissions'
import { isEligibleCustomerForBillingMonth, resolveCompanyCancellationYmd } from '@/lib/service-period-proration'
import { AccessDenied } from '@/components/access-denied'
import { checkHasAmpo, checkHasAmStreet, checkHasSofAddress, checkHasStreetAddress, isLpoEntity } from '@/lib/standing-order'
import { Pencil } from 'lucide-react'
import { EditTaskDialog } from '@/components/edit-task-dialog'
import { TaskSnoozePopover, isTaskSnoozed } from '@/components/task-snooze-popover'
import { setHours, setMinutes } from 'date-fns'
import { RequestAssignmentDialog } from '@/components/request-assignment-dialog'
import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import type { Lead, Contact, Activity, Note, Transcript, Task, DiscoveryData, Appointment, Address, LeadStatus, VisitNote, CompanyInsight, UserProfile, Invoice } from '@/lib/types'
import { prospectWebsiteTool } from '@/ai/flows/prospect-website-tool'
import { generateNextBestAction } from '@/ai/flows/next-best-action'
import { gatherCompanyInsights } from '@/ai/flows/gather-company-insights'
import { initiateOutboundCall, resolveUserTelephonyProvider, buildInitiatedCallActivity } from '@/lib/telephony'
import { MobileCallQrButton } from '@/components/telephony/mobile-call-qr-button'
import { logActivity, updateLeadAvatar, updateLeadStatus, updateLeadDialerRep, getLeadFromFirebase, addTaskToLead, updateTaskInLead, snoozeTaskInLead, clearTaskSnoozeInLead, updateTaskCompletion, deleteTaskFromLead, updateLeadDiscoveryData, logCallActivity, deleteLead, getLastNote, getLastActivity, updateLeadFieldSales, updateLeadDetails, updateLeadServices, updateContactInLead, updateLeadNextBestAction, deleteContactFromLead, getScfRecords, updateScfStatus, updateScfPdfUrl, logBucketChange, addCompanyInsight, getAllUsers, setupMultiFranchiseeArchitecture, getSiblingLeads, ensureLeadFranchiseeId, deleteAdditionalAddress, updateNoteActivity, mergeMultipleLeads, dismissDuplicateWarning, getOperatorsForFranchisee, getCompanyFromFirebase, getServices, isLostLeadStatus, getPendingItemsForLead, resolvePendingItemsForLead, getAllFranchisees, safeGetStatus } from '@/services/firebase'
import { ResolvePendingItemsModal, type AppointmentResolution, type TaskResolution } from '@/components/resolve-pending-items-modal'
import { evaluateDuplicateScore, extractCoreBrandName, normalizeCompanyName } from '@/lib/duplicate-detector'
import { isMultiSiteBucket, MULTISITE_ACCOUNT_MANAGER_UID } from '@/lib/constants'
import { MultisiteEmailDialog } from './multisite-email-dialog'
import { Button } from '@/components/ui/button'
import { UnifiedIntelligenceHub, FindDecisionMakersDialog } from '@/components/leads/agent-reach-intelligence'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox'
import { MultiSiteManager } from './multi-site-manager'
import { LeadProducts } from './lead-products'
import { VisualIframeEditor } from '@/components/ui/visual-iframe-editor'
import { EditLeadForm } from '@/components/edit-lead-form'
import { Loader } from '@/components/ui/loader'
import { LeadNurtureCard } from '@/components/marketing/lead-nurture-card'
import { getCallTranscriptByCallId } from '@/ai/flows/get-call-transcript-flow'
import { TranscriptViewer } from '@/components/transcript-viewer'
import { MapModal } from '@/components/map-modal'
import { useAuth } from '@/hooks/use-auth'
import { useDialingSession } from '@/hooks/use-dialing-session'
import { doc, getDoc, collection, getDocs, query, where, onSnapshot, updateDoc, setDoc, limit, addDoc, serverTimestamp } from 'firebase/firestore'
import { auth, firestore, storage } from '@/lib/firebase'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { PostCallOutcomeDialog } from './post-call-outcome-dialog'
import { LossReasonPicker } from './loss-reason-picker'
import { CancelCustomerDialog } from '@/components/cancel-customer-dialog'
import { LogEnquiryDialog } from '@/components/accounts-enquiries/log-enquiry-dialog'
import { isContactEmpty } from '@/lib/contact-utils'
import { NotifyUpsellDialog } from '@/components/notify-upsell-dialog'
import { CallAttemptBadge } from './call-attempt-badge'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import type { ResolvedMonthlyFuelSurcharge } from '@/lib/fuel-surcharge-history'
import { Checkbox } from './ui/checkbox'
import { Switch } from './ui/switch'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Calendar as CalendarPicker } from './ui/calendar'
import { format, isValid } from 'date-fns'
import { DiscoveryQuestionsDialog } from './discovery-questions-form'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { cn, formatInTimezone, parseDateString, safeFormatDate, validateABN, getLeadDisplayDateValue, getLeadDisplayDateLabel, isScfAcceptedForLead, getInvoiceLineItems } from '@/lib/utils'
import { getMergedCancellationHierarchy, autoMapLostOutcome, getCancellationTypeInfo } from '@/lib/cancellation-reasons-mapper'
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite'
import { DiscoveryRadarChart } from './discovery-radar-chart'
import { ScrollArea } from './ui/scroll-area'
import { ScheduleAppointmentDialog } from './schedule-appointment-dialog';
import { LogNoteDialog } from './log-note-dialog'
import { EditNoteDialog } from './edit-note-dialog'
import { Badge } from '@/components/ui/badge'
import { AddContactForm } from './add-contact-form'
import { EditContactForm } from './edit-contact-form'
import { EmailVerificationBadge } from '@/components/ui/email-verification-badge'
import { verifyEmailsClient } from '@/lib/verify-email-client'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from '@/components/ui/select'
import { CreateInvoiceDialog } from '@/components/create-invoice-dialog'
import { InvoiceDetailsDialog } from '@/components/invoice-details-dialog'
import { canCreateInvoiceFromCompanyProfile, deduplicateCompanyServices, areSameServiceItem } from '@/lib/invoice-services-catalog'
import { ManualScfUploadDialog } from '@/components/manual-scf-upload-dialog'
import { MissingScfDialog } from '@/components/missing-scf-dialog'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuPortal,
} from '@/components/ui/dropdown-menu'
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
import { ServiceSelectionDialog } from './service-selection-dialog'
import { isMailPlusHeadOfficePhone, MAILPLUS_HEAD_OFFICE_PHONE_ERROR } from '@/lib/phone-utils'
import { ReprocessNetSuite1900Dialog } from './reprocess-netsuite-1900-dialog'
import { ReprocessNetSuiteCancellationDialog } from './reprocess-netsuite-cancellation-dialog'
import { ManageServicesDialog } from './manage-services-dialog'
import { CustomerRunScheduleCard } from '@/components/operations/customer-run-schedule-card'
import { LocalMileAccessDialog } from './localmile-access-dialog'
import { LocalMileStatusBadge } from './localmile-status-badge'
import { ReactivateLocalMileDialog } from './reactivate-localmile-dialog'
import { DeactivateLocalMileDialog } from './deactivate-localmile-dialog'
import { TransferLocalMileDialog } from './transfer-localmile-dialog'
import type { LocalMileCompanyStatusResponse } from '@/services/localmile-company-service'
import { ShipMateAccessDialog } from './shipmate-access-dialog'
import { RtaShipMateStatusDialog } from '@/components/rta-shipmate-status-dialog'
import { Power, PowerOff } from 'lucide-react'
import { EditPostalAddressDialog } from './edit-postal-address-dialog'
import { EditAddressDialog } from './edit-address-dialog'
import { EmailAleynaDialog, type AleynaRequestType, type LeadEditSection } from './email-aleyna-dialog'
import { RequestCompanyProfileChangeDialog, type ProfileChangeSection } from './request-company-profile-change-dialog'
import { RequestCompanyIdentityChangeDialog, type IdentityChangeFocus } from './request-company-identity-change-dialog'
import { SofDialog } from './standing-order-form'
import { ManualSofUploadDialog } from './manual-sof-upload-dialog'
import { ManageAdditionalAddressesDialog } from './manage-additional-addresses-dialog'
import { ClosestAusPostBanner } from './closest-auspost-banner'
import { TerritoryCoverageBanner } from './territory-coverage-banner'
import { TaggedAddress } from '@/lib/types'
import { Alert, AlertTitle, AlertDescription } from './ui/alert'
import { initiateLocalMileTrial, initiateMPProductsTrial, resendLocalMileEmail, recreateLocalMileCode } from '@/services/netsuite-localmile-proxy'
import { recreditLocalMileTrial } from '@/services/localmile-recredit-action'
import { checkLpoHierarchyNetSuiteSync, syncLpoHierarchyWithNetSuite } from '@/services/firebase'
import { SmsDialog } from '@/components/sms-dialog'
import { AddToMarketingListDialog } from './leads-client'
import { MoveToNurtureDialog } from '@/components/marketing/move-to-nurture-dialog'
import { ManageCancellationDialog, type ManageCancellationMode } from '@/components/customer-success/manage-cancellation-dialog'
import { canAssignToAm } from '@/lib/leave-utils'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

interface LeadProfileProps {
  initialLead: Lead;
}

function cleanCallNotes(notes: string): string {
  if (!notes) return '';
  let cleaned = notes.replace(/Recording:\s*https?:\/\/\S+/gi, '');
  cleaned = cleaned.replace(/https?:\/\/production-pdx-[^?\s]+\S*/gi, '');
  cleaned = cleaned.replace(/Aircall call:\s*/gi, '');
  return cleaned.trim().replace(/\n\s*\n/g, '\n');
}

function extractUrlQueryParam(urlStr?: string, paramName?: string): string | null {
  if (!urlStr || !paramName) return null;
  try {
    const parsed = new URL(urlStr.startsWith('http') ? urlStr : `https://${urlStr}`);
    return parsed.searchParams.get(paramName) || null;
  } catch {
    return null;
  }
}

const formatAddressString = (address?: Address) => {
  if (!address) return 'N/A';
  const parts = [];
  if (address.address1 !== null && address.address1 !== undefined && address.address1 !== 'undefined' && address.address1.trim() !== '') {
    parts.push(address.address1);
  }
  parts.push(address.street, address.city, address.state, address.zip, address.country);
  return parts.filter(Boolean).join(', ');
}

const parseLocationFromAddress = (address?: string, state?: string) => {
  return getAustralianTimezoneFromAddress(address, state);
};

const getLocalTimeDetails = (zone: string) => {
  try {
    const now = new Date();

    const timeOptions: Intl.DateTimeFormatOptions = {
      timeZone: zone,
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    };

    const dayOptions: Intl.DateTimeFormatOptions = {
      timeZone: zone,
      weekday: 'short'
    };

    const timeStr = now.toLocaleTimeString('en-AU', timeOptions).toLowerCase();
    const dayStr = now.toLocaleDateString('en-AU', dayOptions);

    const formatter = new Intl.DateTimeFormat('en-AU', {
      timeZone: zone,
      timeZoneName: 'short'
    });
    const parts = formatter.formatToParts(now);
    const tzPart = parts.find(p => p.type === 'timeZoneName');
    const tzAbbr = tzPart ? tzPart.value : '';

    const locDateStr = now.toLocaleString('en-US', { timeZone: zone });
    const sysDateStr = now.toLocaleString('en-US');
    const locDate = new Date(locDateStr);
    const sysDate = new Date(sysDateStr);
    const diffMs = locDate.getTime() - sysDate.getTime();
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));

    const targetHour = locDate.getHours();
    const targetDay = locDate.getDay();
    const isOpen = targetDay >= 1 && targetDay <= 5 && targetHour >= 8 && targetHour < 17;

    return {
      timeStr,
      dayStr,
      tzAbbr,
      diffHours,
      isOpen
    };
  } catch (error) {
    console.error("Error calculating local time details:", error);
    return {
      timeStr: '',
      dayStr: '',
      tzAbbr: '',
      diffHours: 0,
      isOpen: false
    };
  }
};

export function LeadProfile({ initialLead }: LeadProfileProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { canView } = usePermissions();
  const canBtn = (btnId: string) => canView(btnId);
  const [currentFuelSurchargeRate, setCurrentFuelSurchargeRate] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/surcharges')
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (!cancelled && data) {
          const rate = data.latest?.rate ?? data.resolvedRate;
          if (typeof rate === 'number' && !isNaN(rate)) {
            setCurrentFuelSurchargeRate(rate);
          }
        }
      })
      .catch(() => { });
    return () => { cancelled = true; };
  }, []);
  const pathname = usePathname() || '';
  const isCompanyProfile = pathname.startsWith('/companies/');
  const isFranchiseeUser = isFranchiseeRole(userProfile);
  const isFranchiseeCompanyProfileLocked = isFranchiseeUser && (isCompanyProfile || isSignedCustomer(initialLead));
  const [isRequestProfileChangeOpen, setIsRequestProfileChangeOpen] = useState(false);
  const [requestProfileChangeSection, setRequestProfileChangeSection] = useState<ProfileChangeSection | undefined>(undefined);
  const [isRequestIdentityChangeOpen, setIsRequestIdentityChangeOpen] = useState(false);
  const [requestIdentityChangeFocus, setRequestIdentityChangeFocus] = useState<IdentityChangeFocus>('both');
  const [aleynaEditSections, setAleynaEditSections] = useState<LeadEditSection[] | undefined>(undefined);
  const openRequestProfileChange = (section?: ProfileChangeSection) => {
    setRequestProfileChangeSection(section);
    setIsRequestProfileChangeOpen(true);
  };
  const openRequestIdentityChange = (focus: IdentityChangeFocus = 'both') => {
    setRequestIdentityChangeFocus(focus);
    setIsRequestIdentityChangeOpen(true);
  };
  const openEmailAleyna = (type: AleynaRequestType, sections?: LeadEditSection[]) => {
    setAleynaRequestType(type);
    setAleynaEditSections(sections);
    setIsEmailAleynaOpen(true);
  };
  const [lead, setLead] = useState<Lead>(initialLead);
  const [isEditingAbn, setIsEditingAbn] = useState(false);
  const [abnValue, setAbnValue] = useState(initialLead.abn || '');
  const [isSavingAbn, setIsSavingAbn] = useState(false);

  const [isEditingCustomerPhone, setIsEditingCustomerPhone] = useState(false);
  const [customerPhoneValue, setCustomerPhoneValue] = useState(initialLead.customerPhone || '');
  const [isSavingCustomerPhone, setIsSavingCustomerPhone] = useState(false);

  const [isEditingServiceEmail, setIsEditingServiceEmail] = useState(false);
  const [serviceEmailValue, setServiceEmailValue] = useState(initialLead.customerServiceEmail || '');
  const [isSavingServiceEmail, setIsSavingServiceEmail] = useState(false);

  const [isEditingAccountsEmail, setIsEditingAccountsEmail] = useState(false);
  const [accountsEmailValue, setAccountsEmailValue] = useState(initialLead.customerEmail || '');
  const [isSavingAccountsEmail, setIsSavingAccountsEmail] = useState(false);

  const [isEditingAccountsPhone, setIsEditingAccountsPhone] = useState(false);
  const [accountsPhoneValue, setAccountsPhoneValue] = useState(initialLead.accountsPhone || '');
  const [isSavingAccountsPhone, setIsSavingAccountsPhone] = useState(false);

  const [isEditingWebsite, setIsEditingWebsite] = useState(false);
  const [websiteValue, setWebsiteValue] = useState(initialLead.websiteUrl || (initialLead as any).website || '');
  const [quickWebsiteInput, setQuickWebsiteInput] = useState(initialLead.websiteUrl || (initialLead as any).website || '');
  const [isSavingWebsite, setIsSavingWebsite] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  const [duplicateLeads, setDuplicateLeads] = useState<Lead[]>([]);
  const [customerMatches, setCustomerMatches] = useState<any[]>([]);
  const [isDismissed, setIsDismissed] = useState<boolean>(Boolean(initialLead?.ignoreDuplicateWarning));
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);
  const [isMergeDialogOpen, setIsMergeDialogOpen] = useState(false);
  const [isOnboardingDialogOpen, setIsOnboardingDialogOpen] = useState(false);
  const [activeCsRequest, setActiveCsRequest] = useState<any | null>(null);
  const [activeCancellationRequest, setActiveCancellationRequest] = useState<any | null>(null);
  const [processedCancellationRecord, setProcessedCancellationRecord] = useState<any | null>(null);
  const [savedCancellationHistory, setSavedCancellationHistory] = useState<any[]>([]);
  const [isWithdrawingCancelReq, setIsWithdrawingCancelReq] = useState(false);
  const [isActiveCsDialogOpen, setIsActiveCsDialogOpen] = useState(false);

  useEffect(() => {
    if (!lead?.id) return;
    let isMounted = true;
    const fetchActiveCs = async () => {
      try {
        const res = await fetch(`/api/cs-requests?leadId=${encodeURIComponent(lead.id)}&prospectPlusId=${encodeURIComponent(lead.prospectPlusId || '')}`);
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
        console.warn('[LeadProfile] Could not fetch active CS request:', e);
      }
    };
    fetchActiveCs();
    return () => { isMounted = false; };
  }, [lead?.id, lead?.prospectPlusId, lead?.serviceChangeRequested, lead?.cancellationRequested]);

  const handleDismissDuplicate = async () => {
    setIsDismissed(true);
    setDuplicateLeads([]);
    setCustomerMatches([]);
    setLead(prev => ({ ...prev, ignoreDuplicateWarning: true }));
    try {
      await dismissDuplicateWarning(lead.id);
      toast({ title: "Dismissed", description: "Duplicate warning dismissed for this record." });
    } catch (err) {
      console.error("Failed to dismiss duplicate warning:", err);
      toast({ variant: "destructive", title: "Error", description: "Failed to dismiss duplicate warning." });
    }
  };
  const [subAppointments, setSubAppointments] = useState<any[]>([]);
  const [fetchingTranscriptId, setFetchingTranscriptId] = useState<string | null>(null);
  const [selectedTranscript, setSelectedTranscript] = useState<Transcript | null>(null);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const [reassignCallTarget, setReassignCallTarget] = useState<ReassignCallTarget | null>(null);
  const [localMileJobs, setLocalMileJobs] = useState<any[]>([]);
  const [shipMateJobs, setShipMateJobs] = useState<any[]>([]);
  const [loadingShipMateJobs, setLoadingShipMateJobs] = useState<boolean>(true);
  const [selectedShipMateJob, setSelectedShipMateJob] = useState<any | null>(null);
  const [shipMateSearchQuery, setShipMateSearchQuery] = useState<string>('');
  const [shipMateStatusFilter, setShipMateStatusFilter] = useState<string>('all');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'notes' | 'calls' | 'activity' | 'emails' | 'bucket'>('all');
  const [fuelHistoryTimeline, setFuelHistoryTimeline] = useState<ResolvedMonthlyFuelSurcharge[]>([]);
  const [fuelHistoryLoading, setFuelHistoryLoading] = useState<boolean>(false);
  const [fuelHistoryError, setFuelHistoryError] = useState<string | null>(null);

  const loadFuelSurchargeHistory = useCallback(async () => {
    if (!lead?.id || !user) return;
    setFuelHistoryLoading(true);
    setFuelHistoryError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/companies/${lead.id}/fuel-surcharge-history`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load fuel surcharge history');
      }
      setFuelHistoryTimeline(data.timeline || []);
    } catch (err: any) {
      setFuelHistoryError(err?.message || 'Unable to load fuel surcharge history');
    } finally {
      setFuelHistoryLoading(false);
    }
  }, [lead?.id, user]);

  useEffect(() => {
    loadFuelSurchargeHistory();
  }, [loadFuelSurchargeHistory]);
  const [isRecreditingId, setIsRecreditingId] = useState<string | null>(null);
  const [isPushingLpoPlus, setIsPushingLpoPlus] = useState(false);
  const [pendingItemsModalOpen, setPendingItemsModalOpen] = useState(false);
  const [pendingAppts, setPendingAppts] = useState<any[]>([]);
  const [pendingTasks, setPendingTasks] = useState<any[]>([]);
  const [pendingLostStatus, setPendingLostStatus] = useState<string>('Lost');
  const [pendingStatusCallback, setPendingStatusCallback] = useState<(() => Promise<void>) | null>(null);

  // Cancellation & Loss Details State
  const [cancellationThemes, setCancellationThemes] = useState<any[]>([]);
  const [isEditingLossReason, setIsEditingLossReason] = useState(false);
  const [isManageCancellationOpen, setIsManageCancellationOpen] = useState(false);
  const [manageCancellationMode, setManageCancellationMode] = useState<ManageCancellationMode>('edit_date');
  const [editThemeId, setEditThemeId] = useState('');
  const [editWhyId, setEditWhyId] = useState('');
  const [editReasonId, setEditReasonId] = useState('');
  const [isSavingLossReason, setIsSavingLossReason] = useState(false);
  const [isEnrichingLead, setIsEnrichingLead] = useState(false);

  // Pricing Notes State
  const [pricingNotesInput, setPricingNotesInput] = useState<string>(initialLead?.pricingNotes || '');
  const [isEditingPricingNotes, setIsEditingPricingNotes] = useState<boolean>(false);
  const [isSavingPricingNotes, setIsSavingPricingNotes] = useState<boolean>(false);

  useEffect(() => {
    if (lead?.pricingNotes !== undefined) {
      setPricingNotesInput(lead.pricingNotes || '');
    }
  }, [lead?.pricingNotes]);

  const handleSavePricingNotes = async () => {
    if (!lead?.id) return;
    setIsSavingPricingNotes(true);
    try {
      const trimmedNotes = pricingNotesInput.trim();
      const targetCollection = isCompanyProfile ? 'companies' : 'leads';

      const docRef = doc(firestore, targetCollection, lead.id);
      await setDoc(docRef, { pricingNotes: trimmedNotes }, { merge: true });

      try {
        const counterpartCollection = isCompanyProfile ? 'leads' : 'companies';
        const counterpartRef = doc(firestore, counterpartCollection, lead.id);
        const counterpartSnap = await getDoc(counterpartRef);
        if (counterpartSnap.exists()) {
          await updateDoc(counterpartRef, { pricingNotes: trimmedNotes });
        }
      } catch (e) {
        console.warn('Counterpart collection sync warning:', e);
      }

      await logActivity(
        lead.id,
        {
          type: 'Update',
          notes: trimmedNotes
            ? `Pricing notes updated: "${trimmedNotes.length > 60 ? trimmedNotes.slice(0, 60) + '...' : trimmedNotes}"`
            : 'Pricing notes cleared.',
          author: userProfile?.displayName || userProfile?.email || 'User',
        },
        targetCollection
      );

      setLead(prev => ({ ...prev, pricingNotes: trimmedNotes }));
      setIsEditingPricingNotes(false);
      toast({
        title: 'Pricing Notes Saved',
        description: 'Pricing notes have been saved successfully.',
      });
    } catch (error: any) {
      console.error('Error saving pricing notes:', error);
      toast({
        variant: 'destructive',
        title: 'Error Saving Pricing Notes',
        description: error.message || 'Could not save pricing notes.',
      });
    } finally {
      setIsSavingPricingNotes(false);
    }
  };

  useEffect(() => {
    const fetchThemes = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'cancellationThemes'));
        if (!snap.empty) {
          setCancellationThemes(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        }
      } catch (e) {
        console.warn('[LeadProfile] Could not fetch cancellationThemes:', e);
      }
    };
    fetchThemes();
  }, []);

  const resolvedCancellation = useMemo(() => {
    if (!lead) return null;

    const isLostStatus =
      lead.status === 'Lost' ||
      lead.customerStatus === 'Lost' ||
      lead.status === 'Lost Customer' ||
      lead.customerStatus === 'Lost Customer' ||
      lead.status?.toLowerCase().includes('lost') ||
      lead.customerStatus?.toLowerCase().includes('lost') ||
      isLostLeadStatus(lead.status) ||
      isLostLeadStatus(lead.customerStatus);

    const procReq = processedCancellationRecord || {};
    const sched = (lead as any).scheduledCancellation || {};
    const isScheduled = !isLostStatus && isScheduledCancellationActive(lead, processedCancellationRecord);

    const activeHierarchy = getMergedCancellationHierarchy(cancellationThemes);
    const autoMatch = isLostStatus
      ? autoMapLostOutcome(lead.statusReason || lead.status || lead.customerStatus || '')
      : null;

    // 1. Theme
    let themeName = lead.cancellationTheme || sched.cancellationTheme || procReq.cancellationTheme || '';
    const resolvedThemeId = lead.cancellationThemeId || sched.cancellationThemeId || procReq.cancellationThemeId || '';
    if (!themeName && resolvedThemeId) {
      const foundTheme = activeHierarchy.find((t: any) => String(t.id) === String(resolvedThemeId));
      if (foundTheme) themeName = foundTheme.name;
    }
    if (!themeName && autoMatch) {
      themeName = autoMatch.themeName;
    }

    // 2. Category / Why
    let categoryName = lead.cancellationCategory || sched.cancellationCategory || procReq.cancellationWhy || procReq.cancellationCategory || '';
    const resolvedWhyId = lead.cancellationWhyId || sched.cancellationWhyId || procReq.cancellationWhyId || '';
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
    let reasonName = lead.cancellationReason || sched.cancellationReason || procReq.cancellationReason || '';
    const resolvedReasonId = lead.cancellationReasonId || sched.cancellationReasonId || procReq.cancellationReasonId || '';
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
    if (!reasonName && isLostStatus && lead.statusReason) {
      reasonName = lead.statusReason;
    }

    const hasSpecificDetails = Boolean(
      lead.cancellationTheme ||
      lead.cancellationCategory ||
      lead.cancellationReason ||
      lead.cancellationThemeId ||
      lead.cancellationWhyId ||
      lead.cancellationReasonId ||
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
      lead.cancellationdate ||
      (lead as any).cancellationDate ||
      procReq.trueServiceCancellationDate ||
      procReq.cancellationDate ||
      null;
    let processedAt: any =
      procReq.processedAt ||
      procReq.cancelledAt ||
      (lead as any).cancellationProcessedAt ||
      (lead as any).processedAt ||
      (lead as any).cancelledAt ||
      lead.serviceCancelledOnDate ||
      procReq.serviceCancelledOnDate ||
      (lead as any).scheduledCancellation?.processedAt ||
      null;

    let processedBy: string =
      procReq.processedBy ||
      procReq.cancelledBy ||
      (lead as any).cancellationProcessedBy ||
      (lead as any).processedBy ||
      (lead as any).cancelledBy ||
      lead.serviceCancelledBy ||
      procReq.serviceCancelledBy ||
      (lead as any).scheduledCancellation?.processedBy ||
      '';

    if (!processedAt && Array.isArray(lead.activity) && lead.activity.length > 0) {
      const sortedActs = [...lead.activity].sort(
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
        (lead as any).updatedAt ||
        lead.lastProspected ||
        cancellationDateStr ||
        null;
    }

    const typeInfo = getCancellationTypeInfo({
      cancellationReason: reasonName,
      cancellationType: (lead as any).cancellationType || sched.cancellationType || procReq.cancellationType,
      cancelledByFranchisee: (lead as any).cancelledByFranchisee ?? sched.cancelledByFranchisee ?? procReq.cancelledByFranchisee,
      isFranchiseeCancelled: (lead as any).isFranchiseeCancelled ?? sched.isFranchiseeCancelled ?? procReq.isFranchiseeCancelled
    });

    const finishInfo = isScheduled
      ? getScheduledCancellationFinishInfo(cancellationDateStr)
      : null;

    const attachments = extractCancellationAttachments(procReq, sched, lead);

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
      statusReason: lead.statusReason || sched.notes || procReq.notes || lead.cancellationNotes || '',
      typeInfo,
      raw: {
        themeId: resolvedThemeId,
        whyId: resolvedWhyId,
        reasonId: resolvedReasonId
      }
    };
  }, [lead, cancellationThemes, processedCancellationRecord]);

  const pendingCancellationRequest = useMemo(() => {
    if (!lead) return null;
    const isLostStatus =
      lead.status === 'Lost' ||
      lead.customerStatus === 'Lost' ||
      lead.status === 'Lost Customer' ||
      lead.customerStatus === 'Lost Customer' ||
      lead.status?.toLowerCase().includes('lost') ||
      lead.customerStatus?.toLowerCase().includes('lost') ||
      isLostLeadStatus(lead.status) ||
      isLostLeadStatus(lead.customerStatus);

    if (isLostStatus) return null;

    const scheduled = (lead as any).scheduledCancellation;
    const hasPendingFlag = Boolean(
      activeCancellationRequest ||
      lead.cancellationRequested ||
      (lead.customerStatus as string) === 'Cancellation Requested' ||
      (lead.status as string) === 'Cancellation Requested' ||
      (scheduled && scheduled.status === 'Scheduled')
    );

    if (!hasPendingFlag) return null;

    const activeHierarchy = getMergedCancellationHierarchy(cancellationThemes);
    const reqObj = activeCancellationRequest || {};

    let themeName = reqObj.cancellationTheme || lead.cancellationTheme || scheduled?.themeName || '';
    const themeId = reqObj.cancellationThemeId || lead.cancellationThemeId || scheduled?.themeId || '';
    if (!themeName && themeId) {
      const foundTheme = activeHierarchy.find((t: any) => String(t.id) === String(themeId));
      if (foundTheme) themeName = foundTheme.name;
    }

    let categoryName = reqObj.cancellationWhy || reqObj.cancellationCategory || lead.cancellationCategory || (lead as any).cancellationWhy || scheduled?.whyName || '';
    const whyId = reqObj.cancellationWhyId || lead.cancellationWhyId || scheduled?.whyId || '';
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

    let reasonName = reqObj.cancellationReason || lead.cancellationReason || scheduled?.reasonName || '';
    const reasonId = reqObj.cancellationReasonId || lead.cancellationReasonId || scheduled?.reasonId || '';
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
      lead.cancellationdate ||
      (lead as any).cancellationDate ||
      '';

    const requestedDate =
      reqObj.requestedDate ||
      reqObj.createdAt ||
      scheduled?.scheduledAt ||
      '';

    const requestedBy = reqObj.requestedBy || '';
    const capturedBy = reqObj.capturedBy || reqObj.processedBy || scheduled?.scheduledBy || (lead as any).cancellationProcessedBy || '';
    const notes = reqObj.notes || reqObj.cancellationNotes || lead.cancellationNotes || scheduled?.notes || '';
    const rawAttachments: Array<{ name: string; url: string }> = Array.isArray(reqObj.attachments)
      ? reqObj.attachments
        .filter((a: any) => a && a.url)
        .map((a: any, idx: number) => ({
          name: a.name || `Attachment ${idx + 1}`,
          url: a.url,
        }))
      : [];
    const attachmentUrls: string[] = Array.isArray(reqObj.attachmentUrls) ? reqObj.attachmentUrls : [];
    const attachments: Array<{ name: string; url: string }> = [
      ...rawAttachments,
      ...attachmentUrls
        .filter((url) => url && !rawAttachments.some((a) => a.url === url))
        .map((url, idx) => ({ name: `Attachment ${rawAttachments.length + idx + 1}`, url })),
    ];
    const statusLabel = scheduled?.status === 'Scheduled' ? 'Scheduled Cancellation' : (reqObj.status || 'Pending Review');
    const requestId = reqObj.id || `doc-${lead.id}`;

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
      attachmentUrls,
      attachments,
    };
  }, [lead, activeCancellationRequest, cancellationThemes]);

  const handleWithdrawCancellationRequest = async () => {
    if (!lead?.id || !pendingCancellationRequest) return;
    setIsWithdrawingCancelReq(true);
    try {
      const res = await fetch('/api/cs-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: pendingCancellationRequest.requestId,
          leadId: lead.id,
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
      setLead(prev => ({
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
        cancellationType: undefined,
        scheduledCancellation: undefined,
        customerStatus: prev.customerStatus === 'Cancellation Requested' ? 'Signed' : prev.customerStatus,
      }));
      setActiveTab('profile');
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

  const handleSaveLossReason = async (themeId: string, whyId: string, reasonId: string) => {
    if (!lead.id || isFranchiseeUser) return;

    const saveAction = async () => {
      setIsSavingLossReason(true);
      try {
        const activeHierarchy = getMergedCancellationHierarchy(cancellationThemes);
        const themeObj = activeHierarchy.find((t: any) => String(t.id) === String(themeId));
        const whyObj = themeObj?.whys?.find((w: any) => String(w.id) === String(whyId));
        const reasonObj = whyObj?.reasons?.find((r: any) => String(r.id) === String(reasonId));

        const nowIso = new Date().toISOString();
        const updates: Partial<Lead> = {
          cancellationThemeId: themeId,
          cancellationTheme: themeObj?.name || '',
          cancellationWhyId: whyId,
          cancellationCategory: whyObj?.name || '',
          cancellationReasonId: reasonId,
          cancellationReason: reasonObj?.name || '',
          statusReason: reasonObj?.name || lead.statusReason || '',
          cancellationProcessedAt: lead.cancellationProcessedAt || nowIso,
          cancellationProcessedBy: lead.cancellationProcessedBy || userProfile?.displayName || user?.displayName || user?.email || 'Staff User',
        };

        await updateLeadDetails(lead.id, lead, updates);
        setLead(prev => ({ ...prev, ...updates }));
        setIsEditingLossReason(false);
        toast({ title: 'Updated', description: 'Loss & Cancellation details updated successfully.' });
      } catch (err) {
        console.error('Failed to update loss reason:', err);
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to update loss reason.' });
      } finally {
        setIsSavingLossReason(false);
      }
    };

    const currentStatus = lead.customerStatus || lead.status || 'Lost';
    await checkAndPromptPendingItemsForLost(currentStatus, saveAction);
  };

  const checkAndPromptPendingItemsForLost = async (targetStatus: string, onProceed: () => Promise<void>) => {
    if (!isLostLeadStatus(targetStatus) || !isAccountManagerUser(userProfile)) {
      await onProceed();
      return;
    }

    try {
      const { pendingAppointments, pendingTasks: tasks } = await getPendingItemsForLead(lead.id, lead);
      if (pendingAppointments.length > 0) {
        setPendingAppts(pendingAppointments);
        setPendingTasks(tasks);
        setPendingLostStatus(targetStatus);
        setPendingStatusCallback(() => onProceed);
        setPendingItemsModalOpen(true);
        return;
      }
    } catch (e) {
      console.error('Error checking pending items for lost status:', e);
    }

    await onProceed();
  };


  const handleToggleLpoPlus = async () => {
    const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');
    if (isLost) {
      toast({
        variant: 'destructive',
        title: 'Action Not Allowed',
        description: 'Cannot push a lost lead to LPO.Plus.',
      });
      return;
    }
    setIsPushingLpoPlus(true);
    try {
      const newValue = !lead.lpoPlusOpportunity;
      const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
      const author = user?.displayName || user?.email || 'System';

      const updateData: any = {
        lpoPlusOpportunity: newValue
      };

      if (newValue) {
        updateData.status = 'LPO Opportunity';
        updateData.customerStatus = 'LPO Opportunity';
        updateData.bucket = 'lpo_plus';
        if (ausPostParentLpoId && !(lead as any).ausPostParentLpoId) {
          updateData.ausPostParentLpoId = ausPostParentLpoId;
        }
        if (ausPostLpoName && !(lead as any).ausPostLpoName) {
          updateData.ausPostLpoName = ausPostLpoName;
        }
      }

      await updateLeadDetails(lead.id, lead, updateData);

      if (newValue) {
        await logBucketChange(lead.id, oldBucket, 'lpo_plus', author);
        logActivity(lead.id, {
          type: 'Update',
          notes: `Pushed to LPO.Plus. Status changed to LPO Opportunity and bucket moved to LPO.Plus.`,
          author
        });
      }

      setLead(prev => {
        const updatedHistory = newValue ? [
          {
            id: `bh-${Date.now()}`,
            oldBucket,
            newBucket: 'lpo_plus',
            date: new Date().toISOString(),
            author
          },
          ...(prev.bucketHistory || [])
        ] : (prev.bucketHistory || []);

        return {
          ...prev,
          lpoPlusOpportunity: newValue,
          ...(newValue ? {
            status: 'LPO Opportunity',
            customerStatus: 'LPO Opportunity',
            bucket: 'lpo_plus',
            bucketHistory: updatedHistory
          } : {})
        };
      });

      toast({
        title: newValue ? 'Pushed to LPO.Plus' : 'Removed from LPO.Plus',
        description: newValue
          ? `Lead ${lead.companyName} is now in LPO.Plus Opportunities.`
          : `Lead ${lead.companyName} has been removed from LPO.Plus Opportunities.`,
      });
    } catch (error) {
      console.error(error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to update LPO.Plus status.',
      });
    } finally {
      setIsPushingLpoPlus(false);
    }
  };

  const [isSyncingLpoNetSuite, setIsSyncingLpoNetSuite] = useState(false);

  const handleSyncLpoNetSuite = async () => {
    if (!lead?.id) return;
    setIsSyncingLpoNetSuite(true);
    try {
      const parentId = lead.isParentLead ? lead.id : (lead.parentLeadId || lead.id);
      const result = await syncLpoHierarchyWithNetSuite(parentId);
      if (result.success) {
        toast({
          title: 'NetSuite Sync & Conversion Successful',
          description: result.message
        });
        if (result.newParentDocId && result.newParentDocId !== lead.id) {
          router.push(`/leads/${result.newParentDocId}`);
        } else {
          await refreshLead(true);
        }
      } else {
        toast({
          variant: 'destructive',
          title: 'NetSuite Sync Failed',
          description: result.message
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'NetSuite Sync Error',
        description: err.message || 'Failed to sync with NetSuite.'
      });
    } finally {
      setIsSyncingLpoNetSuite(false);
    }
  };

  const [syncingDialpadActivityId, setSyncingDialpadActivityId] = useState<string | null>(null);

  const handleSyncDialpadCall = async (activityId: string, targetPhone?: string, manualCallId?: string) => {
    try {
      setSyncingDialpadActivityId(activityId);
      toast({ title: "Checking Dialpad...", description: manualCallId ? `Querying Dialpad for Call ID ${manualCallId}...` : "Querying Dialpad API for call conclusion and details..." });
      const res = await fetch('/api/dialpad/sync-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: lead.id,
          phoneNumber: targetPhone || lead.customerPhone || (lead as any).phone,
          activityId,
          manualCallId: manualCallId ? String(manualCallId).trim() : undefined,
          collectionType: 'leads',
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast({ title: "Call Synced!", description: `Dialpad call ${data.callId || ''} attached and updated.` });
        const updatedLead = await getLeadFromFirebase(lead.id, true);
        if (updatedLead) setLead(updatedLead);
      } else {
        toast({
          variant: "destructive",
          title: "Dialpad Sync",
          description: data.message || "No concluded call found in Dialpad yet. If you are still on the call, try syncing again once hung up."
        });
      }
    } catch (err: any) {
      console.error("Error syncing Dialpad call:", err);
      toast({ variant: "destructive", title: "Error", description: err.message || "Network error syncing call." });
    } finally {
      setSyncingDialpadActivityId(null);
    }
  };

  const handleGetTranscriptForCall = async (call: Activity) => {
    if (!call.callId || !user) return;
    const authorName = user.displayName || (userProfile ? `${userProfile.firstName} ${userProfile.lastName || ''}`.trim() : 'System');
    const isDialpad = call.telephonyProvider === 'dialpad' || call.notes?.toLowerCase().includes('dialpad');
    const provider = isDialpad ? 'dialpad' : 'aircall';
    setFetchingTranscriptId(call.callId);
    try {
      const result = await getCallTranscriptByCallId({
        callId: String(call.callId),
        leadId: lead.id,
        leadAuthor: authorName,
        provider,
      });

      if (result?.transcriptFound) {
        toast({ title: "Success", description: "Transcript fetched and will appear shortly." });
        const updatedLead = await getLeadFromFirebase(lead.id, true);
        if (updatedLead) setLead(updatedLead);
      } else {
        toast({ variant: "destructive", title: "Failed", description: result?.error || "Could not retrieve transcript." });
      }
    } catch (error: any) {
      console.error("Error fetching transcript:", error);
      toast({ variant: "destructive", title: "Error", description: error?.message || "An unexpected error occurred." });
    } finally {
      setFetchingTranscriptId(null);
    }
  };

  const ensureFranchiseeIdField = async () => {
    if (!lead.franchisee_id && lead.franchisee && lead.franchisee !== 'Unassigned') {
      const fId = await ensureLeadFranchiseeId(lead.id, lead.franchisee);
      if (fId) {
        setLead(prev => ({ ...prev, franchisee_id: fId }));
        lead.franchisee_id = fId;
      }
    }
  };

  const [siblingLeads, setSiblingLeads] = useState<Lead[]>([]);

  // Franchisee & Operators state
  const [franchiseeDetails, setFranchiseeDetails] = useState<any | null>(null);
  const [loadingFranchisee, setLoadingFranchisee] = useState(false);
  const [operators, setOperators] = useState<any[]>([]);
  const [loadingOperators, setLoadingOperators] = useState(false);
  const [partnerLocationName, setPartnerLocationName] = useState<string | null>(null);
  const [isOperatorsModalOpen, setIsOperatorsModalOpen] = useState(false);
  const [isSuburbsModalOpen, setIsSuburbsModalOpen] = useState(false);
  const [operatorMap, setOperatorMap] = useState<Record<string, string>>({});

  useEffect(() => {
    const directName = lead.postalAddress?.partnerLocationName || (lead as any).partnerLocationName;
    const locId = lead.postalAddress?.partnerLocationId || (lead as any).partnerLocationId;

    if (directName) {
      setPartnerLocationName(directName);
      return;
    }

    if (locId) {
      getDoc(doc(firestore, 'partner_locations', String(locId)))
        .then(snap => {
          if (snap.exists()) {
            const data = snap.data();
            setPartnerLocationName(data.name || data.locationName || null);
          } else {
            setPartnerLocationName(null);
          }
        })
        .catch(err => {
          console.error("Failed to fetch partner location name:", err);
          setPartnerLocationName(null);
        });
    } else {
      setPartnerLocationName(null);
    }
  }, [lead.postalAddress?.partnerLocationId, lead.postalAddress?.partnerLocationName, (lead as any).partnerLocationId, (lead as any).partnerLocationName]);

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
      const effectiveFranchiseeId = lead.franchisee_id || (lead.franchisee && (!isNaN(Number(lead.franchisee)) || lead.franchisee === lead.franchisee_id) ? String(lead.franchisee) : null);

      if (!effectiveFranchiseeId && !lead.franchisee) {
        setFranchiseeDetails(null);
        return;
      }
      setLoadingFranchisee(true);
      try {
        let franchiseeDoc: any = null;

        // 1. Fetch by franchisee_id doc ID (or numeric franchisee matching doc ID in 'franchisees' collection)
        if (effectiveFranchiseeId) {
          const fDoc = await getDoc(doc(firestore, 'franchisees', String(effectiveFranchiseeId)));
          if (fDoc.exists()) {
            franchiseeDoc = { id: fDoc.id, ...fDoc.data() };
          } else {
            // 2. Fetch by internalId matching franchisee_id (string or number)
            const q1 = query(collection(firestore, 'franchisees'), where('internalId', '==', String(effectiveFranchiseeId)));
            const qSnap1 = await getDocs(q1);
            if (!qSnap1.empty) {
              franchiseeDoc = { id: qSnap1.docs[0].id, ...qSnap1.docs[0].data() };
            } else {
              const q2 = query(collection(firestore, 'franchisees'), where('internalId', '==', Number(effectiveFranchiseeId)));
              const qSnap2 = await getDocs(q2);
              if (!qSnap2.empty) {
                franchiseeDoc = { id: qSnap2.docs[0].id, ...qSnap2.docs[0].data() };
              }
            }
          }
        }

        // 3. Fallback: fetch by name matching lead.franchisee (if not numeric)
        if (!franchiseeDoc && lead.franchisee && isNaN(Number(lead.franchisee))) {
          const q = query(collection(firestore, 'franchisees'), where('name', '==', lead.franchisee));
          const qSnap = await getDocs(q);
          if (!qSnap.empty) {
            franchiseeDoc = { id: qSnap.docs[0].id, ...qSnap.docs[0].data() };
          }
        }

        setFranchiseeDetails(franchiseeDoc);

        // If franchisee and franchisee_id have the same value (or franchisee has a number instead of the name),
        // update lead state & database with the actual franchisee name from franchiseeDoc.
        if (franchiseeDoc && franchiseeDoc.name) {
          const isSameValue = lead.franchisee && lead.franchisee_id && (String(lead.franchisee).trim() === String(lead.franchisee_id).trim());
          const isNumericFranchisee = lead.franchisee && !isNaN(Number(lead.franchisee));
          const isIdMatch = lead.franchisee === franchiseeDoc.id || String(lead.franchisee) === String(franchiseeDoc.internalId);

          if (isSameValue || isNumericFranchisee || isIdMatch) {
            if (lead.franchisee !== franchiseeDoc.name) {
              const updatedFranchiseeId = lead.franchisee_id || franchiseeDoc.internalId || franchiseeDoc.id;
              setLead(prev => ({
                ...prev,
                franchisee: franchiseeDoc.name,
                franchisee_id: updatedFranchiseeId
              }));

              if (lead.id) {
                updateLeadDetails(lead.id, lead, {
                  franchisee: franchiseeDoc.name,
                  franchisee_id: updatedFranchiseeId
                }).then(() => {
                  sendCompanyCustomerUpdateToNetSuite({
                    internalId: lead.id,
                    companyName: lead.companyName || '',
                    email: lead.customerServiceEmail || '',
                    serviceEmail: lead.customerServiceEmail || '',
                    accountsEmail: lead.customerEmail || '',
                    phone: lead.customerPhone || '',
                    website: lead.websiteUrl || '',
                    industry: lead.industryCategory || '',
                    franchiseeId: String(updatedFranchiseeId),
                    prospectPlusId: lead.id,
                    abn: (lead as any).abn || '',
                    userEmail: user?.email || userProfile?.email || undefined,
                  });
                }).catch(err => console.error("Failed to sync lead franchisee name:", err));
              }
            }
          }
        }
      } catch (error) {
        console.error("Error fetching franchisee details:", error);
      } finally {
        setLoadingFranchisee(false);
      }
    };

    fetchFranchiseeData();
  }, [lead.franchisee_id, lead.franchisee]);

  const handleViewOperators = async () => {
    setIsOperatorsModalOpen(true);
    const fId = franchiseeDetails?.internalId || franchiseeDetails?.id || lead.franchisee_id;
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
  const [allFranchisees, setAllFranchisees] = useState<any[]>([]);
  const [selectedFranchiseesForSetup, setSelectedFranchiseesForSetup] = useState<{ id: string; name: string }[]>([]);
  const [isMultiFranchiseeSetupOpen, setIsMultiFranchiseeSetupOpen] = useState(false);
  const [isSettingUpMultiFranchisee, setIsSettingUpMultiFranchisee] = useState(false);
  const [franchiseeSearchQuery, setFranchiseeSearchQuery] = useState('');

  const [isAdditionalAddressDialogOpen, setIsAdditionalAddressDialogOpen] = useState(false);
  const [additionalAddressToEdit, setAdditionalAddressToEdit] = useState<TaggedAddress | null>(null);

  const handleAddAdditionalAddress = () => {
    if (isSignedCustomer(lead) && !canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Only admins can edit addresses for signed customers.' });
      return;
    }
    setAdditionalAddressToEdit(null);
    setIsAdditionalAddressDialogOpen(true);
  };

  const handleEditAdditionalAddress = (addr: TaggedAddress) => {
    if (isSignedCustomer(lead) && !canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Only admins can edit addresses for signed customers.' });
      return;
    }
    setAdditionalAddressToEdit(addr);
    setIsAdditionalAddressDialogOpen(true);
  };

  const handleDeleteAdditionalAddress = async (addrId: string) => {
    if (isSignedCustomer(lead) && !canEditSignedCustomerAddress(userProfile, isSuperAdmin)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Only admins can edit addresses for signed customers.' });
      return;
    }
    if (!confirm("Are you sure you want to delete this address?")) return;
    try {
      await deleteAdditionalAddress(lead.id, addrId, isCompanyProfile);
      toast({
        title: "Address Deleted",
        description: "The address has been successfully deleted.",
      });
      const updatedLead = isCompanyProfile
        ? await getCompanyFromFirebase(lead.id, true)
        : await getLeadFromFirebase(lead.id, true);
      if (updatedLead) setLead(updatedLead);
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
    const updatedLead = isCompanyProfile
      ? await getCompanyFromFirebase(lead.id, true)
      : await getLeadFromFirebase(lead.id, true);
    if (updatedLead) setLead(updatedLead);
  };

  useEffect(() => {
    if (!isMultiFranchiseeSetupOpen) {
      setFranchiseeSearchQuery('');
      setSelectedFranchiseesForSetup([]);
    }
  }, [isMultiFranchiseeSetupOpen]);

  useEffect(() => {
    if (!lead.id) return;
    const loadSiblings = async () => {
      try {
        const parentId = lead.parentLeadId || (lead as any).parentCompanyId;
        if (parentId) {
          const siblings = await getSiblingLeads(parentId);
          setSiblingLeads(siblings.filter(s => s.id !== lead.id));
        } else {
          const children = await getSiblingLeads(lead.id);
          setSiblingLeads(children.filter(c => c.id !== lead.id));
        }
      } catch (error) {
        console.error('Failed to load sibling leads:', error);
      }
    };
    loadSiblings();
  }, [lead.id, lead.parentLeadId, (lead as any).parentCompanyId, lead.franchisee_id, lead.potentialFranchisees]);

  const [isMultisiteEmailDialogOpen, setIsMultisiteEmailDialogOpen] = useState(false);

  // Real-time listener to keep T&C acceptance fields in sync on the profile
  useEffect(() => {
    if (!lead?.id) return;
    const targetCol = isCompanyProfile ? 'companies' : 'leads';
    const docRef = doc(firestore, targetCol, lead.id);
    const unsub = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (
          data.tncAcceptedAt !== lead.tncAcceptedAt ||
          data.termsAcceptedAt !== lead.termsAcceptedAt ||
          data.emailTermsAcceptedAt !== lead.emailTermsAcceptedAt ||
          data.tncAcceptedByEmail !== lead.tncAcceptedByEmail ||
          data.tncSentAt !== lead.tncSentAt ||
          data.tncSentTo !== lead.tncSentTo ||
          data.scfAcceptedAt !== lead.scfAcceptedAt
        ) {
          setLead((prev) => ({
            ...prev,
            tncAcceptedAt: data.tncAcceptedAt ?? prev.tncAcceptedAt,
            termsAcceptedAt: data.termsAcceptedAt ?? prev.termsAcceptedAt,
            emailTermsAcceptedAt: data.emailTermsAcceptedAt ?? prev.emailTermsAcceptedAt,
            tncAcceptedByEmail: data.tncAcceptedByEmail ?? prev.tncAcceptedByEmail,
            tncSentAt: data.tncSentAt ?? prev.tncSentAt,
            tncSentTo: data.tncSentTo ?? prev.tncSentTo,
            scfAcceptedAt: data.scfAcceptedAt ?? prev.scfAcceptedAt,
          }));
        }
      },
      (err) => {
        console.warn('[LeadProfile] T&C snapshot listener warning:', err);
      }
    );
    return () => unsub();
  }, [lead?.id, isCompanyProfile]);

  useEffect(() => {
    if (!lead || !lead.companyName || lead.ignoreDuplicateWarning || isDismissed) {
      setDuplicateLeads([]);
      setCustomerMatches([]);
      return;
    }

    const checkDuplicates = async () => {
      setIsCheckingDuplicates(true);
      try {
        const matches: Lead[] = [];
        const companyMatches: any[] = [];
        const checkedIds = new Set<string>([lead.id]);

        // Query 1: Exact company name match in leads
        const qExact = query(collection(firestore, 'leads'), where('companyName', '==', lead.companyName), limit(10));

        // Query 2: Prefix range query using core brand word if applicable
        const coreBrand = extractCoreBrandName(lead.companyName);
        let qPrefix = null;
        if (coreBrand && coreBrand.length >= 3) {
          const coreUpper = coreBrand.charAt(0).toUpperCase() + coreBrand.slice(1);
          qPrefix = query(
            collection(firestore, 'leads'),
            where('companyName', '>=', coreUpper),
            where('companyName', '<=', coreUpper + '\uf8ff'),
            limit(25)
          );
        }

        // Query 3: Check companies collection for existing active customers
        const qCompanies = query(collection(firestore, 'companies'), where('companyName', '==', lead.companyName), limit(5));

        // Additional Queries for leads: case-insensitive name/keywords, prospectPlusId, email, phone, abn
        const extraLeadQueries: Promise<any>[] = [];
        if (coreBrand && coreBrand.length >= 3) {
          extraLeadQueries.push(
            getDocs(query(collection(firestore, 'leads'), where('companyNameLower', '>=', coreBrand), where('companyNameLower', '<=', coreBrand + '\uf8ff'), limit(25))).catch(() => null),
            getDocs(query(collection(firestore, 'leads'), where('searchKeywords', 'array-contains', coreBrand), limit(25))).catch(() => null)
          );
        }
        if (lead.prospectPlusId) {
          extraLeadQueries.push(getDocs(query(collection(firestore, 'leads'), where('prospectPlusId', '==', lead.prospectPlusId), limit(10))).catch(() => null));
        }
        if (lead.customerServiceEmail) {
          extraLeadQueries.push(getDocs(query(collection(firestore, 'leads'), where('customerServiceEmail', '==', lead.customerServiceEmail), limit(10))).catch(() => null));
        }
        if (lead.customerPhone) {
          extraLeadQueries.push(getDocs(query(collection(firestore, 'leads'), where('customerPhone', '==', lead.customerPhone), limit(10))).catch(() => null));
        }
        if ((lead as any).abn) {
          extraLeadQueries.push(getDocs(query(collection(firestore, 'leads'), where('abn', '==', (lead as any).abn), limit(10))).catch(() => null));
        }

        const [exactSnap, prefixSnap, companiesSnap, ...extraSnaps] = await Promise.all([
          getDocs(qExact),
          qPrefix ? getDocs(qPrefix) : Promise.resolve({ docs: [] } as any),
          getDocs(qCompanies),
          ...extraLeadQueries
        ]);

        const extraDocs = extraSnaps.flatMap(s => (s && s.docs) ? s.docs : []);
        const candidateDocs = [...exactSnap.docs, ...prefixSnap.docs, ...extraDocs];
        for (const docSnap of candidateDocs) {
          if (checkedIds.has(docSnap.id)) continue;
          checkedIds.add(docSnap.id);
          const candidateData = docSnap.data();
          if (candidateData.ignoreDuplicateWarning) continue;

          const isDirectFieldMatch = Boolean(
            (lead.prospectPlusId && candidateData.prospectPlusId === lead.prospectPlusId) ||
            (lead.customerServiceEmail && candidateData.customerServiceEmail === lead.customerServiceEmail) ||
            (lead.customerPhone && candidateData.customerPhone === lead.customerPhone) ||
            ((lead as any).abn && candidateData.abn === (lead as any).abn)
          );

          const scoreRes = evaluateDuplicateScore(lead, candidateData as any);
          if (scoreRes.isMatch || isDirectFieldMatch) {
            matches.push({
              id: docSnap.id,
              ...candidateData,
              status: safeGetStatus(candidateData.customerStatus ?? candidateData.status),
              bucket: candidateData.bucket || (candidateData.fieldSales ? 'field_sales' : 'outbound'),
            } as Lead);
          }
        }

        for (const docSnap of companiesSnap.docs) {
          if (checkedIds.has(docSnap.id)) continue;
          checkedIds.add(docSnap.id);
          const candidateData = docSnap.data();
          const scoreRes = evaluateDuplicateScore(lead, candidateData as any);
          if (scoreRes.isMatch) {
            companyMatches.push({ id: docSnap.id, ...candidateData });
          }
        }

        setDuplicateLeads(matches);
        setCustomerMatches(companyMatches);
      } catch (err) {
        console.error("Error checking for duplicate leads & companies:", err);
      } finally {
        setIsCheckingDuplicates(false);
      }
    };

    const timer = setTimeout(checkDuplicates, 1000);
    return () => clearTimeout(timer);
  }, [lead.id, lead.companyName, lead.ignoreDuplicateWarning, isDismissed]);

  useEffect(() => {
    const fetchFranchisees = async () => {
      try {
        const snap = await getDocs(collection(firestore, 'franchisees'));
        const franchiseesList = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
        const filtered = franchiseesList.filter(f => f.id !== '435' && f.internalId !== '435' && f.name?.toLowerCase() !== 'mailplus pty ltd');
        filtered.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setAllFranchisees(filtered);
      } catch (error) {
        console.error('Failed to fetch franchisees:', error);
      }
    };
    fetchFranchisees();
  }, []);

  useEffect(() => {
    if (!lead.id) return;
    const q = query(collection(firestore, 'leads', lead.id, 'appointments'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const appts = snapshot.docs.map(doc => ({ ...(doc.data() as any), id: doc.id }));
      appts.sort((a: any, b: any) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime());
      setSubAppointments(appts);
    });
    return () => unsubscribe();
  }, [lead.id]);

  useEffect(() => {
    if (!lead.id) return;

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
        const isTrialCancelled = Boolean(lead.localMileTrialStopped || lead.localMileTrialCancelled || lead.status === 'LocalMile Trial Stopped' || lead.customerStatus === 'LocalMile Trial Stopped');
        const computedTrials = isTrialCancelled ? 0 : Math.max(0, 5 - validJobsCount);
        const computedJobCount = jobsList.length;

        if (!isTrialCancelled && (lead.jobCount !== computedJobCount || lead.localMileTrialsRemaining !== computedTrials || !lead.hasCreatedJob)) {
          const statsUpdate = {
            jobCount: computedJobCount,
            hasCreatedJob: true,
            localMileTrialsRemaining: computedTrials,
          };

          updateDoc(doc(firestore, 'leads', lead.id), statsUpdate).catch(() => { });
          updateDoc(doc(firestore, 'companies', lead.id), statsUpdate).catch(() => { });

          setLead(prev => ({
            ...prev,
            jobCount: computedJobCount,
            hasCreatedJob: true,
            localMileTrialsRemaining: computedTrials
          }));
        }
      }
    };

    const qLeads = query(collection(firestore, 'leads', lead.id, 'localMileJobs'));
    const qCompanies = query(collection(firestore, 'companies', lead.id, 'localMileJobs'));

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
  }, [lead.id, lead.jobCount, lead.localMileTrialsRemaining, lead.hasCreatedJob, lead.localMileTrialStopped, lead.localMileTrialCancelled]);

  const handleRecredit = async (jobId: string) => {
    setIsRecreditingId(jobId);
    try {
      const res = await recreditLocalMileTrial(lead.id, jobId);
      if (res.success) {
        toast({ title: 'Success', description: `Trial recredited successfully. Remaining trials: ${res.newTrials}` });
        setLead(prev => ({ ...prev, localMileTrialsRemaining: res.newTrials }));
      } else {
        toast({ variant: 'destructive', title: 'Failed to recredit trial', description: res.message || 'An error occurred.' });
      }
    } catch (error: any) {
      console.error('Failed to recredit trial:', error);
      toast({ variant: 'destructive', title: 'Error', description: error.message || 'Internal error occurred.' });
    } finally {
      setIsRecreditingId(null);
    }
  };
  const hasAmpoService = checkHasAmpo(lead);
  const [nextBestActionLoading, setNextBestActionLoading] = useState(false);
  const [accountManagers, setAccountManagers] = useState<string[]>([]);
  const [csReps, setCsReps] = useState<string[]>([]);
  const [isFetchingAMs, setIsFetchingAMs] = useState(false);

  useEffect(() => {
    const fetchUsers = async () => {
      setIsFetchingAMs(true);
      try {
        const usersRef = collection(firestore, 'users');
        const amQ = query(usersRef, where('assignedRoles', 'array-contains', 'Account Managers'));
        const csQ = query(usersRef, where('assignedRoles', 'array-contains', 'Customer Success'));

        const [amSnap, csSnap] = await Promise.all([getDocs(amQ), getDocs(csQ)]);

        const processSnap = (snap: any, isAm = false) => snap.docs.map((d: any) => {
          const data = d.data();
          if (isAm && !canAssignToAm(data)) return null;
          const name = `${data.firstName || ''} ${data.lastName || ''}`.trim();
          return name || data.displayName || data.email;
        }).filter(Boolean);

        setAccountManagers(processSnap(amSnap, true));
        setCsReps(processSnap(csSnap, false));
      } catch (error) {
        console.error("Failed to fetch users", error);
      } finally {
        setIsFetchingAMs(false);
      }
    };
    fetchUsers();
  }, []);

  const calculateEngagementScore = (currentLead: Lead) => {
    let score = 0;
    if (currentLead.aiScore) {
      score += (currentLead.aiScore * 0.4);
    }
    if (currentLead.discoveryData && Object.keys(currentLead.discoveryData).length > 0) {
      score += Math.min(20, Object.keys(currentLead.discoveryData).length * 2);
    }
    const callsCount = (currentLead.activity || []).filter(a => a.type === 'Call').length;
    score += Math.min(20, callsCount * 5);
    const notesCount = (currentLead.notes || []).length;
    score += Math.min(20, notesCount * 5);
    return Math.min(100, Math.round(score));
  };
  const engagementScore = calculateEngagementScore(lead);

  const handleGenerateNextBestAction = async () => {
    setNextBestActionLoading(true);
    try {
      const result = await generateNextBestAction({
        leadId: lead.id,
        leadProfile: lead.profile || '',
        activities: JSON.stringify(lead.activity?.slice(0, 5) || []),
        notes: JSON.stringify(lead.notes?.slice(0, 5) || []),
        transcripts: JSON.stringify(lead.transcripts?.slice(0, 2) || []),
        discoveryData: JSON.stringify(lead.discoveryData || {}),
      });
      await updateLeadNextBestAction(lead.id, result.nextBestAction);
      setLead(prev => ({ ...prev, nextBestAction: result.nextBestAction }));
      toast({ title: 'Next Best Action Generated', description: 'The AI has analyzed the lead and suggested a next step.' });
    } catch (error) {
      console.error(error);
    } finally {
      setNextBestActionLoading(false);
    }
  };

  const [isProspecting, setIsProspecting] = useState(false);
  const [isEditLeadDialogOpen, setIsEditLeadDialogOpen] = useState(false);
  const [isEditInvoicingRulesOpen, setIsEditInvoicingRulesOpen] = useState(false);
  const [adminFeeNotApplicableDraft, setAdminFeeNotApplicableDraft] = useState('');
  const [customerInvoiceTermsDraft, setCustomerInvoiceTermsDraft] = useState('');
  const [invoiceTermsDraft, setInvoiceTermsDraft] = useState('');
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

  const handleOpenEditInvoicingRules = () => {
    if (!canManageCompanyInvoicingRules(userProfile, isSuperAdmin)) return;
    setAdminFeeNotApplicableDraft(lead.accountAdminFeeNotApplicable || 'No');
    setCustomerInvoiceTermsDraft(lead.customerInvoiceTerms || lead.invoiceTerms || 'Net 15 Days');
    setInvoiceTermsDraft(lead.invoiceTerms || lead.customerInvoiceTerms || '');
    setFuelSurchargeDraft(lead.serviceFuelSurcharge || 'Yes');
    setFuelSurchargeValueDraft(
      lead.serviceFuelSurchargeValue !== undefined && lead.serviceFuelSurchargeValue !== null
        ? String(lead.serviceFuelSurchargeValue)
        : ''
    );
    const hasCustomVal =
      lead.serviceFuelSurchargeValue !== undefined &&
      lead.serviceFuelSurchargeValue !== null &&
      String(lead.serviceFuelSurchargeValue).trim() !== '';
    const isFuelExempt = (lead.serviceFuelSurcharge || '').toLowerCase() === 'no';
    setFixedFuelSurchargeDraft(
      typeof lead.fixedFuelSurcharge === 'boolean'
        ? lead.fixedFuelSurcharge
        : !isFuelExempt && hasCustomVal
    );
    setMaapBankAcctNoDraft(lead.maapBankAcctNo || (lead as any)?.maap_bank_acct_no || (lead as any)?.maapBankAccountNo || '');
    setCustomerPoDraft(
      lead.customerPO ||
      lead.customerPo ||
      lead.poNumber ||
      (lead as any)?.purchaseOrderNumber ||
      ''
    );
    setRequiresPortalInvoiceDraft(Boolean(lead.requiresPortalInvoiceSubmission));
    setInvoicePortalUrlDraft(lead.invoicePortalUrl || '');
    setRtaDisplayNameDraft(lead.rtaDisplayName || '');
    setUpdateInvoiceDateDraft(Boolean(lead.updateInvoiceDate));
    setInvoiceMethodDraft(lead.invoiceMethod || '');
    setInvoiceConsolidationMethodDraft(lead.invoiceConsolidationMethod || '');
    setInvoiceByEmailDraft(Boolean(lead.invoiceByEmail));
    setExcludeFromBatchPrintingDraft(Boolean(lead.excludeFromBatchPrinting));
    setExcludeFromDebtorCampaignDraft(Boolean(lead.excludeFromDebtorCampaign));
    setConsolidatedInvoicesDraft(Boolean(lead.consolidatedInvoices));
    setNationalAccountsDraft(Boolean(lead.nationalAccounts));
    setUseHosNameDraft(Boolean(lead.useHosName));
    setIsEditInvoicingRulesOpen(true);
  };

  const handleSaveInvoicingRules = async () => {
    if (!canManageCompanyInvoicingRules(userProfile, isSuperAdmin)) {
      toast({
        title: 'Permission Denied',
        description: 'Only Admins, Super Admins, and Finance can edit invoicing rules and fuel surcharge rates.',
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
        const parsedNum = parseFloat(cleanedRate);
        if (!cleanedRate || isNaN(parsedNum) || parsedNum < 0 || parsedNum > 100) {
          toast({
            title: 'Invalid Fixed Fuel Surcharge Rate',
            description: 'Please enter a valid percentage (0–100) when Fixed Fuel Surcharge is enabled.',
            variant: 'destructive',
          });
          return;
        }
        effectiveFuelValue = Number(parsedNum.toFixed(2));
      }

      setSavingInvoicingRules(true);
      const trimmedPo = customerPoDraft.trim();
      const trimmedPortalUrl = invoicePortalUrlDraft.trim();
      const updates: Partial<Lead> = {
        accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
        customerInvoiceTerms: customerInvoiceTermsDraft,
        invoiceTerms: invoiceTermsDraft.trim(),
        serviceFuelSurcharge: fuelSurchargeDraft,
        serviceFuelSurchargeValue: effectiveFuelValue as any,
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

      await updateLeadDetails(lead.id, lead, updates);

      for (const colName of ['companies', 'leads'] as const) {
        try {
          const refDoc = doc(firestore, colName, lead.id);
          const snap = await getDoc(refDoc);
          if (snap.exists()) {
            await updateDoc(refDoc, {
              accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
              customerInvoiceTerms: customerInvoiceTermsDraft,
              invoiceTerms: invoiceTermsDraft.trim(),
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
            });
          }
        } catch { }
      }

      setLead(prev => ({
        ...prev!,
        accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
        customerInvoiceTerms: customerInvoiceTermsDraft,
        invoiceTerms: invoiceTermsDraft.trim(),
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

      // Record fuel surcharge history entry if rate/mode changed
      try {
        const token = user ? await user.getIdToken() : '';
        if (token) {
          await fetch(`/api/companies/${lead.id}/fuel-surcharge-history`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              serviceFuelSurcharge: fuelSurchargeDraft,
              serviceFuelSurchargeValue: effectiveFuelValue,
              fixedFuelSurcharge: effectiveFixed,
              source: 'profile_edit',
              reason: 'Updated via Customer Profile Invoicing Rules',
            }),
          });
          loadFuelSurchargeHistory();
        }
      } catch (histErr) {
        console.warn('[LeadProfile] Failed to record fuel surcharge history:', histErr);
      }

      // Sync all company params + updated Invoicing & Fee Rules to NetSuite (Script 1900)
      try {
        await sendCompanyCustomerUpdateToNetSuite({
          internalId: (lead as any).netsuiteId || lead.id,
          companyName: lead.companyName || '',
          email: lead.customerServiceEmail || '',
          serviceEmail: lead.customerServiceEmail || '',
          accountsEmail: lead.customerEmail || '',
          phone: lead.customerPhone || '',
          accountsPhone: (lead as any).accountsPhone || '',
          website: lead.websiteUrl || '',
          industry: lead.industryCategory || '',
          franchiseeId: (lead as any).franchisee_id || (lead as any).franchiseeId || '',
          prospectPlusId: lead.id,
          abn: (lead as any).abn || '',
          accountAdminFeeNotApplicable: adminFeeNotApplicableDraft,
          customerInvoiceTerms: customerInvoiceTermsDraft,
          invoiceTerms: invoiceTermsDraft.trim(),
          serviceFuelSurcharge: fuelSurchargeDraft,
          serviceFuelSurchargeValue: effectiveFuelValue,
          maapBankAcctNo: maapBankAcctNoDraft.trim(),
          customerPO: trimmedPo,
          userEmail: user?.email || userProfile?.email || undefined,
        });
      } catch (nsErr) {
        console.warn('Failed to sync invoicing & fee rules to NetSuite 1900:', nsErr);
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
  const [isDiscoveryQuestionsOpen, setIsDiscoveryQuestionsOpen] = useState(false);
  const [isScheduleAppointmentOpen, setIsScheduleAppointmentOpen] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [showPostCallDialog, setShowPostCallDialog] = useState(false);
  const [preSelectedOutcome, setPreSelectedOutcome] = useState<string>('');
  const [dialogProcessMode, setDialogProcessMode] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDueDate, setnewTaskDueDate] = useState<Date | undefined>();
  const [newTaskDueTime, setNewTaskDueTime] = useState('09:00');
  const [newTaskDurationMinutes, setNewTaskDurationMinutes] = useState('30');
  const [editingTask, setEditingTask] = useState<(Task & { leadId?: string; leadName?: string }) | null>(null);
  const [isEditTaskOpen, setIsEditTaskOpen] = useState(false);
  const [loadingNextLead, setLoadingNextLead] = useState(false);
  const [loadingBack, setLoadingBack] = useState(false);
  const [isRekeying, setIsRekeying] = useState(false);
  const [rekeyError, setRekeyError] = useState<string | null>(null);

  const handleRekeyToNetSuite = async () => {
    if (!lead?.id) return;
    setIsRekeying(true);
    setRekeyError(null);
    try {
      const res = await rekeyLeadToNetSuite(lead.id);
      if (res.success && res.newDocId) {
        toast({
          title: 'NetSuite Synced!',
          description: `Lead created in NetSuite (ID: ${res.newDocId}) and document ID re-keyed successfully.`
        });
        const targetUrl = isCompanyProfile ? `/companies/${res.newDocId}` : `/leads/${res.newDocId}`;
        window.location.href = targetUrl;
      } else {
        const errorMsg = res.error || 'Failed to sync lead with NetSuite.';
        setRekeyError(errorMsg);
        toast({
          variant: 'destructive',
          title: 'NetSuite Sync Failed',
          description: errorMsg
        });
        refreshLeadData();
      }
    } catch (err: any) {
      console.error('Re-key error:', err);
      const msg = err?.message || 'An unexpected error occurred.';
      setRekeyError(msg);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: msg
      });
    } finally {
      setIsRekeying(false);
    }
  };

  const [isMoveToNurtureDialogOpen, setIsMoveToNurtureDialogOpen] = useState(false);
  const [isLogNoteOpen, setIsLogNoteOpen] = useState(false);
  const [isRequestAssignmentOpen, setIsRequestAssignmentOpen] = useState(false);

  // Cancellation Request Dialog State
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [isLogEnquiryDialogOpen, setIsLogEnquiryDialogOpen] = useState(false);
  const [linkedAccountsEnquiries, setLinkedAccountsEnquiries] = useState<Array<{ id: string; enquiryType?: string; status?: string; invoiceNumber?: string; summary?: string; createdAt?: string }>>([]);

  const fetchLinkedAccountsEnquiries = useCallback(async () => {
    if (!isCompanyProfile || !lead?.id) {
      setLinkedAccountsEnquiries([]);
      return;
    }
    try {
      const qs = new URLSearchParams({ leadId: lead.id });
      const nsId = String((lead as any).netsuiteId || (lead as any).internalId || '').trim();
      if (nsId) qs.set('netsuiteId', nsId);
      const res = await fetch(`/api/accounts-enquiries?${qs.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.success && Array.isArray(data.enquiries)) {
        setLinkedAccountsEnquiries(data.enquiries);
      }
    } catch {
      // Non-blocking
    }
  }, [isCompanyProfile, lead?.id, (lead as any)?.netsuiteId, (lead as any)?.internalId]);

  useEffect(() => {
    fetchLinkedAccountsEnquiries();
  }, [fetchLinkedAccountsEnquiries]);
  const [cancelMode, setCancelMode] = useState<'request' | 'cancel' | 'children_only'>('request');
  const [isEditNoteOpen, setIsEditNoteOpen] = useState(false);
  const [noteToEdit, setNoteToEdit] = useState<Note | null>(null);

  const handleStartEditNote = (note: Note) => {
    setNoteToEdit(note);
    setIsEditNoteOpen(true);
  };

  const handleNoteUpdated = (updatedNote: Note) => {
    setLead(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        notes: (prev.notes || []).map(n => n.id === updatedNote.id ? updatedNote : n)
      };
    });
    setIsEditNoteOpen(false);
  };
  const [isAddingContact, setIsAddingContact] = useState(false);
  const [contactToEdit, setContactToEdit] = useState<Contact | null>(null);
  const [contactToDelete, setContactToDelete] = useState<Contact | null>(null);
  const [acknowledgePortalDelete, setAcknowledgePortalDelete] = useState(false);
  const [isDeletingContact, setIsDeletingContact] = useState(false);
  const [checkingContactPortalAction, setCheckingContactPortalAction] = useState<{ contactId: string; action: 'edit' | 'delete' } | null>(null);
  const [pendingPortalAction, setPendingPortalAction] = useState<{
    contact: Contact;
    action: 'edit' | 'delete';
    portal: ReturnType<typeof getContactPortalAccess>;
  } | null>(null);
  const [editContactPortalResult, setEditContactPortalResult] = useState<ReturnType<typeof getContactPortalAccess> | null>(null);
  const [deleteContactPortalResult, setDeleteContactPortalResult] = useState<ReturnType<typeof getContactPortalAccess> | null>(null);
  const [verifyingEmails, setVerifyingEmails] = useState<Record<string, boolean>>({});
  const [isVerifyingAllEmails, setIsVerifyingAllEmails] = useState(false);
  const [checkingShipmateId, setCheckingShipmateId] = useState<string | null>(null);
  const [grantingShipmateId, setGrantingShipmateId] = useState<string | null>(null);
  const autoVerifiedLeadRef = useRef<Set<string>>(new Set());

  // Automatically verify unverified contact emails in the background on load
  useEffect(() => {
    if (!lead?.id || autoVerifiedLeadRef.current.has(lead.id)) return;

    const unverifiedContacts = (lead.contacts || []).filter(
      (c) => c.email && c.email.includes('@') && (!c.verificationStatus || c.verificationStatus === 'unknown')
    );

    if (unverifiedContacts.length === 0) return;

    autoVerifiedLeadRef.current.add(lead.id);
    const emailList = unverifiedContacts.map((c) => (c.email as string).trim());

    setVerifyingEmails((prev) => {
      const next = { ...prev };
      emailList.forEach((e) => {
        next[e.toLowerCase()] = true;
      });
      return next;
    });

    verifyEmailsClient({
      emails: emailList,
      leadId: lead.id,
      forceRefresh: false, // Check Firestore cache first for instant resolution & 0 API cost
    })
      .then((results) => {
        if (results && results.length > 0) {
          setLead((prevLead) => {
            const updatedContacts = (prevLead.contacts || []).map((c) => {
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
            });
            return { ...prevLead, contacts: updatedContacts };
          });
        }
      })
      .catch((err) => {
        console.warn('[LeadProfile] Background email verification failed:', err);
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
  }, [lead?.id, lead?.contacts]);

  const handleCheckShipmateStatus = async (contact: Contact) => {
    if (!contact.email) return;
    setCheckingShipmateId(contact.id);
    try {
      const parentType = isCompanyProfile ? 'companies' : 'leads';
      const res = await fetch('/api/contacts/check-shipmate-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentId: lead.id,
          parentType,
          contactId: contact.id,
          email: contact.email,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to check ShipMate status');
      }

      setLead(prev => ({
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

  const handleGrantShipmateAccess = async (contact: Contact) => {
    if (isFranchiseeRole(userProfile)) return;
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
      const parentType = isCompanyProfile ? 'companies' : 'leads';
      const res = await fetch('/api/contacts/grant-shipmate-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentId: lead.id,
          parentType,
          contactId: contact.id,
          customerNsId: (lead as any).internalid || (lead as any).netsuiteId || lead.id,
          firstName: contact.firstName,
          lastName: contact.lastName,
          email: contact.email,
          phone: contact.phone || lead.customerPhone || (lead as any).phone || '',
          userName: userProfile?.name || '',
          userEmail: userProfile?.email || '',
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Failed to grant ShipMate access');
      }

      setLead(prev => ({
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

  const handleVerifySingleEmail = async (contact: Partial<Contact>) => {
    if (!contact.email) return;
    const normEmail = contact.email.toLowerCase().trim();
    setVerifyingEmails((prev) => ({ ...prev, [normEmail]: true }));

    try {
      const results = await verifyEmailsClient({
        emails: [contact.email],
        leadId: lead.id,
        contactId: contact.id,
        forceRefresh: true,
      });

      if (results.length > 0) {
        const res = results[0];
        setLead((prevLead) => {
          let found = false;
          const updatedContacts = (prevLead.contacts || []).map((c) => {
            if ((c.email && c.email.toLowerCase().trim() === normEmail) || (contact.id && c.id === contact.id)) {
              found = true;
              return {
                ...c,
                verificationStatus: res.status,
                verificationScore: res.score,
                verifiedAt: res.verifiedAt,
              };
            }
            return c;
          });

          if (!found) {
            updatedContacts.push({
              id: contact.id || `contact_${Date.now()}`,
              name: contact.name || 'Company Contact',
              title: contact.title || 'General',
              email: normEmail,
              phone: contact.phone || prevLead.customerPhone || '',
              verificationStatus: res.status,
              verificationScore: res.score,
              verifiedAt: res.verifiedAt,
            });
          }

          return { ...prevLead, contacts: updatedContacts };
        });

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

  const handleVerifyAllLeadEmails = async () => {
    const validContacts = (lead.contacts || []).filter((c) => c.email && c.email.includes('@'));
    if (validContacts.length === 0) {
      toast({ title: 'No Emails to Verify', description: 'This lead has no valid contact email addresses.' });
      return;
    }

    setIsVerifyingAllEmails(true);
    try {
      const emailList = validContacts.map((c) => c.email);
      const results = await verifyEmailsClient({
        emails: emailList,
        leadId: lead.id,
        forceRefresh: true,
      });

      setLead((prevLead) => {
        const updatedContacts = (prevLead.contacts || []).map((c) => {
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
        });
        return { ...prevLead, contacts: updatedContacts };
      });

      const cachedCount = results.filter((r) => r.cached).length;
      const liveCount = results.length - cachedCount;

      toast({
        title: 'Emails Verification Complete',
        description: `Verified ${results.length} email(s) (${liveCount} checked, ${cachedCount} from cache).`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Bulk Verification Failed',
        description: err.message || 'Error verifying lead emails.',
      });
    } finally {
      setIsVerifyingAllEmails(false);
    }
  };
  const [linkedVisitNote, setLinkedVisitNote] = useState<VisitNote | null>(null);

  // Invoices & Upsell state for Company profile
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);
  const [debtNotes, setDebtNotes] = useState<any[]>([]);
  const [debtLastContact, setDebtLastContact] = useState<{
    lastContactedAt: string | null;
    lastContactOutcome: string | null;
    lastContactedBy: { name: string } | null;
  } | null>(null);
  const [loadingDebtNotes, setLoadingDebtNotes] = useState(false);
  const [showAllInvoices, setShowAllInvoices] = useState(false);
  const [expandedInvoiceIds, setExpandedInvoiceIds] = useState<Set<string>>(new Set());
  const [isCreateInvoiceOpen, setIsCreateInvoiceOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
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

  // Multi-branch filtering & view state
  const [showAllBranches, setShowAllBranches] = useState(false);
  const [branchSearchQuery, setBranchSearchQuery] = useState('');
  const [branchStateFilter, setBranchStateFilter] = useState<string>('ALL');
  const hasInvoiceRolePermission = canBtn('btnCreateCustomerInvoice') || canCreateInvoiceFromCompanyProfile(userProfile, isSuperAdmin);
  const canCreateInvoice =
    hasInvoiceRolePermission &&
    (isSignedOrWonCompany(lead) ||
      isEligibleCustomerForBillingMonth(
        lead,
        resolveCompanyCancellationYmd(lead)?.slice(0, 7)
      ));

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

    const recent: any[] = [];
    const older: any[] = [];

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

  const monthlyInvoiceData = useMemo(() => {
    if (!invoices || invoices.length === 0) return [];
    const map: Record<string, {
      monthKey: string;
      monthLabel: string;
      totalValue: number;
      paidValue: number;
      unpaidValue: number;
      totalCount: number;
      paidCount: number;
      unpaidCount: number;
      timestamp: number;
    }> = {};

    invoices.forEach(inv => {
      if (!inv.invoiceDate) return;
      const d = parseDateString(inv.invoiceDate) || new Date(inv.invoiceDate);
      if (!d || !isValid(d)) return;

      const monthKey = format(d, 'yyyy-MM');
      const monthLabel = format(d, 'MMM yyyy');
      const firstOfMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      const val = Number(inv.invoiceTotal || 0);

      const statusStr = (inv.invoiceStatus || inv.status || '').toLowerCase().trim();
      const isPaid = statusStr.includes('paid') && !statusStr.includes('unpaid');

      if (!map[monthKey]) {
        map[monthKey] = {
          monthKey,
          monthLabel,
          totalValue: 0,
          paidValue: 0,
          unpaidValue: 0,
          totalCount: 0,
          paidCount: 0,
          unpaidCount: 0,
          timestamp: firstOfMonth,
        };
      }
      map[monthKey].totalValue += val;
      map[monthKey].totalCount += 1;

      if (isPaid) {
        map[monthKey].paidValue += val;
        map[monthKey].paidCount += 1;
      } else {
        map[monthKey].unpaidValue += val;
        map[monthKey].unpaidCount += 1;
      }
    });

    const sorted = Object.values(map).sort((a, b) => a.timestamp - b.timestamp);
    return sorted.map(item => ({
      month: item.monthLabel,
      total: Number(item.totalValue.toFixed(2)),
      paid: Number(item.paidValue.toFixed(2)),
      unpaid: Number(item.unpaidValue.toFixed(2)),
      count: item.totalCount,
      paidCount: item.paidCount,
      unpaidCount: item.unpaidCount,
    }));
  }, [invoices]);

  const { totalInvoicedVal, totalPaidVal, totalUnpaidVal } = useMemo(() => {
    const totalInvoicedVal = monthlyInvoiceData.reduce((acc, curr) => acc + curr.total, 0);
    const totalPaidVal = monthlyInvoiceData.reduce((acc, curr) => acc + curr.paid, 0);
    const totalUnpaidVal = monthlyInvoiceData.reduce((acc, curr) => acc + curr.unpaid, 0);
    return { totalInvoicedVal, totalPaidVal, totalUnpaidVal };
  }, [monthlyInvoiceData]);

  const toggleExpandInvoice = (invoiceId: string) => {
    setExpandedInvoiceIds(prev => {
      const next = new Set(prev);
      if (next.has(invoiceId)) {
        next.delete(invoiceId);
      } else {
        next.add(invoiceId);
      }
      return next;
    });
  };

  const [isNotifyUpsellDialogOpen, setIsNotifyUpsellDialogOpen] = useState(false);
  const [isDiscoveryLoading, setIsDiscoveryLoading] = useState(false);
  const [isServiceSelectionOpen, setIsServiceSelectionOpen] = useState(false);
  const [isManageServicesOpen, setIsManageServicesOpen] = useState(false);
  const [serviceSelectionMode, setServiceSelectionMode] = useState<'Free Trial' | 'Signup' | 'Quote' | 'Resend SCF' | 'Confirm Signup' | 'Resell'>('Signup');
  const [isManualScfUploadOpen, setIsManualScfUploadOpen] = useState(false);
  const [manualScfTargetId, setManualScfTargetId] = useState<string | undefined>(undefined);
  const [isMissingScfAlertOpen, setIsMissingScfAlertOpen] = useState(false);
  const [serviceCatalog, setServiceCatalog] = useState<any[]>([]);
  const [isAcceptedQuoteWarningOpen, setIsAcceptedQuoteWarningOpen] = useState(false);
  const [isReprocess1900Open, setIsReprocess1900Open] = useState(false);
  const [reprocess1900InitialScf, setReprocess1900InitialScf] = useState<any | null>(null);
  const [isReprocessCancellationOpen, setIsReprocessCancellationOpen] = useState(false);
  const [editingServiceDescIdx, setEditingServiceDescIdx] = useState<number | null>(null);
  const [editingServiceDescValue, setEditingServiceDescValue] = useState<string>('');
  const [savingServiceDesc, setSavingServiceDesc] = useState<boolean>(false);

  const handleSaveServiceDescription = async (index: number, targetSvc?: any) => {
    if (!lead?.id || !Array.isArray(lead.services)) return;
    const matchedIdx = targetSvc
      ? lead.services.findIndex((s: any) => areSameServiceItem(s, targetSvc, serviceCatalog))
      : index;
    const resolvedIdx = matchedIdx !== -1 ? matchedIdx : index;
    if (!lead.services[resolvedIdx]) return;
    setSavingServiceDesc(true);
    try {
      const updated = [...lead.services];
      const trimmed = editingServiceDescValue.trim();
      updated[resolvedIdx] = {
        ...updated[resolvedIdx],
        description: trimmed,
        details: trimmed,
      };
      await updateLeadServices(lead.id, updated);
      setLead(prev => ({ ...prev, services: updated }));
      toast({
        title: 'Service details updated',
        description: `Saved details for ${updated[resolvedIdx].name}.`,
      });
      setEditingServiceDescIdx(null);
    } catch (err: any) {
      console.error('Failed to update service description:', err);
      toast({
        variant: 'destructive',
        title: 'Update failed',
        description: err.message || 'Could not save service description.',
      });
    } finally {
      setSavingServiceDesc(false);
    }
  };

  useEffect(() => {
    getServices().then(setServiceCatalog).catch(err => console.error("Error fetching services for email template:", err));
  }, []);

  // Automatically merge/deduplicate any duplicate service entries on the lead/company (e.g. code vs netsuiteItemName)
  // and normalize "Additional Mail Bag" -> "Additional LPO Bag" for LPO leads
  useEffect(() => {
    if (!lead?.id || !Array.isArray(lead.services) || lead.services.length === 0) return;
    const isLpo = Boolean(
      lead.isParentLead ||
      lead.isChildLead ||
      lead.bucket === 'lpo_network' ||
      (lead as any).source === 'LPO Lead Conversion' ||
      lead.leadSource === 'LPO Expressions of Interest' ||
      lead.lpoLeadId ||
      (lead as any).linkedLpoLeadId
    );
    let hasRenamedLpoBag = false;
    const normalizedInput = lead.services.map((s: any) => {
      const sName = String(s?.name || s?.service || '').trim();
      if (isLpo && sName.toLowerCase() === 'additional mail bag') {
        hasRenamedLpoBag = true;
        return { ...s, name: 'Additional LPO Bag' };
      }
      return s;
    });
    const deduped = normalizedInput.length > 1
      ? deduplicateCompanyServices(normalizedInput, serviceCatalog)
      : normalizedInput;
    if (hasRenamedLpoBag || deduped.length < lead.services.length) {
      setLead(prev => ({ ...prev, services: deduped }));
      updateLeadServices(lead.id, deduped).catch(err =>
        console.warn('[LeadProfile] Failed to persist deduplicated/normalized services:', err)
      );
    }
  }, [lead?.id, lead?.services, serviceCatalog]);
  const [isMarketingListDialogOpen, setIsMarketingListDialogOpen] = useState(false);
  const [allMarketingLists, setAllMarketingLists] = useState<string[]>([]);
  const [isLocalMileDialogOpen, setIsLocalMileDialogOpen] = useState(false);
  const [preselectedLocalMileContactId, setPreselectedLocalMileContactId] = useState<string | null>(null);
  const [localMileStatus, setLocalMileStatus] = useState<LocalMileCompanyStatusResponse | null>(null);
  const [loadingLocalMileStatus, setLoadingLocalMileStatus] = useState(false);
  const [isReactivateLocalMileOpen, setIsReactivateLocalMileOpen] = useState(false);
  const [isDeactivateLocalMileOpen, setIsDeactivateLocalMileOpen] = useState(false);
  const [isTransferLocalMileOpen, setIsTransferLocalMileOpen] = useState(false);
  const isCancelledInLocalMile = Boolean(
    localMileStatus?.isCompanyCancelled ||
    localMileStatus?.companyStatus === 'cancelled' ||
    localMileStatus?.canReactivate
  );
  const [isShipMateDialogOpen, setIsShipMateDialogOpen] = useState(false);
  const [rtaStatusModalMode, setRtaStatusModalMode] = useState<'deactivate' | 'activate' | null>(null);
  const [isRtaDeactivated, setIsRtaDeactivated] = useState<boolean>(
    Boolean((initialLead as any).mailplusCustomerDeactivated)
  );
  const [stopTrialType, setStopTrialType] = useState<'LocalMile' | 'ShipMate' | null>(null);
  const [stopTrialReason, setStopTrialReason] = useState('');
  const [isStoppingTrial, setIsStoppingTrial] = useState(false);
  const [isAddressDialogOpen, setIsAddressDialogOpen] = useState(false);
  const [isEmailAleynaOpen, setIsEmailAleynaOpen] = useState(false);
  const [aleynaRequestType, setAleynaRequestType] = useState<AleynaRequestType>('general');
  const [isSyncingLocalMileAddress, setIsSyncingLocalMileAddress] = useState(false);
  const [isPostalAddressDialogOpen, setIsPostalAddressDialogOpen] = useState(false);
  const [isSofDialogOpen, setIsSofDialogOpen] = useState(false);
  const [isManualSofUploadOpen, setIsManualSofUploadOpen] = useState(false);
  const [isFranchiseeLookupOpen, setIsFranchiseeLookupOpen] = useState(false);
  const [lookupSearchQuery, setLookupSearchQuery] = useState('');
  const [franchiseeMatches, setFranchiseeMatches] = useState<any[]>([]);
  const [isLookingUpFranchisee, setIsLookingUpFranchisee] = useState(false);
  const [showAllFranchiseesInLookup, setShowAllFranchiseesInLookup] = useState(false);
  const [isProductQuoteOpen, setIsProductQuoteOpen] = useState(false);
  const [isMissingLeadTypeDialogOpen, setIsMissingLeadTypeDialogOpen] = useState(false);
  const [isSalesDropdownOpen, setIsSalesDropdownOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [tempLeadType, setTempLeadType] = useState<string>('');

  const [isAnalyzingWebsite, setIsAnalyzingWebsite] = useState(false);
  const [companyInsights, setCompanyInsights] = useState<CompanyInsight[]>(initialLead.companyInsights || []);
  const [ausPostParentLpoId, setAusPostParentLpoId] = useState<string | null>(null);
  const [ausPostLpoName, setAusPostLpoName] = useState<string | null>(null);
  const [ausPostLpoCompany, setAusPostLpoCompany] = useState<Lead | null>(null);
  const [lpoConnectActive, setLpoConnectActive] = useState<boolean>(false);
  const [isAusPostLoading, setIsAusPostLoading] = useState(false);
  const [linkedLpoDoc, setLinkedLpoDoc] = useState<{
    id: string;
    lpoName: string;
    status?: string;
    defaultPassword?: string;
    email?: string;
    lpoPlusStatus?: string;
    notUsingLpoPlus?: boolean;
  } | null>(null);
  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();
  const isFinanceRoleForDefaultTab =
    isCompanyProfile &&
    ['finance', 'finance manager', 'finance_manager', 'finanace manager'].includes(activeRoleLower);
  const [activeTab, setActiveTab] = useState(() => (isFinanceRoleForDefaultTab ? 'invoices' : 'profile'));
  const [showSystemDetails, setShowSystemDetails] = useState(false);
  const [showLocationDiagnostics, setShowLocationDiagnostics] = useState(false);
  const [showMoreQuickActions, setShowMoreQuickActions] = useState(false);
  const [showLinkDetails, setShowLinkDetails] = useState(false);
  const [isBucketCardOpen, setIsBucketCardOpen] = useState(true);
  const [isMarketingCardOpen, setIsMarketingCardOpen] = useState(false);

  // Tab scroll rail states & handlers
  const tabsListRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkTabScroll = useCallback(() => {
    const container = tabsListRef.current;
    if (!container) return;
    const { scrollLeft, scrollWidth, clientWidth } = container;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 4);
  }, []);

  useEffect(() => {
    const container = tabsListRef.current;
    if (!container) return;

    const activeEl = container.querySelector('[data-state="active"]');
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }

    checkTabScroll();
    const timer = setTimeout(checkTabScroll, 300);

    window.addEventListener('resize', checkTabScroll);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkTabScroll);
    };
  }, [activeTab, checkTabScroll, pendingCancellationRequest]);

  const handleScrollTabsLeft = () => {
    if (tabsListRef.current) {
      tabsListRef.current.scrollBy({ left: -220, behavior: 'smooth' });
    }
  };

  const handleScrollTabsRight = () => {
    if (tabsListRef.current) {
      tabsListRef.current.scrollBy({ left: 220, behavior: 'smooth' });
    }
  };

  // Quick template email states
  const [templates, setTemplates] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [isEmailDialogOpen, setIsEmailDialogOpen] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [targetEmailAddress, setTargetEmailAddress] = useState<string>('');
  const [emailCcAddress, setEmailCcAddress] = useState<string>('');
  const [emailBccAddress, setEmailBccAddress] = useState<string>('');
  const [emailSubject, setEmailSubject] = useState<string>('');
  const [senderType, setSenderType] = useState<'default' | 'me' | 'custom'>('default');
  const [customSenderEmail, setCustomSenderEmail] = useState<string>('');
  const [editableEmailBody, setEditableEmailBody] = useState<string>('');
  const [emailAttachments, setEmailAttachments] = useState<{ name: string; url: string }[]>([]);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [emailNotifyOnOpen, setEmailNotifyOnOpen] = useState(true);

  // Product state for the email dialog placeholder
  const [products, setProducts] = useState<any[]>([]);
  const [surchargeRates, setSurchargeRates] = useState<{ express: number, premium: number } | null>(null);
  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [pricePlan, setPricePlan] = useState('Premium Merchant');
  const [availablePricePlans, setAvailablePricePlans] = useState<string[]>(['Premium Merchant', 'Standard', 'Enterprise']);
  const [productsLoading, setProductsLoading] = useState(false);
  // SMS states
  const [smsDialogOpen, setSmsDialogOpen] = useState(false);
  const [smsTargetPhone, setSmsTargetPhone] = useState<string>('');
  const [smsTargetName, setSmsTargetName] = useState<string>('');

  // Email Preview and Forward states
  const [previewEmail, setPreviewEmail] = useState<any | null>(null);
  const [forwardEmail, setForwardEmail] = useState<any | null>(null);
  const [forwardEmailTarget, setForwardEmailTarget] = useState<string>('');
  const [isForwarding, setIsForwarding] = useState(false);

  const [accountManagerEmail, setAccountManagerEmail] = useState<string>('');
  const [accountManagerMobile, setAccountManagerMobile] = useState<string>('');
  const [accountManagerCalendly, setAccountManagerCalendly] = useState<string>('');

  const canUseMultisiteEmail = useMemo(() => {
    if (isFranchiseeRole(userProfile)) return false;

    const roleLower = String(userProfile?.activeRole || userProfile?.role || '').toLowerCase().trim();
    const assignedRolesLower = (userProfile?.assignedRoles || []).map((r: string) => String(r).toLowerCase().trim());
    const isCurrentUserAdminOrSuperAdmin = Boolean(
      isSuperAdmin ||
      (userProfile as any)?.superAdmin ||
      (userProfile as any)?.isSuperAdmin ||
      ['admin', 'superadmin', 'super user', 'account manager admin', 'sales manager'].includes(roleLower) ||
      assignedRolesLower.some((r: string) => ['admin', 'superadmin', 'super user', 'account manager admin', 'sales manager'].includes(r))
    );

    const normalizeName = (val?: string | null) =>
      String(val || '')
        .toLowerCase()
        .replace(/[\u2018\u2019'`]/g, "'")
        .trim();

    const isMichaelStr = (val?: string | null) => {
      if (!val) return false;
      if (val === MULTISITE_ACCOUNT_MANAGER_UID) return true;
      const n = normalizeName(val);
      return (
        n === "michael o'halloran" ||
        n === 'michael ohalloran' ||
        n.includes("o'halloran") ||
        n.includes('ohalloran') ||
        n.includes('michael.ohalloran')
      );
    };

    const isAssignedToMichael =
      isMichaelStr(lead.accountManagerAssigned) ||
      isMichaelStr(lead.salesRepAssigned) ||
      isMichaelStr((lead as any).assignedTo) ||
      isMichaelStr(accountManagerEmail);

    const isCurrentUserMichael =
      userProfile?.uid === MULTISITE_ACCOUNT_MANAGER_UID ||
      user?.uid === MULTISITE_ACCOUNT_MANAGER_UID ||
      isMichaelStr(userProfile?.displayName) ||
      isMichaelStr(`${userProfile?.firstName || ''} ${userProfile?.lastName || ''}`) ||
      isMichaelStr(userProfile?.email) ||
      isMichaelStr(user?.email);

    const hasLinkedChildOrParent = Boolean(
      lead.parentLeadId ||
      (lead as any).parentCompanyId ||
      (lead as any).createdParentLeadId ||
      lead.isParentLead ||
      lead.isChildLead ||
      siblingLeads.length > 0 ||
      (Array.isArray(lead.multiSiteLocations) && lead.multiSiteLocations.length > 0)
    );

    const isMultisiteRecord = Boolean(
      isMultiSiteBucket(lead) ||
      hasLinkedChildOrParent ||
      lead.accountType === 'Corporate / Multisite' ||
      lead.selectedServiceOption === 'corporate' ||
      siblingLeads.some((s) => isMultiSiteBucket(s))
    );

    return (
      isCurrentUserAdminOrSuperAdmin ||
      isAssignedToMichael ||
      isCurrentUserMichael ||
      (hasLinkedChildOrParent && isMultisiteRecord) ||
      hasLinkedChildOrParent ||
      isMultiSiteBucket(lead)
    );
  }, [
    userProfile,
    isSuperAdmin,
    user,
    lead,
    accountManagerEmail,
    siblingLeads,
  ]);

  useEffect(() => {
    const resolveAmEmail = async () => {
      const amAssigned = lead?.accountManagerAssigned;
      if (!amAssigned) {
        setAccountManagerEmail('');
        setAccountManagerMobile('');
        setAccountManagerCalendly('');
        return;
      }
      try {
        const usersRef = collection(firestore, 'users');
        let matchedData: any = null;

        // Try UID
        const docRef = doc(usersRef, amAssigned);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          matchedData = docSnap.data();
        } else {
          // Check all docs matching concatenated firstName + lastName
          const qAll = query(usersRef);
          const snapAll = await getDocs(qAll);
          const name = amAssigned.toLowerCase().trim();
          const found = snapAll.docs.find(d => {
            const data = d.data();
            const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
            const dispName = (data.displayName || '').toLowerCase();
            const emailName = (data.email || '').split('@')[0].toLowerCase();
            return fullName === name || dispName === name || emailName === name || d.id.toLowerCase() === name || (data.email || '').toLowerCase() === name;
          });
          if (found) {
            matchedData = found.data();
          }
        }

        if (matchedData) {
          setAccountManagerEmail(matchedData.email || '');
          setAccountManagerMobile(matchedData.mobileNumber || matchedData.mobile || matchedData.phoneNumber || matchedData.phone || matchedData.aircallPhoneNumber || '');
          setAccountManagerCalendly(matchedData.calendlyLink || matchedData.calendly || lead?.salesRepAssignedCalendlyLink || '');
        } else {
          setAccountManagerEmail('');
          setAccountManagerMobile('');
          setAccountManagerCalendly(lead?.salesRepAssignedCalendlyLink || '');
        }
      } catch (error) {
        console.error("Error resolving AM details", error);
      }
    };
    resolveAmEmail();
  }, [lead?.accountManagerAssigned, lead?.salesRepAssignedCalendlyLink]);


  // SCF Links
  const [scfLinks, setScfLinks] = useState<any[]>([]);
  const [resendScfId, setResendScfId] = useState<string | undefined>(undefined);
  const [uploadingScfId, setUploadingScfId] = useState<string | null>(null);



  useEffect(() => {
    if (isMarketingListDialogOpen && allMarketingLists.length === 0) {
      import('@/services/firebase').then(({ getLeadsFromFirebase }) => {
        getLeadsFromFirebase({ summary: true }).then((leads: any[]) => {
          const lists = new Set<string>();
          leads.forEach(l => {
            if (l.marketingLists && Array.isArray(l.marketingLists)) {
              l.marketingLists.forEach((list: string) => lists.add(list));
            }
          });
          setAllMarketingLists(Array.from(lists).sort());
        }).catch(e => console.error("Failed to fetch marketing lists", e));
      });
    }
  }, [isMarketingListDialogOpen, allMarketingLists.length]);

  useEffect(() => {
    const fetchTemplatesAndCampaigns = async () => {
      try {
        const [templatesSnap, campaignsSnap] = await Promise.all([
          getDocs(collection(firestore, 'marketing_templates')),
          getDocs(collection(firestore, 'marketing_campaigns'))
        ]);
        setTemplates(templatesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
        setCampaigns(campaignsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      } catch (error) {
        console.error('Failed to load templates or campaigns for profile page send:', error);
      }
    };
    fetchTemplatesAndCampaigns();
  }, []);

  useEffect(() => {
    if (isEmailDialogOpen && products.length === 0) {
      const fetchSurcharge = async () => {
        try {
          const res = await fetch('/api/surcharge');
          const data = await res.json();
          if (data && !data.error) {
            setSurchargeRates(data);
          }
        } catch (error) {
          console.error("Error fetching surcharge rates:", error);
        }
      };
      fetchSurcharge();

      const fetchProducts = async () => {
        setProductsLoading(true);
        try {
          const EXCLUDED_PRODUCTS = [
            "MailPlus Premium - Small Merchant 1kg (D: REM)",
            "MailPlus Premium - Medium Merchant 3kg (D: REM)",
            "MailPlus Premium - Large Merchant 5kg (D: REM)"
          ];

          let rawProducts: any[] = [];
          try {
            const res = await fetch('/api/admin/products');
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data.products)) {
                rawProducts = data.products.filter(
                  (p: any) => p.isActive !== false && String(p.deliverySpeed || '').toLowerCase() === 'premium'
                );
              }
            }
          } catch (apiErr) {
            console.warn("API fetch for products failed, falling back to Firestore client query:", apiErr);
          }

          if (rawProducts.length === 0) {
            const q = query(
              collection(firestore, 'products'),
              where('deliverySpeed', '==', 'Premium'),
              where('isActive', '==', true)
            );
            const snapshot = await getDocs(q);
            rawProducts = snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as any) }));
          }

          const fetchedProducts = rawProducts.filter(p => !EXCLUDED_PRODUCTS.includes(p.name));

          const plans = new Set<string>();
          fetchedProducts.forEach(p => {
            if (p.pricePlan) plans.add(p.pricePlan);
          });
          if (plans.size > 0) {
            setAvailablePricePlans(Array.from(plans));
            if (!plans.has('Premium Merchant')) {
              setAvailablePricePlans(prev => ['Premium Merchant', ...prev]);
            }
          }

          setProducts(fetchedProducts);
          const defaultPlanProds = fetchedProducts.filter(p => p.pricePlan === 'Premium Merchant');
          setSelectedProducts(defaultPlanProds.map(p => p.id));
        } catch (error) {
          console.error("Error fetching products:", error);
        } finally {
          setProductsLoading(false);
        }
      };
      fetchProducts();
    }
  }, [isEmailDialogOpen, products.length]);

  const isDialerUser = isDialerRole(userProfile, isSuperAdmin) || userProfile?.activeRole === 'user' || userProfile?.activeRole === 'Dialer' || userProfile?.activeRole === 'dialers' || userProfile?.role === 'user';

  const groupedTemplates = useMemo(() => {
    const groups: { campaignId: string; campaignName: string; templates: any[] }[] = [];

    // For dialers, restrict selectable templates strictly to Outbound Outcome Templates
    if (isDialerUser) {
      const outboundCampaigns = campaigns.filter(c => {
        const cName = (c.name || '').toLowerCase();
        return cName.includes('outbound') || cName.includes('dialer') || cName.includes('outcome');
      });

      const linkedOutboundTemplateIds = new Set<string>();
      outboundCampaigns.forEach(c => {
        if (c.templateId) linkedOutboundTemplateIds.add(c.templateId);
        if (Array.isArray(c.emailTemplateIds)) {
          c.emailTemplateIds.forEach((id: string) => linkedOutboundTemplateIds.add(id));
        }
      });

      const outboundTemplates = templates.filter(t => {
        const tName = (t.name || '').toLowerCase();
        return (
          linkedOutboundTemplateIds.has(t.id) ||
          tName.startsWith('outbound') ||
          tName.includes('outbound -') ||
          tName.includes('outbound outcome') ||
          tName.includes('intro via email') ||
          tName.includes('express shipping + pud') ||
          tName.includes('shipping only')
        );
      });

      if (outboundTemplates.length > 0) {
        groups.push({
          campaignId: 'outbound_outcome_templates',
          campaignName: 'Outbound Outcome Templates',
          templates: outboundTemplates,
        });
      } else if (templates.length > 0) {
        groups.push({
          campaignId: 'outbound_outcome_templates',
          campaignName: 'Outbound Outcome Templates',
          templates: templates,
        });
      }
      return groups;
    }

    campaigns.forEach(camp => {
      const campName = (camp.name || '').toLowerCase();
      if (campName.includes('sales quotes') || campName.includes('quotes & sign up')) {
        return;
      }

      const campTemplates = templates.filter(t => camp.templateId === t.id || camp.emailTemplateIds?.includes(t.id));
      if (campTemplates.length > 0) {
        groups.push({
          campaignId: camp.id,
          campaignName: camp.name || 'Unnamed Campaign',
          templates: campTemplates,
        });
      }
    });

    const linkedTemplateIds = new Set([
      ...campaigns.map(c => c.templateId),
      ...campaigns.flatMap(c => c.emailTemplateIds || [])
    ]);
    const unlinkedTemplates = templates.filter(t => !linkedTemplateIds.has(t.id));
    if (unlinkedTemplates.length > 0) {
      groups.push({
        campaignId: 'unlinked',
        campaignName: 'Unlinked Templates',
        templates: unlinkedTemplates,
      });
    }

    return groups;
  }, [templates, campaigns, isDialerUser, userProfile, isSuperAdmin]);

  useEffect(() => {
    if (isEmailDialogOpen && isDialerUser && !selectedTemplateId && groupedTemplates.length > 0 && groupedTemplates[0].templates?.length > 0) {
      setSelectedTemplateId(groupedTemplates[0].templates[0].id);
    }
  }, [isEmailDialogOpen, isDialerUser, selectedTemplateId, groupedTemplates]);

  const handleSendSingleEmail = async () => {
    if (isFranchiseeRole(userProfile)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Franchisee users are not permitted to send emails from the lead profile.' });
      return;
    }
    if (!targetEmailAddress || !selectedTemplateId) {
      toast({ variant: 'destructive', title: 'Selection Error', description: 'Please enter a recipient email and select a template.' });
      return;
    }

    let finalSenderEmail: string | undefined = undefined;
    if (isDialerUser) {
      // Sender must strictly be the Account Manager assigned to this lead
      if (accountManagerEmail && accountManagerEmail.endsWith('@mailplus.com.au')) {
        finalSenderEmail = accountManagerEmail;
      } else if (lead.accountManagerAssigned && lead.accountManagerAssigned.includes('@mailplus.com.au')) {
        finalSenderEmail = lead.accountManagerAssigned;
      } else {
        finalSenderEmail = accountManagerEmail || 'sales@mailplus.com.au';
      }
    } else if (senderType === 'default') {
      const role = userProfile?.activeRole ? userProfile.activeRole.toLowerCase() : '';
      const isMatchedRole =
        role.includes('account manager') ||
        role.includes('sales manager') ||
        role.includes('customer success') ||
        role.includes('customer service') ||
        role.includes('marketing manager');

      const userEmail = user?.email || userProfile?.email;
      if (isMatchedRole && userEmail && userEmail.endsWith('@mailplus.com.au')) {
        finalSenderEmail = userEmail;
      } else {
        finalSenderEmail = 'customerservice@mailplus.com.au';
      }
    } else if (senderType === 'me') {
      if (user?.email && user.email.endsWith('@mailplus.com.au')) {
        finalSenderEmail = user.email;
      } else {
        toast({
          variant: 'destructive',
          title: 'Authorization Error',
          description: 'Your logged-in email address must belong to the @mailplus.com.au domain to send emails.'
        });
        return;
      }
    } else if (senderType === 'custom') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!customSenderEmail || !emailRegex.test(customSenderEmail) || !customSenderEmail.endsWith('@mailplus.com.au')) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: 'Please specify a valid custom sender email ending with @mailplus.com.au.'
        });
        return;
      }
      finalSenderEmail = customSenderEmail;
    }

    setIsSendingEmail(true);
    try {
      const response = await fetch('/api/campaigns/send-direct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadIds: [lead.id],
          templateId: selectedTemplateId,
          targetEmail: targetEmailAddress,
          cc: emailCcAddress || undefined,
          bcc: emailBccAddress || undefined,
          customSenderEmail: finalSenderEmail,
          customHtml: editableEmailBody,
          attachments: emailAttachments,
          customSubject: emailSubject,
          notifyOnOpen: emailNotifyOnOpen,
          notifyUserEmail: finalSenderEmail,
          senderUserId: userProfile?.uid || user?.uid,
          trackingCategory: 'marketing'
        })
      });

      const result = await response.json();
      if (result.success) {
        toast({
          title: 'Email Sent Successfully',
          description: `Template sent directly to ${targetEmailAddress}.`
        });

        // Refetch the lead profile to update activities
        try {
          await refreshLeadData();
        } catch (e) {
          console.error("Failed to refresh lead data:", e);
        }

        setIsEmailDialogOpen(false);
        setSelectedTemplateId('');
        setTargetEmailAddress('');
        setEmailCcAddress('');
        setEmailBccAddress('');
        setSenderType('default');
        setCustomSenderEmail('');
        setEditableEmailBody('');
        setEmailAttachments([]);
      } else {
        toast({
          variant: 'destructive',
          title: 'Send Failed',
          description: result.message || 'System failed to send the template email.'
        });
      }
    } catch (error: any) {
      console.error('Direct send error:', error);
      toast({
        variant: 'destructive',
        title: 'Network Error',
        description: error.message || 'Unable to connect to the bulk send API.'
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleForwardEmail = async () => {
    if (isFranchiseeRole(userProfile)) {
      toast({ variant: 'destructive', title: 'Permission Denied', description: 'Franchisee users are not permitted to forward emails.' });
      return;
    }
    if (!forwardEmailTarget || !forwardEmailTarget.includes('@')) {
      toast({ variant: 'destructive', title: 'Invalid Email', description: 'Please enter a valid email address.' });
      return;
    }
    setIsForwarding(true);
    try {
      const response = await fetch('/api/campaigns/send-custom-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: forwardEmailTarget,
          subject: `Fwd: ${forwardEmail.subject}`,
          html: `<div><p>---------- Forwarded message ---------</p><p>Subject: ${forwardEmail.subject}</p></div><br/>${forwardEmail.bodyHtml}`,
          customFrom: user?.email && user.email.endsWith('@mailplus.com.au') ? user.email : undefined
        })
      });
      const result = await response.json();
      if (result.success) {
        toast({ title: 'Success', description: 'Email forwarded successfully.' });
        setForwardEmail(null);
        setForwardEmailTarget('');
      } else {
        toast({ variant: 'destructive', title: 'Error', description: result.message || 'Failed to forward email.' });
      }
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Error', description: e.message || 'Network error.' });
    } finally {
      setIsForwarding(false);
    }
  };

  const handleEmailClick = (email: string) => {
    if (!email || isFranchiseeRole(userProfile)) return;
    setTargetEmailAddress(email);
    setIsEmailDialogOpen(true);
  };

  const handleFranchiseeLookup = async () => {
    if (!canChangeFranchisee(lead, userProfile, isSuperAdmin)) {
      const isSigned = isSignedCustomer(lead);
      toast({
        variant: 'destructive',
        title: 'Action Denied',
        description: isSigned
          ? 'For signed customers, only admins or superadmins can change the franchisee.'
          : 'You are not permitted to change lead franchisees.'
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
      const franchisees = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));
      const matches = franchisees.filter(f => {
        if (!f.territoryJson) return false;
        const leadCity = lead.address?.city?.toLowerCase().trim();
        const leadState = lead.address?.state?.toLowerCase().trim();
        const leadZip = lead.address?.zip?.toLowerCase().trim();

        if (!leadCity || !leadState || !leadZip) return false;

        return f.territoryJson.some((t: any) =>
          t.suburbs?.toLowerCase().trim() === leadCity &&
          t.state?.toLowerCase().trim() === leadState &&
          t.post_code?.toLowerCase().trim() === leadZip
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
    if (!canChangeFranchisee(lead, userProfile, isSuperAdmin)) {
      const isSigned = isSignedCustomer(lead);
      toast({
        variant: 'destructive',
        title: 'Action Denied',
        description: isSigned
          ? 'For signed customers, only admins or superadmins can change the franchisee.'
          : 'You are not permitted to change lead franchisees.'
      });
      return;
    }
    try {
      const franchiseeId = String(franchisee.internalId || franchisee.id);
      const oldFranchisee = lead.franchisee || 'Unassigned';
      const newFranchisee = franchisee.name;

      try {
        await logActivity(lead.id, {
          type: 'Update',
          notes: `Franchisee updated from "${oldFranchisee}" to "${newFranchisee}" (Internal ID: ${franchiseeId})`,
          author: userProfile?.displayName || userProfile?.email || 'System User'
        });
      } catch (actErr) {
        console.warn('[Activity Log Warning] Failed to log franchisee change activity:', actErr);
      }

      await updateLeadDetails(lead.id, lead, { franchisee: franchisee.name, franchisee_id: franchiseeId });
      setLead(prev => ({ ...prev, franchisee: franchisee.name, franchisee_id: franchiseeId }));

      // Sync updated franchisee with NetSuite Customer API (Script 1900)
      await sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: lead.customerEmail || '',
        phone: lead.customerPhone || '',
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: franchiseeId,
        prospectPlusId: lead.id,
        abn: (lead as any).abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      });

      toast({ title: 'Franchisee Updated', description: `Lead mapped to ${franchisee.name} and synced with NetSuite.` });
      setIsFranchiseeLookupOpen(false);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Update Error', description: 'Failed to update lead franchisee.' });
    }
  };

  if (userProfile && lead && !canFranchiseeAccessLead(lead, userProfile)) {
    return <AccessDenied customPageName={lead.companyName ? `Lead: ${lead.companyName}` : 'Lead Details'} />;
  }

  const isActionable = isLeadActionableForUser(lead, userProfile, isSuperAdmin);
  const isUserRole = userProfile?.activeRole === 'user' || userProfile?.activeRole?.toLowerCase() === 'user' || userProfile?.role === 'user';
  const { isSessionActive, sessionLeadIds: sessionLeads, sessionReturnUrl, endSession, trackLeadVisit, removeLeadFromSession } = useDialingSession();

  const [isRefreshing, setIsRefreshing] = useState(false);

  const refreshLead = useCallback(async (silent = false) => {
    if (!lead.id) return;
    if (!silent) setIsRefreshing(true);
    try {
      const updatedLead = await getLeadFromFirebase(lead.id, true);
      if (updatedLead) {
        setLead(updatedLead);
        if (!silent) {
          toast({
            title: "Profile Refreshed",
            description: "Lead profile data has been updated.",
          });
        }
      }
    } catch (error) {
      console.error("Failed to refresh lead:", error);
      if (!silent) {
        toast({
          variant: "destructive",
          title: "Refresh Failed",
          description: "Failed to reload lead profile data.",
        });
      }
    } finally {
      if (!silent) setIsRefreshing(false);
    }
  }, [lead.id, toast]);

  useEffect(() => {
    if (!lead || !lead.id) return;
    const am = lead.accountManagerAssigned || lead.salesRepAssigned;
    if (!am) {
      toast({
        variant: 'destructive',
        title: 'No Account Manager Assigned',
        description: 'This lead does not have an Account Manager or Sales Rep assigned. Please assign one to enable booking links.',
      });
    }
  }, [lead?.id, lead?.accountManagerAssigned, lead?.salesRepAssigned, toast]);

  const serviceTableHtml = useMemo(() => {
    if (!lead || !lead.services || lead.services.length === 0) {
      return '<p style="color: #718096; font-style: italic; font-size: 13px;">No services selected</p>';
    }
    return `
<table width="100%" border="0" cellpadding="10" cellspacing="0" style="border-collapse: collapse; margin-top: 15px; margin-bottom: 15px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 13px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
  <thead>
    <tr style="background-color: #075d7b; color: #ffffff; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;">
      <th align="left" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Service Name</th>
      <th align="left" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Frequency</th>
      <th align="right" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Rate</th>
    </tr>
  </thead>
  <tbody>
    ${lead.services.map((s: any) => {
      const match = serviceCatalog.find(item => item.code === s.name || item.name === s.name || item.id === s.name);
      const displayName = match?.netsuiteItemName || match?.code || match?.name || s.name;
      return `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 10px 12px; color: #2d3748; font-weight: 500;">${displayName}</td>
        <td style="padding: 10px 12px; color: #4a5568;">${Array.isArray(s.frequency) ? s.frequency.join(', ') : (s.frequency || '')}</td>
        <td align="right" style="padding: 10px 12px; color: #1a202c; font-weight: 600;">$${typeof s.rate === 'number' ? s.rate.toFixed(2) : parseFloat(String(s.rate || 0)).toFixed(2)}</td>
      </tr>`;
    }).join('')}
  </tbody>
</table>`;
  }, [lead?.services, serviceCatalog]);


  const productTableHtml = useMemo(() => {
    if (selectedProducts.length === 0) {
      return '<p style="color: #718096; font-style: italic; font-size: 13px;">No products selected</p>';
    }

    let html = `
<table width="100%" border="0" cellpadding="10" cellspacing="0" style="border-collapse: collapse; margin-top: 15px; margin-bottom: 15px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 13px; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
  <thead>
    <tr style="background-color: #075d7b; color: #ffffff; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;">
      <th align="left" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Product</th>
      <th align="left" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Weight</th>
      <th align="right" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Base Price (Inc. GST)</th>
      <th align="right" style="padding: 10px 12px; font-weight: 600; background-color: #075d7b; color: #ffffff;">Total (Inc. Fuel Surcharge & GST)</th>
    </tr>
  </thead>
  <tbody>
    `;

    const sortedSelected = [...products.filter(p => selectedProducts.includes(p.id))].sort((a, b) => {
      const parseWeight = (p: any) => {
        const weightStr = String(p.productWeight || p.weightRange || p.weight || '');
        const match = weightStr.match(/(\d+(?:\.\d+)?)\s*kg/i);
        return match ? parseFloat(match[1]) : 999;
      };
      return parseWeight(a) - parseWeight(b);
    });

    sortedSelected.forEach(p => {
      const basePrice = Number(p.salesPriceIncGst || Number(p.salesPriceExcGst || 0) * 1.1);
      const surchargePerc = surchargeRates ? (p.deliverySpeed?.toLowerCase() === 'premium' ? surchargeRates.premium : (p.deliverySpeed?.toLowerCase() === 'express' ? surchargeRates.express : 0)) : 12.5;
      const surchargeAmt = basePrice * (surchargePerc / 100);
      const totalVal = basePrice + surchargeAmt;

      html += `
      <tr style="border-bottom: 1px solid #edf2f7;">
        <td style="padding: 10px 12px; color: #2d3748; font-weight: 500;">${p.name || p.id}</td>
        <td style="padding: 10px 12px; color: #4a5568;">${p.productWeight || p.weightRange || p.weight || '-'}</td>
        <td align="right" style="padding: 10px 12px; color: #1a202c; font-weight: 600;">$${basePrice.toFixed(2)}</td>
        <td align="right" style="padding: 10px 12px; color: #1a202c; font-weight: bold;">$${totalVal.toFixed(2)}</td>
      </tr>`;
    });

    html += `</tbody></table>`;
    return html;
  }, [products, selectedProducts, surchargeRates]);


  const bulkEmailPreviewBody = useMemo(() => {
    if (!selectedTemplateId) return '';
    const selectedTemplate = templates.find(t => t.id === selectedTemplateId);
    const rawBody = selectedTemplate?.body || selectedTemplate?.htmlContent || selectedTemplate?.content || '';
    let parsedBody = rawBody;
    if (lead) {
      const leadData = lead as any;
      const targetEmailFirst = (targetEmailAddress || '').split(',')[0].trim().toLowerCase();
      const matchedContact = lead.contacts?.find((c: any) => c.email && c.email.toLowerCase().trim() === targetEmailFirst);
      const primaryContact = matchedContact || lead.contacts?.find((c: any) => c.isPrimary) || (lead.contacts?.[0] || null);
      const contactName = matchedContact?.name || primaryContact?.name || leadData.contactPersonName || leadData.contactName || leadData.displayName || 'Valued Customer';
      const contactFirstName = contactName.split(' ')[0] || 'Valued Customer';
      const localMilePlusAuthLink = primaryContact?.localMilePlusAuthLink || '';

      const franName = franchiseeDetails?.name || franchiseeDetails?.mainContact || leadData.franchisee || 'MailPlus';
      const franContact = franchiseeDetails?.mainContact || franchiseeDetails?.name || leadData.franchisee || 'MailPlus';
      const franEmail = franchiseeDetails?.email || '';
      const franMobile = franchiseeDetails?.mobile || franchiseeDetails?.phone || franchiseeDetails?.mainContactPhone || '';

      const rawStartDate = leadData.services?.[0]?.startDate;
      const formattedStartDate = rawStartDate ? format(new Date(rawStartDate), 'dd/MM/yyyy') : '';
      const localMileLink = leadData.localMileRegistrationLink || (leadData.id ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(leadData.id)}` : '');
      const localMileActivationLink = primaryContact?.localMilePlusAuthLink || leadData.localMileActivationLink || localMileLink;
      const localMileSecurityCode = primaryContact?.securityCode || leadData.securityCode || leadData.localMileSecurityCode || '';
      const sofPublicLink = leadData.sofLink || (leadData as any).standingOrderFormLink || (leadData.id ? `https://prospectplus.com.au/sof/${encryptLeadId(leadData.id)}` : '');
      const amName = leadData.accountManagerAssigned || leadData.salesRepAssigned || '';

      parsedBody = replaceTemplatePlaceholders(parsedBody, {
        lead: leadData,
        contact: { ...primaryContact, name: contactName, firstName: contactFirstName, localMilePlusAuthLink },
        accountManager: {
          name: amName,
          email: accountManagerEmail,
          mobile: accountManagerMobile,
          calendly: accountManagerCalendly
        },
        currentUser: {
          name: extractUserName(userProfile || user),
          aircallNumber: extractUserAircallNumber(userProfile)
        },
        fuelSurchargeRate: currentFuelSurchargeRate,
        salesRep: leadData.salesRepAssigned || amName || userProfile?.displayName || userProfile?.firstName || 'Representative',
        franchisee: {
          name: franName,
          mainContact: franContact,
          email: franEmail,
          mobile: franMobile
        },
        scheduledServiceDate: formattedStartDate,
        customLinks: {
          localMileLink,
          localMileActivationLink,
          localMileSecurityCode,
          sofLink: sofPublicLink,
          acceptUrl: leadData.acceptUrl || ''
        }
      });

      parsedBody = parsedBody.replace(/\{\{Receiver\.Name\}\}/gi, leadData.receiverDetails?.name || '');
      parsedBody = parsedBody.replace(/\{\{Receiver\.CompanyName\}\}/gi, leadData.receiverDetails?.companyName || leadData.receiverDetails?.company || leadData.receiverCompanyName || '');
      parsedBody = parsedBody.replace(/\{\{Receiver\.Company\}\}/gi, leadData.receiverDetails?.companyName || leadData.receiverDetails?.company || leadData.receiverCompanyName || '');
      parsedBody = parsedBody.replace(/\{\{Receiver\.FullAddress\}\}/gi, leadData.receiverDetails?.address || '');
      parsedBody = parsedBody.replace(/\{\{Ticket\.Number\}\}/gi, leadData.ticketNumber || '');
      parsedBody = parsedBody.replace(/\{\{Tracking\.ID\}\}/gi, leadData.trackingIdentifier || '');
      const pkgCode = leadData.packageCode || leadData.packages?.code || leadData.packageInfo?.code || leadData.trackingIdentifier || '';
      const connoteNum = leadData.connoteNumber || leadData.connote_number || leadData.packages?.connote_number || leadData.packageInfo?.connoteNumber || '';
      parsedBody = parsedBody.replace(/\{\{Packages\.Code\}\}/gi, pkgCode);
      parsedBody = parsedBody.replace(/\{\{Package\.Code\}\}/gi, pkgCode);
      parsedBody = parsedBody.replace(/\{\{packages\.code\}\}/gi, pkgCode);
      parsedBody = parsedBody.replace(/\{\{package\.code\}\}/gi, pkgCode);
      parsedBody = parsedBody.replace(/\{\{Packages\.ConnoteNumber\}\}/gi, connoteNum);
      parsedBody = parsedBody.replace(/\{\{Package\.ConnoteNumber\}\}/gi, connoteNum);
      parsedBody = parsedBody.replace(/\{\{packages\.connote_number\}\}/gi, connoteNum);
      parsedBody = parsedBody.replace(/\{\{package\.connote_number\}\}/gi, connoteNum);
      parsedBody = parsedBody.replace(/\{\{unsubscribe_link\}\}/gi, '#');
      parsedBody = parsedBody.replace(/\{\{unsubscribe_url\}\}/gi, '#');
      parsedBody = parsedBody.replace(/\{\{Service\.Table\}\}/gi, serviceTableHtml);
      parsedBody = parsedBody.replace(/\{\{Product\.Table\}\}/gi, productTableHtml);
      parsedBody = parsedBody.replace(/\{\{products_table\}\}/gi, productTableHtml);
      parsedBody = parsedBody.replace(/\{\{products_details_html\}\}/gi, productTableHtml);
    }
    return parsedBody;
  }, [selectedTemplateId, templates, lead, userProfile, accountManagerMobile, accountManagerCalendly, accountManagerEmail, serviceTableHtml, productTableHtml, franchiseeDetails, targetEmailAddress]);

  useEffect(() => {
    setEditableEmailBody(bulkEmailPreviewBody);
  }, [bulkEmailPreviewBody]);

  useEffect(() => {
    if (selectedTemplateId) {
      const selectedTemplate = templates.find(t => t.id === selectedTemplateId);
      if (selectedTemplate?.subject) {
        let subject = selectedTemplate.subject;
        const targetEmailFirst = (targetEmailAddress || '').split(',')[0].trim().toLowerCase();
        const matchedContact = lead?.contacts?.find((c: any) => c.email && c.email.toLowerCase().trim() === targetEmailFirst);
        const primaryContact = matchedContact || lead?.contacts?.find((c: any) => c.isPrimary) || (lead?.contacts?.[0] || null);
        const contactName = matchedContact?.name || primaryContact?.name || (lead as any)?.contactPersonName || (lead as any)?.contactName || 'Valued Customer';
        const contactFirstName = contactName.split(' ')[0] || 'Valued Customer';

        const franName = franchiseeDetails?.name || franchiseeDetails?.mainContact || (lead as any)?.franchisee || 'MailPlus';
        const franContact = franchiseeDetails?.mainContact || franchiseeDetails?.name || (lead as any)?.franchisee || 'MailPlus';
        const franEmail = franchiseeDetails?.email || '';
        const franMobile = franchiseeDetails?.mobile || franchiseeDetails?.phone || '';

        const amName = (lead as any)?.accountManagerAssigned || (lead as any)?.salesRepAssigned || '';

        subject = subject.replace(/\{\{Contact\.Name\}\}/gi, contactName);
        subject = subject.replace(/\{\{Contact\.FirstName\}\}/gi, contactFirstName);
        subject = subject.replace(/\{\{contact_name\}\}/gi, contactName);
        subject = subject.replace(/\{\{contact_first_name\}\}/gi, contactFirstName);
        subject = subject.replace(/\{\{Company\.Name\}\}/gi, (lead as any)?.companyName || '');
        subject = subject.replace(/\{\{company_name\}\}/gi, (lead as any)?.companyName || '');
        subject = subject.replace(/\{\{AccountManager\.Name\}\}/gi, amName);
        subject = subject.replace(/\{\{account_manager_name\}\}/gi, amName);
        subject = subject.replace(/\{\{AccountManager\.Email\}\}/gi, accountManagerEmail);
        subject = subject.replace(/\{\{account_manager_email\}\}/gi, accountManagerEmail);
        subject = subject.replace(/\{\{SalesRep\.Name\}\}/gi, (lead as any)?.salesRepAssigned || amName || userProfile?.displayName || 'Representative');
        subject = subject.replace(/\{\{sales_rep_name\}\}/gi, (lead as any)?.salesRepAssigned || amName || userProfile?.displayName || 'Representative');
        subject = subject.replace(/\{\{Franchisee\.Name\}\}/gi, franName);
        subject = subject.replace(/\{\{franchisee_name\}\}/gi, franName);
        subject = subject.replace(/\{\{Franchisee\.MainContact\}\}/gi, franContact);
        subject = subject.replace(/\{\{Franchisee\.ContactName\}\}/gi, franContact);
        subject = subject.replace(/\{\{Franchisee\.Email\}\}/gi, franEmail);
        subject = subject.replace(/\{\{franchisee_email\}\}/gi, franEmail);
        subject = subject.replace(/\{\{Franchisee\.Mobile\}\}/gi, franMobile);
        subject = subject.replace(/\{\{franchisee_mobile\}\}/gi, franMobile);

        setEmailSubject(subject);
      } else {
        setEmailSubject('');
      }
    } else {
      setEmailSubject('');
    }
  }, [selectedTemplateId, templates, lead, franchiseeDetails, userProfile, targetEmailAddress, accountManagerEmail]);

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingAttachment(true);
    try {
      const storageRef = ref(storage, `emails/attachments/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const downloadURL = await getDownloadURL(storageRef);

      setEmailAttachments((prev) => [...prev, { name: file.name, url: downloadURL }]);
      toast({ title: 'Attachment Added', description: `${file.name} attached successfully.` });
    } catch (err) {
      console.error(err);
      toast({ variant: 'destructive', title: 'Upload Failed', description: 'Failed to upload attachment.' });
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const removeAttachment = (url: string) => {
    setEmailAttachments((prev) => prev.filter((a) => a.url !== url));
  };

  const resetEmailDialog = () => {
    setIsEmailDialogOpen(false);
    setSelectedTemplateId('');
    setTargetEmailAddress('');
    setEmailCcAddress('');
    setEmailBccAddress('');
    setEmailSubject('');
    setSenderType('default');
    setCustomSenderEmail('');
    setEditableEmailBody('');
    setEmailAttachments([]);
    setSelectedProducts([]);
    setPricePlan('Premium Merchant');
  };

  const { contacts = [], activity: activities = [], notes = [], transcripts = [], tasks = [], appointments = [] } = lead;

  useEffect(() => {
    if (!lead?.id) return;
    const colName = isCompanyProfile ? 'companies' : 'leads';
    const q = query(collection(firestore, colName, lead.id, 'shipMateJobs'));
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
  }, [lead?.id, isCompanyProfile]);

  const fetchLocalMileStatus = useCallback(async () => {
    if (!lead?.id) return;
    try {
      setLoadingLocalMileStatus(true);
      const res = await fetch(`/api/localmile/company-status?companyId=${encodeURIComponent(lead.id)}`);
      if (res.ok) {
        const data = await res.json();
        setLocalMileStatus(data);
      }
    } catch (e) {
      console.warn('[LeadProfile] Failed to fetch LocalMile status:', e);
    } finally {
      setLoadingLocalMileStatus(false);
    }
  }, [lead?.id]);

  const handleSyncAddressWithLocalMile = async () => {
    if (!lead?.id) return;
    setIsSyncingLocalMileAddress(true);
    try {
      const res = await fetch('/api/localmile/sync-address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: lead.id,
          syncedBy: userProfile?.displayName || userProfile?.name || 'ProspectPlus Staff',
          address: lead.address,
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
  };

  useEffect(() => {
    if (!lead?.id) return;
    const isSigned = isCompanyProfile || lead.status === 'Won' || lead.customerStatus === 'Won' || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed';
    if (isSigned || lead.hasCreatedJob || lead.localMileTrialsRemaining !== undefined || lead.status?.includes('LocalMile') || lead.customerStatus?.includes('LocalMile') || lead.jobCount !== undefined || lead.lastLocalMileJobCreatedAt) {
      fetchLocalMileStatus();
    }
  }, [lead?.id, isCompanyProfile, lead?.status, lead?.customerStatus, lead?.hasCreatedJob, lead?.localMileTrialsRemaining, lead?.jobCount, lead?.lastLocalMileJobCreatedAt, fetchLocalMileStatus]);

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

  useEffect(() => {
    const fetchInvoices = async () => {
      if (!lead.id || activeTab !== 'invoices' || invoicesLoaded) return;
      setLoadingInvoices(true);
      try {
        const primaryCol = isCompanyProfile ? 'companies' : 'leads';
        let invoicesSnapshot = await getDocs(query(collection(firestore, primaryCol, lead.id, 'invoices')));
        if (invoicesSnapshot.empty && !isCompanyProfile) {
          try {
            const fallbackSnapshot = await getDocs(query(collection(firestore, 'companies', lead.id, 'invoices')));
            if (!fallbackSnapshot.empty) {
              invoicesSnapshot = fallbackSnapshot;
            }
          } catch (e) {
            // ignore
          }
        }
        const invoicesData = invoicesSnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        // Sort with robust date parsing so the latest invoice is always on top
        invoicesData.sort(compareInvoicesByDateDesc);
        setInvoices(invoicesData);
        setInvoicesLoaded(true);
      } catch (error) {
        console.error("Failed to fetch invoices:", error);
      } finally {
        setLoadingInvoices(false);
      }
    };

    fetchInvoices();
  }, [lead.id, isCompanyProfile, activeTab, invoicesLoaded, compareInvoicesByDateDesc]);

  useEffect(() => {
    const fetchDebtNotes = async () => {
      if (!lead?.id || activeTab !== 'invoices') return;
      const isAllowed = Boolean(
        canAccessDebtManagement(userProfile, isSuperAdmin) ||
        (isFranchiseeRole(userProfile) && canFranchiseeAccessLead(lead, userProfile))
      );
      if (!isAllowed) return;

      setLoadingDebtNotes(true);
      try {
        const res = await fetch(`/api/debt-management?notesForCompany=${encodeURIComponent(lead.id)}`, {
          headers: {
            'x-user-uid': user?.uid || '',
            'x-user-role': userProfile?.activeRole || userProfile?.role || '',
            'x-user-email': user?.email || '',
          },
        });
        if (res.ok) {
          const d = await res.json();
          setDebtNotes(d.notes || []);
          setDebtLastContact({
            lastContactedAt: d.lastContactedAt || null,
            lastContactOutcome: d.lastContactOutcome || null,
            lastContactedBy: d.lastContactedBy || null,
          });
        } else {
          setDebtNotes([]);
          setDebtLastContact(null);
        }
      } catch (err) {
        console.error('Failed to fetch debt notes in profile:', err);
        setDebtNotes([]);
      } finally {
        setLoadingDebtNotes(false);
      }
    };

    fetchDebtNotes();
  }, [lead?.id, activeTab, userProfile, isSuperAdmin, lead, user?.uid, user?.email]);



  const handleEndSession = useCallback(async () => {
    await endSession();
  }, [endSession]);



  const checkContactPortalAccess = async (contact: Contact): Promise<ReturnType<typeof getContactPortalAccess>> => {
    const localAccess = getContactPortalAccess(contact);
    const cleanEmail = (contact.email || '').trim();
    if (!cleanEmail) return localAccess;

    try {
      const res = await fetch('/api/contacts/check-portal-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      if (!res.ok) return localAccess;
      const data = await res.json();
      const hasLocalMile = Boolean(data?.inLocalMile) || localAccess.hasLocalMile;
      const hasShipMate = Boolean(data?.inShipMate) || localAccess.hasShipMate;
      const platforms: string[] = [];
      if (hasLocalMile) platforms.push('LocalMile');
      if (hasShipMate) platforms.push('ShipMate');
      return {
        hasLocalMile,
        hasShipMate,
        hasAnyAccess: hasLocalMile || hasShipMate,
        platforms,
        platformLabel: platforms.join(' & '),
      };
    } catch {
      return localAccess;
    }
  };

  const handleRequestEditContact = async (contact: Contact) => {
    if ((isCompanyProfile || isSignedCustomer(lead)) && !canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'Only Admins and Superadmins can edit contacts for signed customers.',
      });
      return;
    }
    setCheckingContactPortalAction({ contactId: contact.id, action: 'edit' });
    try {
      const portal = await checkContactPortalAccess(contact);
      if (portal.hasAnyAccess) {
        setPendingPortalAction({ contact, action: 'edit', portal });
      } else {
        setEditContactPortalResult(portal);
        setContactToEdit(contact);
      }
    } finally {
      setCheckingContactPortalAction(null);
    }
  };

  const handleRequestDeleteContact = async (contact: Contact) => {
    if ((isCompanyProfile || isSignedCustomer(lead)) && !canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'Only Admins and Superadmins can delete contacts for signed customers.',
      });
      return;
    }
    setCheckingContactPortalAction({ contactId: contact.id, action: 'delete' });
    try {
      const portal = await checkContactPortalAccess(contact);
      if (portal.hasAnyAccess && !canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin)) {
        setPendingPortalAction({ contact, action: 'delete', portal });
        return;
      }
      setDeleteContactPortalResult(portal);
      setAcknowledgePortalDelete(false);
      setContactToDelete(contact);
    } finally {
      setCheckingContactPortalAction(null);
    }
  };

  const handleDeleteContact = async () => {
    if (!contactToDelete || !contactToDelete.id) return;
    const isAdminUser = canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin);
    if ((isCompanyProfile || isSignedCustomer(lead)) && !isAdminUser) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'Only Admins and Superadmins can delete contacts for signed customers.',
      });
      setContactToDelete(null);
      setAcknowledgePortalDelete(false);
      setDeleteContactPortalResult(null);
      return;
    }
    const effectivePortal = deleteContactPortalResult ?? getContactPortalAccess(contactToDelete);
    if (effectivePortal.hasAnyAccess && !isAdminUser) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: `Only Admins and Superadmins can delete contacts with ${effectivePortal.platformLabel} access.`,
      });
      setContactToDelete(null);
      setAcknowledgePortalDelete(false);
      setDeleteContactPortalResult(null);
      return;
    }
    setIsDeletingContact(true);
    try {
      const col = isCompanyProfile ? 'companies' : 'leads';
      await deleteContactFromLead(lead.id, contactToDelete.id, contactToDelete.name, col);
      setLead(prev => ({
        ...prev,
        contacts: prev.contacts?.filter(c => c.id !== contactToDelete?.id)
      }));
      toast({ title: 'Contact Deleted', description: 'The contact has been removed.' });

      logActivity(lead.id, {
        type: 'Update',
        notes: `Deleted contact: ${contactToDelete.name}`,
        author: user?.displayName || 'System'
      }, col);

    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: error.message || 'Failed to delete contact' });
    } finally {
      setIsDeletingContact(false);
      setContactToDelete(null);
      setAcknowledgePortalDelete(false);
      setDeleteContactPortalResult(null);
    }
  };

  const handleNextLead = useCallback(() => {
    setShowPostCallDialog(false);

    const currentIndex = sessionLeads.indexOf(lead.id);
    let nextLeadId: string | null = null;

    if (currentIndex !== -1 && currentIndex < sessionLeads.length - 1) {
      nextLeadId = sessionLeads[currentIndex + 1];
    }

    removeLeadFromSession(lead.id);
    const remainingLeads = sessionLeads.filter(id => id !== lead.id);

    if (nextLeadId) {
      setLoadingNextLead(true);
      router.push(`/leads/${nextLeadId}`);
    } else if (remainingLeads.length > 0) {
      setLoadingNextLead(true);
      router.push(`/leads/${remainingLeads[0]}`);
    } else {
      toast({ title: 'Session Complete', description: 'You have reached the end of your dialing list.' });
      handleEndSession();
    }
  }, [lead.id, sessionLeads, router, toast, handleEndSession, removeLeadFromSession]);

  useEffect(() => {
    setLead(initialLead);
    setIsDismissed(Boolean(initialLead.ignoreDuplicateWarning));
    setCompanyInsights(initialLead.companyInsights || []);
    const visitNoteId = initialLead.visitNoteID;
    if (visitNoteId) {
      setIsDiscoveryLoading(true);
      const noteRef = doc(firestore, 'visitnotes', visitNoteId);
      getDoc(noteRef).then(noteSnap => {
        if (noteSnap.exists()) {
          setLinkedVisitNote({ id: noteSnap.id, ...noteSnap.data() } as VisitNote);
        }
      }).finally(() => setIsDiscoveryLoading(false));
    }

    getScfRecords(initialLead.id).then(records => setScfLinks(records)).catch(console.error);

    if (isSessionActive && initialLead?.id) {
      trackLeadVisit(initialLead.id);
    }
  }, [initialLead, isSessionActive, trackLeadVisit]);



  useEffect(() => {
    const fetchAusPostMapping = async () => {
      setIsAusPostLoading(true);
      try {
        const leadCity = lead.address?.city?.toLowerCase().trim();
        const leadState = lead.address?.state?.toLowerCase().trim();
        const leadZip = lead.address?.zip?.toLowerCase().trim();

        const matchLpo = async (parent_lpo_id: string) => {
          setAusPostParentLpoId(parent_lpo_id);
          try {
            const companyData = await getCompanyFromFirebase(parent_lpo_id, true);
            if (companyData) {
              setAusPostLpoCompany(companyData);
              if (companyData.companyName) {
                setAusPostLpoName(companyData.companyName);
              }
            }

            const res = await fetch(`/api/lpo/${parent_lpo_id}`);
            const data = await res.json();
            if (data.success) {
              if (data.name && (!companyData || !companyData.companyName)) {
                setAusPostLpoName(data.name);
              }
              setLpoConnectActive(!!data.isActive);
            } else {
              setLpoConnectActive(false);
            }
          } catch (err) {
            console.error("Error fetching LPO details:", err);
            setLpoConnectActive(false);
          }
        };

        // First priority: assigned franchisee - fetch only that franchisee
        if (lead.franchisee_id) {
          let assignedFranchisee = null;
          const fDoc = await getDoc(doc(firestore, 'franchisees', lead.franchisee_id));
          if (fDoc.exists()) {
            assignedFranchisee = { id: fDoc.id, ...fDoc.data() } as any;
          } else {
            const q = query(collection(firestore, 'franchisees'), where('internalId', '==', lead.franchisee_id));
            const qSnap = await getDocs(q);
            if (!qSnap.empty) {
              const d = qSnap.docs[0];
              assignedFranchisee = { id: d.id, ...d.data() } as any;
            }
          }

          if (assignedFranchisee && assignedFranchisee.ausPostSuburbsJson && assignedFranchisee.ausPostSuburbsJson.length > 0) {
            // Try to match address within the assigned franchisee
            if (leadCity && leadState && leadZip) {
              const match = assignedFranchisee.ausPostSuburbsJson.find((t: any) =>
                t.suburbs?.toLowerCase().trim() === leadCity &&
                t.state?.toLowerCase().trim() === leadState &&
                t.post_code?.toLowerCase().trim() === leadZip
              );
              if (match && match.parent_lpo_id) {
                await matchLpo(match.parent_lpo_id);
                return;
              }
            }
            // Fallback: first LPO of the assigned franchisee
            const firstMatch = assignedFranchisee.ausPostSuburbsJson.find((t: any) => t.parent_lpo_id);
            if (firstMatch && firstMatch.parent_lpo_id) {
              await matchLpo(firstMatch.parent_lpo_id);
              return;
            }
          }
        }

        // Second priority: search all franchisees if we have an address
        if (!leadCity || !leadState || !leadZip) {
          setAusPostParentLpoId(null);
          setAusPostLpoName(null);
          setAusPostLpoCompany(null);
          setLpoConnectActive(false);
          return;
        }

        const snap = await getDocs(collection(firestore, 'franchisees'));
        const franchisees = snap.docs.map(doc => ({ id: doc.id, ...doc.data() } as any));

        for (const f of franchisees) {
          if (f.ausPostSuburbsJson) {
            const match = f.ausPostSuburbsJson.find((t: any) =>
              t.suburbs?.toLowerCase().trim() === leadCity &&
              t.state?.toLowerCase().trim() === leadState &&
              t.post_code?.toLowerCase().trim() === leadZip
            );
            if (match && match.parent_lpo_id) {
              await matchLpo(match.parent_lpo_id);
              return;
            }
          }
        }

        // No match found
        setAusPostParentLpoId(null);
        setAusPostLpoName(null);
        setAusPostLpoCompany(null);
        setLpoConnectActive(false);
      } catch (error) {
        console.error("Failed to fetch AusPost mapping", error);
      } finally {
        setIsAusPostLoading(false);
      }
    };
    fetchAusPostMapping();
  }, [lead.address, lead.franchisee_id]);

  useEffect(() => {
    if (!lead?.id) return;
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

        // 1. Direct field check
        const directId = lead.lpoLeadId || lead.linkedLpoLeadId || (lead as any).parent_lpo_id;
        if (directId) {
          const docSnap = await getDoc(doc(firestore, 'lpo_leads', directId));
          if (docSnap.exists()) {
            setLinkedLpoDoc(buildLpoData(docSnap.id, docSnap.data()));
            return;
          }
        }

        // 2. Query lpo_leads where createdParentLeadId == lead.id
        const q1 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', lead.id));
        const snap1 = await getDocs(q1);
        if (!snap1.empty) {
          const d = snap1.docs[0];
          setLinkedLpoDoc(buildLpoData(d.id, d.data()));
          return;
        }

        // 3. Query lpo_leads where createdChildLeadIds array-contains lead.id
        const q2 = query(collection(firestore, 'lpo_leads'), where('createdChildLeadIds', 'array-contains', lead.id));
        const snap2 = await getDocs(q2);
        if (!snap2.empty) {
          const d = snap2.docs[0];
          setLinkedLpoDoc(buildLpoData(d.id, d.data()));
          return;
        }

        // 4. Query lpo_leads where linkedLeadId == lead.id
        const q3 = query(collection(firestore, 'lpo_leads'), where('linkedLeadId', '==', lead.id));
        const snap3 = await getDocs(q3);
        if (!snap3.empty) {
          const d = snap3.docs[0];
          setLinkedLpoDoc(buildLpoData(d.id, d.data()));
          return;
        }

        // 5. Query lpo_leads where createdParentLeadId == lead.parentLeadId (for child leads)
        if (lead.parentLeadId) {
          const q4 = query(collection(firestore, 'lpo_leads'), where('createdParentLeadId', '==', lead.parentLeadId));
          const snap4 = await getDocs(q4);
          if (!snap4.empty) {
            const d = snap4.docs[0];
            setLinkedLpoDoc(buildLpoData(d.id, d.data()));
            return;
          }
        }
      } catch (err) {
        console.warn('Error fetching linked LPO lead document:', err);
      }
    };
    fetchLinkedLpoLead();
  }, [lead?.id, lead?.lpoLeadId, lead?.linkedLpoLeadId, (lead as any)?.parent_lpo_id, lead?.parentLeadId]);

  // LPO.Plus Provisioning state & Suburb Validation for Parent Leads
  const [isProvisioningLpoPlus, setIsProvisioningLpoPlus] = useState(false);
  const [lpoSuburbs, setLpoSuburbs] = useState<any[]>([]);
  const [loadingLpoSuburbs, setLoadingLpoSuburbs] = useState(false);
  const [lpoDbRecord, setLpoDbRecord] = useState<{
    existsInLpoCollection: boolean;
    isActive: boolean;
    hasLoggedIn?: boolean;
    userEmail?: string | null;
  } | null>(null);

  const isLpoParentLeadDoc = Boolean(
    lead?.isParentLead ||
    lead?.bucket === 'lpo_network' ||
    lead?.bucket === 'lpo_plus' ||
    lead?.source === 'LPO Lead Conversion' ||
    lead?.leadSource === 'LPO Expressions of Interest' ||
    lead?.lpoLeadId ||
    lead?.linkedLpoLeadId ||
    (lead as any)?.parent_lpo_id ||
    lead?.companyName?.includes(' - Parent') ||
    linkedLpoDoc
  );

  // Check if LPO document already exists in lpoconnect 'lpo' collection
  useEffect(() => {
    if (!lead?.id || !isLpoParentLeadDoc) return;
    let cancelled = false;
    fetch(`/api/lpo/${encodeURIComponent(lead.id)}`)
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

        // Auto-heal stale notUsingLpoPlus flag or missing lpoPlusStatus if already in lpoconnect DB
        if (exists && active && ((lead as any).notUsingLpoPlus || (lead as any).not_using_lpo_plus || lead.lpoPlusStatus !== 'Provisioned')) {
          const targetCol = isCompanyProfile ? 'companies' : 'leads';
          updateDoc(doc(firestore, targetCol, lead.id), {
            lpoPlusStatus: 'Provisioned',
            notUsingLpoPlus: false,
          }).catch(() => { });
          setLead((prev: any) =>
            prev ? { ...prev, lpoPlusStatus: 'Provisioned', notUsingLpoPlus: false, not_using_lpo_plus: false } : prev
          );
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [lead?.id, isLpoParentLeadDoc, isCompanyProfile]);

  useEffect(() => {
    if (!lead?.id || !isLpoParentLeadDoc) return;

    async function checkLpoSuburbs() {
      setLoadingLpoSuburbs(true);
      try {
        const franchiseeRefs = new Set<string>();
        const parentLpoId = (lead as any).ausPostParentLpoId || lead.lpoLeadId || lead.linkedLpoLeadId || lead.id;
        const extractedSuburbs: any[] = [];

        if (lead.franchisee_id) franchiseeRefs.add(String(lead.franchisee_id));
        if ((lead as any).franchiseeInternalId) franchiseeRefs.add(String((lead as any).franchiseeInternalId));
        if ((lead as any).franchisee) franchiseeRefs.add(String((lead as any).franchisee));

        // Check linkedFranchisees array on lead
        const linkedFrans = (lead as any).linkedFranchisees;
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

        // Check linkedFranchiseeIds array on lead
        const linkedFranIds = (lead as any).linkedFranchiseeIds;
        if (Array.isArray(linkedFranIds)) {
          linkedFranIds.forEach((id: any) => {
            if (id) franchiseeRefs.add(String(id));
          });
        }

        // Candidate parent IDs to match child companies / leads
        const parentIdSet = new Set<string>();
        if (lead.id) parentIdSet.add(String(lead.id));
        if ((lead as any).internalId) parentIdSet.add(String((lead as any).internalId));
        if ((lead as any).prospectPlusId) parentIdSet.add(String((lead as any).prospectPlusId));
        if (lead.lpoLeadId) parentIdSet.add(String(lead.lpoLeadId));
        if ((lead as any).linkedLpoLeadId) parentIdSet.add(String((lead as any).linkedLpoLeadId));
        if ((lead as any).ausPostParentLpoId) parentIdSet.add(String((lead as any).ausPostParentLpoId));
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

        // Deduplicate by suburb|state|post_code as in mp_sl2.0_resync_lpo.js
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
        console.error('Error checking LPO franchisee suburbs in lead profile:', err);
      } finally {
        setLoadingLpoSuburbs(false);
      }
    }

    checkLpoSuburbs();
  }, [lead?.id, isLpoParentLeadDoc]);

  const handleProvisionLpoPlus = async () => {
    if (!lead || lpoSuburbs.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Suburbs Required',
        description: 'Linked franchisee does not have active Australia Post suburb mappings (ausPostSuburbsJson).'
      });
      return;
    }

    setIsProvisioningLpoPlus(true);
    try {
      const primaryContact = lead.contacts?.find((c: any) => c.isPrimary) || lead.contacts?.[0];
      const nameParts = (primaryContact?.name || lead.companyName || 'LPO Contact').trim().split(' ');
      const firstName = primaryContact?.firstName || nameParts[0] || 'LPO';
      const lastName = primaryContact?.lastName || nameParts.slice(1).join(' ') || 'Contact';
      const email = primaryContact?.email || lead.customerServiceEmail || '';
      const phone = primaryContact?.phone || lead.customerPhone || '';

      const res = await fetch('/api/lpo-plus/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          netsuiteId: lead.id, // Document ID matches ProspectPlus Parent Lead Doc ID!
          lpoName: lead.companyName,
          contactFirstName: firstName,
          contactLastName: lastName,
          contactEmail: email,
          contactPhone: phone,
          defaultPassword: 'MailPlus2026!',
          address1: lead.address?.address1 || '',
          street: lead.address?.street || lead.street || '',
          city: lead.address?.city || lead.city || '',
          state: lead.address?.state || lead.state || '',
          zip: lead.address?.zip || lead.zip || '',
          latitude: lead.address?.lat ?? lead.latitude ?? '',
          longitude: lead.address?.lng ?? lead.longitude ?? '',
          ampoRate: (lead as any).ampoRate || '0',
          pmpoRate: (lead as any).pmpoRate || '0',
          packageRate: (lead as any).packageRate || '0',
          additionalBagRate: (lead as any).additionalBagRate || '0',
          territorySuburbs: lpoSuburbs
        })
      });

      const data = await res.json();
      if (data.success) {
        const targetCollection = isCompanyProfile ? 'companies' : 'leads';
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
          const docRef = doc(firestore, targetCollection, lead.id);
          await setDoc(docRef, updatedFields, { merge: true });

          try {
            const counterpartCollection = isCompanyProfile ? 'leads' : 'companies';
            const counterpartRef = doc(firestore, counterpartCollection, lead.id);
            const counterpartSnap = await getDoc(counterpartRef);
            if (counterpartSnap.exists()) {
              await updateDoc(counterpartRef, updatedFields);
            }
          } catch (e) { }

          await logActivity(
            lead.id,
            {
              type: 'Update',
              notes: `LPO.Plus account created. Auth User (UID: ${data.authId}) and 'lpo' document (${lead.id}) created in lpoconnect DB. Welcome email dispatched to ${email}.`,
              author: userProfile?.displayName || userProfile?.email || 'System User',
            },
            targetCollection
          );
        } catch (clientErr) {
          console.warn('[LPO.Plus Client Sync Warning] Already provisioned on server:', clientErr);
        }

        setLead(prev => ({ ...prev!, ...updatedFields }));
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
    if (!lead?.id) return;

    setIsSyncingLpoSuburbs(true);
    try {
      const res = await fetch('/api/lpo-plus/resync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerInternalId: lead.id,
          netsuiteId: lead.id,
          lpoName: lead.companyName,
          address1: lead.address?.address1 || '',
          street: lead.address?.street || lead.street || '',
          city: lead.address?.city || lead.city || '',
          state: lead.address?.state || lead.state || '',
          zip: lead.address?.zip || lead.zip || '',
          latitude: lead.address?.lat ?? lead.latitude ?? '',
          longitude: lead.address?.lng ?? lead.longitude ?? '',
          ampoRate: (lead as any).ampoRate,
          pmpoRate: (lead as any).pmpoRate,
          packageRate: (lead as any).packageRate,
          additionalBagRate: (lead as any).additionalBagRate,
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

  const renderLpoCredentialsCard = () => {
    const leadStatus = String(lead.status || '');
    const lpoExistsAndActive = Boolean(lpoDbRecord?.existsInLpoCollection && lpoDbRecord?.isActive);

    const isPositiveLpoPlusStatus =
      lpoExistsAndActive ||
      leadStatus === 'LPO.Plus Access Sent' ||
      leadStatus === 'LPO.Plus Logged In' ||
      linkedLpoDoc?.status === 'LPO.Plus Access Sent' ||
      linkedLpoDoc?.status === 'LPO.Plus Logged In' ||
      (lead.lpoPlusStatus === 'Provisioned' &&
        !['Operations Setup', 'SCF Sent', 'Quote Accepted', 'Lost', 'Lost Customer', 'Not Using LPO.Plus'].includes(leadStatus)) ||
      (linkedLpoDoc?.lpoPlusStatus === 'Provisioned' &&
        !['Operations Setup', 'SCF Sent', 'Not Using LPO.Plus'].includes(linkedLpoDoc?.status || ''));

    const isNotUsingLpoPlus =
      !isPositiveLpoPlusStatus &&
      (leadStatus === 'Not Using LPO.Plus' ||
        linkedLpoDoc?.status === 'Not Using LPO.Plus' ||
        (!linkedLpoDoc?.status && (Boolean((lead as any).notUsingLpoPlus) || Boolean((lead as any).not_using_lpo_plus))));

    const isLeadSignedUp =
      isPositiveLpoPlusStatus ||
      (lead.status as string) === 'Signed' ||
      (lead.customerStatus as string) === 'Signed' ||
      lead.status === 'Won' ||
      lead.customerStatus === 'Won' ||
      lead.lpoPlusStatus === 'Provisioned' ||
      linkedLpoDoc?.status === 'LPO.Plus Logged In' ||
      linkedLpoDoc?.status === 'LPO.Plus Access Sent' ||
      linkedLpoDoc?.lpoPlusStatus === 'Provisioned' ||
      isNotUsingLpoPlus ||
      isLpoParentLeadDoc;

    if (!isLpoParentLeadDoc || !isLeadSignedUp) return null;

    const isAccountActive = isPositiveLpoPlusStatus;

    const displayEmail =
      lpoDbRecord?.userEmail ||
      lead.contacts?.[0]?.email ||
      lead.customerServiceEmail ||
      (lead as any).customerEmail ||
      (lead as any).email ||
      linkedLpoDoc?.email ||
      'N/A';
    const displayPassword = lead.defaultPassword || linkedLpoDoc?.defaultPassword || 'MailPlus2026!';

    return (
      <Card className="border-[#095c7b]/30 bg-gradient-to-r from-slate-50 via-sky-50/20 to-white shadow-sm mb-4">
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
              <Check className="w-3.5 h-3.5 mr-1 text-emerald-600" /> {leadStatus === 'LPO.Plus Logged In' || linkedLpoDoc?.status === 'LPO.Plus Logged In' ? 'LPO.Plus Logged In' : 'LPO.Plus Access Active'}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 bg-white p-3.5 rounded-lg border border-slate-200">
                <div className="min-w-0">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground block">
                    Portal Sign-In URL
                  </span>
                  <a
                    href="https://lpo.plus/signin"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-[#095c7b] hover:underline flex items-center gap-1 mt-0.5 break-all sm:break-words"
                  >
                    https://lpo.plus/signin <ExternalLink className="w-3 h-3 inline shrink-0" />
                  </a>
                </div>

                <div className="min-w-0">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground block">
                    Username (Email)
                  </span>
                  <span className="text-xs font-semibold text-foreground mt-0.5 block break-all sm:break-words">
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
                  Account created in <code>lpoconnect</code> DB (Doc ID: <strong>{lead.id}</strong>).
                </p>
                <div className="flex items-center gap-2">
                  {!isFranchiseeRole(userProfile) && (
                    <>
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
                    </>
                  )}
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
                      Document ID in <code>lpoconnect</code> database will match Parent Lead ID: <strong>{lead.id}</strong>.
                    </p>
                  </div>
                  {!isFranchiseeRole(userProfile) && (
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
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    );
  };

  // Reset Password State
  const [isResetPasswordDialogOpen, setIsResetPasswordDialogOpen] = useState(false);
  const [resetPasswordInput, setResetPasswordInput] = useState('MailPlus2026!');
  const [isResettingLpoPassword, setIsResettingLpoPassword] = useState(false);

  const handleResetLpoPlusPassword = async () => {
    if (!lead) return;
    try {
      setIsResettingLpoPassword(true);
      const primaryContact = lead.contacts?.find((c: any) => c.isPrimary) || lead.contacts?.[0];
      const email = primaryContact?.email || lead.customerServiceEmail || (lead as any).customerEmail || (lead as any).email || linkedLpoDoc?.email || '';

      if (!email) {
        toast({
          variant: 'destructive',
          title: 'Missing Email',
          description: 'No email address found for this lead/company to send password reset notification.',
        });
        return;
      }

      const res = await fetch('/api/lpo-plus/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          netsuiteId: lead.id,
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
        setLead(prev => ({ ...prev!, ...updatedFields }));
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

  const handleCallLogged = async (newStatus?: LeadStatus, outcome?: string) => {
    if (newStatus) setLead(prev => ({ ...prev!, status: newStatus }));
    await refreshLeadData();
  };

  const handleAiProspect = async () => {
    if (!lead || !lead.websiteUrl) return;
    setIsProspecting(true);
    try {
      const result = await prospectWebsiteTool({ leadId: lead.id, websiteUrl: lead.websiteUrl });
      if (result.logoUrl) {
        await updateLeadAvatar(lead.id, result.logoUrl);
        setLead(prev => ({ ...prev!, avatarUrl: result.logoUrl! }));
      }
      if (result.companyDescription) setLead(prev => ({ ...prev!, companyDescription: result.companyDescription! }));
      if (result.contacts && result.contacts.length > 0) {
        setLead(prev => ({
          ...prev,
          contacts: [...(prev.contacts || []), ...(result.contacts as Contact[])]
        }));
      }
      toast({ title: "Success", description: "Prospecting complete." });
    } catch (error) {
      toast({ variant: "destructive", title: "Error", description: "Prospecting failed." });
    } finally {
      setIsProspecting(false);
    }
  };

  const handleGatherCompanyInsights = async () => {
    if (!lead || !lead.websiteUrl) return;
    setIsAnalyzingWebsite(true);
    try {
      const response = await gatherCompanyInsights({ websiteUrl: lead.websiteUrl });
      if (!response.success || !response.data) {
        throw new Error(response.error || "Failed to scan website.");
      }
      const result = response.data;
      const newInsightData = {
        companyName: result.companyName || lead.companyName || '',
        industry: result.industry || '',
        productsServices: result.productsServices || '',
        targetAudience: result.targetAudience || '',
        valueProposition: result.valueProposition || '',
        shippingLogisticsNeeds: result.shippingLogisticsNeeds || '',
        talkingPoints: result.talkingPoints || [],
        rawSummary: result.rawSummary || '',
        extractedEmails: result.extractedEmails || [],
        extractedPhones: result.extractedPhones || [],
        scannedAt: new Date().toISOString()
      };
      const newInsightId = await addCompanyInsight(lead.id, newInsightData);
      const newInsight: CompanyInsight = {
        id: newInsightId,
        ...newInsightData
      };
      setCompanyInsights(prev => [newInsight, ...prev]);

      if (result.rawSummary) {
        await updateLeadDetails(lead.id, lead, { companyDescription: result.rawSummary });
        setLead(prev => ({ ...prev, companyDescription: result.rawSummary! }));
      }

      toast({ title: "Success", description: "Website scanned and insights gathered successfully!" });
    } catch (error: any) {
      console.error(error);
      toast({ variant: "destructive", title: "Scan Failed", description: error.message || "Failed to scan website." });
    } finally {
      setIsAnalyzingWebsite(false);
    }
  };

  const handleEnrichLead = async () => {
    if (!lead || !lead.id) return;
    setIsEnrichingLead(true);
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(lead.id)}/enrich`, {
        method: 'POST',
      });
      const result = await res.json();
      if (!res.ok || !result?.success || !result?.data) {
        throw new Error(result?.error || 'Failed to enrich lead');
      }
      const data = result.data;
      setLead(prev => ({
        ...prev,
        industryCategory: data.industryCategory,
        industrySubCategory: data.industrySubCategory,
        shipperEvidence: data.shipperEvidence,
        lodgementEvidence: data.lodgementEvidence,
        shopifyDetected: data.shopifyDetected,
        ecommercePlatform: data.ecommercePlatform || data.shopifyDetected,
        xeroDetected: data.xeroDetected,
        apRelationship: data.apRelationship,
        prospectSummary: data.prospectSummary,
        suggestedProduct: data.suggestedProduct,
        suggestedOpener: data.suggestedOpener,
        suggestedPersonalisation: data.suggestedPersonalisation,
        similarSignedCustomers: data.similarSignedCustomers,
        hasParcelShipping: data.hasParcelShipping,
        hasMultipleBranches: data.hasMultipleBranches,
        totalBranchCount: data.totalBranchCount,
        branchLocations: data.branchLocations,
        hasSeparateEcommerceEntity: data.hasSeparateEcommerceEntity,
        linkedEcommerceEntities: data.linkedEcommerceEntities,
        mainEntityRole: data.mainEntityRole,
        fulfilmentModel: data.fulfilmentModel,
        isAiEnriched: true,
        enrichedAt: new Date().toISOString(),
        websiteUrl: prev.websiteUrl || data.websiteUrl || data.agentReachDossier?.officialWebsite,
        decisionMakerName: prev.decisionMakerName || data.decisionMakerName || data.agentReachDossier?.decisionMakers?.[0]?.name,
        decisionMakerTitle: prev.decisionMakerTitle || data.decisionMakerTitle || data.agentReachDossier?.decisionMakers?.[0]?.title,
        discoveryData: {
          ...prev.discoveryData,
          ...(data.discoveryData || {}),
          ...(data.agentReachDossier
            ? {
              agentReachDossier: data.agentReachDossier,
              decisionMakerCandidates: data.agentReachDossier.decisionMakers || [],
              socialIntelligence: data.agentReachDossier.socialIntelligence || {},
            }
            : {}),
        },
      }));

      const reachCount = data.agentReachDossier?.decisionMakers?.length || 0;
      toast({
        title: 'Lead Enriched Successfully',
        description: `Classified as ${data.industryCategory || 'Target Account'}${reachCount > 0 ? ` + ${reachCount} LinkedIn contacts discovered` : ''}.`,
      });
    } catch (err: any) {
      console.error('Lead enrichment failed:', err);
      toast({
        variant: 'destructive',
        title: 'Enrichment Failed',
        description: err.message || 'Could not enrich lead with AI.',
      });
    } finally {
      setIsEnrichingLead(false);
    }
  };

  const handleNoteLogged = (newNote: Note) => {
    setLead(prev => ({ ...prev!, notes: [newNote, ...(prev!.notes || [])] }));
    setIsLogNoteOpen(false);
  };

  const handleLeadUpdated = (updatedLeadData: Partial<Lead>) => {
    setLead(prev => ({ ...prev!, ...updatedLeadData }));
    if (updatedLeadData.customerPhone !== undefined) {
      setCustomerPhoneValue(updatedLeadData.customerPhone || '');
    }
    if (updatedLeadData.accountsPhone !== undefined) {
      setAccountsPhoneValue(updatedLeadData.accountsPhone || '');
    }
    if (updatedLeadData.customerEmail !== undefined) {
      setAccountsEmailValue(updatedLeadData.customerEmail || '');
    }
    if (updatedLeadData.customerServiceEmail !== undefined) {
      setServiceEmailValue(updatedLeadData.customerServiceEmail || '');
    }
    setIsEditLeadDialogOpen(false);
    logActivity(lead.id, {
      type: 'Update',
      notes: `Company details changed.`,
      author: user?.displayName || 'Unknown'
    }, isCompanyProfile ? 'companies' : 'leads');
  }

  const handleSaveCustomerPhone = async () => {
    const cleaned = customerPhoneValue.trim();
    if (cleaned !== '' && cleaned.replace(/\D/g, '').length < 7) {
      toast({
        variant: 'destructive',
        title: 'Invalid Phone Number',
        description: 'Phone number should have seven digits or more.',
      });
      return;
    }
    if (isMailPlusHeadOfficePhone(cleaned)) {
      toast({
        variant: 'destructive',
        title: 'Invalid Phone Number',
        description: MAILPLUS_HEAD_OFFICE_PHONE_ERROR,
      });
      return;
    }

    setIsSavingCustomerPhone(true);
    try {
      await updateLeadDetails(lead.id, lead, { customerPhone: cleaned });

      sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: lead.customerEmail || '',
        phone: cleaned,
        accountsPhone: lead.accountsPhone || '',
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: lead.abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setLead(prev => ({ ...prev, customerPhone: cleaned }));
      setCustomerPhoneValue(cleaned);
      setIsEditingCustomerPhone(false);

      toast({
        title: 'Service Phone Updated',
        description: 'Service phone number has been saved.',
      });
    } catch (error) {
      console.error('Failed to update Service Phone:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to save Service Phone. Please try again.',
      });
    } finally {
      setIsSavingCustomerPhone(false);
    }
  };

  const handleSaveServiceEmail = async () => {
    const cleaned = serviceEmailValue.trim();
    if (cleaned !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      toast({
        variant: 'destructive',
        title: 'Invalid Email',
        description: 'Please enter a valid Service Email address.',
      });
      return;
    }

    setIsSavingServiceEmail(true);
    try {
      await updateLeadDetails(lead.id, lead, { customerServiceEmail: cleaned });

      sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: cleaned,
        serviceEmail: cleaned,
        accountsEmail: lead.customerEmail || '',
        phone: lead.customerPhone || '',
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: lead.abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setLead(prev => ({ ...prev, customerServiceEmail: cleaned }));
      setServiceEmailValue(cleaned);
      setIsEditingServiceEmail(false);

      toast({
        title: 'Service Email Updated',
        description: 'Service email address has been saved and synced with NetSuite.',
      });
    } catch (error) {
      console.error('Failed to update Service Email:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to save Service Email. Please try again.',
      });
    } finally {
      setIsSavingServiceEmail(false);
    }
  };

  const handleSaveAccountsEmail = async () => {
    const cleaned = accountsEmailValue.trim();
    if (cleaned !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      toast({
        variant: 'destructive',
        title: 'Invalid Email',
        description: 'Please enter a valid Accounts Email address.',
      });
      return;
    }

    setIsSavingAccountsEmail(true);
    try {
      await updateLeadDetails(lead.id, lead, { customerEmail: cleaned });

      sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: cleaned,
        phone: lead.customerPhone || '',
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: lead.abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setLead(prev => ({ ...prev, customerEmail: cleaned }));
      setAccountsEmailValue(cleaned);
      setIsEditingAccountsEmail(false);

      toast({
        title: 'Accounts Email Updated',
        description: 'Accounts email address has been saved and synced with NetSuite.',
      });
    } catch (error) {
      console.error('Failed to update Accounts Email:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to save Accounts Email. Please try again.',
      });
    } finally {
      setIsSavingAccountsEmail(false);
    }
  };

  const handleSaveAccountsPhone = async () => {
    const cleaned = accountsPhoneValue.trim();
    if (cleaned !== '' && cleaned.replace(/\D/g, '').length < 7) {
      toast({
        variant: 'destructive',
        title: 'Invalid Phone Number',
        description: 'Phone number should have seven digits or more.',
      });
      return;
    }
    if (isMailPlusHeadOfficePhone(cleaned)) {
      toast({
        variant: 'destructive',
        title: 'Invalid Phone Number',
        description: MAILPLUS_HEAD_OFFICE_PHONE_ERROR,
      });
      return;
    }

    setIsSavingAccountsPhone(true);
    try {
      await updateLeadDetails(lead.id, lead, { accountsPhone: cleaned });

      sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: lead.customerEmail || '',
        phone: lead.customerPhone || '',
        accountsPhone: cleaned,
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: lead.abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setLead(prev => ({ ...prev, accountsPhone: cleaned }));
      setAccountsPhoneValue(cleaned);
      setIsEditingAccountsPhone(false);

      toast({
        title: 'Accounts Phone Updated',
        description: 'Accounts phone number has been saved and synced.',
      });
    } catch (error) {
      console.error('Failed to update Accounts Phone:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to save Accounts Phone. Please try again.',
      });
    } finally {
      setIsSavingAccountsPhone(false);
    }
  };

  const handleSaveAbn = async () => {
    if ((isCompanyProfile || isSignedCustomer(lead)) && !canEditSignedCustomerIdentity(userProfile, isSuperAdmin)) {
      toast({
        variant: 'destructive',
        title: 'Permission Restricted',
        description: 'Only Admins and SuperAdmins can edit ABN on signed customers. Please submit a change request to MailPlus IT.',
      });
      setIsEditingAbn(false);
      return;
    }
    const cleanedAbn = abnValue.replace(/\s+/g, '').replace(/-/g, '');
    if (cleanedAbn !== '' && !validateABN(cleanedAbn)) {
      toast({
        variant: 'destructive',
        title: 'Invalid ABN',
        description: 'Please enter a valid 11-digit Australian Business Number.',
      });
      return;
    }

    setIsSavingAbn(true);
    try {
      await updateLeadDetails(lead.id, lead, { abn: cleanedAbn });

      // Sync with NetSuite (Script 1900)
      const nsResult = await sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: lead.customerEmail || '',
        phone: lead.customerPhone || '',
        website: lead.websiteUrl || '',
        industry: lead.industryCategory || '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: cleanedAbn,
        userEmail: user?.email || userProfile?.email || undefined,
      });

      setLead(prev => ({ ...prev, abn: cleanedAbn }));
      setIsEditingAbn(false);

      if (nsResult.success) {
        toast({
          title: 'ABN Updated',
          description: 'ABN successfully saved and synced with NetSuite.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'NetSuite Sync Failed',
          description: nsResult.message,
        });
      }
    } catch (error) {
      console.error('Failed to update ABN:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to save ABN. Please try again.',
      });
    } finally {
      setIsSavingAbn(false);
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
      await updateLeadDetails(lead.id, lead, { websiteUrl: formattedUrl, website: formattedUrl } as any);

      const leadRef = doc(firestore, 'leads', lead.id);
      const companyRef = doc(firestore, 'companies', lead.id);
      await Promise.all([
        setDoc(leadRef, { websiteUrl: formattedUrl, website: formattedUrl, updatedAt: new Date().toISOString() }, { merge: true }),
        setDoc(companyRef, { websiteUrl: formattedUrl, website: formattedUrl, updatedAt: new Date().toISOString() }, { merge: true }),
      ]).catch(() => { });

      sendCompanyCustomerUpdateToNetSuite({
        internalId: lead.id,
        companyName: lead.companyName || '',
        email: lead.customerServiceEmail || '',
        serviceEmail: lead.customerServiceEmail || '',
        accountsEmail: lead.customerEmail || '',
        phone: lead.customerPhone || '',
        website: formattedUrl,
        industry: lead.industryCategory || '',
        franchiseeId: lead.franchisee_id ?? lead.franchisee ?? '',
        prospectPlusId: lead.id,
        abn: lead.abn || '',
        userEmail: user?.email || userProfile?.email || undefined,
      }).catch(() => { });

      setLead(prev => ({ ...prev, websiteUrl: formattedUrl, website: formattedUrl }));
      setWebsiteValue(formattedUrl);
      setQuickWebsiteInput(formattedUrl);
      setIsEditingWebsite(false);

      toast({
        title: 'Website URL Saved to Record',
        description: `Saved "${formattedUrl}" under websiteUrl on ${lead.companyName}.`,
      });
    } catch (error: any) {
      console.error('Failed to update websiteUrl:', error);
      toast({
        variant: 'destructive',
        title: 'Error Saving Website',
        description: error?.message || 'Failed to save website URL. Please try again.',
      });
    } finally {
      setIsSavingWebsite(false);
    }
  };

  const handleBucketChange = async (newBucket: string) => {
    const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');
    const isAmOrSalesMgr = isAccountOrSalesManager(userProfile, isSuperAdmin);
    if (newBucket === 'lpo_plus' && isLost && !isAmOrSalesMgr) {
      toast({
        variant: 'destructive',
        title: 'Action Denied',
        description: 'Cannot move a lost lead into the LPO.Plus bucket.'
      });
      return;
    }
    if (newBucket === 'nurture' || newBucket === 'marketing') {
      if (userProfile?.activeRole === 'user') {
        toast({
          variant: 'destructive',
          title: 'Action Denied',
          description: `Users are not permitted to manually move leads into the ${newBucket === 'nurture' ? 'Nurture' : 'Marketing'} bucket.`
        });
        return;
      }
      if (newBucket === 'nurture') {
        setIsMoveToNurtureDialogOpen(true);
        return;
      }
    }
    try {
      const isField = newBucket === 'field_sales';
      const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
      const author = user?.displayName || user?.email || 'System';

      const isLpoBucket = newBucket === 'lpo_network' || newBucket === 'lpo_plus';
      const extraUpdates: any = { bucket: newBucket as any, fieldSales: isField };
      if (isLpoBucket) {
        extraUpdates.accountManagerAssigned = "Kerry O'Neill";
      }
      if (newBucket === 'lpo_plus') {
        extraUpdates.lpoPlusOpportunity = true;
        extraUpdates.status = 'LPO Opportunity';
        extraUpdates.customerStatus = 'LPO Opportunity';
        if (ausPostParentLpoId && !(lead as any).ausPostParentLpoId) {
          extraUpdates.ausPostParentLpoId = ausPostParentLpoId;
        }
        if (ausPostLpoName && !(lead as any).ausPostLpoName) {
          extraUpdates.ausPostLpoName = ausPostLpoName;
        }
      }
      await updateLeadDetails(lead.id, lead, extraUpdates);
      await logBucketChange(lead.id, oldBucket, newBucket, author);


      setLead(prev => {
        const updatedHistory = [
          {
            id: `bh-${Date.now()}`,
            oldBucket,
            newBucket,
            date: new Date().toISOString(),
            author
          },
          ...(prev.bucketHistory || [])
        ];
        return {
          ...prev,
          bucket: newBucket as any,
          fieldSales: isField,
          accountManagerAssigned: isLpoBucket ? "Kerry O'Neill" : prev.accountManagerAssigned,
          bucketHistory: updatedHistory
        };
      });

      toast({ title: 'Bucket Updated', description: `Lead moved to ${newBucket === 'field_sales' ? 'Field Sales' : newBucket} bucket.` });
      logActivity(lead.id, {
        type: 'Update',
        notes: `Bucket changed to ${newBucket === 'field_sales' ? 'Field Sales' : newBucket}.`,
        author
      });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update bucket allocation.' });
    }
  }


  const handleAccountManagerChange = async (amName: string, contactId?: string) => {
    try {
      const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
      const author = user?.displayName || user?.email || 'System';
      const newBookingUrlId = crypto.randomUUID();
      const isAmUser = isAccountManagerUser(userProfile);
      const targetBucket = isAmUser ? oldBucket : 'account_manager';

      const updates: any = {
        accountManagerAssigned: amName,
        bucket: targetBucket,
        bookingUrlId: newBookingUrlId,
        bookingContactId: contactId || ''
      };
      if (oldBucket === 'outbound') {
        updates.wasOutbound = true;
      }
      if (oldBucket === 'inbound') {
        updates.wasInbound = true;
      }

      await updateLeadDetails(lead.id, lead, updates);
      if (oldBucket !== targetBucket) {
        await logBucketChange(lead.id, oldBucket, targetBucket, author);
      }

      setLead(prev => {
        const updatedHistory = oldBucket !== targetBucket ? [
          {
            id: `bh-${Date.now()}`,
            oldBucket,
            newBucket: targetBucket,
            date: new Date().toISOString(),
            author
          },
          ...(prev.bucketHistory || [])
        ] : (prev.bucketHistory || []);
        return {
          ...prev,
          accountManagerAssigned: amName,
          bucket: targetBucket,
          fieldSales: targetBucket === 'field_sales',
          bookingUrlId: newBookingUrlId,
          bookingContactId: contactId || '',
          bucketHistory: updatedHistory,
          wasOutbound: oldBucket === 'outbound' ? true : prev.wasOutbound,
          wasInbound: oldBucket === 'inbound' ? true : prev.wasInbound
        };
      });

      toast({ title: 'Account Manager Assigned', description: `Lead assigned to ${amName} and moved to Account Manager bucket.` });
      logActivity(lead.id, {
        type: 'Update',
        notes: `Account Manager assigned: ${amName}`,
        author
      });
      return newBookingUrlId;
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not assign account manager.' });
      return null;
    }
  };

  const handleCustomerSuccessChange = async (csName: string) => {
    try {
      const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
      const author = user?.displayName || user?.email || 'System';

      const updates: any = { customerSuccessAssigned: csName, bucket: 'customer_success' };
      if (oldBucket === 'outbound') {
        updates.wasOutbound = true;
      }
      if (oldBucket === 'inbound') {
        updates.wasInbound = true;
      }

      await updateLeadDetails(lead.id, lead, updates);
      await logBucketChange(lead.id, oldBucket, 'customer_success', author);

      setLead(prev => {
        const updatedHistory = [
          {
            id: `bh-${Date.now()}`,
            oldBucket,
            newBucket: 'customer_success',
            date: new Date().toISOString(),
            author
          },
          ...(prev.bucketHistory || [])
        ];
        return {
          ...prev,
          customerSuccessAssigned: csName,
          bucket: 'customer_success',
          fieldSales: false,
          bucketHistory: updatedHistory,
          wasOutbound: oldBucket === 'outbound' ? true : prev.wasOutbound,
          wasInbound: oldBucket === 'inbound' ? true : prev.wasInbound
        };
      });

      toast({ title: 'Customer Success Assigned', description: `Lead assigned to ${csName} and moved to Customer Success bucket.` });
      logActivity(lead.id, {
        type: 'Update',
        notes: `Customer Success assigned: ${csName}`,
        author
      });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not assign customer success rep.' });
    }
  };

  const handleMyPostBusinessChange = async (value: string) => {
    if (isFranchiseeRole(userProfile)) return;
    try {
      const updatedHasAccount = value as 'Yes' | 'No';
      const currentParcelVol = lead.parcelVolumeGreaterThan20 || 'No';
      const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');
      const isTrialingLocalMile = lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile';

      const updateData: any = { hasMyPostBusinessAccount: updatedHasAccount };
      const shouldPushToLpo = !isLost && !isTrialingLocalMile && !lead.lpoPlusOpportunity && (updatedHasAccount === 'No' && currentParcelVol === 'Yes');

      if (shouldPushToLpo) {
        updateData.lpoPlusOpportunity = true;
        updateData.status = 'LPO Opportunity';
        updateData.customerStatus = 'LPO Opportunity';
        updateData.bucket = 'lpo_plus';
        if (ausPostParentLpoId && !(lead as any).ausPostParentLpoId) {
          updateData.ausPostParentLpoId = ausPostParentLpoId;
        }
        if (ausPostLpoName && !(lead as any).ausPostLpoName) {
          updateData.ausPostLpoName = ausPostLpoName;
        }
      }

      await updateLeadDetails(lead.id, lead, updateData);

      if (shouldPushToLpo) {
        const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
        const author = user?.displayName || user?.email || 'System';
        await logBucketChange(lead.id, oldBucket, 'lpo_plus', author);
        logActivity(lead.id, {
          type: 'Update',
          notes: `Pushed to LPO.Plus based on LPO questionnaire answers. Status changed to LPO Opportunity and bucket moved to LPO.Plus.`,
          author
        });
      }

      setLead(prev => ({
        ...prev,
        hasMyPostBusinessAccount: updatedHasAccount,
        ...(shouldPushToLpo ? {
          lpoPlusOpportunity: true,
          status: 'LPO Opportunity',
          customerStatus: 'LPO Opportunity',
          bucket: 'lpo_plus'
        } : {})
      }));

      toast({ title: 'Updated', description: shouldPushToLpo ? 'My Post Business status updated. Lead pushed to LPO.Plus!' : 'My Post Business account status updated.' });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update account status.' });
    }
  };

  const handleParcelVolumeChange = async (value: string) => {
    if (isFranchiseeRole(userProfile)) return;
    try {
      const updatedParcelVol = value as 'Yes' | 'No';
      const currentHasAccount = lead.hasMyPostBusinessAccount || 'No';
      const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');
      const isTrialingLocalMile = lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile';

      const updateData: any = { parcelVolumeGreaterThan20: updatedParcelVol };
      const shouldPushToLpo = !isLost && !isTrialingLocalMile && !lead.lpoPlusOpportunity && (currentHasAccount === 'No' && updatedParcelVol === 'Yes');

      if (shouldPushToLpo) {
        updateData.lpoPlusOpportunity = true;
        updateData.status = 'LPO Opportunity';
        updateData.customerStatus = 'LPO Opportunity';
        updateData.bucket = 'lpo_plus';
        if (ausPostParentLpoId && !(lead as any).ausPostParentLpoId) {
          updateData.ausPostParentLpoId = ausPostParentLpoId;
        }
        if (ausPostLpoName && !(lead as any).ausPostLpoName) {
          updateData.ausPostLpoName = ausPostLpoName;
        }
      }

      await updateLeadDetails(lead.id, lead, updateData);

      if (shouldPushToLpo) {
        const oldBucket = lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound');
        const author = user?.displayName || user?.email || 'System';
        await logBucketChange(lead.id, oldBucket, 'lpo_plus', author);
        logActivity(lead.id, {
          type: 'Update',
          notes: `Pushed to LPO.Plus based on LPO questionnaire answers. Status changed to LPO Opportunity and bucket moved to LPO.Plus.`,
          author
        });
      }

      setLead(prev => ({
        ...prev,
        parcelVolumeGreaterThan20: updatedParcelVol,
        ...(shouldPushToLpo ? {
          lpoPlusOpportunity: true,
          status: 'LPO Opportunity',
          customerStatus: 'LPO Opportunity',
          bucket: 'lpo_plus'
        } : {})
      }));

      toast({ title: 'Updated', description: shouldPushToLpo ? 'Parcel volume status updated. Lead pushed to LPO.Plus!' : 'Parcel/Mail Volume per day status updated.' });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update parcel/mail volume status.' });
    }
  };

  const COURIER_OPTIONS: Option[] = [
    { value: 'None', label: 'None' },
    { value: 'Australia Post', label: 'Australia Post' },
    { value: 'Startrack', label: 'Startrack' },
    { value: 'CouriersPlease', label: 'CouriersPlease' },
    { value: 'Aramex', label: 'Aramex' },
    { value: 'DHL', label: 'DHL' },
    { value: 'FedEx', label: 'FedEx' },
    { value: 'TNT', label: 'TNT' },
    { value: 'Sendle', label: 'Sendle' },
    { value: 'Toll', label: 'Toll' },
    { value: 'Team Global Express', label: 'Team Global Express' },
    { value: 'Other', label: 'Other' },
  ];

  const parseCarriers = (carrierData?: string | string[]): string[] => {
    if (!carrierData) return [];
    if (Array.isArray(carrierData)) return carrierData;
    return carrierData.split(',').map(s => s.trim()).filter(Boolean);
  };

  const handleCurrentCarrierChange = async (selectedValues: string[]) => {
    if (isFranchiseeRole(userProfile)) return;
    let finalValues = selectedValues;
    const prevValues = parseCarriers(lead.currentCarrier);
    if (selectedValues.includes('None') && !prevValues.includes('None') && selectedValues.length > 1) {
      finalValues = ['None'];
    } else if (selectedValues.includes('None') && selectedValues.length > 1) {
      finalValues = selectedValues.filter(v => v !== 'None');
    }

    const value = finalValues.join(', ');
    try {
      await updateLeadDetails(lead.id, lead, { currentCarrier: value });
      setLead(prev => ({ ...prev, currentCarrier: value }));
      toast({ title: 'Updated', description: 'Current couriers updated.' });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update current couriers.' });
    }
  };

  const [dialerInsightsOpen, setDialerInsightsOpen] = useState(false);
  const [pendingDialData, setPendingDialData] = useState<DialerInsightsData | null>(null);

  const executeCall = (targetLeadId: string, phoneNumber: string) => {
    if (!phoneNumber) return;
    initiateOutboundCall(phoneNumber, userProfile);
    const provider = resolveUserTelephonyProvider(userProfile);
    const providerLabel = provider === 'dialpad' ? 'Dialpad' : 'AirCall';
    logActivity(targetLeadId, {
      type: 'Call',
      notes: `Initiated call to ${phoneNumber} via ${providerLabel} app.`,
      author: user?.displayName || 'Unknown',
      email: user?.email || undefined,
      telephonyProvider: provider,
      telephonyStatus: 'initiated',
      aircallStatus: provider === 'aircall' ? 'initiated' : undefined,
      phoneNumber,
    });
  };

  const logMobileCallInitiated = (targetLeadId: string, phoneNumber: string) => {
    if (!phoneNumber) return;
    logActivity(
      targetLeadId,
      buildInitiatedCallActivity(phoneNumber, userProfile, {
        author: user?.displayName || 'Unknown',
        email: user?.email || undefined,
        sourceLabel: 'Mobile QR',
      })
    );
  };

  const handleInitiateCall = (targetLeadId: string, phoneNumber: string) => {
    if (!phoneNumber) return;

    const opener = lead.suggestedOpener || lead.discoveryData?.suggestedOpener || (lead as any)['Suggessted Opener'] || (lead as any)['Suggested Opener'];
    const personalisation = lead.suggestedPersonalisation || lead.discoveryData?.suggestedPersonalisation || (lead as any)['Suggested Personalisation'];
    const apRel = lead.apRelationship || lead.discoveryData?.apRelationship || (lead as any)['AP Relationship'] || (lead as any)['AP Relationship '];

    const hasInsights = Boolean(
      (opener && opener.trim().length > 0) ||
      (personalisation && personalisation.trim().length > 0) ||
      (apRel && apRel.trim().length > 0)
    );

    if (!hasInsights) {
      executeCall(targetLeadId, phoneNumber);
    } else {
      setPendingDialData({
        leadId: targetLeadId,
        companyName: lead.companyName,
        phoneNumber,
        suggestedOpener: opener,
        suggestedPersonalisation: personalisation,
        apRelationship: apRel
      });
      setDialerInsightsOpen(true);
    }
  };

  const handleInitiateSms = (phoneNumber: string, recipientName: string = '') => {
    if (isUserRole || isFranchiseeRole(userProfile)) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: isFranchiseeRole(userProfile)
          ? 'Franchisee users are not allowed to send SMS from the lead profile.'
          : 'Users with the "user" role are not allowed to send SMS.'
      });
      return;
    }
    setSmsTargetPhone(phoneNumber);
    setSmsTargetName(recipientName);
    setSmsDialogOpen(true);
  };

  const handleCopy = (text: string | null | undefined, fieldName: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    toast({ title: "Copied", description: `${fieldName} copied.` });
  };

  const handleBackToLeads = () => {
    setLoadingBack(true);
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const isFromAmPipeline = params ? params.get('from') === 'am-pipeline' : false;

    if (isFromAmPipeline) {
      router.push('/account-manager/pipeline');
      return;
    }

    if (isSessionActive) {
      const targetUrl = sessionReturnUrl || (isCompanyProfile ? '/signed-customers' : '/leads');
      router.push(targetUrl);
      return;
    }

    if (typeof window !== 'undefined' && window.history.length > 1 && document.referrer && document.referrer.includes(window.location.host)) {
      const referrerUrl = document.referrer;
      const isReferrerLeadDetail = /\/(leads|companies)\/[a-zA-Z0-9_-]+/.test(referrerUrl);
      if (isReferrerLeadDetail) {
        router.push(isCompanyProfile ? '/signed-customers' : '/leads');
      } else {
        router.back();
      }
    } else {
      router.push(isCompanyProfile ? '/signed-customers' : '/leads');
    }
  };

  const handleLocalMileConfirm = async (serviceType: string, rate: number, selectedContactsInfo: any[] = []) => {
    try {
      const contact = selectedContactsInfo[0] || {};
      const result = await initiateLocalMileTrial({
        leadId: lead.id,
        serviceType,
        rate,
        contactFirstName: contact.name,
        contactEmail: contact.email,
        contactPhone: contact.phone,
        userEmail: user?.email || undefined,
        userName: user?.displayName || undefined,
        accountManagerName: lead.accountManagerAssigned
      });
      if (result.success) {
        toast({
          title: 'Success',
          description: result.skippedNetSuite
            ? 'LocalMile access granted.'
            : 'LocalMile access granted and synced with NetSuite.',
        });

        if (contact.id && result.localMilePlusAuthLink && result.securityCode) {
          await updateContactInLead(lead.id, contact.id, {
            accessToLocalMile: 'yes',
            localMilePlusAuthLink: result.localMilePlusAuthLink,
            securityCode: result.securityCode
          }, isCompanyProfile ? 'companies' : 'leads');
        }

        const isSigned = isCompanyProfile || lead.status === 'Won' || lead.customerStatus === 'Won' || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed';
        const isOutbound = lead.bucket === 'outbound';
        const pmpoRateNum = result.localmilePMPORate !== undefined
          ? (parseFloat(String(result.localmilePMPORate)) || rate)
          : rate;
        const nowIso = new Date().toISOString();

        const updates: Partial<Lead> = {
          serviceType,
          rate,
          pmpoRate: pmpoRateNum,
          dateRegistrationSent: nowIso,
          registrationSentAt: nowIso,
          localMileTrialsRemaining: lead.localMileTrialsRemaining !== undefined ? lead.localMileTrialsRemaining : 5,
          ...(result.services ? { services: result.services } : {}),
          ...(result.localmilePMPOInternalID ? { localmilePMPOInternalID: String(result.localmilePMPOInternalID) } : {}),
          ...(result.localmileTrialInternalID ? { localmileTrialInternalID: String(result.localmileTrialInternalID) } : {}),
          ...(result.localmilePMPORate !== undefined ? { localmilePMPORate: pmpoRateNum } : {}),
          ...(isSigned ? {} : {
            status: 'LocalMile Opportunity',
            customerStatus: 'LocalMile Opportunity',
            ...(!isOutbound ? { bucket: 'account_manager' } : {}),
          })
        };

        await updateLeadDetails(lead.id, lead, updates);

        setLead(prev => ({
          ...prev,
          ...updates,
          contacts: prev.contacts?.map(c =>
            (c.id === contact.id) ? {
              ...c,
              accessToLocalMile: 'yes',
              localMilePlusAuthLink: result.localMilePlusAuthLink || c.localMilePlusAuthLink,
              securityCode: result.securityCode || c.securityCode
            } : c
          )
        }));
        await logActivity(lead.id, {
          type: 'Update',
          notes: isSigned
            ? `Granted LocalMile Access for ${contact.name || contact.email || 'contact'} (${serviceType} at $${rate})`
            : `Initiated LocalMile Trial (${serviceType} at $${rate})`,
          author: user?.displayName || 'Unknown'
        }, isCompanyProfile ? 'companies' : 'leads');
        await refreshLeadData();
      } else {
        throw new Error(result.message);
      }
    } catch (error: any) {
      // Fallback to local Firestore save if NetSuite fails
      const isSigned = isCompanyProfile || lead.status === 'Won' || lead.customerStatus === 'Won' || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed';
      const nowIsoFallback = new Date().toISOString();
      const fallbackUpdates: Partial<Lead> = {
        serviceType,
        rate,
        dateRegistrationSent: nowIsoFallback,
        registrationSentAt: nowIsoFallback,
        ...(isSigned ? {} : {
          status: 'LocalMile Opportunity',
          customerStatus: 'LocalMile Opportunity'
        })
      };
      await updateLeadDetails(lead.id, lead, fallbackUpdates);
      setLead(prev => ({ ...prev, ...fallbackUpdates }));
      await refreshLeadData();
      toast({
        variant: 'destructive',
        title: 'NetSuite Sync Failed',
        description: `Pricing saved locally. Please contact Ankith Ravindran for manual clean-up routines. Error: ${error.message}`
      });
      throw error;
    }
  };

  const handleResendLocalMileEmail = async (contact: any) => {
    try {
      const result = await resendLocalMileEmail({
        contactEmail: contact.email,
        contactFirstName: contact.name,
        securityCode: contact.securityCode,
        localMilePlusAuthLink: contact.localMilePlusAuthLink,
        userEmail: user?.email || undefined,
        leadId: lead.id,
        contactPhone: contact.phone,
        accountManagerName: lead.accountManagerAssigned || undefined
      });
      if (result.success) {
        toast({ title: 'Email Sent', description: 'Authentication email has been resent to ' + contact.email });
      } else {
        toast({ variant: 'destructive', title: 'Error', description: result.message || 'Failed to resend email' });
      }
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not resend email.' });
    }
  };

  const handleRecreateSecurityCode = async (contact: any) => {
    try {
      const result = await recreateLocalMileCode({ email: contact.email });
      if (result.success && result.securityCode) {
        // Update local state
        setLead(prev => ({
          ...prev,
          contacts: prev.contacts?.map(c =>
            c.id === contact.id ? { ...c, securityCode: result.securityCode } : c
          )
        }));
        // Update Firestore
        if (contact.id) {
          await updateContactInLead(lead.id, contact.id, {
            securityCode: result.securityCode
          });
        }
        toast({ title: 'Success', description: 'Security code recreated successfully.' });
      } else {
        toast({ variant: 'destructive', title: 'Error', description: result.message || 'Failed to recreate code.' });
      }
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not recreate security code.' });
    }
  };

  const handleShipMateConfirm = async () => {
    const result = await initiateMPProductsTrial({
      leadId: lead.id,
      userEmail: user?.email || undefined,
      userName: user?.displayName || undefined,
      accountManagerName: lead.accountManagerAssigned
    });
    if (result.success) {
      toast({ title: 'Success', description: 'ShipMate trial initiated.' });
      await updateLeadDetails(lead.id, lead, { customerStatus: 'Trialing ShipMate' });
      setLead(prev => ({ ...prev, status: 'Trialing ShipMate' }));
      await logActivity(lead.id, {
        type: 'Update',
        notes: `Initiated ShipMate Trial`,
        author: user?.displayName || 'Unknown'
      });
      await refreshLeadData();
    } else {
      toast({ variant: 'destructive', title: 'Error', description: result.message });
      throw new Error(result.message);
    }
  };

  const handleConfirmStopTrial = async () => {
    if (!stopTrialType) return;
    setIsStoppingTrial(true);
    try {
      const isSigned = isCompanyProfile || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed' || lead.status === 'Won' || lead.customerStatus === 'Won';
      const newStatus: LeadStatus = isSigned
        ? ((lead.status as LeadStatus) || 'Signed')
        : (stopTrialType === 'LocalMile' ? 'LocalMile Trial Stopped' : 'ShipMate Trial Stopped');
      const author = user?.displayName || user?.email || 'System';
      const reasonText = stopTrialReason.trim() ? ` Reason: ${stopTrialReason.trim()}` : '';

      const updateData: Partial<Lead> = isSigned
        ? {
          localMileTrialStopped: true,
          localMileTrialCancelled: true,
          localMileTrialsRemaining: 0,
          trialCancelledAt: new Date().toISOString(),
        }
        : {
          status: newStatus,
          customerStatus: newStatus,
          localMileTrialStopped: true,
          localMileTrialCancelled: true,
          localMileTrialsRemaining: 0,
          trialCancelledAt: new Date().toISOString(),
        };

      await updateLeadDetails(lead.id, lead, updateData);

      const activityNote = isSigned
        ? `${stopTrialType} Free Trial cancelled for Signed Customer by ${author}.${reasonText}`
        : `${stopTrialType} Free Trial stopped by ${author}.${reasonText} Status changed to ${newStatus}.`;

      await logActivity(lead.id, {
        type: 'Update',
        notes: activityNote,
        author
      }, isCompanyProfile ? 'companies' : 'leads');

      setLead(prev => ({
        ...prev,
        ...updateData,
      }));

      toast({
        title: 'Free Trial Stopped',
        description: isSigned
          ? `${stopTrialType} free trial cancelled for signed customer.`
          : `${stopTrialType} free trial stopped. Status updated to ${newStatus}.`
      });

      setStopTrialType(null);
      setStopTrialReason('');
      await refreshLeadData();
    } catch (error: any) {
      console.error('Error stopping trial:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: `Could not stop ${stopTrialType} free trial.`
      });
    } finally {
      setIsStoppingTrial(false);
    }
  };

  const handleDiscoverySave = async (data: DiscoveryData) => {
    try {
      await updateLeadDiscoveryData(lead.id, data);
      setLead(prev => ({ ...prev, discoveryData: data }));
      toast({ title: 'Discovery Saved', description: 'Discovery data has been updated and synced.' });
      setIsDiscoveryQuestionsOpen(false);
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not save discovery data.' });
    }
  };

  const handleSetupMultiFranchisee = async () => {
    if (!canChangeFranchisee(lead, userProfile, isSuperAdmin)) {
      const isSigned = isSignedCustomer(lead);
      toast({
        variant: 'destructive',
        title: 'Action Denied',
        description: isSigned
          ? 'For signed customers, only admins or superadmins can change the franchisee.'
          : 'You are not permitted to change lead franchisees.'
      });
      return;
    }
    if (selectedFranchiseesForSetup.length === 0) {
      toast({ variant: 'destructive', title: 'Selection Required', description: 'Please select at least one servicing franchisee.' });
      return;
    }
    setIsSettingUpMultiFranchisee(true);
    try {
      await setupMultiFranchiseeArchitecture(lead.id, selectedFranchiseesForSetup);
      const updatedLead = await getLeadFromFirebase(lead.id, true);
      if (updatedLead) {
        setLead(updatedLead);
      }
      toast({ title: 'Multi-Franchisee Architecture Enabled', description: 'Lead converted and franchisee-specific child leads created.' });
      setIsMultiFranchiseeSetupOpen(false);
    } catch (error: any) {
      console.error('Failed to setup multi-franchisee routing:', error);
      toast({ variant: 'destructive', title: 'Setup Error', description: error.message || 'Failed to configure multi-franchisee structure.' });
    } finally {
      setIsSettingUpMultiFranchisee(false);
    }
  };

  const handleUpdateAppointment = async (appt: any, updates: any) => {
    try {
      const docRef = doc(firestore, 'leads', lead.id, 'appointments', appt.id);
      await setDoc(docRef, { ...appt, ...updates }, { merge: true });

      // Sync to lead array
      const newAppointments = (lead.appointments || []).map((a: any) => a.id === appt.id ? { ...a, ...updates } : a);
      await updateDoc(doc(firestore, 'leads', lead.id), { appointments: newAppointments });

      if (updates.appointmentStatus) {
        logActivity(lead.id, {
          type: 'Update',
          notes: `Updated appointment status to ${updates.appointmentStatus}${updates.notes ? `: ${updates.notes}` : ''}`,
          author: userProfile?.displayName || user?.displayName || 'Unknown'
        });
      }

      toast({ title: "Appointment updated" });
    } catch (e: any) {
      toast({ variant: 'destructive', title: "Failed to update appointment: " + e.message });
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle || !newTaskDueDate || (!user?.displayName && !userProfile?.displayName)) return;
    try {
      const authorName = userProfile?.displayName || user?.displayName || 'Unknown';
      const [hStr, mStr] = newTaskDueTime.split(':');
      const h = parseInt(hStr || '9', 10);
      const m = parseInt(mStr || '0', 10);
      const finalDueDate = setMinutes(setHours(newTaskDueDate, h), m);
      const dueDateIso = finalDueDate.toISOString();
      const duration = parseInt(newTaskDurationMinutes, 10) || 30;

      let newTask = await addTaskToLead(lead.id, {
        title: newTaskTitle,
        dueDate: dueDateIso,
        author: authorName,
        durationMinutes: duration,
      });

      // Trigger Outlook sync if eligible
      const userEmail = userProfile?.email || user?.email || '';
      const userId = userProfile?.uid || user?.uid || '';
      if (userId && userEmail) {
        try {
          const syncRes = await fetch('/api/tasks/outlook-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'create',
              userId,
              userEmail,
              title: newTaskTitle,
              dueDate: dueDateIso,
              durationMinutes: duration,
              leadId: lead.id,
              leadName: lead.companyName,
            })
          });
          const syncData = await syncRes.json();
          if (syncData.synced && syncData.outlookEventId) {
            await updateTaskInLead(lead.id, newTask.id, { outlookEventId: syncData.outlookEventId });
            newTask = { ...newTask, outlookEventId: syncData.outlookEventId };
          }
        } catch (syncErr) {
          console.error("Outlook task sync error:", syncErr);
        }
      }

      setLead(prev => ({ ...prev, tasks: [newTask, ...(prev.tasks || [])] }));
      setNewTaskTitle('');
      setnewTaskDueDate(undefined);
      setNewTaskDueTime('09:00');
      toast({ title: 'Task Added', description: 'Task scheduled successfully.' });
      logActivity(lead.id, {
        type: 'Update',
        notes: `Created task: ${newTaskTitle}`,
        author: authorName
      });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not add task.' });
    }
  };

  const handleToggleTask = async (taskId: string, isCompleted: boolean) => {
    try {
      await updateTaskCompletion(lead.id, taskId, isCompleted);
      const completedAtIso = isCompleted ? new Date().toISOString() : undefined;
      setLead(prev => ({
        ...prev,
        tasks: prev.tasks?.map(t =>
          t.id === taskId
            ? {
              ...t,
              isCompleted,
              completedAt: completedAtIso,
              ...(isCompleted ? { snoozedUntil: undefined, snoozedAt: undefined, snoozedBy: undefined } : {}),
            }
            : t
        )
      }));
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not update task.' });
    }
  };

  const handleSnoozeTask = async (taskId: string, snoozedUntil: string) => {
    try {
      const actor = userProfile?.displayName || user?.displayName || undefined;
      const meta = await snoozeTaskInLead(lead.id, taskId, snoozedUntil, actor);
      setLead(prev => ({
        ...prev,
        tasks: prev.tasks?.map(t => (t.id === taskId ? { ...t, ...meta } : t))
      }));
      toast({
        title: 'Task Snoozed',
        description: `Reminder snoozed until ${format(new Date(snoozedUntil), 'PP p')}.`,
      });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not snooze task.' });
    }
  };

  const handleClearSnoozeTask = async (taskId: string) => {
    try {
      await clearTaskSnoozeInLead(lead.id, taskId);
      setLead(prev => ({
        ...prev,
        tasks: prev.tasks?.map(t =>
          t.id === taskId
            ? { ...t, snoozedUntil: undefined, snoozedAt: undefined, snoozedBy: undefined }
            : t
        )
      }));
      toast({ title: 'Snooze Cleared', description: 'Reminder is active again.' });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not clear snooze.' });
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    try {
      const targetTask = lead.tasks?.find(t => t.id === taskId);
      await deleteTaskFromLead(lead.id, taskId);

      // Delete from Outlook if outlookEventId exists
      const userEmail = userProfile?.email || user?.email || '';
      const userId = userProfile?.uid || user?.uid || '';
      if (userId && userEmail && targetTask?.outlookEventId) {
        fetch('/api/tasks/outlook-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'delete',
            userId,
            userEmail,
            outlookEventId: targetTask.outlookEventId,
          })
        }).catch(e => console.error("Failed to delete Outlook event:", e));
      }

      setLead(prev => ({
        ...prev,
        tasks: prev.tasks?.filter(t => t.id !== taskId)
      }));
      toast({ title: 'Task Deleted' });
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not delete task.' });
    }
  };

  const handleTaskUpdatedInProfile = (updatedTask: Task) => {
    setLead(prev => ({
      ...prev,
      tasks: prev.tasks?.map(t => t.id === updatedTask.id ? updatedTask : t)
    }));
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    return isValid(date) ? format(date, 'MMM d, yyyy') : '-';
  };

  const DetailItem = ({ icon: Icon, label, value, copyable, isLink, linkUrl, isWebsite, callable, leadId, emailClickable, actionIcon: ActionIcon, onActionClick, isActionLoading, actionClassName, className }: any) => {
    const isEmpty = !value || value === '-' || value === '- None -' || value === '- Unassigned -' || value === '- Not Set -';
    const isMonoField = ['Customer ID', 'Prospect+ ID', 'NetSuite Internal ID', 'ABN', 'MAAP Bank Account No.'].includes(label);
    return (
      <div
        className={cn("group rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30 hover:bg-white dark:hover:bg-slate-900/60 hover:border-slate-300/90 hover:shadow-xs p-3.5 sm:p-4 transition-all flex flex-col justify-between gap-2 min-w-0", className)}
        id={callable ? "step-aircall-link" : undefined}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 text-slate-500 dark:text-slate-400 min-w-0 flex-1">
            <div className="w-5 h-5 rounded-md bg-[#095c7b]/10 dark:bg-[#095c7b]/20 text-[#095c7b] flex items-center justify-center shrink-0 mt-0.5">
              <Icon className="h-3 w-3 shrink-0" />
            </div>
            <span
              className="font-sans text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-snug break-words"
              title={typeof label === 'string' ? label : undefined}
            >
              {label}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0 -mt-0.5 -mr-1">
            {copyable && value && !isEmpty && (
              <CopyButton
                textToCopy={value}
                size="icon"
                className="h-6 w-6 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md"
                iconClassName="h-3 w-3"
              />
            )}

            {callable && value && !isEmpty && (
              <div className="inline-flex items-center gap-0.5">
                {canBtn('btnCallAircall') && (
                  <>
                    <Button id="step-aircall-link" variant="ghost" size="icon" className="h-6 w-6 rounded-md text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10" onClick={() => handleInitiateCall(leadId, value)} title="Call">
                      <PhoneCall className="h-3 w-3" />
                    </Button>
                    <MobileCallQrButton
                      phoneNumber={value}
                      recipientName={lead.companyName || 'Lead'}
                      userProfile={userProfile}
                      onInitiateMobileCall={() => logMobileCallInitiated(leadId, value)}
                    />
                  </>
                )}
                {canBtn('btnSendSms') && (
                  <Button variant="ghost" size="icon" className="h-6 w-6 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100" onClick={() => handleInitiateSms(value, lead.companyName || 'Lead')} title="Send SMS">
                    <MessageSquare className="h-3 w-3" />
                  </Button>
                )}
              </div>
            )}

            {ActionIcon && (
              <Button
                variant="ghost"
                size="icon"
                className={cn("h-6 w-6 rounded-md", actionClassName || "text-slate-400 hover:text-slate-700 hover:bg-slate-100")}
                onClick={onActionClick}
                disabled={isActionLoading}
                title={label.includes("Franchisee") ? "Change Franchisee" : `Edit ${label}`}
              >
                {isActionLoading ? <Loader className="h-3 w-3" /> : <ActionIcon className="h-3.5 w-3.5" />}
              </Button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 min-h-[1.5rem] flex-wrap pt-0.5">
          {isWebsite ? (
            value ? (
              <a
                href={value.startsWith('http') ? value : `https://${value}`}
                target="_blank"
                rel="noopener noreferrer"
                title={value}
                className="font-sans text-sm font-semibold text-[#095c7b] hover:underline break-all sm:break-words max-w-full inline-flex items-center gap-1 leading-snug"
              >
                <span className="break-all sm:break-words">{value}</span>
                <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
              </a>
            ) : <span className="font-sans text-xs text-slate-400 italic">Not provided</span>
          ) : emailClickable && value && !isEmpty ? (
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              {isFranchiseeRole(userProfile) ? (
                <span
                  title={value}
                  className="font-sans text-sm font-semibold text-slate-900 dark:text-slate-100 text-left break-all sm:break-words max-w-full leading-snug"
                >
                  {value}
                </span>
              ) : (
                <button
                  onClick={() => handleEmailClick(value)}
                  title={value}
                  className="font-sans text-sm font-semibold text-[#095c7b] hover:underline text-left cursor-pointer break-all sm:break-words max-w-full leading-snug"
                >
                  {value}
                </button>
              )}
              {(() => {
                const norm = value.toLowerCase().trim();
                const matchingContact = (lead.contacts || []).find(c => c.email && c.email.toLowerCase().trim() === norm);
                return (
                  <EmailVerificationBadge
                    status={matchingContact?.verificationStatus}
                    score={matchingContact?.verificationScore}
                    verifiedAt={matchingContact?.verifiedAt}
                    onVerify={() => handleVerifySingleEmail(matchingContact || { email: value })}
                    loading={!!verifyingEmails[norm]}
                    size="sm"
                  />
                );
              })()}
            </div>
          ) : isLink ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={cn("font-sans text-sm font-semibold leading-snug break-words", isEmpty ? "text-slate-400 text-xs font-normal italic" : "text-slate-900 dark:text-slate-100")}>{value || '-'}</span>
              {value && linkUrl && (
                <a href={linkUrl} target="_blank" rel="noopener noreferrer" className="text-[#095c7b] hover:text-[#095c7b]/80 shrink-0">
                  <LinkIcon className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          ) : (
            <span
              title={typeof value === 'string' ? value : undefined}
              className={cn(
                "text-sm font-semibold leading-snug break-words",
                isMonoField ? "font-mono tracking-tight" : "font-sans",
                isEmpty ? "text-slate-400 text-xs font-normal italic font-sans" : "text-slate-900 dark:text-slate-100"
              )}
            >
              {value || '-'}
            </span>
          )}

          {callable && value && !isEmpty && (
            (() => {
              const leadAddr = formatAddressString(lead.address) || formatAddressString(lead.postalAddress) || "";
              const contactLoc = parseLocationFromAddress(leadAddr, lead.state || lead.address?.state);
              const contactTime = getLocalTimeDetails(contactLoc.zone);
              return (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 text-[10px] font-semibold text-slate-600 w-fit shrink-0">
                  <span className={`w-1.5 h-1.5 rounded-full ${contactTime.isOpen ? "bg-emerald-500" : "bg-amber-500"}`} />
                  <span>{contactTime.timeStr} · {contactLoc.state}</span>
                </div>
              );
            })()
          )}
        </div>
      </div>
    );
  };

  const isAdmin = userProfile?.activeRole === 'admin' || (userProfile?.activeRole as string)?.toLowerCase() === 'admin' || userProfile?.role === 'admin' || (userProfile?.activeRole as string)?.toLowerCase() === 'superadmin' || (userProfile?.role as string)?.toLowerCase() === 'superadmin' || isSuperAdmin;
  const canReprocessNetSuite1900 = canBtn('btnReprocessNetSuite1900');
  const canReprocessNetSuiteCancellation = canBtn('btnReprocessNetSuiteCancellation');
  const isFinance = Boolean(
    userProfile?.activeRole && ['finance', 'debt management', 'finance manager', 'finanace manager'].includes(userProfile.activeRole.toLowerCase())
  );
  const canManageInvoicingRules = canBtn('btnManageInvoicingRules');
  const isAdminUser = isAdmin || isMarketingSpecialistRole(userProfile) || (userProfile?.activeRole as string) === 'super user' || (userProfile?.activeRole as string) === 'Admin' || userProfile?.assignedRoles?.some((r: string) => ['admin', 'super user', 'account manager admin', 'superadmin'].includes(r.toLowerCase()));
  const isSalesManager = userProfile?.activeRole === 'Sales Manager' || (userProfile?.activeRole as string)?.toLowerCase() === 'sales manager';
  const isLeadGenAdmin = userProfile?.activeRole === 'Lead Gen Admin' || (userProfile?.activeRole as string)?.toLowerCase() === 'lead gen admin';
  const isFieldSales = userProfile?.activeRole === 'Field Sales' || userProfile?.activeRole === 'Dashback' || userProfile?.activeRole === 'Field Sales Admin';
  const isDialer = userProfile?.activeRole === 'user' || userProfile?.activeRole === 'Lead Gen' || userProfile?.activeRole === 'Account Managers' || userProfile?.activeRole === 'Account Manager' || userProfile?.activeRole === 'account managers' || userProfile?.activeRole === 'Customer Service';
  const isOperationsRole = Boolean(
    userProfile?.activeRole && (
      userProfile.activeRole.toLowerCase() === 'operations' ||
      userProfile.activeRole.toLowerCase().includes('operations') ||
      userProfile.activeRole.toLowerCase() === 'operations manager'
    )
  ) || Boolean(
    userProfile?.assignedRoles?.some((r: string) => r.toLowerCase().includes('operations'))
  );
  const isMailPlusPtyLtd = lead.franchisee?.toLowerCase() === 'mailplus pty ltd';
  const isLpoLeadProcess = Boolean(
    lead.isParentLead ||
    lead.isChildLead ||
    lead.bucket === 'lpo_network' ||
    lead.source === 'LPO Lead Conversion' ||
    lead.leadSource === 'LPO Expressions of Interest' ||
    lead.isLpoLead ||
    (lead as any)?.parent_lpo_id ||
    lead?.companyName?.includes(' - Parent') ||
    linkedLpoDoc
  );
  const isLpoNetworkBucket = lead.bucket === 'lpo_network' || (lead.bucket as string)?.toLowerCase() === 'lpo_network' || lead.bucket === 'LPO Network' || isLpoLeadProcess;

  let showSchedule = false;
  let showProcessLead = false;
  let showCall = false;
  let showNote = false;
  let showCheckIn = false;
  let showSales = false;

  if (isAdmin || isSuperAdmin || isSalesManager) {
    showSales = true;
    showSchedule = true;
    showProcessLead = true;
    showCall = true;
    showNote = true;
    showCheckIn = true;
  } else if (isLeadGenAdmin) {
    showSales = true;
    showSchedule = true;
    showProcessLead = true;
    showCall = false;
    showNote = true;
    showCheckIn = false;
  } else if (isFieldSales) {
    showSales = true;
    showSchedule = false;
    showProcessLead = false;
    showCall = true;
    showNote = true;
    showCheckIn = true;
  } else if (isDialer) {
    showSales = true;
    showSchedule = true;
    showProcessLead = false;
    showCall = true;
    showNote = true;
    showCheckIn = false;
  } else if (isOperationsRole) {
    showSales = true;
    showSchedule = true;
    showProcessLead = true;
    showCall = false;
    showNote = true;
    showCheckIn = false;
  }

  const refreshLeadData = async () => {
    try {
      const updatedLead = isCompanyProfile
        ? (await getCompanyFromFirebase(lead.id, true)) || (await getLeadFromFirebase(lead.id, true))
        : (await getLeadFromFirebase(lead.id, true)) || (await getCompanyFromFirebase(lead.id, true));
      if (updatedLead) {
        setLead(updatedLead);
        if ((updatedLead.customerStatus === 'Won' || updatedLead.status === 'Won' || (updatedLead.customerStatus as string) === 'Signed' || (updatedLead.status as string) === 'Signed') && !pathname.startsWith('/companies/')) {
          window.location.href = `/companies/${lead.id}`;
        }
      }
      const updatedScfs = await getScfRecords(lead.id);
      setScfLinks(updatedScfs || []);
    } catch (e) {
      console.error("Failed to refresh lead data:", e);
    }
  };

  const requireLeadType = (action: () => void) => {
    if (lead.leadType) {
      action();
    } else {
      setPendingAction(() => action);
      setTempLeadType('');
      setIsMissingLeadTypeDialogOpen(true);
    }
  };

  const handleSaveMissingLeadType = async () => {
    if (!tempLeadType) {
      toast({ variant: 'destructive', title: 'Error', description: 'Please select a lead type.' });
      return;
    }
    try {
      await updateLeadDetails(lead.id, lead, { leadType: tempLeadType });
      setLead(prev => ({ ...prev, leadType: tempLeadType }));
      toast({ title: 'Success', description: 'Lead type saved.' });
      setIsMissingLeadTypeDialogOpen(false);
      if (pendingAction) {
        pendingAction();
        setPendingAction(null);
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'Error', description: 'Could not save lead type.' });
    }
  };

  const checkPrimary = (action: () => void) => {
    if (!lead.contacts?.some(c => c.isPrimary)) {
      toast({
        variant: 'destructive',
        title: 'Primary Contact Required',
        description: 'You must set a Primary Contact in the Contacts tab before proceeding.'
      });
      return;
    }
    action();
  };

  const handleCancelScf = async (scfId: string) => {
    if (!lead?.id) return;
    try {
      await updateScfStatus(lead.id, scfId, 'Cancelled');
      await logActivity(
        lead.id,
        {
          type: 'Update',
          notes: `Cancelled Service Commencement Form (SCF ID: ${scfId})`,
          author: userProfile?.displayName || 'System'
        },
        isCompanyProfile ? 'companies' : 'leads'
      );
      toast({
        title: 'Quote Cancelled',
        description: 'The quote has been cancelled. You can now start a fresh quote from the beginning.',
      });
      refreshLeadData();
    } catch (err) {
      console.error('Failed to cancel SCF:', err);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to cancel quote.',
      });
    }
  };

  const handleAdminUploadScfPdf = async (scfId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !lead?.id) return;

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      toast({ variant: 'destructive', title: 'Invalid File', description: 'Please select a valid PDF file.' });
      return;
    }

    setUploadingScfId(scfId);
    try {
      const storageRef = ref(storage, `scf_documents/${lead.id}_${scfId}_${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const downloadURL = await getDownloadURL(storageRef);

      const uploaderName = userProfile?.displayName || userProfile?.email || 'Admin';
      await updateScfPdfUrl(lead.id, scfId, downloadURL, file.name, uploaderName);

      await logActivity(
        lead.id,
        {
          type: 'Update',
          notes: `Uploaded PDF Service Commencement Form (${file.name}) for SCF ID: ${scfId}`,
          author: uploaderName,
        },
        isCompanyProfile ? 'companies' : 'leads'
      );

      toast({
        title: 'PDF Uploaded',
        description: 'PDF Service Commencement Form uploaded and linked successfully.',
      });
      refreshLeadData();
    } catch (err) {
      console.error('Failed to upload PDF SCF:', err);
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: 'Failed to upload PDF file.',
      });
    } finally {
      setUploadingScfId(null);
    }
  };
  const [isReactivatingAsSigned, setIsReactivatingAsSigned] = useState(false);

  const handleCompleteReSignAsSigned = async () => {
    if (!lead?.id) return;
    try {
      setIsReactivatingAsSigned(true);
      const colName = isCompanyProfile ? 'companies' : 'leads';
      const docRef = doc(firestore, colName, lead.id);
      const nowStr = new Date().toISOString();

      await updateDoc(docRef, {
        status: 'Signed',
        customerStatus: 'Signed',
        updatedAt: nowStr
      });

      await logActivity(
        lead.id,
        {
          type: 'Update',
          notes: 'Customer re-signed status confirmed as Signed following Quote / SCF acceptance.',
          author: userProfile?.displayName || userProfile?.email || 'User'
        },
        colName
      );

      toast({
        title: 'Customer Status Updated',
        description: 'Customer has been successfully confirmed as Signed.'
      });

      refreshLeadData();
    } catch (err: any) {
      console.error('Error marking customer as Signed:', err);
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err?.message || 'Failed to update customer status.'
      });
    } finally {
      setIsReactivatingAsSigned(false);
    }
  };

  const renderActionButtons = () => {
    if (isCompanyProfile) {
      const isQuoteAcceptedCompany = (lead.status as string) === 'Quote Accepted' || (lead.customerStatus as string) === 'Quote Accepted';
      return (
        <div className="flex flex-wrap items-center gap-2">
          {canBtn('btnSendMultisiteEmail') && (
            <Button
              variant="default"
              onClick={() => setIsMultisiteEmailDialogOpen(true)}
              className="bg-[#095c7b] hover:bg-[#074860] text-white font-semibold shadow-sm"
            >
              <Mail className="mr-2 h-4 w-4" />
              Send Email
            </Button>
          )}
          {isQuoteAcceptedCompany && canBtn('btnCompleteReSign') && (
            <Button
              variant="default"
              onClick={handleCompleteReSignAsSigned}
              disabled={isReactivatingAsSigned}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
            >
              {isReactivatingAsSigned ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )}
              Complete Re-sign (Mark as Signed)
            </Button>
          )}
          {localMileStatus?.canReactivate && canBtn('btnReactivateLocalMile') && (
            <Button
              variant="outline"
              onClick={() => setIsReactivateLocalMileOpen(true)}
              className="border-emerald-500 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-300 dark:hover:bg-emerald-950 font-semibold shadow-2xs"
            >
              <RefreshCw className="mr-2 h-4 w-4 text-emerald-600" />
              Reactivate in LocalMile
            </Button>
          )}
          {!isCancelledInLocalMile && canBtn('btnGrantLocalMile') && !isFranchiseeRole(userProfile) && (
            <Button
              variant="outline"
              onClick={() => {
                setPreselectedLocalMileContactId(null);
                setIsLocalMileDialogOpen(true);
              }}
              className="border-sky-300 text-sky-700 hover:bg-sky-50 dark:border-sky-800 dark:text-sky-300 dark:hover:bg-sky-950 font-medium shadow-2xs"
            >
              <Star className="mr-2 h-4 w-4 text-sky-600" />
              Grant LocalMile Access
            </Button>
          )}
        </div>
      );
    }

    if ((!canBtn('btnLeadSaleDeals') || isFranchiseeRole(userProfile)) && !canBtn('btnSendMultisiteEmail')) return null;

    const isLeadWonOrSigned = lead.status === 'Won' || lead.customerStatus === 'Won' || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed';
    const isQuoteAccepted = isScfAcceptedForLead(lead);

    const isFranchisee = isFranchiseeRole(userProfile);

    const sendMultisiteEmailItem = canBtn('btnSendMultisiteEmail') ? (
      <DropdownMenuItem
        key="multisite-send-email"
        onSelect={(e) => {
          e.preventDefault();
          setIsSalesDropdownOpen(false);
          setIsMultisiteEmailDialogOpen(true);
        }}
      >
        <Mail className="mr-2 h-4 w-4 text-[#095c7b]" />Send Email
      </DropdownMenuItem>
    ) : null;

    const signupItem = !canBtn('btnLeadQuoteAndSignup') ? null : (
      <DropdownMenuItem
        key="signup"
        onSelect={(e) => {
          e.preventDefault();
          if (!isQuoteAccepted) {
            setIsMissingScfAlertOpen(true);
            return;
          }
          requireLeadType(() => checkPrimary(async () => { await ensureFranchiseeIdField(); setServiceSelectionMode('Signup'); setIsServiceSelectionOpen(true); }));
        }}
      >
        <Briefcase className="mr-2 h-4 w-4" />Signup
      </DropdownMenuItem>
    );

    const quoteItem = !canBtn('btnLeadQuoteAndSignup') ? null : (
      <DropdownMenuItem
        key="quote"
        onSelect={(e) => {
          e.preventDefault();
          requireLeadType(() => checkPrimary(async () => {
            if (isLpoLeadProcess) {
              const syncCheck = await checkLpoHierarchyNetSuiteSync(lead.id);
              if (!syncCheck.isAllSynced) {
                toast({
                  variant: 'destructive',
                  title: 'NetSuite Sync Required',
                  description: `Quote process cannot be initiated. The parent lead and all associated child leads must be synced with NetSuite first (${syncCheck.unsyncedCount} unsynced). Please click 'Sync NetSuite (LPO Hierarchy)'.`,
                });
                return;
              }
            }
            await ensureFranchiseeIdField();
            if (isQuoteAccepted) {
              setIsAcceptedQuoteWarningOpen(true);
              return;
            }
            setServiceSelectionMode('Quote');
            setIsServiceSelectionOpen(true);
          }));
        }}
      >
        <Briefcase className="mr-2 h-4 w-4" />Quote
      </DropdownMenuItem>
    );

    const trialsExceeded = !isSignedCustomer(lead) && !isLostCustomerOrLead(lead) && lead.localMileTrialsRemaining !== undefined && lead.localMileTrialsRemaining <= 1;

    const freeTrialItem = (
      <DropdownMenuSub key="trial">
        <DropdownMenuSubTrigger disabled={trialsExceeded} className={trialsExceeded ? "opacity-50 cursor-not-allowed text-muted-foreground flex justify-between items-center w-full" : ""}>
          <span className="flex items-center">
            <Star className="mr-2 h-4 w-4" />Free Trial
          </span>
          {trialsExceeded && (
            <span className="text-[9px] bg-red-100 text-red-800 px-1.5 py-0.5 rounded ml-2 uppercase font-bold shrink-0">
              Restricted
            </span>
          )}
        </DropdownMenuSubTrigger>
        {!trialsExceeded && (
          <DropdownMenuPortal>
            <DropdownMenuSubContent>
              <DropdownMenuItem disabled={userProfile?.activeRole === 'user'} onSelect={(e) => { e.preventDefault(); requireLeadType(() => checkPrimary(async () => { await ensureFranchiseeIdField(); setIsShipMateDialogOpen(true); })); }}>ShipMate</DropdownMenuItem>
              <DropdownMenuItem onSelect={(e) => { e.preventDefault(); requireLeadType(() => checkPrimary(async () => { await ensureFranchiseeIdField(); setPreselectedLocalMileContactId(null); setIsLocalMileDialogOpen(true); })); }}>LocalMile</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        )}
      </DropdownMenuSub>
    );

    const isTrialingLocalMile = lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile';
    const isTrialingShipMate = lead.status === 'Trialing ShipMate' || lead.customerStatus === 'Trialing ShipMate';

    const stopLocalMileItem = isTrialingLocalMile ? (
      <DropdownMenuItem
        key="stop-localmile"
        className="text-amber-700 dark:text-amber-400 font-medium cursor-pointer"
        onSelect={(e) => {
          e.preventDefault();
          setStopTrialType('LocalMile');
        }}
      >
        <AlertTriangle className="mr-2 h-4 w-4 text-amber-600" />Stop LocalMile Trial
      </DropdownMenuItem>
    ) : null;

    const stopShipMateItem = isTrialingShipMate ? (
      <DropdownMenuItem
        key="stop-shipmate"
        className="text-amber-700 dark:text-amber-400 font-medium cursor-pointer"
        onSelect={(e) => {
          e.preventDefault();
          setStopTrialType('ShipMate');
        }}
      >
        <AlertTriangle className="mr-2 h-4 w-4 text-amber-600" />Stop ShipMate Trial
      </DropdownMenuItem>
    ) : null;

    const grantLocalMileItem = !isCancelledInLocalMile && canBtn('btnGrantLocalMile') && !isFranchiseeRole(userProfile) ? (
      <DropdownMenuItem
        key="grant-localmile"
        onSelect={(e) => {
          e.preventDefault();
          requireLeadType(() => checkPrimary(async () => {
            await ensureFranchiseeIdField();
            setPreselectedLocalMileContactId(null);
            setIsLocalMileDialogOpen(true);
          }));
        }}
      >
        <Star className="mr-2 h-4 w-4 text-sky-600" />Grant LocalMile Access
      </DropdownMenuItem>
    ) : null;

    const isChildLpoLead = Boolean(isLpoLeadProcess && (lead.isChildLead || (lead.parentLeadId && !lead.isParentLead)));

    const reactivateLocalMileItem = localMileStatus?.canReactivate ? (
      <DropdownMenuItem
        key="reactivate-localmile"
        className="text-emerald-700 dark:text-emerald-400 font-semibold cursor-pointer"
        onSelect={(e) => {
          e.preventDefault();
          setIsReactivateLocalMileOpen(true);
        }}
      >
        <RefreshCw className="mr-2 h-4 w-4 text-emerald-600" />Reactivate in LocalMile
      </DropdownMenuItem>
    ) : null;

    let salesItems: React.ReactNode[] = (isChildLpoLead)
      ? [sendMultisiteEmailItem].filter(Boolean)
      : (isLeadWonOrSigned)
        ? [sendMultisiteEmailItem, reactivateLocalMileItem, grantLocalMileItem].filter(Boolean)
        : (isMailPlusPtyLtd && !isLpoLeadProcess)
          ? [sendMultisiteEmailItem].filter(Boolean)
          : (isMailPlusPtyLtd && isLpoLeadProcess)
            ? [quoteItem, signupItem, sendMultisiteEmailItem].filter(Boolean)
            : [quoteItem, signupItem, sendMultisiteEmailItem, freeTrialItem, stopLocalMileItem, stopShipMateItem].filter(Boolean);

    const hasSalesItems = salesItems.length > 0;
    const canShowLpoPlus = !isLeadWonOrSigned && !isLpoNetworkBucket && canBtn('btnPushToLpoPlus');

    const isNumericLeadId = /^\d+$/.test(lead.id);
    const isLeadSyncedWithNetSuite = isNumericLeadId || Boolean(lead.syncedWithNetSuite || (lead as any).netsuiteId || (lead as any).internalid);
    const canAccessNetSuiteSync = canBtn('btnSyncLpoNetSuite');
    const showNetSuiteSyncBtn = isLpoLeadProcess && canAccessNetSuiteSync && !isNumericLeadId && !isLeadSyncedWithNetSuite;

    if (!hasSalesItems && !showNetSuiteSyncBtn && !canShowLpoPlus) return null;

    return (
      <div className="flex flex-wrap items-center gap-2">
        {isLeadWonOrSigned && canBtn('btnSendMultisiteEmail') && (
          <Button
            variant="default"
            onClick={() => setIsMultisiteEmailDialogOpen(true)}
            className="bg-[#095c7b] hover:bg-[#074860] text-white font-semibold shadow-sm"
          >
            <Mail className="mr-2 h-4 w-4" />
            Send Email
          </Button>
        )}
        {canShowLpoPlus && (() => {
          const isAmOrSalesMgr = isAccountOrSalesManager(userProfile, isSuperAdmin);
          const isTrialingLocalMile = lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile';
          const isLost = lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost');
          const hasValidLpoAnswers = (lead.hasMyPostBusinessAccount === 'No' && lead.parcelVolumeGreaterThan20 === 'Yes');
          const isPushEligible = (lpoConnectActive || isAmOrSalesMgr) && !isTrialingLocalMile && !isLost && (hasValidLpoAnswers || isAmOrSalesMgr);
          return (
            <div className="flex flex-col gap-1">
              <Button
                variant={lead.lpoPlusOpportunity ? "default" : "outline"}
                onClick={handleToggleLpoPlus}
                disabled={isPushingLpoPlus || isLost || (!lead.lpoPlusOpportunity && !isPushEligible)}
                className={lead.lpoPlusOpportunity
                  ? "bg-[#095c7b] hover:bg-[#053647] text-white border-transparent"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50"}
              >
                <Building className="mr-2 h-4 w-4" />
                {lead.lpoPlusOpportunity ? 'In LPO.Plus' : 'Push to LPO.Plus'}
              </Button>
              {(!lead.lpoPlusOpportunity || isLost) && (!isPushEligible || isLost) && (
                <span className="text-[10px] text-red-600 font-medium max-w-[220px] leading-tight mt-0.5">
                  {isLost
                    ? "Disabled: Lead is marked as Lost"
                    : isTrialingLocalMile
                      ? "Disabled: Lead is currently on LocalMile trial"
                      : !lpoConnectActive && !isAmOrSalesMgr
                        ? "Disabled: Linked LPO is Inactive"
                        : "Disabled: Requires Existing Account 'No' AND Volume > 20 'Yes'"}
                </span>
              )}
            </div>
          );
        })()}
        {showNetSuiteSyncBtn && (
          <>
            <Button
              variant="outline"
              onClick={handleSyncLpoNetSuite}
              disabled={isSyncingLpoNetSuite}
              className="border-sky-600 text-sky-700 hover:bg-sky-50 font-semibold shadow-sm"
            >
              <Sparkles className={`mr-2 h-4 w-4 text-sky-600 ${isSyncingLpoNetSuite ? 'animate-spin' : ''}`} />
              {isSyncingLpoNetSuite ? 'Syncing NetSuite...' : 'Sync NetSuite (LPO Hierarchy)'}
            </Button>

            {isSyncingLpoNetSuite && (
              <div className="fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-center text-white p-6 transition-all duration-300">
                <div className="bg-slate-900 border border-slate-700/80 rounded-2xl p-8 max-w-lg w-full shadow-2xl flex flex-col items-center text-center space-y-5">
                  <div className="relative flex items-center justify-center">
                    <div className="absolute inset-0 rounded-full bg-sky-500/20 animate-ping"></div>
                    <div className="h-16 w-16 rounded-full bg-sky-950 border border-sky-500/40 flex items-center justify-center">
                      <Loader2 className="h-9 w-9 text-sky-400 animate-spin" />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-xl font-bold text-slate-100 tracking-tight">Syncing NetSuite & Converting Lead Hierarchy</h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      Submitting Parent Lead & Child Leads to NetSuite API, linking Child Leads under Parent Customer ID, and re-keying all Firestore documents to numeric NetSuite IDs...
                    </p>
                  </div>
                  <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden border border-slate-700">
                    <div className="bg-gradient-to-r from-sky-500 to-blue-600 h-full animate-pulse w-full rounded-full"></div>
                  </div>
                  <div className="bg-amber-950/60 border border-amber-500/40 rounded-xl p-3.5 w-full">
                    <p className="text-xs text-amber-300 font-medium flex items-center justify-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0" />
                      Action Locked: Please wait for NetSuite creation and numeric ID conversion to complete before sending quotes or modifying lead details.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
        {canBtn('btnLeadSaleDeals') && !isFranchiseeRole(userProfile) && hasSalesItems && (isNumericLeadId || canBtn('btnSendMultisiteEmail')) && (
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <DropdownMenu open={isSalesDropdownOpen} onOpenChange={(open) => {
                    if (open) {
                      refreshLead(true);
                      if (canUseMultisiteEmail) {
                        setIsSalesDropdownOpen(true);
                      } else {
                        requireLeadType(() => setIsSalesDropdownOpen(true));
                      }
                    } else {
                      setIsSalesDropdownOpen(false);
                    }
                  }}>
                    <DropdownMenuTrigger asChild disabled={!isActionable && !canUseMultisiteEmail}>
                      <Button id="step-sale-deals" disabled={!isActionable && !canUseMultisiteEmail} className="bg-amber-500 hover:bg-amber-600 text-white border-transparent disabled:opacity-50"><Briefcase className="mr-2 h-4 w-4" />Sale Deals</Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {salesItems}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
              </TooltipTrigger>
              {!isActionable && !canUseMultisiteEmail && (
                <TooltipContent side="bottom" className="max-w-xs text-xs bg-slate-900 text-white p-3 shadow-xl">
                  <p className="font-bold text-amber-400">Sale Deals Disabled</p>
                  <p className="mt-1">
                    {['account manager', 'account managers'].includes((userProfile?.activeRole || '').toLowerCase().trim()) && (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim() === 'outbound' ? (
                      'Leads in the Outbound bucket cannot be processed by Account Managers. Switch your active role to Dialer or move the lead to the Account Manager bucket.'
                    ) : (
                      <>This lead is assigned to <strong>{lead.accountManagerAssigned || lead.dialerAssigned || 'another rep'}</strong>. Click <strong>Request Lead Assignment</strong> to ask Sales Management to assign this lead to you.</>
                    )}
                  </p>
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>
        )}
      </div>
    );
  };

  const callActivities = useMemo(() => (activities || []).filter(a => a.type === 'Call'), [activities]);

  const callHistory = useMemo(() => {
    const calls = (activities || []).filter(a => a.type === 'Call' && a.callId);
    return [...calls].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }, [activities]);

  const pendingCalls = useMemo(() => {
    return (activities || []).filter(a =>
      a.type === 'Call' &&
      !a.callId &&
      (a.telephonyStatus === 'initiated' || a.aircallStatus === 'initiated' || a.notes?.toLowerCase().includes('initiated call'))
    ).sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
  }, [activities]);

  const sortedNotes = useMemo(() => {
    return [...(lead.notes || notes || [])].sort((a, b) => new Date(b.date || (b as any).createdAt || 0).getTime() - new Date(a.date || (a as any).createdAt || 0).getTime());
  }, [lead.notes, notes]);

  const sortedActivities = useMemo(() => {
    return [...(activities || [])].sort((a, b) => new Date(b.date || (b as any).createdAt || 0).getTime() - new Date(a.date || (a as any).createdAt || 0).getTime());
  }, [activities]);

  const sortedEmails = useMemo(() => {
    return [...(lead.emails || [])].sort((a, b) => new Date(b.sentAt || (b as any).date || (b as any).createdAt || 0).getTime() - new Date(a.sentAt || (a as any).date || (a as any).createdAt || 0).getTime());
  }, [lead.emails]);

  const resolvedCallAttempts = useMemo(() => {
    if (callActivities.length > 0) return callActivities.length;
    if (typeof lead.attemptCount === 'number') return lead.attemptCount;
    if (typeof lead.totalCalls === 'number') return lead.totalCalls;
    return 0;
  }, [callActivities.length, lead.attemptCount, lead.totalCalls]);

  const uniqueCallIdsCount = useMemo(() => {
    const callIds = new Set<string>();
    (activities || []).forEach(a => {
      if (a.type === 'Call' && a.callId) {
        callIds.add(a.callId);
      }
    });
    return callIds.size;
  }, [activities]);
  const fullAddressStr = lead.address ? formatAddressString(lead.address) : 'No address available';

  return (
    <>
      <PostCallOutcomeDialog
        lead={lead}
        lpoConnectActive={lpoConnectActive}
        isOpen={showPostCallDialog}
        onClose={() => setShowPostCallDialog(false)}
        onOutcomeLogged={handleCallLogged}
        onSessionNext={handleNextLead}
        isSessionActive={isSessionActive}
        processMode={dialogProcessMode}
        initialOutcome={preSelectedOutcome}
      />
      <RequestAssignmentDialog
        lead={lead}
        isOpen={isRequestAssignmentOpen}
        onOpenChange={setIsRequestAssignmentOpen}
      />
      {!isFranchiseeRole(userProfile) && (
        <MergeDuplicatesDialog
          currentLead={lead}
          duplicates={duplicateLeads}
          isOpen={isMergeDialogOpen}
          onOpenChange={setIsMergeDialogOpen}
          onDismissed={() => {
            handleDismissDuplicate();
            setIsMergeDialogOpen(false);
          }}
          onMerged={(targetLeadId) => {
            if (targetLeadId !== lead.id) {
              window.location.href = `/leads/${targetLeadId}`;
            } else {
              getLeadFromFirebase(lead.id, true).then((updatedLead) => {
                if (updatedLead) {
                  setLead(updatedLead);
                }
              });
              setDuplicateLeads([]);
            }
          }}
        />
      )}
      <MoveToNurtureDialog
        leads={[lead]}
        isOpen={isMoveToNurtureDialogOpen}
        onOpenChange={setIsMoveToNurtureDialogOpen}
        onLeadsMoved={async () => {
          try {
            const updatedLead = await getLeadFromFirebase(lead.id, true);
            if (updatedLead) {
              setLead(updatedLead);
            }
          } catch (e) {
            console.error("Failed to refresh lead data:", e);
          }
        }}
      />
      <SmsDialog
        isOpen={smsDialogOpen}
        onClose={() => setSmsDialogOpen(false)}
        phoneNumber={smsTargetPhone}
        recipientName={smsTargetName}
        lead={lead}
      />
      <Dialog open={isMissingLeadTypeDialogOpen} onOpenChange={setIsMissingLeadTypeDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Select Lead Type</DialogTitle>
            <DialogDescription>Please specify the type of this lead before proceeding.</DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Select value={tempLeadType} onValueChange={setTempLeadType}>
              <SelectTrigger>
                <SelectValue placeholder="Select a type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Product">Product</SelectItem>
                <SelectItem value="Service">Service</SelectItem>
                <SelectItem value="Service & Product">Service &amp; Product</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsMissingLeadTypeDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveMissingLeadType}>Save &amp; Continue</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AddToMarketingListDialog
        leads={[lead]}
        isOpen={isMarketingListDialogOpen}
        onOpenChange={setIsMarketingListDialogOpen}
        onLeadsAdded={() => {
          // refresh data
          refreshLeadData();
          logActivity(lead.id, {
            type: 'Update',
            notes: `Added to marketing list(s)`,
            author: user?.displayName || 'Unknown'
          });
        }}
        existingLists={allMarketingLists.length > 0 ? allMarketingLists : (lead.marketingLists || [])}
      />
      <Dialog open={!!previewEmail} onOpenChange={(open) => !open && setPreviewEmail(null)}>
        <DialogContent className="max-w-2xl h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{previewEmail?.subject}</DialogTitle>
            <DialogDescription>To: {previewEmail?.recipient}</DialogDescription>
          </DialogHeader>
          <div className="flex-1 mt-4 border rounded-md overflow-hidden min-h-[450px]">
            <iframe
              title="Email Preview"
              srcDoc={previewEmail?.bodyHtml || ''}
              className="w-full h-full border-none bg-white"
            />
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!forwardEmail} onOpenChange={(open) => !open && setForwardEmail(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Forward Email</DialogTitle>
            <DialogDescription>Enter the recipient's email address to forward this message.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>To</Label>
              <Input
                placeholder="recipient@example.com"
                value={forwardEmailTarget}
                onChange={(e) => setForwardEmailTarget(e.target.value)}
              />
              {accountManagerEmail && (
                <p
                  className="text-xs text-muted-foreground mt-1 cursor-pointer hover:underline"
                  onClick={() => {
                    const current = forwardEmailTarget.trim();
                    if (!current) setForwardEmailTarget(accountManagerEmail);
                    else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(accountManagerEmail.toLowerCase())) {
                      setForwardEmailTarget(current + ', ' + accountManagerEmail);
                    }
                  }}
                >
                  Suggestion (Account Manager): <span className="font-semibold text-primary">{accountManagerEmail}</span>
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForwardEmail(null)}>Cancel</Button>
            <Button onClick={handleForwardEmail} disabled={isForwarding || !forwardEmailTarget}>
              {isForwarding ? <Loader className="mr-2 h-4 w-4" /> : null}
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!pendingPortalAction}
        onOpenChange={(open) => {
          if (!open) setPendingPortalAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-800">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              {pendingPortalAction?.action === 'delete'
                ? `Cannot Delete Contact — ${pendingPortalAction.portal.platformLabel} Access Detected`
                : `${pendingPortalAction?.portal.platformLabel} Account Detected`}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-700 space-y-2">
              {pendingPortalAction?.action === 'delete' ? (
                <span>
                  <strong>{pendingPortalAction.contact.name || pendingPortalAction.contact.email}</strong> (
                  <strong>{pendingPortalAction.contact.email}</strong>) is currently registered in{' '}
                  <strong>{pendingPortalAction.portal.platformLabel}</strong>. Only <strong>Admins</strong> and{' '}
                  <strong>Superadmins</strong> are permitted to delete contacts that have LocalMile or ShipMate access.
                </span>
              ) : (
                <span>
                  <strong>{pendingPortalAction?.contact.name || pendingPortalAction?.contact.email}</strong> (
                  <strong>{pendingPortalAction?.contact.email}</strong>) is currently registered in{' '}
                  <strong>{pendingPortalAction?.portal.platformLabel}</strong>. Editing this contact (especially their
                  email address) may affect their {pendingPortalAction?.portal.platformLabel} portal access and
                  notifications.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            {pendingPortalAction?.action === 'delete' ? (
              <AlertDialogCancel onClick={() => setPendingPortalAction(null)}>Close</AlertDialogCancel>
            ) : (
              <>
                <AlertDialogCancel onClick={() => setPendingPortalAction(null)}>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-amber-600 text-white hover:bg-amber-700"
                  onClick={() => {
                    if (pendingPortalAction) {
                      setEditContactPortalResult(pendingPortalAction.portal);
                      setContactToEdit(pendingPortalAction.contact);
                    }
                    setPendingPortalAction(null);
                  }}
                >
                  Proceed to Edit
                </AlertDialogAction>
              </>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!contactToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setContactToDelete(null);
            setAcknowledgePortalDelete(false);
            setDeleteContactPortalResult(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contact</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {contactToDelete?.name}? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {(() => {
            const portalAccess = deleteContactPortalResult ?? getContactPortalAccess(contactToDelete);
            if (!portalAccess.hasAnyAccess) return null;
            return (
              <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-amber-900">
                      {portalAccess.platformLabel} Access Warning
                    </p>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      <strong>{contactToDelete?.name || contactToDelete?.email}</strong> currently has active{" "}
                      <strong>{portalAccess.platformLabel}</strong> access ({contactToDelete?.email}). Deleting this
                      contact from Prospect+ will not automatically revoke or remove their{" "}
                      {portalAccess.platformLabel} portal login.
                    </p>
                  </div>
                </div>
                <label className="flex items-start gap-2 cursor-pointer pt-1 text-xs font-medium text-amber-900">
                  <Checkbox
                    checked={acknowledgePortalDelete}
                    onCheckedChange={(checked) => setAcknowledgePortalDelete(checked === true)}
                    className="mt-0.5 border-amber-400 data-[state=checked]:bg-amber-600 data-[state=checked]:border-amber-600"
                  />
                  <span>
                    I understand this contact has {portalAccess.platformLabel} access and want to proceed with deletion.
                  </span>
                </label>
              </div>
            );
          })()}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingContact}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDeleteContact();
              }}
              disabled={isDeletingContact || ((deleteContactPortalResult ?? getContactPortalAccess(contactToDelete)).hasAnyAccess && !acknowledgePortalDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeletingContact ? <Loader className="mr-2 h-4 w-4" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div className="flex flex-col gap-6">
        <SpecialCustomerBanner
          leadOrCompany={lead}
          collectionType="leads"
          onUpdated={() => {
            refreshLeadData();
          }}
        />
        {(() => {
          const isAlphanumericId = !/^\d+$/.test(lead.id);
          const isSyncFailed = lead.netSuiteSyncStatus === 'failed';
          const isLpoNetwork = lead.bucket === 'lpo_network' || (lead.bucket as string)?.toLowerCase() === 'lpo_network' || lead.bucket === 'LPO Network' || isLpoLeadProcess;
          const showBanner = (isAlphanumericId || isSyncFailed) && !isLpoNetwork;

          if (!showBanner) return null;

          return (
            <Alert variant={isSyncFailed ? "destructive" : "default"} className={cn("p-4 border shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4", isSyncFailed ? "bg-red-50 border-red-300 text-red-900" : "bg-amber-50/90 border-amber-300 text-amber-950")}>
              <div className="flex items-start gap-3">
                {isSyncFailed ? (
                  <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <AlertTitle className="text-sm font-bold flex items-center gap-2">
                    {isSyncFailed ? (
                      <span>NetSuite Creation Failed: {lead.netSuiteSyncError || rekeyError || 'API Error'}</span>
                    ) : (
                      <span>Temporary Alphanumeric Lead ID ({lead.id})</span>
                    )}
                    <Badge variant="outline" className={cn("text-[10px] uppercase tracking-wider font-semibold", isSyncFailed ? "bg-red-100 text-red-800 border-red-300" : "bg-amber-100 text-amber-800 border-amber-300")}>
                      {isSyncFailed ? `Attempt ${lead.netSuiteSyncAttemptCount || 1}` : 'Unsynced to NetSuite'}
                    </Badge>
                  </AlertTitle>
                  <AlertDescription className="text-xs mt-1 text-slate-700 leading-relaxed">
                    {isSyncFailed
                      ? `NetSuite creation encountered an issue. Click below to retry creating this lead in NetSuite and re-keying its document ID to the official numeric NetSuite Internal ID.`
                      : `This lead was created locally with temporary document ID "${lead.id}". Click below to create it in NetSuite and re-key its document ID to an official numeric NetSuite Internal ID.`}
                  </AlertDescription>
                </div>
              </div>
              <Button
                onClick={handleRekeyToNetSuite}
                disabled={isRekeying}
                className={cn("shrink-0 font-semibold shadow-sm transition-all flex items-center gap-2", isSyncFailed ? "bg-red-600 hover:bg-red-700 text-white" : "bg-amber-600 hover:bg-amber-700 text-white")}
              >
                {isRekeying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                {isSyncFailed ? 'Retry NetSuite Creation' : 'Create in NetSuite & Convert to Numeric ID'}
              </Button>
            </Alert>
          );
        })()}
        <header className="bg-white dark:bg-card rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
          {/* Top Utility & Timezone Bar */}
          <div className="px-5 py-3 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" onClick={handleBackToLeads} disabled={loadingBack} className="h-8 px-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-white">
                {loadingBack ? <Loader /> : <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />}
                Back to {isCompanyProfile ? 'Signed Customers' : 'All Leads'}
              </Button>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
              <Button
                variant="outline"
                size="sm"
                onClick={() => refreshLead(false)}
                disabled={isRefreshing}
                className="h-8 text-xs bg-white hover:bg-slate-50 border-slate-200/90 font-medium"
              >
                <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5 text-slate-500", isRefreshing && "animate-spin")} />
                Refresh
              </Button>
              {!isCompanyProfile && !isMultiSiteBucket(lead) && lead.bucket !== 'lpo_network' && canBtn('btnLeadMerge') && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsMergeDialogOpen(true)}
                  className="h-8 text-xs bg-amber-50/60 border-amber-200 text-amber-900 hover:bg-amber-100/80 font-semibold"
                >
                  <GitMerge className="mr-1.5 h-3.5 w-3.5 text-amber-600" />
                  Merge Lead
                </Button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Compact Live Local Time Zone Indicator */}
              {(() => {
                const leadAddr = formatAddressString(lead.address) || formatAddressString(lead.postalAddress) || "";
                const targetLocation = parseLocationFromAddress(leadAddr, lead.state || lead.address?.state);
                const localTimeInfo = getLocalTimeDetails(targetLocation.zone);
                const diffHoursAbs = Math.abs(localTimeInfo.diffHours);
                const diffText = localTimeInfo.diffHours === 0
                  ? "Same timezone"
                  : `${diffHoursAbs}h ${localTimeInfo.diffHours > 0 ? "ahead" : "behind"}`;

                return (
                  <div className={cn(
                    "px-3 py-1 rounded-full flex items-center gap-2 border text-xs font-medium",
                    localTimeInfo.isOpen
                      ? "bg-emerald-50/90 border-emerald-200/80 text-emerald-900"
                      : "bg-amber-50/90 border-amber-200/80 text-amber-900"
                  )}>
                    <span className={cn("w-2 h-2 rounded-full shrink-0", localTimeInfo.isOpen ? "bg-emerald-500" : "bg-amber-500")} />
                    <Clock className={cn("h-3.5 w-3.5 shrink-0", localTimeInfo.isOpen ? "text-emerald-600" : "text-amber-600")} />
                    <span className="font-bold">{localTimeInfo.timeStr} {localTimeInfo.dayStr}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{targetLocation.label} ({localTimeInfo.tzAbbr})</span>
                    <span className="hidden md:inline text-slate-300">|</span>
                    <span className="hidden md:inline font-semibold">{localTimeInfo.isOpen ? "Business hours" : "After hours"}</span>
                    <span className="hidden xl:inline text-slate-400">({diffText})</span>
                  </div>
                );
              })()}

              {isSessionActive && (
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={handleEndSession} variant="destructive" className="h-8 text-xs"><XCircle className="mr-1.5 h-3.5 w-3.5" />End Session</Button>
                  <Button size="sm" onClick={handleNextLead} disabled={loadingNextLead} className="h-8 text-xs">{loadingNextLead ? <Loader /> : <SkipForward className="mr-1.5 h-3.5 w-3.5" />}Next</Button>
                </div>
              )}
            </div>
          </div>

          {/* Main Identity & Actions Row */}
          <div className="p-4 sm:p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
              <div className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-xl bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/15 overflow-hidden relative shadow-2xs">
                {lead.avatarUrl ? (
                  <img src={lead.avatarUrl} alt={lead.companyName} className="h-full w-full rounded-xl object-cover" />
                ) : lead.websiteUrl ? (
                  <>
                    <img
                      src={`https://logo.clearbit.com/${lead.websiteUrl.replace(/^(?:https?:\/\/)?(?:www\.)?/i, "").split('/')[0]}`}
                      alt={lead.companyName}
                      className="h-full w-full object-contain p-1.5 bg-white"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        if (e.currentTarget.nextElementSibling) {
                          e.currentTarget.nextElementSibling.classList.remove('hidden');
                        }
                      }}
                    />
                    <Building2 className="h-8 w-8 hidden" />
                  </>
                ) : (
                  <Building2 className="h-8 w-8" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
                  <h1 className="text-xl sm:text-2xl xl:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 break-words leading-tight">
                    {lead.companyName}
                  </h1>
                  <LeadStatusBadge status={
                    (lead.customerStatus?.trim() === 'SUSPECT-Unqualified' || lead.customerStatus?.trim() === 'SUSPECT - Unqualified' || lead.customerStatus?.trim().toUpperCase() === 'SUSPECT-UNQUALIFIED')
                      ? 'New'
                      : (lead.customerStatus?.trim() === 'Cancellation Requested' || lead.customerStatus?.trim() === 'Service Change Requested' || lead.customerStatus?.trim() === 'Cancellation Pending')
                        ? ('Signed' as unknown as LeadStatus)
                        : ((lead.customerStatus || lead.status) as LeadStatus)
                  } />
                  <button
                    type="button"
                    onClick={() => {
                      if (lead.prospectPlusId) {
                        navigator.clipboard.writeText(lead.prospectPlusId);
                        toast({ title: 'Copied', description: `Prospect+ ID (${lead.prospectPlusId}) copied to clipboard.` });
                      }
                    }}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200/90 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors",
                      lead.prospectPlusId ? "hover:bg-slate-200/80 cursor-pointer" : "opacity-75 cursor-default"
                    )}
                    title={lead.prospectPlusId ? "Click to copy Prospect+ ID" : "Prospect+ ID"}
                  >
                    <Shield className="w-3 h-3 text-[#095c7b] shrink-0" />
                    <span>Prospect+ ID: <strong className="font-mono text-slate-900 dark:text-white">{lead.prospectPlusId || 'None'}</strong></span>
                  </button>
                </div>

                {/* Primary Classification & Ownership Pills */}
                <div className="flex flex-wrap items-center gap-2 mt-2.5">
                  {/* Interactive Lead Type Badge Dropdown (Read-only for Franchisees) */}
                  {isFranchiseeUser ? (
                    <Badge
                      variant="outline"
                      className="h-6 text-xs font-semibold px-2.5 rounded-full bg-slate-100 text-slate-800 border-slate-300 inline-flex items-center gap-1.5"
                    >
                      <Tag className="w-3 h-3 text-[#095c7b] shrink-0" />
                      <span>{lead.leadType || 'Not Set'}</span>
                    </Badge>
                  ) : (
                    <Select
                      value={lead.leadType || ""}
                      onValueChange={async (val) => {
                        try {
                          await updateLeadDetails(lead.id, lead, { leadType: val });
                          setLead(prev => ({ ...prev, leadType: val }));
                          toast({ title: 'Updated', description: 'Lead type saved.' });
                        } catch (e) {
                          toast({ variant: 'destructive', title: 'Error', description: 'Failed to update lead type.' });
                        }
                      }}
                    >
                      <SelectTrigger className={cn(
                        "h-6 text-xs font-semibold px-2.5 rounded-full border transition-all inline-flex items-center gap-1.5 w-auto focus:ring-0 focus:ring-offset-0",
                        lead.leadType
                          ? "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border-slate-300"
                          : "bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-400 font-bold"
                      )}>
                        <Tag className="w-3 h-3 text-[#095c7b] shrink-0" />
                        <SelectValue placeholder="Select Lead Type *" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Product">Product</SelectItem>
                        <SelectItem value="Service">Service</SelectItem>
                        <SelectItem value="Service & Product">Service &amp; Product</SelectItem>
                      </SelectContent>
                    </Select>
                  )}

                  {/* Consolidated Bucket & Owner Badge */}
                  <Badge variant="outline" className="bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/20 font-semibold text-xs px-2.5 py-0.5 rounded-full">
                    {(() => {
                      const b = lead.bucket?.toLowerCase().replace(/ /g, '_');
                      if (b === 'lpo_network' || isLpoLeadProcess) {
                        return `LPO Network • AM: ${lead.accountManagerAssigned || lead.salesRepAssigned || 'Unassigned'}`;
                      }
                      if (b === 'multisite') {
                        return `MultiSite • AM: ${lead.accountManagerAssigned || 'Unassigned'}`;
                      }
                      if (b === 'inbound') {
                        return `Inbound • AM: ${lead.accountManagerAssigned || 'Unassigned'}`;
                      }
                      if (b === 'outbound' || (!b && !lead.fieldSales)) {
                        return `Outbound • Dialer: ${lead.dialerAssigned || 'Unassigned'}`;
                      }
                      if (b === 'customer_success') {
                        return `Customer Success • CS: ${lead.customerSuccessAssigned || 'Unassigned'}`;
                      }
                      if (b === 'account_manager') {
                        return `Account Manager • AM: ${lead.accountManagerAssigned || 'Unassigned'}`;
                      }
                      if (b === 'field_sales' || (!b && lead.fieldSales)) {
                        return `Field Sales • Rep: ${lead.salesRepAssigned || lead.fieldRepAssigned || 'Unassigned'}`;
                      }
                      if (b === 'nurture') {
                        return `Nurture • AM: ${lead.accountManagerAssigned || 'Unassigned'}`;
                      }
                      if (b === 'marketing') {
                        return `Marketing • AM: ${lead.accountManagerAssigned || 'Unassigned'}`;
                      }
                      if (b === 'lpo_plus') {
                        return `LPO.Plus • AM: ${lead.accountManagerAssigned || 'Unassigned'}`;
                      }
                      return lead.bucket || 'Unassigned';
                    })()}
                  </Badge>

                  {/* Health Score */}
                  {!isFranchiseeRole(userProfile) && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button type="button" className="inline-flex items-center gap-1.5 bg-slate-100/80 hover:bg-slate-200/70 dark:bg-slate-800 px-2.5 py-0.5 rounded-full border border-slate-200/80 cursor-pointer transition-colors text-xs font-semibold text-slate-700 dark:text-slate-200" title="Click to see how this score is calculated">
                          <ActivityIcon className={cn("w-3.5 h-3.5", engagementScore > 75 ? "text-emerald-600" : engagementScore > 40 ? "text-amber-500" : "text-rose-500")} />
                          <span>Health: {engagementScore}/100</span>
                        </button>
                      </PopoverTrigger>
                      <PopoverContent className="w-80 p-4">
                        <div className="space-y-3">
                          <h4 className="font-semibold text-sm">Health Score Calculation</h4>
                          <p className="text-xs text-muted-foreground">
                            The health score ({engagementScore}/100) is automatically calculated based on several factors:
                          </p>
                          <ul className="text-xs space-y-1.5 list-disc pl-4 text-muted-foreground">
                            <li><strong>Activity:</strong> Frequency and recency of calls, emails, and meetings.</li>
                            <li><strong>Discovery:</strong> Completeness of gathered information (e.g., shipping volume, pain points).</li>
                            <li><strong>AI Fit:</strong> How well the lead matches the ideal customer profile.</li>
                          </ul>
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center xl:justify-end gap-2 shrink-0">
              {renderActionButtons()}
            </div>
          </div>

          {/* Unified KPI, Telemetry & AI Next Best Action Footer Strip */}
          <div className="px-4 sm:px-6 py-3 bg-slate-50/50 dark:bg-slate-900/30 border-t border-slate-100 dark:border-slate-800 flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="bg-white dark:bg-slate-900 text-[#095c7b] border-slate-200 font-semibold text-xs flex items-center gap-1.5 px-2.5 py-0.5 shadow-2xs" title="Number of calls with a unique AirCall ID">
                <Phone className="w-3.5 h-3.5 text-[#095c7b]" />
                <span>Calls Made: {uniqueCallIdsCount}</span>
              </Badge>

              <CallAttemptBadge attempts={resolvedCallAttempts} />

              {/* Dedicated Jobs & Free Trial Telemetry */}
              {(() => {
                const actualJobCount = localMileJobs.length > 0 ? localMileJobs.length : (lead.jobCount || 0);
                const validJobsCount = localMileJobs.filter(j => j.status !== 'recredited' && j.status !== 'cancelled').length;
                const isTrialStoppedOrCancelled = Boolean(lead.localMileTrialStopped || lead.localMileTrialCancelled || lead.status === 'LocalMile Trial Stopped' || lead.customerStatus === 'LocalMile Trial Stopped');
                const actualTrialsRemaining = isTrialStoppedOrCancelled ? 0 : (localMileJobs.length > 0 ? Math.max(0, 5 - validJobsCount) : (lead.localMileTrialsRemaining ?? 5));
                const hasJobs = lead.hasCreatedJob === true || String(lead.hasCreatedJob) === 'true' || actualJobCount > 0;
                const hasLocalMileAccount = Boolean(localMileStatus?.exists);
                const showStatusBadge = Boolean(isCompanyProfile || hasLocalMileAccount || loadingLocalMileStatus);

                if (!showStatusBadge && !hasLocalMileAccount) {
                  return null;
                }

                const regLink = hasLocalMileAccount && !isTrialStoppedOrCancelled && userProfile?.activeRole?.toLowerCase() !== 'user'
                  ? (lead.localMileRegistrationLink || (lead.id ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(lead.id)}` : ''))
                  : '';

                return (
                  <>
                    <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block mx-0.5" />
                    {showStatusBadge && (
                      <LocalMileStatusBadge
                        status={localMileStatus}
                        loading={loadingLocalMileStatus}
                        onRefresh={fetchLocalMileStatus}
                        onReactivateClick={() => setIsReactivateLocalMileOpen(true)}
                        onDeactivateClick={() => setIsDeactivateLocalMileOpen(true)}
                        onTransferClick={() => setIsTransferLocalMileOpen(true)}
                      />
                    )}
                    {userProfile?.activeRole?.toLowerCase() !== 'user' && (isCompanyProfile || isRtaDeactivated || lead.status === 'Won' || lead.customerStatus === 'Won' || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed') && (() => {
                      const canDirectlyManageRta = canBtn('btnManageRtaStatus');
                      return isRtaDeactivated ? (
                        <>
                          <Badge variant="outline" className="bg-rose-50 text-rose-700 border-rose-300 font-semibold text-xs px-2.5 py-0.5">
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
                        {hasJobs ? (
                          <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold text-xs px-2.5 py-0.5" title={`First job created on ${lead.firstJobCreatedAt ? new Date(lead.firstJobCreatedAt).toLocaleDateString() : 'N/A'}`}>
                            Jobs Created: {actualJobCount}
                          </Badge>
                        ) : (
                          lead.status === 'LocalMile Pending' && (
                            <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 font-semibold text-xs px-2.5 py-0.5">
                              Pending First Job
                            </Badge>
                          )
                        )}
                        {!isTrialStoppedOrCancelled && (
                          <Badge variant="outline" className="bg-sky-50 text-sky-900 border-sky-200 font-semibold text-xs px-2.5 py-0.5">
                            Free Trials Left: {actualTrialsRemaining}
                          </Badge>
                        )}
                        {isTrialStoppedOrCancelled && hasJobs && (
                          <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 font-semibold text-xs px-2.5 py-0.5">
                            Trial Stopped
                          </Badge>
                        )}
                        {lead.lastLocalMileJobCreatedAt && (
                          <Badge variant="outline" className="bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold text-xs px-2.5 py-0.5">
                            Last Job: {safeFormatDate(lead.lastLocalMileJobCreatedAt, 'MMM d, yyyy')}
                          </Badge>
                        )}
                        {regLink && (
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(regLink);
                              toast({ title: "Copied!", description: "LocalMile registration link copied to clipboard." });
                            }}
                            className="inline-flex items-center gap-1.5 text-xs text-sky-800 hover:text-sky-950 bg-white hover:bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-full transition-all font-semibold shadow-2xs cursor-pointer"
                            title="Copy public registration link"
                            type="button"
                          >
                            <ExternalLink className="h-3 w-3 text-sky-700" />
                            Reg Link
                          </button>
                        )}
                      </>
                    )}
                  </>
                );
              })()}

              {/* Partner & Re-engagement Telemetry */}
              {lead.status === 'Future Follow-up' && lead.followUpDate && (
                <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200 font-semibold text-xs">
                  Re-engage: {formatDate(lead.followUpDate)}
                </Badge>
              )}
              {lead.lpoPlusOpportunity && (
                <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 font-semibold text-xs">
                  LPO.Plus Opportunity
                </Badge>
              )}
              {ausPostParentLpoId && lead.bucket !== 'lpo_network' && !isLpoLeadProcess && (
                <Badge
                  variant="outline"
                  className={cn(
                    "transition-all flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold shadow-2xs",
                    userProfile?.activeRole?.toLowerCase() !== 'user' && "cursor-pointer",
                    lpoConnectActive
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  )}
                  onClick={() => {
                    if (userProfile?.activeRole?.toLowerCase() !== 'user') {
                      setActiveTab('lpo-locations');
                    }
                  }}
                  title={userProfile?.activeRole?.toLowerCase() !== 'user' ? "Go to LPO & Locations Tab" : undefined}
                >
                  <Store className="w-3.5 h-3.5 shrink-0" />
                  <span>LPO: {ausPostLpoName || 'Linked'} ({lpoConnectActive ? 'Active' : 'Inactive'})</span>
                </Badge>
              )}
            </div>

            {/* Inline AI Next Best Action Bar */}
            <div className="flex items-center justify-between gap-2 bg-[#095c7b]/5 border border-[#095c7b]/15 rounded-xl px-3 py-1.5 2xl:max-w-lg w-full 2xl:w-auto">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#095c7b] shrink-0" />
                <div className="min-w-0 text-xs leading-snug">
                  <span className="font-bold text-[#095c7b] mr-1.5">AI Next Action:</span>
                  <span className="text-slate-700 dark:text-slate-300 break-words">
                    {lead.nextBestAction ? lead.nextBestAction : "Click refresh for AI suggestion"}
                  </span>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleGenerateNextBestAction}
                disabled={nextBestActionLoading}
                className="h-7 px-2 text-xs font-semibold text-[#095c7b] hover:bg-[#095c7b]/10 shrink-0"
                title="Refresh AI Suggested Action"
              >
                {nextBestActionLoading ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>
        </header >

        {!isCompanyProfile && lead.isDuplicate && (
          <Alert className="bg-orange-50 border-orange-200 text-orange-800">
            <AlertCircle className="h-4 w-4 !text-orange-800" />
            <AlertTitle className="font-bold">Merged Lead Record</AlertTitle>
            <AlertDescription>
              This lead has been merged into a Company Profile. Please view and edit the active record here: <a href={`/companies/${lead.id}`} className="font-bold underline hover:text-orange-900">View Company Profile</a>
            </AlertDescription>
          </Alert>
        )}

        {
          !isCompanyProfile && customerMatches.length > 0 && !isDismissed && (
            <Alert className="bg-blue-50 border-blue-200 text-blue-900 shadow-sm">
              <AlertCircle className="h-4 w-4 !text-blue-700" />
              <AlertTitle className="font-bold">Existing Active Customer Record Found</AlertTitle>
              <AlertDescription className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 w-full text-xs">
                <span>
                  This lead matches an active existing customer profile (<strong>{customerMatches[0].companyName}</strong>).
                </span>
                <Button size="sm" className="bg-[#095c7b] hover:bg-[#084c66] text-white border-transparent" onClick={() => window.open(`/companies/${customerMatches[0].id}`, '_blank')}>
                  View Company Profile <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </AlertDescription>
            </Alert>
          )
        }

        {
          duplicateLeads.length > 0 && !isDismissed && lead.bucket !== 'lpo_network' && !isFranchiseeRole(userProfile) && !(isOutboundLead(lead) && isDialerRole(userProfile, isSuperAdmin)) && (
            <Alert className="bg-amber-50 border-amber-200 text-amber-900 shadow-sm">
              <AlertCircle className="h-4 w-4 !text-amber-800" />
              <AlertTitle className="font-bold">Duplicate Leads Detected</AlertTitle>
              <AlertDescription className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 w-full">
                <span>
                  We found {duplicateLeads.length} potential duplicate lead record(s) matching this company.
                </span>
                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <Button size="sm" variant="outline" className="border-amber-300 text-amber-900 hover:bg-amber-100 font-semibold" onClick={handleDismissDuplicate}>
                    Not a Duplicate
                  </Button>
                  {!isMultiSiteBucket(lead) && !isFranchiseeRole(userProfile) && (
                    <Button size="sm" className="bg-amber-600 hover:bg-amber-700 text-white border-transparent font-semibold" onClick={() => setIsMergeDialogOpen(true)}>
                      Resolve & Merge
                    </Button>
                  )}
                </div>
              </AlertDescription>
            </Alert>
          )
        }

        {
          resolvedCancellation && (resolvedCancellation.isLost || resolvedCancellation.isScheduled) && (
            <Alert className={cn(
              "shadow-sm",
              resolvedCancellation.isScheduled
                ? "bg-amber-50/95 border-amber-300 text-amber-950"
                : "bg-rose-50/90 border-rose-200 text-rose-950"
            )}>
              <AlertCircle className={cn("h-4 w-4", resolvedCancellation.isScheduled ? "!text-amber-700" : "!text-rose-700")} />
              <AlertTitle className="font-bold flex items-center justify-between flex-wrap gap-2">
                <span>
                  {resolvedCancellation.isScheduled
                    ? `Cancellation Processed — Finishing Up${resolvedCancellation.finishInfo?.formattedDate ? ` on ${resolvedCancellation.finishInfo.formattedDate}` : ''}${resolvedCancellation.finishInfo?.countdownLabel ? ` (${resolvedCancellation.finishInfo.countdownLabel})` : ''}`
                    : `This ${isCompanyProfile ? 'Company' : 'Lead'} is marked as Lost`}
                </span>
                <div className="flex items-center gap-1.5">
                  {resolvedCancellation.isScheduled && (
                    <Badge className="text-[10px] font-bold px-2 py-0.5 border bg-amber-100 text-amber-900 border-amber-300">
                      Scheduled Termination
                    </Badge>
                  )}
                  <Badge className={cn("text-[10px] font-bold px-2 py-0.5 border", resolvedCancellation.typeInfo.badgeClass)}>
                    {resolvedCancellation.typeInfo.label}
                  </Badge>
                </div>
              </AlertTitle>
              <AlertDescription className={cn(
                "text-xs mt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2",
                resolvedCancellation.isScheduled ? "text-amber-900/90" : "text-rose-900/90"
              )}>
                <div>
                  <span className="font-bold">Theme:</span> {resolvedCancellation.themeName} &bull; <span className="font-bold">Category:</span> {resolvedCancellation.categoryName} &bull; <span className="font-bold">Reason:</span> {resolvedCancellation.reasonName}
                  {resolvedCancellation.processedAt && (
                    <>
                      {' '}&bull; <span className="font-bold">Processed:</span>{' '}
                      {safeFormatDate(
                        resolvedCancellation.processedAt,
                        typeof resolvedCancellation.processedAt === 'object' || String(resolvedCancellation.processedAt).includes('T') || String(resolvedCancellation.processedAt).includes(':')
                          ? 'MMM d, yyyy, h:mm a'
                          : 'MMM d, yyyy'
                      )}
                    </>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveTab('cancellation-request')}
                  className={cn(
                    "h-7 text-xs font-semibold bg-white/80 shrink-0 self-start sm:self-auto",
                    resolvedCancellation.isScheduled
                      ? "border-amber-300 text-amber-950 hover:bg-amber-100"
                      : "border-rose-300 text-rose-900 hover:bg-rose-100"
                  )}
                >
                  <FileX className={cn("w-3.5 h-3.5 mr-1.5", resolvedCancellation.isScheduled ? "text-amber-700" : "text-rose-600")} />
                  View Cancellation Details
                </Button>
              </AlertDescription>
            </Alert>
          )
        }

        {
          !isActionable && !isFranchiseeRole(userProfile) && (
            <Alert className="bg-amber-50 border-amber-300 text-amber-950 shadow-sm">
              <AlertCircle className="h-4 w-4 !text-amber-700" />
              <AlertTitle className="font-bold text-amber-900 flex items-center justify-between">
                <span>Read-Only Lead View (Actioning Restricted)</span>
              </AlertTitle>
              <AlertDescription className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full text-xs text-amber-900 mt-1">
                <span>
                  <strong>Why actions are disabled:</strong> {
                    ['account manager', 'account managers'].includes((userProfile?.activeRole || '').toLowerCase().trim()) && (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim() === 'outbound' ? (
                      `This lead is in the Outbound bucket. Users in the Account Manager role cannot log outcomes or process leads in the Outbound bucket. Please switch your active role to Dialer (if assigned as dialer), or move the lead into the Account Manager bucket.`
                    ) : userProfile?.activeRole === 'user' && (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')) !== 'outbound' ? (
                      `Users with role 'user' can view this lead but can only log outcomes for leads in the Outbound bucket assigned to them.`
                    ) : (
                      `This lead is currently assigned to ${lead.accountManagerAssigned || lead.dialerAssigned || (lead as any).assignedTo || 'another team member'}. Only the assigned representative or an admin can make calls, log outcomes, or manage sales deals for this lead.`
                    )
                  }
                  {['account manager', 'account managers'].includes((userProfile?.activeRole || '').toLowerCase().trim()) && (
                    <>
                      <br />
                      <strong>What needs to be done:</strong> {(lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim() === 'outbound' ? (
                        `Switch your active role to Dialer using the role switcher in the menu bar, or move the lead into the Account Manager bucket.`
                      ) : (
                        `If you need to work on this lead, click Request Lead Assignment to ask Sales Management to assign it to you.`
                      )}
                    </>
                  )}
                </span>
                {['account manager', 'account managers'].includes((userProfile?.activeRole || '').toLowerCase().trim()) && (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim() !== 'outbound' && (
                  <Button size="sm" className="bg-[#095c7b] hover:bg-[#053647] text-white border-transparent shrink-0 self-start sm:self-auto shadow-sm" onClick={() => setIsRequestAssignmentOpen(true)}>
                    Request Lead Assignment
                  </Button>
                )}
              </AlertDescription>
            </Alert>
          )
        }

        {
          lead.franchisee?.toLowerCase() === 'mailplus pty ltd' && !isLpoLeadProcess && (
            <Alert className="bg-orange-50 border-orange-200 text-orange-800">
              <Info className="h-4 w-4 !text-orange-800" />
              <AlertTitle>Notice</AlertTitle>
              <AlertDescription>
                Sales options (Signup and Free Trial) are unavailable because this lead belongs to MailPlus Pty Ltd.
              </AlertDescription>
            </Alert>
          )
        }

        {
          !isSignedCustomer(lead) && !isLostCustomerOrLead(lead) && lead.localMileTrialsRemaining !== undefined && lead.localMileTrialsRemaining <= 1 && (
            <Alert className="bg-red-50 border-red-200 text-red-800 mb-6">
              <AlertCircle className="h-4 w-4 !text-red-800" />
              <AlertTitle className="font-semibold text-red-900">Conversion Call Required</AlertTitle>
              <AlertDescription className="text-red-700">
                This lead has only <strong>{lead.localMileTrialsRemaining}</strong> LocalMile free trials remaining. Free Trial options are restricted. Please use the <strong>Sales &gt; Signup</strong> workflow to convert this customer.
              </AlertDescription>
            </Alert>
          )
        }


        {
          (lead.status === 'Trialing ShipMate' || lead.customerStatus === 'Trialing ShipMate') && (
            <Alert className="bg-blue-50 border-blue-200 text-blue-800 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 text-blue-600 shrink-0" />
                <div>
                  <AlertTitle className="font-semibold text-blue-900">ShipMate Free Trial Active</AlertTitle>
                  <AlertDescription className="text-blue-700">
                    {lead.providedShipMateOnboarding
                      ? "ShipMate Onboarding has been successfully completed for this customer."
                      : "This customer is currently trialing ShipMate. Onboarding is pending."}
                  </AlertDescription>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="flex items-center space-x-2 bg-white px-3 py-1.5 rounded-lg border border-blue-200 shadow-sm">
                  <Checkbox
                    id="shipmate-onboarding"
                    checked={lead.providedShipMateOnboarding || false}
                    onCheckedChange={async (checked) => {
                      const isChecked = !!checked;
                      try {
                        await updateLeadDetails(lead.id, lead, { providedShipMateOnboarding: isChecked });
                        setLead(prev => ({ ...prev, providedShipMateOnboarding: isChecked }));
                        await logActivity(lead.id, {
                          type: 'Update',
                          notes: `ShipMate Onboarding status changed to: ${isChecked ? 'Completed' : 'Not Provided'}`,
                          author: user?.displayName || 'Unknown'
                        });
                        toast({
                          title: isChecked ? 'Onboarding Complete' : 'Onboarding Reset',
                          description: isChecked ? 'Marked ShipMate Onboarding as provided.' : 'Marked ShipMate Onboarding as pending.',
                        });
                      } catch (e) {
                        toast({
                          variant: 'destructive',
                          title: 'Error',
                          description: 'Failed to update onboarding status.',
                        });
                      }
                    }}
                  />
                  <label htmlFor="shipmate-onboarding" className="text-sm font-semibold text-blue-950 cursor-pointer select-none">
                    Onboarding Provided
                  </label>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-amber-300 bg-white text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 font-medium shadow-sm"
                  onClick={() => setStopTrialType('ShipMate')}
                >
                  <AlertTriangle className="mr-1.5 h-3.5 w-3.5 text-amber-600" /> Stop Trial
                </Button>
              </div>
            </Alert>
          )
        }

        {
          (lead.status === 'Trialing LocalMile' || lead.customerStatus === 'Trialing LocalMile') && (
            <Alert className="bg-cyan-50 border-cyan-200 text-cyan-800 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-5 w-5 text-cyan-600 shrink-0" />
                <div>
                  <AlertTitle className="font-semibold text-cyan-900">LocalMile Free Trial Active</AlertTitle>
                  <AlertDescription className="text-cyan-700">
                    This customer is currently trialing LocalMile. Free trials remaining: <strong>{lead.localMileTrialsRemaining ?? 5}</strong>
                  </AlertDescription>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="border-amber-300 bg-white text-amber-800 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 font-medium shrink-0 shadow-sm"
                onClick={() => setStopTrialType('LocalMile')}
              >
                <AlertTriangle className="mr-1.5 h-3.5 w-3.5 text-amber-600" /> Stop LocalMile Trial
              </Button>
            </Alert>
          )
        }

        <main className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_350px] gap-6 items-start">
          <div className="min-w-0 flex flex-col gap-6">
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <div className="relative mb-6 group">
                {/* Left Scroll Control & Gradient */}
                {canScrollLeft && (
                  <div className="absolute left-0 top-0 bottom-0 z-10 flex items-center pl-1.5 pr-4 bg-gradient-to-r from-white via-white/95 to-transparent dark:from-card dark:via-card/95 rounded-l-xl pointer-events-auto">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleScrollTabsLeft}
                      aria-label="Scroll tabs left"
                      className="h-7 w-7 rounded-lg bg-white dark:bg-slate-800 shadow-xs border border-slate-200 dark:border-slate-700 hover:bg-slate-50 text-foreground transition-all shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </Button>
                  </div>
                )}

                <TabsList
                  ref={tabsListRef}
                  onScroll={checkTabScroll}
                  className="mb-0 flex items-center justify-start overflow-x-auto w-full h-auto bg-white dark:bg-card p-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs gap-1 hide-scrollbar scroll-smooth"
                >
                  <TabsTrigger id="step-tab-profile" value="profile" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                    <Building className="w-3.5 h-3.5 shrink-0" />
                    <span>Profile</span>
                  </TabsTrigger>
                  {(pendingCancellationRequest || (resolvedCancellation && (resolvedCancellation.isLost || resolvedCancellation.isScheduled))) && (
                    <TabsTrigger
                      id="step-tab-cancellation-request"
                      value="cancellation-request"
                      className="group shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-lg bg-rose-50/95 text-rose-800 border border-rose-200/90 hover:bg-rose-100/90 hover:text-rose-950 hover:border-rose-300 data-[state=active]:bg-rose-600 data-[state=active]:text-white data-[state=active]:border-rose-600 data-[state=active]:shadow-xs data-[state=active]:hover:bg-rose-700 data-[state=active]:hover:text-white font-semibold text-xs sm:text-[13px] transition-all flex items-center gap-1.5 cursor-pointer"
                    >
                      {pendingCancellationRequest && (
                        <span className="relative flex h-2 w-2 shrink-0">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 group-data-[state=active]:bg-white opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600 group-data-[state=active]:bg-white" />
                        </span>
                      )}
                      <FileX className="w-3.5 h-3.5 shrink-0 text-rose-600 group-data-[state=active]:text-white" />
                      <span>{pendingCancellationRequest ? 'Cancellation Request' : 'Cancellation'}</span>
                      <span className={cn(
                        "ml-0.5 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded-full group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white",
                        resolvedCancellation?.isScheduled && !pendingCancellationRequest
                          ? "bg-amber-200/90 text-amber-950"
                          : "bg-rose-200/80 text-rose-900"
                      )}>
                        {pendingCancellationRequest ? 'Pending' : resolvedCancellation?.isScheduled ? 'Scheduled' : 'Processed'}
                      </span>
                    </TabsTrigger>
                  )}
                  <TabsTrigger id="step-tab-contacts" value="contacts" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>Contacts</span>
                    {(lead.contacts?.length || 0) > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-slate-100 text-slate-700 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white">
                        {lead.contacts?.length}
                      </span>
                    )}
                  </TabsTrigger>
                  {userProfile?.activeRole?.toLowerCase() !== 'user' && (
                    <TabsTrigger id="step-tab-lpo-locations" value="lpo-locations" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                      <Store className="w-3.5 h-3.5 shrink-0" />
                      <span>LPO & Locations</span>
                    </TabsTrigger>
                  )}
                  {(isCompanyProfile || localMileJobs.length > 0 || shipMateJobs.length > 0) && (
                    <TabsTrigger id="step-tab-jobs" value="jobs" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                      <Briefcase className="w-3.5 h-3.5 shrink-0" />
                      <span>Jobs</span>
                      {(localMileJobs.length + shipMateJobs.length) > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-slate-100 text-slate-700 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white">
                          {localMileJobs.length + shipMateJobs.length}
                        </span>
                      )}
                    </TabsTrigger>
                  )}

                  {lead.bucket !== 'lpo_network' && !isLpoLeadProcess && (
                    <TabsTrigger id="step-tab-discovery" value="discovery" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>Insights</span>
                    </TabsTrigger>
                  )}

                  {userProfile?.activeRole?.toLowerCase() !== 'user' && (
                    <TabsTrigger id="step-tab-quotes" value="quotes" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>Quotes</span>
                      {scfLinks.length > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-slate-100 text-slate-700 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white">
                          {scfLinks.length}
                        </span>
                      )}
                    </TabsTrigger>
                  )}

                  <TabsTrigger id="step-tab-invoices" value="invoices" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                    <Receipt className="w-3.5 h-3.5 shrink-0" />
                    <span>Invoices</span>
                    {invoices.length > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-slate-100 text-slate-700 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white">
                        {invoices.length}
                      </span>
                    )}
                  </TabsTrigger>

                  <TabsTrigger id="step-tab-tasks" value="tasks" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                    <CalendarIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Appointments</span>
                    {tasks.length > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-slate-100 text-slate-700 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white">
                        {tasks.length}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger id="step-assignment-ledger" value="history" className="group shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg data-[state=active]:bg-[#095c7b] data-[state=active]:text-white data-[state=active]:shadow-xs font-semibold text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 hover:text-slate-900 hover:bg-slate-50 data-[state=active]:hover:bg-[#095c7b] data-[state=active]:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer">
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span>History</span>
                    {((notes?.length || 0) + (callActivities?.length || 0) + (activities?.length || 0)) > 0 && (
                      <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-slate-100 text-slate-700 group-data-[state=active]:bg-white/20 group-data-[state=active]:text-white">
                        {(notes?.length || 0) + (callActivities?.length || 0) + (activities?.length || 0)}
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>

                {/* Right Scroll Control & Gradient */}
                {canScrollRight && (
                  <div className="absolute right-0 top-0 bottom-0 z-10 flex items-center pl-4 pr-1.5 bg-gradient-to-l from-white via-white/95 to-transparent dark:from-card dark:via-card/95 rounded-r-xl pointer-events-auto">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={handleScrollTabsRight}
                      aria-label="Scroll tabs right"
                      className="h-7 w-7 rounded-lg bg-white dark:bg-slate-800 shadow-xs border border-slate-200 dark:border-slate-700 hover:bg-slate-50 text-foreground transition-all shrink-0"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                )}
              </div>

              <TabsContent value="profile" className="flex flex-col gap-5 mt-0">
                {savedCancellationHistory.length > 0 && (
                  <RetentionHistoryCard savedRecords={savedCancellationHistory} />
                )}
                {/* 1. Company Details Card (Prospect+ ID & Customer ID Always Visible) */}
                <Card className="border-slate-200/80 shadow-xs overflow-hidden">
                  <CardHeader className="py-3.5 px-5 bg-slate-50/50 dark:bg-slate-900/30 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <CardTitle className="font-sans flex items-center gap-2.5 text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                        <span className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                          <Building className="w-4 h-4" />
                        </span>
                        Company Details
                      </CardTitle>
                      <span className="font-sans text-[11px] font-semibold text-slate-600 bg-white dark:bg-slate-800 dark:text-slate-300 border border-slate-200/80 px-2.5 py-0.5 rounded-full shadow-2xs">
                        {getLeadDisplayDateLabel(lead)}: {(() => {
                          const dateVal = getLeadDisplayDateValue(lead);
                          const parsed = parseDateString(dateVal);
                          return parsed && isValid(parsed) ? format(parsed, 'MMM d, yyyy') : (dateVal || '-');
                        })()}
                      </span>
                    </div>
                    {isFranchiseeUser ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          id="step-request-profile-change-btn"
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 shadow-2xs"
                          onClick={() =>
                            isFranchiseeCompanyProfileLocked
                              ? openRequestProfileChange('Company Details')
                              : openEmailAleyna('edit_lead', ['Lead Details'])
                          }
                        >
                          <Mail className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                          {isFranchiseeCompanyProfileLocked ? 'Request Profile Change' : 'Request Lead Edit'}
                        </Button>
                        {(isCompanyProfile || isSignedCustomer(lead)) && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 shadow-2xs"
                            onClick={() => openRequestIdentityChange('both')}
                          >
                            <Mail className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                            Request Name / ABN Change
                          </Button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {(isCompanyProfile || isSignedCustomer(lead)) && !canEditSignedCustomerIdentity(userProfile, isSuperAdmin) && (
                          <Button
                            id="step-request-identity-change-btn"
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 shadow-2xs"
                            onClick={() => openRequestIdentityChange('both')}
                          >
                            <Mail className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                            Request Name / ABN Change
                          </Button>
                        )}
                        {canBtn('btnLeadEditProfile') && (
                          <Button id="step-edit-profile-btn" variant="outline" size="sm" className="h-8 text-xs font-semibold bg-white shadow-2xs" onClick={() => setIsEditLeadDialogOpen(true)}>
                            <Edit className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                            Edit Details
                          </Button>
                        )}
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="p-5 space-y-5">
                    {/* 1. Core Profile & Identifiers (Customer ID, ABN, Industry, Website) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                      <DetailItem icon={Key} label="Customer ID" value={lead.entityId} copyable />
                      {isEditingAbn ? (
                        <div className="rounded-xl border border-[#095c7b]/40 bg-white p-3.5 sm:p-4 shadow-2xs space-y-2 flex flex-col justify-between">
                          <div className="flex items-center gap-1.5 text-slate-500">
                            <span className="w-5 h-5 rounded-md bg-[#095c7b]/8 text-[#095c7b] flex items-center justify-center shrink-0">
                              <Hash className="h-3 w-3" />
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider">ABN</span>
                          </div>
                          <div className="flex items-center gap-1.5 min-h-[1.5rem]">
                            <Input
                              value={abnValue}
                              onChange={(e) => setAbnValue(e.target.value)}
                              placeholder="11 digits"
                              className="h-7 flex-1 font-mono text-xs bg-slate-50/50"
                              disabled={isSavingAbn}
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 shrink-0"
                              onClick={handleSaveAbn}
                              disabled={isSavingAbn}
                            >
                              {isSavingAbn ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                              onClick={() => {
                                setIsEditingAbn(false);
                                setAbnValue(lead.abn || '');
                              }}
                              disabled={isSavingAbn}
                            >
                              <XCircle className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      ) : (
                        (() => {
                          const isSignedIdentityLocked =
                            (isCompanyProfile || isSignedCustomer(lead)) &&
                            !canEditSignedCustomerIdentity(userProfile, isSuperAdmin);
                          return (
                            <DetailItem
                              icon={Hash}
                              label="ABN"
                              value={lead.abn}
                              copyable
                              actionIcon={
                                isSignedIdentityLocked
                                  ? Mail
                                  : isFranchiseeUser
                                    ? undefined
                                    : Pencil
                              }
                              onActionClick={
                                isSignedIdentityLocked
                                  ? () => openRequestIdentityChange('abn')
                                  : isFranchiseeUser
                                    ? undefined
                                    : () => {
                                        setAbnValue(lead.abn || '');
                                        setIsEditingAbn(true);
                                      }
                              }
                            />
                          );
                        })()
                      )}
                      <DetailItem
                        icon={Tag}
                        label="Industry"
                        value={lead.industryCategory ? (lead.industrySubCategory ? `${lead.industryCategory} · ${lead.industrySubCategory}` : lead.industryCategory) : '-'}
                      />
                      {isEditingWebsite ? (
                        <div className="rounded-xl border border-[#095c7b]/40 bg-white p-3.5 sm:p-4 shadow-2xs space-y-2 flex flex-col justify-between">
                          <div className="flex items-center gap-1.5 text-slate-500">
                            <span className="w-5 h-5 rounded-md bg-[#095c7b]/8 text-[#095c7b] flex items-center justify-center shrink-0">
                              <Globe className="h-3 w-3" />
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider">Website URL</span>
                          </div>
                          <div className="flex items-center gap-1.5 min-h-[1.5rem]">
                            <Input
                              value={websiteValue}
                              onChange={(e) => setWebsiteValue(e.target.value)}
                              placeholder="https://example.com"
                              className="h-7 flex-1 text-xs bg-slate-50/50"
                              disabled={isSavingWebsite}
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 shrink-0"
                              onClick={() => handleSaveWebsite()}
                              disabled={isSavingWebsite}
                            >
                              {isSavingWebsite ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                              onClick={() => {
                                setIsEditingWebsite(false);
                                setWebsiteValue(lead.websiteUrl || '');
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
                          value={lead.websiteUrl}
                          isWebsite
                          actionIcon={isFranchiseeUser ? undefined : Edit}
                          onActionClick={isFranchiseeUser ? undefined : () => {
                            setIsEditingWebsite(true);
                            setWebsiteValue(lead.websiteUrl || '');
                          }}
                          actionClassName="text-primary hover:text-primary/80 hover:bg-primary/5 h-6 w-6"
                        />
                      )}
                    </div>

                    {/* 2. Paired Contact Channels (Service & Operations | Accounts Payable & Billing) */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-1">
                      {/* Service & Operational Contact Panel */}
                      <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 p-4 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2.5">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                              <Headphones className="w-3.5 h-3.5" />
                            </span>
                            <div>
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block leading-tight">
                                Service &amp; Operations Contact
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                Day-to-day pickups &amp; logistics inquiries
                              </span>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#095c7b] bg-[#095c7b]/10 border border-[#095c7b]/20 px-2 py-0.5 rounded-full shrink-0">
                            Service / Ops
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Service Phone */}
                          {isEditingCustomerPhone ? (
                            <div className="rounded-xl border border-[#095c7b]/40 bg-white p-3.5 sm:p-4 shadow-2xs space-y-2 flex flex-col justify-between">
                              <div className="flex items-center gap-1.5 text-slate-500">
                                <span className="w-5 h-5 rounded-md bg-[#095c7b]/8 text-[#095c7b] flex items-center justify-center shrink-0">
                                  <Phone className="h-3 w-3" />
                                </span>
                                <span className="text-[10px] font-bold uppercase tracking-wider">Service Phone</span>
                              </div>
                              <div className="flex items-center gap-1.5 min-h-[1.5rem]">
                                <Input
                                  type="tel"
                                  value={customerPhoneValue}
                                  onChange={(e) => setCustomerPhoneValue(e.target.value)}
                                  placeholder="0400 000 000"
                                  className="h-7 flex-1 text-xs bg-slate-50/50"
                                  disabled={isSavingCustomerPhone}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 shrink-0"
                                  onClick={handleSaveCustomerPhone}
                                  disabled={isSavingCustomerPhone}
                                >
                                  {isSavingCustomerPhone ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                                  onClick={() => {
                                    setIsEditingCustomerPhone(false);
                                    setCustomerPhoneValue(lead.customerPhone || '');
                                  }}
                                  disabled={isSavingCustomerPhone}
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <DetailItem
                              icon={Phone}
                              label="Service Phone"
                              value={lead.customerPhone}
                              copyable
                              callable
                              leadId={lead.id}
                              actionIcon={isFranchiseeUser ? undefined : Pencil}
                              onActionClick={isFranchiseeUser ? undefined : () => {
                                setCustomerPhoneValue(lead.customerPhone || '');
                                setIsEditingCustomerPhone(true);
                              }}
                              className="bg-white hover:border-[#095c7b]/40 shadow-2xs"
                            />
                          )}

                          {/* Service Email */}
                          {isEditingServiceEmail ? (
                            <div className="rounded-xl border border-[#095c7b]/40 bg-white p-3.5 sm:p-4 shadow-2xs space-y-2 flex flex-col justify-between">
                              <div className="flex items-center gap-1.5 text-slate-500">
                                <span className="w-5 h-5 rounded-md bg-[#095c7b]/8 text-[#095c7b] flex items-center justify-center shrink-0">
                                  <Mail className="h-3 w-3" />
                                </span>
                                <span className="text-[10px] font-bold uppercase tracking-wider">Service Email</span>
                              </div>
                              <div className="flex items-center gap-1.5 min-h-[1.5rem]">
                                <Input
                                  type="email"
                                  value={serviceEmailValue}
                                  onChange={(e) => setServiceEmailValue(e.target.value)}
                                  placeholder="service@example.com"
                                  className="h-7 flex-1 text-xs bg-slate-50/50"
                                  disabled={isSavingServiceEmail}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 shrink-0"
                                  onClick={handleSaveServiceEmail}
                                  disabled={isSavingServiceEmail}
                                >
                                  {isSavingServiceEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                                  onClick={() => {
                                    setIsEditingServiceEmail(false);
                                    setServiceEmailValue(lead.customerServiceEmail || '');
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
                              value={lead.customerServiceEmail}
                              copyable
                              emailClickable
                              actionIcon={isFranchiseeUser ? undefined : Pencil}
                              onActionClick={isFranchiseeUser ? undefined : () => {
                                setServiceEmailValue(lead.customerServiceEmail || '');
                                setIsEditingServiceEmail(true);
                              }}
                              className="bg-white hover:border-[#095c7b]/40 shadow-2xs"
                            />
                          )}
                        </div>
                      </div>

                      {/* Accounts Payable & Billing Contact Panel */}
                      <div className="rounded-xl border border-purple-100 dark:border-purple-900/40 bg-purple-50/30 dark:bg-purple-950/15 p-4 space-y-3.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2 border-b border-purple-100 dark:border-purple-900/40 pb-2.5">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                              <Receipt className="w-3.5 h-3.5" />
                            </span>
                            <div>
                              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block leading-tight">
                                Accounts Payable &amp; Billing
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                Invoices, statements &amp; remittance clearance
                              </span>
                            </div>
                          </div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300 bg-purple-100/70 border border-purple-200 dark:border-purple-800 px-2 py-0.5 rounded-full shrink-0">
                            Accounts / Billing
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {/* Accounts Phone */}
                          {isEditingAccountsPhone ? (
                            <div className="rounded-xl border border-purple-300 bg-white p-3.5 sm:p-4 shadow-2xs space-y-2 flex flex-col justify-between">
                              <div className="flex items-center gap-1.5 text-slate-500">
                                <span className="w-5 h-5 rounded-md bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
                                  <Phone className="h-3 w-3" />
                                </span>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-900">Accounts Phone</span>
                              </div>
                              <div className="flex items-center gap-1.5 min-h-[1.5rem]">
                                <Input
                                  type="tel"
                                  value={accountsPhoneValue}
                                  onChange={(e) => setAccountsPhoneValue(e.target.value)}
                                  placeholder="0400 000 000"
                                  className="h-7 flex-1 text-xs bg-slate-50/50"
                                  disabled={isSavingAccountsPhone}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 shrink-0"
                                  onClick={handleSaveAccountsPhone}
                                  disabled={isSavingAccountsPhone}
                                >
                                  {isSavingAccountsPhone ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                                  onClick={() => {
                                    setIsEditingAccountsPhone(false);
                                    setAccountsPhoneValue(lead.accountsPhone || '');
                                  }}
                                  disabled={isSavingAccountsPhone}
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <DetailItem
                              icon={Phone}
                              label="Accounts Phone"
                              value={lead.accountsPhone}
                              copyable
                              callable
                              leadId={lead.id}
                              actionIcon={isFranchiseeUser ? undefined : Pencil}
                              onActionClick={isFranchiseeUser ? undefined : () => {
                                setAccountsPhoneValue(lead.accountsPhone || '');
                                setIsEditingAccountsPhone(true);
                              }}
                              className="bg-white hover:border-purple-300 shadow-2xs"
                            />
                          )}

                          {/* Accounts Email */}
                          {isEditingAccountsEmail ? (
                            <div className="rounded-xl border border-purple-300 bg-white p-3.5 sm:p-4 shadow-2xs space-y-2 flex flex-col justify-between">
                              <div className="flex items-center gap-1.5 text-slate-500">
                                <span className="w-5 h-5 rounded-md bg-purple-50 text-purple-700 flex items-center justify-center shrink-0">
                                  <Mail className="h-3 w-3" />
                                </span>
                                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-900">Accounts Email</span>
                              </div>
                              <div className="flex items-center gap-1.5 min-h-[1.5rem]">
                                <Input
                                  type="email"
                                  value={accountsEmailValue}
                                  onChange={(e) => setAccountsEmailValue(e.target.value)}
                                  placeholder="accounts@example.com"
                                  className="h-7 flex-1 text-xs bg-slate-50/50"
                                  disabled={isSavingAccountsEmail}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 shrink-0"
                                  onClick={handleSaveAccountsEmail}
                                  disabled={isSavingAccountsEmail}
                                >
                                  {isSavingAccountsEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50 shrink-0"
                                  onClick={() => {
                                    setIsEditingAccountsEmail(false);
                                    setAccountsEmailValue(lead.customerEmail || '');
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
                              value={lead.customerEmail}
                              copyable
                              emailClickable
                              actionIcon={isFranchiseeUser ? undefined : Pencil}
                              onActionClick={isFranchiseeUser ? undefined : () => {
                                setAccountsEmailValue(lead.customerEmail || '');
                                setIsEditingAccountsEmail(true);
                              }}
                              className="bg-white hover:border-purple-300 shadow-2xs"
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Special Customer Program Details */}
                    {isSpecialCustomer(lead) && (() => {
                      const specInfo = resolveSpecialCustomerInfo(lead);
                      const targetRole = lead.specialBillingRole || (specInfo.hasPrefix ? 'Parent Company' : 'End Customer');
                      const linkedId = lead.linkedSpecialAccountId ? String(lead.linkedSpecialAccountId) : undefined;
                      const linkedCol = lead.linkedSpecialAccountCollection || (isCompanyProfile ? 'companies' : 'leads');
                      const counterpartFallbackName = targetRole === 'Parent Company'
                        ? specInfo.cleanName
                        : `${getSpecialCustomerPrefix(specInfo.type)}${specInfo.cleanName}`;
                      const displayLinkedName = lead.linkedSpecialAccountName || counterpartFallbackName || `Account (${linkedId})`;

                      return (
                        <div className="pt-4 border-t border-slate-100 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 text-emerald-600" />
                              Special Customer Program Details
                            </span>
                            <Badge variant="outline" className="text-xs font-semibold bg-emerald-50 text-emerald-700 border-emerald-300">
                              {specInfo.type || 'Special Customer'}
                            </Badge>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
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
                            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 sm:p-4 shadow-2xs flex flex-col justify-between gap-2 min-w-0">
                              <div className="flex items-center gap-1.5 text-muted-foreground">
                                <LinkIcon className="h-4 w-4 text-primary shrink-0" />
                                <span className="text-[11px] font-bold uppercase tracking-wider">Linked Account</span>
                              </div>
                              {linkedId ? (
                                <a
                                  href={`/${linkedCol}/${linkedId}`}
                                  className="text-xs sm:text-sm font-semibold text-primary hover:underline flex items-center gap-1 break-words"
                                >
                                  <span>{displayLinkedName}</span>
                                  <ExternalLink className="w-3.5 h-3.5 inline ml-0.5 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-xs sm:text-sm text-amber-600 font-medium">Unlinked Counterpart</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Progressive Disclosure Drawer: Classification, Marketing Attribution & NetSuite ID */}
                    <Collapsible open={showSystemDetails} onOpenChange={setShowSystemDetails} className="pt-3 border-t border-slate-100">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {/* Compact Summary Chips when collapsed */}
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {lead.industryCategory && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                              <Tag className="w-3 h-3 text-slate-500" />
                              Industry: <strong>{lead.industryCategory}</strong>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                            <Hash className="w-3 h-3 text-slate-500" />
                            NS ID: <strong className="font-mono">{(lead as any).internalid || lead.id}</strong>
                          </span>
                          {lead.customerSource && (
                            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                              Source: <strong className="text-slate-800">{lead.customerSource}</strong>
                            </span>
                          )}
                        </div>

                        <CollapsibleTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-semibold text-[#095c7b] hover:text-[#084c66] hover:bg-[#095c7b]/8 ml-auto">
                            <span>{showSystemDetails ? 'Hide Industry & Attribution' : 'Industry, Attribution & NetSuite Info'}</span>
                            {showSystemDetails ? <ChevronUp className="ml-1.5 h-3.5 w-3.5" /> : <ChevronDown className="ml-1.5 h-3.5 w-3.5" />}
                          </Button>
                        </CollapsibleTrigger>
                      </div>

                      <CollapsibleContent className="pt-4 mt-3 border-t border-slate-100">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3.5 sm:gap-4">
                          <DetailItem icon={Tag} label="Industry" value={lead.industryCategory} />
                          <DetailItem icon={Tag} label="Sub-Industry" value={lead.industrySubCategory || '- None -'} />
                          <DetailItem icon={Tag} label="Lead Type" value={lead.leadType || '- Not Set -'} />
                          <DetailItem icon={Briefcase} label="Campaign" value={lead.campaign} />
                          <DetailItem icon={Briefcase} label="Source" value={lead.customerSource} />
                          <DetailItem icon={Hash} label="NetSuite Internal ID" value={(lead as any).internalid || lead.id} copyable />
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </CardContent>
                </Card>

                {/* 2. Franchisee Contact & Territory Card (Always Visible) */}
                <Card className="border-slate-200/80 shadow-xs overflow-hidden">
                  <CardHeader className="py-3.5 px-5 bg-slate-50/50 dark:bg-slate-900/30 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2">
                    <CardTitle className="font-sans flex items-center gap-2.5 text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      <span className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                        <Store className="w-4 h-4" />
                      </span>
                      Franchisee Contact &amp; Territory
                    </CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                      {(lead.franchisee_id || lead.franchisee) && (lead.franchisee !== 'Unassigned') && (
                        <>
                          <Button variant="outline" size="sm" onClick={() => setIsSuburbsModalOpen(true)} className="h-7 text-xs font-semibold bg-white shadow-2xs flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-[#095c7b]" />
                            Suburb Mappings
                          </Button>
                          <Button variant="outline" size="sm" onClick={handleViewOperators} className="h-7 text-xs font-semibold bg-white shadow-2xs flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                            Linked Operators
                          </Button>
                        </>
                      )}
                      {(!isCompanyProfile) && !isFranchiseeRole(userProfile) && userProfile?.activeRole?.toLowerCase() !== 'user' && !lead.parentLeadId && lead.franchisee_id !== '435' && lead.franchisee?.toLowerCase() !== 'mailplus pty ltd' && (isAdmin || isLeadGenAdmin || userProfile?.activeRole === 'super user') && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-800 font-semibold"
                          onClick={() => setIsMultiFranchiseeSetupOpen(true)}
                        >
                          <Share2 className="mr-1.5 h-3.5 w-3.5 text-indigo-600" />
                          Setup Multi-Franchisee
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="p-5 space-y-4">
                    {loadingFranchisee ? (
                      <div className="flex items-center py-4 text-xs text-muted-foreground">
                        <Loader className="h-4 w-4 animate-spin mr-2" />
                        Loading franchisee details...
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-4 gap-3.5 sm:gap-4">
                        <DetailItem
                          icon={Store}
                          label="Franchisee Name"
                          value={franchiseeDetails?.name || (lead.franchisee && isNaN(Number(lead.franchisee)) ? lead.franchisee : null) || '- Unassigned -'}
                          actionIcon={canBtn('btnChangeFranchisee') ? Search : undefined}
                          onActionClick={canBtn('btnChangeFranchisee') ? handleFranchiseeLookup : undefined}
                          isActionLoading={isLookingUpFranchisee}
                          actionClassName="text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                        />
                        <DetailItem icon={User} label="Main Contact" value={franchiseeDetails?.mainContact || '-'} />
                        <DetailItem icon={Mail} label="Email" value={franchiseeDetails?.email || '-'} copyable emailClickable />
                        <DetailItem icon={Phone} label="Mobile" value={franchiseeDetails?.mobile || '-'} copyable callable leadId={lead.id} />
                      </div>
                    )}

                    {/* Active Multi-Franchisee Hierarchy Strip (Always visible when record is a Parent or Child lead) */}
                    {(!isCompanyProfile) && userProfile?.activeRole?.toLowerCase() !== 'user' && (lead.parentLeadId || lead.franchisee_id === '435' || lead.franchisee?.toLowerCase() === 'mailplus pty ltd') && (
                      <div className="pt-3 border-t border-slate-100">
                        {lead.parentLeadId ? (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-amber-50/70 border border-amber-200/80 rounded-xl p-3">
                            <div className="flex items-center gap-2 text-amber-800 text-xs font-semibold">
                              <Info className="w-4 h-4 text-amber-600 shrink-0" />
                              <span>Sibling Lead (Activity isolated to this territory)</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Button variant="outline" size="sm" className="h-7 text-xs bg-white" asChild>
                                <a href={`/leads/${lead.parentLeadId}`}>
                                  <Building className="mr-1.5 h-3.5 w-3.5" />
                                  View Parent Lead
                                </a>
                              </Button>
                              {siblingLeads.length > 0 && (
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <Button variant="outline" size="sm" className="h-7 text-xs bg-white">
                                      <Users className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                                      {siblingLeads.length} Sibling {siblingLeads.length === 1 ? 'Territory' : 'Territories'}
                                    </Button>
                                  </PopoverTrigger>
                                  <PopoverContent align="end" className="w-64 p-2.5">
                                    <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block px-2 pb-1.5">Other Servicing Franchisees</span>
                                    <div className="flex flex-col gap-1 max-h-[180px] overflow-y-auto">
                                      {[...siblingLeads].sort((a, b) => (a.franchisee || '').localeCompare(b.franchisee || '')).map((sibling) => (
                                        <a
                                          key={sibling.id}
                                          href={`/leads/${sibling.id}`}
                                          className="text-xs text-primary hover:underline flex items-center gap-1.5 font-semibold py-1.5 px-2 rounded-md hover:bg-slate-50"
                                        >
                                          <ArrowRight className="h-3 w-3 shrink-0" />
                                          {sibling.franchisee || 'Unknown Franchisee'}
                                        </a>
                                      ))}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-3">
                            <div className="flex items-center gap-2 text-emerald-800 text-xs font-semibold">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>Parent Corporate Lead (MailPlus Pty. Ltd.)</span>
                            </div>
                            {siblingLeads.length > 0 && (
                              <Popover>
                                <PopoverTrigger asChild>
                                  <Button variant="outline" size="sm" className="h-7 text-xs bg-white border-emerald-200 text-emerald-900">
                                    <Building className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                                    {siblingLeads.length} Servicing {siblingLeads.length === 1 ? 'Franchisee' : 'Franchisees'}
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent align="end" className="w-64 p-2.5">
                                  <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block px-2 pb-1.5">Servicing Franchisees</span>
                                  <div className="flex flex-col gap-1 max-h-[200px] overflow-y-auto">
                                    {[...siblingLeads].sort((a, b) => (a.franchisee || '').localeCompare(b.franchisee || '')).map((sibling) => (
                                      <a
                                        key={sibling.id}
                                        href={`/leads/${sibling.id}`}
                                        className="text-xs text-primary hover:underline flex items-center gap-1.5 font-semibold py-1.5 px-2 rounded-md hover:bg-slate-50"
                                      >
                                        <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                        {sibling.franchisee || 'Unknown Franchisee'}
                                      </a>
                                    ))}
                                  </div>
                                </PopoverContent>
                              </Popover>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* 3. Consolidated Locations, Billing Role & Territory Diagnostics Card */}
                <Card className="border-slate-200/80 shadow-xs overflow-hidden">
                  <CardHeader className="py-3.5 px-5 bg-slate-50/50 dark:bg-slate-900/30 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2">
                    <CardTitle className="font-sans flex items-center gap-2.5 text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      <span className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </span>
                      Locations &amp; Territory Coverage
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {isFranchiseeUser ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5 shadow-2xs"
                          onClick={() =>
                            isFranchiseeCompanyProfileLocked
                              ? openRequestProfileChange('Site Address')
                              : openEmailAleyna('edit_lead', ['Site Address'])
                          }
                        >
                          <Mail className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                          Request Address Change
                        </Button>
                      ) : (!isCompanyProfile || canBtn('btnEditSignedAddress')) && (
                        <>
                          {(isSignedCustomer(lead) ? canBtn('btnEditSignedAddress') : !isFranchiseeRole(userProfile)) ? (
                            <Button variant="outline" size="sm" className="h-7 text-xs font-semibold bg-white shadow-2xs" onClick={() => setIsAddressDialogOpen(true)}>
                              <Edit className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                              Edit Site
                            </Button>
                          ) : (
                            <Button variant="outline" size="sm" className="h-7 text-xs font-semibold bg-white shadow-2xs" onClick={() => { setAleynaRequestType('edit_site'); setIsEmailAleynaOpen(true); }}>
                              <Mail className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                              Request Site Edit
                            </Button>
                          )}
                          {(!isSignedCustomer(lead) || canBtn('btnEditSignedAddress')) && (
                            <Button variant="outline" size="sm" className="h-7 text-xs font-semibold bg-white shadow-2xs" onClick={() => setIsPostalAddressDialogOpen(true)}>
                              <Inbox className="mr-1.5 h-3 w-3 text-[#095c7b]" />
                              {lead.postalAddress?.street ? 'Edit Postal' : 'Add Postal'}
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="p-5 space-y-4">
                    {/* Side-by-Side Site & Postal Address Summary */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Site Address Box */}
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 dark:bg-slate-900/40 p-3.5 flex flex-col justify-between gap-3">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                              Site Address
                            </span>
                            <div className="flex items-center gap-1">
                              <Button variant="ghost" size="icon" className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" onClick={() => setSelectedAddress(fullAddressStr)} title="Verify Address">
                                <Search className="h-3.5 w-3.5" />
                              </Button>
                              <CopyButton textToCopy={fullAddressStr} className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" iconClassName="h-3.5 w-3.5" />
                            </div>
                          </div>
                          {typeof lead.address === 'object' && lead.address?.attention && (
                            <p className="text-xs font-semibold text-[#095c7b]">
                              Attention: {lead.address.attention}
                            </p>
                          )}
                          <p className="text-sm font-medium text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                            {fullAddressStr || 'No site address configured'}
                          </p>
                        </div>

                        <div className="pt-2.5 border-t border-slate-200/60 flex items-center justify-between">
                          <span className="text-[11px] text-muted-foreground font-medium">Billing Role:</span>
                          {(!lead.billingAddressType || lead.billingAddressType === 'site') ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                              <Check className="h-3 w-3" /> Billing Address
                            </span>
                          ) : (!isFranchiseeUser && (!isSignedCustomer(lead) || canEditSignedCustomerAddress(userProfile, isSuperAdmin))) ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 text-[11px] px-2 bg-white hover:bg-slate-50"
                              onClick={async () => {
                                try {
                                  await updateLeadDetails(lead.id, lead, { billingAddressType: 'site' });
                                  setLead(prev => ({ ...prev, billingAddressType: 'site' }));
                                  toast({ title: 'Billing Address Updated', description: 'Site Address set as Billing Address.' });
                                } catch (e) {
                                  toast({ variant: 'destructive', title: 'Error', description: 'Failed to update billing address.' });
                                }
                              }}
                            >
                              Mark as Billing
                            </Button>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Not Billing</span>
                          )}
                        </div>
                      </div>

                      {/* Postal / PO Box Address Box */}
                      {(() => {
                        const extraPoBoxes = (lead.additionalAddresses || []).filter((addr) => {
                          const t = (addr.tag || '').trim().toLowerCase();
                          return t === 'po box' || t === 'additional po box';
                        });
                        const hasPrimaryPostal = Boolean(lead.postalAddress?.street || lead.postalAddress?.address1);
                        const hasAnyPostal = hasPrimaryPostal || extraPoBoxes.length > 0;

                        return (
                          <div className={cn(
                            "rounded-xl border p-3.5 flex flex-col justify-between gap-3",
                            hasAnyPostal
                              ? "border-slate-200/80 bg-slate-50/60 dark:bg-slate-900/40"
                              : "border-amber-200/90 bg-amber-50/40"
                          )}>
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                  <Inbox className="w-3.5 h-3.5 text-[#095c7b]" />
                                  Postal / PO Box Address{extraPoBoxes.length > 0 ? `es (${(hasPrimaryPostal ? 1 : 0) + extraPoBoxes.length})` : ''}
                                </span>
                                <span className="text-[10px] text-slate-400">AMPO / SOF</span>
                              </div>
                              {hasAnyPostal ? (
                                <div className="space-y-2.5">
                                  {hasPrimaryPostal && lead.postalAddress && (
                                    <div className="space-y-0.5">
                                      {lead.postalAddress.attention && (
                                        <p className="text-xs font-semibold text-[#095c7b]">
                                          Attention: {lead.postalAddress.attention}
                                        </p>
                                      )}
                                      {lead.postalAddress.address1 && (
                                        <p className="text-sm font-bold text-slate-900">{lead.postalAddress.address1}</p>
                                      )}
                                      {(partnerLocationName || lead.postalAddress.partnerLocationName) && (
                                        <div className="flex items-center gap-1 text-xs font-semibold text-primary my-0.5 bg-primary/10 px-2 py-0.5 rounded border border-primary/20 w-fit">
                                          <Building className="w-3 h-3 text-primary shrink-0" />
                                          <span>{partnerLocationName || lead.postalAddress.partnerLocationName}</span>
                                        </div>
                                      )}
                                      {lead.postalAddress.street && (
                                        <p className="text-sm font-medium text-slate-800">{lead.postalAddress.street}</p>
                                      )}
                                      <p className="text-xs text-slate-600">{lead.postalAddress.city}, {lead.postalAddress.state} {lead.postalAddress.zip}</p>
                                    </div>
                                  )}
                                  {extraPoBoxes.map((po, idx) => (
                                    <div key={po.id || idx} className="pt-2 border-t border-slate-200/70 space-y-0.5">
                                      {po.attention && (
                                        <p className="text-xs font-semibold text-[#095c7b]">
                                          Attention: {po.attention}
                                        </p>
                                      )}
                                      {po.address1 && (
                                        <p className="text-sm font-bold text-slate-900">{po.address1}</p>
                                      )}
                                      {po.partnerLocationName && (
                                        <div className="flex items-center gap-1 text-xs font-semibold text-primary my-0.5 bg-primary/10 px-2 py-0.5 rounded border border-primary/20 w-fit">
                                          <Building className="w-3 h-3 text-primary shrink-0" />
                                          <span>{po.partnerLocationName}</span>
                                        </div>
                                      )}
                                      {po.street && (
                                        <p className="text-sm font-medium text-slate-800">{po.street}</p>
                                      )}
                                      <p className="text-xs text-slate-600">{po.city}, {po.state} {po.zip}</p>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="flex items-center gap-2 text-amber-800 text-xs font-medium py-1">
                                  <Info className="w-4 h-4 shrink-0 text-amber-600" />
                                  <span>Add a PO Box address to complete Standing Order (AMPO) requirements.</span>
                                </div>
                              )}
                            </div>

                            <div className="pt-2.5 border-t border-slate-200/60 flex items-center justify-between">
                              <span className="text-[11px] text-muted-foreground font-medium">Billing Role:</span>
                              {hasPrimaryPostal ? (
                                lead.billingAddressType === 'postal' ? (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                                    <Check className="h-3 w-3" /> Billing Address
                                  </span>
                                ) : (!isFranchiseeUser && (!isSignedCustomer(lead) || canEditSignedCustomerAddress(userProfile, isSuperAdmin))) ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-6 text-[11px] px-2 bg-white hover:bg-slate-50"
                                    onClick={async () => {
                                      try {
                                        await updateLeadDetails(lead.id, lead, { billingAddressType: 'postal' });
                                        setLead(prev => ({ ...prev, billingAddressType: 'postal' }));
                                        toast({ title: 'Billing Address Updated', description: 'Postal Address set as Billing Address.' });
                                      } catch (e) {
                                        toast({ variant: 'destructive', title: 'Error', description: 'Failed to update billing address.' });
                                      }
                                    }}
                                  >
                                    Mark as Billing
                                  </Button>
                                ) : (
                                  <span className="text-[11px] text-muted-foreground">Not Billing</span>
                                )
                              ) : (
                                <span className="text-[11px] text-slate-400 italic">No postal address</span>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Attached H2H & AM Street Addresses */}
                    {(() => {
                      const h2hAddresses = (lead.additionalAddresses || []).filter((addr) =>
                        (addr.tag || '').toLowerCase().includes('h2h')
                      );
                      const amStreetAddresses = (lead.additionalAddresses || []).filter((addr) =>
                        (addr.tag || '').trim().toLowerCase() === 'am street'
                      );
                      if (h2hAddresses.length === 0 && amStreetAddresses.length === 0) return null;

                      const canModify = !isFranchiseeUser && (!isSignedCustomer(lead) || canEditSignedCustomerAddress(userProfile, isSuperAdmin));

                      return (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {h2hAddresses.length > 0 && (
                            <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/40 p-3.5 flex flex-col justify-between gap-2.5">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                                    H2H Service Address{h2hAddresses.length > 1 ? `es (${h2hAddresses.length})` : ''}
                                  </span>
                                  <span className="inline-flex items-center rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                    H2H
                                  </span>
                                </div>
                                <div className="space-y-2">
                                  {h2hAddresses.map((addr, idx) => {
                                    const addrStr = formatAddressString(addr);
                                    return (
                                      <div key={addr.id || idx} className={cn("flex items-start justify-between gap-2", idx > 0 && "pt-2 border-t border-emerald-200/60")}>
                                        <div className="min-w-0 flex-1 space-y-1">
                                          {addr.attention && (
                                            <p className="text-xs font-semibold text-emerald-800">
                                              Attention: {addr.attention}
                                            </p>
                                          )}
                                          <p className="text-sm font-medium text-slate-800 leading-relaxed break-words">{addrStr}</p>
                                          {lead.billingAddressType === addr.id && (
                                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                              <Check className="h-3 w-3" /> Billing Address
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <Button variant="ghost" size="icon" className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" onClick={() => setSelectedAddress(addrStr)} title="Verify Address">
                                            <Search className="h-3.5 w-3.5" />
                                          </Button>
                                          <CopyButton textToCopy={addrStr} className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" iconClassName="h-3.5 w-3.5" />
                                          {canModify && (
                                            <>
                                              <Button variant="ghost" size="icon" className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" onClick={() => handleEditAdditionalAddress(addr)} title="Edit H2H Address">
                                                <Edit className="h-3.5 w-3.5" />
                                              </Button>
                                              {addr.id && (
                                                <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:bg-destructive/10 rounded-md" onClick={() => handleDeleteAdditionalAddress(addr.id!)} title="Delete H2H Address">
                                                  <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                              )}
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}

                          {amStreetAddresses.length > 0 && (
                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 dark:bg-slate-900/40 p-3.5 flex flex-col justify-between gap-2.5">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5 text-[#095c7b]" />
                                    AM Street Address{amStreetAddresses.length > 1 ? `es (${amStreetAddresses.length})` : ''}
                                  </span>
                                  <span className="text-[10px] text-slate-400">AMST / SOF</span>
                                </div>
                                <div className="space-y-2">
                                  {amStreetAddresses.map((addr, idx) => {
                                    const addrStr = formatAddressString(addr);
                                    return (
                                      <div key={addr.id || idx} className={cn("flex items-start justify-between gap-2", idx > 0 && "pt-2 border-t border-slate-200/60")}>
                                        <div className="min-w-0 flex-1 space-y-1">
                                          {addr.attention && (
                                            <p className="text-xs font-semibold text-[#095c7b]">
                                              Attention: {addr.attention}
                                            </p>
                                          )}
                                          <p className="text-sm font-medium text-slate-800 leading-relaxed break-words">{addrStr}</p>
                                          {lead.billingAddressType === addr.id && (
                                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                                              <Check className="h-3 w-3" /> Billing Address
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <Button variant="ghost" size="icon" className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" onClick={() => setSelectedAddress(addrStr)} title="Verify Address">
                                            <Search className="h-3.5 w-3.5" />
                                          </Button>
                                          <CopyButton textToCopy={addrStr} className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" iconClassName="h-3.5 w-3.5" />
                                          {canModify && (
                                            <>
                                              <Button variant="ghost" size="icon" className="h-6 w-6 text-slate-500 hover:text-slate-900 hover:bg-white rounded-md" onClick={() => handleEditAdditionalAddress(addr)} title="Edit AM Street Address">
                                                <Edit className="h-3.5 w-3.5" />
                                              </Button>
                                              {addr.id && (
                                                <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:bg-destructive/10 rounded-md" onClick={() => handleDeleteAdditionalAddress(addr.id!)} title="Delete AM Street Address">
                                                  <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                              )}
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Always show LocalMile out-of-sync warning immediately if out of sync */}
                    {(() => {
                      const lmAddr = localMileStatus?.address;
                      const cleanCmp = (v?: string) => (v && v !== 'undefined' ? v.trim().toLowerCase() : '');
                      const leadAddrObj: any = typeof lead.address === 'object' && lead.address ? lead.address : {};
                      const isLmOutOfSync = Boolean(
                        localMileStatus?.exists &&
                        lmAddr &&
                        (
                          cleanCmp(lmAddr.street) !== cleanCmp(leadAddrObj.street || (lead as any).street) ||
                          cleanCmp(lmAddr.address1) !== cleanCmp(leadAddrObj.address1) ||
                          cleanCmp(lmAddr.city) !== cleanCmp(leadAddrObj.city || (lead as any).city) ||
                          cleanCmp(lmAddr.state) !== cleanCmp(leadAddrObj.state || (lead as any).state) ||
                          cleanCmp(lmAddr.zip) !== cleanCmp(leadAddrObj.zip || (lead as any).zip)
                        )
                      );
                      if (!isLmOutOfSync) return null;
                      const lmFormattedStr = lmAddr
                        ? [lmAddr.address1, lmAddr.street, [lmAddr.city, lmAddr.state, lmAddr.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
                        : '';
                      return (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-900">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                            <div>
                              <span className="font-semibold">LocalMile address out of sync:</span>{' '}
                              <span>{lmFormattedStr || 'Blank'}</span>
                            </div>
                          </div>
                          {!isFranchiseeUser && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={isSyncingLocalMileAddress}
                              className="h-7 text-xs font-semibold border-amber-300 bg-white hover:bg-amber-100 text-amber-900 shrink-0"
                              onClick={handleSyncAddressWithLocalMile}
                            >
                              <RefreshCw className={cn("mr-1.5 h-3 w-3", isSyncingLocalMileAddress && "animate-spin")} />
                              {isSyncingLocalMileAddress ? 'Syncing...' : 'Sync with LocalMile'}
                            </Button>
                          )}
                        </div>
                      );
                    })()}

                    {/* Progressive Disclosure Drawer: Map, Closest AusPost, Territory Coverage & Additional Addresses */}
                    <Collapsible open={showLocationDiagnostics} onOpenChange={setShowLocationDiagnostics} className="pt-3 border-t border-slate-100">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {ausPostLpoName && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                              <Store className="w-3 h-3 text-[#095c7b]" />
                              Closest LPO: <strong>{ausPostLpoName}</strong>
                            </span>
                          )}
                          {(lead.additionalAddresses?.length || 0) > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-primary/10 text-primary font-semibold">
                              +{lead.additionalAddresses?.length} Tagged {lead.additionalAddresses?.length === 1 ? 'Address' : 'Addresses'}
                            </span>
                          )}
                        </div>

                        <CollapsibleTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-semibold text-[#095c7b] hover:text-[#084c66] hover:bg-[#095c7b]/8 ml-auto">
                            <span>{showLocationDiagnostics ? 'Hide Map & Territory Tools' : 'Map, Territory Coverage & Tagged Addresses'}</span>
                            {showLocationDiagnostics ? <ChevronUp className="ml-1.5 h-3.5 w-3.5" /> : <ChevronDown className="ml-1.5 h-3.5 w-3.5" />}
                          </Button>
                        </CollapsibleTrigger>
                      </div>

                      <CollapsibleContent className="pt-4 mt-3 border-t border-slate-100 space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                          {lead.latitude && lead.longitude ? (
                            <div className="h-52 rounded-xl border border-slate-200/80 overflow-hidden shadow-inner bg-muted">
                              <iframe
                                width="100%"
                                height="100%"
                                frameBorder="0"
                                style={{ border: 0 }}
                                src={`https://maps.google.com/maps?q=${lead.latitude},${lead.longitude}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
                                allowFullScreen
                              />
                            </div>
                          ) : (
                            <div className="h-52 rounded-xl border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-400">
                              Map coordinates unavailable for this address
                            </div>
                          )}

                          <div className="space-y-3">
                            <ClosestAusPostBanner
                              lead={lead}
                              ausPostParentLpoId={ausPostParentLpoId}
                              ausPostLpoName={ausPostLpoName}
                              ausPostLpoCompany={ausPostLpoCompany}
                              lpoConnectActive={lpoConnectActive}
                            />
                            <TerritoryCoverageBanner
                              lead={lead}
                              onLeadUpdated={(updatedLead) => setLead(updatedLead)}
                            />
                            {!isFranchiseeUser && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isSyncingLocalMileAddress}
                                className="w-full h-8 text-xs font-semibold rounded-lg bg-white hover:bg-slate-50 border-slate-200 text-slate-700"
                                onClick={handleSyncAddressWithLocalMile}
                              >
                                <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", isSyncingLocalMileAddress && "animate-spin")} />
                                {isSyncingLocalMileAddress ? 'Syncing with LocalMile...' : 'Sync Address with LocalMile'}
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Additional Tagged Addresses */}
                        <div className="pt-3 border-t border-slate-100 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <h4 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Additional Tagged Addresses</h4>
                            {(!isSignedCustomer(lead) || canEditSignedCustomerAddress(userProfile, isSuperAdmin)) && (
                              <Button variant="outline" size="sm" className="h-7 text-xs font-medium" onClick={() => handleAddAdditionalAddress()}>
                                <Plus className="h-3 w-3 mr-1" />
                                Add Tagged Address
                              </Button>
                            )}
                          </div>
                          {lead.additionalAddresses && lead.additionalAddresses.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                              {lead.additionalAddresses.map((addr) => {
                                const addrStr = formatAddressString(addr);
                                return (
                                  <div key={addr.id} className="flex items-start justify-between gap-2 p-2.5 rounded-xl border border-slate-200/80 bg-white text-card-foreground">
                                    <div className="space-y-1 min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-inset ring-primary/20">
                                          {addr.tag}
                                        </span>
                                        {lead.billingAddressType === addr.id && (
                                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                                            <Check className="h-3 w-3" /> Billing
                                          </span>
                                        )}
                                      </div>
                                      {addr.attention && (
                                        <p className="text-xs font-medium text-[#095c7b]">Attention: {addr.attention}</p>
                                      )}
                                      <p className="text-xs text-muted-foreground break-words">{addrStr}</p>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {lead.billingAddressType !== addr.id && (!isSignedCustomer(lead) || canEditSignedCustomerAddress(userProfile, isSuperAdmin)) && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="h-7 text-[11px] text-muted-foreground hover:text-foreground"
                                          onClick={async () => {
                                            try {
                                              await updateLeadDetails(lead.id, lead, { billingAddressType: addr.id, billingAddress: addr });
                                              setLead(prev => ({ ...prev, billingAddressType: addr.id, billingAddress: addr }));
                                              toast({ title: 'Billing Address Updated', description: `${addr.tag || 'Additional address'} set as Billing Address.` });
                                            } catch (e) {
                                              toast({ variant: 'destructive', title: 'Error', description: 'Failed to update billing address.' });
                                            }
                                          }}
                                        >
                                          Set as Billing
                                        </Button>
                                      )}
                                      <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => setSelectedAddress(addrStr)}>
                                        <Search className="h-3.5 w-3.5" />
                                      </Button>
                                      {(!isSignedCustomer(lead) || canEditSignedCustomerAddress(userProfile, isSuperAdmin)) && (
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
                          ) : (
                            <p className="text-xs text-slate-400 italic">No additional tagged addresses configured.</p>
                          )}
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                  </CardContent>
                </Card>
              </TabsContent>

              {userProfile?.activeRole?.toLowerCase() !== 'user' && (
                <TabsContent value="lpo-locations" className="flex flex-col gap-6 mt-0">
                  <Card className="h-full flex flex-col border-slate-200/80 shadow-xs overflow-hidden">
                    <CardHeader className="py-3.5 px-5 bg-slate-50/50 dark:bg-slate-900/30 border-b border-slate-100">
                      <CardTitle className="font-sans flex items-center gap-2.5 text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                        <span className="w-7 h-7 rounded-lg bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center shrink-0">
                          <Store className="w-4 h-4" />
                        </span>
                        Local LPO Mapping
                      </CardTitle>
                      <CardDescription className="text-xs">Manage My Post Business account status and view the automatically linked LPO based on the lead's address. <span className="text-destructive font-medium text-xs">Account information is mandatory.</span></CardDescription>
                    </CardHeader>
                    <CardContent className="p-5 space-y-4">
                      {/* Linked LPO Lead info box if converted from LPO lead or linked to LPO process */}
                      {(() => {
                        const lpoId = linkedLpoDoc?.id || lead.lpoLeadId || lead.linkedLpoLeadId || (lead.companyName?.includes('LPO') || lead.isParentLead || lead.bucket === 'lpo_network' ? ausPostParentLpoId : null);
                        const lpoName = linkedLpoDoc?.lpoName || lead.lpoLeadName || lead.lpoName || (lpoId === ausPostParentLpoId ? ausPostLpoName : null) || (lpoId ? `LPO Lead (${lpoId})` : null);
                        const lpoStatus = linkedLpoDoc?.status;

                        if (!lpoId && !lpoName) return null;

                        return (
                          <div className="p-4 bg-teal-50/90 rounded-xl border-2 border-teal-200 space-y-2 shadow-sm mb-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#095c7b] uppercase tracking-wider flex items-center gap-1.5">
                                <Building className="h-4 w-4 text-[#095c7b]" />
                                Linked LPO Onboarding Lead
                              </span>
                              <div className="flex items-center gap-2">
                                {lpoStatus && (
                                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold text-xs">
                                    {lpoStatus}
                                  </Badge>
                                )}
                                {lpoId && (
                                  <Badge className="bg-[#095c7b] text-white text-xs font-mono px-2 py-0.5">
                                    LPO ID: {lpoId}
                                  </Badge>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center justify-between pt-1">
                              <a
                                href={lpoId ? `/lpo-leads/${lpoId}` : `/lpo-leads`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-base font-bold text-slate-900 hover:text-[#095c7b] hover:underline flex items-center gap-1.5"
                              >
                                {lpoName || 'View Linked LPO Lead Profile'}
                                <ArrowUpRight className="h-4 w-4 text-[#095c7b]" />
                              </a>
                            </div>
                          </div>
                        );
                      })()}

                      {renderLpoCredentialsCard()}
                      {lead.bucket !== 'lpo_network' && !isLpoLeadProcess && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 flex flex-col justify-between gap-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                MyPost Business Account
                              </span>
                              <Badge variant="outline" className="text-[10px] bg-white">
                                {lead.hasMyPostBusinessAccount || 'Unknown'}
                              </Badge>
                            </div>
                            {isFranchiseeRole(userProfile) ? (
                              <div className="w-full h-8 px-3 rounded-md border border-slate-200 bg-white/70 flex items-center text-xs font-medium text-slate-700">
                                {lead.hasMyPostBusinessAccount || 'Not Specified'}
                              </div>
                            ) : (
                              <Select value={lead.hasMyPostBusinessAccount || ""} onValueChange={handleMyPostBusinessChange}>
                                <SelectTrigger className="w-full h-8 text-xs bg-white">
                                  <SelectValue placeholder="Select status..." />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Yes">Yes</SelectItem>
                                  <SelectItem value="No">No</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 flex flex-col justify-between gap-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Parcel/Mail Volume &gt; 20/Day
                              </span>
                              <Badge variant="outline" className="text-[10px] bg-white">
                                {lead.parcelVolumeGreaterThan20 || 'Unknown'}
                              </Badge>
                            </div>
                            {isFranchiseeRole(userProfile) ? (
                              <div className="w-full h-8 px-3 rounded-md border border-slate-200 bg-white/70 flex items-center text-xs font-medium text-slate-700">
                                {lead.parcelVolumeGreaterThan20 || 'Not Specified'}
                              </div>
                            ) : (
                              <Select value={lead.parcelVolumeGreaterThan20 || ""} onValueChange={handleParcelVolumeChange}>
                                <SelectTrigger className="w-full h-8 text-xs bg-white">
                                  <SelectValue placeholder="Select volume..." />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Yes">Yes</SelectItem>
                                  <SelectItem value="No">No</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          </div>
                          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 flex flex-col justify-between gap-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Current Couriers
                              </span>
                              <span className="text-[10px] font-semibold text-slate-700 truncate max-w-[120px]">
                                {lead.currentCarrier || 'None'}
                              </span>
                            </div>
                            <div className="w-full">
                              {isFranchiseeRole(userProfile) ? (
                                <div className="w-full min-h-8 px-3 py-1.5 rounded-md border border-slate-200 bg-white/70 flex items-center text-xs font-medium text-slate-700">
                                  {lead.currentCarrier || 'None'}
                                </div>
                              ) : (
                                <MultiSelectCombobox
                                  options={COURIER_OPTIONS}
                                  selected={parseCarriers(lead.currentCarrier)}
                                  onSelectedChange={handleCurrentCarrierChange}
                                  placeholder="Select Courier(s)..."
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                      {lead.bucket !== 'lpo_network' && !isLpoLeadProcess && (
                        <div className="p-4 bg-muted/50 rounded-lg border space-y-3">
                          <DetailItem
                            icon={MapPin}
                            label="Designated LPO (Franchisee)"
                            value={isAusPostLoading ? 'Loading...' : (ausPostParentLpoId ? (
                              <Link href={`/companies/${ausPostParentLpoId}`} className="text-primary hover:underline font-semibold">
                                {ausPostParentLpoId}{ausPostLpoName ? ` - ${ausPostLpoName}` : ''}
                              </Link>
                            ) : 'Not Matched')}
                          />

                          {ausPostParentLpoId && !isAusPostLoading && (
                            <div className="flex items-center gap-2 pt-1 text-xs">
                              <span className="text-muted-foreground font-medium">LPO-Connect Status:</span>
                              {lpoConnectActive ? (
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold">
                                  Active / Connected
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200">
                                  Inactive / Not Logged In
                                </Badge>
                              )}
                            </div>
                          )}

                          {ausPostParentLpoId && !isAusPostLoading && ausPostLpoCompany && (
                            <div className="pt-3 border-t border-muted-foreground/20 space-y-2 text-xs">
                              <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">LPO Contact Details</span>
                              {ausPostLpoCompany.customerPhone && (
                                <DetailItem
                                  icon={Phone}
                                  label="LPO Phone"
                                  value={ausPostLpoCompany.customerPhone}
                                  copyable
                                  callable
                                  leadId={lead.id}
                                />
                              )}
                              {ausPostLpoCompany.customerServiceEmail && (
                                <DetailItem
                                  icon={Mail}
                                  label="LPO Email"
                                  value={ausPostLpoCompany.customerServiceEmail}
                                  copyable
                                  emailClickable
                                />
                              )}
                              {ausPostLpoCompany.contacts && ausPostLpoCompany.contacts.length > 0 && (
                                <div className="space-y-1.5 pt-1">
                                  <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider block">Key Contacts</span>
                                  <div className="max-h-[150px] overflow-y-auto space-y-2 pr-1">
                                    {ausPostLpoCompany.contacts.map((contact) => (
                                      <div key={contact.id} className="bg-background/85 p-2 rounded border text-xs space-y-1">
                                        <div className="flex items-center justify-between">
                                          <span className="font-semibold text-foreground">{contact.name}</span>
                                          {contact.isPrimary && (
                                            <span className="px-1.5 py-0.25 text-[9px] font-medium bg-primary/10 text-primary rounded-full">Primary</span>
                                          )}
                                        </div>
                                        {contact.phone && (
                                          <div className="flex items-center gap-1.5 text-muted-foreground">
                                            <Phone className="h-3 w-3" />
                                            <span>{contact.phone}</span>
                                            <CopyButton
                                              textToCopy={contact.phone}
                                              className="h-4 w-4 ml-0.5 text-muted-foreground hover:text-foreground"
                                              iconClassName="h-2.5 w-2.5"
                                              toastTitle="Copied"
                                              toastDescription="Phone number copied to clipboard."
                                            />
                                          </div>
                                        )}
                                        {contact.email && (
                                          <div className="flex items-center gap-1.5 text-muted-foreground">
                                            <Mail className="h-3 w-3" />
                                            <span>{contact.email}</span>
                                            <CopyButton
                                              textToCopy={contact.email}
                                              className="h-4 w-4 ml-0.5 text-muted-foreground hover:text-foreground"
                                              iconClassName="h-2.5 w-2.5"
                                              toastTitle="Copied"
                                              toastDescription="Email copied to clipboard."
                                            />
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <MultiSiteManager lead={lead as Lead} contacts={contacts} onLocationsUpdated={() => window.location.reload()} />
                </TabsContent>
              )}

              {(isCompanyProfile || localMileJobs.length > 0 || shipMateJobs.length > 0) && (
                <TabsContent value="jobs" className="flex flex-col gap-8 mt-0">
                  {/* 1. LocalMile Jobs Section */}
                  <Card className="border shadow-sm">
                    <CardHeader className="pb-3 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 font-bold text-base">
                          <Sparkles className="w-5 h-5 text-sky-600" />
                          LocalMile Jobs
                          {localMileJobs.length > 0 && (
                            <Badge variant="secondary" className="ml-1 text-[11px] font-bold">
                              {localMileJobs.length}
                            </Badge>
                          )}
                        </CardTitle>
                        <CardDescription className="text-xs mt-0.5">
                          Manage booked jobs for this {isCompanyProfile ? "customer's" : "lead's"} LocalMile trial. You can restore trial credits for jobs that have not been actioned.
                        </CardDescription>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-4">
                      {localMileJobs.length === 0 ? (
                        <div className="py-6 text-center text-muted-foreground text-sm">
                          No LocalMile jobs recorded yet for this {isCompanyProfile ? 'customer' : 'lead'}.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {localMileJobs.map((job) => {
                            const isActioned = ['completed', 'in-progress', 'in progress', 'recredited'].includes((job.status || '').toLowerCase());
                            const isRecredited = (job.status || '').toLowerCase() === 'recredited';
                            return (
                              <div key={job.jobId} className="flex flex-wrap items-center justify-between p-3 bg-muted/40 rounded-lg border gap-4 text-sm">
                                <div className="flex flex-col gap-0.5">
                                  <span className="font-semibold">Job ID: {job.jobId}</span>
                                  <span className="text-xs text-muted-foreground">
                                    Booked on: {job.createdAt ? new Date(job.createdAt.seconds ? job.createdAt.seconds * 1000 : job.createdAt).toLocaleString() : 'N/A'}
                                  </span>
                                </div>
                                <div className="flex items-center gap-4">
                                  <Badge variant="outline" className={
                                    isRecredited ? "bg-amber-50 text-amber-700 border-amber-200" :
                                      isActioned ? "bg-green-50 text-green-700 border-green-200" :
                                        "bg-sky-50 text-sky-700 border-sky-200"
                                  }>
                                    {job.status || 'created'}
                                  </Badge>
                                  {!isActioned && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="text-amber-700 border-amber-200 hover:bg-amber-50 hover:text-amber-800"
                                      disabled={isRecreditingId !== null}
                                      onClick={() => handleRecredit(job.jobId)}
                                    >
                                      {isRecreditingId === job.jobId ? 'Restoring...' : 'Restore Trial Credit'}
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* 2. ShipMate Jobs Section */}
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <Card className="bg-card border shadow-xs">
                        <CardContent className="p-4 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total ShipMate Jobs</p>
                            <p className="text-2xl font-bold text-foreground mt-1">{shipMateJobs.length}</p>
                          </div>
                          <div className="p-3 bg-sky-50 dark:bg-sky-950/50 rounded-xl text-sky-600 dark:text-sky-400">
                            <Package className="w-5 h-5" />
                          </div>
                        </CardContent>
                      </Card>

                      <Card className="bg-card border shadow-xs">
                        <CardContent className="p-4 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Active / Scheduled Jobs</p>
                            <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                              {shipMateJobs.filter(j => !['cancelled', 'failed', 'completed'].includes((j.status || '').toLowerCase())).length}
                            </p>
                          </div>
                          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 rounded-xl text-emerald-600 dark:text-emerald-400">
                            <Clock className="w-5 h-5" />
                          </div>
                        </CardContent>
                      </Card>

                      <Card className="bg-card border shadow-xs">
                        <CardContent className="p-4 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Latest Job Date</p>
                            <p className="text-sm font-bold text-foreground mt-1.5">
                              {shipMateJobs.length > 0 && shipMateJobs[0]?.dateCreated
                                ? safeFormatDate(shipMateJobs[0].dateCreated, 'MMM d, yyyy')
                                : 'N/A'}
                            </p>
                          </div>
                          <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 rounded-xl text-indigo-600 dark:text-indigo-400">
                            <CalendarCheck className="w-5 h-5" />
                          </div>
                        </CardContent>
                      </Card>
                    </div>

                    <Card className="w-full">
                      <CardHeader className="pb-3 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div>
                          <CardTitle className="flex items-center gap-2 text-lg font-bold">
                            <Package className="w-5 h-5 text-sky-600" />
                            ShipMate Booking Jobs
                          </CardTitle>
                          <CardDescription className="text-xs mt-0.5">
                            Jobs dispatched and recorded from the ShipMate platform for {lead.companyName || 'this customer'}.
                          </CardDescription>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="relative w-full sm:w-48">
                            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                            <Input
                              placeholder="Search Job ID or Payload..."
                              value={shipMateSearchQuery}
                              onChange={(e) => setShipMateSearchQuery(e.target.value)}
                              className="pl-8 h-8 text-xs bg-background"
                            />
                          </div>
                          <Select value={shipMateStatusFilter} onValueChange={setShipMateStatusFilter}>
                            <SelectTrigger className="h-8 text-xs w-36 bg-background">
                              <SelectValue placeholder="All Statuses" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">All Statuses</SelectItem>
                              <SelectItem value="created">Created</SelectItem>
                              <SelectItem value="scheduled">Scheduled</SelectItem>
                              <SelectItem value="in-transit">In Transit</SelectItem>
                              <SelectItem value="completed">Completed</SelectItem>
                              <SelectItem value="cancelled">Cancelled</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </CardHeader>

                      <CardContent className="pt-6">
                        {loadingShipMateJobs ? (
                          <div className="flex flex-col items-center justify-center py-12 text-center">
                            <Loader className="w-8 h-8 text-primary animate-spin mb-3" />
                            <p className="text-sm text-muted-foreground">Loading ShipMate jobs...</p>
                          </div>
                        ) : filteredShipMateJobs.length > 0 ? (
                          <div className="rounded-xl border overflow-hidden bg-card">
                            <Table>
                              <TableHeader className="bg-muted/50">
                                <TableRow>
                                  <TableHead>Job ID</TableHead>
                                  <TableHead>Date Created</TableHead>
                                  <TableHead>Scheduled Date</TableHead>
                                  <TableHead>Status</TableHead>
                                  <TableHead>Platform</TableHead>
                                  <TableHead className="text-right">Details</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {filteredShipMateJobs.map((job) => {
                                  const statusLower = (job.status || 'created').toLowerCase();
                                  let statusBadgeStyle = "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800";
                                  if (['completed', 'delivered'].includes(statusLower)) {
                                    statusBadgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800";
                                  } else if (['cancelled', 'failed'].includes(statusLower)) {
                                    statusBadgeStyle = "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800";
                                  } else if (['in-transit', 'scheduled', 'in progress'].includes(statusLower)) {
                                    statusBadgeStyle = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800";
                                  }

                                  return (
                                    <TableRow key={job.id || job.jobId} className="hover:bg-muted/30">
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
                                      <TableCell className="text-right">
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => setSelectedShipMateJob(job)}
                                          className="h-7 text-xs gap-1 font-medium"
                                        >
                                          <FileText className="w-3.5 h-3.5" />
                                          View Payload
                                        </Button>
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-12 text-center bg-muted/20 rounded-xl border border-dashed">
                            <Package className="w-10 h-10 text-muted-foreground/40 mb-3" />
                            <h4 className="text-sm font-semibold text-foreground">No ShipMate Jobs Found</h4>
                            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                              {shipMateSearchQuery || shipMateStatusFilter !== 'all'
                                ? 'No jobs match your search or status filter criteria.'
                                : 'No ShipMate jobs recorded for this customer yet. New jobs posted via the ShipMate integration API will automatically appear here.'}
                            </p>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </TabsContent>
              )}

              <TabsContent value="discovery" className="flex flex-col gap-6 mt-0">
                {/* Unified Intelligence Hub (AI Scrape + Agent Reach Live Signals) */}
                <UnifiedIntelligenceHub
                  lead={lead}
                  onLeadUpdated={(updates) => setLead((prev) => ({ ...prev, ...updates }))}
                  onContactAdded={(newContact) =>
                    setLead((prev) => ({ ...prev, contacts: [...(prev.contacts || []), newContact] }))
                  }
                  onEnrichLead={handleEnrichLead}
                  isEnrichingLead={isEnrichingLead}
                />

                {/* 1. Discovery Details (Right on top) */}
                <Card>
                  <CardHeader className="pb-4 border-b flex flex-row items-center justify-between flex-wrap gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2"><Route className="w-5 h-5 text-muted-foreground" />Discovery Details</CardTitle>
                      <CardDescription>Key customer attributes, weekly parcels, and behavior signals.</CardDescription>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setIsDiscoveryQuestionsOpen(true)}>Open Form</Button>
                  </CardHeader>
                  <CardContent className="pt-6 space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div className="p-3.5 bg-muted/40 rounded-lg border">
                        <p className="text-xs text-muted-foreground font-medium">Weekly Parcels</p>
                        <p className="text-lg font-bold text-[#095c7b] mt-1">{lead.weeklyParcels || lead.discoveryData?.weeklyParcels || 'N/A'}</p>
                      </div>
                      <div className="p-3 bg-muted/40 rounded-lg border">
                        <p className="text-xs text-muted-foreground font-medium">Selected Service Option</p>
                        <p className="text-lg font-bold text-primary mt-1 capitalize">
                          {lead.selectedServiceOption
                            ? lead.selectedServiceOption.replace(/-/g, ' ')
                            : (lead.discoveryData?.interestedIn || lead.interestedIn || 'N/A')}
                        </p>
                      </div>
                      <div className="p-3 bg-muted/40 rounded-lg border flex flex-col justify-between">
                        <p className="text-xs text-muted-foreground font-medium mb-1">Inbound Website URL</p>
                        <div>
                          {(() => {
                            const rawUrl = lead.inboundPageUrl || lead.pageURL || lead.inboundDetails?.landingPage;
                            if (!rawUrl) {
                              return lead.discoveryData?.routingTag ? (
                                <Badge variant="outline" className="text-sm font-semibold">{lead.discoveryData.routingTag}</Badge>
                              ) : (
                                <span className="text-sm font-semibold text-muted-foreground">N/A</span>
                              );
                            }

                            const fullUrl = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
                            let displayUrl = rawUrl;
                            try {
                              const parsed = new URL(fullUrl);
                              displayUrl = `${parsed.hostname}${parsed.pathname}`;
                            } catch (e) {
                              displayUrl = rawUrl.split('?')[0];
                            }

                            return (
                              <div className="flex items-center gap-1.5 min-w-0 mt-1">
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <a
                                        href={fullUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline bg-primary/10 px-2.5 py-1 rounded-md border border-primary/20 truncate max-w-full"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                        <span className="truncate">{displayUrl}</span>
                                      </a>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="max-w-md text-xs bg-slate-900 text-white p-2.5 font-mono break-all shadow-xl">
                                      <p className="font-semibold mb-1 text-[10px] text-slate-400 uppercase tracking-wider">Full Inbound URL</p>
                                      <p className="break-all text-xs">{fullUrl}</p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                                <CopyButton textToCopy={fullUrl} className="h-6 w-6 shrink-0" iconClassName="h-3.5 w-3.5" />
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </div>

                    {/* Marketing Campaign & Social Ad Attribution */}
                    {(() => {
                      const landingUrl = lead.inboundPageUrl || lead.pageURL || lead.inboundDetails?.landingPage || lead.attribution?.landingPage;
                      const channel = lead.attribution?.channel || lead.inboundDetails?.channel || lead.marketingChannel || (extractUrlQueryParam(landingUrl, 'utm_source')?.toLowerCase().includes('facebook') ? 'Meta Ads (Facebook/Instagram)' : 'Direct / Organic');
                      const utmCampaign = lead.attribution?.utmCampaign || lead.inboundDetails?.utmCampaign || extractUrlQueryParam(landingUrl, 'utm_campaign') || (lead.campaign && lead.campaign !== 'Outbound' ? lead.campaign : null) || 'N/A';
                      const utmSource = lead.attribution?.utmSource || lead.inboundDetails?.utmSource || extractUrlQueryParam(landingUrl, 'utm_source') || (channel.includes('Meta') || channel.includes('Facebook') ? 'Facebook' : 'N/A');
                      const utmMedium = lead.attribution?.utmMedium || lead.inboundDetails?.utmMedium || extractUrlQueryParam(landingUrl, 'utm_medium') || 'N/A';
                      const utmContent = lead.attribution?.utmContent || lead.inboundDetails?.utmContent || extractUrlQueryParam(landingUrl, 'utm_content') || extractUrlQueryParam(landingUrl, 'utm_ad') || 'N/A';
                      const adClickId = lead.attribution?.adClickId || lead.inboundDetails?.adClickId || extractUrlQueryParam(landingUrl, 'fbclid') || extractUrlQueryParam(landingUrl, 'gclid') || 'N/A';
                      const posthogReplayUrl = lead.inboundDetails?.posthogSessionUrl || lead.posthogSessionUrl || lead.attribution?.posthogSessionUrl || (lead.attribution?.posthogSessionId ? `https://us.posthog.com/project/108577/replay/${lead.attribution.posthogSessionId}` : null);
                      const posthogSessionId = lead.attribution?.posthogSessionId || lead.inboundDetails?.posthogSessionId;
                      const posthogDistinctId = lead.attribution?.posthogDistinctId;

                      const metrics = [
                        { label: 'Channel', value: channel, key: 'channel' },
                        { label: 'UTM Campaign', value: utmCampaign, key: 'utmCampaign' },
                        { label: 'UTM Source', value: utmSource, key: 'utmSource' },
                        { label: 'UTM Medium', value: utmMedium, key: 'utmMedium' },
                        { label: 'UTM Content', value: utmContent, key: 'utmContent' },
                      ];

                      return (
                        <div className="p-4 bg-muted/20 rounded-xl border border-primary/10 space-y-4 shadow-2xs">
                          {/* Header */}
                          <div className="flex items-center justify-between flex-wrap gap-2 pb-1 border-b border-border/40">
                            <div className="flex items-center gap-2.5">
                              <div className="p-1 bg-primary/10 rounded text-primary">
                                <Megaphone className="w-3.5 h-3.5" />
                              </div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                                Marketing & Social Ad Attribution
                              </h4>
                              <Badge variant="outline" className="text-[10px] font-semibold bg-primary/10 text-primary border-primary/20">
                                {channel}
                              </Badge>
                            </div>
                            {posthogReplayUrl && (
                              <a
                                href={posthogReplayUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-purple-600 dark:text-purple-400 hover:text-purple-700 bg-purple-50 dark:bg-purple-950/40 px-2.5 py-1 rounded border border-purple-200 dark:border-purple-800 transition-colors hover:shadow-xs"
                              >
                                <Video className="w-3.5 h-3.5 shrink-0" />
                                <span>Watch PostHog Replay</span>
                              </a>
                            )}
                          </div>

                          {/* 5 Core Attribution Metrics */}
                          <TooltipProvider>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-3.5 text-xs">
                              {metrics.map((m) => {
                                const hasValue = m.value && m.value !== 'N/A';
                                return (
                                  <div
                                    key={m.key}
                                    className="p-3 bg-background/80 dark:bg-background/40 rounded-lg border border-border/60 hover:border-primary/30 transition-all flex flex-col justify-between group shadow-2xs min-w-0"
                                  >
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/80">
                                        {m.label}
                                      </span>
                                      {hasValue && (
                                        <CopyButton
                                          textToCopy={m.value}
                                          className="h-4 w-4 opacity-0 group-hover:opacity-100 transition-opacity"
                                          iconClassName="h-3 w-3"
                                        />
                                      )}
                                    </div>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <div className="cursor-default min-w-0">
                                          <span
                                            className={`font-semibold text-xs break-words line-clamp-2 ${hasValue ? 'text-foreground' : 'text-muted-foreground/50 font-normal italic'
                                              }`}
                                          >
                                            {m.value}
                                          </span>
                                        </div>
                                      </TooltipTrigger>
                                      {hasValue && (
                                        <TooltipContent side="top" className="max-w-xs text-xs bg-slate-900 text-white p-2.5 shadow-xl">
                                          <p className="font-semibold mb-0.5 text-[10px] text-slate-400 uppercase tracking-wider">{m.label}</p>
                                          <p className="break-words font-mono text-xs">{m.value}</p>
                                        </TooltipContent>
                                      )}
                                    </Tooltip>
                                  </div>
                                );
                              })}
                            </div>
                          </TooltipProvider>

                          {/* Secondary Click, Session Metadata & Landing Page */}
                          <div className="pt-3 border-t border-border/50 text-[11px] text-muted-foreground flex items-center justify-between flex-wrap gap-3">
                            <div className="flex items-center gap-2 max-w-full flex-wrap">
                              <span className="font-medium text-foreground/80">Ad Click ID:</span>
                              {adClickId !== 'N/A' ? (
                                <div className="inline-flex items-center gap-1 bg-muted px-2 py-0.5 rounded border border-border/60 max-w-md">
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <code className="font-mono text-[10px] text-foreground/90 truncate max-w-[240px] sm:max-w-[340px] inline-block align-middle cursor-pointer">
                                          {adClickId}
                                        </code>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" className="max-w-md text-xs bg-slate-900 text-white p-2 font-mono break-all">
                                        {adClickId}
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                  <CopyButton textToCopy={adClickId} className="h-4 w-4" iconClassName="h-3 w-3" />
                                </div>
                              ) : (
                                <span className="text-muted-foreground/60 italic text-[10px]">N/A</span>
                              )}
                            </div>

                            <div className="flex items-center gap-4 text-[10px] flex-wrap">
                              {posthogSessionId && (
                                <div className="flex items-center gap-1">
                                  <span className="text-muted-foreground">PostHog Session:</span>
                                  <code className="font-mono bg-muted px-1.5 py-0.5 rounded text-foreground/80">{posthogSessionId}</code>
                                  <CopyButton textToCopy={posthogSessionId} className="h-4 w-4" iconClassName="h-3 w-3" />
                                </div>
                              )}
                              {posthogDistinctId && (
                                <div className="flex items-center gap-1">
                                  <span className="text-muted-foreground">Distinct ID:</span>
                                  <code className="font-mono bg-muted px-1.5 py-0.5 rounded text-foreground/80">{posthogDistinctId}</code>
                                  <CopyButton textToCopy={posthogDistinctId} className="h-4 w-4" iconClassName="h-3 w-3" />
                                </div>
                              )}
                              {landingUrl && (
                                <a
                                  href={landingUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-primary hover:underline font-medium text-[10px]"
                                  title={landingUrl}
                                >
                                  <ExternalLink className="w-3 h-3" /> Landing Page
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {lead.discoveryData ? (
                      <div className="space-y-6 pt-4 border-t">
                        <div className="flex items-center justify-between">
                          <h4 className="font-semibold text-sm text-foreground">Discovery Analysis</h4>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Score:</span>
                            <Badge className="font-bold">{lead.discoveryData.score} / 20</Badge>
                          </div>
                        </div>
                        <div className="flex justify-center">
                          <div className="w-full max-w-md">
                            <DiscoveryRadarChart discoveryData={lead.discoveryData} />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground text-center py-4">No discovery data yet.</p>
                    )}
                  </CardContent>
                </Card>

                {/* 2. AI Company Insights (Hidden - superseded by Unified Intelligence Hub above) */}
              </TabsContent>
              <TabsContent value="contacts" className="flex flex-col gap-6 mt-0">
                <Card className="border-slate-200/80 shadow-xs">
                  <CardHeader className="pb-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <Users className="w-4 h-4 text-[#095c7b]" />
                        Contacts
                        <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                          {contacts.filter(c => !isContactEmpty(c)).length}
                        </Badge>
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Manage decision makers, communication channels, and customer portal access.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleVerifyAllLeadEmails}
                        disabled={isVerifyingAllEmails}
                        className="h-8 text-xs border-emerald-200 bg-emerald-50/50 hover:bg-emerald-100 text-emerald-800 font-medium"
                      >
                        {isVerifyingAllEmails ? (
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin text-emerald-600" />
                        ) : (
                          <ShieldCheck className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                        )}
                        Verify Emails
                      </Button>
                      {!isFranchiseeRole(userProfile) && (
                        <FindDecisionMakersDialog
                          lead={lead}
                          onContactAdded={(newContact) =>
                            setLead((prev) => ({ ...prev, contacts: [...(prev.contacts || []), newContact] }))
                          }
                        />
                      )}
                      {isFranchiseeUser ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs font-semibold bg-white border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/5"
                          onClick={() =>
                            isFranchiseeCompanyProfileLocked
                              ? openRequestProfileChange('Edit Contact Details')
                              : openEmailAleyna('edit_lead', ['Contacts'])
                          }
                        >
                          <Mail className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                          Request Contact Edit
                        </Button>
                      ) : (
                        <Button variant="outline" size="sm" className="h-8 text-xs font-medium" onClick={() => setIsAddingContact(true)}>
                          <PlusCircle className="mr-1.5 h-3.5 w-3.5" /> Add Contact
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="pt-5">
                    {contacts.filter(c => !isContactEmpty(c)).length === 0 ? (
                      <div className="text-center py-10 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                        <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-sm font-medium text-slate-600">No contacts added yet</p>
                        {!isFranchiseeUser && (
                          <>
                            <p className="text-xs text-slate-400 mt-0.5 mb-3">Add a primary contact or use AI to discover decision makers.</p>
                            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setIsAddingContact(true)}>
                              <PlusCircle className="mr-1.5 h-3.5 w-3.5" /> Add First Contact
                            </Button>
                          </>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(310px,1fr))] gap-4">
                        {contacts.filter(c => !isContactEmpty(c)).map(contact => {
                          const initials = (contact.name || 'C')
                            .split(' ')
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((part: string) => part[0]?.toUpperCase())
                            .join('');
                          return (
                            <div key={contact.id} className="rounded-xl border border-slate-200/80 bg-white p-4 text-sm relative group hover:border-slate-300 hover:shadow-xs transition-all flex flex-col justify-between">
                              <div>
                                {/* Top Row: Avatar, Name/Title, and Edit/Delete Actions */}
                                <div className="flex items-start justify-between gap-3 mb-3">
                                  <div className="flex items-start gap-3 min-w-0">
                                    <div className="h-10 w-10 rounded-full bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/20 flex items-center justify-center font-bold text-xs shrink-0">
                                      {initials || 'C'}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="font-bold text-slate-900 dark:text-slate-100 truncate">{contact.name}</p>
                                        {contact.isPrimary && (
                                          <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-800 border-amber-200 px-1.5 py-0 h-4 font-bold">Primary</Badge>
                                        )}
                                        {contact.isAccountsPayable && (
                                          <Badge variant="outline" className="text-[10px] bg-purple-50 text-purple-700 border-purple-200 px-1.5 py-0 h-4 font-bold">Accounts Payable</Badge>
                                        )}
                                      </div>
                                      <p className="text-xs text-slate-500 truncate mt-0.5">{contact.title || 'Contact'}</p>
                                    </div>
                                  </div>
                                  {!isFranchiseeUser && (!(isCompanyProfile || isSignedCustomer(lead)) || canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin)) && (
                                    <div className="flex items-center gap-1 shrink-0 opacity-100 sm:opacity-70 sm:group-hover:opacity-100 transition-opacity">
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                                        disabled={checkingContactPortalAction?.contactId === contact.id}
                                        onClick={() => handleRequestEditContact(contact)}
                                        title="Edit Contact"
                                      >
                                        {checkingContactPortalAction?.contactId === contact.id && checkingContactPortalAction?.action === 'edit' ? (
                                          <Loader className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Edit className="h-3.5 w-3.5" />
                                        )}
                                      </Button>
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 rounded-md text-slate-400 hover:text-destructive hover:bg-destructive/10"
                                        disabled={checkingContactPortalAction?.contactId === contact.id}
                                        onClick={() => handleRequestDeleteContact(contact)}
                                        title="Delete Contact"
                                      >
                                        {checkingContactPortalAction?.contactId === contact.id && checkingContactPortalAction?.action === 'delete' ? (
                                          <Loader className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Trash2 className="h-3.5 w-3.5" />
                                        )}
                                      </Button>
                                    </div>
                                  )}
                                </div>

                                {/* Access Status Badges */}
                                {(contact.accessToLocalMile === 'yes' || contact.shipmateStatus || contact.accessToShipMate === 'yes') && (
                                  <div className="flex items-center gap-1.5 flex-wrap mb-3">
                                    {contact.accessToLocalMile === 'yes' && (
                                      <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 py-0 h-4 font-medium">LocalMile Access</Badge>
                                    )}
                                    {contact.shipmateStatus === 'Activated' ? (
                                      <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-300 py-0 h-4 font-semibold">ShipMate Activated</Badge>
                                    ) : contact.shipmateStatus === 'Password Sent' ? (
                                      <Badge variant="outline" className="text-[10px] bg-sky-50 text-sky-700 border-sky-300 py-0 h-4 font-semibold">ShipMate Password Sent</Badge>
                                    ) : contact.shipmateStatus === 'No Access' ? (
                                      <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-300 py-0 h-4 font-semibold">ShipMate Not Activated</Badge>
                                    ) : contact.accessToShipMate === 'yes' ? (
                                      <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 py-0 h-4 font-medium">ShipMate Access</Badge>
                                    ) : null}
                                  </div>
                                )}

                                {/* Contact Channels */}
                                <div className="space-y-2 bg-slate-50/70 rounded-lg p-2.5 border border-slate-100 text-xs">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Mail className="w-3.5 h-3.5 text-[#095c7b]/80 shrink-0" />
                                      {contact.email ? (
                                        <div className="inline-flex items-center gap-1 min-w-0">
                                          {isFranchiseeRole(userProfile) ? (
                                            <span
                                              className="text-slate-800 font-semibold text-left break-all sm:break-words"
                                              title={contact.email}
                                            >
                                              {contact.email}
                                            </span>
                                          ) : (
                                            <button
                                              onClick={() => handleEmailClick(contact.email)}
                                              className="text-primary hover:underline font-semibold text-left break-all sm:break-words cursor-pointer"
                                              title={contact.email}
                                            >
                                              {contact.email}
                                            </button>
                                          )}
                                          <CopyButton
                                            textToCopy={contact.email}
                                            className="h-5 w-5 text-slate-400 hover:text-slate-700 shrink-0"
                                            iconClassName="h-3 w-3"
                                            toastTitle="Copied"
                                            toastDescription="Email copied to clipboard."
                                          />
                                        </div>
                                      ) : (
                                        <span className="text-slate-400 italic">No email</span>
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
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2">
                                      <Phone className="w-3.5 h-3.5 text-[#095c7b]/80 shrink-0" />
                                      {contact.phone ? (
                                        <span className="font-semibold text-slate-800">{contact.phone}</span>
                                      ) : (
                                        <span className="text-slate-400 italic">No phone</span>
                                      )}
                                    </div>
                                    {contact.phone && (
                                      <div className="flex items-center gap-1">
                                        <CopyButton
                                          textToCopy={contact.phone}
                                          className="h-6 w-6 text-slate-400 hover:text-slate-700 rounded-md"
                                          iconClassName="h-3 w-3"
                                          toastTitle="Copied"
                                          toastDescription="Phone number copied to clipboard."
                                        />
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-6 w-6 rounded-md text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10"
                                          onClick={() => handleInitiateCall(lead.id, contact.phone)}
                                          title="Call"
                                        >
                                          <PhoneCall className="h-3.5 w-3.5" />
                                        </Button>
                                        <MobileCallQrButton
                                          phoneNumber={contact.phone}
                                          recipientName={contact.name || lead.companyName}
                                          userProfile={userProfile}
                                          onInitiateMobileCall={() => logMobileCallInitiated(lead.id, contact.phone)}
                                          iconClassName="h-3.5 w-3.5"
                                        />
                                        {!isUserRole && !isFranchiseeRole(userProfile) && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-6 w-6 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                                            onClick={() => handleInitiateSms(contact.phone, contact.name)}
                                            title="Send SMS"
                                          >
                                            <MessageSquare className="h-3.5 w-3.5" />
                                          </Button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  {(contact as any).mobile && (contact as any).mobile !== contact.phone && (
                                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-slate-200/60">
                                      <div className="flex items-center gap-2">
                                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        <span className="text-slate-500">Mobile:</span>
                                        <span className="font-semibold text-slate-800">{(contact as any).mobile}</span>
                                      </div>
                                      <div className="flex items-center gap-1">
                                        <CopyButton
                                          textToCopy={(contact as any).mobile}
                                          className="h-6 w-6 text-slate-400 hover:text-slate-700 rounded-md"
                                          iconClassName="h-3 w-3"
                                          toastTitle="Copied"
                                          toastDescription="Mobile number copied to clipboard."
                                        />
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-6 w-6 rounded-md text-[#095c7b] hover:text-[#095c7b] hover:bg-[#095c7b]/10"
                                          onClick={() => handleInitiateCall(lead.id, (contact as any).mobile)}
                                          title="Call"
                                        >
                                          <PhoneCall className="h-3.5 w-3.5" />
                                        </Button>
                                        <MobileCallQrButton
                                          phoneNumber={(contact as any).mobile}
                                          recipientName={contact.name || lead.companyName}
                                          userProfile={userProfile}
                                          onInitiateMobileCall={() => logMobileCallInitiated(lead.id, (contact as any).mobile)}
                                          iconClassName="h-3.5 w-3.5"
                                        />
                                        {!isUserRole && !isFranchiseeRole(userProfile) && (
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-6 w-6 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                                            onClick={() => handleInitiateSms((contact as any).mobile, contact.name)}
                                            title="Send SMS"
                                          >
                                            <MessageSquare className="h-3.5 w-3.5" />
                                          </Button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="mt-3">
                                {contact.email && (
                                  <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-semibold text-slate-500 shrink-0 flex items-center gap-1 mr-1">
                                      <Key className="w-3 h-3 text-slate-400" />
                                      Portal:
                                    </span>

                                    {/* ShipMate Actions */}
                                    {contact.shipmateStatus !== 'Activated' ? (
                                      canBtn('btnGrantShipMate') && !isFranchiseeRole(userProfile) ? (
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-6 text-[11px] px-2 text-emerald-700 border-emerald-200 hover:bg-emerald-50 flex items-center gap-1 font-medium"
                                          disabled={grantingShipmateId === contact.id || checkingShipmateId === contact.id}
                                          onClick={() => handleGrantShipmateAccess(contact)}
                                          title="Grant ShipMate Access"
                                        >
                                          {grantingShipmateId === contact.id ? (
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                          ) : (
                                            <UserCheck className="h-3 w-3 text-emerald-600" />
                                          )}
                                          Grant ShipMate
                                        </Button>
                                      ) : null
                                    ) : (
                                      <Badge variant="outline" className="h-6 text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 px-2 py-0 flex items-center gap-1 font-semibold">
                                        <UserCheck className="w-3 h-3 text-emerald-600" /> ShipMate Active
                                      </Badge>
                                    )}

                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-6 text-[11px] px-2 text-blue-600 border-blue-200 hover:bg-blue-50 flex items-center gap-1 font-medium"
                                      disabled={checkingShipmateId === contact.id || grantingShipmateId === contact.id}
                                      onClick={() => handleCheckShipmateStatus(contact)}
                                      title="Check ShipMate Status"
                                    >
                                      {checkingShipmateId === contact.id ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <ShieldCheck className="h-3 w-3 text-blue-600" />
                                      )}
                                      Check Status
                                    </Button>

                                    {/* LocalMile Action */}
                                    {(!contact.localMilePlusAuthLink || !contact.securityCode) && !isCancelledInLocalMile ? (
                                      canBtn('btnGrantLocalMile') && !isFranchiseeRole(userProfile) ? (
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="h-6 text-[11px] px-2 text-sky-700 border-sky-200 hover:bg-sky-50 flex items-center gap-1 font-medium"
                                          onClick={() => {
                                            setPreselectedLocalMileContactId(contact.id);
                                            setIsLocalMileDialogOpen(true);
                                          }}
                                          title="Grant LocalMile Access"
                                        >
                                          <Star className="h-3 w-3 text-sky-600" />
                                          Grant LocalMile
                                        </Button>
                                      ) : null
                                    ) : (contact.localMilePlusAuthLink && contact.securityCode) ? (
                                      <Badge variant="outline" className="h-6 text-[10px] bg-sky-50 text-sky-700 border-sky-200 px-2 py-0 flex items-center gap-1 font-semibold">
                                        <Star className="w-3 h-3 text-sky-600" /> LocalMile Granted
                                      </Badge>
                                    ) : null}
                                  </div>
                                )}

                                {contact.localMilePlusAuthLink && contact.securityCode && (
                                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-semibold text-[#095c7b] text-[11px]">LocalMile.Plus Credentials</span>
                                      <div className="flex items-center gap-1">
                                        <span className="text-[11px] text-slate-500">Code:</span>
                                        <span className="font-mono text-[11px] bg-slate-100 px-1.5 py-0.5 rounded font-semibold">{contact.securityCode}</span>
                                        <CopyButton textToCopy={contact.securityCode} size="icon" variant="ghost" className="h-5 w-5" iconClassName="h-3 w-3" toastTitle="Copied" toastDescription="Security code copied to clipboard." />
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded border border-slate-200/70">
                                      <span className="text-[11px] font-medium text-slate-500 shrink-0">Link:</span>
                                      <a href={contact.localMilePlusAuthLink} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline truncate text-[11px] flex-1" title={contact.localMilePlusAuthLink}>{contact.localMilePlusAuthLink}</a>
                                      <CopyButton textToCopy={contact.localMilePlusAuthLink} size="icon" variant="ghost" className="h-5 w-5 shrink-0" iconClassName="h-3 w-3" toastTitle="Copied" toastDescription="Auth link copied to clipboard." />
                                    </div>
                                    <div className="flex items-center gap-2 pt-1">
                                      {!isFranchiseeRole(userProfile) && (
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="flex-1 h-7 text-[11px]"
                                          onClick={() => handleResendLocalMileEmail(contact)}
                                        >
                                          <Mail className="w-3 h-3 mr-1.5" />
                                          Resend Auth Email
                                        </Button>
                                      )}
                                      {(userProfile?.activeRole === 'admin' || isMarketingSpecialistRole(userProfile)) && (
                                        <Button
                                          variant="outline"
                                          size="sm"
                                          className="flex-1 h-7 text-[11px] text-orange-600 border-orange-200 hover:bg-orange-50 hover:text-orange-700"
                                          onClick={() => handleRecreateSecurityCode(contact)}
                                        >
                                          <RefreshCw className="w-3 h-3 mr-1.5" />
                                          Reset Code
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>

              </TabsContent>

              {userProfile?.activeRole?.toLowerCase() !== 'user' && (
                <TabsContent value="quotes" className="flex flex-col gap-6 mt-0">
                  <div className="grid grid-cols-1 2xl:grid-cols-2 gap-6">
                    <Card className="h-full">
                      <CardHeader className="pb-3 border-b">
                        <CardTitle className="flex items-center gap-2">
                          <CheckSquare className="w-5 h-5 text-muted-foreground" />
                          Agreements &amp; T&amp;C&apos;s
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-6 space-y-4">
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-muted/50 rounded-lg border gap-4">
                          <div>
                            <p className="font-semibold text-sm">LocalMile Platform T&amp;C&apos;s</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {lead.localMileTermsAcceptedAt || lead.localMileTnCAcceptedAt
                                ? `Accepted on ${safeFormatDate(lead.localMileTermsAcceptedAt || lead.localMileTnCAcceptedAt, 'PPpp')}`
                                : "Pending acceptance"}
                            </p>
                          </div>
                          <Badge variant={lead.localMileTermsAcceptedAt || lead.localMileTnCAcceptedAt ? "outline" : "secondary"} className={lead.localMileTermsAcceptedAt || lead.localMileTnCAcceptedAt ? "bg-green-100 text-green-700 border-green-200" : ""}>
                            {lead.localMileTermsAcceptedAt || lead.localMileTnCAcceptedAt ? "Accepted" : "Pending"}
                          </Badge>
                        </div>
                        {(() => {
                          const acceptedScf = scfLinks.find(s => s.status !== 'Cancelled' && (s.status === 'Accepted' || s.status === 'Signed' || !!s.acceptedAt || !!s.signedAt));
                          const scfAcceptedDate = acceptedScf?.acceptedAt || acceptedScf?.signedAt || lead.scfAcceptedAt;
                          const isScfAccepted = Boolean(scfAcceptedDate || scfLinks.some(s => s.status !== 'Cancelled' && (s.status === 'Accepted' || s.status === 'Signed')) || isScfAcceptedForLead(lead));
                          const tncAcceptedDate = lead.tncAcceptedAt || lead.termsAcceptedAt || lead.emailTermsAcceptedAt || scfAcceptedDate;
                          const isTncAccepted = Boolean(tncAcceptedDate || isScfAccepted);

                          return (
                            <>
                              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-muted/50 rounded-lg border gap-4">
                                <div>
                                  <p className="font-semibold text-sm">Service Commencement Form (SCF) T&amp;C&apos;s</p>
                                  <p className="text-xs text-muted-foreground mt-0.5">
                                    {isScfAccepted
                                      ? scfAcceptedDate
                                        ? `Accepted on ${safeFormatDate(scfAcceptedDate, 'PPpp')}`
                                        : "Accepted via SCF"
                                      : "Pending acceptance via SCF"}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Badge variant={isScfAccepted ? "outline" : "secondary"} className={isScfAccepted ? "bg-green-100 text-green-700 border-green-200" : ""}>
                                    {isScfAccepted ? "Accepted" : "Pending"}
                                  </Badge>
                                  {!isScfAccepted && !isFranchiseeRole(userProfile) && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => {
                                        setManualScfTargetId(undefined);
                                        setIsManualScfUploadOpen(true);
                                      }}
                                      className="h-7 text-xs border-[#095c7b] text-[#095c7b] hover:bg-slate-50"
                                    >
                                      <Upload className="h-3 w-3 mr-1" /> Upload Manual SCF
                                    </Button>
                                  )}
                                </div>
                              </div>
                              {(canUseMultisiteEmail || isTncAccepted || Boolean(lead.tncSentAt)) && (
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 bg-muted/50 rounded-lg border gap-4">
                                  <div>
                                    <p className="font-semibold text-sm">Terms &amp; Conditions (Email T&amp;C&apos;s)</p>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                      {isTncAccepted
                                        ? tncAcceptedDate
                                          ? `Accepted on ${safeFormatDate(tncAcceptedDate, 'PPpp')}${lead.tncAcceptedByEmail ? ` (${lead.tncAcceptedByEmail})` : ''}`
                                          : "Accepted via SCF"
                                        : lead.tncSentAt
                                          ? `Sent on ${safeFormatDate(lead.tncSentAt, 'PPpp')}${lead.tncSentTo ? ` to ${lead.tncSentTo}` : ''} • Pending acceptance`
                                          : "Pending acceptance via Email"}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={isTncAccepted ? "outline" : "secondary"}
                                      className={isTncAccepted ? "bg-green-100 text-green-700 border-green-200" : ""}
                                    >
                                      {isTncAccepted ? "Accepted" : "Pending"}
                                    </Badge>
                                    {canUseMultisiteEmail && !isFranchiseeRole(userProfile) && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => setIsMultisiteEmailDialogOpen(true)}
                                        className="h-7 text-xs border-[#095c7b] text-[#095c7b] hover:bg-slate-50"
                                      >
                                        <Mail className="h-3 w-3 mr-1" /> Send Email
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </CardContent>
                    </Card>
                    {scfLinks.length > 0 && (
                      <Card className="h-full">
                        <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
                          <CardTitle className="flex items-center gap-2">
                            <Briefcase className="w-5 h-5 text-muted-foreground" />
                            Service Commencement Forms
                          </CardTitle>
                          {!isFranchiseeRole(userProfile) && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setManualScfTargetId(undefined);
                                setIsManualScfUploadOpen(true);
                              }}
                              className="h-8 text-xs border-[#095c7b] text-[#095c7b] hover:bg-slate-50"
                            >
                              <Upload className="h-3.5 w-3.5 mr-1.5" /> Upload Manual SCF
                            </Button>
                          )}
                        </CardHeader>
                        <CardContent className="pt-6">
                          <div className="space-y-4">
                            {scfLinks.map(scf => (
                              <div key={scf.id} className="flex flex-wrap items-center justify-between p-4 bg-muted/50 rounded-lg border gap-4">
                                <div className="flex flex-col gap-1.5 flex-1 min-w-[220px]">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-sm">SCF Generated</span>
                                    <span className={`text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wide font-medium ${scf.status === 'Accepted' ? 'bg-green-100 text-green-700' : (scf.status === 'Cancelled' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700')}`}>
                                      {scf.status}
                                    </span>
                                  </div>
                                  <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <span className="flex items-center gap-1">
                                      <CalendarIcon className="h-3 w-3 shrink-0" />
                                      <span>Created: {formatDate(scf.createdAt)}</span>
                                    </span>
                                    {scf.updatedAt && (
                                      <span className="flex items-center gap-1">
                                        <Clock className="h-3 w-3 shrink-0" />
                                        <span>Updated: {formatDate(scf.updatedAt)}</span>
                                      </span>
                                    )}
                                    {scf.status === 'Cancelled' && scf.cancelledAt && (
                                      <span className="flex items-center gap-1 text-red-600 font-medium">
                                        <span>Cancelled: {formatDate(scf.cancelledAt)}</span>
                                      </span>
                                    )}
                                    {(scf.createdBy || scf.createdByName || scf.createdByEmail) && (
                                      <span className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                                        <User className="h-3 w-3 shrink-0" />
                                        <span>Created by: {scf.createdBy || scf.createdByName || scf.createdByEmail}</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
                                  <Button variant="outline" size="sm" asChild className="flex-1 bg-white hover:bg-slate-50 text-[#095c7b] border-[#095c7b]">
                                    <a href={`/scf/${scf.id}`} target="_blank" rel="noopener noreferrer">
                                      <LinkIcon className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">View Form</span>
                                    </a>
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                      if (scf.uploadedPdfUrl) {
                                        window.open(scf.uploadedPdfUrl, '_blank');
                                      } else {
                                        window.open(`/scf/${scf.id}?download=true`, '_blank');
                                      }
                                    }}
                                    className="flex-1 bg-white hover:bg-slate-50"
                                  >
                                    <Download className="h-4 w-4 mr-2 shrink-0 text-slate-600" /> <span className="truncate">Download PDF</span>
                                  </Button>
                                  <Button variant="outline" size="sm" onClick={() => handleCopy(`${window.location.origin}/scf/${scf.id}`, 'SCF Link')} className="flex-1">
                                    <Clipboard className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Copy Link</span>
                                  </Button>
                                  {scf.status !== 'Cancelled' && !isFranchiseeRole(userProfile) && (
                                    <Button variant="outline" size="sm" onClick={() => { setResendScfId(scf.id); setServiceSelectionMode('Resend SCF'); setIsServiceSelectionOpen(true); }} className="flex-1">
                                      <Mail className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Resend Email</span>
                                    </Button>
                                  )}
                                  {isAdminUser && (
                                    <div className="relative flex-1 min-w-[120px]">
                                      <input
                                        type="file"
                                        accept="application/pdf"
                                        id={`scf-pdf-upload-${scf.id}`}
                                        className="hidden"
                                        onChange={(e) => handleAdminUploadScfPdf(scf.id, e)}
                                      />
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        asChild
                                        disabled={uploadingScfId === scf.id}
                                        className="w-full bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700 cursor-pointer"
                                      >
                                        <label htmlFor={`scf-pdf-upload-${scf.id}`} className="flex items-center justify-center w-full h-full cursor-pointer">
                                          {uploadingScfId === scf.id ? (
                                            <Loader2 className="h-4 w-4 mr-2 animate-spin shrink-0" />
                                          ) : (
                                            <Upload className="h-4 w-4 mr-2 shrink-0 text-slate-600" />
                                          )}
                                          <span className="truncate">{scf.uploadedPdfUrl ? 'Replace PDF' : 'Upload PDF'}</span>
                                        </label>
                                      </Button>
                                    </div>
                                  )}
                                  {canReprocessNetSuite1900 && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() => {
                                        setReprocess1900InitialScf(scf);
                                        setIsReprocess1900Open(true);
                                      }}
                                      className="flex-1 bg-sky-50/70 hover:bg-sky-100/80 text-[#095c7b] border-[#095c7b]/30 font-medium"
                                    >
                                      <RefreshCw className="h-4 w-4 mr-2 shrink-0 text-[#095c7b]" /> <span className="truncate">Reprocess API 1900</span>
                                    </Button>
                                  )}
                                  {scf.status === 'Pending' && !isFranchiseeRole(userProfile) && (
                                    <>
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setManualScfTargetId(scf.id);
                                          setIsManualScfUploadOpen(true);
                                        }}
                                        className="flex-1 bg-blue-50/60 hover:bg-blue-100/60 text-[#095c7b] border-[#095c7b]/40 font-medium"
                                      >
                                        <Upload className="h-4 w-4 mr-2 shrink-0 text-[#095c7b]" /> <span className="truncate">Upload Signed SCF</span>
                                      </Button>
                                      <Button variant="outline" size="sm" onClick={() => { requireLeadType(() => checkPrimary(async () => { await ensureFranchiseeIdField(); setResendScfId(scf.id); setServiceSelectionMode('Quote'); setIsServiceSelectionOpen(true); })); }} className="flex-1">
                                        <Edit className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Redo Quote</span>
                                      </Button>
                                      <Button variant="outline" size="sm" onClick={() => handleCancelScf(scf.id)} className="flex-1 text-destructive hover:bg-destructive/10 border-destructive/30">
                                        <XCircle className="h-4 w-4 mr-2 shrink-0" /> <span className="truncate">Cancel Quote</span>
                                      </Button>
                                    </>
                                  )}
                                </div>
                                {scf.uploadedPdfUrl && (
                                  <div className="w-full mt-2 pt-2 border-t flex items-center justify-between text-xs text-slate-600 bg-blue-50/50 p-2.5 rounded-md border border-blue-100">
                                    <div className="flex items-center gap-1.5 truncate">
                                      <FileText className="h-4 w-4 text-blue-600 shrink-0" />
                                      <span className="font-semibold text-blue-900 truncate">Linked PDF: {scf.uploadedPdfName || 'SCF_Document.pdf'}</span>
                                      {scf.uploadedPdfBy && <span className="text-[11px] text-slate-500 hidden sm:inline">(Uploaded by {scf.uploadedPdfBy})</span>}
                                    </div>
                                    <a href={scf.uploadedPdfUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline flex items-center gap-1 shrink-0 font-medium ml-2">
                                      View PDF <ExternalLink className="h-3 w-3" />
                                    </a>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </CardContent>
                      </Card>
                    )}
                    {Array.isArray((lead as any).serviceHistory) && (lead as any).serviceHistory.length > 0 && (
                      <Card className="h-full col-span-1 2xl:col-span-2">
                        <CardHeader className="pb-3 border-b">
                          <CardTitle className="flex items-center gap-2 text-lg font-bold">
                            <History className="w-5 h-5 text-primary" />
                            Historical Service &amp; Rate Revisions
                          </CardTitle>
                          <CardDescription className="text-xs">
                            Previous service packages, rates, and pickup frequencies before quote/resell updates
                          </CardDescription>
                        </CardHeader>
                        <CardContent className="pt-6 space-y-4">
                          {(lead as any).serviceHistory.map((hist: any, index: number) => (
                            <div key={index} className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3">
                              <div className="flex flex-wrap items-center justify-between text-xs text-slate-600 dark:text-slate-400 gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-200">
                                  Revision {(lead as any).serviceHistory.length - index}
                                </span>
                                <span className="flex items-center gap-1">
                                  <CalendarIcon className="h-3.5 w-3.5 text-primary" />
                                  Replaced: {safeFormatDate(hist.replacedAt || hist.effectiveDate, 'PPpp')}
                                </span>
                                {hist.replacedBy && (
                                  <span className="flex items-center gap-1">
                                    <User className="h-3.5 w-3.5 text-primary" />
                                    By: {hist.replacedBy}
                                  </span>
                                )}
                              </div>
                              {Array.isArray(hist.services) && hist.services.length > 0 && (
                                <div className="overflow-x-auto">
                                  <table className="w-full text-xs text-left">
                                    <thead>
                                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 font-semibold">
                                        <th className="p-2">Service</th>
                                        <th className="p-2">Frequency</th>
                                        <th className="p-2 text-right">Rate</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {hist.services.map((s: any, sIdx: number) => (
                                        <tr key={sIdx} className="border-b border-slate-100 dark:border-slate-800/50">
                                          <td className="p-2 font-medium">{s.name || s.service || 'Service'}</td>
                                          <td className="p-2">{Array.isArray(s.frequency) ? s.frequency.join(', ') : (s.frequency || s.freq || 'N/A')}</td>
                                          <td className="p-2 text-right font-semibold">${Number(s.rate || s.price || 0).toFixed(2)}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          ))}
                        </CardContent>
                      </Card>
                    )}
                    {!isLpoEntity(lead) && (hasAmpoService || (scfLinks || []).some(s => s.status !== 'Cancelled' && checkHasAmpo(s))) && (
                      <Card className={cn("border-2 h-full flex flex-col", lead.sofDetails?.signatureDataUrl ? "border-green-200 bg-green-50/5" : "border-amber-200 bg-amber-50/5")}>
                        <CardHeader className="pb-3 border-b flex flex-row items-center justify-between">
                          <div>
                            <CardTitle className="flex items-center gap-2 text-lg font-bold">
                              <FileText className="w-5 h-5 text-primary" />
                              Australia Post Standing Order Form (SOF)
                            </CardTitle>
                            <CardDescription className="text-xs">
                              Required for delivery of Signature on Delivery Mail (R9B)
                            </CardDescription>
                          </div>
                          {lead.sofDetails?.signatureDataUrl && (
                            <Badge variant="outline" className={cn("flex items-center gap-1", lead.sofDetails?.isManualUpload ? "bg-emerald-100 border-emerald-200 text-emerald-800" : "bg-green-100 border-green-200 text-green-800")}>
                              <Check className="w-3 h-3" /> {lead.sofDetails?.isManualUpload ? "Manually Uploaded & Authorized" : "Signed & Authorized"}
                            </Badge>
                          )}
                        </CardHeader>
                        <CardContent className="pt-6 space-y-4 flex-1 flex flex-col justify-center">
                          <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-muted/30 rounded-lg border">
                            <div className="space-y-1 flex-1 min-w-[200px]">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold">
                                  {lead.sofDetails?.isManualUpload ? "Physical / Uploaded Standing Order Form" : "Digital Standing Order Form"}
                                </p>
                                {lead.sofDetails?.isManualUpload && (
                                  <Badge variant="secondary" className="text-[10px] font-medium bg-sky-100 text-sky-800 border-sky-200">
                                    Manual Upload
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground break-words">
                                {lead.sofDetails?.signatureDataUrl
                                  ? lead.sofDetails.isManualUpload
                                    ? `Signed on ${lead.sofDetails.date} by ${lead.sofDetails.position}${lead.sofDetails.signerName ? ` (${lead.sofDetails.signerName})` : ''}. Manually uploaded on ${lead.sofDetails.uploadedAt ? format(new Date(lead.sofDetails.uploadedAt), 'dd/MM/yyyy') : lead.sofDetails.date} by ${lead.sofDetails.uploadedBy || 'Account Manager'}.`
                                    : `Digitally signed by ${lead.sofDetails.position} on ${lead.sofDetails.date}`
                                  : "Pending signature. Internal reps can sign below, upload a physical copy, or send the public link."}
                              </p>
                              {lead.sofDetails?.notes && (
                                <p className="text-[11px] text-slate-500 italic mt-0.5">
                                  Note: &ldquo;{lead.sofDetails.notes}&rdquo;
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {lead.sofDetails?.uploadedPdfUrl && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => window.open(lead.sofDetails!.uploadedPdfUrl, '_blank')}
                                  className="font-semibold shadow-2xs text-xs h-9 border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/5"
                                >
                                  <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                                  View Uploaded PDF
                                </Button>
                              )}
                              <Button
                                onClick={() => setIsSofDialogOpen(true)}
                                className={cn("font-semibold shadow-2xs transition-all text-xs h-9", lead.sofDetails?.signatureDataUrl ? "bg-[#095c7b] hover:bg-[#095c7b]/90 text-white" : "bg-amber-500 hover:bg-amber-600 text-white")}
                              >
                                <FileText className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                                <span className="truncate">{lead.sofDetails?.signatureDataUrl ? "View / Export Signed SOF" : "Open & Sign SOF"}</span>
                              </Button>
                              {!isFranchiseeRole(userProfile) && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setIsManualSofUploadOpen(true)}
                                  className="font-semibold text-xs h-9 border-sky-300 text-[#095c7b] hover:bg-sky-50 shadow-2xs"
                                >
                                  <Upload className="w-3.5 h-3.5 mr-1.5 shrink-0 text-[#095c7b]" />
                                  <span>{lead.sofDetails?.isManualUpload ? "Re-upload SOF" : "Upload Manual SOF"}</span>
                                </Button>
                              )}
                            </div>
                          </div>

                          {/* Public SOF Link Copy Row */}
                          {(() => {
                            const hasPostal = !!(lead.postalAddress?.street || lead.postalAddress?.address1 || lead.postalAddress?.city || lead.postalAddress?.zip);
                            const hasAmStreet = checkHasAmStreet(lead) || (scfLinks || []).some(s => s.status !== 'Cancelled' && checkHasAmStreet(s));
                            const hasStreet = checkHasStreetAddress(lead);
                            const hasSofAddress = hasPostal || (hasAmStreet && hasStreet);
                            if (!hasSofAddress) {
                              return (
                                <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 rounded-lg text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                                  <span>
                                    {hasAmStreet
                                      ? "Standing Order Form requires a Street / Premises or Postal / PO Box address to be generated."
                                      : "Standing Order Form requires a Postal / PO Box address to be generated."}
                                  </span>
                                </div>
                              );
                            }
                            const pubSofUrl = lead.sofLink || (lead.id ? `${window.location.origin}/sof/${encryptLeadId(lead.id)}` : '');
                            return (
                              <div className="space-y-1 pt-1">
                                <div className="flex justify-between items-center text-xs font-semibold text-slate-700">
                                  <span>Public SOF Signing Link</span>
                                  <code className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded font-mono">
                                    {'{{Lead.StandingOrderFormLink}}'}
                                  </code>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Input readOnly value={pubSofUrl} className="h-8 text-xs bg-white border-slate-200" />
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 shrink-0 text-xs"
                                    onClick={() => {
                                      navigator.clipboard.writeText(pubSofUrl);
                                      toast({ title: 'Copied', description: 'Public SOF signing link copied to clipboard.' });
                                    }}
                                  >
                                    Copy Link
                                  </Button>
                                </div>
                              </div>
                            );
                          })()}
                        </CardContent>
                      </Card>
                    )}
                  </div>
                  {(() => {
                    const hasLiveServices = Array.isArray(lead.services) && lead.services.length > 0;
                    const scheduledChange = (lead as any).scheduledServiceChange;
                    const hasScheduledServices = scheduledChange && Array.isArray(scheduledChange.services) && scheduledChange.services.length > 0;

                    const acceptedScf = (scfLinks || []).find(s =>
                      s.status !== 'Cancelled' &&
                      (s.status === 'Accepted' || s.status === 'Signed' || !!s.acceptedAt) &&
                      Array.isArray(s.services) && s.services.length > 0
                    );

                    const pendingScf = (scfLinks || []).find(s =>
                      s.status === 'Pending' &&
                      Array.isArray(s.services) && s.services.length > 0
                    );

                    let displayServices: any[] = [];
                    let displayType: 'live' | 'scheduled' | 'accepted_scf' | 'pending_scf' | 'none' = 'none';
                    let effectiveDate: string | undefined = undefined;
                    let targetScfId: string | undefined = undefined;

                    if (hasLiveServices && lead.services) {
                      displayServices = lead.services;
                      displayType = 'live';
                    } else if (hasScheduledServices) {
                      displayServices = scheduledChange.services;
                      displayType = 'scheduled';
                      effectiveDate = scheduledChange.effectiveDate;
                      targetScfId = scheduledChange.scfId;
                    } else if (acceptedScf) {
                      displayServices = acceptedScf.services;
                      displayType = 'accepted_scf';
                      effectiveDate = acceptedScf.effectiveDate || acceptedScf.startDate || acceptedScf.acceptedAt;
                      targetScfId = acceptedScf.id;
                    } else if (pendingScf) {
                      displayServices = pendingScf.services;
                      displayType = 'pending_scf';
                      effectiveDate = pendingScf.startDate;
                      targetScfId = pendingScf.id;
                    }

                    if (isLpoLeadProcess && Array.isArray(displayServices)) {
                      displayServices = displayServices.map((s: any) => {
                        const sName = String(s?.name || s?.service || '').trim();
                        if (sName.toLowerCase() === 'additional mail bag') {
                          return { ...s, name: 'Additional LPO Bag' };
                        }
                        return s;
                      });
                    }

                    displayServices = deduplicateCompanyServices(displayServices, serviceCatalog);

                    return (
                      <Card>
                        <CardHeader className="pb-3 border-b flex flex-row items-center justify-between space-y-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Briefcase className="w-5 h-5 text-muted-foreground" />
                            <CardTitle className="text-base font-bold">Selected Services</CardTitle>
                            {displayType === 'live' && (
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold text-[11px] flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                Live Active
                              </Badge>
                            )}
                            {displayType === 'scheduled' && (
                              <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 font-bold text-[11px] flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-amber-600" />
                                Commences {safeFormatDate(effectiveDate, 'MMM d, yyyy')}
                              </Badge>
                            )}
                            {displayType === 'accepted_scf' && (
                              <Badge variant="outline" className="bg-emerald-100 text-emerald-800 border-emerald-300 font-bold text-[11px] flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                Quote Accepted
                              </Badge>
                            )}
                            {displayType === 'pending_scf' && (
                              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 font-semibold text-[11px] flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-blue-600" />
                                Quote Pending
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {targetScfId && (
                              <Button
                                variant="outline"
                                size="sm"
                                asChild
                                className="text-xs h-8 bg-white hover:bg-slate-50 text-[#095c7b] border-[#095c7b]/30 font-medium"
                              >
                                <a href={`/scf/${targetScfId}`} target="_blank" rel="noopener noreferrer">
                                  {displayType === 'pending_scf' ? 'View Quote Form' : 'View SCF Agreement'} <ExternalLink className="h-3 w-3 ml-1" />
                                </a>
                              </Button>
                            )}
                            {(userProfile?.activeRole === 'admin' || userProfile?.activeRole?.toLowerCase() === 'admin' || isSuperAdmin || isMarketingSpecialistRole(userProfile) || canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid)) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setIsManageServicesOpen(true)}
                                className="text-xs h-8 border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/5 font-semibold"
                              >
                                Configure Services
                              </Button>
                            )}
                          </div>
                        </CardHeader>
                        <CardContent className="pt-6">
                          {displayType === 'scheduled' && (
                            <div className="mb-4 p-3.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                              <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                                <span>These services have been <strong>accepted by the customer</strong> and are scheduled to commence on <strong>{safeFormatDate(effectiveDate, 'MMM d, yyyy')}</strong>.</span>
                              </div>
                              {!isCompanyProfile && !isFranchiseeRole(userProfile) && (
                                <span className="font-semibold text-amber-800 bg-amber-200/70 px-2 py-0.5 rounded text-[11px] shrink-0">
                                  Proceed via Sale Deals &gt; Signup
                                </span>
                              )}
                            </div>
                          )}
                          {displayType === 'accepted_scf' && (
                            <div className="mb-4 p-3.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>These quote services were <strong>accepted online by the customer</strong>{acceptedScf?.acceptedAt ? ` on ${safeFormatDate(acceptedScf.acceptedAt, 'MMM d, yyyy')}` : ''}.</span>
                              </div>
                              {!isCompanyProfile && !isFranchiseeRole(userProfile) && (
                                <span className="font-semibold text-emerald-800 bg-emerald-200/70 px-2 py-0.5 rounded text-[11px] shrink-0">
                                  Ready for Sale Deals &gt; Signup
                                </span>
                              )}
                            </div>
                          )}
                          {displayType === 'pending_scf' && (
                            <div className="mb-4 p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg flex items-center gap-2 text-xs text-blue-900 dark:text-blue-200">
                              <AlertCircle className="w-4 h-4 text-blue-600 shrink-0" />
                              <span>These services were quoted to the customer and are awaiting customer review &amp; acceptance via the SCF link.</span>
                            </div>
                          )}
                          {displayType === 'live' && hasScheduledServices && (
                            <div className="mb-4 p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
                              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                              <span>A future service schedule change is accepted and scheduled to commence on <strong>{safeFormatDate(scheduledChange.effectiveDate, 'MMM d, yyyy')}</strong> (see details below).</span>
                            </div>
                          )}

                          {displayServices.length === 0 ? (
                            <div className="text-center py-6 text-sm text-slate-400 italic">
                              {(userProfile?.activeRole === 'admin' || userProfile?.activeRole?.toLowerCase() === 'admin')
                                ? 'No services configured for this lead. Click "Configure Services" to add.'
                                : 'No services configured for this lead.'}
                            </div>
                          ) : (
                            <div className="rounded-md border">
                              <Table>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead>Service Name</TableHead>
                                    <TableHead>Frequency</TableHead>
                                    <TableHead>Rate</TableHead>
                                    <TableHead>Start Date</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {displayServices.map((svc: any, idx: number) => {
                                    const name = svc.name || svc.service || 'Unnamed Service';
                                    const freq = Array.isArray(svc.frequency)
                                      ? (svc.frequency.length === 5 ? 'Daily' : svc.frequency.join(', '))
                                      : (svc.frequency || svc.freq || 'Daily');
                                    const rate = (svc.rate !== undefined && svc.rate !== null && svc.rate !== '')
                                      ? `$${Number(svc.rate).toFixed(2)}`
                                      : (svc.price ? `$${Number(svc.price).toFixed(2)}` : '-');
                                    const startDateStr = svc.startDate
                                      ? safeFormatDate(svc.startDate, 'MMM d, yyyy')
                                      : (svc.trialStartDate && svc.trialEndDate
                                        ? `Trial: ${safeFormatDate(svc.trialStartDate, 'MMM d')} - ${safeFormatDate(svc.trialEndDate, 'MMM d, yyyy')}`
                                        : (effectiveDate ? safeFormatDate(effectiveDate, 'MMM d, yyyy') : '-'));
                                    return (
                                      <TableRow key={idx} className={idx % 2 === 0 ? "bg-slate-50/80" : "bg-white"}>
                                        <TableCell className="font-medium min-w-[200px]">
                                          <div className="flex items-center justify-between gap-1.5">
                                            <span className="font-semibold text-slate-800">{name}</span>
                                            {displayType === 'live' && !isFranchiseeUser && (
                                              <Popover
                                                open={editingServiceDescIdx === idx}
                                                onOpenChange={(open) => {
                                                  if (open) {
                                                    setEditingServiceDescIdx(idx);
                                                    setEditingServiceDescValue(svc.description || svc.details || '');
                                                  } else {
                                                    setEditingServiceDescIdx(null);
                                                  }
                                                }}
                                              >
                                                <PopoverTrigger asChild>
                                                  <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-6 w-6 p-0 text-slate-400 hover:text-[#095c7b] hover:bg-slate-100 rounded-md"
                                                    title="Edit service description / details"
                                                  >
                                                    <Pencil className="h-3 w-3" />
                                                  </Button>
                                                </PopoverTrigger>
                                                <PopoverContent className="w-80 p-3 space-y-2.5 bg-white rounded-xl shadow-lg border border-slate-200" align="start">
                                                  <div className="space-y-1">
                                                    <h4 className="text-xs font-bold text-slate-800">Service Description / Details</h4>
                                                    <p className="text-[11px] text-slate-500">
                                                      Optional details or operational notes for <strong>{name}</strong> on this {isCompanyProfile ? 'company' : 'lead'}.
                                                    </p>
                                                  </div>
                                                  <Textarea
                                                    value={editingServiceDescValue}
                                                    onChange={(e) => setEditingServiceDescValue(e.target.value)}
                                                    placeholder="e.g. Pickup from Level 2 reception, dock access code..."
                                                    className="text-xs min-h-[70px] resize-none"
                                                  />
                                                  <div className="flex items-center justify-end gap-1.5 pt-1">
                                                    <Button
                                                      type="button"
                                                      variant="ghost"
                                                      size="sm"
                                                      onClick={() => setEditingServiceDescIdx(null)}
                                                      className="h-7 text-xs text-slate-500"
                                                    >
                                                      Cancel
                                                    </Button>
                                                    <Button
                                                      type="button"
                                                      size="sm"
                                                      disabled={savingServiceDesc}
                                                      onClick={() => handleSaveServiceDescription(idx, svc)}
                                                      className="h-7 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
                                                    >
                                                      {savingServiceDesc ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                                                      Save Details
                                                    </Button>
                                                  </div>
                                                </PopoverContent>
                                              </Popover>
                                            )}
                                          </div>
                                          {(svc.description || svc.details) ? (
                                            <div className="text-[11px] text-slate-500 font-normal mt-0.5 line-clamp-2">
                                              {svc.description || svc.details}
                                            </div>
                                          ) : (
                                            <div className="text-[10px] text-slate-400 italic mt-0.5">No description set</div>
                                          )}
                                        </TableCell>
                                        <TableCell>{freq}</TableCell>
                                        <TableCell className="font-semibold text-slate-900 dark:text-slate-100">{rate}</TableCell>
                                        <TableCell className="text-muted-foreground">{startDateStr}</TableCell>
                                      </TableRow>
                                    );
                                  })}
                                </TableBody>
                              </Table>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })()}

                  {/* Pricing Notes */}
                  <Card className="border border-border/80 shadow-xs">
                    <CardHeader className="pb-3 border-b flex flex-row items-center justify-between space-y-0">
                      <div className="space-y-1">
                        <CardTitle className="flex items-center gap-2 text-base font-bold">
                          <FileText className="w-5 h-5 text-primary" />
                          Pricing Notes
                        </CardTitle>
                        <CardDescription className="text-xs">
                          Special pricing agreements, custom courier rate exceptions, volume tiers, fee waivers, or agreed terms.
                        </CardDescription>
                      </div>
                      {!isEditingPricingNotes && !isFranchiseeUser && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setPricingNotesInput(lead.pricingNotes || '');
                            setIsEditingPricingNotes(true);
                          }}
                          className="text-xs h-8 border-[#095c7b] text-[#095c7b] hover:bg-[#095c7b]/5 font-semibold"
                        >
                          <Pencil className="w-3.5 h-3.5 mr-1.5" />
                          {lead.pricingNotes ? 'Edit Notes' : 'Add Notes'}
                        </Button>
                      )}
                    </CardHeader>
                    <CardContent className="pt-6">
                      {isEditingPricingNotes ? (
                        <div className="space-y-4">
                          <Textarea
                            value={pricingNotesInput}
                            onChange={(e) => setPricingNotesInput(e.target.value)}
                            placeholder="Enter pricing notes, discount agreements, custom parcel margins, billing conditions, or rate exceptions..."
                            rows={4}
                            className="text-sm font-sans resize-y min-h-[110px]"
                          />
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-xs text-muted-foreground">
                              {pricingNotesInput.length} character{pricingNotesInput.length === 1 ? '' : 's'}
                            </span>
                            <div className="flex items-center gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setPricingNotesInput(lead.pricingNotes || '');
                                  setIsEditingPricingNotes(false);
                                }}
                                disabled={isSavingPricingNotes}
                                className="text-xs h-8"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="text-xs h-8 bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold"
                                onClick={handleSavePricingNotes}
                                disabled={isSavingPricingNotes}
                              >
                                {isSavingPricingNotes ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                                    Saving...
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-3.5 h-3.5 mr-1.5" />
                                    Save Pricing Notes
                                  </>
                                )}
                              </Button>
                            </div>
                          </div>
                        </div>
                      ) : lead.pricingNotes ? (
                        <div className="rounded-lg border bg-muted/30 p-4">
                          <p className="text-sm whitespace-pre-wrap text-slate-800 dark:text-slate-200 leading-relaxed font-sans">
                            {lead.pricingNotes}
                          </p>
                        </div>
                      ) : (
                        <div className="text-center py-6 text-sm text-slate-400 italic">
                          No pricing notes recorded for this {isCompanyProfile ? 'company' : 'lead'}. Click &quot;Add Notes&quot; to add.
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Customer Run Schedule Card for Signed Customers / Company Profile */}
                  {(isCompanyProfile || isSignedCustomer(lead)) && (
                    <CustomerRunScheduleCard
                      customer={{ ...lead, isCompany: isCompanyProfile || lead.isCompany }}
                      onScheduleUpdated={(updates) =>
                        setLead((prev: any) => (prev ? { ...prev, ...updates } : prev))
                      }
                    />
                  )}

                  {/* Scheduled Future Services (Accepted) - Only shown as a standalone card when lead already has live active services */}
                  {Boolean(Array.isArray(lead.services) && lead.services.length > 0 && (lead as any).scheduledServiceChange?.services?.length) && (
                    <Card className="border-2 border-amber-200 bg-amber-50/20 dark:bg-amber-950/10">
                      <CardHeader className="pb-3 border-b flex flex-row items-center justify-between space-y-0">
                        <div>
                          <CardTitle className="flex items-center gap-2 text-amber-900 dark:text-amber-300">
                            <Clock className="w-5 h-5 text-amber-600" />
                            Scheduled Future Services (Accepted)
                          </CardTitle>
                          <CardDescription className="text-xs text-amber-700 dark:text-amber-400">
                            Services &amp; rates accepted by customer, scheduled to commence on {safeFormatDate((lead as any).scheduledServiceChange.effectiveDate, 'MMM d, yyyy')}
                          </CardDescription>
                        </div>
                        <Badge variant="outline" className="bg-amber-100 text-amber-800 border-amber-300 font-bold">
                          Commences {safeFormatDate((lead as any).scheduledServiceChange.effectiveDate, 'MMM d, yyyy')}
                        </Badge>
                      </CardHeader>
                      <CardContent className="pt-6">
                        <div className="rounded-md border bg-white dark:bg-slate-900">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Service Name</TableHead>
                                <TableHead>Frequency</TableHead>
                                <TableHead>Quoted Rate</TableHead>
                                <TableHead>Effective Date</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {(lead as any).scheduledServiceChange.services.map((svc: any, idx: number) => (
                                <TableRow key={idx}>
                                  <TableCell className="font-medium">{svc.name || svc.service}</TableCell>
                                  <TableCell>
                                    {Array.isArray(svc.frequency)
                                      ? (svc.frequency.length === 5 ? 'Daily' : svc.frequency.join(', '))
                                      : (svc.frequency || svc.freq || 'N/A')}
                                  </TableCell>
                                  <TableCell className="font-semibold text-amber-900 dark:text-amber-300">
                                    {svc.rate || svc.price ? `$${Number(svc.rate || svc.price).toFixed(2)}` : '-'}
                                  </TableCell>
                                  <TableCell className="font-medium text-amber-700">
                                    {safeFormatDate((lead as any).scheduledServiceChange.effectiveDate, 'MMM d, yyyy')}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {/* Pending Resell Quote Services (Awaiting Acceptance) */}
                  {(() => {
                    const hasLive = Array.isArray(lead.services) && lead.services.length > 0;
                    const hasScheduled = Boolean((lead as any).scheduledServiceChange?.services?.length);
                    // If the lead has neither live services nor scheduled services, the pending quote is already rendered in the primary Selected Services card above
                    if (!hasLive && !hasScheduled) return null;

                    const pendingScf = scfLinks.find(s => s.status === 'Pending');
                    if (!pendingScf || !Array.isArray(pendingScf.services) || pendingScf.services.length === 0) return null;
                    return (
                      <Card className="border border-blue-200 bg-blue-50/20 dark:bg-blue-950/10">
                        <CardHeader className="pb-3 border-b flex flex-row items-center justify-between space-y-0">
                          <div>
                            <CardTitle className="flex items-center gap-2 text-blue-900 dark:text-blue-300">
                              <Sparkles className="w-5 h-5 text-blue-600" />
                              Pending Resell Quote Services (Awaiting Sign-off)
                            </CardTitle>
                            <CardDescription className="text-xs text-blue-700 dark:text-blue-400">
                              Proposed service package sent to customer, pending SCF agreement acceptance
                            </CardDescription>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="bg-blue-100 text-blue-800 border-blue-300 font-bold">
                              Pending Acceptance
                            </Badge>
                            <Button variant="outline" size="sm" asChild className="h-7 text-xs bg-white hover:bg-slate-50 text-blue-700 border-blue-300">
                              <a href={`/scf/${pendingScf.id}`} target="_blank" rel="noopener noreferrer">
                                View Form <ExternalLink className="h-3 w-3 ml-1" />
                              </a>
                            </Button>
                          </div>
                        </CardHeader>
                        <CardContent className="pt-6 space-y-3">
                          <div className="rounded-md border bg-white dark:bg-slate-900">
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead>Proposed Service</TableHead>
                                  <TableHead>Proposed Frequency</TableHead>
                                  <TableHead>Quoted Rate</TableHead>
                                  <TableHead>Target Start Date</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {pendingScf.services.map((svc: any, idx: number) => (
                                  <TableRow key={idx}>
                                    <TableCell className="font-medium">
                                      <div>{svc.name || svc.service}</div>
                                      {(svc.description || svc.details) && (
                                        <div className="text-[11px] text-slate-500 font-normal mt-0.5 line-clamp-2">
                                          {svc.description || svc.details}
                                        </div>
                                      )}
                                    </TableCell>
                                    <TableCell>
                                      {Array.isArray(svc.frequency)
                                        ? (svc.frequency.length === 5 ? 'Daily' : svc.frequency.join(', '))
                                        : (svc.frequency || svc.freq || 'N/A')}
                                    </TableCell>
                                    <TableCell className="font-semibold text-blue-900 dark:text-blue-300">
                                      {svc.rate || svc.price ? `$${Number(svc.rate || svc.price).toFixed(2)}` : '-'}
                                    </TableCell>
                                    <TableCell className="font-medium text-slate-600">
                                      {pendingScf.startDate ? safeFormatDate(pendingScf.startDate, 'MMM d, yyyy') : '-'}
                                    </TableCell>
                                  </TableRow>
                                ))}
                              </TableBody>
                            </Table>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })()}

                  <LeadProducts lead={lead} onSendQuote={() => {
                    if (!isCompanyProfile && isScfAcceptedForLead(lead)) {
                      setIsAcceptedQuoteWarningOpen(true);
                      return;
                    }
                    setServiceSelectionMode(isCompanyProfile ? 'Resell' : 'Quote');
                    setIsServiceSelectionOpen(true);
                  }} />
                </TabsContent>
              )}
              <TabsContent value="tasks" className="flex flex-col gap-6 mt-0">
                <Card>
                  <CardHeader><CardTitle className="flex items-center gap-2"><CalendarIcon className="w-5 h-5 text-muted-foreground" />Appointments</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    {(() => {
                      const allAppointmentsMap = new Map();
                      appointments.forEach(a => allAppointmentsMap.set(a.id, a));
                      subAppointments.forEach(a => allAppointmentsMap.set(a.id, a));
                      const allAppointments = Array.from(allAppointmentsMap.values()).sort((a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime());

                      if (allAppointments.length === 0) return <p className="text-sm text-muted-foreground text-center">No appointments.</p>;

                      return allAppointments.map(a => {
                        const tz = a.timezone || 'Australia/Sydney';
                        const dateStr = a.date || a.duedate || a.appointmentDate;
                        const person = a.amName || a.assignedTo || 'Unassigned';

                        const rawTime = a.starttime || a.startTime;
                        let timeStr = '';
                        if (rawTime) {
                          if (typeof rawTime === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(rawTime.trim())) {
                            const parts = rawTime.trim().split(':');
                            let hour = parseInt(parts[0], 10);
                            const minute = parts[1];
                            const ampm = hour >= 12 ? 'pm' : 'am';
                            hour = hour % 12 || 12;
                            timeStr = `${hour}:${minute} ${ampm}`;
                          } else {
                            const parsedTime = new Date(rawTime);
                            if (!isNaN(parsedTime.getTime())) {
                              timeStr = formatInTimezone(rawTime, tz, { hour: 'numeric', minute: '2-digit', hour12: true });
                            } else {
                              timeStr = String(rawTime);
                            }
                          }
                        } else if (dateStr) {
                          const parsedDate = new Date(dateStr);
                          if (!isNaN(parsedDate.getTime())) {
                            if (typeof dateStr === 'string' && (dateStr.includes('T') || dateStr.includes(':'))) {
                              timeStr = formatInTimezone(dateStr, tz, { hour: 'numeric', minute: '2-digit', hour12: true });
                            }
                          }
                        }

                        const formattedDate = dateStr ? formatInTimezone(dateStr, tz, 'PP') : 'Unknown';

                        return (
                          <div key={a.id} className="text-sm p-3 bg-muted rounded-md shadow-sm border border-border/40 relative flex flex-col gap-1.5">
                            <div className="flex justify-between items-start">
                              <div className="font-semibold text-foreground">Appt with {person} on {formattedDate}{timeStr ? ` at ${timeStr}` : ''}</div>
                              <div className="flex items-center gap-2">
                                {a.appointmentStatus && (
                                  <Badge
                                    variant="outline"
                                    className={
                                      a.appointmentStatus === 'Completed' ? 'bg-green-50 text-green-700 border-green-200' :
                                        a.appointmentStatus === 'Cancelled' ? 'bg-red-50 text-red-700 border-red-200' :
                                          a.appointmentStatus === 'No Show' ? 'bg-yellow-50 text-yellow-700 border-yellow-200' :
                                            a.appointmentStatus === 'Rescheduled' ? 'bg-orange-50 text-orange-700 border-orange-200' :
                                              'bg-slate-50 text-slate-700 border-slate-200'
                                    }
                                  >
                                    {a.appointmentStatus}
                                  </Badge>
                                )}
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-6 px-2 text-xs border bg-background">Manage</Button></DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => {
                                      const notes = window.prompt("Add notes for completion (optional):");
                                      if (notes !== null) handleUpdateAppointment(a, { appointmentStatus: 'Completed', notes });
                                    }}>Mark Completed</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => {
                                      const notes = window.prompt("Add cancellation reason/notes (optional):");
                                      if (notes !== null) handleUpdateAppointment(a, { appointmentStatus: 'Cancelled', notes });
                                    }}>Mark Cancelled</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => {
                                      const notes = window.prompt("Add no-show reason/notes (optional):");
                                      if (notes !== null) handleUpdateAppointment(a, { appointmentStatus: 'No Show', notes });
                                    }}>Mark No Show</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => {
                                      const notes = window.prompt("Add reschedule reason/notes (optional):");
                                      if (notes !== null) handleUpdateAppointment(a, { appointmentStatus: 'Rescheduled', notes });
                                    }}>Mark Rescheduled</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => {
                                      if (!lead.bookingUrlId) {
                                        toast({ variant: 'destructive', title: "Lead does not have a booking URL ID" });
                                        return;
                                      }
                                      const url = `/book/${lead.bookingUrlId}?reschedule=${a.id}`;
                                      window.open(url, '_blank');
                                    }}>Reschedule Online</DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </div>
                            {a.type && <div className="text-xs text-muted-foreground flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>{a.type === 'teams' ? 'Microsoft Teams Meeting' : 'Phone Call'}</div>}
                            {a.joinUrl && userProfile?.activeRole !== 'user' && <div><a href={a.joinUrl} target="_blank" rel="noreferrer" className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium">Join Meeting</a></div>}
                            {Array.isArray((a as any).additionalEmails) && (a as any).additionalEmails.length > 0 && (
                              <div className="text-xs text-muted-foreground mt-0.5">
                                <span className="font-semibold text-foreground">Additional Attendees:</span> {(a as any).additionalEmails.join(', ')}
                              </div>
                            )}
                            {a.notes && <div className="mt-1 p-2 bg-background border rounded text-xs text-muted-foreground whitespace-pre-wrap"><span className="font-semibold text-foreground">Notes:</span> {a.notes}</div>}
                          </div>
                        );
                      });
                    })()}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ListTodo className="w-5 h-5 text-muted-foreground" />
                        <span>Tasks & Reminders</span>
                      </div>
                      {tasks.length > 0 && (
                        <Badge variant="secondary" className="font-normal text-xs">
                          {tasks.filter(t => !t.isCompleted).length} Pending / {tasks.length} Total
                        </Badge>
                      )}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <form onSubmit={handleAddTask} className="flex flex-col gap-2">
                      <Input placeholder="New task..." value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} required />
                      <div className="grid grid-cols-2 gap-2">
                        <Popover>
                          <PopoverTrigger asChild><Button variant="outline" className="w-full justify-start text-left font-normal">{newTaskDueDate ? format(newTaskDueDate, "PPP") : "Pick date"}</Button></PopoverTrigger>
                          <PopoverContent className="w-auto p-0"><CalendarPicker mode="single" selected={newTaskDueDate} onSelect={setnewTaskDueDate} initialFocus /></PopoverContent>
                        </Popover>
                        <Input type="time" value={newTaskDueTime} onChange={(e) => setNewTaskDueTime(e.target.value)} className="w-full" required />
                      </div>
                      <Button type="submit" className="w-full mt-1 flex items-center justify-center gap-1.5"><PlusCircle className="h-4 w-4" /> Add Task & Sync</Button>
                    </form>

                    {tasks.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-2">No tasks or follow-up reminders.</p>
                    ) : (
                      <div className="space-y-3">
                        {tasks.map(t => {
                          const snoozed = isTaskSnoozed(t);
                          const isOverdue = !!t.dueDate && !t.isCompleted && !snoozed && new Date(t.dueDate).getTime() < Date.now();

                          return (
                            <div key={t.id} className="p-3 bg-muted/50 rounded-lg border border-border/60 relative flex flex-col gap-2 transition-all hover:border-border">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                  <Checkbox checked={t.isCompleted} onCheckedChange={(c) => handleToggleTask(t.id, !!c)} />
                                  <span className={cn("font-semibold text-sm text-foreground", t.isCompleted && "line-through text-muted-foreground")}>
                                    {t.title}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {t.isCompleted ? (
                                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]">Completed</Badge>
                                  ) : snoozed ? (
                                    <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-[11px]">
                                      Snoozed until {format(new Date(t.snoozedUntil!), 'PP p')}
                                    </Badge>
                                  ) : isOverdue ? (
                                    <Badge variant="destructive" className="text-[11px]">Overdue</Badge>
                                  ) : (
                                    <Badge variant="secondary" className="text-[11px]">Pending</Badge>
                                  )}
                                  {!t.isCompleted && (
                                    <TaskSnoozePopover
                                      task={t}
                                      onSnooze={(until) => handleSnoozeTask(t.id, until)}
                                      onClearSnooze={() => handleClearSnoozeTask(t.id)}
                                      className="h-6 w-6"
                                    />
                                  )}
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                    onClick={() => {
                                      setEditingTask({ ...t, leadId: lead.id, leadName: lead.companyName });
                                      setIsEditTaskOpen(true);
                                    }}
                                    title="Edit task"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                    <span className="sr-only">Edit task</span>
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                    onClick={() => handleDeleteTask(t.id)}
                                    title="Delete task"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    <span className="sr-only">Delete task</span>
                                  </Button>
                                </div>
                              </div>

                              <div className="pl-6 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground border-t border-border/30 pt-2 mt-0.5">
                                {t.dueDate && (
                                  <div className="flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                                    <span className="font-medium text-foreground">Scheduled Due:</span>
                                    <span>{formatInTimezone(t.dueDate, 'Australia/Sydney', 'PPpp')}</span>
                                  </div>
                                )}
                                {t.createdAt && (
                                  <div className="flex items-center gap-1.5">
                                    <CalendarIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                    <span className="font-medium text-foreground">Created:</span>
                                    <span>{formatInTimezone(t.createdAt, 'Australia/Sydney', 'PPpp')}</span>
                                    {t.author && <span>by <span className="font-medium text-foreground">{t.author}</span></span>}
                                  </div>
                                )}
                                {t.isCompleted && t.completedAt && (
                                  <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                    <span className="font-medium">Completed:</span>
                                    <span>{formatInTimezone(t.completedAt, 'Australia/Sydney', 'PPpp')}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </CardContent>
                </Card>
                <EditTaskDialog
                  task={editingTask}
                  open={isEditTaskOpen}
                  onOpenChange={setIsEditTaskOpen}
                  onTaskUpdated={handleTaskUpdatedInProfile}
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
              </TabsContent>
              <TabsContent value="history" className="flex flex-col gap-5 mt-0">
                {/* Interactive History Filter Pill Bar */}
                <div className="bg-white dark:bg-card p-2 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'all', label: 'All History', icon: History, count: sortedNotes.length + callHistory.length + pendingCalls.length + sortedActivities.length + sortedEmails.length + (lead.bucketHistory?.length || 0) },
                      { id: 'notes', label: 'Notes', icon: ClipboardEdit, count: sortedNotes.length },
                      { id: 'calls', label: 'Calls', icon: Phone, count: callHistory.length + pendingCalls.length },
                      { id: 'activity', label: 'Activity', icon: ActivityIcon, count: sortedActivities.length },
                      { id: 'emails', label: 'Emails', icon: Mail, count: sortedEmails.length },
                      { id: 'bucket', label: 'Bucket Moves', icon: Move, count: lead.bucketHistory?.length || 0 },
                    ].map((item) => {
                      const IconComp = item.icon;
                      const isActive = historyFilter === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setHistoryFilter(item.id as any)}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                            isActive
                              ? "bg-[#095c7b] text-white shadow-2xs"
                              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/80"
                          )}
                        >
                          <IconComp className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                          <span className={cn(
                            "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
                            isActive ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                          )}>
                            {item.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {(historyFilter === 'all' || historyFilter === 'notes') && (
                  <Card className="border-slate-200/80 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <ClipboardEdit className="w-4 h-4 text-[#095c7b]" />
                        Notes
                        <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                          {sortedNotes.length}
                        </Badge>
                      </CardTitle>
                      <Button variant="outline" size="sm" className="h-7 text-xs font-medium" onClick={() => setIsLogNoteOpen(true)}>
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add Note
                      </Button>
                    </CardHeader>
                    <CardContent className="pt-5 space-y-3">
                      {sortedNotes.map(note => (
                        <div key={note.id} className="text-sm border-l-2 pl-4 py-1.5 border-[#095c7b]/40 bg-slate-50/50 rounded-r-lg pr-3 flex justify-between items-start group">
                          <div className="space-y-1 pr-4 flex-1">
                            <p className="whitespace-pre-wrap text-slate-800">{note.content}</p>
                            <div className="flex flex-wrap items-center gap-2 mt-1">
                              <p className="text-xs text-muted-foreground">
                                {safeFormatDate(note.date, 'PPpp')} by <span className="font-medium text-slate-700">{note.author}</span>
                              </p>
                              {(note as any).enquiryId && (
                                <Link
                                  href={`/admin/accounts-enquiries?enquiryId=${encodeURIComponent(String((note as any).enquiryId))}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#095c7b] hover:underline bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  View Accounts Enquiry
                                </Link>
                              )}
                            </div>
                          </div>
                          {note.author === user?.displayName && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-slate-400 hover:text-slate-900 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                              onClick={() => handleStartEditNote(note)}
                            >
                              <Edit className="h-3.5 w-3.5" />
                              <span className="sr-only">Edit note</span>
                            </Button>
                          )}
                        </div>
                      ))}
                      {sortedNotes.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No notes found.</p>}
                    </CardContent>
                  </Card>
                )}

                {(historyFilter === 'all' || historyFilter === 'calls') && (
                  <Card className="border-slate-200/80 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <Phone className="w-4 h-4 text-[#095c7b]" />
                        Calls
                      </CardTitle>
                      <Badge variant="secondary" className="font-semibold text-xs bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1.5">
                        <span>{uniqueCallIdsCount} Unique Call{uniqueCallIdsCount === 1 ? '' : 's'} (with Call ID)</span>
                        {pendingCalls.length > 0 && (
                          <span className="text-purple-700 font-medium bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                            • {pendingCalls.length} Pending Sync
                          </span>
                        )}
                      </Badge>
                    </CardHeader>
                    <CardContent className="pt-5 space-y-4">
                      {pendingCalls.map(pCall => {
                        const isDialpad = pCall.telephonyProvider === 'dialpad' || pCall.notes?.toLowerCase().includes('dialpad');
                        return (
                          <div key={pCall.id} className="p-3 rounded-lg border border-purple-200 bg-purple-50/50 dark:bg-purple-950/20 dark:border-purple-800 space-y-2">
                            <div className="flex justify-between items-start gap-4">
                              <div>
                                <div className="flex items-center gap-2">
                                  <Badge variant="outline" className="bg-purple-100 text-purple-800 border-purple-300 font-semibold text-[11px]">
                                    {isDialpad ? 'Dialpad Call Initiated (Pending Sync)' : 'AirCall Call Initiated (Pending Sync)'}
                                  </Badge>
                                </div>
                                <p className="font-medium text-foreground text-sm mt-1">{cleanCallNotes(pCall.notes)}</p>
                                <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                                  {pCall.author && <span>Performed by: {pCall.author}</span>}
                                  {pCall.phoneNumber && <span>• Number: {pCall.phoneNumber}</span>}
                                </div>
                              </div>
                              <span className="text-xs text-muted-foreground shrink-0 text-right">
                                {safeFormatDate(pCall.date, 'PPpp')}
                              </span>
                            </div>
                            {isDialpad && (
                              <div className="flex items-center gap-2 pt-1">
                                <Button
                                  size="sm"
                                  className="h-8 px-3 text-xs bg-purple-600 hover:bg-purple-700 text-white font-semibold inline-flex items-center gap-1.5 shadow-sm"
                                  onClick={() => handleSyncDialpadCall(pCall.id, pCall.phoneNumber || lead.customerPhone || (lead as any).phone)}
                                  disabled={syncingDialpadActivityId === pCall.id}
                                >
                                  {syncingDialpadActivityId === pCall.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <RefreshCw className="w-3.5 h-3.5" />
                                  )}
                                  Sync Call ID from Dialpad
                                </Button>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {callHistory.map(call => {
                        const isDialpadCall = call.telephonyProvider === 'dialpad' || call.notes?.toLowerCase().includes('dialpad');
                        const recordingAssetUrl = call.recordingAssetUrl || call.recordingUrl || (call as any).recording || (!isDialpadCall && call.callId ? `https://assets.aircall.io/calls/${call.callId}/recording/info` : undefined);
                        const callStatus = call.telephonyStatus || call.aircallStatus || (call as any).status;
                        return (
                          <div key={call.id} className="text-sm border-b pb-3 last:border-b-0 space-y-2">
                            <div className="flex justify-between items-start gap-4">
                              <div>
                                <p className="font-medium text-foreground">{cleanCallNotes(call.notes)}</p>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                                  <span>{isDialpadCall ? 'Dialpad' : 'AirCall'} ID: <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-[10px]">{call.callId}</code></span>
                                  <span>Duration: {call.duration || '0s'}</span>
                                  {callStatus && (
                                    <span className="capitalize font-normal text-muted-foreground">
                                      Status: <span className="font-medium text-foreground">{callStatus}</span>
                                    </span>
                                  )}
                                  {call.event && (
                                    <span className="text-muted-foreground">
                                      Event: <span className="font-medium text-foreground">{call.event}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className="text-xs text-muted-foreground shrink-0 text-right">
                                {safeFormatDate(call.date, 'PPpp')}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 pt-2">
                              {recordingAssetUrl && (
                                <Button
                                  asChild
                                  variant="outline"
                                  size="sm"
                                  className="h-8 px-3 text-xs border-blue-200 text-blue-700 hover:bg-blue-50/50 hover:text-blue-800 font-semibold"
                                >
                                  <a
                                    href={recordingAssetUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                                    Recording Link
                                  </a>
                                </Button>
                              )}
                              {call.callId && (() => {
                                const callTranscript = transcripts.find(t => t.callId === call.callId);
                                return (
                                  <>
                                    {callTranscript ? (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-8 px-3 text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50/50 hover:text-emerald-800 font-semibold"
                                        onClick={() => { setSelectedTranscript(callTranscript); setIsViewerOpen(true); }}
                                      >
                                        <FileText className="mr-1.5 h-3.5 w-3.5" />
                                        View Transcript
                                      </Button>
                                    ) : (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-8 px-3 text-xs border-violet-200 text-violet-700 hover:bg-violet-50/50 hover:text-violet-800 font-semibold disabled:opacity-50"
                                        onClick={() => handleGetTranscriptForCall(call)}
                                        disabled={fetchingTranscriptId === call.callId}
                                      >
                                        {fetchingTranscriptId === call.callId ? (
                                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Download className="mr-1.5 h-3.5 w-3.5" />
                                        )}
                                        Fetch Transcript
                                      </Button>
                                    )}
                                  </>
                                );
                              })()}
                              {canManageCallLink(userProfile, call, {
                                isSuperAdmin,
                                authEmail: user?.email,
                                authUid: user?.uid,
                              }) && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8 px-3 text-xs border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
                                    onClick={() =>
                                      setReassignCallTarget({
                                        activityId: call.id,
                                        callId: call.callId,
                                        sourceCollection: isSignedOrWonCompany(lead) ? 'companies' : 'leads',
                                        sourceId: lead.id,
                                        currentName: lead.companyName || 'Unknown',
                                        duration: call.duration,
                                        date: call.date,
                                        notes: call.notes,
                                      })
                                    }
                                  >
                                    <Move className="mr-1.5 h-3.5 w-3.5" />
                                    Unlink / Reassign
                                  </Button>
                                )}
                            </div>
                          </div>
                        );
                      })}
                      {callHistory.length === 0 && pendingCalls.length === 0 && (
                        <p className="text-sm text-muted-foreground text-center py-4">No calls found.</p>
                      )}
                    </CardContent>
                  </Card>
                )}

                {(historyFilter === 'all' || historyFilter === 'activity') && (
                  <Card className="border-slate-200/80 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <ActivityIcon className="w-4 h-4 text-[#095c7b]" />
                        Activity Log
                        <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                          {sortedActivities.length}
                        </Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-5 space-y-2.5">
                      {sortedActivities.map(a => {
                        const isCall = a.type === 'Call' && a.callId;
                        const isDialpadAct = a.telephonyProvider === 'dialpad' || a.notes?.toLowerCase().includes('dialpad');
                        const recordingAssetUrl = a.recordingAssetUrl || a.recordingUrl || (a as any).recording || (!isDialpadAct && a.callId ? `https://assets.aircall.io/calls/${a.callId}/recording/info` : undefined);
                        const isInitiated = a.type === 'Call' && !a.callId && (a.notes?.includes('Initiated call') || a.aircallStatus === 'initiated' || a.telephonyStatus === 'initiated');
                        return (
                          <div key={a.id} className="text-xs flex flex-col sm:flex-row sm:justify-between border-b pb-2 last:border-b-0 gap-1 sm:gap-4">
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-foreground">{a.type === 'Call' ? cleanCallNotes(a.notes) : a.notes}</span>
                              <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-muted-foreground mt-0.5">
                                {a.author && <span>Performed by: {a.author}</span>}
                                {isInitiated && (
                                  <>
                                    <span>•</span>
                                    <span
                                      className={`inline-flex items-center text-[9px] font-medium px-1.5 py-0.5 rounded border ${isDialpadAct ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}
                                      title={`Call initiated client-side; awaiting ${isDialpadAct ? 'Dialpad' : 'AirCall'} webhook completion to attach Call ID`}
                                    >
                                      Initiated via {isDialpadAct ? 'Dialpad' : 'AirCall'} (Pending Webhook Sync)
                                    </span>
                                    {isDialpadAct && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-5 px-1.5 text-[10px] text-purple-700 hover:text-purple-800 hover:bg-purple-100/60 font-medium inline-flex items-center gap-1 ml-0.5"
                                        onClick={() => handleSyncDialpadCall(a.id, a.phoneNumber || lead.customerPhone || (lead as any).phone)}
                                        disabled={syncingDialpadActivityId === a.id}
                                        title="Check Dialpad for concluded call details and sync Call ID"
                                      >
                                        {syncingDialpadActivityId === a.id ? (
                                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                        ) : (
                                          <RefreshCw className="w-2.5 h-2.5" />
                                        )}
                                        Sync Dialpad
                                      </Button>
                                    )}
                                  </>
                                )}
                                {isCall && (
                                  <>
                                    <span>•</span>
                                    <span>{isDialpadAct ? 'Dialpad' : 'AirCall'} ID: <code className="bg-muted px-1 rounded font-mono text-[9px]">{a.callId}</code></span>
                                    {a.duration && (
                                      <>
                                        <span>•</span>
                                        <span>Duration: {a.duration}</span>
                                      </>
                                    )}
                                    {recordingAssetUrl && (
                                      <>
                                        <span>•</span>
                                        <a
                                          href={recordingAssetUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-blue-600 hover:underline inline-flex items-center gap-0.5 font-medium"
                                        >
                                          <ExternalLink className="w-2.5 h-2.5" />
                                          Recording Link
                                        </a>
                                      </>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                            <span className="text-[10px] sm:text-xs text-muted-foreground shrink-0 self-start sm:self-center">
                              {formatInTimezone(a.date, 'Australia/Sydney', 'PPpp')}
                            </span>
                          </div>
                        );
                      })}
                      {sortedActivities.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No activity found.</p>}
                    </CardContent>
                  </Card>
                )}

                {(historyFilter === 'all' || historyFilter === 'emails') && (
                  <Card className="border-slate-200/80 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <Mail className="w-4 h-4 text-[#095c7b]" />
                        Emails
                        <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                          {sortedEmails.length}
                        </Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-5 space-y-4">
                      {sortedEmails.map(email => {
                        const isReceived = email.status === 'received';
                        return (
                          <div key={email.id} className="text-sm border-b pb-3 last:border-b-0 flex flex-col sm:flex-row justify-between items-start gap-4">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-semibold text-slate-800 dark:text-slate-100">{email.subject}</p>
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
                                {safeFormatDate(email.sentAt, 'PPpp')} {isReceived ? `from ${email.sender || 'Lead'}` : `to ${email.recipient}`}
                              </p>
                            </div>
                            <div className="flex gap-2 shrink-0">
                              <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setPreviewEmail(email)}>Preview</Button>
                              {!isFranchiseeRole(userProfile) && (
                                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setForwardEmail(email)}>Forward</Button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {sortedEmails.length === 0 && <p className="text-sm text-muted-foreground text-center py-4">No emails sent yet.</p>}
                    </CardContent>
                  </Card>
                )}

                {(historyFilter === 'all' || historyFilter === 'bucket') && (
                  <Card className="border-slate-200/80 shadow-xs">
                    <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                      <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                        <Move className="w-4 h-4 text-[#095c7b]" />
                        Bucket History
                        <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                          {lead.bucketHistory?.length || 0}
                        </Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-5 space-y-4">
                      {lead.bucketHistory && lead.bucketHistory.length > 0 ? (
                        <div className="space-y-3">
                          {lead.bucketHistory.map((history) => (
                            <div key={history.id} className="text-sm border-l-2 pl-4 py-1 border-primary/30">
                              <p className="font-semibold text-slate-700">
                                Moved from <span className="capitalize">{history.oldBucket.replace('_', ' ')}</span> to <span className="capitalize">{history.newBucket.replace('_', ' ')}</span>
                              </p>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {safeFormatDate(history.date, 'PPpp')} by {history.author}
                              </p>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-muted-foreground text-center py-4">No bucket changes recorded.</p>
                      )}
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              <TabsContent value="invoices" className="flex flex-col gap-6 mt-0">
                {/* Debt Collection Notes & Payment History Card (Visible to Debt/Finance Staff & Linked Franchisee) */}
                {(() => {
                  const canViewDebt = Boolean(
                    canAccessDebtManagement(userProfile, isSuperAdmin) ||
                    (isFranchiseeRole(userProfile) && canFranchiseeAccessLead(lead, userProfile))
                  );
                  if (!canViewDebt) return null;

                  const isFran = isFranchiseeRole(userProfile);
                  const isStaff = canAccessDebtManagement(userProfile, isSuperAdmin);

                  return (
                    <Card className="w-full border-amber-200/80 bg-white shadow-xs">
                      <CardContent className="p-5 sm:p-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                          <div className="flex items-center gap-2">
                            <span className="p-1.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200">
                              <PhoneCall className="w-4 h-4" />
                            </span>
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-sm font-bold text-slate-800">Debt Collection Notes &amp; Payment History</h3>
                                {lead.debtStatus && (
                                  <Badge variant="outline" className={cn(
                                    "text-[11px] font-semibold",
                                    lead.debtStatus === 'Payment Promise' || lead.debtStatus === 'Promise to Pay'
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                      : lead.debtStatus === 'Disputed'
                                        ? "bg-rose-50 text-rose-700 border-rose-300"
                                        : "bg-amber-50 text-amber-800 border-amber-300"
                                  )}>
                                    {lead.debtStatus}
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                {isFran ? (
                                  <span className="text-amber-700 font-medium">Read-only view for your linked franchise territory</span>
                                ) : (
                                  "Track collection calls, promises to pay, disputes, and payment arrangements."
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {debtLastContact && (() => {
                              const rawAt = debtLastContact.lastContactedAt;
                              const parsedMs = rawAt ? Date.parse(rawAt) : NaN;
                              const isValidDate = !Number.isNaN(parsedMs);
                              const daysAgo = isValidDate
                                ? Math.max(0, Math.floor((Date.now() - parsedMs) / 86_400_000))
                                : null;
                              const ageLabel =
                                daysAgo === null
                                  ? 'Never contacted'
                                  : daysAgo === 0
                                    ? 'Today'
                                    : daysAgo === 1
                                      ? '1d ago'
                                      : `${daysAgo}d ago`;
                              const toneClass =
                                daysAgo === null || daysAgo >= 14
                                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                                  : daysAgo >= 7
                                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                                    : 'bg-slate-50 border-slate-200 text-slate-700';
                              return (
                                <div className={cn("text-right text-xs border rounded-md px-2.5 py-1", toneClass)}>
                                  <span className="font-semibold block">Last Contacted</span>
                                  <span>
                                    {ageLabel}
                                    {isValidDate
                                      ? ` (${new Date(parsedMs).toLocaleDateString('en-AU', { day: '2-digit', month: 'short' })})`
                                      : ''}
                                    {debtLastContact.lastContactedBy?.name
                                      ? ` • ${debtLastContact.lastContactedBy.name}`
                                      : ''}
                                  </span>
                                </div>
                              );
                            })()}
                            {lead.debtPromiseDate && (
                              <div className="text-right text-xs bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1 text-emerald-800">
                                <span className="font-semibold block">Promise to Pay</span>
                                <span>{lead.debtPromiseDate} {lead.debtPromiseAmount ? `($${Number(lead.debtPromiseAmount).toFixed(2)})` : ''}</span>
                              </div>
                            )}
                            {isStaff && (
                              <Button
                                variant="outline"
                                size="sm"
                                asChild
                                className="h-7 text-xs text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/5 font-semibold"
                              >
                                <a href={`/admin/debt-management?search=${encodeURIComponent(lead.companyName || lead.id || '')}`} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="w-3.5 h-3.5 mr-1" /> Open Debt Workbench
                                </a>
                              </Button>
                            )}
                          </div>
                        </div>

                        {loadingDebtNotes ? (
                          <div className="flex items-center justify-center py-6 text-xs text-muted-foreground gap-2">
                            <span className="w-4 h-4 rounded-full border-2 border-[#095c7b] border-t-transparent animate-spin" />
                            Loading debt notes...
                          </div>
                        ) : debtNotes.length === 0 ? (
                          <div className="text-center py-6 text-xs text-muted-foreground bg-slate-50/50 rounded-lg border border-dashed border-slate-200">
                            No debt collection call notes recorded for this customer yet.
                          </div>
                        ) : (
                          <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                            {debtNotes.map((dn: any) => {
                              const outcomeColor =
                                dn.outcome === 'Payment Taken' || dn.outcome === 'Promise to Pay'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                                  : dn.outcome === 'Disputed' || dn.outcome === 'Escalated to CS'
                                    ? 'bg-rose-50 text-rose-700 border-rose-300'
                                    : 'bg-slate-50 text-slate-700 border-slate-200';

                              return (
                                <div key={dn.id} className="p-3 bg-slate-50/70 hover:bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1.5 transition-colors">
                                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-muted-foreground">
                                    <div className="flex items-center gap-2">
                                      <Badge variant="outline" className={cn("text-[10px] font-semibold py-0", outcomeColor)}>
                                        {dn.outcome || 'Call Note'}
                                      </Badge>
                                      <span className="font-medium text-slate-700">{dn.authorName || dn.authorEmail || 'Debt Collector'}</span>
                                    </div>
                                    <span className="text-[11px]">
                                      {dn.createdAt ? new Date(dn.createdAt).toLocaleString('en-AU', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                                    </span>
                                  </div>

                                  <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">{dn.note}</p>

                                  {(dn.promiseToPayDate || dn.promisedAmount || dn.nextCallbackDate) && (
                                    <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-200/60 text-[11px]">
                                      {dn.promiseToPayDate && (
                                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                          Promised Date: {dn.promiseToPayDate} {dn.promisedAmount ? `($${Number(dn.promisedAmount).toFixed(2)})` : ''}
                                        </span>
                                      )}
                                      {dn.nextCallbackDate && (
                                        <span className="inline-flex items-center gap-1 font-medium text-sky-700 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                                          Follow-up Callback: {dn.nextCallbackDate}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })()}

                {/* Invoicing, Fee & Surcharge Settings */}
                <Card className="w-full">
                  <CardContent className="p-5 sm:p-6">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <Receipt className="w-4 h-4 text-[#095c7b]" />
                          Invoicing &amp; Fee Rules
                        </span>
                        {canManageInvoicingRules ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={handleOpenEditInvoicingRules}
                            className="h-7 text-xs text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/5 font-semibold"
                          >
                            <Edit className="w-3.5 h-3.5 mr-1" /> Edit Fee Settings
                          </Button>
                        ) : (
                          <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-500 border-slate-200 gap-1 font-normal">
                            <LockIcon className="w-2.5 h-2.5 text-slate-400" /> Admin &amp; Finance Managed
                          </Badge>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-4">
                        <DetailItem
                          icon={ShieldAlert}
                          label="Account Admin Fee Not Applicable"
                          value={
                            lead.accountAdminFeeNotApplicable?.toLowerCase() === 'yes'
                              ? 'Yes (Fee Exempt)'
                              : 'No (Fee Applicable)'
                          }
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CalendarIcon}
                          label="Customer Invoice Terms"
                          value={lead.customerInvoiceTerms || 'Net 15 Days (Default)'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CalendarIcon}
                          label="Invoice Terms"
                          value={lead.invoiceTerms || '-'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Flame}
                          label="Service Fuel Surcharge"
                          value={
                            lead.serviceFuelSurcharge?.toLowerCase() === 'no'
                              ? 'No (Exempt)'
                              : 'Yes (Applied)'
                          }
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Percent}
                          label="Fuel Surcharge Rate"
                          value={
                            lead.serviceFuelSurcharge?.toLowerCase() === 'no'
                              ? '0% (Exempt)'
                              : (lead.fixedFuelSurcharge === true || (lead.fixedFuelSurcharge !== false && lead.serviceFuelSurchargeValue !== undefined && lead.serviceFuelSurchargeValue !== null && String(lead.serviceFuelSurchargeValue).trim() !== '')) &&
                                lead.serviceFuelSurchargeValue !== undefined &&
                                lead.serviceFuelSurchargeValue !== null &&
                                String(lead.serviceFuelSurchargeValue).trim() !== ''
                                ? `${String(lead.serviceFuelSurchargeValue).replace('%', '')}% (Fixed Rate)`
                                : 'MailPlus Monthly Default'
                          }
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={LockIcon}
                          label="Fixed Fuel Surcharge"
                          value={
                            lead.serviceFuelSurcharge?.toLowerCase() === 'no'
                              ? 'No (Exempt)'
                              : lead.fixedFuelSurcharge === true || (lead.fixedFuelSurcharge !== false && lead.serviceFuelSurchargeValue !== undefined && lead.serviceFuelSurchargeValue !== null && String(lead.serviceFuelSurchargeValue).trim() !== '')
                                ? 'Yes (Fixed — Not updated from website)'
                                : 'No (Follows monthly website rate)'
                          }
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Hash}
                          label="MAAP Bank Account No."
                          value={lead.maapBankAcctNo || (lead as any)?.maap_bank_acct_no || (lead as any)?.maapBankAccountNo || '-'}
                          copyable={Boolean(lead.maapBankAcctNo || (lead as any)?.maap_bank_acct_no || (lead as any)?.maapBankAccountNo)}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={FileText}
                          label="Customer PO#"
                          value={lead.customerPO || lead.customerPo || lead.poNumber || (lead as any)?.purchaseOrderNumber || '-'}
                          copyable={Boolean(lead.customerPO || lead.customerPo || lead.poNumber || (lead as any)?.purchaseOrderNumber)}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Globe}
                          label="Portal Invoice Submission"
                          value={
                            lead.requiresPortalInvoiceSubmission
                              ? lead.invoicePortalUrl
                                ? (
                                  <a
                                    href={
                                      /^(https?:\/\/)/i.test(lead.invoicePortalUrl.trim())
                                        ? lead.invoicePortalUrl.trim()
                                        : `https://${lead.invoicePortalUrl.trim()}`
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
                          copyable={Boolean(lead.invoicePortalUrl)}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Building2}
                          label="RTA - Display Name"
                          value={lead.rtaDisplayName || '-'}
                          copyable={Boolean(lead.rtaDisplayName)}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Mail}
                          label="Invoice Method"
                          value={lead.invoiceMethod || '-'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={FileText}
                          label="Invoice Consolidation Method"
                          value={lead.invoiceConsolidationMethod || '-'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CheckSquare}
                          label="Update Invoice Date"
                          value={lead.updateInvoiceDate ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={Mail}
                          label="Invoice By Email"
                          value={lead.invoiceByEmail ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CheckSquare}
                          label="Exclude From Batch Printing"
                          value={lead.excludeFromBatchPrinting ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CheckSquare}
                          label="Exclude From Debtor Campaign"
                          value={lead.excludeFromDebtorCampaign ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CheckSquare}
                          label="Consolidated Invoices"
                          value={lead.consolidatedInvoices ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CheckSquare}
                          label="National Accounts"
                          value={lead.nationalAccounts ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        <DetailItem
                          icon={CheckSquare}
                          label="Use HO's Name"
                          value={lead.useHosName ? 'Yes' : 'No'}
                          actionIcon={canManageInvoicingRules ? Edit : undefined}
                          onActionClick={canManageInvoicingRules ? handleOpenEditInvoicingRules : undefined}
                          actionClassName="text-primary hover:text-primary/80 h-6 w-6"
                        />
                        {isCompanyProfile && (
                          <DetailItem
                            icon={User}
                            label="Debt Management Assigned"
                            value={lead.debtManagementAssigned || 'Unassigned'}
                          />
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Fuel Surcharge History Card */}
                <Card className="border-slate-200/80 shadow-xs">
                  <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                    <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
                      <Flame className="w-4 h-4 text-[#095c7b]" />
                      Fuel Surcharge History
                      <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                        {fuelHistoryTimeline.length}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-5">
                    {fuelHistoryLoading ? (
                      <p className="text-xs text-muted-foreground text-center py-4">Loading fuel surcharge history...</p>
                    ) : fuelHistoryError ? (
                      <p className="text-xs text-red-600 text-center py-4">{fuelHistoryError}</p>
                    ) : fuelHistoryTimeline.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-4">No fuel surcharge history recorded.</p>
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
                            {fuelHistoryTimeline.map((row) => (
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
                  </CardContent>
                </Card>

                <Card className="w-full">
                  <CardHeader className="pb-3 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-lg font-bold">
                        <TrendingUp className="w-5 h-5 text-[#095c7b]" />
                        Monthly Invoice Values
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Total invoiced value per month for this customer (Paid vs Unpaid)
                      </CardDescription>
                    </div>
                    {monthlyInvoiceData.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 mr-1.5 inline-block" />
                          ${totalPaidVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Paid
                        </Badge>
                        {totalUnpaidVal > 0 && (
                          <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 font-semibold dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                            <span className="w-2 h-2 rounded-full bg-amber-500 mr-1.5 inline-block" />
                            ${totalUnpaidVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Unpaid
                          </Badge>
                        )}
                        <Badge variant="outline" className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/20 font-semibold dark:bg-[#095c7b]/20 dark:text-teal-300">
                          ${totalInvoicedVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Total Invoiced
                        </Badge>
                      </div>
                    )}
                  </CardHeader>
                  <CardContent className="pt-6">
                    {loadingInvoices ? (
                      <div className="flex flex-col items-center justify-center py-10 text-center">
                        <Loader className="w-6 h-6 text-primary animate-spin mb-2" />
                        <p className="text-xs text-muted-foreground">Loading monthly invoice data...</p>
                      </div>
                    ) : monthlyInvoiceData.length > 0 ? (
                      <div className="h-64 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={monthlyInvoiceData} margin={{ top: 10, right: 20, left: 10, bottom: 20 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                            <XAxis
                              dataKey="month"
                              tickLine={false}
                              axisLine={{ stroke: '#cbd5e1' }}
                              tick={{ fontSize: 11, fill: '#64748b' }}
                              dy={5}
                            />
                            <YAxis
                              tickLine={false}
                              axisLine={false}
                              tickFormatter={(v) => `$${v}`}
                              tick={{ fontSize: 11, fill: '#64748b' }}
                            />
                            <RechartsTooltip
                              content={({ active, payload, label }) => {
                                if (active && payload && payload.length) {
                                  const data = payload[0].payload;
                                  return (
                                    <div className="bg-popover p-3 rounded-lg border shadow-md text-xs space-y-1.5 min-w-[170px]">
                                      <p className="font-bold text-foreground border-b pb-1 mb-1.5">{label}</p>
                                      <div className="flex justify-between items-center text-emerald-600 font-medium">
                                        <span className="flex items-center gap-1.5">
                                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                          Paid ({data.paidCount || 0}):
                                        </span>
                                        <span className="font-semibold">${Number(data.paid || 0).toFixed(2)}</span>
                                      </div>
                                      <div className="flex justify-between items-center text-amber-600 font-medium">
                                        <span className="flex items-center gap-1.5">
                                          <span className="w-2 h-2 rounded-full bg-amber-500" />
                                          Unpaid ({data.unpaidCount || 0}):
                                        </span>
                                        <span className="font-semibold">${Number(data.unpaid || 0).toFixed(2)}</span>
                                      </div>
                                      <div className="flex justify-between items-center pt-1 border-t text-foreground font-bold">
                                        <span>Total ({data.count || 0}):</span>
                                        <span>${Number(data.total || 0).toFixed(2)}</span>
                                      </div>
                                    </div>
                                  );
                                }
                                return null;
                              }}
                            />
                            <Legend
                              verticalAlign="top"
                              align="right"
                              wrapperStyle={{ paddingBottom: '10px', fontSize: '12px' }}
                            />
                            <Bar
                              dataKey="paid"
                              name="Paid Invoices"
                              stackId="a"
                              fill="#10b981"
                              maxBarSize={50}
                            />
                            <Bar
                              dataKey="unpaid"
                              name="Unpaid Invoices"
                              stackId="a"
                              fill="#f59e0b"
                              radius={[4, 4, 0, 0]}
                              maxBarSize={50}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-10 text-center bg-muted/20 rounded-xl border border-dashed">
                        <FileText className="w-8 h-8 text-muted-foreground/40 mb-2" />
                        <p className="text-sm font-semibold text-foreground">No Invoice History</p>
                        <p className="text-xs text-muted-foreground mt-0.5">No invoice records found to display monthly trends.</p>
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-4 border-b flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-xl font-bold">
                        <FileText className="w-5 h-5 text-primary" />
                        Invoices
                      </CardTitle>
                      <CardDescription className="mt-1">
                        {loadingInvoices
                          ? 'Loading invoice records...'
                          : invoices.length === 0
                            ? 'No invoices recorded for this company.'
                            : hasActiveInvoiceFilters
                              ? `Showing ${displayedInvoices.length} matching invoice${displayedInvoices.length === 1 ? '' : 's'} (of ${invoices.length} total)`
                              : showAllInvoices
                                ? `Showing all ${invoices.length} invoices`
                                : `Showing ${recentInvoices.length} invoice${recentInvoices.length === 1 ? '' : 's'} from the last 12 months${olderInvoices.length > 0 ? ` (${olderInvoices.length} older invoice${olderInvoices.length === 1 ? '' : 's'} hidden)` : ''}`}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {canCreateInvoice && (
                        <Button
                          size="sm"
                          onClick={() => router.push(`/companies/${lead.id}/invoices/create`)}
                          className="bg-[#095c7b] hover:bg-[#07475f] text-white gap-1.5 shadow-sm font-medium h-9 text-xs"
                        >
                          <Plus className="w-3.5 h-3.5" /> Create Invoice
                        </Button>
                      )}
                      {invoices.length > 0 && olderInvoices.length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowAllInvoices(!showAllInvoices)}
                          className="shrink-0 gap-2 font-medium"
                        >
                          <History className="h-4 w-4" />
                          {showAllInvoices ? 'Show Last 1 Year Only' : `Show Older Invoices (${olderInvoices.length})`}
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="pt-5 space-y-4">
                    {!loadingInvoices && invoices.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-[minmax(180px,1.5fr)_repeat(3,minmax(130px,1fr))_minmax(170px,1.2fr)_auto] items-end gap-3 p-3.5 rounded-xl border bg-muted/20">
                        <div className="w-full min-w-0">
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

                        <div className="w-full min-w-0">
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

                        <div className="w-full min-w-0">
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

                        <div className="w-full min-w-0">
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

                        <div className="w-full min-w-0">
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
                            className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1 px-2.5 justify-self-start 2xl:justify-self-auto"
                          >
                            <X className="w-3.5 h-3.5" />
                            Clear
                          </Button>
                        )}
                      </div>
                    )}

                    {loadingInvoices ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center">
                        <Loader className="w-8 h-8 text-primary animate-spin mb-3" />
                        <p className="text-sm text-muted-foreground">Fetching invoices from system...</p>
                      </div>
                    ) : displayedInvoices.length > 0 ? (
                      <div className="space-y-4">
                        <div className="rounded-xl border overflow-hidden bg-card">
                          <Table>
                            <TableHeader className="bg-muted/50">
                              <TableRow>
                                <TableHead className="w-10"></TableHead>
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
                                <TableHead className="text-center">Items</TableHead>
                                <TableHead className="text-right">Total</TableHead>
                                <TableHead className="text-right">Action</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {displayedInvoices.map((inv) => {
                                const isExpanded = expandedInvoiceIds.has(inv.id || inv.documentId || '');
                                const lineItems = getInvoiceLineItems(inv);
                                const itemsCount = lineItems.length;
                                const statusStr = inv.invoiceStatus || inv.status || 'N/A';
                                const rawInvoiceType = String(inv.invoiceType || inv.type || inv.invoice_type || '').trim();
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

                                let badgeClass = "bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-800";
                                const lowerStatus = statusStr.toLowerCase();
                                if (lowerStatus.includes('paid') && !lowerStatus.includes('unpaid')) {
                                  badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800";
                                } else if (lowerStatus.includes('overdue')) {
                                  badgeClass = "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800";
                                } else if (lowerStatus.includes('open') || lowerStatus.includes('unpaid') || lowerStatus.includes('pending')) {
                                  badgeClass = "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800";
                                }

                                return (
                                  <React.Fragment key={inv.id || inv.documentId}>
                                    <TableRow className="hover:bg-muted/30 transition-colors">
                                      <TableCell className="py-3 pl-4">
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          className="h-7 w-7 rounded-md"
                                          onClick={() => toggleExpandInvoice(inv.id || inv.documentId || '')}
                                          title={isExpanded ? "Collapse item details" : "Expand item details"}
                                        >
                                          {isExpanded ? (
                                            <ChevronDown className="h-4 w-4 text-muted-foreground" />
                                          ) : (
                                            <ChevronRight className="h-4 w-4 text-muted-foreground" />
                                          )}
                                        </Button>
                                      </TableCell>
                                      <TableCell className="font-medium text-sm">
                                        {inv.invoiceDate ? safeFormatDate(inv.invoiceDate, 'PP') : 'N/A'}
                                      </TableCell>
                                      <TableCell className="font-mono text-sm font-semibold">
                                        {inv.invoiceDocumentID || inv.documentId || 'N/A'}
                                      </TableCell>
                                      <TableCell>
                                        <Badge variant="outline" className="text-xs font-medium px-2.5 py-0.5 bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-800">
                                          {invoiceTypeStr}
                                        </Badge>
                                      </TableCell>
                                      <TableCell>
                                        <Badge variant="outline" className={`text-xs font-semibold px-2.5 py-0.5 ${badgeClass}`}>
                                          {statusStr}
                                        </Badge>
                                      </TableCell>
                                      <TableCell className="text-center">
                                        <button
                                          type="button"
                                          onClick={() => toggleExpandInvoice(inv.id || inv.documentId || '')}
                                          className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md bg-muted hover:bg-muted/80 text-foreground transition-colors cursor-pointer"
                                        >
                                          <Package className="h-3.5 w-3.5 text-muted-foreground" />
                                          <span>{itemsCount} {itemsCount === 1 ? 'item' : 'items'}</span>
                                        </button>
                                      </TableCell>
                                      <TableCell className="text-right font-semibold text-sm">
                                        ${Number(inv.invoiceTotal || 0).toFixed(2)}
                                      </TableCell>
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
                                                lead.id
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
                                            <Button size="sm" variant="ghost" asChild className="h-7 w-7 p-0 text-muted-foreground" title="Open NetSuite Invoice">
                                              <a href={inv.invoiceURL} target="_blank" rel="noopener noreferrer">
                                                <ExternalLink className="h-3.5 w-3.5" />
                                              </a>
                                            </Button>
                                          )}
                                        </div>
                                      </TableCell>
                                    </TableRow>
                                    {isExpanded && (
                                      <TableRow className="bg-muted/20 hover:bg-muted/20 border-t-0">
                                        <TableCell colSpan={8} className="py-3 px-6">
                                          <div className="rounded-lg border bg-background p-3 shadow-xs">
                                            <div className="flex items-center justify-between mb-2">
                                              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                                <Package className="h-3.5 w-3.5 text-primary" />
                                                Invoice Line Items ({itemsCount})
                                              </span>
                                            </div>
                                            {itemsCount > 0 ? (
                                              <Table className="text-xs">
                                                <TableHeader className="bg-muted/40">
                                                  <TableRow className="h-8">
                                                    <TableHead className="h-8 font-semibold text-foreground">Service / Item</TableHead>
                                                    <TableHead className="h-8 text-right font-semibold text-foreground">Rate</TableHead>
                                                    <TableHead className="h-8 text-center font-semibold text-foreground">Qty</TableHead>
                                                    <TableHead className="h-8 text-right font-semibold text-foreground">Total</TableHead>
                                                  </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                  {lineItems.map((item, idx: number) => (
                                                    <TableRow key={idx} className="h-8 border-b last:border-0">
                                                      <TableCell className="font-medium">{item.service}</TableCell>
                                                      <TableCell className="text-right">${item.rate.toFixed(2)}</TableCell>
                                                      <TableCell className="text-center">{item.qty}</TableCell>
                                                      <TableCell className="text-right font-semibold">${item.totalAmount.toFixed(2)}</TableCell>
                                                    </TableRow>
                                                  ))}
                                                </TableBody>
                                              </Table>
                                            ) : (
                                              <p className="text-xs text-muted-foreground italic py-2">No itemized breakdown recorded for this invoice.</p>
                                            )}
                                          </div>
                                        </TableCell>
                                      </TableRow>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>

                        {!showAllInvoices && !hasActiveInvoiceFilters && olderInvoices.length > 0 && (
                          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-xl border bg-muted/20 mt-4">
                            <div className="text-xs text-muted-foreground text-center sm:text-left">
                              Showing <strong className="text-foreground">{recentInvoices.length}</strong> invoice{recentInvoices.length === 1 ? '' : 's'} from the last 12 months.
                              <span className="block sm:inline sm:ml-1">There are <strong>{olderInvoices.length}</strong> older invoice{olderInvoices.length === 1 ? '' : 's'} available.</span>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setShowAllInvoices(true)}
                              className="gap-2 font-medium shrink-0"
                            >
                              <History className="h-4 w-4" />
                              Show All {invoices.length} Invoices
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center py-12 text-center bg-muted/20 rounded-xl border border-dashed">
                        <FileText className="w-10 h-10 text-muted-foreground/40 mb-3" />
                        <h4 className="text-sm font-semibold text-foreground">
                          {hasActiveInvoiceFilters ? 'No Matching Invoices' : 'No Invoices Found'}
                        </h4>
                        <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                          {hasActiveInvoiceFilters
                            ? 'No invoices match your active date, Invoice ID, or status filters.'
                            : showAllInvoices || olderInvoices.length === 0
                              ? 'No invoice records have been uploaded or synced for this company yet.'
                              : 'No invoices found within the last 12 months.'}
                        </p>
                        {hasActiveInvoiceFilters ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setInvoiceIdFilter('');
                              setInvoiceStatusFilter('all');
                              setInvoiceDateFrom('');
                              setInvoiceDateTo('');
                            }}
                            className="mt-4 gap-2"
                          >
                            <X className="h-4 w-4" />
                            Clear Filters
                          </Button>
                        ) : !showAllInvoices && olderInvoices.length > 0 ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setShowAllInvoices(true)}
                            className="mt-4 gap-2"
                          >
                            <History className="h-4 w-4" />
                            View Older Invoices ({olderInvoices.length})
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              {(pendingCancellationRequest || (resolvedCancellation && (resolvedCancellation.isLost || resolvedCancellation.isScheduled))) && (
                <TabsContent value="cancellation-request" className="flex flex-col gap-5 mt-0">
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
                            <Badge className={cn("text-xs font-semibold px-2.5 py-1 border", resolvedCancellation.typeInfo.badgeClass)}>
                              {resolvedCancellation.typeInfo.label}
                            </Badge>
                          )}
                          {!isFranchiseeUser && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setManageCancellationMode('edit_date');
                                  setIsManageCancellationOpen(true);
                                }}
                                className="h-8 text-xs border-rose-200 hover:bg-rose-100/50 text-rose-900 font-medium"
                              >
                                <Edit className="w-3.5 h-3.5 mr-1 text-rose-600" aria-hidden="true" />
                                Edit Date &amp; Details
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setManageCancellationMode('mark_saved');
                                  setIsManageCancellationOpen(true);
                                }}
                                className="h-8 text-xs border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 font-semibold"
                              >
                                <RotateCcw className="w-3.5 h-3.5 mr-1 text-emerald-700" aria-hidden="true" />
                                Mark as Saved
                              </Button>
                            </>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent className="pt-5 pb-5">
                        {resolvedCancellation.isScheduled && (
                          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-start gap-2.5">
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
                    <Card id="cancellation-request-section" className="bg-white border-rose-200/90 shadow-xs overflow-hidden">
                      <CardHeader className="py-4 px-5 bg-rose-50/85 border-b border-rose-200/80 flex flex-row flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start sm:items-center gap-3">
                          <span className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 border border-rose-200/90 shadow-2xs flex items-center justify-center shrink-0">
                            <FileX className="w-5 h-5" />
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <CardTitle className="font-sans text-base sm:text-lg font-bold text-rose-950">
                                Cancellation Request
                              </CardTitle>
                              <Badge variant="outline" className="bg-rose-100 text-rose-900 border-rose-300 text-[10px] uppercase font-bold tracking-wide px-2 py-0.5">
                                {pendingCancellationRequest.statusLabel}
                              </Badge>
                              <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-semibold px-2 py-0.5">
                                Customer Status: Signed
                              </Badge>
                            </div>
                            <p className="text-xs text-rose-900/80 mt-0.5">
                              This cancellation request is tracked separately from the customer&apos;s primary status. The account remains <strong>Signed</strong> until finalized by Customer Success.
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs font-semibold bg-white border-rose-200 text-slate-800 hover:bg-rose-100/50 shadow-2xs"
                            onClick={() => window.open('/customer-success/requests', '_blank')}
                          >
                            <ExternalLink className="w-3.5 h-3.5 mr-1.5 text-[#095c7b]" />
                            Open in CS Requests
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isWithdrawingCancelReq}
                            className="h-8 text-xs font-semibold bg-white border-rose-300 text-rose-700 hover:bg-rose-600 hover:text-white hover:border-rose-600 transition-colors shadow-2xs"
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

                      <CardContent className="p-5 sm:p-6 bg-white space-y-5">
                        {/* Status Preservation Notice */}
                        <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 text-xs text-rose-950">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span>
                              <strong>Pending Customer Success Review:</strong> Services remain active and customer status stays <strong>Signed</strong> while this request is in the retention &amp; review queue.
                            </span>
                          </div>
                          {pendingCancellationRequest.cancellationDate && (
                            <Badge variant="outline" className="bg-white text-rose-800 border-rose-200 text-xs font-semibold shrink-0 w-fit">
                              Target Stop: {safeFormatDate(pendingCancellationRequest.cancellationDate, 'MMM d, yyyy')}
                            </Badge>
                          )}
                        </div>

                        {/* 3-Column Classification Hierarchy */}
                        <div>
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                            Cancellation Classification
                          </h4>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="rounded-xl border border-rose-100 bg-rose-50/30 p-4 flex flex-col justify-between shadow-2xs">
                              <div className="space-y-1.5">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700/80 flex items-center gap-1.5">
                                  <Tag className="w-3.5 h-3.5 text-rose-600" />
                                  Cancellation Theme
                                </span>
                                <div className="text-sm font-bold text-slate-900 pt-0.5">
                                  {pendingCancellationRequest.themeName}
                                </div>
                              </div>
                              <Badge variant="outline" className="w-fit text-[10px] mt-3 bg-white text-rose-700 border-rose-200">
                                Top-Level Theme
                              </Badge>
                            </div>

                            <div className="rounded-xl border border-rose-100 bg-rose-50/30 p-4 flex flex-col justify-between shadow-2xs">
                              <div className="space-y-1.5">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700/80 flex items-center gap-1.5">
                                  <Layers className="w-3.5 h-3.5 text-rose-600" />
                                  Cancellation Category (Why)
                                </span>
                                <div className="text-sm font-bold text-slate-900 pt-0.5">
                                  {pendingCancellationRequest.categoryName}
                                </div>
                              </div>
                              <Badge variant="outline" className="w-fit text-[10px] mt-3 bg-white text-rose-700 border-rose-200">
                                Category / Driver
                              </Badge>
                            </div>

                            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 flex flex-col justify-between shadow-2xs">
                              <div className="space-y-1.5">
                                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                                  <HelpCircle className="w-3.5 h-3.5 text-rose-600" />
                                  Specific Cancellation Reason
                                </span>
                                <div className="text-sm font-bold text-rose-950 pt-0.5">
                                  {pendingCancellationRequest.reasonName}
                                </div>
                              </div>
                              <Badge variant="outline" className="w-fit text-[10px] mt-3 bg-rose-100/80 text-rose-900 border-rose-300 font-semibold">
                                Primary Root Cause
                              </Badge>
                            </div>
                          </div>
                        </div>

                        {/* Request Metadata Grid */}
                        <div>
                          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                            Submission &amp; Timeline Details
                          </h4>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 flex items-start gap-2.5 shadow-2xs">
                              <span className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Calendar className="w-3.5 h-3.5" />
                              </span>
                              <div>
                                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">Requested Stop Date</span>
                                <span className="font-bold text-slate-900 text-xs mt-0.5 block">
                                  {pendingCancellationRequest.cancellationDate
                                    ? safeFormatDate(pendingCancellationRequest.cancellationDate, 'MMM d, yyyy')
                                    : 'Not specified'}
                                </span>
                              </div>
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 flex items-start gap-2.5 shadow-2xs">
                              <span className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <Clock className="w-3.5 h-3.5" />
                              </span>
                              <div>
                                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">Submitted On</span>
                                <span className="font-bold text-slate-900 text-xs mt-0.5 block">
                                  {pendingCancellationRequest.requestedDate
                                    ? safeFormatDate(pendingCancellationRequest.requestedDate, 'MMM d, yyyy')
                                    : 'Recorded on Profile'}
                                </span>
                              </div>
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 flex items-start gap-2.5 shadow-2xs">
                              <span className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <User className="w-3.5 h-3.5" />
                              </span>
                              <div>
                                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">Requested By</span>
                                <span className="font-bold text-slate-900 text-xs mt-0.5 block">
                                  {pendingCancellationRequest.requestedBy || 'Customer / Franchisee'}
                                </span>
                              </div>
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 flex items-start gap-2.5 shadow-2xs">
                              <span className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0 mt-0.5">
                                <User className="w-3.5 h-3.5" />
                              </span>
                              <div>
                                <span className="text-[10px] uppercase font-bold tracking-wider text-slate-400 block">Captured By</span>
                                <span className="font-bold text-slate-900 text-xs mt-0.5 block">
                                  {pendingCancellationRequest.capturedBy || 'Staff User'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Notes Section */}
                        {pendingCancellationRequest.notes && (
                          <div className="rounded-xl border border-rose-200/70 bg-rose-50/25 p-4 text-xs text-slate-800">
                            <span className="text-[10px] uppercase font-bold tracking-wider text-rose-800 flex items-center gap-1.5 mb-1.5">
                              <Clipboard className="w-3.5 h-3.5 text-rose-600" />
                              Cancellation Request Notes
                            </span>
                            <p className="whitespace-pre-wrap leading-relaxed text-slate-700 font-medium">
                              {pendingCancellationRequest.notes}
                            </p>
                          </div>
                        )}

                        {/* Attachments Section */}
                        {pendingCancellationRequest.attachments && pendingCancellationRequest.attachments.length > 0 && (
                          <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 text-xs">
                            <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block mb-2">
                              Supporting Attachments ({pendingCancellationRequest.attachments.length})
                            </span>
                            <div className="flex flex-wrap gap-2">
                              {pendingCancellationRequest.attachments.map((att: { name: string; url: string }, idx: number) => (
                                <a
                                  key={idx}
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-800 hover:bg-rose-50 font-semibold text-xs shadow-2xs transition-colors"
                                >
                                  <FileText className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                  <span className="truncate max-w-[200px]">{att.name}</span>
                                  <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                                </a>
                              ))}
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )}
                </TabsContent>
              )}


            </Tabs>

          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-4 xl:sticky xl:top-6 self-start">
            {/* 1. Quick Actions Card */}
            <Card className="bg-white dark:bg-card border-slate-200/80 shadow-xs">
              <CardHeader className="pb-3 border-b border-slate-100">
                <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                  <Sparkles className="w-4 h-4 text-[#095c7b]" />
                  Quick Actions
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-3.5 space-y-3">
                {(isCompanyProfile || isSignedCustomer(lead)) && (
                  <>
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block px-1">
                        Sales &amp; Billing
                      </span>
                      {(isCompanyProfile && !isFranchiseeRole(userProfile) && ((lead.status as string) === 'Quote Accepted' || (lead.customerStatus as string) === 'Quote Accepted')) && (
                        <Button
                          className="w-full justify-start font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs h-9 text-xs"
                          variant="default"
                          disabled={isReactivatingAsSigned}
                          onClick={handleCompleteReSignAsSigned}
                        >
                          {isReactivatingAsSigned ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                          )}
                          Complete Re-sign (Mark as Signed)
                        </Button>
                      )}
                      {!isLpoNetworkBucket && (
                        <>
                          {canBtn('btnResellSendQuote') && (
                            <Button
                              className="w-full justify-start font-semibold bg-[#095c7b] text-white hover:bg-[#084c66] shadow-xs h-9 text-xs"
                              variant="default"
                              onClick={() => { requireLeadType(() => checkPrimary(async () => { await ensureFranchiseeIdField(); setServiceSelectionMode('Resell'); setIsServiceSelectionOpen(true); })); }}
                            >
                              <Briefcase className="mr-2 h-3.5 w-3.5" />Resell / Send New Quote
                            </Button>
                          )}
                          {canBtn('btnSendMultisiteEmail') && (
                            <Button
                              className="w-full justify-start font-semibold bg-[#095c7b] text-white hover:bg-[#084c66] shadow-xs h-9 text-xs"
                              variant="default"
                              onClick={() => setIsMultisiteEmailDialogOpen(true)}
                            >
                              <Mail className="mr-2 h-3.5 w-3.5" />Send Email
                            </Button>
                          )}
                          {canBtn('btnNotifyAmUpsell') && (
                            <Button
                              className="w-full justify-start bg-white hover:bg-emerald-50/60 font-medium text-emerald-700 border-emerald-200 h-9 text-xs"
                              variant="outline"
                              onClick={() => setIsNotifyUpsellDialogOpen(true)}
                            >
                              <TrendingUp className="mr-2 h-3.5 w-3.5" />Notify AM for Upsell / Resell
                            </Button>
                          )}
                        </>
                      )}
                      {canCreateInvoice && (
                        <Button
                          className="w-full justify-start font-semibold bg-[#095c7b] text-white hover:bg-[#07475f] shadow-xs h-9 text-xs"
                          variant="default"
                          onClick={() => router.push(`/companies/${lead.id}/invoices/create`)}
                        >
                          <Plus className="mr-2 h-3.5 w-3.5" />Create Customer Invoice
                        </Button>
                      )}
                    </div>
                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block px-1">
                        Account Enquiries &amp; Requests
                      </span>
                      {canBtn('btnOrganiseOnboarding') && (
                        <Button className="w-full justify-start font-medium bg-white hover:bg-emerald-50/60 text-emerald-700 border-emerald-200 h-9 text-xs" variant="outline" onClick={() => setIsOnboardingDialogOpen(true)}>
                          <CalendarCheck className="mr-2 h-3.5 w-3.5 text-emerald-600" />Organise Onboarding Request
                        </Button>
                      )}
                      {isCompanyProfile && lead.status !== 'Lost Customer' && canBtn('btnLogAccountsEnquiry') && (
                        <Button
                          className="w-full justify-start font-semibold bg-sky-50/70 hover:bg-sky-100/80 text-[#095c7b] border-[#095c7b]/30 h-9 text-xs transition-colors"
                          variant="outline"
                          onClick={() => setIsLogEnquiryDialogOpen(true)}
                        >
                          <Mail className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />Log Accounts Enquiry
                        </Button>
                      )}
                      {isCompanyProfile && linkedAccountsEnquiries.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block px-1">
                            Linked Accounts Enquiries ({linkedAccountsEnquiries.length})
                          </span>
                          <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                            {linkedAccountsEnquiries.map((enq) => (
                              <Button
                                key={enq.id}
                                variant="outline"
                                className="w-full justify-between font-medium bg-white hover:bg-sky-50/70 text-slate-700 border-slate-200 hover:border-[#095c7b]/40 h-8 text-xs px-2.5"
                                onClick={() => router.push(`/admin/accounts-enquiries?enquiryId=${encodeURIComponent(enq.id)}`)}
                                title={enq.summary || 'Open linked Accounts Enquiry'}
                              >
                                <span className="flex items-center gap-1.5 truncate">
                                  <ExternalLink className="h-3 w-3 text-[#095c7b] shrink-0" />
                                  <span className="truncate">
                                    {enq.invoiceNumber ? `Inv ${enq.invoiceNumber}` : (enq.enquiryType || 'Accounts Enquiry')}
                                  </span>
                                </span>
                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 shrink-0 capitalize">
                                  {String(enq.status || 'open').replace(/_/g, ' ')}
                                </Badge>
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}
                      {activeCsRequest ? (
                        <Button
                          className="w-full justify-between font-semibold bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 hover:border-amber-400 shadow-2xs transition-all h-9 text-xs"
                          variant="outline"
                          onClick={() => setIsActiveCsDialogOpen(true)}
                          title="Click to view, edit, or cancel this active service change request"
                        >
                          <div className="flex items-center gap-2 truncate">
                            <Wrench className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                            <span className="truncate">Service Change Request</span>
                          </div>
                          <Badge variant="outline" className="bg-amber-200/90 text-amber-900 border-amber-400 text-[10px] uppercase font-bold shrink-0">
                            Pending
                          </Badge>
                        </Button>
                      ) : canBtn('btnRequestServiceChange') ? (
                        <Button
                          className="w-full justify-start font-medium bg-white hover:bg-slate-50 text-slate-700 border-slate-200 h-9 text-xs"
                          variant="outline"
                          onClick={() => window.open(`/customer-request/${lead.id}`, '_blank')}
                        >
                          <Wrench className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />Request Service Change
                        </Button>
                      ) : null}
                      {pendingCancellationRequest && (
                        <Button
                          className="w-full justify-between font-semibold bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-300 hover:border-rose-400 shadow-2xs transition-all h-9 text-xs"
                          variant="outline"
                          onClick={() => {
                            setActiveTab('cancellation-request');
                          }}
                          title="Click to open the Cancellation Request tab"
                        >
                          <div className="flex items-center gap-2 truncate">
                            <FileX className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                            <span className="truncate">Cancellation Request</span>
                          </div>
                          <Badge variant="outline" className="bg-rose-200/80 text-rose-900 border-rose-300 text-[10px] uppercase font-bold shrink-0">
                            Pending
                          </Badge>
                        </Button>
                      )}
                    </div>
                  </>
                )}
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block px-1">
                    Activity &amp; Notes
                  </span>
                  {(!isCompanyProfile && !isSignedCustomer(lead) && lead.bucket !== 'lpo_network' && !isLpoLeadProcess && canBtn('btnLogOutcomeCall')) && (
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="w-full inline-block">
                            <Button id="step-post-call-outcome" disabled={!isActionable} className="w-full justify-start font-semibold bg-[#095c7b] hover:bg-[#084c66] text-white h-9 text-xs disabled:opacity-50" variant="default" onClick={() => { setPreSelectedOutcome(''); setDialogProcessMode(false); setShowPostCallDialog(true); }}>
                              <PhoneCall className="mr-2 h-3.5 w-3.5" />Log Outcome / Call
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {!isActionable && (
                          <TooltipContent side="right" className="max-w-xs text-xs bg-slate-900 text-white p-3 shadow-xl">
                            <p className="font-bold text-amber-400">Log Outcome Disabled</p>
                            <p className="mt-1">
                              {['account manager', 'account managers'].includes((userProfile?.activeRole || '').toLowerCase().trim()) && (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim() === 'outbound' ? (
                                'Leads in the Outbound bucket cannot be processed by Account Managers. Switch your active role to Dialer or move the lead to the Account Manager bucket.'
                              ) : (
                                <>You can only log call outcomes for leads assigned to you. Click <strong>Request Lead Assignment</strong> to ask Sales Management to assign this lead to you.</>
                              )}
                            </p>
                          </TooltipContent>
                        )}
                      </Tooltip>
                    </TooltipProvider>
                  )}
                  {canBtn('btnLogNote') && (
                    <Button id="step-log-note-btn" className="w-full justify-start bg-white hover:bg-slate-50 text-slate-700 border-slate-200 h-9 text-xs font-medium" variant="outline" onClick={() => setIsLogNoteOpen(true)}>
                      <ClipboardEdit className="mr-2 h-3.5 w-3.5 text-slate-500" />Log a Note
                    </Button>
                  )}
                </div>
                {!isCompanyProfile && !isSignedCustomer(lead) && canBtn('btnEmailAleyna') && (
                  <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
                    <Button
                      className="w-full justify-start bg-white hover:bg-sky-50/60 text-[#095c7b] border-slate-200 h-9 text-xs font-semibold"
                      variant="outline"
                      onClick={() => openEmailAleyna(isFranchiseeUser ? 'edit_lead' : 'general')}
                    >
                      <Mail className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />Email Aleyna
                    </Button>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        className="w-full justify-start bg-white hover:bg-slate-50 text-slate-700 border-slate-200 h-8 text-[11px] font-medium px-2.5"
                        variant="outline"
                        onClick={() => openEmailAleyna('edit_site', ['Site Address'])}
                        title="Email Aleyna to request a site address edit"
                      >
                        <MapPin className="mr-1.5 h-3 w-3 text-[#095c7b] shrink-0" />
                        <span className="truncate">Edit Site Req.</span>
                      </Button>
                      <Button
                        className="w-full justify-start bg-white hover:bg-rose-50 text-rose-700 border-rose-200 h-8 text-[11px] font-medium px-2.5"
                        variant="outline"
                        onClick={() => openEmailAleyna('delete_lead')}
                        title="Email Aleyna to request lead deletion"
                      >
                        <Trash2 className="mr-1.5 h-3 w-3 text-rose-600 shrink-0" />
                        <span className="truncate">Delete Lead Req.</span>
                      </Button>
                    </div>
                  </div>
                )}
                {isFranchiseeCompanyProfileLocked && (
                  <div className="pt-1.5 border-t border-slate-100">
                    <Button
                      className="w-full justify-start bg-white hover:bg-sky-50/60 text-[#095c7b] border-[#095c7b]/30 h-9 text-xs font-semibold"
                      variant="outline"
                      onClick={() => openRequestProfileChange('Company Details')}
                    >
                      <Mail className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />
                      Request Profile Update (IT)
                    </Button>
                  </div>
                )}

                {/* Collapsible Secondary / Admin / LocalMile / Cancellation Controls */}
                {(() => {
                  const isLocalMileRelevant = Boolean(
                    isCompanyProfile ||
                    localMileStatus?.exists ||
                    lead.hasCreatedJob ||
                    lead.localMileTrialsRemaining !== undefined ||
                    lead.status?.includes('LocalMile') ||
                    lead.customerStatus?.includes('LocalMile') ||
                    (lead.contacts || []).some(c => c.accessToLocalMile === 'yes')
                  );
                  const isLocalMileTrialStopped = Boolean(
                    lead.localMileTrialStopped ||
                    lead.localMileTrialCancelled ||
                    lead.status === 'LocalMile Trial Stopped' ||
                    lead.customerStatus === 'LocalMile Trial Stopped'
                  );
                  const hasSecondaryControls =
                    isLocalMileRelevant ||
                    isCompanyProfile ||
                    isSignedCustomer(lead) ||
                    canReprocessNetSuite1900 ||
                    canReprocessNetSuiteCancellation ||
                    (isLpoNetworkBucket && canBtn('btnCancelCustomerDirectly'));

                  if (!hasSecondaryControls) return null;

                  return (
                    <Collapsible open={showMoreQuickActions} onOpenChange={setShowMoreQuickActions} className="pt-1.5 border-t border-slate-100">
                      <CollapsibleTrigger asChild>
                        <Button variant="ghost" size="sm" className="w-full justify-between h-8 px-2 text-xs font-semibold text-slate-500 hover:text-slate-900 hover:bg-slate-50">
                          <span>Admin, LocalMile &amp; Account Controls</span>
                          {showMoreQuickActions ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        </Button>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="pt-2 space-y-2">
                        {canReprocessNetSuite1900 && (
                          <Button
                            className="w-full justify-start font-medium bg-sky-50/70 hover:bg-sky-100/80 text-[#095c7b] border-[#095c7b]/30 h-8 text-xs"
                            variant="outline"
                            onClick={() => {
                              setReprocess1900InitialScf(null);
                              setIsReprocess1900Open(true);
                            }}
                          >
                            <RefreshCw className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />Reprocess Quote / Signup (API 1900)
                          </Button>
                        )}
                        {canReprocessNetSuiteCancellation && (isLostCustomerOrLead(lead) || Boolean((lead as any).cancellationDate || (lead as any).cancellationdate || (lead as any).cancellationReason || (lead as any).cancellationTheme)) && (
                          <Button
                            className="w-full justify-start font-medium bg-rose-50/70 hover:bg-rose-100/80 text-rose-700 border-rose-200 h-8 text-xs"
                            variant="outline"
                            onClick={() => setIsReprocessCancellationOpen(true)}
                          >
                            <RefreshCw className="mr-2 h-3.5 w-3.5 text-rose-600" />Reprocess Cancellation (API 2514)
                          </Button>
                        )}
                        {(isCompanyProfile || isSignedCustomer(lead)) && canBtn('btnResendSignupConfirmation') && (
                          <Button className="w-full justify-start font-medium bg-white hover:bg-slate-50 text-slate-700 border-slate-200 h-8 text-xs" variant="outline" onClick={() => { setResendScfId(undefined); setIsServiceSelectionOpen(true); setServiceSelectionMode('Confirm Signup'); }}>
                            <Mail className="mr-2 h-3.5 w-3.5 text-slate-500" />Resend Signup Confirmation
                          </Button>
                        )}

                        {isLocalMileRelevant && (canBtn('btnTransferLocalMile') || canBtn('btnStopFreeTrial') || canBtn('btnDeactivateLocalMile')) && (
                          <div className="space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block px-1">
                              LocalMile Controls
                            </span>
                            {canBtn('btnTransferLocalMile') && (
                              <Button
                                className="w-full justify-start bg-white hover:bg-slate-50 text-slate-700 border-slate-200 font-medium h-8 text-xs"
                                variant="outline"
                                onClick={() => setIsTransferLocalMileOpen(true)}
                              >
                                <ArrowRightLeft className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />
                                Transfer from Prior Account
                              </Button>
                            )}
                            {!isLocalMileTrialStopped && canBtn('btnStopFreeTrial') && (
                              <Button
                                className="w-full justify-start bg-white hover:bg-amber-50 text-amber-800 border-amber-200 font-medium h-8 text-xs"
                                variant="outline"
                                onClick={() => setStopTrialType('LocalMile')}
                              >
                                <AlertTriangle className="mr-2 h-3.5 w-3.5 text-amber-600" />
                                Stop Free Trial
                              </Button>
                            )}
                            {!isCancelledInLocalMile && canBtn('btnDeactivateLocalMile') && (
                              <Button
                                className="w-full justify-start bg-white hover:bg-rose-50 text-rose-700 border-rose-200 font-medium h-8 text-xs"
                                variant="outline"
                                onClick={() => setIsDeactivateLocalMileOpen(true)}
                              >
                                <ShieldOff className="mr-2 h-3.5 w-3.5 text-rose-600" />
                                Deactivate LocalMile
                              </Button>
                            )}
                          </div>
                        )}

                        {(isCompanyProfile || isLpoNetworkBucket) && (
                          <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
                            {!isLostCustomerOrLead(lead) ? (
                              <>
                                {isCompanyProfile && !isLpoNetworkBucket && canBtn('btnRequestCancellation') && (
                                  <Button
                                    className="w-full justify-start bg-white hover:bg-amber-50 text-amber-800 border-amber-200 font-medium h-8 text-xs"
                                    variant="outline"
                                    onClick={() => {
                                      setCancelMode('request');
                                      setIsCancelDialogOpen(true);
                                    }}
                                  >
                                    <FileX className="mr-2 h-3.5 w-3.5 text-amber-600" />
                                    Request Cancellation
                                  </Button>
                                )}
                                {canBtn('btnCancelCustomerDirectly') && (
                                  <Button
                                    className="w-full justify-start bg-white hover:bg-destructive/10 text-destructive border-destructive/20 font-medium h-8 text-xs"
                                    variant="outline"
                                    onClick={() => {
                                      setCancelMode('cancel');
                                      setIsCancelDialogOpen(true);
                                    }}
                                  >
                                    <FileX className="mr-2 h-3.5 w-3.5 text-destructive" />
                                    {isCompanyProfile || isSignedCustomer(lead) ? 'Cancel Customer Directly' : 'Mark LPO Lead as Lost'}
                                  </Button>
                                )}
                              </>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="text-xs text-center py-1.5 px-3 bg-slate-50 rounded-lg text-muted-foreground border border-slate-200/80">
                                  Status: {lead.customerStatus || lead.status || 'Lost Customer'}
                                </div>
                                {isLpoNetworkBucket &&
                                  !(lead.isChildLead || (lead.parentLeadId && lead.parentLeadId !== lead.id)) &&
                                  canBtn('btnCancelCustomerDirectly') &&
                                  siblingLeads.some((s) => s.id !== lead.id && !isLostCustomerOrLead(s)) && (
                                    <Button
                                      className="w-full justify-start bg-white hover:bg-destructive/10 text-destructive border-destructive/20 font-medium h-8 text-xs"
                                      variant="outline"
                                      onClick={() => {
                                        setCancelMode('children_only');
                                        setIsCancelDialogOpen(true);
                                      }}
                                    >
                                      <FileX className="mr-2 h-3.5 w-3.5 text-destructive shrink-0" />
                                      <span className="truncate">
                                        Mark Active Children Lost ({siblingLeads.filter((s) => s.id !== lead.id && !isLostCustomerOrLead(s)).length})
                                      </span>
                                    </Button>
                                  )}
                              </div>
                            )}
                          </div>
                        )}
                      </CollapsibleContent>
                    </Collapsible>
                  );
                })()}
              </CardContent>
            </Card>

            {/* 2. Consolidated Client & Booking Links Card (Compact 1-Click Copy + Progressive Disclosure) */}
            {!isFranchiseeRole(userProfile) && (
              <Card className="bg-white dark:bg-card border-slate-200/80 shadow-xs">
                <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
                  <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
                    <LinkIcon className="w-4 h-4 text-[#095c7b]" />
                    Client &amp; Booking Links
                  </CardTitle>
                  {userProfile?.activeRole?.toLowerCase() !== 'user' && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-slate-400 hover:text-slate-700 rounded-full" title="How to use booking links">
                          <HelpCircle className="h-4 w-4" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-72 p-3 text-xs space-y-2">
                        <p className="font-bold text-slate-900 flex items-center gap-1.5">
                          <Info className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                          How to use client links
                        </p>
                        <p className="text-slate-600 leading-relaxed">
                          <strong>Copy Link:</strong> Copy the URL to share directly with a client in chat or SMS.
                        </p>
                        <p className="text-slate-600 leading-relaxed">
                          <strong>Placeholders:</strong> Use the merge tags in email templates; they automatically resolve when sending.
                        </p>
                      </PopoverContent>
                    </Popover>
                  )}
                </CardHeader>
                <CardContent className="pt-3.5 space-y-3">
                  {/* Assigned Account Manager */}
                  <div className="flex items-center justify-between p-2.5 bg-slate-50/80 border border-slate-200/60 rounded-xl">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                      <User className="h-3.5 w-3.5 text-[#095c7b]" />
                      <span>Account Manager</span>
                    </div>
                    <span className="text-xs font-bold text-slate-900">
                      {lead.accountManagerAssigned || 'Unassigned'}
                    </span>
                  </div>

                  {!isCompanyProfile && canBtn('btnScheduleAppointment') && (
                    <Button className="w-full bg-[#095c7b] hover:bg-[#084c66] text-white font-semibold shadow-xs h-9 text-xs" onClick={() => setIsScheduleAppointmentOpen(true)}>
                      <CalendarIcon className="mr-2 h-3.5 w-3.5" />Schedule Appointment
                    </Button>
                  )}

                  {/* 1-Click Quick Copy Chips */}
                  {userProfile?.activeRole?.toLowerCase() !== 'user' && (() => {
                    const regLink = lead.localMileRegistrationLink || (lead.id ? `${window.location.origin}/localmile-registration/${encryptLeadId(lead.id)}` : '');
                    const contactBookingUrl = lead.bookingUrlId ? `${window.location.origin}/book/${lead.bookingUrlId}` : '';
                    const generalBookingUrl = lead.generalBookingUrlId ? `${window.location.origin}/book/${lead.generalBookingUrlId}` : '';

                    return (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 gap-1.5">
                          {lead.bucket !== 'lpo_network' && !isLpoLeadProcess && regLink && (
                            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-slate-200/80 bg-white hover:bg-slate-50/80 transition-colors">
                              <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5 truncate">
                                <Star className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                                LocalMile Registration
                              </span>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-xs font-semibold text-[#095c7b] hover:bg-[#095c7b]/10"
                                onClick={() => {
                                  navigator.clipboard.writeText(regLink);
                                  toast({ title: 'Copied', description: 'LocalMile registration link copied to clipboard.' });
                                }}
                              >
                                <Clipboard className="w-3 h-3 mr-1" />
                                Copy
                              </Button>
                            </div>
                          )}

                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-slate-200/80 bg-white hover:bg-slate-50/80 transition-colors">
                            <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5 truncate">
                              <Calendar className="w-3.5 h-3.5 text-[#095c7b] shrink-0" />
                              Contact Booking Link
                            </span>
                            {contactBookingUrl ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-xs font-semibold text-[#095c7b] hover:bg-[#095c7b]/10"
                                onClick={() => {
                                  navigator.clipboard.writeText(contactBookingUrl);
                                  toast({ title: 'Copied', description: 'Contact booking link copied to clipboard.' });
                                }}
                              >
                                <Clipboard className="w-3 h-3 mr-1" />
                                Copy
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">Not generated</span>
                            )}
                          </div>

                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-slate-200/80 bg-white hover:bg-slate-50/80 transition-colors">
                            <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5 truncate">
                              <LinkIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              General Booking Link
                            </span>
                            {generalBookingUrl ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-xs font-semibold text-[#095c7b] hover:bg-[#095c7b]/10"
                                onClick={() => {
                                  navigator.clipboard.writeText(generalBookingUrl);
                                  toast({ title: 'Copied', description: 'General booking link copied to clipboard.' });
                                }}
                              >
                                <Clipboard className="w-3 h-3 mr-1" />
                                Copy
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">Not generated</span>
                            )}
                          </div>
                        </div>

                        {/* Progressive Disclosure for Full URLs & Merge Tags */}
                        <Collapsible open={showLinkDetails} onOpenChange={setShowLinkDetails}>
                          <CollapsibleTrigger asChild>
                            <Button variant="ghost" size="sm" className="w-full justify-between h-7 px-2 text-[11px] font-semibold text-slate-500 hover:text-slate-800">
                              <span>{showLinkDetails ? 'Hide URLs & Merge Tags' : 'View Full URLs & Email Merge Tags'}</span>
                              {showLinkDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            </Button>
                          </CollapsibleTrigger>
                          <CollapsibleContent className="pt-2 space-y-2.5 border-t border-slate-100 mt-1">
                            {lead.bucket !== 'lpo_network' && !isLpoLeadProcess && regLink && (
                              <div className="space-y-1">
                                <div className="flex justify-between items-center">
                                  <span className="text-[11px] font-medium text-slate-600">LocalMile Tag</span>
                                  <code className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono select-all">
                                    {'{{Lead.LocalMileRegistrationLink}}'}
                                  </code>
                                </div>
                                <Input readOnly value={regLink} className="h-7 text-[11px] bg-slate-50/70 border-slate-200 font-mono" />
                              </div>
                            )}
                            <div className="space-y-1">
                              <div className="flex justify-between items-center">
                                <span className="text-[11px] font-medium text-slate-600">Contact Booking Tag</span>
                                <code className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono select-all">
                                  {'{{Lead.ContactBookingLink}}'}
                                </code>
                              </div>
                              {contactBookingUrl ? (
                                <Input readOnly value={contactBookingUrl} className="h-7 text-[11px] bg-slate-50/70 border-slate-200 font-mono" />
                              ) : (
                                <p className="text-[11px] text-slate-400 italic">Assign an AM &amp; schedule an appointment to generate.</p>
                              )}
                            </div>
                            <div className="space-y-1">
                              <div className="flex justify-between items-center">
                                <span className="text-[11px] font-medium text-slate-600">General Booking Tag</span>
                                <code className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono select-all">
                                  {'{{Lead.GeneralBookingLink}}'}
                                </code>
                              </div>
                              {generalBookingUrl ? (
                                <Input readOnly value={generalBookingUrl} className="h-7 text-[11px] bg-slate-50/70 border-slate-200 font-mono" />
                              ) : (
                                <p className="text-[11px] text-slate-400 italic">Assign an AM &amp; schedule an appointment to generate.</p>
                              )}
                            </div>
                          </CollapsibleContent>
                        </Collapsible>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            )}

            {/* 3. Bucket Allocation Card (Collapsible) */}
            {userProfile?.activeRole?.toLowerCase() !== 'user' && (
              <Collapsible open={isBucketCardOpen} onOpenChange={setIsBucketCardOpen}>
                <Card className="bg-white dark:bg-card border-slate-200/80 shadow-xs overflow-hidden">
                  <CollapsibleTrigger asChild>
                    <CardHeader className="py-3 px-4 border-b border-slate-100 flex flex-row items-center justify-between space-y-0 cursor-pointer hover:bg-slate-50/60 transition-colors">
                      <CardTitle className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                        <Move className="w-4 h-4 text-[#095c7b]" />
                        Bucket &amp; Ownership
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="bg-[#095c7b]/10 text-[#095c7b] font-bold text-[11px] px-2 py-0.5">
                          {
                            lead.bucket === 'lpo_network' ? 'LPO Network' :
                              lead.bucket === 'multisite' ? 'MultiSite' :
                                lead.bucket === 'inbound' ? 'Inbound' :
                                  lead.bucket === 'account_manager' ? 'Account Manager' :
                                    lead.bucket === 'customer_success' ? 'Customer Success' :
                                      lead.bucket === 'nurture' ? 'Nurture' :
                                        lead.bucket === 'marketing' ? 'Marketing' :
                                          lead.bucket === 'lpo_plus' ? 'LPO.Plus' :
                                            lead.fieldSales ? 'Field Sales' : 'Outbound'
                          }
                        </Badge>
                        {isBucketCardOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                      </div>
                    </CardHeader>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <CardContent className="pt-3.5 pb-4 px-4 space-y-3">
                      {canBtn('btnChangeBucket') && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-semibold text-slate-500">Change Bucket</span>
                          <Select value={lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')} onValueChange={handleBucketChange}>
                            <SelectTrigger className="w-full h-8 text-xs bg-white border-slate-200 shadow-2xs">
                              <SelectValue placeholder="Select bucket" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="lpo_network">LPO Network</SelectItem>
                              <SelectItem value="in_review">In Review</SelectItem>
                              <SelectItem value="multisite">MultiSite</SelectItem>
                              <SelectItem value="inbound">Inbound</SelectItem>
                              <SelectItem value="outbound">Outbound</SelectItem>
                              <SelectItem value="field_sales">Field Sales</SelectItem>
                              <SelectItem value="account_manager">Account Manager</SelectItem>
                              <SelectItem value="customer_success">Customer Success</SelectItem>
                              <SelectItem value="nurture">Nurture</SelectItem>
                              <SelectItem value="marketing">Marketing</SelectItem>
                              <SelectItem value="lpo_plus" disabled={!isAccountOrSalesManager(userProfile, isSuperAdmin) && (lead.status === 'Lost' || lead.customerStatus === 'Lost' || lead.status === 'Lost Customer' || lead.customerStatus === 'Lost Customer' || lead.status?.toLowerCase().includes('lost') || lead.customerStatus?.toLowerCase().includes('lost'))}>LPO.Plus</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                      {(lead.bucket === 'account_manager' || lead.bucket === 'inbound' || lead.bucket === 'multisite') && (
                        <div className="flex flex-col gap-1.5 pt-2.5 border-t border-slate-100">
                          <span className="text-xs font-semibold text-slate-700">
                            Account Manager: <strong className="text-slate-900">{lead.accountManagerAssigned || 'Unassigned'}</strong>
                          </span>
                          {canBtn('btnReassignLead') ? (
                            <Select value={lead.accountManagerAssigned || undefined} onValueChange={handleAccountManagerChange}>
                              <SelectTrigger className="w-full h-8 text-xs bg-white border-slate-200 shadow-2xs">
                                <SelectValue placeholder="Assign AM" />
                              </SelectTrigger>
                              <SelectContent>
                                {accountManagers.length === 0 && (
                                  <SelectItem value="none" disabled>No Account Managers found</SelectItem>
                                )}
                                {accountManagers.map(am => (
                                  <SelectItem key={am} value={am}>{am}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            canBtn('btnRequestLeadAssignment') && (
                              <Button variant="outline" size="sm" className="w-full h-8 text-xs bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/30 hover:bg-[#095c7b]/20 font-medium" onClick={() => setIsRequestAssignmentOpen(true)}>
                                Request Lead Assignment
                              </Button>
                            )
                          )}
                        </div>
                      )}

                      {lead.bucket === 'customer_success' && (
                        <div className="flex flex-col gap-1.5 pt-2.5 border-t border-slate-100">
                          <span className="text-xs font-semibold text-slate-700">
                            Customer Success: <strong className="text-slate-900">{lead.customerSuccessAssigned || 'Unassigned'}</strong>
                          </span>
                          <Select value={lead.customerSuccessAssigned || undefined} onValueChange={handleCustomerSuccessChange}>
                            <SelectTrigger className="w-full h-8 text-xs bg-white border-slate-200 shadow-2xs">
                              <SelectValue placeholder="Assign CS" />
                            </SelectTrigger>
                            <SelectContent>
                              {csReps.length === 0 && (
                                <SelectItem value="none" disabled>No CS reps found</SelectItem>
                              )}
                              {csReps.map(cs => (
                                <SelectItem key={cs} value={cs}>{cs}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            )}

            {/* 4. Marketing & Nurture Card (Collapsible to prevent vertical crowding) */}
            {!isFranchiseeRole(userProfile) && (
              <Collapsible open={isMarketingCardOpen} onOpenChange={setIsMarketingCardOpen}>
                <Card className="bg-white dark:bg-card border-slate-200/80 shadow-xs overflow-hidden">
                  <CollapsibleTrigger asChild>
                    <CardHeader className="py-3 px-4 border-b border-slate-100 flex flex-row items-center justify-between space-y-0 cursor-pointer hover:bg-slate-50/60 transition-colors">
                      <CardTitle className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                        <TrendingUp className="w-4 h-4 text-[#095c7b]" />
                        Marketing &amp; Nurture
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px] font-semibold bg-slate-50 text-slate-600 border-slate-200">
                          {(lead as any).nurtureStatus === 'active' || lead.bucket === 'nurture' ? 'Active' : 'Manage'}
                        </Badge>
                        {isMarketingCardOpen ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
                      </div>
                    </CardHeader>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <CardContent className="pt-3.5 pb-4 px-4 space-y-3">
                      {canBtn('btnAddToMarketingList') && (
                        <Button
                          className="w-full justify-start bg-white hover:bg-slate-50 border-slate-200 text-slate-700 font-medium h-8 text-xs"
                          variant="outline"
                          onClick={() => requireLeadType(() => setIsMarketingListDialogOpen(true))}
                        >
                          <ListFilter className="mr-2 h-3.5 w-3.5 text-[#095c7b]" />Add to Marketing List
                        </Button>
                      )}
                      <div className="pt-1">
                        <LeadNurtureCard
                          leadId={lead.id}
                          leadData={lead}
                          onRefreshLead={refreshLeadData}
                        />
                      </div>
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            )}

          </div>

        </main>
      </div>
      <CancelCustomerDialog
        isOpen={isCancelDialogOpen}
        onOpenChange={setIsCancelDialogOpen}
        lead={lead}
        mode={cancelMode}
        onSuccess={(updates) => {
          if (updates) {
            setLead(prev => prev ? { ...prev, ...updates } : prev);
          }
        }}
      />
      <LogEnquiryDialog
        open={isLogEnquiryDialogOpen}
        onOpenChange={(open) => {
          setIsLogEnquiryDialogOpen(open);
          if (!open) {
            fetchLinkedAccountsEnquiries();
          }
        }}
        source="customer_profile"
        preselectedCustomer={lead ? {
          leadId: lead.id,
          netsuiteId: (lead as any).netsuiteId,
          companyName: lead.companyName,
          franchisee: (lead as any).franchisee || (lead as any).franchiseeName,
          contactName: lead.contacts?.[0]?.name,
          contactEmail: lead.customerServiceEmail || lead.contacts?.[0]?.email,
          contactPhone: lead.customerPhone || lead.contacts?.[0]?.phone,
          monthlySpend: Number((lead as any).monthlySpend || (lead as any).mrr || 0),
          currentFuelSurchargeRate: Number((lead as any).serviceFuelSurchargeValue || 32.8),
        } : null}
      />
      <NotifyUpsellDialog
        company={lead as any}
        isOpen={isNotifyUpsellDialogOpen}
        onOpenChange={setIsNotifyUpsellDialogOpen}
      />

      <Dialog open={isResetPasswordDialogOpen} onOpenChange={setIsResetPasswordDialogOpen}>
        <DialogContent className="max-w-md p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <Key className="w-5 h-5 text-[#095c7b]" />
              Reset LPO.Plus Password
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 mt-1">
              Set a new password for <strong>{lead?.contacts?.[0]?.email || lead?.customerServiceEmail || 'this user'}</strong>. This will update their login password and send a reset notification email.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">Account Email (Username)</Label>
              <Input
                value={lead?.contacts?.[0]?.email || lead?.customerServiceEmail || ''}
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

      <MapModal isOpen={!!selectedAddress} onClose={() => setSelectedAddress(null)} address={selectedAddress || ''} />
      <LogNoteDialog lead={lead} onNoteLogged={handleNoteLogged} isOpen={isLogNoteOpen} onOpenChange={setIsLogNoteOpen} collectionName={isCompanyProfile ? 'companies' : 'leads'} />
      <EditNoteDialog lead={lead} note={noteToEdit} onNoteUpdated={handleNoteUpdated} isOpen={isEditNoteOpen} onOpenChange={setIsEditNoteOpen} collectionName={isCompanyProfile ? 'companies' : 'leads'} />
      <ServiceSelectionDialog isOpen={isServiceSelectionOpen} onOpenChange={setIsServiceSelectionOpen} lead={lead} mode={serviceSelectionMode} onSuccess={refreshLeadData} scfId={resendScfId} />
      {canReprocessNetSuite1900 && (
        <ReprocessNetSuite1900Dialog
          isOpen={isReprocess1900Open}
          onOpenChange={setIsReprocess1900Open}
          lead={lead}
          contacts={contacts}
          scfs={scfLinks}
          initialScf={reprocess1900InitialScf}
          onSuccess={refreshLeadData}
        />
      )}
      {canReprocessNetSuiteCancellation && (
        <ReprocessNetSuiteCancellationDialog
          isOpen={isReprocessCancellationOpen}
          onOpenChange={setIsReprocessCancellationOpen}
          lead={lead}
          isCompanyProfile={isCompanyProfile}
          onSuccess={refreshLeadData}
        />
      )}
      <MissingScfDialog
        isOpen={isMissingScfAlertOpen}
        onOpenChange={setIsMissingScfAlertOpen}
        leadName={lead.companyName || (lead as any).name || 'this lead'}
        onUploadManualScf={() => {
          setManualScfTargetId(undefined);
          setIsManualScfUploadOpen(true);
        }}
        onSendDigitalScf={() => {
          requireLeadType(() => checkPrimary(async () => {
            await ensureFranchiseeIdField();
            setServiceSelectionMode('Quote');
            setIsServiceSelectionOpen(true);
          }));
        }}
      />
      <AlertDialog open={isAcceptedQuoteWarningOpen} onOpenChange={setIsAcceptedQuoteWarningOpen}>
        <AlertDialogContent className="w-[calc(100vw-32px)] sm:max-w-xl bg-white dark:bg-slate-900 rounded-2xl border-slate-200/80 dark:border-slate-800 p-6 shadow-2xl gap-5">
          <AlertDialogHeader className="space-y-3 text-left">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200/70 dark:bg-emerald-950/50 dark:border-emerald-800/60 shrink-0">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              </div>
              <AlertDialogTitle className="text-lg font-semibold text-[#095c7b] dark:text-sky-400 leading-snug">
                Quote Already Accepted
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              <strong className="font-semibold text-slate-900 dark:text-slate-100">{lead.companyName || (lead as any).name || 'This lead'}</strong> already has an accepted Service Commencement Form (SCF){' '}
              {lead.scfAcceptedAt || scfLinks.some(s => s.status === 'Accepted') ? (
                <>on <strong className="font-semibold text-slate-800 dark:text-slate-200">{safeFormatDate(lead.scfAcceptedAt || scfLinks.find(s => s.status === 'Accepted')?.acceptedAt, 'PPp')}</strong></>
              ) : ''}.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/50 p-4 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
            <p className="font-semibold text-slate-900 dark:text-slate-100 text-xs tracking-tight">
              Recommended Next Steps:
            </p>
            <ul className="space-y-2 text-slate-600 dark:text-slate-400 leading-relaxed">
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#095c7b] shrink-0" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-800 dark:text-slate-200">Proceed to Signup:</strong> Finalize customer onboarding in NetSuite / ShipMate and mark the lead as Won without creating a duplicate SCF.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-800 dark:text-slate-200">Send Direct Email:</strong> To send next steps or onboarding emails without generating new contracts, click on the contact&apos;s email address.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-slate-800 dark:text-slate-200">Create Revised Quote:</strong> If the customer requested different rates or services and requires a brand-new proposal.
                </span>
              </li>
            </ul>
          </div>

          <AlertDialogFooter className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2.5 pt-1">
            <AlertDialogCancel
              onClick={() => setIsAcceptedQuoteWarningOpen(false)}
              className="w-full sm:w-auto mt-0 bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:text-slate-900"
            >
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsAcceptedQuoteWarningOpen(false);
                setResendScfId(undefined);
                setServiceSelectionMode('Quote');
                setIsServiceSelectionOpen(true);
              }}
              className="w-full sm:w-auto bg-white text-slate-700 border-slate-300 hover:bg-slate-50 hover:text-slate-900"
            >
              Create Revised Quote
            </Button>
            <AlertDialogAction
              onClick={() => {
                setIsAcceptedQuoteWarningOpen(false);
                setResendScfId(undefined);
                setServiceSelectionMode('Signup');
                setIsServiceSelectionOpen(true);
              }}
              className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#064258] text-white shadow-sm"
            >
              <Briefcase className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
              Proceed to Signup
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ManualScfUploadDialog
        isOpen={isManualScfUploadOpen}
        onOpenChange={setIsManualScfUploadOpen}
        lead={lead}
        defaultScfId={manualScfTargetId}
        pendingScfs={scfLinks}
        onSuccess={async () => {
          await refreshLeadData();
          getScfRecords(lead.id).then(records => setScfLinks(records)).catch(console.error);
          requireLeadType(() => checkPrimary(async () => {
            await ensureFranchiseeIdField();
            setServiceSelectionMode('Signup');
            setIsServiceSelectionOpen(true);
          }));
        }}
      />
      <ManageServicesDialog isOpen={isManageServicesOpen} onOpenChange={setIsManageServicesOpen} lead={lead} onSuccess={refreshLeadData} />

      <LocalMileAccessDialog
        isOpen={isLocalMileDialogOpen}
        onOpenChange={(open) => {
          setIsLocalMileDialogOpen(open);
          if (!open) setPreselectedLocalMileContactId(null);
        }}
        lead={lead}
        collectionName={isCompanyProfile ? 'companies' : 'leads'}
        preselectedContactId={preselectedLocalMileContactId}
        onConfirm={handleLocalMileConfirm}
      />
      <ReactivateLocalMileDialog
        isOpen={isReactivateLocalMileOpen}
        onOpenChange={setIsReactivateLocalMileOpen}
        lead={lead}
        localMileStatus={localMileStatus}
        onSuccess={async () => {
          await fetchLocalMileStatus();
          await refreshLeadData();
        }}
      />
      <DeactivateLocalMileDialog
        isOpen={isDeactivateLocalMileOpen}
        onOpenChange={setIsDeactivateLocalMileOpen}
        lead={lead}
        localMileStatus={localMileStatus}
        onSuccess={async () => {
          await fetchLocalMileStatus();
          await refreshLeadData();
        }}
      />
      <TransferLocalMileDialog
        isOpen={isTransferLocalMileOpen}
        onOpenChange={setIsTransferLocalMileOpen}
        lead={lead}
        onSuccess={async () => {
          await fetchLocalMileStatus();
          await refreshLeadData();
        }}
      />
      <ShipMateAccessDialog isOpen={isShipMateDialogOpen} onOpenChange={setIsShipMateDialogOpen} lead={lead} onConfirm={handleShipMateConfirm} />
      <RtaShipMateStatusDialog
        open={rtaStatusModalMode !== null}
        onOpenChange={(open) => {
          if (!open) setRtaStatusModalMode(null);
        }}
        mode={rtaStatusModalMode || 'deactivate'}
        companyId={lead.id}
        companyName={lead.companyName}
        nsId={lead.id}
        triggeredBy={userProfile?.displayName || userProfile?.name || userProfile?.email || 'Staff User'}
        requestOnly={!canBtn('btnManageRtaStatus')}
        requesterInfo={{
          uid: user?.uid || userProfile?.uid,
          name: userProfile?.displayName || userProfile?.name || user?.displayName || userProfile?.email || 'Staff User',
          email: user?.email || userProfile?.email,
          role: String(userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''),
        }}
        onSuccess={async (nowDeactivated) => {
          setIsRtaDeactivated(nowDeactivated);
          await refreshLeadData();
        }}
      />
      <Dialog open={!!stopTrialType} onOpenChange={(open) => { if (!open) { setStopTrialType(null); setStopTrialReason(''); } }}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-900">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Stop {stopTrialType} Free Trial
            </DialogTitle>
            <DialogDescription className="text-slate-600 pt-1">
              {isCompanyProfile || (lead.status as string) === 'Signed' || (lead.customerStatus as string) === 'Signed' || lead.status === 'Won' || lead.customerStatus === 'Won' ? (
                <>Are you sure you want to stop the <strong>{stopTrialType}</strong> free trial for signed customer <strong>{lead.companyName || 'this customer'}</strong>? This will cancel their remaining free trials without affecting their <strong>Signed</strong> status.</>
              ) : (
                <>Are you sure you want to stop the <strong>{stopTrialType}</strong> free trial for <strong>{lead.companyName || 'this customer'}</strong>? This will change the status to <strong>{stopTrialType === 'LocalMile' ? 'LocalMile Trial Stopped' : 'ShipMate Trial Stopped'}</strong>.</>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-3">
            <div className="grid gap-2">
              <label htmlFor="stop-trial-reason" className="text-xs font-semibold text-slate-700">
                Reason / Notes (Optional)
              </label>
              <Textarea
                id="stop-trial-reason"
                placeholder="Provide details on why the free trial is being stopped..."
                value={stopTrialReason}
                onChange={(e) => setStopTrialReason(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => { setStopTrialType(null); setStopTrialReason(''); }} disabled={isStoppingTrial}>
              Cancel
            </Button>
            <Button
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
              onClick={handleConfirmStopTrial}
              disabled={isStoppingTrial}
            >
              {isStoppingTrial ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Stopping...
                </>
              ) : (
                `Stop ${stopTrialType} Trial`
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {(isSignedCustomer(lead) ? canEditSignedCustomerAddress(userProfile, isSuperAdmin) : !isFranchiseeRole(userProfile)) && (
        <EditAddressDialog lead={lead} isOpen={isAddressDialogOpen} onOpenChange={setIsAddressDialogOpen} onLeadUpdated={(updates) => setLead(prev => ({ ...prev, ...updates }))} userProfile={userProfile} isSuperAdmin={isSuperAdmin} />
      )}
      <EmailAleynaDialog
        lead={lead}
        isOpen={isEmailAleynaOpen}
        onOpenChange={setIsEmailAleynaOpen}
        initialRequestType={aleynaRequestType}
        initialEditSections={aleynaEditSections}
        currentAddress={fullAddressStr}
        isCompanyProfile={isCompanyProfile}
      />
      <RequestCompanyProfileChangeDialog
        company={lead}
        isOpen={isRequestProfileChangeOpen}
        onOpenChange={setIsRequestProfileChangeOpen}
        initialSection={requestProfileChangeSection}
      />
      <RequestCompanyIdentityChangeDialog
        company={lead}
        isOpen={isRequestIdentityChangeOpen}
        onOpenChange={setIsRequestIdentityChangeOpen}
        initialFocus={requestIdentityChangeFocus}
      />
      <EditPostalAddressDialog
        lead={lead}
        isOpen={isPostalAddressDialogOpen}
        onOpenChange={setIsPostalAddressDialogOpen}
        onLeadUpdated={(updates) => setLead(prev => ({ ...prev, ...updates }))}
        isCompany={isCompanyProfile}
        onAddressesUpdated={handleAddressSaved}
      />
      <SofDialog
        lead={lead}
        isOpen={isSofDialogOpen}
        onOpenChange={setIsSofDialogOpen}
        onLeadUpdated={(updates) => setLead(prev => ({ ...prev, ...updates }))}
        onOpenManualUpload={!isFranchiseeRole(userProfile) ? () => {
          setIsSofDialogOpen(false)
          setIsManualSofUploadOpen(true)
        } : undefined}
      />
      <ManualSofUploadDialog lead={lead} isOpen={isManualSofUploadOpen} onOpenChange={setIsManualSofUploadOpen} onLeadUpdated={(updates) => setLead(prev => ({ ...prev, ...updates }))} />
      <ManageAdditionalAddressesDialog
        leadId={lead.id}
        isCompany={isCompanyProfile}
        addressToEdit={additionalAddressToEdit}
        isOpen={isAdditionalAddressDialogOpen}
        onOpenChange={setIsAdditionalAddressDialogOpen}
        onAddressSaved={handleAddressSaved}
      />
      <Dialog open={isViewerOpen} onOpenChange={setIsViewerOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Call Transcript</DialogTitle>
          </DialogHeader>
          {selectedTranscript && (
            <TranscriptViewer
              transcript={selectedTranscript}
              leadId={lead.id}
              leadName={lead.companyName || 'Unknown'}
              onAnalysisComplete={(analysis) => {
                setLead(prev => {
                  const updatedTranscripts = prev.transcripts?.map(t =>
                    t.id === selectedTranscript.id ? { ...t, analysis } : t
                  ) || [];
                  return { ...prev, transcripts: updatedTranscripts };
                });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <DiscoveryQuestionsDialog lead={lead} onSave={handleDiscoverySave} isOpen={isDiscoveryQuestionsOpen} onOpenChange={setIsDiscoveryQuestionsOpen} />
      <ReassignCallDialog
        open={!!reassignCallTarget}
        onOpenChange={(open) => !open && setReassignCallTarget(null)}
        target={reassignCallTarget}
        onCompleted={() => {
          if (!reassignCallTarget) return;
          const removedId = reassignCallTarget.activityId;
          setLead((prev) => ({
            ...prev,
            activity: (prev.activity || []).filter((a) => a.id !== removedId),
          }));
          setReassignCallTarget(null);
        }}
      />

      <Dialog open={isOperatorsModalOpen} onOpenChange={setIsOperatorsModalOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Operators for {franchiseeDetails?.name || lead.franchisee || 'Franchisee'}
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
              Suburb Mappings for {franchiseeDetails?.name || lead.franchisee || 'Franchisee'}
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
      <ScheduleAppointmentDialog
        lead={lead}
        isOpen={isScheduleAppointmentOpen}
        onOpenChange={setIsScheduleAppointmentOpen}
        accountManagers={accountManagers}
        onAssignAccountManager={handleAccountManagerChange}
        onContactAdded={(newContact) => {
          setLead(prev => {
            const updatedContacts = prev.contacts ? prev.contacts.map(c => newContact.isPrimary ? { ...c, isPrimary: false } : c) : [];
            return { ...prev, contacts: [...updatedContacts, newContact] };
          });
          refreshLead(true);
        }}
      />
      <Dialog open={isAddingContact} onOpenChange={setIsAddingContact}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Contact</DialogTitle>
          </DialogHeader>
          <AddContactForm
            leadId={lead.id}
            onContactAdded={(newContact) => {
              setLead(prev => {
                const updatedContacts = prev.contacts ? prev.contacts.map(c => newContact.isPrimary ? { ...c, isPrimary: false } : c) : [];
                return { ...prev, contacts: [...updatedContacts, newContact] };
              });
              setIsAddingContact(false);
              refreshLead(true);
            }}
            collectionName={isCompanyProfile ? 'companies' : 'leads'}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!contactToEdit}
        onOpenChange={(open) => {
          if (!open) {
            setContactToEdit(null);
            setEditContactPortalResult(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Contact</DialogTitle>
          </DialogHeader>
          {contactToEdit && (
            <EditContactForm
              leadId={lead.id}
              contact={contactToEdit}
              isSignedCustomer={isCompanyProfile || isSignedCustomer(lead)}
              portalAccessOverride={editContactPortalResult}
              onContactUpdated={(updated) => {
                setLead(prev => {
                  const updatedContacts = prev.contacts ? prev.contacts.map(c => {
                    if (c.id === updated.id) return updated;
                    if (updated.isPrimary) return { ...c, isPrimary: false };
                    return c;
                  }) : [];
                  return { ...prev, contacts: updatedContacts };
                });
                refreshLead(true);
              }}
              onClose={() => {
                setContactToEdit(null);
                setEditContactPortalResult(null);
              }}
              collectionName={isCompanyProfile ? 'companies' : 'leads'}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={isEditLeadDialogOpen} onOpenChange={setIsEditLeadDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {isCompanyProfile ? 'Company' : 'Lead'} Details</DialogTitle>
          </DialogHeader>
          <EditLeadForm
            lead={lead}
            onLeadUpdated={handleLeadUpdated}
            isSignedCustomer={isCompanyProfile || isSignedCustomer(lead)}
            onRequestIdentityChange={() => {
              setIsEditLeadDialogOpen(false);
              openRequestIdentityChange('both');
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog open={isEditInvoicingRulesOpen} onOpenChange={setIsEditInvoicingRulesOpen}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-800">
              <Receipt className="w-4 h-4 text-[#095c7b]" />
              Edit Invoicing &amp; Fee Rules
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Configure customer payment terms, admin fee exemption, fuel surcharge settings, and Customer PO#. Restricted to Admin and Finance roles.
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
              <Label className="text-xs font-semibold text-slate-700">Invoice Terms</Label>
              <Input
                value={invoiceTermsDraft}
                onChange={e => setInvoiceTermsDraft(e.target.value)}
                placeholder="e.g. Net 15 Days"
                className="h-8 text-xs mt-1 bg-white border-slate-300"
              />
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
              <p className="text-[10px] text-slate-500 mt-1">
                If set to <strong>No</strong>, fuel surcharge is not added to invoices for this customer.
              </p>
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
      <Dialog open={isEmailDialogOpen} onOpenChange={(open) => { if (!open) resetEmailDialog(); }}>
        <DialogContent className="max-w-3xl bg-card border w-full max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary" />
              <span>Send Dynamic Template Email</span>
            </DialogTitle>
            <DialogDescription className="text-xs flex items-center justify-between gap-2 flex-wrap">
              <span>Choose a marketing template to email directly to <strong>{targetEmailAddress}</strong>.</span>
              {targetEmailAddress && (() => {
                const targetContact = contacts.find(c => c.email?.toLowerCase().trim() === targetEmailAddress.toLowerCase().trim());
                return (
                  <EmailVerificationBadge
                    status={targetContact?.verificationStatus}
                    score={targetContact?.verificationScore}
                    verifiedAt={targetContact?.verifiedAt}
                    onVerify={() => handleVerifySingleEmail(targetContact || { email: targetEmailAddress })}
                    loading={!!verifyingEmails[targetEmailAddress?.toLowerCase().trim()]}
                    size="sm"
                  />
                );
              })()}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 border-y my-2">
            {isDialerUser ? (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1.5">
                <Label className="text-xs font-semibold text-slate-700 block">Sender (Account Manager)</Label>
                <div className="flex items-center gap-2">
                  <User className="h-4 w-4 text-[#095c7b] shrink-0" />
                  <span className="font-semibold text-slate-900">
                    {lead.accountManagerAssigned || lead.salesRepAssigned || 'Account Manager'}
                  </span>
                  <span className="text-slate-500 font-mono text-[11px]">
                    &lt;{accountManagerEmail || 'sales@mailplus.com.au'}&gt;
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 italic">
                  Emails sent by dialers are dispatched on behalf of the lead&apos;s assigned Account Manager.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-slate-700">Send From</Label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setSenderType('default')}
                    className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-all text-center ${senderType === 'default'
                      ? 'bg-primary border-primary text-white shadow-sm'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    onClick={() => setSenderType('me')}
                    disabled={!user?.email || !user.email.endsWith('@mailplus.com.au')}
                    className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-all text-center ${!user?.email || !user.email.endsWith('@mailplus.com.au')
                      ? 'opacity-40 cursor-not-allowed bg-slate-100 border-slate-200 text-slate-400'
                      : senderType === 'me'
                        ? 'bg-primary border-primary text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    title={user?.email ? `Send as ${user.email}` : 'Log in using @mailplus.com.au to enable'}
                  >
                    My Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setSenderType('custom')}
                    className={`px-3 py-1.5 rounded-md text-[11px] font-semibold border transition-all text-center ${senderType === 'custom'
                      ? 'bg-primary border-primary text-white shadow-sm'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                  >
                    Custom
                  </button>
                </div>
                {senderType === 'default' && (() => {
                  const role = userProfile?.activeRole ? userProfile.activeRole.toLowerCase() : '';
                  const isMatchedRole =
                    role.includes('account manager') ||
                    role.includes('sales manager') ||
                    role.includes('customer success') ||
                    role.includes('customer service') ||
                    role.includes('marketing manager');
                  const userEmail = user?.email || userProfile?.email;
                  const defaultEmail = (isMatchedRole && userEmail && userEmail.endsWith('@mailplus.com.au'))
                    ? userEmail
                    : 'customerservice@mailplus.com.au';
                  return (
                    <p className="text-[10px] text-slate-500 italic mt-1">
                      Email will be dispatched from: <strong className="text-slate-600">{defaultEmail}</strong>
                    </p>
                  );
                })()}
                {senderType === 'me' && user?.email && (
                  <p className="text-[10px] text-slate-500 italic mt-1">
                    Email will be dispatched from your account: <strong className="text-slate-600">{user.email}</strong>
                  </p>
                )}
                {senderType === 'custom' && (
                  <div className="space-y-1.5 mt-2 animate-in fade-in duration-200">
                    <Input
                      type="email"
                      placeholder="e.g., info@mailplus.com.au"
                      value={customSenderEmail}
                      onChange={(e) => setCustomSenderEmail(e.target.value)}
                      className="bg-slate-50 text-xs h-8 border-slate-200 focus-visible:ring-primary focus-visible:ring-offset-0"
                    />
                    <p className="text-[9px] text-slate-400">
                      Address must end with <strong className="text-slate-500">@mailplus.com.au</strong>.
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-slate-700">Email Template</Label>
              <Select value={selectedTemplateId} onValueChange={setSelectedTemplateId}>
                <SelectTrigger className="bg-slate-50 text-xs">
                  <SelectValue placeholder="Choose a layout template..." />
                </SelectTrigger>
                <SelectContent>
                  {groupedTemplates.map((group: any) => (
                    <SelectGroup key={group.campaignId}>
                      <SelectLabel className="font-bold text-[10px] uppercase text-slate-400 bg-slate-100/50 px-2 py-1">
                        {group.campaignName}
                      </SelectLabel>
                      {group.templates.map((t: any) => (
                        <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Open Tracking Notification Checkbox */}
            <div className="flex items-center space-x-2 bg-slate-50 border border-slate-200 rounded-md p-3">
              <Checkbox
                id="notifyOnOpenDynamicTemplate"
                checked={emailNotifyOnOpen}
                onCheckedChange={(checked) => setEmailNotifyOnOpen(!!checked)}
              />
              <div className="grid gap-1 leading-none">
                <label
                  htmlFor="notifyOnOpenDynamicTemplate"
                  className="text-xs font-semibold leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 flex items-center gap-1.5 cursor-pointer text-slate-800"
                >
                  <Bell className="h-3.5 w-3.5 text-[#095c7b]" />
                  Notify me (In-App & Email Alert) when recipient opens this email
                </label>
                <p className="text-[11px] text-slate-500">
                  You will receive a notification and inbox alert when this template email is opened.
                </p>
              </div>
            </div>

            {selectedTemplateId && (
              <div className="bg-slate-50 border rounded-lg p-3 space-y-4 animate-in fade-in duration-200">
                {/* Dynamic Placeholders Insertion (Hidden for Dialers) */}
                {!isDialerUser && (
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Dynamic Placeholders</span>
                    <div className="flex flex-wrap gap-1.5 p-2 bg-white rounded-lg border">
                      {[
                        { label: 'Contact Name', placeholder: '{{Contact.Name}}' },
                        { label: 'First Name', placeholder: '{{Contact.FirstName}}' },
                        { label: 'Company Name', placeholder: '{{Company.Name}}' },
                        { label: 'Sales Rep', placeholder: '{{SalesRep.Name}}' },
                        { label: 'Franchisee', placeholder: '{{Franchisee.Name}}' },
                        { label: 'Franchisee Contact Name', placeholder: '{{Franchisee.MainContact}}' },
                        { label: 'Franchisee Email', placeholder: '{{Franchisee.Email}}' },
                        { label: 'Franchisee Mobile', placeholder: '{{Franchisee.Mobile}}' },
                        { label: 'Scheduled Service Date', placeholder: '{{Schedule.ServiceDate}}' },
                        { label: 'Remaining Trials', placeholder: '{{Trials.Remaining}}' },
                        { label: 'Prospect ID', placeholder: '{{Prospect.ProspectPlusID}}' },
                        { label: 'AM Name', placeholder: '{{AccountManager.Name}}' },
                        { label: 'AM Mobile', placeholder: '{{AccountManager.Mobile}}' },
                        { label: 'AM Calendly', placeholder: '{{AccountManager.Calendly}}' },
                        { label: 'Logged-In User Name', placeholder: '{{CurrentUser.Name}}' },
                        { label: 'Logged-In User AirCall Number', placeholder: '{{CurrentUser.AirCallNumber}}' },
                        { label: 'Current Fuel Surcharge Rate', placeholder: '{{FuelSurcharge.Rate}}' },
                        { label: 'Contact Booking Link', placeholder: '{{Lead.ContactBookingLink}}' },
                        { label: 'General Booking Link', placeholder: '{{Lead.GeneralBookingLink}}' },
                        { label: 'City', placeholder: '{{Lead.City}}' },
                        { label: 'Public SCF Link', placeholder: '{{Lead.SCFLink}}' },
                        { label: 'Standing Order Form Link', placeholder: '{{Lead.StandingOrderFormLink}}' },
                        { label: 'LocalMile Registration Link', placeholder: '{{Lead.LocalMileRegistrationLink}}' },
                        { label: 'LocalMile Activation Link', placeholder: '{{Lead.LocalMileActivationLink}}' },
                        { label: 'LocalMile Security Code', placeholder: '{{Lead.LocalMileSecurityCode}}' },
                        { label: 'Accept URL', placeholder: '{{acceptUrl}}' },
                        { label: 'Receiver Name', placeholder: '{{Receiver.Name}}' },
                        { label: 'Receiver Company Name', placeholder: '{{Receiver.CompanyName}}' },
                        { label: 'Receiver Full Address', placeholder: '{{Receiver.FullAddress}}' },
                        { label: 'Ticket Number', placeholder: '{{Ticket.Number}}' },
                        { label: 'Tracking ID', placeholder: '{{Tracking.ID}}' },
                        { label: 'Package Code', placeholder: '{{Packages.Code}}' },
                        { label: 'Connote Number', placeholder: '{{Packages.ConnoteNumber}}' },
                        { label: 'Unsubscribe Link', placeholder: '{{unsubscribe_link}}' },
                        { label: 'Service Table', placeholder: '{{Service.Table}}' },
                        { label: 'Product Table', placeholder: '{{Product.Table}}' },
                      ].map((ph) => (
                        <button
                          key={ph.placeholder}
                          type="button"
                          onClick={() => {
                            const subjectInput = document.getElementById('email-subject-input') as HTMLInputElement;
                            if (document.activeElement === subjectInput) {
                              const start = subjectInput.selectionStart || 0;
                              const end = subjectInput.selectionEnd || 0;
                              const text = subjectInput.value;
                              const before = text.substring(0, start);
                              const after = text.substring(end, text.length);
                              setEmailSubject(before + ph.placeholder + after);
                              setTimeout(() => {
                                subjectInput.focus();
                                subjectInput.setSelectionRange(start + ph.placeholder.length, start + ph.placeholder.length);
                              }, 0);
                            } else if (typeof window !== 'undefined' && (window as any).__iframeEditorInsert) {
                              if (ph.placeholder === '{{Service.Table}}') {
                                (window as any).__iframeEditorInsert(serviceTableHtml);
                              } else if (ph.placeholder === '{{Product.Table}}') {
                                (window as any).__iframeEditorInsert(productTableHtml);
                              } else {
                                (window as any).__iframeEditorInsert(ph.placeholder);
                              }
                            }
                          }}
                          className="text-[10px] font-medium bg-slate-50 text-slate-700 px-2 py-1 rounded border hover:bg-slate-100 transition-colors shadow-sm"
                        >
                          + {ph.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Product Table Selection settings (Hidden for Dialers) */}
                {!isDialerUser && (
                  <div className="space-y-2 border rounded-lg p-3 bg-white">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Product Table Settings</span>
                      <Select value={pricePlan} onValueChange={(val) => {
                        setPricePlan(val);
                        const planProds = products.filter(p => p.pricePlan === val);
                        setSelectedProducts(planProds.map(p => p.id));
                      }}>
                        <SelectTrigger className="w-[160px] h-8 text-xs bg-slate-50">
                          <SelectValue placeholder="Price Plan" />
                        </SelectTrigger>
                        <SelectContent>
                          {availablePricePlans.map(plan => (
                            <SelectItem key={plan} value={plan}>{plan}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    {productsLoading ? (
                      <div className="flex justify-center py-2"><Loader className="h-4 w-4" /></div>
                    ) : products.filter(p => p.pricePlan === pricePlan).length === 0 ? (
                      <p className="text-[11px] text-muted-foreground">No products found for this plan.</p>
                    ) : (
                      <div className="max-h-48 overflow-y-auto rounded-md border text-xs">
                        <Table>
                          <TableHeader className="bg-slate-50">
                            <TableRow>
                              <TableHead className="w-[40px] p-2 text-center">Include</TableHead>
                              <TableHead className="p-2">Product</TableHead>
                              <TableHead className="p-2">Weight</TableHead>
                              <TableHead className="p-2 text-right">Base Price</TableHead>
                              <TableHead className="p-2 text-right">Total</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {(() => {
                              const filtered = products.filter(p => p.pricePlan === pricePlan);
                              const sorted = [...filtered].sort((a, b) => {
                                const parseWeight = (p: any) => {
                                  const weightStr = String(p.productWeight || p.weightRange || p.weight || '');
                                  const match = weightStr.match(/(\d+(?:\.\d+)?)\s*kg/i);
                                  return match ? parseFloat(match[1]) : 999;
                                };
                                return parseWeight(a) - parseWeight(b);
                              });
                              return sorted.map(product => {
                                const isChecked = selectedProducts.includes(product.id);
                                const basePrice = Number(product.salesPriceIncGst || Number(product.salesPriceExcGst || 0) * 1.1);
                                const surchargePerc = surchargeRates ? (product.deliverySpeed?.toLowerCase() === 'premium' ? surchargeRates.premium : (product.deliverySpeed?.toLowerCase() === 'express' ? surchargeRates.express : 0)) : 12.5;
                                const surchargeAmt = basePrice * (surchargePerc / 100);
                                const totalVal = basePrice + surchargeAmt;
                                return (
                                  <TableRow key={product.id}>
                                    <TableCell className="p-2 text-center">
                                      <Checkbox
                                        id={`prod-${product.id}`}
                                        checked={isChecked}
                                        onCheckedChange={() => {
                                          setSelectedProducts(prev =>
                                            isChecked ? prev.filter(id => id !== product.id) : [...prev, product.id]
                                          );
                                        }}
                                      />
                                    </TableCell>
                                    <TableCell className="p-2 font-medium">{product.name || product.id}</TableCell>
                                    <TableCell className="p-2">{product.productWeight || '-'}</TableCell>
                                    <TableCell className="p-2 text-right">${basePrice.toFixed(2)}</TableCell>
                                    <TableCell className="p-2 text-right font-bold">${totalVal.toFixed(2)}</TableCell>
                                  </TableRow>
                                );
                              });
                            })()}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Email Editor</span>
                  <div className="bg-white rounded-lg shadow-md border overflow-hidden flex flex-col w-full">
                    {/* Interactive Email Header */}
                    <div className="border-b bg-slate-50 px-6 py-4 text-xs text-muted-foreground shrink-0 space-y-2.5 text-left">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-700 w-16 inline-block">From:</span>
                        <span className="text-slate-800 font-medium">
                          {isDialerUser ? (
                            accountManagerEmail ? `${lead.accountManagerAssigned || lead.salesRepAssigned || 'Account Manager'} <${accountManagerEmail}>` : 'sales@mailplus.com.au'
                          ) : (
                            senderType === 'me' && user?.email ? user.email : senderType === 'custom' && customSenderEmail ? customSenderEmail : 'outbound@mailplus.com.au'
                          )}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-700 w-16 inline-block">To:</span>
                        <Input
                          value={targetEmailAddress}
                          onChange={(e) => setTargetEmailAddress(e.target.value)}
                          placeholder="recipient@example.com (comma separated for multiple)"
                          className="flex-1 bg-white text-xs h-7 border-slate-200 focus-visible:ring-primary focus-visible:ring-offset-0 py-1 px-2"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-700 w-16 inline-block">CC:</span>
                        <Input
                          value={emailCcAddress}
                          onChange={(e) => setEmailCcAddress(e.target.value)}
                          placeholder="cc@example.com (comma separated)"
                          className="flex-1 bg-white text-xs h-7 border-slate-200 focus-visible:ring-primary focus-visible:ring-offset-0 py-1 px-2"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-700 w-16 inline-block">BCC:</span>
                        <Input
                          value={emailBccAddress}
                          onChange={(e) => setEmailBccAddress(e.target.value)}
                          placeholder="bcc@example.com (comma separated)"
                          className="flex-1 bg-white text-xs h-7 border-slate-200 focus-visible:ring-primary focus-visible:ring-offset-0 py-1 px-2"
                        />
                      </div>

                      {lead.contacts && lead.contacts.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-dashed border-slate-200 mt-1">
                          <span className="text-[10px] text-slate-500 font-semibold mr-1">Quick Add Contact Email:</span>
                          {lead.contacts.filter((c: any) => !isContactEmpty(c)).map((contact: any) => {
                            if (!contact.email) return null;
                            return (
                              <div key={contact.id || contact.email} className="inline-flex items-center gap-1 bg-slate-200/60 hover:bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded text-[10px] transition-colors border border-slate-300">
                                <span className="font-medium">{contact.name || contact.email}</span>
                                <div className="flex gap-1 border-l pl-1 ml-1 border-slate-300">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const current = targetEmailAddress.trim();
                                      if (!current) setTargetEmailAddress(contact.email);
                                      else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(contact.email.toLowerCase())) {
                                        setTargetEmailAddress(current + ', ' + contact.email);
                                      }
                                    }}
                                    className="hover:text-primary font-bold px-0.5 text-slate-600 hover:scale-105 transition-transform"
                                    title="Add to To"
                                  >
                                    To
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const current = emailCcAddress.trim();
                                      if (!current) setEmailCcAddress(contact.email);
                                      else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(contact.email.toLowerCase())) {
                                        setEmailCcAddress(current + ', ' + contact.email);
                                      }
                                    }}
                                    className="hover:text-primary font-bold px-0.5 text-slate-600 hover:scale-105 transition-transform"
                                    title="Add to CC"
                                  >
                                    CC
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const current = emailBccAddress.trim();
                                      if (!current) setEmailBccAddress(contact.email);
                                      else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(contact.email.toLowerCase())) {
                                        setEmailBccAddress(current + ', ' + contact.email);
                                      }
                                    }}
                                    className="hover:text-primary font-bold px-0.5 text-slate-600 hover:scale-105 transition-transform"
                                    title="Add to BCC"
                                  >
                                    BCC
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {accountManagerEmail && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-dashed border-slate-200 mt-1">
                          <span className="text-[10px] text-slate-500 font-semibold mr-1">Quick Add Account Manager Email:</span>
                          <div className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded text-[10px] transition-colors border border-blue-200">
                            <span className="font-medium">{lead.accountManagerAssigned} ({accountManagerEmail})</span>
                            <div className="flex gap-1 border-l pl-1 ml-1 border-blue-200">
                              <button
                                type="button"
                                onClick={() => {
                                  const current = targetEmailAddress.trim();
                                  if (!current) setTargetEmailAddress(accountManagerEmail);
                                  else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(accountManagerEmail.toLowerCase())) {
                                    setTargetEmailAddress(current + ', ' + accountManagerEmail);
                                  }
                                }}
                                className="hover:text-primary font-bold px-0.5 text-blue-600 hover:scale-105 transition-transform"
                                title="Add to To"
                              >
                                To
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const current = emailCcAddress.trim();
                                  if (!current) setEmailCcAddress(accountManagerEmail);
                                  else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(accountManagerEmail.toLowerCase())) {
                                    setEmailCcAddress(current + ', ' + accountManagerEmail);
                                  }
                                }}
                                className="hover:text-primary font-bold px-0.5 text-blue-600 hover:scale-105 transition-transform"
                                title="Add to CC"
                              >
                                CC
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const current = emailBccAddress.trim();
                                  if (!current) setEmailBccAddress(accountManagerEmail);
                                  else if (!current.split(',').map(s => s.trim().toLowerCase()).includes(accountManagerEmail.toLowerCase())) {
                                    setEmailBccAddress(current + ', ' + accountManagerEmail);
                                  }
                                }}
                                className="hover:text-primary font-bold px-0.5 text-blue-600 hover:scale-105 transition-transform"
                                title="Add to BCC"
                              >
                                BCC
                              </button>
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1 mt-1 border-t border-dashed border-slate-200">
                        <span className="font-semibold text-slate-700 w-16 inline-block">Subject:</span>
                        <Input
                          value={emailSubject}
                          onChange={(e) => setEmailSubject(e.target.value)}
                          placeholder="Enter subject line..."
                          className="flex-1 bg-white text-xs h-7 border-slate-200 focus-visible:ring-primary focus-visible:ring-offset-0 py-1 px-2"
                          id="email-subject-input"
                        />
                      </div>
                    </div>

                    {/* Email Body Wrapper */}
                    <div className="border-t bg-white min-h-[400px] flex flex-col relative overflow-hidden">
                      {editableEmailBody ? (
                        <VisualIframeEditor
                          body={editableEmailBody}
                          setBody={setEditableEmailBody}
                          primaryColor="#095c7b"
                          fontFamily="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
                          readOnly={false}
                        />
                      ) : (
                        <div className="flex-1 flex items-center justify-center p-4">
                          <span className="text-xs text-muted-foreground">No preview available</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Attachments Section */}
                <div className="space-y-2 border-t pt-3">
                  <div className="flex justify-between items-center">
                    <Label className="text-xs font-bold uppercase text-slate-400 tracking-wider">Attachments</Label>
                    <label className="text-xs font-semibold text-[#095c7b] hover:text-[#053647] cursor-pointer flex items-center gap-1">
                      {isUploadingAttachment ? (
                        <Loader className="h-3.5 w-3.5" />
                      ) : (
                        <Paperclip className="h-3.5 w-3.5" />
                      )}
                      <span>{isUploadingAttachment ? 'Uploading...' : 'Attach File'}</span>
                      <input
                        type="file"
                        onChange={handleAttachmentUpload}
                        className="hidden"
                        disabled={isUploadingAttachment}
                      />
                    </label>
                  </div>
                  {emailAttachments.length > 0 && (
                    <div className="space-y-1 bg-white p-2 rounded-lg border">
                      {emailAttachments.map((file, idx) => (
                        <div key={idx} className="flex justify-between items-center text-xs text-slate-700 py-0.5 px-1 hover:bg-slate-50 rounded">
                          <span className="truncate max-w-[85%]">{file.name}</span>
                          <button
                            type="button"
                            onClick={() => removeAttachment(file.url)}
                            className="text-slate-400 hover:text-red-500 p-0.5"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={resetEmailDialog}>
              Cancel
            </Button>
            <Button
              onClick={handleSendSingleEmail}
              disabled={!selectedTemplateId || isSendingEmail}
              size="sm"
              className="bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
            >
              {isSendingEmail ? (
                <>
                  <Loader className="h-3 w-3 mr-1" />
                  Sending...
                </>
              ) : (
                'Dispatch Email'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={isFranchiseeLookupOpen} onOpenChange={setIsFranchiseeLookupOpen}>
        <DialogContent className="max-w-md bg-card border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="h-5 w-5 text-primary" />
              <span>Territory Lookup Results</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select a matching franchisee based on the lead&apos;s address ({lead.address?.city}, {lead.address?.state} {lead.address?.zip}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 border-y my-2">
            <div className="flex items-center justify-between px-1 flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAllFranchiseesInLookup(!showAllFranchiseesInLookup)}
              >
                {showAllFranchiseesInLookup ? "Use Territory Matches" : "Override Allocation"}
              </Button>
              <a
                href="https://www.google.com/maps/d/u/0/viewer?mid=1e_RgzePD6wt0nZk914tH_7EuUn5nDzc&ll=-27.839471796496163%2C136.78205268750003&z=5"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-primary hover:underline flex items-center gap-1"
              >
                View Franchisee Map
              </a>
            </div>
            {isLookingUpFranchisee ? (
              <div className="flex items-center justify-center py-8">
                <Loader className="w-6 h-6 text-primary animate-spin" />
              </div>
            ) : (
              <div className="space-y-3">
                <Input
                  placeholder="Search franchisee by name or email..."
                  value={lookupSearchQuery}
                  onChange={(e) => setLookupSearchQuery(e.target.value)}
                  className="mb-1"
                />
                {(showAllFranchiseesInLookup ? allFranchisees : franchiseeMatches).filter((f: any) => {
                  const query = lookupSearchQuery.toLowerCase();
                  return (f.name || '').toLowerCase().includes(query) || (f.email || '').toLowerCase().includes(query);
                }).length > 0 ? (
                  <ScrollArea className="h-48 text-sm">
                    <div className="space-y-2 pr-4">
                      {(showAllFranchiseesInLookup ? allFranchisees : franchiseeMatches)
                        .filter((f: any) => {
                          const query = lookupSearchQuery.toLowerCase();
                          return (f.name || '').toLowerCase().includes(query) || (f.email || '').toLowerCase().includes(query);
                        })
                        .map((f: any) => (
                          <div key={f.id || f.internalId} className="p-3 border rounded-lg flex items-center justify-between hover:bg-muted/50 transition-colors">
                            <div>
                              <p className="font-semibold text-foreground">{f.name}</p>
                              <p className="text-xs text-muted-foreground">{f.email}</p>
                            </div>
                            <Button size="sm" onClick={() => handleFranchiseeSelection(f)}>Select</Button>
                          </div>
                        ))
                      }
                    </div>
                  </ScrollArea>
                ) : (
                  <p className="text-sm text-center text-muted-foreground py-8">
                    {lookupSearchQuery
                      ? "No matching franchisees found."
                      : (showAllFranchiseesInLookup ? "No franchisees available." : "No matching franchisees found in the territory.")
                    }
                  </p>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsFranchiseeLookupOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isMultiFranchiseeSetupOpen} onOpenChange={setIsMultiFranchiseeSetupOpen}>
        <DialogContent className="max-w-md bg-card border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Share2 className="h-5 w-5 text-primary" />
              <span>Setup Multi-Franchisee Routing</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Select the servicing franchisees who should receive isolated sibling leads. The parent lead will be assigned to MailPlus Pty. Ltd (435).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 border-y my-2">
            <div className="space-y-2">
              <Label className="text-sm font-semibold">Select Servicing Franchisees</Label>
              <Input
                placeholder="Search franchisee..."
                value={franchiseeSearchQuery}
                onChange={(e) => setFranchiseeSearchQuery(e.target.value)}
                className="mb-2"
              />
            </div>
            <ScrollArea className="h-48 text-sm">
              <div className="space-y-2 pr-4">
                {allFranchisees
                  .filter((f: any) => (f.name || '').toLowerCase().includes(franchiseeSearchQuery.toLowerCase()))
                  .map((f: any) => {
                    const isSelected = selectedFranchiseesForSetup.some(sf => sf.id === f.id || sf.id === f.internalId);
                    const fId = f.internalId || f.id;
                    return (
                      <div key={fId} className="flex items-center space-x-3 p-2 rounded hover:bg-muted/50 transition-colors">
                        <Checkbox
                          id={`f-${fId}`}
                          checked={isSelected}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setSelectedFranchiseesForSetup(prev => [...prev, { id: fId, name: f.name }]);
                            } else {
                              setSelectedFranchiseesForSetup(prev => prev.filter(sf => sf.id !== fId));
                            }
                          }}
                        />
                        <Label htmlFor={`f-${fId}`} className="flex-1 cursor-pointer font-medium">
                          {f.name}
                        </Label>
                      </div>
                    );
                  })}
              </div>
            </ScrollArea>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setIsMultiFranchiseeSetupOpen(false)} disabled={isSettingUpMultiFranchisee}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSetupMultiFranchisee}
              disabled={isSettingUpMultiFranchisee || selectedFranchiseesForSetup.length === 0}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {isSettingUpMultiFranchisee ? <Loader className="mr-2 h-4 w-4" /> : null}
              Configure Routing
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <OrganiseOnboardingDialog
        open={isOnboardingDialogOpen}
        onOpenChange={setIsOnboardingDialogOpen}
        lead={lead}
        onSuccess={() => {
          toast({ title: "Success", description: "Onboarding request submitted successfully." });
        }}
      />
      <ResolvePendingItemsModal
        isOpen={pendingItemsModalOpen}
        onClose={() => {
          setPendingItemsModalOpen(false);
          setPendingStatusCallback(null);
        }}
        leadName={lead.companyName || 'Lead'}
        targetStatus={pendingLostStatus}
        pendingAppointments={pendingAppts}
        pendingTasks={pendingTasks}
        onConfirm={async (apptResolutions, taskResolutions) => {
          const author = user?.displayName || user?.email || 'System';
          await resolvePendingItemsForLead(lead.id, apptResolutions, taskResolutions, author);
          setPendingItemsModalOpen(false);
          if (pendingStatusCallback) {
            const cb = pendingStatusCallback;
            setPendingStatusCallback(null);
            await cb();
          }
        }}
      />
      <DialerInsightsDialog
        open={dialerInsightsOpen}
        onOpenChange={setDialerInsightsOpen}
        data={pendingDialData}
        onConfirmDial={() => {
          if (pendingDialData) {
            executeCall(pendingDialData.leadId || lead.id, pendingDialData.phoneNumber || '');
          }
        }}
      />
      <Dialog open={!!selectedShipMateJob} onOpenChange={(open) => !open && setSelectedShipMateJob(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900 font-bold">
              <Package className="w-5 h-5 text-sky-600" />
              ShipMate Job Details: {selectedShipMateJob?.jobId}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Complete details and raw payload recorded from the ShipMate platform.
            </DialogDescription>
          </DialogHeader>
          {selectedShipMateJob && (
            <div className="space-y-4 py-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border">
                <div>
                  <span className="text-muted-foreground block font-medium">Job ID:</span>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="font-mono font-bold">{selectedShipMateJob.jobId}</span>
                    <CopyButton textToCopy={selectedShipMateJob.jobId} className="h-5 w-5" />
                  </div>
                </div>
                <div>
                  <span className="text-muted-foreground block font-medium">Customer ID:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{selectedShipMateJob.customerId}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-medium">Platform:</span>
                  <Badge variant="secondary" className="font-mono text-[10px] mt-0.5">
                    {selectedShipMateJob.platform || 'ShipMate'}
                  </Badge>
                </div>
                <div>
                  <span className="text-muted-foreground block font-medium">Date Created:</span>
                  <span className="mt-0.5 block">{safeFormatDate(selectedShipMateJob.dateCreated, 'PPP')}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-medium">Scheduled Date:</span>
                  <span className="mt-0.5 block">{safeFormatDate(selectedShipMateJob.dateScheduled, 'PPP')}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-medium">Status:</span>
                  <Badge variant="outline" className="capitalize font-semibold text-[10px] mt-0.5">
                    {selectedShipMateJob.status || 'created'}
                  </Badge>
                </div>
              </div>

              <div>
                <Label className="text-xs font-semibold mb-1.5 block">Raw Payload JSON</Label>
                <pre className="bg-slate-950 text-slate-50 font-mono text-[11px] p-3 rounded-lg overflow-x-auto max-h-64 border">
                  {JSON.stringify(selectedShipMateJob.rawPayload || selectedShipMateJob, null, 2)}
                </pre>
              </div>
            </div>
          )}
          <DialogFooter className="pt-3 border-t flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setSelectedShipMateJob(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage Cancellation (Edit Date / Details or Mark as Saved) */}
      {!isFranchiseeUser && resolvedCancellation && (resolvedCancellation.isLost || resolvedCancellation.isScheduled) && (
        <ManageCancellationDialog
          open={isManageCancellationOpen}
          onOpenChange={setIsManageCancellationOpen}
          leadId={lead.id}
          companyName={lead.companyName || 'Customer'}
          currentStatus={resolvedCancellation.isScheduled ? 'Scheduled' : 'Cancelled'}
          initialMode={manageCancellationMode}
          initialCancellationDate={resolvedCancellation.cancellationDate || undefined}
          initialThemeId={resolvedCancellation.raw.themeId || undefined}
          initialWhyId={resolvedCancellation.raw.whyId || undefined}
          initialReasonId={resolvedCancellation.raw.reasonId || undefined}
          initialCancellationType={(lead as any).cancellationType || undefined}
          initialNotes={resolvedCancellation.statusReason || undefined}
          cancellationThemes={cancellationThemes}
          onSuccess={async () => {
            try {
              const compSnap = await getDoc(doc(firestore, 'companies', lead.id));
              if (compSnap.exists()) {
                setLead({ id: compSnap.id, ...compSnap.data() } as Lead);
              } else {
                const leadSnap = await getDoc(doc(firestore, 'leads', lead.id));
                if (leadSnap.exists()) {
                  setLead({ id: leadSnap.id, ...leadSnap.data() } as Lead);
                }
              }
            } catch { }
          }}
        />
      )}

      {/* Edit Loss & Cancellation Reason Dialog */}
      <Dialog open={!isFranchiseeUser && isEditingLossReason} onOpenChange={setIsEditingLossReason}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-900">
              <FileX className="w-5 h-5 text-rose-600" />
              Edit Loss &amp; Cancellation Details
            </DialogTitle>
            <DialogDescription>
              Select the Cancellation Theme, Category, and Specific Reason for this record.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <LossReasonPicker
              cancellationThemes={cancellationThemes}
              selectedThemeId={editThemeId}
              selectedWhyId={editWhyId}
              selectedReasonId={editReasonId}
              onSelect={(tId, wId, rId) => {
                setEditThemeId(tId);
                setEditWhyId(wId);
                setEditReasonId(rId);
              }}
              disabled={isSavingLossReason}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditingLossReason(false)} disabled={isSavingLossReason}>
              Cancel
            </Button>
            <Button
              onClick={() => handleSaveLossReason(editThemeId, editWhyId, editReasonId)}
              disabled={isSavingLossReason || !editReasonId}
              className="bg-rose-700 hover:bg-rose-800 text-white font-semibold"
            >
              {isSavingLossReason ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Save Details
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {isCreateInvoiceOpen && (
        <CreateInvoiceDialog
          open={isCreateInvoiceOpen}
          onOpenChange={setIsCreateInvoiceOpen}
          company={lead}
          onInvoiceCreated={() => {
            const primaryCol = isCompanyProfile ? 'companies' : 'leads';
            const invoicesRef = collection(firestore, 'companies', lead.id, 'invoices');
            getDocs(query(invoicesRef)).then(snapshot => {
              const invoicesData = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
              }));
              invoicesData.sort(compareInvoicesByDateDesc);
              setInvoices(invoicesData);
            });
            getDocs(collection(firestore, primaryCol, lead.id, 'activity'))
              .then(actSnap => {
                const activitiesData = actSnap.docs.map(doc => ({
                  id: doc.id,
                  ...doc.data()
                })) as Activity[];
                setLead(prev => ({ ...prev, activity: activitiesData }));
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
          companyId={lead.id}
          companyName={lead.companyName}
          companyAbn={lead.abn}
          maapBankAcctNo={lead.maapBankAcctNo || (lead as any).maap_bank_acct_no || (lead as any).maapBankAccountNo}
          companyAddress={lead.address || (lead as any).customerAddress}
          franchiseeName={lead.franchisee || (lead as any).franchiseeName}
          onInvoiceDeleted={(deletedId) => {
            const clean = String(deletedId || '').trim().replace(/^#/, '');
            setInvoices((prev) =>
              prev.filter((inv) => {
                const candidates = [
                  inv.id,
                  inv.documentId,
                  inv.invoiceDocumentID,
                  inv.invoiceInternalID,
                ].map((v) => String(v || '').trim().replace(/^#/, ''));
                return !candidates.includes(clean);
              })
            );
          }}
          onInvoiceUpdated={(updatedInv) => {
            setSelectedInvoice(updatedInv);
            const targetId = String(
              updatedInv.id || updatedInv.documentId || updatedInv.invoiceDocumentID || ''
            )
              .trim()
              .replace(/^#/, '');
            setInvoices((prev) =>
              prev.map((inv) => {
                const candidates = [
                  inv.id,
                  inv.documentId,
                  inv.invoiceDocumentID,
                  inv.invoiceInternalID,
                ].map((v) => String(v || '').trim().replace(/^#/, ''));
                return candidates.includes(targetId) ? { ...inv, ...updatedInv } : inv;
              })
            );
          }}
        />
      )}

      {activeCsRequest && (
        <ActiveServiceChangeDialog
          open={isActiveCsDialogOpen}
          onOpenChange={setIsActiveCsDialogOpen}
          request={activeCsRequest}
          leadId={lead.id}
          companyName={lead.companyName}
          userDisplayName={userProfile?.displayName || userProfile?.email || 'Staff User'}
          onRequestCancelled={() => {
            setActiveCsRequest(null);
            setLead(prev => ({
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

      <MultisiteEmailDialog
        isOpen={isMultisiteEmailDialogOpen}
        onClose={() => setIsMultisiteEmailDialogOpen(false)}
        lead={lead}
        accountManagerEmail={accountManagerEmail}
        onEmailSent={(updates) => {
          if (updates) {
            setLead((prev) => ({ ...prev, ...updates }));
          }
          refreshLeadData();
        }}
      />
    </>
  )
}

function MergeDuplicatesDialog({
  currentLead,
  duplicates,
  isOpen,
  onOpenChange,
  onMerged,
  onDismissed
}: {
  currentLead: Lead;
  duplicates: Lead[];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onMerged: (targetLeadId: string) => void;
  onDismissed?: () => void;
}) {
  const [selectedTargetId, setSelectedTargetId] = useState<string>(currentLead.id);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);
  const [isMerging, setIsMerging] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [additionalCandidates, setAdditionalCandidates] = useState<Lead[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchingLead, setIsSearchingLead] = useState(false);
  const [searchResults, setSearchResults] = useState<Array<{ id: string; title: string; description: string }>>([]);
  const [addingLeadId, setAddingLeadId] = useState<string | null>(null);
  const { toast } = useToast();

  const extractLeadSearchInput = (raw: string): string => {
    const trimmed = raw.trim();
    const urlMatch = trimmed.match(/\/leads\/([^/?#]+)/i);
    return urlMatch ? decodeURIComponent(urlMatch[1]).trim() : trimmed;
  };

  const allCandidates = useMemo(() => {
    const combined = [currentLead, ...duplicates, ...additionalCandidates];
    const uniqueMap = new Map<string, Lead>();
    combined.forEach(c => {
      if (!isMultiSiteBucket(c)) {
        uniqueMap.set(c.id, c);
      }
    });
    return Array.from(uniqueMap.values());
  }, [currentLead, duplicates, additionalCandidates]);

  const addCandidateLead = useCallback((foundLead: Lead) => {
    if (isMultiSiteBucket(foundLead)) {
      toast({ variant: "destructive", title: "Cannot Add MultiSite Lead", description: "Leads in the Multi Site bucket cannot be merged." });
      return false;
    }
    if (foundLead.id === currentLead.id) {
      toast({ title: "Same Lead", description: "This is already the current lead." });
      return false;
    }
    if (allCandidates.some(c => c.id === foundLead.id)) {
      toast({ title: "Already Added", description: "This lead is already in the candidates list." });
      return false;
    }
    setAdditionalCandidates(prev => [...prev, foundLead]);
    setSelectedSourceIds(prev => Array.from(new Set([...prev, foundLead.id])));
    toast({ title: "Lead Added", description: `Added ${foundLead.companyName} (${foundLead.id}) to candidates list.` });
    setSearchQuery('');
    setSearchResults([]);
    return true;
  }, [allCandidates, currentLead.id, toast]);

  const fetchSearchLeadResults = useCallback(async (queryText: string, signal?: AbortSignal) => {
    const headers: Record<string, string> = {};
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(
      `/api/search?q=${encodeURIComponent(queryText)}&includeDuplicates=true`,
      { headers, signal }
    );
    if (!res.ok) throw new Error('Search request failed');
    const data = await res.json();
    const existingIds = new Set(allCandidates.map(c => c.id));
    return (data.results || [])
      .filter((item: any) => item.type === 'lead' && item.id && !existingIds.has(item.id))
      .map((item: any) => ({
        id: String(item.id),
        title: String(item.title || 'Unknown Lead'),
        description: String(item.description || ''),
      }));
  }, [allCandidates]);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setSearchResults([]);
      return;
    }
    const normalized = extractLeadSearchInput(searchQuery);
    if (normalized.length < 2) {
      setSearchResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const results = await fetchSearchLeadResults(normalized, controller.signal);
        setSearchResults(results);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn('Live search for merge candidate failed:', err);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, searchQuery, fetchSearchLeadResults]);

  const handleSelectSearchResult = async (leadId: string) => {
    setAddingLeadId(leadId);
    try {
      const foundLead = await getLeadFromFirebase(leadId, false);
      if (foundLead) {
        addCandidateLead(foundLead);
      } else {
        toast({ variant: "destructive", title: "Not Found", description: `Could not load lead "${leadId}".` });
      }
    } catch (err) {
      console.error("Error loading selected lead for merge:", err);
      toast({ variant: "destructive", title: "Error", description: "Failed to load selected lead." });
    } finally {
      setAddingLeadId(null);
    }
  };

  const handleSearchAddLead = async () => {
    const trimmed = extractLeadSearchInput(searchQuery);
    if (!trimmed) return;
    setIsSearchingLead(true);
    try {
      let foundLead = await getLeadFromFirebase(trimmed, false);
      if (!foundLead) {
        const qPid = query(collection(firestore, 'leads'), where('prospectPlusId', '==', trimmed), limit(1));
        const snap = await getDocs(qPid);
        if (!snap.empty) {
          foundLead = await getLeadFromFirebase(snap.docs[0].id, false);
        }
      }
      if (!foundLead && /^\d+$/.test(trimmed)) {
        const qPidNum = query(collection(firestore, 'leads'), where('prospectPlusId', '==', Number(trimmed)), limit(1));
        const snap = await getDocs(qPidNum);
        if (!snap.empty) {
          foundLead = await getLeadFromFirebase(snap.docs[0].id, false);
        }
      }
      if (!foundLead) {
        const qComp = query(collection(firestore, 'leads'), where('companyName', '==', trimmed), limit(1));
        const snap = await getDocs(qComp);
        if (!snap.empty) {
          foundLead = await getLeadFromFirebase(snap.docs[0].id, false);
        }
      }

      if (foundLead) {
        addCandidateLead(foundLead);
        return;
      }

      // Fallback to /api/search for case-insensitive, partial, keyword, and duplicate-flagged matching
      const apiResults = await fetchSearchLeadResults(trimmed);
      if (apiResults.length === 1) {
        const singleLead = await getLeadFromFirebase(apiResults[0].id, false);
        if (singleLead) {
          addCandidateLead(singleLead);
          return;
        }
      } else if (apiResults.length > 1) {
        const exactTitleMatches = apiResults.filter(
          (r: { id: string; title: string; description: string }) => r.title.toLowerCase().trim() === trimmed.toLowerCase()
        );
        if (exactTitleMatches.length === 1) {
          const exactLead = await getLeadFromFirebase(exactTitleMatches[0].id, false);
          if (exactLead) {
            addCandidateLead(exactLead);
            return;
          }
        }
        setSearchResults(apiResults);
        toast({
          title: "Multiple Leads Found",
          description: `Found ${apiResults.length} matching leads. Select one from the list below to add it.`,
        });
        return;
      }

      toast({ variant: "destructive", title: "Not Found", description: `No lead found matching "${trimmed}".` });
    } catch (err) {
      console.error("Error searching lead for merge:", err);
      toast({ variant: "destructive", title: "Error", description: "Failed to search lead." });
    } finally {
      setIsSearchingLead(false);
    }
  };

  // Initialize or sync selectedSourceIds whenever allCandidates or selectedTargetId changes
  useEffect(() => {
    const nonMasterIds = allCandidates.map(c => c.id).filter(id => id !== selectedTargetId);
    setSelectedSourceIds(prev => {
      if (prev.length === 0) return nonMasterIds;
      const filteredPrev = prev.filter(id => id !== selectedTargetId);
      const mergedSet = new Set(filteredPrev);
      // Ensure any newly added candidates default to checked
      nonMasterIds.forEach(id => {
        if (!prev.includes(id)) {
          mergedSet.add(id);
        }
      });
      return Array.from(mergedSet);
    });
  }, [selectedTargetId, allCandidates]);

  const selectedLead = useMemo(() => allCandidates.find(c => c.id === selectedTargetId), [allCandidates, selectedTargetId]);

  const toggleCandidateForMerge = (candId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (candId === selectedTargetId) return;
    setSelectedSourceIds(prev =>
      prev.includes(candId) ? prev.filter(id => id !== candId) : [...prev, candId]
    );
  };

  const handleSelectMaster = (masterId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedTargetId(masterId);
  };

  const handleMerge = async () => {
    if (!selectedTargetId) return;

    const validSourceIds = selectedSourceIds.filter(id => id !== selectedTargetId);

    if (validSourceIds.length === 0) {
      toast({
        variant: "destructive",
        title: "No Duplicates Selected",
        description: "Please check at least one duplicate lead to merge into the Master lead.",
      });
      return;
    }

    setIsMerging(true);
    try {
      const result = await mergeMultipleLeads(selectedTargetId, validSourceIds);
      const lmNotice = result?.localMileMerged ? " Associated LocalMile Plus accounts and jobs were also merged." : "";
      toast({
        title: "Merge Successful",
        description: `Successfully merged ${validSourceIds.length} duplicate lead(s) into ${selectedLead?.companyName}. Master lead main fields were kept unchanged.${lmNotice}`,
      });
      onMerged(selectedTargetId);
      onOpenChange(false);
    } catch (error) {
      console.error("Failed to merge leads:", error);
      toast({
        variant: "destructive",
        title: "Merge Failed",
        description: "An error occurred while merging leads. Please try again.",
      });
    } finally {
      setIsMerging(false);
    }
  };

  const handleDismiss = async () => {
    setIsDismissing(true);
    try {
      await dismissDuplicateWarning(currentLead.id);
      toast({ title: "Dismissed", description: "Marked as Not a Duplicate. Warning will no longer appear." });
      if (onDismissed) {
        onDismissed();
      } else {
        onOpenChange(false);
      }
    } catch (err) {
      console.error("Failed to dismiss duplicate warning:", err);
    } finally {
      setIsDismissing(false);
    }
  };

  const selectedSourcesList = useMemo(() => {
    return allCandidates.filter(c => c.id !== selectedTargetId && selectedSourceIds.includes(c.id));
  }, [allCandidates, selectedTargetId, selectedSourceIds]);

  const excludedSourcesList = useMemo(() => {
    return allCandidates.filter(c => c.id !== selectedTargetId && !selectedSourceIds.includes(c.id));
  }, [allCandidates, selectedTargetId, selectedSourceIds]);

  const nonMasterCount = Math.max(0, allCandidates.length - 1);
  const selectedNonMasterCount = selectedSourceIds.filter(id => id !== selectedTargetId).length;
  const allDuplicatesSelected = nonMasterCount > 0 && selectedNonMasterCount === nonMasterCount;

  const handleToggleAllDuplicates = () => {
    if (allDuplicatesSelected) {
      setSelectedSourceIds([]);
    } else {
      setSelectedSourceIds(allCandidates.filter(c => c.id !== selectedTargetId).map(c => c.id));
    }
  };

  const getBucketDisplay = (rawBucket?: string | null) => {
    const normalized = (rawBucket || 'outbound').trim().toLowerCase();
    switch (normalized) {
      case 'inbound':
        return {
          label: 'Inbound',
          className: 'bg-sky-100 text-sky-900 border-sky-300',
        };
      case 'outbound':
        return {
          label: 'Outbound',
          className: 'bg-slate-200/90 text-slate-900 border-slate-300',
        };
      case 'account_manager':
      case 'account manager':
        return {
          label: 'Account Manager',
          className: 'bg-violet-100 text-violet-900 border-violet-300',
        };
      case 'lpo_network':
      case 'lpo network':
      case 'lpo_plus':
        return {
          label: 'LPO Network',
          className: 'bg-teal-100 text-teal-900 border-teal-300',
        };
      case 'multisite':
      case 'multi_site':
      case 'multi-site':
        return {
          label: 'Multi-Site',
          className: 'bg-indigo-100 text-indigo-900 border-indigo-300',
        };
      case 'customer_service':
      case 'cs':
        return {
          label: 'Customer Service',
          className: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        };
      default: {
        const formatted = normalized
          .replace(/[_-]+/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase());
        return {
          label: formatted || 'Outbound',
          className: 'bg-slate-200/90 text-slate-900 border-slate-300',
        };
      }
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] max-w-5xl bg-white border border-slate-200 p-0 gap-0 max-h-[90vh] flex flex-col overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-slate-200 bg-white shrink-0">
          <DialogTitle className="text-xl font-bold flex items-center gap-2 text-[#095c7b]">
            <GitMerge className="h-5 w-5 shrink-0" /> Compare &amp; Merge Duplicate Leads
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Review candidate lead records below. Choose which lead to retain as Master and select which duplicate leads to merge into it. Subcollection records (contacts, activities, notes, tasks, transcripts, emails, LocalMile jobs) and associated LocalMile Plus database accounts will be merged into the Master record — the Master lead&apos;s main collection fields will remain unchanged.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 bg-slate-50/70">
          <div className="space-y-2 p-3 bg-white border border-slate-200 rounded-xl shadow-xs">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 flex items-center gap-2 bg-slate-50 px-3 py-1.5 border border-slate-200 rounded-lg focus-within:border-[#095c7b] focus-within:bg-white transition-colors">
                <Search className="h-4 w-4 text-slate-500 shrink-0" />
                <input
                  type="text"
                  className="w-full text-xs text-slate-900 placeholder:text-slate-500 outline-none bg-transparent"
                  placeholder="Search & add candidate lead by ID, URL, Prospect+ ID, or company name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearchAddLead()}
                />
              </div>
              <Button
                size="sm"
                onClick={handleSearchAddLead}
                disabled={isSearchingLead || !searchQuery.trim()}
                className="bg-[#095c7b] hover:bg-[#084c66] text-white shrink-0"
              >
                {isSearchingLead ? <Loader className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1.5 h-3.5 w-3.5" />}
                Add Lead
              </Button>
            </div>
            {searchResults.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-lg divide-y max-h-48 overflow-y-auto">
                {searchResults.map((res) => (
                  <div
                    key={res.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 break-words">{res.title}</p>
                      <p className="text-[11px] text-slate-600 truncate">
                        ID: {res.id}{res.description ? ` • ${res.description}` : ''}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={addingLeadId === res.id}
                      onClick={() => handleSelectSearchResult(res.id)}
                      className="h-7 px-2.5 text-[11px] shrink-0 border-[#095c7b]/40 text-[#095c7b] hover:bg-[#095c7b]/10"
                    >
                      {addingLeadId === res.id ? <Loader className="h-3 w-3 animate-spin" /> : <Plus className="mr-1 h-3 w-3" />}
                      Add
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label className="font-bold text-sm text-slate-900">Select Master Record &amp; Choose Leads to Merge</Label>
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-700 tabular-nums">
                {selectedNonMasterCount} of {nonMasterCount} duplicate(s) selected
              </span>
              {nonMasterCount > 1 && (
                <button
                  type="button"
                  onClick={handleToggleAllDuplicates}
                  className="text-xs font-semibold text-[#095c7b] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded px-1"
                >
                  {allDuplicatesSelected ? 'Deselect all' : 'Select all'}
                </button>
              )}
            </div>
          </div>

          {/* Side-by-side Comparative Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {allCandidates.map((cand) => {
              const isMaster = selectedTargetId === cand.id;
              const isSourceSelected = !isMaster && selectedSourceIds.includes(cand.id);
              const isCurrent = cand.id === currentLead.id;
              const addr = cand.address || (cand as any);
              const statusLabel = cand.status || safeGetStatus((cand as any).customerStatus) || 'Unknown';
              const bucketInfo = getBucketDisplay(cand.bucket);
              const phoneValue = cand.customerPhone || cand.contacts?.find((c: any) => c.isPrimary)?.phone || cand.contacts?.[0]?.phone || (cand as any).phone || (cand as any).contactPhone || 'No Phone';
              const emailValue = cand.customerServiceEmail || cand.contacts?.find((c: any) => c.isPrimary)?.email || cand.contacts?.[0]?.email || (cand as any).email || (cand as any).contactEmail || 'No Email';

              return (
                <div
                  key={cand.id}
                  className={`rounded-xl border p-4 transition-colors flex flex-col justify-between gap-3 bg-white ${isMaster
                    ? 'border-2 border-[#095c7b] shadow-sm'
                    : isSourceSelected
                      ? 'border-amber-400 bg-amber-50/30 shadow-xs'
                      : 'border-slate-200 bg-white'
                    }`}
                >
                  <div className="space-y-2.5">
                    {/* Top Control & Context Strip */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isMaster ? (
                          <input
                            type="radio"
                            name="selected-master-lead"
                            checked={true}
                            readOnly
                            aria-label={`Master record: ${cand.companyName}`}
                            className="h-4 w-4 shrink-0 text-[#095c7b] accent-[#095c7b] focus:ring-[#095c7b]"
                          />
                        ) : (
                          <Checkbox
                            id={`cand-check-${cand.id}`}
                            checked={isSourceSelected}
                            onCheckedChange={() => toggleCandidateForMerge(cand.id)}
                            aria-label={`Select ${cand.companyName} to merge`}
                          />
                        )}
                        <span
                          className={`text-[11px] font-semibold uppercase tracking-wide ${isMaster
                            ? 'text-[#095c7b]'
                            : isSourceSelected
                              ? 'text-amber-900'
                              : 'text-slate-600'
                            }`}
                        >
                          {isMaster ? 'Master' : isSourceSelected ? 'To Merge' : 'Excluded'}
                        </span>
                      </div>
                      {isCurrent && (
                        <span className="inline-flex items-center rounded-full bg-[#095c7b] px-2.5 py-0.5 text-[10px] font-semibold text-white shrink-0">
                          Current View
                        </span>
                      )}
                    </div>

                    {/* Full Company Name — never truncated */}
                    <h3 className="text-sm font-bold leading-snug text-slate-900 break-words">
                      {cand.companyName || 'Unnamed Lead'}
                    </h3>

                    {/* Status & High-Contrast Bucket Pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 capitalize">
                        {statusLabel}
                      </span>
                      <span
                        title={`Bucket: ${bucketInfo.label}`}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${bucketInfo.className}`}
                      >
                        <Layers className="h-3 w-3 shrink-0 opacity-80" />
                        {bucketInfo.label}
                      </span>
                    </div>

                    {/* Lead Metadata */}
                    <div className="text-[11px] text-slate-700 space-y-1.5 pt-2.5 border-t border-slate-200/80">
                      <p className="flex items-center gap-1.5">
                        <Building className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span className="tabular-nums truncate" title={cand.abn ? `ABN: ${cand.abn}` : 'No ABN'}>
                          {cand.abn ? `ABN: ${cand.abn}` : 'No ABN'}
                        </span>
                      </p>
                      <p className="flex items-start gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-slate-500 shrink-0 mt-0.5" />
                        <span className="leading-relaxed break-words">
                          {addr?.street || 'No Street'}, {addr?.city || 'No City'} {addr?.state || ''} {addr?.zip || ''}
                        </span>
                      </p>
                      <p className="flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span className="tabular-nums truncate" title={phoneValue}>{phoneValue}</span>
                      </p>
                      <p className="flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span className="truncate" title={emailValue}>{emailValue}</span>
                      </p>
                      <p className="flex items-center gap-1.5">
                        <CalendarIcon className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        <span className="tabular-nums">
                          Created: {cand.dateLeadEntered ? new Date(cand.dateLeadEntered).toLocaleDateString() : 'Unknown'}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Card Action Footer */}
                  <div className="pt-2 border-t border-slate-100 flex flex-col gap-1.5">
                    {isMaster ? (
                      <div className="space-y-1">
                        <div className="w-full rounded-md bg-[#095c7b] text-white py-1.5 px-3 text-xs font-semibold text-center">
                          Retain as Master
                        </div>
                        <span className="text-[11px] text-slate-600 font-medium block text-center">
                          Main fields remain unchanged
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(e) => toggleCandidateForMerge(cand.id, e)}
                          className={`w-full text-xs font-semibold ${isSourceSelected
                            ? 'border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200/80'
                            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                            }`}
                        >
                          {isSourceSelected ? '✓ Selected to Merge' : '+ Include in Merge'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={(e) => handleSelectMaster(cand.id, e)}
                          className="w-full text-xs h-7 text-slate-700 hover:text-[#095c7b] hover:bg-[#095c7b]/10"
                        >
                          Set as Master instead
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {selectedLead && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1.5">
              <p className="font-bold flex items-center gap-1.5 text-sm text-amber-950">
                <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" /> Merge Action Summary
              </p>
              <p>• Master Lead: <strong>{selectedLead.companyName}</strong> (ID: <code className="text-[11px] bg-amber-100 px-1.5 py-0.5 rounded">{selectedLead.id}</code>). <strong>Main lead fields will remain unchanged.</strong></p>

              {selectedSourcesList.length > 0 ? (
                <p>• <strong>{selectedSourcesList.length} Duplicate Lead(s) to Merge:</strong> {selectedSourcesList.map(s => s.companyName).join(', ')}. Subcollection records and any associated LocalMile Plus database accounts will be transferred into the Master lead, and these source lead records will be deleted.</p>
              ) : (
                <p className="text-red-700 font-semibold">• No duplicate leads currently selected to merge. Please select at least one candidate lead above.</p>
              )}

              {excludedSourcesList.length > 0 && (
                <p className="text-slate-700">• <strong>{excludedSourcesList.length} Candidate Lead(s) Excluded:</strong> {excludedSourcesList.map(s => s.companyName).join(', ')}. These records will remain unchanged as separate leads.</p>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-3.5 border-t border-slate-200 bg-white shrink-0 flex flex-col sm:flex-row sm:justify-between items-center gap-2">
          <Button
            variant="outline"
            className="text-slate-700 border-slate-300 font-semibold w-full sm:w-auto"
            onClick={handleDismiss}
            disabled={isMerging || isDismissing}
          >
            {isDismissing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Not a Duplicate (Ignore Warning)
          </Button>
          <div className="flex gap-2 w-full sm:w-auto justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isMerging}>
              Cancel
            </Button>
            <Button
              onClick={handleMerge}
              disabled={isMerging || isDismissing || selectedNonMasterCount === 0}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
            >
              {isMerging ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Confirm Merge ({selectedNonMasterCount})
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}