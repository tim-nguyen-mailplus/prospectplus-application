'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { getAllFranchisees } from '@/services/firebase';
import { Franchisee, Operator } from '@/lib/types';
import {
  calculateLeaveDuration,
  CoverageShiftScope,
  CoveringOperatorDetail,
  CustomerNotificationMethod,
  formatAusDateDisplay,
  FranchiseeLeaveCycle,
  FranchiseeLeaveEntry,
  FranchiseeNoLeaveRecord,
  getSydneyTodayString,
  normalizeOperatorsOnLeave,
  OperatorLeaveCoverage,
  operatorsOnLeaveToCoveringDetails,
  resolveNoLeaveRecordStatus,
} from '@/lib/franchisee-leave-types';
import {
  AustralianState,
  evaluateLeavePublicHolidays,
  normalizeState,
  resolveFranchiseeStateFromData,
} from '@/lib/australian-state-holidays';
import { FranchiseeSwitcher } from '@/components/franchisee-switcher';
import { AccessDenied } from '@/components/access-denied';
import { FullScreenLoader } from '@/components/ui/loader';
import { PageHeader } from '@/components/ui/page-header';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { DatePicker } from '@/components/ui/date-picker';
import { parseFlexibleDate } from '@/lib/date-parser';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import {
  CalendarOff,
  CalendarRange,
  CalendarCheck,
  Clock,
  Truck,
  UserCheck,
  UserX,
  Users,
  Phone,
  Mail,
  BellRing,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Plus,
  Trash2,
  Edit3,
  Eye,
  Search,
  Store,
  ShieldAlert,
  Sparkles,
  RefreshCw,
  FileText,
  ArrowRight,
  ArrowLeft,
  Check,
  FilterX,
  Copy,
  Send,
  Link2,
  Share2,
  ExternalLink,
  ShieldCheck,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Archive,
  CalendarClock,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const LEAVE_TYPE_OPTIONS = [
  'Annual / Holiday Leave',
  'Personal / Carer Leave',
  'Medical Leave',
  'Public Holiday / Shut Down',
  'Other Time Off',
] as const;

const SHIFT_SCOPE_OPTIONS: CoverageShiftScope[] = [
  'Full Coverage (AM & PM)',
  'AM Shift Only',
  'PM Shift Only',
  'Specific Runs / Suburbs',
];

const NOTIFICATION_METHOD_OPTIONS: CustomerNotificationMethod[] = [
  'Email',
  'Phone / SMS',
  'In-Person on Run',
  'Multiple Channels (Email, SMS & In-Person)',
  'Other',
];

function createBlankOperatorDetail(index = 0): CoveringOperatorDetail {
  return {
    id: `cov_${Date.now()}_${index}`,
    sourceType: 'relief_driver',
    name: '',
    phone: '',
    email: '',
    roleOrRelationship: 'Relief / Covering Driver',
    shiftScope: 'Full Coverage (AM & PM)',
    coverageNotes: '',
  };
}

function createDefaultOwnerOperatorLeave(
  ownerName?: string,
  phone?: string,
  email?: string
): OperatorLeaveCoverage {
  return {
    id: `op_leave_owner_${Date.now()}`,
    operatorId: 'franchisee_owner',
    operatorName: ownerName?.trim() || 'Franchisee Owner',
    operatorPhone: phone || '',
    operatorEmail: email || '',
    isOwner: true,
    roleOrTitle: 'Franchisee Owner',
    hasReliefDriver: true,
    reliefDriverName: '',
    reliefDriverPhone: '',
    reliefDriverEmail: '',
    shiftScope: 'Full Coverage (AM & PM)',
    coverageNotes: '',
    noReliefPlan: '',
  };
}

function createOperatorLeaveFromTerritory(
  op: Operator,
  isOwner = false
): OperatorLeaveCoverage {
  const fullName = `${op.title ? `${op.title} ` : ''}${op.givenNames || ''} ${op.surname || ''
    }`.trim();
  return {
    id: `op_leave_${op.internalId || Date.now()}`,
    operatorId: op.internalId,
    operatorName: fullName || op.internalId || 'Operator',
    operatorPhone: op.contactPhone || '',
    operatorEmail: op.contactEmail || '',
    isOwner,
    roleOrTitle: op.employment
      ? `Registered Operator (${op.employment})`
      : 'Registered Territory Operator',
    hasReliefDriver: true,
    reliefDriverName: '',
    reliefDriverPhone: '',
    reliefDriverEmail: '',
    shiftScope: 'Full Coverage (AM & PM)',
    coverageNotes: '',
    noReliefPlan: '',
  };
}

function normalizeLinkForCurrentHost(linkUrl: string): string {
  if (!linkUrl) return '';
  if (typeof window === 'undefined') return linkUrl;
  try {
    const url = new URL(linkUrl, window.location.origin);
    if (
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.includes('.app') ||
      window.location.hostname.includes('web.app')
    ) {
      url.protocol = window.location.protocol;
      url.host = window.location.host;
    }
    return url.toString();
  } catch {
    return linkUrl;
  }
}

interface ValidationErrors {
  startDate?: string;
  endDate?: string;
  franchiseeId?: string;
  coveringOperators?: string;
  operatorFields?: Record<string, { name?: string; phone?: string }>;
  operatorsOnLeave?: string;
  operatorLeaveFields?: Record<
    string,
    {
      operatorName?: string;
      reliefDriverName?: string;
      reliefDriverPhone?: string;
      reliefDriverEmail?: string;
    }
  >;
  noCoveragePlan?: string;
  customerNotificationMethod?: string;
}

export default function FranchiseeLeaveRegisterClient() {
  const { user, userProfile, isSuperAdmin, isImpersonating, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const urlToken = (searchParams?.get('token') || '').trim();
  const urlAction = (searchParams?.get('action') || searchParams?.get('response') || '').trim();
  const { toast } = useToast();

  // Token-based franchisee session states (when franchisee clicks unique button in email)
  const [tokenFranchiseeInfo, setTokenFranchiseeInfo] = useState<{
    franchiseeId: string;
    franchiseeName: string;
    contactName?: string;
    email?: string;
    mobile?: string;
    state?: string;
    isTokenAuthenticated?: boolean;
  } | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [requestLinkEmail, setRequestLinkEmail] = useState<string>(() => (searchParams?.get('email') || '').trim());
  const [isRequestingLink, setIsRequestingLink] = useState<boolean>(false);
  const [requestLinkSent, setRequestLinkSent] = useState<boolean>(false);

  // Admin / Operations modal to generate or email unique franchisee leave link
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState<boolean>(false);
  const [linkTargetFranId, setLinkTargetFranId] = useState<string>('');
  const [linkRecipientEmail, setLinkRecipientEmail] = useState<string>('');
  const [generatedLeaveLink, setGeneratedLeaveLink] = useState<string>('');
  const [generatedNoLeaveLink, setGeneratedNoLeaveLink] = useState<string>('');
  const [isGeneratingOrSendingLink, setIsGeneratingOrSendingLink] =
    useState<boolean>(false);

  // No-Leave (Working as Normal) states
  const [noLeaveRecords, setNoLeaveRecords] = useState<FranchiseeNoLeaveRecord[]>([]);
  const [isNoLeaveModalOpen, setIsNoLeaveModalOpen] = useState<boolean>(false);
  const [noLeaveConfirmedSuccess, setNoLeaveConfirmedSuccess] = useState<boolean>(false);
  const [noLeaveNotes, setNoLeaveNotes] = useState<string>('');
  const [isSubmittingNoLeave, setIsSubmittingNoLeave] = useState<boolean>(false);
  const [autoPromptedAction, setAutoPromptedAction] = useState<boolean>(false);
  const autoPromptedActionRef = useRef<boolean>(false);
  const isFromEmailActionRef = useRef<boolean>(
    Boolean(urlAction === 'no_leave' || urlAction === 'not_taking_leave')
  );
  const [isAdminNoLeaveModalOpen, setIsAdminNoLeaveModalOpen] = useState<boolean>(false);
  const [adminNoLeaveFranId, setAdminNoLeaveFranId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'leaves' | 'no_leave'>('leaves');

  // Leave Cycles & Reset Management states
  const [cycles, setCycles] = useState<FranchiseeLeaveCycle[]>([]);
  const [activeCycle, setActiveCycle] = useState<FranchiseeLeaveCycle | null>(null);
  const [isCycleManagerOpen, setIsCycleManagerOpen] = useState<boolean>(false);
  const [isResettingCycle, setIsResettingCycle] = useState<boolean>(false);
  const [isSavingCycle, setIsSavingCycle] = useState<boolean>(false);

  // New Cycle form states
  const [newCycleName, setNewCycleName] = useState<string>('');
  const [newCycleStartDate, setNewCycleStartDate] = useState<string>('');
  const [newCycleEndDate, setNewCycleEndDate] = useState<string>('');
  const [newCycleValidUntil, setNewCycleValidUntil] = useState<string>('');
  const [newCycleIsAnnual, setNewCycleIsAnnual] = useState<boolean>(true);
  const [newCycleDescription, setNewCycleDescription] = useState<string>('');

  // Data states
  const [entries, setEntries] = useState<FranchiseeLeaveEntry[]>([]);
  const [territoryOperators, setTerritoryOperators] = useState<Operator[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [isInternalStaff, setIsInternalStaff] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Filter states for the register table
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters({
    selectedCycleFilter: 'ACTIVE',
    selectedFranchiseeFilter: 'ALL',
    statusFilter: 'ALL',
    coverageFilter: 'ALL',
    customerNoticeFilter: 'ALL',
    searchQuery: '',
  });

  // Form states
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [formFranchiseeId, setFormFranchiseeId] = useState<string>('');
  const [formFranchiseeName, setFormFranchiseeName] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [leaveType, setLeaveType] = useState<string>('Annual / Holiday Leave');
  const [operatorsOnLeave, setOperatorsOnLeave] = useState<OperatorLeaveCoverage[]>([]);
  const [isAddingCustomOp, setIsAddingCustomOp] = useState<boolean>(false);
  const [customOpName, setCustomOpName] = useState<string>('');
  const [customOpPhone, setCustomOpPhone] = useState<string>('');
  const [hasOperatorCovering, setHasOperatorCovering] = useState<boolean>(true);
  const [coveringOperators, setCoveringOperators] = useState<CoveringOperatorDetail[]>([
    createBlankOperatorDetail(0),
  ]);
  const [noCoveragePlan, setNoCoveragePlan] = useState<string>('');
  const [customersInformed, setCustomersInformed] = useState<boolean>(true);
  const [customerNotificationMethod, setCustomerNotificationMethod] =
    useState<string>('Email');
  const [plannedNotificationDate, setPlannedNotificationDate] = useState<string>('');
  const [needsHeadOfficeAssistance, setNeedsHeadOfficeAssistance] =
    useState<boolean>(false);
  const [customerNotificationNotes, setCustomerNotificationNotes] = useState<string>('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState<string>('');
  const [handoverNotes, setHandoverNotes] = useState<string>('');

  // Public Holiday Warning Modal states
  const [isPublicHolidayWarningModalOpen, setIsPublicHolidayWarningModalOpen] =
    useState<boolean>(false);
  const [additionalLeaveChoice, setAdditionalLeaveChoice] = useState<'Yes' | 'No' | null>(
    null
  );
  const [additionalLeaveNotesInput, setAdditionalLeaveNotesInput] = useState<string>('');

  // Duplicate / Overlapping Leave Warning states
  const [isDuplicateWarningModalOpen, setIsDuplicateWarningModalOpen] =
    useState<boolean>(false);
  const [dismissedOverlapWarning, setDismissedOverlapWarning] = useState<boolean>(false);
  const [serverConflictData, setServerConflictData] = useState<{
    existingEntry: FranchiseeLeaveEntry;
    message: string;
    conflictingOperators?: string[];
  } | null>(null);

  // Validation & accessibility refs
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [showErrorSummary, setShowErrorSummary] = useState(false);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const formCardRef = useRef<HTMLDivElement>(null);

  // Detail modal state
  const [selectedDetailEntry, setSelectedDetailEntry] =
    useState<FranchiseeLeaveEntry | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [markingInformedId, setMarkingInformedId] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<FranchiseeLeaveEntry | null>(null);
  const [isDeletingEntry, setIsDeletingEntry] = useState<boolean>(false);

  // Active franchisee resolution from token or userProfile
  const currentFranId = useMemo(() => {
    if (tokenFranchiseeInfo?.franchiseeId) {
      return tokenFranchiseeInfo.franchiseeId;
    }
    if (!userProfile) return '';
    const linked = Array.isArray(userProfile.linkedFranchisees)
      ? userProfile.linkedFranchisees
      : [];
    return String(
      userProfile.activeFranchiseeId ||
      userProfile.franchiseeId ||
      userProfile.franchiseeInternalId ||
      linked[0]?.franchiseeId ||
      ''
    ).trim();
  }, [tokenFranchiseeInfo, userProfile]);

  const isFranchiseeUser = useMemo(() => {
    if (urlToken || tokenFranchiseeInfo?.isTokenAuthenticated) return true;
    const roleLower = String(
      userProfile?.activeRole || userProfile?.role || ''
    )
      .toLowerCase()
      .trim();
    return roleLower === 'franchisee';
  }, [urlToken, tokenFranchiseeInfo, userProfile]);

  const isAdminOrSuperAdmin = useMemo(() => {
    if (isFranchiseeUser) return false;
    if (isSuperAdmin) return true;
    if (isInternalStaff) return true;
    if (!userProfile) return false;
    const roleLower = String(
      userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
    )
      .toLowerCase()
      .trim();
    const assigned = (userProfile?.assignedRoles || []).map((r) =>
      String(r).toLowerCase().trim()
    );
    const adminRoles = [
      'superadmin',
      'admin',
      'operations',
      'operations manager',
      'super user',
      'customer service',
      'national operations',
    ];
    return adminRoles.some((r) => roleLower === r || assigned.includes(r));
  }, [isSuperAdmin, isInternalStaff, userProfile]);

  const activeFranName = useMemo(() => {
    if (tokenFranchiseeInfo?.franchiseeName) {
      return tokenFranchiseeInfo.franchiseeName;
    }
    if (!userProfile) return isFranchiseeUser ? 'My Franchise' : '';
    const linked = Array.isArray(userProfile.linkedFranchisees)
      ? userProfile.linkedFranchisees
      : [];
    const active = linked.find((f) => String(f.franchiseeId) === currentFranId);
    if (active?.franchiseeName) return active.franchiseeName;
    if (userProfile.franchisee) return userProfile.franchisee;
    return isFranchiseeUser ? 'My Franchise' : '';
  }, [tokenFranchiseeInfo, userProfile, currentFranId, isFranchiseeUser]);

  const hasPageAccess = useMemo(() => {
    if (urlToken || tokenFranchiseeInfo?.isTokenAuthenticated) return true;
    if (isSuperAdmin) return true;
    if (!userProfile) return false;
    const roleLower = String(
      userProfile.activeRole || userProfile.role || ''
    )
      .toLowerCase()
      .trim();
    const allowed = [
      'franchisee',
      'admin',
      'superadmin',
      'super user',
      'operations',
      'operations manager',
      'marketing manager',
      'marketing_manager',
      'marketing',
      'customer service',
      'customer success',
      'sales manager',
      'account manager',
      'account managers',
      'finance',
      'debt management',
      'finance manager',
    ];
    if (
      allowed.some(
        (r) =>
          roleLower === r ||
          roleLower.includes('operations') ||
          roleLower.includes('marketing')
      )
    ) {
      return true;
    }
    const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
      String(r).toLowerCase().trim()
    );
    return assignedRoles.some((r) =>
      allowed.includes(r) || r.includes('operations') || r.includes('marketing')
    );
  }, [urlToken, tokenFranchiseeInfo, userProfile, isSuperAdmin]);

  const buildHeaders = useCallback(async () => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (urlToken) {
      headers['x-franchisee-token'] = urlToken;
    }
    if (isImpersonating && userProfile?.uid) {
      headers['x-impersonate-uid'] = userProfile.uid;
    }
    const currentUser = auth.currentUser;
    if (currentUser) {
      headers['x-user-uid'] = currentUser.uid;
      try {
        const token = await currentUser.getIdToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
      } catch {
        // Fallback to x-user-uid
      }
    } else if (user?.uid || userProfile?.uid) {
      headers['x-user-uid'] = String(user?.uid || userProfile?.uid);
    }
    return headers;
  }, [urlToken, isImpersonating, user, userProfile]);

  const loadLeaveData = useCallback(
    async (isSilentRefresh = false) => {
      if (!userProfile && !urlToken) return;
      if (isSilentRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setTokenError(null);

      try {
        const headers = await buildHeaders();
        const params = new URLSearchParams();
        if (urlToken) {
          params.set('token', urlToken);
        } else if (isFranchiseeUser) {
          if (currentFranId) params.set('franchiseeId', currentFranId);
          if (activeFranName) params.set('franchiseeName', activeFranName);
        } else if (appliedFilters.selectedFranchiseeFilter && appliedFilters.selectedFranchiseeFilter !== 'ALL') {
          params.set('franchiseeId', appliedFilters.selectedFranchiseeFilter);
        }

        const res = await fetch(`/api/franchisee-leave?${params.toString()}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        const data = await res.json();

        if (res.ok && data.success) {
          setEntries(Array.isArray(data.entries) ? data.entries : []);
          setNoLeaveRecords(Array.isArray(data.noLeaveRecords) ? data.noLeaveRecords : []);
          if (Array.isArray(data.cycles)) {
            setCycles(data.cycles);
          }
          if (data.activeCycle) {
            setActiveCycle(data.activeCycle);
          }
          setTerritoryOperators(Array.isArray(data.operators) ? data.operators : []);
          setIsInternalStaff(isFranchiseeUser ? false : Boolean(data.isInternalStaff));

          if (data.resolvedFranchisee) {
            setTokenFranchiseeInfo(data.resolvedFranchisee);
            if (data.resolvedFranchisee.mobile) {
              setEmergencyContactPhone(
                (prev) => prev || String(data.resolvedFranchisee.mobile || '')
              );
            }
          }

          if (isFranchiseeUser || urlToken) {
            if (!formFranchiseeId || urlToken) {
              setFormFranchiseeId(
                data.resolvedFranchisee?.franchiseeId || currentFranId || ''
              );
              setFormFranchiseeName(
                data.resolvedFranchisee?.franchiseeName || activeFranName || ''
              );
            }
          } else if (
            !editingEntryId &&
            appliedFilters.selectedFranchiseeFilter &&
            appliedFilters.selectedFranchiseeFilter !== 'ALL' &&
            !formFranchiseeId
          ) {
            setFormFranchiseeId(appliedFilters.selectedFranchiseeFilter);
            const matched = allFranchisees.find(
              (f) => String(f.internalId || f.id) === String(appliedFilters.selectedFranchiseeFilter)
            );
            if (matched?.name) {
              setFormFranchiseeName(matched.name);
            }
          }

          const targetFranId =
            data.resolvedFranchisee?.franchiseeId ||
            formFranchiseeId ||
            currentFranId ||
            '';

          const hasExistingNoLeave =
            Array.isArray(data.noLeaveRecords) &&
            data.noLeaveRecords.some(
              (r: any) =>
                String(r.franchiseeId) === String(targetFranId) &&
                (data.activeCycle ? r.periodKey === data.activeCycle.id : true) &&
                r.status === 'active'
            );

          if (hasExistingNoLeave) {
            autoPromptedActionRef.current = true;
          }

          if (
            (urlAction === 'no_leave' || urlAction === 'not_taking_leave') &&
            !autoPromptedActionRef.current &&
            !hasExistingNoLeave
          ) {
            autoPromptedActionRef.current = true;
            setAutoPromptedAction(true);
            setNoLeaveConfirmedSuccess(false);
            setIsNoLeaveModalOpen(true);

            // Clean action parameter from URL so subsequent actions/refreshes don't re-trigger it
            if (typeof window !== 'undefined' && window.history) {
              try {
                const url = new URL(window.location.href);
                if (url.searchParams.has('action') || url.searchParams.has('response')) {
                  url.searchParams.delete('action');
                  url.searchParams.delete('response');
                  window.history.replaceState({}, '', url.toString());
                }
              } catch {
                // ignore
              }
            }
          }
        } else if (urlToken && !res.ok) {
          setTokenError(
            data.message ||
            'This unique franchisee leave register link is invalid or has expired.'
          );
        }
      } catch (err) {
        console.error('Failed to load franchisee leave register:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      userProfile,
      urlToken,
      buildHeaders,
      isFranchiseeUser,
      currentFranId,
      activeFranName,
      appliedFilters.selectedFranchiseeFilter,
      formFranchiseeId,
      editingEntryId,
      allFranchisees,
    ]
  );

  useEffect(() => {
    if ((userProfile && hasPageAccess) || urlToken) {
      loadLeaveData();
    } else if (!authLoading && !userProfile && !urlToken) {
      setLoading(false);
    }
  }, [
    authLoading,
    userProfile,
    hasPageAccess,
    urlToken,
    currentFranId,
    appliedFilters.selectedFranchiseeFilter,
    loadLeaveData,
  ]);

  // Load franchisee directory for internal staff so they can filter or select any franchisee
  useEffect(() => {
    if (!userProfile || isFranchiseeUser) return;
    getAllFranchisees()
      .then((list) => {
        const sorted = [...list].sort((a, b) =>
          (a.name || '').localeCompare(b.name || '')
        );
        setAllFranchisees(sorted);
      })
      .catch((err) => console.error('Error loading franchisees list:', err));
  }, [userProfile, isFranchiseeUser]);

  // Keep form franchisee synced when FranchiseeSwitcher changes
  useEffect(() => {
    if (isFranchiseeUser && !editingEntryId) {
      setFormFranchiseeId(currentFranId);
      setFormFranchiseeName(activeFranName);
      if (userProfile?.mobileNumber || userProfile?.phoneNumber) {
        setEmergencyContactPhone((prev) =>
          prev || String(userProfile.mobileNumber || userProfile.phoneNumber || '')
        );
      }
    }
  }, [isFranchiseeUser, currentFranId, activeFranName, editingEntryId, userProfile]);

  // Helper to fetch registered operators for a specific franchisee territory
  const fetchOperatorsForFranchisee = useCallback(
    async (franId: string, franName: string) => {
      if (!franId && !franName) return;
      try {
        const headers = await buildHeaders();
        const params = new URLSearchParams();
        if (franId) params.set('franchiseeId', franId);
        if (franName) params.set('franchiseeName', franName);
        const res = await fetch(`/api/franchisee-leave?${params.toString()}`, {
          method: 'GET',
          headers,
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data.operators)) {
          setTerritoryOperators(data.operators);
        }
        if (res.ok && data.resolvedFranchisee) {
          setTokenFranchiseeInfo((prev) => ({
            ...data.resolvedFranchisee,
            isTokenAuthenticated: Boolean(
              prev?.isTokenAuthenticated || data.resolvedFranchisee.isTokenAuthenticated
            ),
          }));
          if (!editingEntryId) {
            setEmergencyContactPhone(String(data.resolvedFranchisee.mobile || ''));
          }
        }
      } catch {
        // Non-fatal
      }
    },
    [buildHeaders]
  );

  // When an internal user picks a different franchisee in the form, load that franchisee's operators
  const handleFormFranchiseeChange = async (newFranId: string) => {
    if (!newFranId || newFranId === 'ALL') {
      setFormFranchiseeId('');
      setFormFranchiseeName('');
      applyFilters((prev) => ({ ...prev, selectedFranchiseeFilter: 'ALL' }));
      setOperatorsOnLeave([]);
      setTerritoryOperators([]);
      return;
    }
    const matched = allFranchisees.find(
      (f) => String(f.internalId || f.id) === String(newFranId)
    );
    const newName = matched?.name || newFranId;
    setFormFranchiseeId(newFranId);
    setFormFranchiseeName(newName);
    applyFilters((prev) => ({ ...prev, selectedFranchiseeFilter: newFranId }));
    setErrors((prev) => ({ ...prev, franchiseeId: undefined }));

    await fetchOperatorsForFranchisee(newFranId, newName);
  };

  // Resolve current territory State for public holiday evaluation
  const formFranchiseeState: AustralianState = useMemo(() => {
    if (formFranchiseeId && allFranchisees.length > 0) {
      const matched = allFranchisees.find(
        (f) =>
          String(f.internalId || f.id) === String(formFranchiseeId) ||
          String(f.name || '').toLowerCase() === String(formFranchiseeName || '').toLowerCase()
      );
      if (matched) {
        return resolveFranchiseeStateFromData(matched);
      }
    }
    if (tokenFranchiseeInfo?.state) {
      return normalizeState(tokenFranchiseeInfo.state);
    }
    if (userProfile?.state) {
      return normalizeState(userProfile.state);
    }
    return 'NSW';
  }, [formFranchiseeId, formFranchiseeName, allFranchisees, tokenFranchiseeInfo, userProfile]);

  // Duration calculation for current form dates
  const liveDuration = useMemo(() => {
    return calculateLeaveDuration(startDate, endDate);
  }, [startDate, endDate]);

  // State-aware public holidays evaluation
  const publicHolidayEval = useMemo(() => {
    return evaluateLeavePublicHolidays(startDate, endDate, formFranchiseeState);
  }, [startDate, endDate, formFranchiseeState]);

  // Active / upcoming leaves already on record for this franchisee territory
  const territoryActiveLeaves = useMemo(() => {
    const targetFran = formFranchiseeId || currentFranId;
    return entries.filter((e) => {
      if (e.status === 'Cancelled') return false;
      const matchesFran =
        !targetFran ||
        String(e.franchiseeId) === String(targetFran) ||
        (formFranchiseeName &&
          e.franchiseeName &&
          e.franchiseeName.toLowerCase() === formFranchiseeName.toLowerCase());
      return matchesFran;
    });
  }, [entries, formFranchiseeId, currentFranId, formFranchiseeName]);

  // Real-time evaluation of duplicate / overlapping leave submissions
  const overlappingLeaveEval = useMemo(() => {
    const targetFran = formFranchiseeId || currentFranId;
    if (!startDate || !endDate || !targetFran) {
      return {
        hasOverlap: false,
        conflicts: [] as FranchiseeLeaveEntry[],
        primaryConflict: null as FranchiseeLeaveEntry | null,
        matchingOperatorNames: [] as string[],
        isSameDates: false,
      };
    }

    const conflicts = entries.filter((entry) => {
      if (entry.id === editingEntryId) return false;
      if (entry.status === 'Cancelled') return false;

      const matchesFran =
        String(entry.franchiseeId) === String(targetFran) ||
        (formFranchiseeName &&
          entry.franchiseeName &&
          entry.franchiseeName.toLowerCase() === formFranchiseeName.toLowerCase());
      if (!matchesFran) return false;

      // Date overlap check: entry.startDate <= endDate && entry.endDate >= startDate
      return entry.startDate <= endDate && entry.endDate >= startDate;
    });

    if (conflicts.length === 0) {
      return {
        hasOverlap: false,
        conflicts: [] as FranchiseeLeaveEntry[],
        primaryConflict: null as FranchiseeLeaveEntry | null,
        matchingOperatorNames: [] as string[],
        isSameDates: false,
      };
    }

    const primaryConflict = conflicts[0];
    const existingOps = primaryConflict.operatorsOnLeave || [];
    const matchedOps = operatorsOnLeave.filter((newOp) => {
      if (newOp.isOwner && existingOps.some((e) => e.isOwner)) return true;
      if (
        newOp.operatorName &&
        existingOps.some(
          (e) =>
            e.operatorName.trim().toLowerCase() === newOp.operatorName.trim().toLowerCase()
        )
      ) {
        return true;
      }
      return false;
    });

    const matchingOperatorNames =
      matchedOps.length > 0
        ? matchedOps.map((o) => o.operatorName)
        : existingOps.map((o) => o.operatorName);

    return {
      hasOverlap: true,
      conflicts,
      primaryConflict,
      matchingOperatorNames,
      isSameDates:
        primaryConflict.startDate === startDate && primaryConflict.endDate === endDate,
    };
  }, [
    formFranchiseeId,
    currentFranId,
    formFranchiseeName,
    startDate,
    endDate,
    editingEntryId,
    entries,
    operatorsOnLeave,
  ]);

  // Reset form to default state
  const resetForm = useCallback(() => {
    setEditingEntryId(null);
    setWizardStep(1);
    setStartDate('');
    setEndDate('');
    setLeaveType('Annual / Holiday Leave');
    setOperatorsOnLeave([]);
    setIsAddingCustomOp(false);
    setCustomOpName('');
    setCustomOpPhone('');
    setHasOperatorCovering(true);
    setCoveringOperators([createBlankOperatorDetail(0)]);
    setNoCoveragePlan('');
    setCustomersInformed(true);
    setCustomerNotificationMethod('Email');
    setPlannedNotificationDate('');
    setNeedsHeadOfficeAssistance(false);
    setCustomerNotificationNotes('');
    setEmergencyContactPhone(
      String(userProfile?.mobileNumber || userProfile?.phoneNumber || '')
    );
    setHandoverNotes('');
    setIsPublicHolidayWarningModalOpen(false);
    setAdditionalLeaveChoice(null);
    setAdditionalLeaveNotesInput('');
    setIsDuplicateWarningModalOpen(false);
    setDismissedOverlapWarning(false);
    setServerConflictData(null);
    setErrors({});
    setShowErrorSummary(false);
    if (isFranchiseeUser) {
      setFormFranchiseeId(currentFranId);
      setFormFranchiseeName(activeFranName);
    } else if (appliedFilters.selectedFranchiseeFilter && appliedFilters.selectedFranchiseeFilter !== 'ALL') {
      const matched = allFranchisees.find(
        (f) => String(f.internalId || f.id) === String(appliedFilters.selectedFranchiseeFilter)
      );
      setFormFranchiseeId(appliedFilters.selectedFranchiseeFilter);
      setFormFranchiseeName(matched?.name || '');
    } else {
      setFormFranchiseeId('');
      setFormFranchiseeName('');
    }
  }, [
    userProfile,
    isFranchiseeUser,
    currentFranId,
    activeFranName,
    appliedFilters.selectedFranchiseeFilter,
    allFranchisees,
  ]);

  // Populate form for editing an existing entry
  const handleStartEdit = (entry: FranchiseeLeaveEntry) => {
    setEditingEntryId(entry.id);
    setWizardStep(1);
    setIsDuplicateWarningModalOpen(false);
    setDismissedOverlapWarning(false);
    setServerConflictData(null);
    const matched = allFranchisees.find(
      (f) =>
        String(f.internalId || f.id) === String(entry.franchiseeId) ||
        (entry.franchiseeName &&
          (f.name || '').toLowerCase() === entry.franchiseeName.toLowerCase())
    );
    const resolvedFranId = matched
      ? String(matched.internalId || matched.id)
      : entry.franchiseeId || entry.franchiseeName || '';
    const resolvedFranName = matched?.name || entry.franchiseeName || resolvedFranId;

    setFormFranchiseeId(resolvedFranId);
    setFormFranchiseeName(resolvedFranName);
    setStartDate(entry.startDate);
    setEndDate(entry.endDate);
    setLeaveType(entry.leaveType || 'Annual / Holiday Leave');

    const normalizedOps = normalizeOperatorsOnLeave(
      entry.operatorsOnLeave,
      entry.coveringOperators,
      resolvedFranName || entry.franchiseeName,
      entry.hasOperatorCovering,
      entry.noCoveragePlan
    );
    setOperatorsOnLeave(normalizedOps);
    setHasOperatorCovering(
      entry.hasOperatorCovering ?? normalizedOps.some((op) => op.hasReliefDriver)
    );
    setCoveringOperators(
      entry.coveringOperators && entry.coveringOperators.length > 0
        ? entry.coveringOperators.map((op) => ({ ...op }))
        : operatorsOnLeaveToCoveringDetails(normalizedOps)
    );
    setNoCoveragePlan(entry.noCoveragePlan || '');
    setCustomersInformed(entry.customersInformed);
    setCustomerNotificationMethod(entry.customerNotificationMethod || 'Email');
    setPlannedNotificationDate(entry.plannedNotificationDate || '');
    setNeedsHeadOfficeAssistance(Boolean(entry.needsHeadOfficeAssistance));
    setCustomerNotificationNotes(entry.customerNotificationNotes || '');
    setEmergencyContactPhone(entry.emergencyContactPhone || '');
    setHandoverNotes(entry.handoverNotes || '');
    if (entry.isOnlyPublicHolidays) {
      setAdditionalLeaveChoice(
        (entry.publicHolidayWarningAnswer as any) ||
        (entry.isTakingAdditionalLeave ? 'Yes' : 'No')
      );
      setAdditionalLeaveNotesInput(entry.additionalLeaveNotes || '');
    } else {
      setAdditionalLeaveChoice(null);
      setAdditionalLeaveNotesInput('');
    }
    setErrors({});
    setShowErrorSummary(false);

    if (!isFranchiseeUser) {
      fetchOperatorsForFranchisee(resolvedFranId, resolvedFranName);
    }

    if (formCardRef.current) {
      formCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Quick-fill from an existing territory operator
  const handleApplyTerritoryOperator = (op: Operator) => {
    const fullName = `${op.title ? `${op.title} ` : ''}${op.givenNames || ''} ${op.surname || ''
      }`.trim();
    const phone = op.contactPhone || '';
    const email = op.contactEmail || '';

    setHasOperatorCovering(true);
    setCoveringOperators((prev) => {
      // Check if already added
      if (prev.some((item) => item.operatorInternalId === op.internalId)) {
        return prev;
      }
      // If first slot is empty, replace it
      if (
        prev.length === 1 &&
        !prev[0].name.trim() &&
        !prev[0].phone.trim()
      ) {
        return [
          {
            id: prev[0].id,
            sourceType: 'existing_operator',
            operatorInternalId: op.internalId,
            name: fullName,
            phone,
            email,
            roleOrRelationship: op.employment
              ? `Registered Operator (${op.employment})`
              : 'Registered Territory Operator',
            shiftScope: 'Full Coverage (AM & PM)',
            coverageNotes: '',
          },
        ];
      }
      // Otherwise append as an additional covering operator
      return [
        ...prev,
        {
          id: `cov_${Date.now()}_${prev.length}`,
          sourceType: 'existing_operator',
          operatorInternalId: op.internalId,
          name: fullName,
          phone,
          email,
          roleOrRelationship: op.employment
            ? `Registered Operator (${op.employment})`
            : 'Registered Territory Operator',
          shiftScope: 'Full Coverage (AM & PM)',
          coverageNotes: '',
        },
      ];
    });

    // Clear operator validation errors
    setErrors((prev) => ({
      ...prev,
      coveringOperators: undefined,
      operatorFields: undefined,
    }));

    toast({
      title: 'Operator Selected',
      description: `${fullName}'s contact details have been filled in.`,
    });
  };

  const handleUpdateOperatorField = (
    id: string,
    field: keyof CoveringOperatorDetail,
    value: string
  ) => {
    setCoveringOperators((prev) =>
      prev.map((op) => (op.id === id ? { ...op, [field]: value } : op))
    );
    if (field === 'name' || field === 'phone') {
      setErrors((prev) => {
        if (!prev.operatorFields?.[id]) return prev;
        const nextOpFields = { ...prev.operatorFields };
        nextOpFields[id] = { ...nextOpFields[id], [field]: undefined };
        return {
          ...prev,
          coveringOperators: undefined,
          operatorFields: nextOpFields,
        };
      });
    }
  };

  const handleAddOperatorSlot = () => {
    setCoveringOperators((prev) => [
      ...prev,
      createBlankOperatorDetail(prev.length),
    ]);
  };

  const handleRemoveOperatorSlot = (id: string) => {
    setCoveringOperators((prev) => {
      const filtered = prev.filter((op) => op.id !== id);
      return filtered.length > 0 ? filtered : [createBlankOperatorDetail(0)];
    });
  };

  // Toggle Franchisee Owner on leave
  const handleToggleOwnerOnLeave = () => {
    const ownerName = formFranchiseeName || activeFranName || 'Franchisee Owner';
    setOperatorsOnLeave((prev) => {
      const isCurrentlyIncluded = prev.some(
        (o) => o.isOwner || o.operatorId === 'franchisee_owner'
      );
      if (isCurrentlyIncluded) {
        if (prev.length <= 1) {
          toast({
            title: 'At least one person required',
            description:
              'Please select another driver taking leave before unchecking the franchisee owner.',
            variant: 'destructive',
          });
          return prev;
        }
        return prev.filter((o) => !o.isOwner && o.operatorId !== 'franchisee_owner');
      } else {
        const ownerItem = createDefaultOwnerOperatorLeave(
          ownerName,
          emergencyContactPhone || tokenFranchiseeInfo?.mobile
        );
        return [ownerItem, ...prev];
      }
    });
    setErrors((prev) => ({
      ...prev,
      operatorsOnLeave: undefined,
      operatorLeaveFields: undefined,
    }));
  };

  // Toggle registered territory operator on leave
  const handleToggleTerritoryOperatorOnLeave = (op: Operator) => {
    setOperatorsOnLeave((prev) => {
      const exists = prev.some((item) => item.operatorId === op.internalId);
      if (exists) {
        if (prev.length <= 1) {
          toast({
            title: 'At least one person required',
            description: 'You must have at least one person selected for leave.',
            variant: 'destructive',
          });
          return prev;
        }
        return prev.filter((item) => item.operatorId !== op.internalId);
      } else {
        const newOpLeave = createOperatorLeaveFromTerritory(op, false);
        return [...prev, newOpLeave];
      }
    });
    setErrors((prev) => ({
      ...prev,
      operatorsOnLeave: undefined,
      operatorLeaveFields: undefined,
    }));
  };

  // Select all linked territory operators + franchisee owner
  const handleSelectAllOperators = () => {
    const ownerName = formFranchiseeName || activeFranName || 'Franchisee Owner';
    const ownerItem = createDefaultOwnerOperatorLeave(
      ownerName,
      emergencyContactPhone || tokenFranchiseeInfo?.mobile
    );
    const territoryItems = territoryOperators.map((op) =>
      createOperatorLeaveFromTerritory(op, false)
    );
    setOperatorsOnLeave([ownerItem, ...territoryItems]);
    setErrors((prev) => ({
      ...prev,
      operatorsOnLeave: undefined,
      operatorLeaveFields: undefined,
    }));
    toast({
      title: 'Whole Team Selected',
      description: `Selected all ${1 + territoryItems.length} team members taking leave.`,
    });
  };

  // Select only Franchisee Owner
  const handleSelectOwnerOnly = () => {
    const ownerName = formFranchiseeName || activeFranName || 'Franchisee Owner';
    const ownerItem = createDefaultOwnerOperatorLeave(
      ownerName,
      emergencyContactPhone || tokenFranchiseeInfo?.mobile
    );
    setOperatorsOnLeave([ownerItem]);
    setErrors((prev) => ({
      ...prev,
      operatorsOnLeave: undefined,
      operatorLeaveFields: undefined,
    }));
  };

  // Add custom unlisted operator on leave
  const handleAddCustomOperatorOnLeave = (name: string, phone?: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const newCustom: OperatorLeaveCoverage = {
      id: `op_leave_custom_${Date.now()}`,
      operatorId: `custom_${Date.now()}`,
      operatorName: trimmed,
      operatorPhone: phone?.trim() || '',
      isOwner: false,
      roleOrTitle: 'Custom Operator / Driver',
      hasReliefDriver: true,
      reliefDriverName: '',
      reliefDriverPhone: '',
      reliefDriverEmail: '',
      shiftScope: 'Full Coverage (AM & PM)',
      coverageNotes: '',
      noReliefPlan: '',
    };
    setOperatorsOnLeave((prev) => [...prev, newCustom]);
    setIsAddingCustomOp(false);
    setCustomOpName('');
    setCustomOpPhone('');
    setErrors((prev) => ({
      ...prev,
      operatorsOnLeave: undefined,
      operatorLeaveFields: undefined,
    }));
    toast({
      title: 'Driver Added to Leave',
      description: `${trimmed} has been added to the leave list.`,
    });
  };

  // Remove operator from leave
  const handleRemoveOperatorFromLeave = (id: string) => {
    setOperatorsOnLeave((prev) => {
      if (prev.length <= 1) {
        toast({
          title: 'At least one operator required',
          description: 'You cannot remove the only operator taking leave.',
          variant: 'destructive',
        });
        return prev;
      }
      return prev.filter((o) => o.id !== id);
    });
  };

  // Update operator on leave fields
  const handleUpdateOperatorLeaveField = (
    id: string,
    field: keyof OperatorLeaveCoverage,
    value: any
  ) => {
    setOperatorsOnLeave((prev) =>
      prev.map((op) => (op.id === id ? { ...op, [field]: value } : op))
    );
    if (
      field === 'reliefDriverName' ||
      field === 'reliefDriverPhone' ||
      field === 'reliefDriverEmail'
    ) {
      setErrors((prev) => {
        if (!prev.operatorLeaveFields?.[id]) return prev;
        const nextOpFields = { ...prev.operatorLeaveFields };
        nextOpFields[id] = { ...nextOpFields[id], [field]: undefined };
        return {
          ...prev,
          operatorsOnLeave: undefined,
          operatorLeaveFields: nextOpFields,
        };
      });
    }
  };

  // Quick-fill relief driver from a fellow operator
  const handleQuickFillReliefForOperator = (
    targetOpLeaveId: string,
    reliefSource: Operator | { name: string; phone?: string; email?: string }
  ) => {
    const fullName =
      'givenNames' in reliefSource
        ? `${reliefSource.title ? `${reliefSource.title} ` : ''}${reliefSource.givenNames || ''} ${reliefSource.surname || ''
          }`.trim()
        : reliefSource.name;
    const phone =
      'contactPhone' in reliefSource
        ? reliefSource.contactPhone || ''
        : reliefSource.phone || '';
    const email =
      'contactEmail' in reliefSource
        ? reliefSource.contactEmail || ''
        : reliefSource.email || '';

    setOperatorsOnLeave((prev) =>
      prev.map((op) =>
        op.id === targetOpLeaveId
          ? {
            ...op,
            hasReliefDriver: true,
            reliefDriverName: fullName,
            reliefDriverPhone: phone,
            reliefDriverEmail: email,
          }
          : op
      )
    );
    setErrors((prev) => {
      if (!prev.operatorLeaveFields?.[targetOpLeaveId]) return prev;
      const nextOpFields = { ...prev.operatorLeaveFields };
      nextOpFields[targetOpLeaveId] = {
        ...nextOpFields[targetOpLeaveId],
        reliefDriverName: undefined,
        reliefDriverPhone: undefined,
        reliefDriverEmail: undefined,
      };
      return {
        ...prev,
        operatorsOnLeave: undefined,
        operatorLeaveFields: nextOpFields,
      };
    });
    toast({
      title: 'Relief Driver Assigned',
      description: `${fullName} set as relief driver for this operator.`,
    });
  };

  // Validate form fields (used on blur and on submit)
  const validateForm = useCallback((): ValidationErrors => {
    const newErrors: ValidationErrors = {};

    if (!isFranchiseeUser && !formFranchiseeId.trim()) {
      newErrors.franchiseeId = 'Please select the franchise territory taking leave.';
    }

    if (!startDate) {
      newErrors.startDate = 'Please select your leave start date.';
    }

    if (!endDate) {
      newErrors.endDate = 'Please select your leave end date.';
    } else if (startDate && endDate < startDate) {
      newErrors.endDate = 'End date must be on or after the start date.';
    }

    // Validation for operators on leave and their relief drivers
    if (operatorsOnLeave.length === 0) {
      newErrors.operatorsOnLeave =
        'Please select at least one operator/driver taking leave.';
    } else {
      const opLeaveErrs: Record<
        string,
        {
          operatorName?: string;
          reliefDriverName?: string;
          reliefDriverPhone?: string;
          reliefDriverEmail?: string;
        }
      > = {};
      let hasAnyOpLeaveErr = false;

      operatorsOnLeave.forEach((op) => {
        const nameErr = !op.operatorName.trim()
          ? 'Please enter operator full name.'
          : undefined;
        let reliefNameErr: string | undefined;
        let reliefPhoneErr: string | undefined;
        let reliefEmailErr: string | undefined;

        if (op.hasReliefDriver) {
          if (!op.reliefDriverName?.trim()) {
            reliefNameErr = `Please enter ${op.operatorName}'s relief driver name.`;
          }
          if (!op.reliefDriverPhone?.trim()) {
            reliefPhoneErr = `Please enter ${op.operatorName}'s relief driver contact phone.`;
          }
          const emailVal = (op.reliefDriverEmail || '').trim();
          if (!emailVal) {
            reliefEmailErr = `Please enter ${op.operatorName}'s relief driver email address.`;
          } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
            reliefEmailErr = 'Please enter a valid email address (e.g. driver@example.com).';
          }
        }

        if (nameErr || reliefNameErr || reliefPhoneErr || reliefEmailErr) {
          hasAnyOpLeaveErr = true;
          opLeaveErrs[op.id] = {
            operatorName: nameErr,
            reliefDriverName: reliefNameErr,
            reliefDriverPhone: reliefPhoneErr,
            reliefDriverEmail: reliefEmailErr,
          };
        }
      });

      if (hasAnyOpLeaveErr) {
        newErrors.operatorsOnLeave =
          'Please complete the relief driver name, contact phone, and email address for all covered operators.';
        newErrors.operatorLeaveFields = opLeaveErrs;
      }
    }

    // Legacy coveringOperators validation if used
    if (hasOperatorCovering && coveringOperators.length > 0 && operatorsOnLeave.length === 0) {
      const opFieldErrors: Record<string, { name?: string; phone?: string }> = {};
      let hasAnyOpError = false;

      coveringOperators.forEach((op) => {
        const nameErr = !op.name.trim()
          ? 'Please enter the covering operator/driver full name.'
          : undefined;
        const phoneErr = !op.phone.trim()
          ? 'Please enter the covering operator/driver contact phone number.'
          : undefined;
        if (nameErr || phoneErr) {
          hasAnyOpError = true;
          opFieldErrors[op.id] = { name: nameErr, phone: phoneErr };
        }
      });

      if (hasAnyOpError) {
        newErrors.coveringOperators =
          'Please complete the name and contact phone number for your covering operator/driver.';
        newErrors.operatorFields = opFieldErrors;
      }
    }

    return newErrors;
  }, [
    isFranchiseeUser,
    formFranchiseeId,
    formFranchiseeName,
    startDate,
    endDate,
    operatorsOnLeave,
    hasOperatorCovering,
    coveringOperators,
  ]);

  const errorListForSummary = useMemo(() => {
    const list: Array<{ id: string; message: string }> = [];
    if (errors.franchiseeId) {
      list.push({ id: 'leave-franchisee-select', message: errors.franchiseeId });
    }
    if (errors.startDate) {
      list.push({ id: 'leave-start-date', message: errors.startDate });
    }
    if (errors.endDate) {
      list.push({ id: 'leave-end-date', message: errors.endDate });
    }
    if (errors.operatorLeaveFields) {
      Object.entries(errors.operatorLeaveFields).forEach(([opId, fieldErrs]) => {
        if (fieldErrs.operatorName) {
          list.push({
            id: `operator-onleave-name-${opId}`,
            message: fieldErrs.operatorName,
          });
        }
        if (fieldErrs.reliefDriverName) {
          list.push({
            id: `relief-driver-name-${opId}`,
            message: fieldErrs.reliefDriverName,
          });
        }
        if (fieldErrs.reliefDriverPhone) {
          list.push({
            id: `relief-driver-phone-${opId}`,
            message: fieldErrs.reliefDriverPhone,
          });
        }
        if (fieldErrs.reliefDriverEmail) {
          list.push({
            id: `relief-driver-email-${opId}`,
            message: fieldErrs.reliefDriverEmail,
          });
        }
      });
    } else if (errors.operatorsOnLeave) {
      list.push({
        id: 'coverage-section-heading',
        message: errors.operatorsOnLeave,
      });
    }
    if (errors.operatorFields) {
      Object.entries(errors.operatorFields).forEach(([opId, fieldErrs]) => {
        if (fieldErrs.name) {
          list.push({
            id: `operator-name-${opId}`,
            message: fieldErrs.name,
          });
        }
        if (fieldErrs.phone) {
          list.push({
            id: `operator-phone-${opId}`,
            message: fieldErrs.phone,
          });
        }
      });
    } else if (errors.coveringOperators) {
      list.push({
        id: 'coverage-section-heading',
        message: errors.coveringOperators,
      });
    }
    return list;
  }, [errors]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateForm();
    setErrors(validation);

    if (
      validation.franchiseeId ||
      validation.startDate ||
      validation.endDate ||
      validation.operatorsOnLeave ||
      validation.operatorLeaveFields ||
      validation.coveringOperators ||
      validation.operatorFields
    ) {
      if (validation.franchiseeId || validation.startDate || validation.endDate) {
        setWizardStep(1);
      } else if (
        validation.operatorsOnLeave ||
        validation.operatorLeaveFields ||
        validation.coveringOperators ||
        validation.operatorFields
      ) {
        setWizardStep(2);
      }
      setShowErrorSummary(true);
      setTimeout(() => {
        errorSummaryRef.current?.focus();
      }, 50);
      return;
    }

    setShowErrorSummary(false);

    // If an active leave registration already exists for these dates and has not been acknowledged,
    // prompt user with confirmation dialog: "Leave Already Submitted for These Dates"
    if (overlappingLeaveEval.hasOverlap && !dismissedOverlapWarning && !editingEntryId) {
      setIsDuplicateWarningModalOpen(true);
      return;
    }

    // If dates only include public holidays in the franchisee's state,
    // prompt user with warning dialog: "These dates are public holidays. Are you taking additional leave?"
    if (publicHolidayEval.isOnlyPublicHolidays) {
      setIsPublicHolidayWarningModalOpen(true);
      return;
    }

    await executeSubmitLeave();
  };

  const executeSubmitLeave = async (
    publicHolidayData?: {
      isTakingAdditionalLeave: boolean;
      additionalLeaveNotes?: string;
      publicHolidayWarningAnswer: 'Yes' | 'No';
    },
    options?: { allowOverlap?: boolean }
  ) => {
    setSubmitting(true);

    try {
      const headers = await buildHeaders();
      const computedHasCoverage = operatorsOnLeave.some((op) => op.hasReliefDriver);
      const computedCoveringOps = operatorsOnLeaveToCoveringDetails(operatorsOnLeave);
      const computedNoCoveragePlan =
        operatorsOnLeave.find((op) => !op.hasReliefDriver && op.noReliefPlan)?.noReliefPlan ||
        noCoveragePlan ||
        '';

      const payload = {
        id: editingEntryId || undefined,
        token: urlToken || undefined,
        allowOverlap: options?.allowOverlap ?? dismissedOverlapWarning,
        franchiseeId: formFranchiseeId || currentFranId,
        franchiseeName: formFranchiseeName || activeFranName,
        franchiseeState: formFranchiseeState,
        startDate,
        endDate,
        leaveType,
        operatorsOnLeave,
        hasOperatorCovering: computedHasCoverage,
        coveringOperators: computedCoveringOps,
        noCoveragePlan: !computedHasCoverage ? computedNoCoveragePlan : '',
        customersInformed,
        customerNotificationMethod: customersInformed
          ? customerNotificationMethod
          : '',
        plannedNotificationDate: !customersInformed
          ? plannedNotificationDate
          : '',
        needsHeadOfficeAssistance: !customersInformed
          ? needsHeadOfficeAssistance
          : false,
        customerNotificationNotes,
        emergencyContactPhone,
        handoverNotes,
        // Public holiday detection and additional leave confirmation
        isOnlyPublicHolidays: publicHolidayEval.isOnlyPublicHolidays,
        hasPublicHolidays: publicHolidayEval.hasPublicHolidays,
        detectedPublicHolidays: publicHolidayEval.publicHolidayNames,
        isTakingAdditionalLeave: publicHolidayData
          ? publicHolidayData.isTakingAdditionalLeave
          : false,
        additionalLeaveConfirmed: Boolean(publicHolidayData),
        additionalLeaveNotes: publicHolidayData?.additionalLeaveNotes || '',
        publicHolidayWarningAcknowledged: Boolean(publicHolidayData),
        publicHolidayWarningPrompt: publicHolidayEval.isOnlyPublicHolidays
          ? 'These dates are public holidays. Are you taking additional leave?'
          : '',
        publicHolidayWarningAnswer: publicHolidayData?.publicHolidayWarningAnswer || '',
      };

      const res = await fetch('/api/franchisee-leave', {
        method: editingEntryId ? 'PUT' : 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        if (res.status === 409 && data.duplicateConflict) {
          setServerConflictData({
            existingEntry: data.existingEntry,
            message: data.message,
            conflictingOperators: data.conflictingOperators,
          });
          setIsDuplicateWarningModalOpen(true);
          setSubmitting(false);
          return;
        }
        throw new Error(data.message || 'Failed to save leave entry.');
      }

      toast({
        title: editingEntryId
          ? 'Leave Registration Updated'
          : 'Time Off Registered & Teams Notified',
        description: `${formatAusDateDisplay(startDate)} – ${formatAusDateDisplay(
          endDate
        )} has been saved and emailed to Operations, Dispatch & Customer Service.`,
      });

      setIsPublicHolidayWarningModalOpen(false);
      resetForm();
      await loadLeaveData(true);
    } catch (err: any) {
      toast({
        title: 'Unable to Save Leave Registration',
        description: err?.message || 'An unexpected error occurred.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelLeaveEntry = async (entry: FranchiseeLeaveEntry) => {
    setCancellingId(entry.id);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          id: entry.id,
          token: urlToken || undefined,
          action: 'cancel',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to cancel leave entry.');
      }
      toast({
        title: 'Leave Cancelled',
        description: `Leave period (${formatAusDateDisplay(
          entry.startDate
        )} – ${formatAusDateDisplay(entry.endDate)}) has been marked as cancelled.`,
      });
      await loadLeaveData(true);
      if (selectedDetailEntry?.id === entry.id && data.entry) {
        setSelectedDetailEntry(data.entry);
      }
    } catch (err: any) {
      toast({
        title: 'Action Failed',
        description: err?.message || 'Could not cancel leave entry.',
        variant: 'destructive',
      });
    } finally {
      setCancellingId(null);
    }
  };

  const handleDeleteLeaveEntry = async (entry: FranchiseeLeaveEntry) => {
    setIsDeletingEntry(true);
    try {
      const headers = await buildHeaders();
      const res = await fetch(`/api/franchisee-leave?id=${encodeURIComponent(entry.id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to delete leave entry.');
      }
      toast({
        title: 'Leave Entry Deleted',
        description: `Leave registration for ${entry.franchiseeName} (${formatAusDateDisplay(
          entry.startDate
        )} – ${formatAusDateDisplay(entry.endDate)}) has been permanently deleted.`,
      });
      setDeletingEntry(null);
      if (selectedDetailEntry?.id === entry.id) {
        setSelectedDetailEntry(null);
      }
      await loadLeaveData(true);
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err?.message || 'Could not delete leave registration.',
        variant: 'destructive',
      });
    } finally {
      setIsDeletingEntry(false);
    }
  };

  const handleQuickMarkCustomersInformed = async (entry: FranchiseeLeaveEntry) => {
    setMarkingInformedId(entry.id);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          id: entry.id,
          token: urlToken || undefined,
          startDate: entry.startDate,
          endDate: entry.endDate,
          hasOperatorCovering: entry.hasOperatorCovering,
          coveringOperators: entry.coveringOperators,
          customersInformed: true,
          customerNotificationMethod:
            entry.customerNotificationMethod || 'Multiple Channels (Email, SMS & In-Person)',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update customer status.');
      }
      toast({
        title: 'Customers Marked as Informed',
        description: 'Customer awareness status has been updated to Informed.',
      });
      await loadLeaveData(true);
      if (selectedDetailEntry?.id === entry.id && data.entry) {
        setSelectedDetailEntry(data.entry);
      }
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.message || 'Could not update entry.',
        variant: 'destructive',
      });
    } finally {
      setMarkingInformedId(null);
    }
  };

  // Filtered entries for the register table
  const filteredEntries = useMemo(() => {
    const q = appliedFilters.searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (appliedFilters.statusFilter !== 'ALL' && entry.status !== appliedFilters.statusFilter) {
        return false;
      }
      if (appliedFilters.coverageFilter === 'COVERED' && !entry.hasOperatorCovering) {
        return false;
      }
      if (appliedFilters.coverageFilter === 'UNCOVERED' && entry.hasOperatorCovering) {
        return false;
      }
      if (appliedFilters.customerNoticeFilter === 'INFORMED' && !entry.customersInformed) {
        return false;
      }
      if (appliedFilters.customerNoticeFilter === 'NOT_INFORMED' && entry.customersInformed) {
        return false;
      }
      if (q) {
        const opsOnLeaveText = (entry.operatorsOnLeave || [])
          .map(
            (o) =>
              `${o.operatorName} ${o.operatorPhone || ''} ${o.reliefDriverName || ''} ${o.reliefDriverPhone || ''
              } ${o.reliefDriverEmail || ''}`
          )
          .join(' ')
          .toLowerCase();
        const opsText = (entry.coveringOperators || [])
          .map((o) => `${o.name} ${o.phone} ${o.email || ''}`)
          .join(' ')
          .toLowerCase();
        const hay = `${entry.franchiseeName} ${entry.leaveType || ''} ${entry.submittedByName
          } ${opsOnLeaveText} ${opsText} ${entry.customerNotificationNotes || ''} ${entry.handoverNotes || ''
          }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, appliedFilters]);

  // KPI metrics calculated from non-cancelled entries
  const kpiMetrics = useMemo(() => {
    const activeAndUpcoming = entries.filter(
      (e) => e.status === 'Active' || e.status === 'Upcoming'
    );
    const activeNow = entries.find((e) => e.status === 'Active');
    const nextUpcoming = entries.find((e) => e.status === 'Upcoming');
    const featuredLeave = activeNow || nextUpcoming || null;

    const coveredCount = activeAndUpcoming.filter(
      (e) => e.hasOperatorCovering && e.coveringOperators.length > 0
    ).length;
    const informedCount = activeAndUpcoming.filter((e) => e.customersInformed).length;

    // Count active declarations in the current focus cycle
    const currentCycleNoLeaveCount = noLeaveRecords.filter((r) => {
      if (activeCycle && r.periodKey !== activeCycle.id) return false;
      return r.status === 'active';
    }).length;

    return {
      totalActiveUpcoming: activeAndUpcoming.length,
      featuredLeave,
      coveredCount,
      uncoveredCount: activeAndUpcoming.length - coveredCount,
      informedCount,
      uninformedCount: activeAndUpcoming.length - informedCount,
      currentCycleNoLeaveCount,
    };
  }, [entries, noLeaveRecords, activeCycle]);

  // Filtered no-leave declarations for the directory table
  const filteredNoLeaveRecords = useMemo(() => {
    const q = appliedFilters.searchQuery.trim().toLowerCase();
    return noLeaveRecords.filter((rec) => {
      // Period / Cycle Filter
      if (appliedFilters.selectedCycleFilter === 'ACTIVE') {
        if (activeCycle && rec.periodKey !== activeCycle.id) return false;
      } else if (appliedFilters.selectedCycleFilter !== 'ALL') {
        if (rec.periodKey !== appliedFilters.selectedCycleFilter) return false;
      }

      if (
        appliedFilters.selectedFranchiseeFilter &&
        appliedFilters.selectedFranchiseeFilter !== 'ALL' &&
        String(rec.franchiseeId) !== String(appliedFilters.selectedFranchiseeFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = `${rec.franchiseeName} ${rec.confirmedByName} ${rec.confirmedByEmail} ${rec.notes || ''} ${rec.periodName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [noLeaveRecords, appliedFilters.selectedCycleFilter, activeCycle, appliedFilters.selectedFranchiseeFilter, appliedFilters.searchQuery]);

  // Check if current franchisee territory has an active no-leave confirmation
  const activeFranNoLeaveRecord = useMemo(() => {
    const currentId = formFranchiseeId || tokenFranchiseeInfo?.franchiseeId || currentFranId;
    if (!currentId) return null;
    return noLeaveRecords.find((r) => {
      const matchId = String(r.franchiseeId) === String(currentId);
      const isPeriodMatch = activeCycle ? r.periodKey === activeCycle.id : true;
      return matchId && isPeriodMatch && r.status === 'active';
    });
  }, [noLeaveRecords, formFranchiseeId, tokenFranchiseeInfo, currentFranId, activeCycle]);

  const hasActiveTableFilters =
    appliedFilters.statusFilter !== 'ALL' ||
    appliedFilters.coverageFilter !== 'ALL' ||
    appliedFilters.customerNoticeFilter !== 'ALL' ||
    appliedFilters.searchQuery.trim().length > 0 ||
    (!isFranchiseeUser && appliedFilters.selectedFranchiseeFilter !== 'ALL');

  const clearTableFilters = () => {
    resetFilters();
  };

  // Self-service request for a unique franchisee leave link
  const handleRequestSelfServiceLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestLinkEmail.trim() || !requestLinkEmail.includes('@')) {
      toast({
        variant: 'destructive',
        title: 'Valid Email Required',
        description: 'Please enter your registered MailPlus email address.',
      });
      return;
    }

    setIsRequestingLink(true);
    try {
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_link',
          email: requestLinkEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Could not dispatch leave register link.');
      }
      setRequestLinkSent(true);
      toast({
        title: 'Personalized Link Sent',
        description: data.message,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Request Failed',
        description: err?.message || 'Unable to send leave register link.',
      });
    } finally {
      setIsRequestingLink(false);
    }
  };

  // Franchisee / Admin: Confirm that Franchisee is Not Going on Leave (Working as Normal)
  const handleConfirmNoLeave = async (targetFranIdOverride?: string, notesOverride?: string) => {
    const targetId =
      targetFranIdOverride ||
      formFranchiseeId ||
      tokenFranchiseeInfo?.franchiseeId ||
      currentFranId;

    if (!targetId) {
      toast({
        variant: 'destructive',
        title: 'Franchisee Not Identified',
        description: 'Please choose or identify a franchisee territory first.',
      });
      return;
    }

    const matchedFran = allFranchisees.find(
      (f) => String(f.internalId || f.id) === String(targetId)
    );
    const targetName =
      matchedFran?.name ||
      formFranchiseeName ||
      tokenFranchiseeInfo?.franchiseeName ||
      activeFranName ||
      'MailPlus Franchise';

    setIsSubmittingNoLeave(true);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'record_no_leave',
          franchiseeId: targetId,
          franchiseeName: targetName,
          periodKey: activeCycle?.id,
          periodName: activeCycle?.name,
          validUntil: activeCycle?.validUntil,
          notes: notesOverride !== undefined ? notesOverride : noLeaveNotes,
          source:
            urlAction === 'no_leave' ||
              urlAction === 'not_taking_leave' ||
              isFromEmailActionRef.current
              ? 'email_button'
              : isInternalStaff
                ? 'admin_manual'
                : 'portal_button',
          token: urlToken || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to record response.');
      }

      toast({
        title: 'Confirmed: Working as Normal',
        description:
          data.message || `Recorded that ${targetName} is not taking leave for ${activeCycle?.name || 'this operational cycle'}.`,
      });

      // Mark auto prompt as completed so it never re-triggers
      autoPromptedActionRef.current = true;
      setAutoPromptedAction(true);

      // Clean query parameter from URL so page reloads don't re-trigger it
      if (typeof window !== 'undefined' && window.history) {
        try {
          const url = new URL(window.location.href);
          if (url.searchParams.has('action') || url.searchParams.has('response')) {
            url.searchParams.delete('action');
            url.searchParams.delete('response');
            window.history.replaceState({}, '', url.toString());
          }
        } catch {
          // ignore
        }
      }

      if (targetFranIdOverride || isAdminNoLeaveModalOpen) {
        setIsAdminNoLeaveModalOpen(false);
        setAdminNoLeaveFranId('');
        setNoLeaveNotes('');
      } else {
        // Change green CTA button to "Thank You - Please Close Screen"
        setNoLeaveConfirmedSuccess(true);
      }

      await loadLeaveData(true);
      setActiveTab('no_leave');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: err?.message || 'Could not record no-leave response.',
      });
    } finally {
      setIsSubmittingNoLeave(false);
    }
  };

  // Franchisee / Admin: Remove/Clear No-Leave declaration
  const handleDeleteNoLeave = async (targetId: string, franName: string) => {
    if (
      !confirm(
        `Are you sure you want to remove the "Working as Normal" status for ${franName}? This allows them to register upcoming leave.`
      )
    ) {
      return;
    }

    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'delete_no_leave',
          franchiseeId: targetId,
          periodKey: activeCycle?.id,
          token: urlToken || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to clear no-leave declaration.');
      }
      toast({
        title: 'Status Cleared',
        description: `Cleared "Working as Normal" status for ${franName}.`,
      });
      await loadLeaveData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Remove',
        description: err?.message || 'Could not clear no-leave declaration.',
      });
    }
  };

  // Admin / Operations: Reset and Archive Active Cycle Declarations
  const handleResetCycle = async (periodKeyToReset?: string) => {
    const targetPeriod = periodKeyToReset || activeCycle?.id || 'ALL';
    const targetName =
      cycles.find((c) => c.id === targetPeriod)?.name ||
      activeCycle?.name ||
      'the active cycle';

    if (
      !confirm(
        `Are you sure you want to reset all "Working as Normal" declarations for ${targetName}?\n\nThis will archive current declarations so that all franchisees start fresh for the next annual/seasonal broadcast.`
      )
    ) {
      return;
    }

    setIsResettingCycle(true);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'reset_cycle',
          periodKey: targetPeriod,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to reset cycle.');
      }
      toast({
        title: 'Cycle Reset Complete',
        description: data.message,
      });
      setIsCycleManagerOpen(false);
      await loadLeaveData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Reset Failed',
        description: err?.message || 'Could not reset cycle declarations.',
      });
    } finally {
      setIsResettingCycle(false);
    }
  };

  // Admin / Operations: Create or Activate a Leave Cycle
  const handleSaveCycle = async () => {
    if (!newCycleName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Cycle Name Required',
        description: 'Please provide a name for this leave cycle (e.g. Christmas & New Year Break 2027–2028).',
      });
      return;
    }

    setIsSavingCycle(true);
    try {
      const headers = await buildHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'save_cycle',
          name: newCycleName.trim(),
          startDate: newCycleStartDate,
          endDate: newCycleEndDate,
          validUntil: newCycleValidUntil || (newCycleEndDate ? `${newCycleEndDate}T23:59:59Z` : undefined),
          isActive: true,
          isAnnualHoliday: newCycleIsAnnual,
          description: newCycleDescription.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save cycle.');
      }
      toast({
        title: 'Leave Cycle Saved & Activated',
        description: data.message,
      });
      setNewCycleName('');
      setNewCycleStartDate('');
      setNewCycleEndDate('');
      setNewCycleValidUntil('');
      setNewCycleDescription('');
      setIsCycleManagerOpen(false);
      await loadLeaveData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save leave cycle.',
      });
    } finally {
      setIsSavingCycle(false);
    }
  };

  // Quick generate & copy shareable link for a franchisee (same link as in email template buttons)
  const handleGenerateLinkForFranchiseeId = async (
    targetFranId: string,
    copyImmediately = true
  ): Promise<string | null> => {
    if (!targetFranId) return null;
    setIsGeneratingOrSendingLink(true);
    try {
      const headers = await buildHeaders();
      const matchedFran = allFranchisees.find(
        (f) => String(f.internalId) === String(targetFranId)
      );
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'generate_or_send_link',
          franchiseeId: targetFranId,
          franchiseeName: matchedFran?.name || '',
          recipientEmail: matchedFran?.email || '',
          periodKey: activeCycle?.id,
          periodName: activeCycle?.name,
          sendEmail: false,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to generate shareable link.');
      }
      if (data.link) {
        const cleanLeaveLink = normalizeLinkForCurrentHost(data.link);
        const cleanNoLeaveLink = data.noLeaveLink
          ? normalizeLinkForCurrentHost(data.noLeaveLink)
          : '';
        setGeneratedLeaveLink(cleanLeaveLink);
        if (cleanNoLeaveLink) setGeneratedNoLeaveLink(cleanNoLeaveLink);
        setLinkTargetFranId(targetFranId);
        if (matchedFran?.email) setLinkRecipientEmail(matchedFran.email);

        if (copyImmediately && typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(cleanLeaveLink);
          toast({
            title: 'Shareable Leave Link Copied!',
            description: `Copied Leave Register link for ${data.franchiseeName || matchedFran?.name || 'Franchisee'
              } to clipboard. (Same link as the email button)`,
          });
        }
        return cleanLeaveLink;
      }
      return null;
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Could not generate link',
        description: err?.message || 'Please check franchisee selection.',
      });
      return null;
    } finally {
      setIsGeneratingOrSendingLink(false);
    }
  };

  const handleOpenShareLinkDialog = (targetFranId?: string) => {
    const selectedFran =
      targetFranId ||
      formFranchiseeId ||
      (appliedFilters.selectedFranchiseeFilter !== 'ALL' ? appliedFilters.selectedFranchiseeFilter : '') ||
      (allFranchisees[0]?.internalId ? String(allFranchisees[0].internalId) : '');

    setLinkTargetFranId(selectedFran);
    const matched = allFranchisees.find(
      (f) => String(f.internalId) === String(selectedFran)
    );
    setLinkRecipientEmail(matched?.email || '');
    setGeneratedLeaveLink('');
    setGeneratedNoLeaveLink('');
    setIsLinkDialogOpen(true);

    if (selectedFran) {
      handleGenerateLinkForFranchiseeId(selectedFran, false);
    }
  };

  // Admin / Operations: Generate or send unique franchisee leave link
  const handleGenerateOrSendFranchiseeLink = async (sendEmail: boolean) => {
    if (!linkTargetFranId) {
      toast({
        variant: 'destructive',
        title: 'Select a Franchisee',
        description: 'Please choose a franchisee territory first.',
      });
      return;
    }

    setIsGeneratingOrSendingLink(true);
    try {
      const headers = await buildHeaders();
      const matchedFran = allFranchisees.find(
        (f) => String(f.internalId) === String(linkTargetFranId)
      );
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'generate_or_send_link',
          franchiseeId: linkTargetFranId,
          franchiseeName: matchedFran?.name || '',
          recipientEmail: linkRecipientEmail.trim() || matchedFran?.email || '',
          periodKey: activeCycle?.id,
          periodName: activeCycle?.name,
          sendEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (data.link) setGeneratedLeaveLink(data.link);
        if (data.noLeaveLink) setGeneratedNoLeaveLink(data.noLeaveLink);
        throw new Error(data.message || 'Failed to generate franchisee link.');
      }

      if (data.link) {
        const cleanLeaveLink = normalizeLinkForCurrentHost(data.link);
        const cleanNoLeaveLink = data.noLeaveLink
          ? normalizeLinkForCurrentHost(data.noLeaveLink)
          : '';
        setGeneratedLeaveLink(cleanLeaveLink);
        if (cleanNoLeaveLink) setGeneratedNoLeaveLink(cleanNoLeaveLink);
        if (!sendEmail && typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(cleanLeaveLink);
        }
      }

      toast({
        title: sendEmail
          ? 'Email Sent with Yes & No Buttons'
          : 'Unique Franchisee Link Copied',
        description: sendEmail
          ? data.message
          : `Copied unique Leave Register link for ${data.franchiseeName || matchedFran?.name || 'Franchisee'
          } to clipboard.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Action Failed',
        description: err?.message || 'Could not generate or send link.',
      });
    } finally {
      setIsGeneratingOrSendingLink(false);
    }
  };

  if (authLoading || loading) {
    return (
      <FullScreenLoader message="Loading Franchisee Leave Register & Operator Coverage..." />
    );
  }

  // Unauthenticated without a valid token: show self-service email link request card on #d0dfcd
  if (!userProfile && (!urlToken || tokenError)) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-4 sm:p-6">
        <Card className="w-full max-w-lg bg-white border-slate-200 shadow-lg overflow-hidden">
          <div className="bg-gradient-to-r from-[#095c7b] to-[#042f40] text-white px-6 py-5 flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-white/10 border border-white/15">
              <CalendarOff className="h-5 w-5 text-[#eaf143]" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight">
                MailPlus Franchisee Leave Register
              </h1>
              <p className="text-xs text-slate-200">
                Personalized Franchisee Time Off &amp; Relief Driver Portal
              </p>
            </div>
          </div>

          <CardContent className="p-6 space-y-5">
            {tokenError && (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-start gap-2.5"
              >
                <AlertTriangle
                  className="h-4 w-4 text-amber-600 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{tokenError}</span>
              </div>
            )}

            {requestLinkSent ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-5 text-center space-y-2">
                <CheckCircle2
                  className="h-8 w-8 text-emerald-600 mx-auto"
                  aria-hidden="true"
                />
                <h2 className="text-sm font-bold text-emerald-950">
                  Check Your MailPlus Inbox
                </h2>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  We have emailed a personalized{' '}
                  <strong>&ldquo;Register Your Planned Time Off&rdquo;</strong> button to{' '}
                  <strong>{requestLinkEmail}</strong>. Click the button in that email to
                  open your franchise&apos;s Leave Register directly.
                </p>
              </div>
            ) : (
              <form onSubmit={handleRequestSelfServiceLink} className="space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Enter your registered MailPlus franchisee email address below and we
                  will send you an email with a personalized button linked directly to
                  your franchise territory.
                </p>
                <div className="space-y-1.5">
                  <Label
                    htmlFor="self-service-leave-email"
                    className="text-xs font-semibold text-slate-800"
                  >
                    Registered MailPlus Email Address
                  </Label>
                  <Input
                    id="self-service-leave-email"
                    type="email"
                    required
                    placeholder="e.g. yourfranchise@mailplus.com.au"
                    value={requestLinkEmail}
                    onChange={(e) => setRequestLinkEmail(e.target.value)}
                    className="bg-white h-10 text-sm"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={isRequestingLink}
                  className="w-full bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs h-10 cursor-pointer"
                >
                  {isRequestingLink ? (
                    <>
                      <RefreshCw
                        className="h-4 w-4 mr-2 animate-spin"
                        aria-hidden="true"
                      />
                      Sending Personalized Email Link...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4 mr-2" aria-hidden="true" />
                      Email Me My Personalized Leave Register Link
                    </>
                  )}
                </Button>
              </form>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span>Already have a ProspectPlus login?</span>
              <Link
                href={`/signin?redirect=${encodeURIComponent('/franchisee/leave-register')}${requestLinkEmail ? `&email=${encodeURIComponent(requestLinkEmail)}` : ''}`}
                className="font-bold text-[#095c7b] hover:underline"
              >
                Sign In to Portal &rarr;
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (userProfile && !hasPageAccess) {
    return <AccessDenied customPageName="Franchisee Leave Register" />;
  }

  // Wizard Navigation & Step Validation
  const handleApplyPreset = (preset: 'nextWeek' | 'twoWeeks' | 'christmas' | 'easter') => {
    const today = new Date();
    const curYear = today.getFullYear();
    if (preset === 'nextWeek') {
      const nextMon = new Date(today);
      const daysUntilMon = ((1 + 7 - today.getDay()) % 7) || 7;
      nextMon.setDate(today.getDate() + daysUntilMon);
      const nextFri = new Date(nextMon);
      nextFri.setDate(nextMon.getDate() + 4);
      setStartDate(nextMon.toISOString().slice(0, 10));
      setEndDate(nextFri.toISOString().slice(0, 10));
    } else if (preset === 'twoWeeks') {
      const nextMon = new Date(today);
      const daysUntilMon = ((1 + 7 - today.getDay()) % 7) || 7;
      nextMon.setDate(today.getDate() + daysUntilMon);
      const endSecondFri = new Date(nextMon);
      endSecondFri.setDate(nextMon.getDate() + 11);
      setStartDate(nextMon.toISOString().slice(0, 10));
      setEndDate(endSecondFri.toISOString().slice(0, 10));
    } else if (preset === 'christmas') {
      const targetYear = today.getMonth() === 11 && today.getDate() > 26 ? curYear + 1 : curYear;
      setStartDate(`${targetYear}-12-24`);
      setEndDate(`${targetYear + 1}-01-04`);
    } else if (preset === 'easter') {
      const targetYear = curYear >= 2026 ? curYear : 2026;
      setStartDate(`${targetYear}-04-03`);
      setEndDate(`${targetYear}-04-07`);
    }
    setErrors((prev) => ({ ...prev, startDate: undefined, endDate: undefined }));
  };

  const validateStep1 = (): boolean => {
    const step1Errors: ValidationErrors = {};
    if (!isFranchiseeUser && !formFranchiseeId.trim()) {
      step1Errors.franchiseeId = 'Please select the franchise territory taking leave.';
    }
    if (!startDate) {
      step1Errors.startDate = 'Please select your leave start date.';
    }
    if (!endDate) {
      step1Errors.endDate = 'Please select your leave end date.';
    } else if (startDate && endDate < startDate) {
      step1Errors.endDate = 'End date must be on or after the start date.';
    }

    if (Object.keys(step1Errors).length > 0) {
      setErrors((prev) => ({ ...prev, ...step1Errors }));
      setShowErrorSummary(true);
      return false;
    }
    setErrors((prev) => {
      const next = { ...prev };
      delete next.franchiseeId;
      delete next.startDate;
      delete next.endDate;
      return next;
    });
    setShowErrorSummary(false);
    return true;
  };

  const validateStep2 = (): boolean => {
    const step2Errors: ValidationErrors = {};
    if (operatorsOnLeave.length === 0) {
      step2Errors.operatorsOnLeave =
        'Please select at least one operator/driver taking leave.';
    } else {
      const opLeaveErrs: Record<
        string,
        {
          operatorName?: string;
          reliefDriverName?: string;
          reliefDriverPhone?: string;
          reliefDriverEmail?: string;
        }
      > = {};
      let hasAnyOpLeaveErr = false;

      operatorsOnLeave.forEach((op) => {
        const nameErr = !op.operatorName.trim()
          ? 'Please enter operator full name.'
          : undefined;
        let reliefNameErr: string | undefined;
        let reliefPhoneErr: string | undefined;
        let reliefEmailErr: string | undefined;

        if (op.hasReliefDriver) {
          if (!op.reliefDriverName?.trim()) {
            reliefNameErr = `Please enter ${op.operatorName}'s relief driver name.`;
          }
          if (!op.reliefDriverPhone?.trim()) {
            reliefPhoneErr = `Please enter ${op.operatorName}'s relief driver contact phone.`;
          }
          const emailVal = (op.reliefDriverEmail || '').trim();
          if (!emailVal) {
            reliefEmailErr = `Please enter ${op.operatorName}'s relief driver email address.`;
          } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
            reliefEmailErr = 'Please enter a valid email address (e.g. driver@example.com).';
          }
        }

        if (nameErr || reliefNameErr || reliefPhoneErr || reliefEmailErr) {
          hasAnyOpLeaveErr = true;
          opLeaveErrs[op.id] = {
            operatorName: nameErr,
            reliefDriverName: reliefNameErr,
            reliefDriverPhone: reliefPhoneErr,
            reliefDriverEmail: reliefEmailErr,
          };
        }
      });

      if (hasAnyOpLeaveErr) {
        step2Errors.operatorsOnLeave =
          'Please complete the relief driver name, contact phone, and email address for all covered operators.';
        step2Errors.operatorLeaveFields = opLeaveErrs;
      }
    }

    if (Object.keys(step2Errors).length > 0) {
      setErrors((prev) => ({ ...prev, ...step2Errors }));
      setShowErrorSummary(true);
      return false;
    }
    setErrors((prev) => {
      const next = { ...prev };
      delete next.operatorsOnLeave;
      delete next.operatorLeaveFields;
      return next;
    });
    setShowErrorSummary(false);
    return true;
  };

  const handleNextToStep2 = () => {
    if (validateStep1()) {
      setWizardStep(2);
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleNextToStep3 = () => {
    if (validateStep2()) {
      setWizardStep(3);
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleJumpToStep = (targetStep: 1 | 2 | 3) => {
    if (targetStep === 1) {
      setWizardStep(1);
    } else if (targetStep === 2) {
      if (validateStep1()) setWizardStep(2);
    } else if (targetStep === 3) {
      if (validateStep1() && validateStep2()) setWizardStep(3);
    }
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd]">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Top Brand Header & Toolbar */}
        <div className="space-y-3">
          <PageHeader
            eyebrow={
              <Badge className="bg-white text-[#095c7b] border border-[#1A3D33]/10 hover:bg-white font-bold text-xs shadow-2xs whitespace-nowrap">
                {isFranchiseeUser ? activeFranName : 'NETWORK OPERATIONS & FRANCHISEES'}
              </Badge>
            }
            title="Franchisee Leave Register"
            description="Planning some well-deserved time off? Register your dates, let us know who is covering your runs, and our Operations, Dispatch, and Customer Service teams will keep your territory running smoothly while you are away."
            descriptionClassName="leading-relaxed"
            actions={
              <>
                {isAdminOrSuperAdmin && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenShareLinkDialog()}
                    className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 text-xs font-semibold h-9 cursor-pointer gap-1.5 shadow-xs"
                  >
                    <Share2 className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                    Generate Shareable Link
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    resetForm();
                    formCardRef.current?.scrollIntoView({
                      behavior: 'smooth',
                      block: 'start',
                    });
                  }}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs h-9 px-4 shadow-xs cursor-pointer"
                >
                  <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  Register New Time Off
                </Button>
              </>
            }
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                asChild
                variant="outline"
                size="sm"
                className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 text-xs font-semibold h-9 cursor-pointer gap-1.5 shadow-xs"
              >
                <Link href="/franchisee/leave-coverage">
                  <ShieldCheck className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                  Leave &amp; Coverage Tracker
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                </Link>
              </Button>
              {userProfile && (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="bg-white hover:bg-slate-50 text-[#1A3D33] border-[#1A3D33]/15 text-xs font-semibold h-9 cursor-pointer gap-1.5 shadow-xs"
                >
                  <Link href="/operations/run-schedules">
                    <Clock className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                    Customer Run Schedules
                  </Link>
                </Button>
              )}
            </div>

            {(userProfile || (!isFranchiseeUser && allFranchisees.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2.5">
                {userProfile && <FranchiseeSwitcher />}
                {!isFranchiseeUser && allFranchisees.length > 0 && (
                  <div className="w-full sm:w-64">
                    <SearchableSelect
                      value={formFranchiseeId || (appliedFilters.selectedFranchiseeFilter !== 'ALL' ? appliedFilters.selectedFranchiseeFilter : 'ALL')}
                      onValueChange={handleFormFranchiseeChange}
                      placeholder="All Territories (Network)"
                      searchPlaceholder="Search territory..."
                      sortAlphabetically={true}
                      triggerClassName="h-9 bg-white hover:bg-slate-50 border-[#1A3D33]/15 text-[#1A3D33] text-xs font-semibold rounded-lg shadow-xs cursor-pointer focus:ring-1 focus:ring-[#095c7b]"
                    >
                      <SearchableSelectItem value="ALL">All Franchisees (Network)</SearchableSelectItem>
                      {allFranchisees.map((fran) => {
                        const franVal = String(fran.internalId || fran.id);
                        return (
                          <SearchableSelectItem key={franVal} value={franVal} label={fran.name}>
                            {fran.name}
                          </SearchableSelectItem>
                        );
                      })}
                    </SearchableSelect>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Personalized Franchisee Email Link Verification Banner */}
        {(urlToken || tokenFranchiseeInfo?.isTokenAuthenticated) && (
          <div className="bg-white border-2 border-[#095c7b]/25 rounded-xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">
                    Personalized Franchisee Leave Link Active — {activeFranName}
                  </h2>
                  <Badge className="bg-emerald-100 text-emerald-900 border border-emerald-300 text-[11px] font-semibold">
                    Verified Unique Franchise Link
                  </Badge>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  This page is uniquely linked to{' '}
                  <strong>{activeFranName}</strong>
                  {tokenFranchiseeInfo?.contactName
                    ? ` (${tokenFranchiseeInfo.contactName})`
                    : ''}
                  . Any time off or operator coverage submitted below automatically updates
                  your franchise record and notifies Operations, Dispatch &amp; Customer
                  Service.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Existing Registered Leave on Record Notice */}
        {territoryActiveLeaves.length > 0 && !editingEntryId && (
          <div className="bg-white rounded-xl border border-sky-200 bg-sky-50/70 p-4 shadow-2xs animate-in fade-in duration-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-[#095c7b] text-white shrink-0 mt-0.5 shadow-2xs">
                  <CalendarCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Active Leave on Record for {activeFranName || formFranchiseeName}
                    </h3>
                    <Badge className="bg-[#095c7b] text-white text-[11px] font-bold">
                      {territoryActiveLeaves.length} Registered Booking{territoryActiveLeaves.length === 1 ? '' : 's'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 mt-1 space-y-1">
                    {territoryActiveLeaves.slice(0, 3).map((l) => (
                      <p key={l.id}>
                        &bull; <strong>{formatAusDateDisplay(l.startDate)} &ndash; {formatAusDateDisplay(l.endDate)}</strong>
                        {' '}&mdash; {(l.operatorsOnLeave || []).map((o) => o.operatorName).join(', ') || 'Franchisee'}
                        {' '}<span className={l.hasOperatorCovering ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          ({l.hasOperatorCovering ? 'Relief Driver Covered' : 'No Coverage Plan'})
                        </span>
                      </p>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleStartEdit(territoryActiveLeaves[0])}
                  className="h-8 bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold cursor-pointer shadow-2xs"
                >
                  <Edit3 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  View / Edit Existing Leave
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Operational Focus Cycle Banner */}
        {activeCycle && (
          <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b] shrink-0">
                <CalendarRange className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Active Operational Leave Cycle
                  </span>
                  <Badge className="bg-emerald-600 text-white text-xs font-semibold">
                    {activeCycle.name}
                  </Badge>
                  {activeCycle.isAnnualHoliday && (
                    <Badge variant="outline" className="border-amber-400 text-amber-800 text-[11px] bg-amber-50">
                      Annual Holiday Period
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  {activeCycle.startDate && activeCycle.endDate ? (
                    <>
                      Coverage Window:{' '}
                      <strong className="text-slate-800">
                        {formatAusDateDisplay(activeCycle.startDate)} – {formatAusDateDisplay(activeCycle.endDate)}
                      </strong>
                      {activeCycle.validUntil && (
                        <>
                          {' '}• Declarations auto-expire on{' '}
                          <strong className="text-slate-800">
                            {formatAusDateDisplay(activeCycle.validUntil.slice(0, 10))}
                          </strong>
                        </>
                      )}
                    </>
                  ) : (
                    activeCycle.description || 'Active leave registration period'
                  )}
                </p>
              </div>
            </div>

            {isInternalStaff && (
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCycleManagerOpen(true)}
                  className="h-8 text-xs font-semibold bg-white text-slate-700 hover:text-slate-900 border-slate-300 gap-1.5 cursor-pointer shadow-2xs"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#095c7b]" />
                  Cycle &amp; Reset Manager
                </Button>
              </div>
            )}
          </div>
        )}

        {/* KPI Summary Cards on Crisp White */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {/* Card 1: Current / Next Leave Status */}
          <Card className="bg-white border-slate-200 shadow-xs">
            <CardContent className="p-4 flex items-start gap-3.5">
              <div className="p-2.5 bg-[#095c7b]/10 rounded-lg text-[#095c7b] shrink-0">
                <CalendarRange className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500 font-medium">
                  {kpiMetrics.featuredLeave?.status === 'Active'
                    ? 'Currently On Leave'
                    : 'Next Scheduled Leave'}
                </p>
                {kpiMetrics.featuredLeave ? (
                  <>
                    <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
                      {formatAusDateDisplay(kpiMetrics.featuredLeave.startDate)} –{' '}
                      {formatAusDateDisplay(kpiMetrics.featuredLeave.endDate)}
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5 font-medium">
                      {kpiMetrics.featuredLeave.totalCalendarDays} calendar day
                      {kpiMetrics.featuredLeave.totalCalendarDays === 1 ? '' : 's'} (
                      {kpiMetrics.featuredLeave.totalBusinessDays} business day
                      {kpiMetrics.featuredLeave.totalBusinessDays === 1 ? '' : 's'})
                    </p>
                  </>
                ) : (
                  <p className="text-sm font-bold text-slate-700 mt-0.5">
                    No Upcoming Leave
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Active & Upcoming Count */}
          <Card className="bg-white border-slate-200 shadow-xs">
            <CardContent className="p-4 flex items-start gap-3.5">
              <div className="p-2.5 bg-sky-50 rounded-lg text-sky-700 shrink-0">
                <CalendarCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">
                  Active &amp; Upcoming Leaves
                </p>
                <p className="text-xl font-bold text-slate-900 mt-0.5">
                  {kpiMetrics.totalActiveUpcoming}
                </p>
                <p className="text-[11px] text-slate-500">
                  {entries.length} total record{entries.length === 1 ? '' : 's'} in
                  register
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Card 3: Operator / Driver Coverage */}
          <Card className="bg-white border-slate-200 shadow-xs">
            <CardContent className="p-4 flex items-start gap-3.5">
              <div
                className={cn(
                  'p-2.5 rounded-lg shrink-0',
                  kpiMetrics.uncoveredCount > 0
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-emerald-50 text-emerald-700'
                )}
              >
                <Truck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">
                  Operator / Driver Coverage
                </p>
                <p className="text-xl font-bold text-slate-900 mt-0.5">
                  {kpiMetrics.coveredCount} / {kpiMetrics.totalActiveUpcoming} Covered
                </p>
                <p
                  className={cn(
                    'text-[11px] font-medium',
                    kpiMetrics.uncoveredCount > 0
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  )}
                >
                  {kpiMetrics.uncoveredCount > 0
                    ? `${kpiMetrics.uncoveredCount} leave period(s) without driver cover`
                    : 'All upcoming leave periods covered'}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Card 4: Customer Notification Readiness */}
          <Card className="bg-white border-slate-200 shadow-xs">
            <CardContent className="p-4 flex items-start gap-3.5">
              <div
                className={cn(
                  'p-2.5 rounded-lg shrink-0',
                  kpiMetrics.uninformedCount > 0
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-emerald-50 text-emerald-700'
                )}
              >
                <BellRing className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">
                  Customer Notifications
                </p>
                <p className="text-xl font-bold text-slate-900 mt-0.5">
                  {kpiMetrics.informedCount} / {kpiMetrics.totalActiveUpcoming} Informed
                </p>
                <p
                  className={cn(
                    'text-[11px] font-medium',
                    kpiMetrics.uninformedCount > 0
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  )}
                >
                  {kpiMetrics.uninformedCount > 0
                    ? `${kpiMetrics.uninformedCount} leave period(s) pending customer notice`
                    : 'Customers informed for all upcoming leaves'}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Card 5: Franchisees Working as Normal */}
          <Card className="bg-white border-slate-200 shadow-xs">
            <CardContent className="p-4 flex items-start gap-3.5">
              <div className="p-2.5 bg-emerald-50 rounded-lg text-emerald-700 shrink-0">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500 font-medium truncate">
                  Working As Normal
                </p>
                <p className="text-xl font-bold text-slate-900 mt-0.5">
                  {kpiMetrics.currentCycleNoLeaveCount}
                </p>
                <p className="text-[11px] text-emerald-700 font-medium truncate">
                  {activeCycle?.name
                    ? `${activeCycle.name.split(' ')[0]} Cycle Active`
                    : 'Current Cycle Active'}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Active Franchise Territory "Working as Normal" Banner */}
        {activeFranNoLeaveRecord && (
          <div className="rounded-xl border border-emerald-300 bg-white p-4 shadow-xs text-slate-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 shrink-0 mt-0.5">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Territory Status: Working As Normal (No Planned Leave)
                  </h3>
                  <Badge className="bg-emerald-100 text-emerald-900 border border-emerald-300 text-[11px] font-semibold">
                    Confirmed Active Run
                  </Badge>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Recorded by <strong>{activeFranNoLeaveRecord.confirmedByName}</strong>
                  {activeFranNoLeaveRecord.confirmedByEmail
                    ? ` (${activeFranNoLeaveRecord.confirmedByEmail})`
                    : ''}{' '}
                  on{' '}
                  {new Date(activeFranNoLeaveRecord.confirmedAt).toLocaleDateString('en-AU', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}{' '}
                  &bull; Operations &amp; Dispatch have this territory marked as operating normally.
                </p>
                {activeFranNoLeaveRecord.notes && (
                  <p className="text-xs italic text-slate-700 mt-1 bg-slate-50 border border-slate-200 rounded px-2 py-1">
                    &ldquo;{activeFranNoLeaveRecord.notes}&rdquo;
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setNoLeaveConfirmedSuccess(false);
                  setNoLeaveNotes(activeFranNoLeaveRecord.notes || '');
                  setIsNoLeaveModalOpen(true);
                }}
                className="text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:bg-slate-50 h-8 cursor-pointer"
              >
                Update Notes
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  handleDeleteNoLeave(
                    activeFranNoLeaveRecord.franchiseeId,
                    activeFranNoLeaveRecord.franchiseeName
                  )
                }
                className="text-xs font-semibold bg-white border-red-200 text-red-700 hover:bg-red-50 h-8 cursor-pointer"
              >
                Clear Status
              </Button>
            </div>
          </div>
        )}

        {/* Main Workbench Grid: Registration Form + Leave Register Table */}
        <div ref={formCardRef} className="space-y-6">
          {/* REGISTRATION / EDIT FORM CARD */}
          <Card className="bg-white border-slate-200 shadow-sm overflow-hidden">
            <CardHeader className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <CalendarOff
                      className="h-5 w-5 text-[#095c7b]"
                      aria-hidden="true"
                    />
                    {editingEntryId
                      ? 'Update Registered Leave & Coverage Details'
                      : 'Register Franchisee Time Off & Coverage'}
                  </CardTitle>
                  <Badge className="bg-[#095c7b] text-white font-bold text-xs">
                    Step {wizardStep} of 3
                  </Badge>
                  {editingEntryId && (
                    <Badge className="bg-amber-100 text-amber-900 border border-amber-300 font-semibold text-xs">
                      Editing Existing Record
                    </Badge>
                  )}
                </div>
                <CardDescription className="text-xs text-slate-600 mt-1">
                  Tell us when you will be away and who is covering your runs so our support
                  teams can keep your customers and daily pickups running without a hitch.
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setNoLeaveConfirmedSuccess(false);
                    setNoLeaveNotes(activeFranNoLeaveRecord?.notes || '');
                    setIsNoLeaveModalOpen(true);
                  }}
                  className="h-8 text-xs font-semibold border-slate-300 bg-white hover:bg-slate-50 text-slate-700 gap-1.5 cursor-pointer shadow-2xs"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Not Taking Leave? Let Operations Know
                </Button>

                {editingEntryId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetForm}
                    className="text-xs font-semibold h-8 cursor-pointer"
                  >
                    Cancel Editing
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="p-6">
              {/* Focusable Error Summary for Accessibility (ui-ux-pro-max) */}
              {showErrorSummary && errorListForSummary.length > 0 && (
                <div
                  ref={errorSummaryRef}
                  role="alert"
                  tabIndex={-1}
                  aria-labelledby="leave-form-error-summary-title"
                  className="mb-6 rounded-xl border-2 border-red-300 bg-red-50/90 p-4 text-red-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle
                      className="h-5 w-5 text-red-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1.5">
                      <h2
                        id="leave-form-error-summary-title"
                        className="text-sm font-bold text-red-900"
                      >
                        Please fix the following before submitting your leave register:
                      </h2>
                      <ul className="list-disc pl-5 text-xs space-y-1 font-medium text-red-800">
                        {errorListForSummary.map((errItem) => (
                          <li key={errItem.id}>
                            <a
                              href={`#${errItem.id}`}
                              onClick={(e) => {
                                e.preventDefault();
                                const el = document.getElementById(errItem.id);
                                el?.focus();
                                el?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'center',
                                });
                              }}
                              className="underline hover:text-red-950 font-semibold"
                            >
                              {errItem.message}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-6">
                {/* Internal Staff Franchisee Selector (Prominently at the top above the wizard steps) */}
                {!isFranchiseeUser && (
                  <div className="rounded-xl border-2 border-[#095c7b]/25 bg-gradient-to-r from-sky-50/70 via-slate-50 to-white p-4 shadow-xs">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                      <div>
                        <div className="flex items-center gap-2">
                          <Store className="h-4 w-4 text-[#095c7b]" />
                          <Label
                            htmlFor="leave-franchisee-select"
                            className="text-xs font-bold uppercase tracking-wider text-slate-800"
                          >
                            Franchise Territory <span className="text-red-600">*</span>
                          </Label>
                          {formFranchiseeId && (
                            <Badge className="bg-[#095c7b] text-white text-[10px] font-bold">
                              Selected Territory
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Select the franchisee territory you are logging leave or viewing coverage for.
                        </p>
                      </div>

                      <div>
                        <SearchableSelect
                          id="leave-franchisee-select"
                          value={formFranchiseeId}
                          onValueChange={handleFormFranchiseeChange}
                          placeholder="Choose Franchisee Territory..."
                          searchPlaceholder="Search territory..."
                          sortAlphabetically={true}
                          triggerClassName="bg-white h-10 text-sm border-slate-300 font-medium w-full"
                        >
                          {formFranchiseeId &&
                            !allFranchisees.some(
                              (f) =>
                                String(f.internalId || f.id) ===
                                String(formFranchiseeId)
                            ) && (
                              <SearchableSelectItem value={String(formFranchiseeId)} label={formFranchiseeName || String(formFranchiseeId)}>
                                {formFranchiseeName || formFranchiseeId}
                              </SearchableSelectItem>
                            )}
                          {allFranchisees.map((fran) => {
                            const franVal = String(fran.internalId || fran.id);
                            return (
                              <SearchableSelectItem key={franVal} value={franVal} label={fran.name}>
                                {fran.name}
                              </SearchableSelectItem>
                            );
                          })}
                        </SearchableSelect>

                        {errors.franchiseeId && (
                          <p
                            id="leave-franchisee-error"
                            className="text-xs font-semibold text-red-600 mt-1"
                          >
                            {errors.franchiseeId}
                          </p>
                        )}

                        {/* Quick action for Admin / Superadmin to copy or view shareable link */}
                        {isAdminOrSuperAdmin && formFranchiseeId && (
                          <div className="flex flex-wrap items-center gap-2 mt-2 pt-1 border-t border-slate-200">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isGeneratingOrSendingLink}
                              onClick={() => handleGenerateLinkForFranchiseeId(formFranchiseeId, true)}
                              className="h-7 text-xs font-semibold border-sky-300 bg-sky-50/80 text-sky-900 hover:bg-sky-100 cursor-pointer gap-1.5 shadow-2xs"
                            >
                              {isGeneratingOrSendingLink ? (
                                <Loader2 className="h-3 w-3 animate-spin text-[#095c7b]" />
                              ) : (
                                <Share2 className="h-3 w-3 text-[#095c7b]" />
                              )}
                              <span>Copy Shareable Link for this Franchisee</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenShareLinkDialog(formFranchiseeId)}
                              className="h-7 text-xs text-slate-600 hover:text-slate-900 cursor-pointer gap-1"
                            >
                              <ExternalLink className="h-3 w-3" />
                              View Email Buttons Dialog
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Quick State & Driver Info Pill when Franchisee is Selected */}
                    {formFranchiseeId && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex flex-wrap items-center gap-3 text-xs">
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <span className="font-semibold text-slate-500">State:</span>
                          <Badge variant="outline" className="bg-white border-slate-300 font-bold text-slate-900 text-[11px]">
                            {formFranchiseeState}
                          </Badge>
                        </div>
                        <span className="text-slate-300">•</span>
                        <div className="flex items-center gap-1.5 text-slate-700">
                          <span className="font-semibold text-slate-500">Territory Operators:</span>
                          <Badge variant="outline" className="bg-white border-sky-300 text-[#095c7b] font-bold text-[11px]">
                            {territoryOperators.length} Registered Driver{territoryOperators.length === 1 ? '' : 's'}
                          </Badge>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Interactive 3-Step Wizard Navigation */}
                <div className="border-b border-slate-200 pb-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Step 1 Pill */}
                    <button
                      type="button"
                      onClick={() => handleJumpToStep(1)}
                      className={cn(
                        'group relative flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer select-none',
                        wizardStep === 1
                          ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-xs ring-2 ring-[#095c7b]/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-bold text-xs transition-colors',
                          startDate && endDate && !errors.startDate && !errors.endDate
                            ? 'bg-emerald-600 text-white'
                            : wizardStep === 1
                              ? 'bg-[#095c7b] text-white'
                              : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {startDate && endDate && !errors.startDate && !errors.endDate ? (
                          <Check className="h-4 w-4 stroke-[3]" />
                        ) : (
                          '1'
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            1. Dates &amp; Holidays
                          </span>
                          {startDate && endDate && (
                            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                              Ready
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {startDate && endDate
                            ? `${formatAusDateDisplay(startDate)} – ${formatAusDateDisplay(endDate)}`
                            : 'Select leave dates & category'}
                        </p>
                      </div>
                    </button>

                    {/* Step 2 Pill */}
                    <button
                      type="button"
                      onClick={() => handleJumpToStep(2)}
                      className={cn(
                        'group relative flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer select-none',
                        wizardStep === 2
                          ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-xs ring-2 ring-[#095c7b]/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-bold text-xs transition-colors',
                          operatorsOnLeave.length > 0 &&
                            !errors.operatorsOnLeave &&
                            !errors.operatorLeaveFields
                            ? 'bg-emerald-600 text-white'
                            : wizardStep === 2
                              ? 'bg-[#095c7b] text-white'
                              : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        {operatorsOnLeave.length > 0 &&
                          !errors.operatorsOnLeave &&
                          !errors.operatorLeaveFields ? (
                          <Check className="h-4 w-4 stroke-[3]" />
                        ) : (
                          '2'
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            2. Drivers &amp; Relief
                          </span>
                          <span className="text-[10px] font-semibold text-[#095c7b] bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                            {operatorsOnLeave.length} On Leave
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {operatorsOnLeave.filter((o) => o.hasReliefDriver).length}/
                          {operatorsOnLeave.length} relief covered
                        </p>
                      </div>
                    </button>

                    {/* Step 3 Pill */}
                    <button
                      type="button"
                      onClick={() => handleJumpToStep(3)}
                      className={cn(
                        'group relative flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer select-none',
                        wizardStep === 3
                          ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-xs ring-2 ring-[#095c7b]/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-bold text-xs transition-colors',
                          wizardStep === 3
                            ? 'bg-[#095c7b] text-white'
                            : 'bg-slate-100 text-slate-600'
                        )}
                      >
                        3
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 truncate">
                            3. Notice &amp; Review
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {customersInformed ? 'Customers notified' : 'Comms pending'} • Handover
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* STEP 1: DATES, HOLIDAYS & LEAVE CATEGORY */}
                {wizardStep === 1 && (
                  <div className="space-y-6">
                    {/* SECTION 1: START DATE TO END DATE & LEAVE TYPE */}
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#095c7b] text-white text-xs font-bold">
                            1
                          </span>
                          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                            1. When will you be away?
                          </h3>
                        </div>

                        {liveDuration.calendarDays > 0 && (
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center gap-2 rounded-full bg-[#095c7b]/10 border border-[#095c7b]/25 px-3 py-1 text-xs font-bold text-[#095c7b]">
                              <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {liveDuration.calendarDays} Calendar Day
                                {liveDuration.calendarDays === 1 ? '' : 's'} (
                                {liveDuration.businessDays} Business Day
                                {liveDuration.businessDays === 1 ? '' : 's'})
                              </span>
                            </div>
                            {publicHolidayEval.isOnlyPublicHolidays && (
                              <Badge className="bg-amber-600 hover:bg-amber-600 text-white text-[11px] font-bold">
                                Public Holidays Only ({publicHolidayEval.state})
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Quick Preset Buttons */}
                      <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                        <span className="text-xs text-slate-600 font-semibold flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[#095c7b]" />
                          Quick Presets:
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleApplyPreset('nextWeek')}
                          className="h-7 text-xs px-2.5 font-medium bg-white hover:bg-slate-100 border-slate-300 text-slate-700 cursor-pointer shadow-2xs"
                        >
                          Next Week (Mon–Fri)
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleApplyPreset('twoWeeks')}
                          className="h-7 text-xs px-2.5 font-medium bg-white hover:bg-slate-100 border-slate-300 text-slate-700 cursor-pointer shadow-2xs"
                        >
                          2 Weeks
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleApplyPreset('christmas')}
                          className="h-7 text-xs px-2.5 font-medium bg-white hover:bg-slate-100 border-slate-300 text-slate-700 cursor-pointer shadow-2xs"
                        >
                          Christmas / New Year
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleApplyPreset('easter')}
                          className="h-7 text-xs px-2.5 font-medium bg-white hover:bg-slate-100 border-slate-300 text-slate-700 cursor-pointer shadow-2xs"
                        >
                          Easter Break
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {/* Start Date */}
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="leave-start-date"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Leave Start Date <span className="text-red-600">*</span>
                          </Label>
                          <DatePicker
                            id="leave-start-date"
                            value={startDate}
                            onChange={(_date, val) => {
                              setStartDate(val);
                              if (val && (!endDate || endDate < val)) {
                                setEndDate(val);
                              }
                              setErrors((prev) => ({
                                ...prev,
                                startDate: undefined,
                                endDate: undefined,
                              }));
                            }}
                            onBlur={() => {
                              if (!startDate) {
                                setErrors((prev) => ({
                                  ...prev,
                                  startDate: 'Please select your leave start date.',
                                }));
                              }
                            }}
                            aria-invalid={Boolean(errors.startDate)}
                            aria-describedby={
                              errors.startDate ? 'leave-start-date-error' : undefined
                            }
                            placeholder="DD/MM/YYYY"
                            inputClassName="h-10 bg-white text-sm"
                          />
                          {errors.startDate && (
                            <p
                              id="leave-start-date-error"
                              className="text-xs font-medium text-red-600"
                            >
                              {errors.startDate}
                            </p>
                          )}
                        </div>

                        {/* End Date */}
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="leave-end-date"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Leave End Date (Inclusive) <span className="text-red-600">*</span>
                          </Label>
                          <DatePicker
                            id="leave-end-date"
                            value={endDate}
                            minDate={startDate ? parseFlexibleDate(startDate) ?? undefined : undefined}
                            onChange={(_date, dateStr) => {
                              setEndDate(dateStr);
                              setErrors((prev) => ({ ...prev, endDate: undefined }));
                            }}
                            onBlur={() => {
                              if (!endDate) {
                                setErrors((prev) => ({
                                  ...prev,
                                  endDate: 'Please select your leave end date.',
                                }));
                              }
                            }}
                            aria-invalid={Boolean(errors.endDate)}
                            aria-describedby={
                              errors.endDate ? 'leave-end-date-error' : undefined
                            }
                            placeholder="DD/MM/YYYY"
                            inputClassName="h-10 bg-white text-sm"
                          />
                          {errors.endDate && (
                            <p
                              id="leave-end-date-error"
                              className="text-xs font-medium text-red-600"
                            >
                              {errors.endDate}
                            </p>
                          )}
                        </div>

                        {/* Leave Type */}
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="leave-type-select"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Leave Category
                          </Label>
                          <Select value={leaveType} onValueChange={setLeaveType}>
                            <SelectTrigger
                              id="leave-type-select"
                              className="h-10 bg-white text-sm"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {LEAVE_TYPE_OPTIONS.map((opt) => (
                                <SelectItem key={opt} value={opt}>
                                  {opt}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Emergency Contact While Away */}
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="leave-emergency-phone"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Your Emergency Contact Mobile
                          </Label>
                          <Input
                            id="leave-emergency-phone"
                            type="tel"
                            placeholder="e.g. 0400 000 000"
                            value={emergencyContactPhone}
                            onChange={(e) => setEmergencyContactPhone(e.target.value)}
                            className="h-10 bg-white text-sm"
                          />
                        </div>
                      </div>

                      {/* Public Holiday Detection Flag Banner based on Franchisee State */}
                      {publicHolidayEval.isOnlyPublicHolidays && (
                        <div className="rounded-xl border-2 border-amber-300 bg-amber-50/90 p-4 shadow-sm animate-in fade-in slide-in-from-top-1 duration-200">
                          <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white shadow-sm">
                              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge className="bg-amber-600 hover:bg-amber-600 text-white text-[11px] font-bold uppercase tracking-wider">
                                  Public Holidays Only ({publicHolidayEval.state})
                                </Badge>
                                <span className="text-xs font-bold text-amber-900">
                                  {publicHolidayEval.publicHolidayNames.join(' & ')}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-amber-950 leading-snug">
                                Good news: your selected dates fall entirely on gazetted public holidays in {publicHolidayEval.state}.
                              </p>
                              <p className="text-xs text-amber-800 leading-relaxed">
                                MailPlus standard network operations are already non-operational on these days. On submission, we will simply confirm: <span className="font-bold underline">&ldquo;These dates are public holidays. Are you taking additional leave?&rdquo;</span>
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {!publicHolidayEval.isOnlyPublicHolidays && publicHolidayEval.hasPublicHolidays && (
                        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 shadow-sm animate-in fade-in slide-in-from-top-1 duration-200">
                          <div className="flex items-start gap-2.5">
                            <CalendarCheck className="h-4 w-4 text-[#095c7b] shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="text-xs text-slate-700 space-y-0.5">
                              <p className="font-semibold text-slate-900">
                                Public Holiday(s) within selected leave ({publicHolidayEval.state}):{' '}
                                <span className="text-[#095c7b]">{publicHolidayEval.publicHolidayNames.join(', ')}</span>
                              </p>
                              <p className="text-[11px] text-slate-600">
                                Includes {publicHolidayEval.nonHolidayBusinessDays} regular working day{publicHolidayEval.nonHolidayBusinessDays === 1 ? '' : 's'} and {publicHolidayEval.publicHolidays.length} official public holiday{publicHolidayEval.publicHolidays.length === 1 ? '' : 's'}.
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Duplicate / Overlapping Leave Detection Banner */}
                      {overlappingLeaveEval.hasOverlap && !dismissedOverlapWarning && !editingEntryId && (
                        <div className="rounded-xl border-2 border-amber-400 bg-amber-50/95 p-4 shadow-sm animate-in fade-in slide-in-from-top-1 duration-200">
                          <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white shadow-xs">
                              <CalendarClock className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge className="bg-amber-600 hover:bg-amber-600 text-white text-[11px] font-bold uppercase tracking-wider">
                                  Leave Already Submitted For These Dates
                                </Badge>
                                <span className="text-xs font-bold text-amber-950">
                                  {formatAusDateDisplay(overlappingLeaveEval.primaryConflict?.startDate || '')} &ndash;{' '}
                                  {formatAusDateDisplay(overlappingLeaveEval.primaryConflict?.endDate || '')}
                                </span>
                              </div>
                              <p className="text-xs font-medium text-amber-950 leading-relaxed">
                                A leave registration is already on record for{' '}
                                <strong>{activeFranName || formFranchiseeName}</strong> covering this period
                                {overlappingLeaveEval.matchingOperatorNames.length > 0 && (
                                  <>
                                    {' '}(
                                    <strong>{overlappingLeaveEval.matchingOperatorNames.join(', ')}</strong>)
                                  </>
                                )}
                                .
                              </p>
                              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                                {overlappingLeaveEval.primaryConflict && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={() => handleStartEdit(overlappingLeaveEval.primaryConflict!)}
                                    className="h-8 bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold px-3 cursor-pointer shadow-2xs"
                                  >
                                    <Edit3 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                                    Edit Existing Leave Instead (Recommended)
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setDismissedOverlapWarning(true)}
                                  className="h-8 bg-white hover:bg-amber-100/70 border-amber-300 text-amber-900 text-xs font-semibold px-3 cursor-pointer shadow-2xs"
                                >
                                  Continue as Additional Leave
                                </Button>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Step 1 Navigation Footer */}
                    <div className="flex justify-end pt-4 border-t border-slate-200">
                      <Button
                        type="button"
                        onClick={handleNextToStep2}
                        className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold h-10 px-6 gap-2 cursor-pointer shadow-sm"
                      >
                        <span>Continue to Drivers &amp; Coverage</span>
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {/* STEP 2: OPERATOR / DRIVER LEAVE & RELIEF COVERAGE */}
                {wizardStep === 2 && (
                  <div className="space-y-6">
                    {/* SECTION 2: OPERATOR / DRIVER LEAVE & RELIEF COVERAGE */}
                    <div className="space-y-5">
                      <div className="border-b border-slate-200 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#095c7b] text-white text-xs font-bold">
                            2
                          </span>
                          <div>
                            <h3
                              id="coverage-section-heading"
                              tabIndex={-1}
                              className="text-sm font-bold uppercase tracking-wider text-slate-800"
                            >
                              2. Who is taking leave &amp; who is covering?
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Pick the team members heading on break, and tell us who will be driving in their place.
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge className="bg-[#095c7b] text-white text-xs font-semibold">
                            {operatorsOnLeave.length} On Leave
                          </Badge>
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-xs font-semibold',
                              operatorsOnLeave.filter((o) => o.hasReliefDriver).length ===
                                operatorsOnLeave.length && operatorsOnLeave.length > 0
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                : 'bg-amber-50 text-amber-800 border-amber-300'
                            )}
                          >
                            {operatorsOnLeave.filter((o) => o.hasReliefDriver).length} Covered
                            {operatorsOnLeave.some((o) => !o.hasReliefDriver) &&
                              ` (${operatorsOnLeave.filter((o) => !o.hasReliefDriver).length
                              } Uncovered)`}
                          </Badge>
                        </div>
                      </div>

                      {/* PART 2A: SELECT OPERATOR(S) LINKED TO THIS FRANCHISEE */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                              <Users className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                              Who is heading on break?{' '}
                              <span className="text-red-600">*</span>
                            </h4>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Click each person who will be taking time off during these dates.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleSelectOwnerOnly}
                              className="h-8 text-xs font-medium bg-white hover:bg-slate-100 cursor-pointer"
                            >
                              Just Me (Franchisee Owner)
                            </Button>
                            {territoryOperators.length > 0 && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={handleSelectAllOperators}
                                className="h-8 text-xs font-medium border-[#095c7b] text-[#095c7b] bg-white hover:bg-[#095c7b]/10 cursor-pointer"
                              >
                                The Whole Team ({1 + territoryOperators.length})
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setIsAddingCustomOp((prev) => !prev)}
                              className="h-8 text-xs font-medium border-slate-300 bg-white hover:bg-slate-100 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                              {isAddingCustomOp ? 'Cancel Adding Driver' : '+ Add Another Driver'}
                            </Button>
                          </div>
                        </div>

                        {/* Inline Form to Add Unlisted / Custom Driver */}
                        {isAddingCustomOp && (
                          <div className="rounded-lg border border-sky-300 bg-sky-50/80 p-3.5 space-y-3 animate-in fade-in duration-200">
                            <p className="text-xs font-bold text-[#095c7b]">
                              Add Another Driver to Leave List
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <Label htmlFor="custom-op-name" className="text-xs font-semibold text-slate-700">
                                  Driver Full Name <span className="text-red-600">*</span>
                                </Label>
                                <Input
                                  id="custom-op-name"
                                  type="text"
                                  placeholder="e.g. Michael Smith"
                                  value={customOpName}
                                  onChange={(e) => setCustomOpName(e.target.value)}
                                  className="h-8 text-xs bg-white"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor="custom-op-phone" className="text-xs font-semibold text-slate-700">
                                  Driver Phone / Mobile
                                </Label>
                                <Input
                                  id="custom-op-phone"
                                  type="tel"
                                  placeholder="e.g. 0400 123 456"
                                  value={customOpPhone}
                                  onChange={(e) => setCustomOpPhone(e.target.value)}
                                  className="h-8 text-xs bg-white"
                                />
                              </div>
                            </div>
                            <div className="flex justify-end gap-2 pt-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setIsAddingCustomOp(false);
                                  setCustomOpName('');
                                  setCustomOpPhone('');
                                }}
                                className="h-7 text-xs"
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleAddCustomOperatorOnLeave(customOpName, customOpPhone)}
                                disabled={!customOpName.trim()}
                                className="h-7 text-xs bg-[#095c7b] text-white hover:bg-[#07475f]"
                              >
                                Add to Leave List
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* Operator Selection Cards Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {/* 1. Franchisee Owner Card */}
                          {(() => {
                            const isOwnerSelected = operatorsOnLeave.some(
                              (o) => o.isOwner || o.operatorId === 'franchisee_owner'
                            );
                            const isOwnerAlreadyBooked = Boolean(
                              overlappingLeaveEval.hasOverlap &&
                              overlappingLeaveEval.primaryConflict?.operatorsOnLeave?.some(
                                (o) => o.isOwner || o.operatorId === 'franchisee_owner'
                              )
                            );
                            const ownerName =
                              tokenFranchiseeInfo?.contactName ||
                              formFranchiseeName ||
                              activeFranName ||
                              'Franchisee Owner';
                            return (
                              <button
                                key="owner-card"
                                type="button"
                                role="checkbox"
                                aria-checked={isOwnerSelected}
                                onClick={handleToggleOwnerOnLeave}
                                className={cn(
                                  'relative flex items-start gap-3 p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                                  isOwnerSelected
                                    ? 'border-[#095c7b] bg-white shadow-xs'
                                    : 'border-slate-200 bg-white/70 hover:border-slate-300 opacity-75'
                                )}
                              >
                                <div className="pt-0.5 shrink-0">
                                  <div
                                    className={cn(
                                      'flex h-4 w-4 items-center justify-center rounded border transition-colors',
                                      isOwnerSelected
                                        ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                        : 'border-slate-300 bg-white'
                                    )}
                                    aria-hidden="true"
                                  >
                                    {isOwnerSelected && (
                                      <Check className="h-3 w-3 stroke-[3]" />
                                    )}
                                  </div>
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-sm text-slate-900 truncate">
                                      {ownerName}
                                    </span>
                                    <Badge className="bg-[#095c7b] text-white text-[10px] px-1.5 py-0 h-4">
                                      Franchisee Owner
                                    </Badge>
                                    {isOwnerAlreadyBooked && (
                                      <Badge className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] px-1.5 py-0 h-4 font-bold flex items-center gap-1">
                                        <AlertTriangle className="h-2.5 w-2.5 text-amber-600" />
                                        Leave Already Registered
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                                    <Phone className="h-3 w-3 text-slate-400" />
                                    {emergencyContactPhone || tokenFranchiseeInfo?.mobile || 'Primary Contact & Franchise Owner'}
                                  </p>
                                </div>
                              </button>
                            );
                          })()}

                          {/* 2. Registered Territory Operators */}
                          {territoryOperators.map((op) => {
                            const fullName = `${op.title ? `${op.title} ` : ''}${op.givenNames || ''} ${op.surname || ''
                              }`.trim() || op.internalId;
                            const isSelected = operatorsOnLeave.some(
                              (item) => item.operatorId === op.internalId
                            );
                            const isOpAlreadyBooked = Boolean(
                              overlappingLeaveEval.hasOverlap &&
                              overlappingLeaveEval.primaryConflict?.operatorsOnLeave?.some(
                                (o) =>
                                  o.operatorId === op.internalId ||
                                  (o.operatorName &&
                                    o.operatorName.trim().toLowerCase() ===
                                    fullName.trim().toLowerCase())
                              )
                            );

                            return (
                              <button
                                key={`territory-op-${op.internalId}`}
                                type="button"
                                role="checkbox"
                                aria-checked={isSelected}
                                onClick={() => handleToggleTerritoryOperatorOnLeave(op)}
                                className={cn(
                                  'relative flex items-start gap-3 p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                                  isSelected
                                    ? 'border-[#095c7b] bg-white shadow-xs'
                                    : 'border-slate-200 bg-white/70 hover:border-slate-300 opacity-75'
                                )}
                              >
                                <div className="pt-0.5 shrink-0">
                                  <div
                                    className={cn(
                                      'flex h-4 w-4 items-center justify-center rounded border transition-colors',
                                      isSelected
                                        ? 'bg-[#095c7b] border-[#095c7b] text-white'
                                        : 'border-slate-300 bg-white'
                                    )}
                                    aria-hidden="true"
                                  >
                                    {isSelected && (
                                      <Check className="h-3 w-3 stroke-[3]" />
                                    )}
                                  </div>
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-sm text-slate-900 truncate">
                                      {fullName}
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className="border-emerald-300 bg-emerald-50 text-emerald-800 text-[10px] px-1.5 py-0 h-4"
                                    >
                                      {op.employment || 'Registered Driver'}
                                    </Badge>
                                    {isOpAlreadyBooked && (
                                      <Badge className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] px-1.5 py-0 h-4 font-bold flex items-center gap-1">
                                        <AlertTriangle className="h-2.5 w-2.5 text-amber-600" />
                                        Leave Already Registered
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                                    <Phone className="h-3 w-3 text-slate-400" />
                                    {op.contactPhone || 'No phone recorded'}
                                  </p>
                                </div>
                              </button>
                            );
                          })}

                          {/* 3. Custom unlisted operators added */}
                          {operatorsOnLeave
                            .filter(
                              (o) =>
                                !o.isOwner &&
                                o.operatorId !== 'franchisee_owner' &&
                                !territoryOperators.some((t) => t.internalId === o.operatorId)
                            )
                            .map((customOp) => (
                              <div
                                key={`custom-card-${customOp.id}`}
                                className="relative flex items-start justify-between gap-3 p-3.5 rounded-xl border-2 border-[#095c7b] bg-white shadow-xs"
                              >
                                <div className="flex items-start gap-2.5">
                                  <div className="p-1 rounded-md bg-sky-100 text-[#095c7b]">
                                    <Truck className="h-4 w-4" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-bold text-sm text-slate-900">
                                        {customOp.operatorName}
                                      </span>
                                      <Badge className="bg-sky-600 text-white text-[10px] px-1.5 py-0 h-4">
                                        New / Temporary Driver
                                      </Badge>
                                    </div>
                                    {customOp.operatorPhone && (
                                      <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
                                        <Phone className="h-3 w-3 text-slate-400" />
                                        {customOp.operatorPhone}
                                      </p>
                                    )}
                                  </div>
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveOperatorFromLeave(customOp.id);
                                  }}
                                  className="h-6 w-6 p-0 text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <XCircle className="h-4 w-4" />
                                </Button>
                              </div>
                            ))}
                        </div>

                        {errors.operatorsOnLeave && (
                          <p className="text-xs font-semibold text-red-600 mt-1">
                            {errors.operatorsOnLeave}
                          </p>
                        )}
                      </div>

                      {/* PART 2B: RELIEF DRIVER & COVERAGE PER PERSON ON LEAVE */}
                      <div className="space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                              <Truck className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                              Who is covering the runs for each person on leave?
                            </h4>
                            <p className="text-xs text-slate-600 mt-0.5">
                              For each driver taking time off, let us know who is covering their runs so customer pickups and deliveries continue seamlessly.
                            </p>
                          </div>
                        </div>

                        {/* Operator Leave Detail Cards */}
                        <div className="space-y-4">
                          {operatorsOnLeave.map((op, idx) => {
                            const fieldErr = errors.operatorLeaveFields?.[op.id];
                            // Other registered operators available to quick-fill
                            const availableReliefSources = territoryOperators.filter(
                              (t) => t.internalId !== op.operatorId
                            );

                            return (
                              <div
                                key={op.id}
                                className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4 transition-all"
                              >
                                {/* Card Header */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                                  <div className="flex items-center gap-2">
                                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#095c7b]/10 text-[#095c7b] text-xs font-bold">
                                      #{idx + 1}
                                    </span>
                                    <span className="font-bold text-sm text-slate-900">
                                      {op.operatorName}
                                    </span>
                                    <Badge
                                      className={cn(
                                        'text-[10px] px-2 py-0.5 font-semibold',
                                        op.isOwner
                                          ? 'bg-[#095c7b] text-white'
                                          : 'bg-slate-100 text-slate-700'
                                      )}
                                    >
                                      {op.isOwner ? 'Franchisee Owner' : op.roleOrTitle || 'Operator'}
                                    </Badge>
                                    {op.operatorPhone && (
                                      <span className="text-xs text-slate-500 hidden sm:inline">
                                        • {op.operatorPhone}
                                      </span>
                                    )}
                                  </div>

                                  {operatorsOnLeave.length > 1 && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleRemoveOperatorFromLeave(op.id)}
                                      className="h-7 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                                      Remove
                                    </Button>
                                  )}
                                </div>

                                {/* Toggle: Relief Driver Covering vs No Cover */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={op.hasReliefDriver}
                                    onClick={() => handleUpdateOperatorLeaveField(op.id, 'hasReliefDriver', true)}
                                    className={cn(
                                      'flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                                      op.hasReliefDriver
                                        ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-2xs'
                                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        'p-1.5 rounded-lg shrink-0',
                                        op.hasReliefDriver
                                          ? 'bg-[#095c7b] text-white'
                                          : 'bg-slate-100 text-slate-500'
                                      )}
                                    >
                                      <UserCheck className="h-4 w-4" aria-hidden="true" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-slate-900">
                                          ✓ Relief Driver Arranged
                                        </span>
                                        {op.hasReliefDriver && (
                                          <CheckCircle2 className="h-4 w-4 text-[#095c7b]" />
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-600 mt-0.5">
                                        A driver is stepping in to keep this territory running smoothly.
                                      </p>
                                    </div>
                                  </button>

                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={!op.hasReliefDriver}
                                    onClick={() =>
                                      handleUpdateOperatorLeaveField(op.id, 'hasReliefDriver', false)
                                    }
                                    className={cn(
                                      'flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                                      !op.hasReliefDriver
                                        ? 'border-amber-600 bg-amber-50/70 shadow-2xs'
                                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        'p-1.5 rounded-lg shrink-0',
                                        !op.hasReliefDriver
                                          ? 'bg-amber-600 text-white'
                                          : 'bg-slate-100 text-slate-500'
                                      )}
                                    >
                                      <UserX className="h-4 w-4" aria-hidden="true" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-slate-900">
                                          ⚠ No Relief Driver (Runs Paused or Shared)
                                        </span>
                                        {!op.hasReliefDriver && (
                                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-600 mt-0.5">
                                        Runs are paused, merged across the team, or handled locally.
                                      </p>
                                    </div>
                                  </button>
                                </div>

                                {/* CONDITIONAL SUB-PANEL WHEN RELIEF DRIVER IS ASSIGNED */}
                                {op.hasReliefDriver ? (
                                  <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-4">
                                    {/* Quick-Assign Pills from Registered Team Members */}
                                    {availableReliefSources.length > 0 && (
                                      <div className="space-y-1.5">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#095c7b]">
                                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                          <span>Quick-assign another team driver as relief:</span>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                          {availableReliefSources.map((avail) => {
                                            const availName = `${avail.title ? avail.title + ' ' : ''}${avail.givenNames || ''
                                              } ${avail.surname || ''}`.trim();
                                            const isAlreadyAssigned =
                                              op.reliefDriverName?.toLowerCase() ===
                                              availName.toLowerCase();
                                            return (
                                              <button
                                                key={`quick-avail-${avail.internalId}`}
                                                type="button"
                                                onClick={() =>
                                                  handleQuickFillReliefForOperator(op.id, avail)
                                                }
                                                className={cn(
                                                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all cursor-pointer',
                                                  isAlreadyAssigned
                                                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                                                    : 'border-slate-200 bg-white hover:border-[#095c7b] hover:bg-[#095c7b]/10 text-slate-800'
                                                )}
                                              >
                                                {isAlreadyAssigned ? (
                                                  <Check className="h-3 w-3 text-emerald-600" />
                                                ) : (
                                                  <Plus className="h-3 w-3 text-[#095c7b]" />
                                                )}
                                                <span>{availName}</span>
                                                {avail.contactPhone && (
                                                  <span className="text-[10px] text-slate-500">
                                                    ({avail.contactPhone})
                                                  </span>
                                                )}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}

                                    {/* Relief Driver Form Inputs */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                                      {/* Relief Driver Name */}
                                      <div className="space-y-1">
                                        <Label
                                          htmlFor={`relief-driver-name-${op.id}`}
                                          className="text-xs font-semibold text-slate-800"
                                        >
                                          Relief Driver&apos;s Name <span className="text-red-600">*</span>
                                        </Label>
                                        <Input
                                          id={`relief-driver-name-${op.id}`}
                                          type="text"
                                          placeholder="e.g. John Citizen"
                                          value={op.reliefDriverName || ''}
                                          onChange={(e) =>
                                            handleUpdateOperatorLeaveField(
                                              op.id,
                                              'reliefDriverName',
                                              e.target.value
                                            )
                                          }
                                          aria-invalid={Boolean(fieldErr?.reliefDriverName)}
                                          className="h-9 text-sm bg-white"
                                        />
                                        {fieldErr?.reliefDriverName && (
                                          <p className="text-xs font-medium text-red-600">
                                            {fieldErr.reliefDriverName}
                                          </p>
                                        )}
                                      </div>

                                      {/* Relief Driver Phone */}
                                      <div className="space-y-1">
                                        <Label
                                          htmlFor={`relief-driver-phone-${op.id}`}
                                          className="text-xs font-semibold text-slate-800"
                                        >
                                          Relief Driver&apos;s Mobile Number <span className="text-red-600">*</span>
                                        </Label>
                                        <Input
                                          id={`relief-driver-phone-${op.id}`}
                                          type="tel"
                                          placeholder="e.g. 0412 345 678"
                                          value={op.reliefDriverPhone || ''}
                                          onChange={(e) =>
                                            handleUpdateOperatorLeaveField(
                                              op.id,
                                              'reliefDriverPhone',
                                              e.target.value
                                            )
                                          }
                                          aria-invalid={Boolean(fieldErr?.reliefDriverPhone)}
                                          className="h-9 text-sm bg-white"
                                        />
                                        {fieldErr?.reliefDriverPhone && (
                                          <p className="text-xs font-medium text-red-600">
                                            {fieldErr.reliefDriverPhone}
                                          </p>
                                        )}
                                      </div>

                                      {/* Relief Driver Email */}
                                      <div className="space-y-1">
                                        <Label
                                          htmlFor={`relief-driver-email-${op.id}`}
                                          className="text-xs font-semibold text-slate-800 flex items-center justify-between"
                                        >
                                          <span>
                                            Relief Driver Email <span className="text-red-500">*</span>
                                          </span>
                                          <span className="text-[10px] text-slate-400 font-normal">
                                            Required
                                          </span>
                                        </Label>
                                        <Input
                                          id={`relief-driver-email-${op.id}`}
                                          type="email"
                                          required
                                          placeholder="e.g. driver@example.com.au"
                                          value={op.reliefDriverEmail || ''}
                                          onChange={(e) =>
                                            handleUpdateOperatorLeaveField(
                                              op.id,
                                              'reliefDriverEmail',
                                              e.target.value
                                            )
                                          }
                                          aria-invalid={Boolean(fieldErr?.reliefDriverEmail)}
                                          className="h-9 text-sm bg-white"
                                        />
                                        {fieldErr?.reliefDriverEmail && (
                                          <p className="text-xs font-medium text-red-600">
                                            {fieldErr.reliefDriverEmail}
                                          </p>
                                        )}
                                      </div>

                                      {/* Shift Scope */}
                                      <div className="space-y-1">
                                        <Label
                                          htmlFor={`relief-scope-${op.id}`}
                                          className="text-xs font-semibold text-slate-800"
                                        >
                                          Which runs are they covering?
                                        </Label>
                                        <Select
                                          value={op.shiftScope}
                                          onValueChange={(val: CoverageShiftScope) =>
                                            handleUpdateOperatorLeaveField(op.id, 'shiftScope', val)
                                          }
                                        >
                                          <SelectTrigger
                                            id={`relief-scope-${op.id}`}
                                            className="h-9 text-sm bg-white"
                                          >
                                            <SelectValue />
                                          </SelectTrigger>
                                          <SelectContent>
                                            {SHIFT_SCOPE_OPTIONS.map((scopeOpt) => (
                                              <SelectItem key={scopeOpt} value={scopeOpt}>
                                                {scopeOpt}
                                              </SelectItem>
                                            ))}
                                          </SelectContent>
                                        </Select>
                                      </div>

                                      {/* Specific Run Notes for this Driver */}
                                      <div className="space-y-1 sm:col-span-2">
                                        <Label
                                          htmlFor={`relief-notes-${op.id}`}
                                          className="text-xs font-semibold text-slate-800"
                                        >
                                          Run Details &amp; Handover Notes (e.g. key locations, runs covered)
                                        </Label>
                                        <Input
                                          id={`relief-notes-${op.id}`}
                                          type="text"
                                          placeholder="e.g. Covering AM StarTrack clearance and PM runs 102 &amp; 104"
                                          value={op.coverageNotes || ''}
                                          onChange={(e) =>
                                            handleUpdateOperatorLeaveField(
                                              op.id,
                                              'coverageNotes',
                                              e.target.value
                                            )
                                          }
                                          className="h-9 text-sm bg-white"
                                        />
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  /* CONDITIONAL SUB-PANEL WHEN NO RELIEF DRIVER IS ASSIGNED FOR THIS OPERATOR */
                                  <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 space-y-2">
                                    <div className="flex items-start gap-2.5">
                                      <AlertTriangle
                                        className="h-4 w-4 text-amber-600 shrink-0 mt-0.5"
                                        aria-hidden="true"
                                      />
                                      <div className="space-y-0.5">
                                        <h5 className="text-xs font-bold text-amber-950">
                                          No relief driver arranged for {op.operatorName}
                                        </h5>
                                        <p className="text-[11px] text-amber-900 leading-snug">
                                          Operations and Dispatch will be notified that this driver&apos;s runs do not have direct relief coverage.
                                        </p>
                                      </div>
                                    </div>
                                    <div className="space-y-1 pt-1">
                                      <Label
                                        htmlFor={`no-relief-plan-${op.id}`}
                                        className="text-xs font-semibold text-amber-950"
                                      >
                                        What is the plan for {op.operatorName}&apos;s runs while they are away?
                                      </Label>
                                      <Textarea
                                        id={`no-relief-plan-${op.id}`}
                                        rows={2}
                                        placeholder="e.g. Daily pickups merged with John, or customers notified that service is temporarily paused..."
                                        value={op.noReliefPlan || ''}
                                        onChange={(e) =>
                                          handleUpdateOperatorLeaveField(
                                            op.id,
                                            'noReliefPlan',
                                            e.target.value
                                          )
                                        }
                                        className="bg-white text-xs"
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Step 2 Navigation Footer */}
                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-200">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setWizardStep(1);
                          formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="h-10 px-5 text-xs font-semibold cursor-pointer gap-2"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        <span>Back to Dates</span>
                      </Button>
                      <Button
                        type="button"
                        onClick={handleNextToStep3}
                        className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold h-10 px-6 gap-2 cursor-pointer shadow-sm"
                      >
                        <span>Continue to Customer Notice &amp; Review</span>
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}

                {/* STEP 3: CUSTOMER NOTICE & SUMMARY REVIEW */}
                {wizardStep === 3 && (
                  <div className="space-y-6">
                    {/* SECTION 3: DO YOUR CUSTOMERS KNOW ABOUT YOUR TIME OFF? */}
                    <div className="space-y-4">
                      <div className="border-b border-slate-200 pb-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#095c7b] text-white text-xs font-bold">
                            3
                          </span>
                          <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                            3. Have your customers been told?
                          </h3>
                        </div>
                      </div>

                      <fieldset className="space-y-3">
                        <legend className="text-xs font-semibold text-slate-700 mb-2">
                          Do your customers know about this upcoming break?{' '}
                          <span className="text-red-600">*</span>
                        </legend>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          {/* Customers Informed = YES */}
                          <button
                            type="button"
                            role="radio"
                            aria-checked={customersInformed}
                            onClick={() => setCustomersInformed(true)}
                            className={cn(
                              'flex items-start gap-3.5 p-4 rounded-xl border-2 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                              customersInformed
                                ? 'border-emerald-600 bg-emerald-50/60 shadow-xs'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                            )}
                          >
                            <div
                              className={cn(
                                'p-2 rounded-lg shrink-0 mt-0.5',
                                customersInformed
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 text-slate-500'
                              )}
                            >
                              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-slate-900">
                                  Yes, our customers know
                                </span>
                                {customersInformed && (
                                  <CheckCircle2
                                    className="h-4 w-4 text-emerald-600 shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                              <p className="text-xs text-slate-600 mt-1">
                                Customers have been notified of our leave dates and any relief arrangements.
                              </p>
                            </div>
                          </button>

                          {/* Customers Informed = NO */}
                          <button
                            type="button"
                            role="radio"
                            aria-checked={!customersInformed}
                            onClick={() => setCustomersInformed(false)}
                            className={cn(
                              'flex items-start gap-3.5 p-4 rounded-xl border-2 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
                              !customersInformed
                                ? 'border-amber-600 bg-amber-50/70 shadow-xs'
                                : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                            )}
                          >
                            <div
                              className={cn(
                                'p-2 rounded-lg shrink-0 mt-0.5',
                                !customersInformed
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-slate-100 text-slate-500'
                              )}
                            >
                              <BellRing className="h-5 w-5" aria-hidden="true" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-bold text-slate-900">
                                  Not yet — still to be informed
                                </span>
                                {!customersInformed && (
                                  <AlertTriangle
                                    className="h-4 w-4 text-amber-600 shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                              <p className="text-xs text-slate-600 mt-1">
                                Customers still need to be notified, or you would like Head Office to help out.
                              </p>
                            </div>
                          </button>
                        </div>
                      </fieldset>

                      {/* Conditional Follow-up Fields for Customer Notification */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
                        {customersInformed ? (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1.5">
                              <Label
                                htmlFor="customer-notification-method"
                                className="text-xs font-semibold text-slate-800"
                              >
                                How were customers notified?
                              </Label>
                              <Select
                                value={customerNotificationMethod}
                                onValueChange={setCustomerNotificationMethod}
                              >
                                <SelectTrigger
                                  id="customer-notification-method"
                                  className="h-9 bg-white text-sm"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {NOTIFICATION_METHOD_OPTIONS.map((method) => (
                                    <SelectItem key={method} value={method}>
                                      {method}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="md:col-span-2 space-y-1.5">
                              <Label
                                htmlFor="customer-notification-notes"
                                className="text-xs font-semibold text-slate-800"
                              >
                                Customer Communication / Special Run Notes (Optional)
                              </Label>
                              <Input
                                id="customer-notification-notes"
                                type="text"
                                placeholder="e.g. All daily pickup customers introduced to relief driver; key/alarm codes handed over"
                                value={customerNotificationNotes}
                                onChange={(e) =>
                                  setCustomerNotificationNotes(e.target.value)
                                }
                                className="h-9 bg-white text-sm"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              <div className="space-y-1.5">
                                <Label
                                  htmlFor="planned-notification-date"
                                  className="text-xs font-semibold text-slate-800"
                                >
                                  Planned Date to Notify Customers
                                </Label>
                                <Input
                                  id="planned-notification-date"
                                  type="date"
                                  max={startDate || undefined}
                                  value={plannedNotificationDate}
                                  onChange={(e) =>
                                    setPlannedNotificationDate(e.target.value)
                                  }
                                  className="h-9 bg-white text-sm"
                                />
                              </div>

                              <div className="md:col-span-2 space-y-1.5">
                                <Label
                                  htmlFor="customer-uninformed-notes"
                                  className="text-xs font-semibold text-slate-800"
                                >
                                  Customer Communication Notes / Special Instructions
                                </Label>
                                <Input
                                  id="customer-uninformed-notes"
                                  type="text"
                                  placeholder="e.g. Will notify customers on Monday run, or seamless relief cover so run times are unchanged"
                                  value={customerNotificationNotes}
                                  onChange={(e) =>
                                    setCustomerNotificationNotes(e.target.value)
                                  }
                                  className="h-9 bg-white text-sm"
                                />
                              </div>
                            </div>

                            <label
                              htmlFor="needs-ho-assistance"
                              className="flex items-center gap-2.5 p-3 rounded-lg bg-white border border-amber-200 cursor-pointer hover:bg-amber-50/40 transition-colors"
                            >
                              <Checkbox
                                id="needs-ho-assistance"
                                checked={needsHeadOfficeAssistance}
                                onCheckedChange={(checked) =>
                                  setNeedsHeadOfficeAssistance(Boolean(checked))
                                }
                              />
                              <span className="text-xs font-semibold text-slate-800">
                                I would love a hand from Head Office / Customer Service to notify our customers
                              </span>
                            </label>
                          </div>
                        )}

                        {/* General Handover / Access Notes */}
                        <div className="space-y-1.5 pt-2 border-t border-slate-200/80">
                          <Label
                            htmlFor="leave-handover-notes"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Depot &amp; Handover Notes (Keys, PO Box, scanners, or depot access)
                          </Label>
                          <Textarea
                            id="leave-handover-notes"
                            rows={2}
                            placeholder="Any extra details for the team — key handovers, PO Box keys, scanner codes, or special client instructions..."
                            value={handoverNotes}
                            onChange={(e) => setHandoverNotes(e.target.value)}
                            className="bg-white text-sm"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Executive Booking Summary Review Card */}
                    <div className="rounded-xl border-2 border-[#095c7b]/30 bg-[#095c7b]/5 p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between border-b border-[#095c7b]/20 pb-2.5">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-[#095c7b]" />
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#095c7b]">
                            Leave Registration Summary Review
                          </h4>
                        </div>
                        <Badge className="bg-[#095c7b] text-white text-[11px] font-bold">
                          {formFranchiseeName || activeFranName}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="space-y-0.5">
                          <span className="text-slate-500 font-medium">Leave Period:</span>
                          <p className="font-bold text-slate-900">
                            {startDate && endDate ? `${formatAusDateDisplay(startDate)} – ${formatAusDateDisplay(endDate)}` : 'Dates not set'}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {liveDuration.calendarDays} cal days • {liveDuration.businessDays} business days
                          </p>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-slate-500 font-medium">Leave Category:</span>
                          <p className="font-bold text-slate-900">{leaveType}</p>
                          <p className="text-[11px] text-slate-600">
                            Emergency: {emergencyContactPhone || 'Not specified'}
                          </p>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-slate-500 font-medium">Team Taking Leave:</span>
                          <p className="font-bold text-slate-900">
                            {operatorsOnLeave.map((o) => o.operatorName).join(', ') || 'None selected'}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {operatorsOnLeave.filter((o) => o.hasReliefDriver).length} of {operatorsOnLeave.length} relief arranged
                          </p>
                        </div>

                        <div className="space-y-0.5">
                          <span className="text-slate-500 font-medium">Customer Notice:</span>
                          <p className="font-bold text-slate-900">
                            {customersInformed ? `Informed (${customerNotificationMethod})` : 'Pending / Needs Assistance'}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {needsHeadOfficeAssistance ? 'Head Office help requested' : 'Territory managed'}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Form Submit Footer */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
                      <div className="flex items-center gap-2 text-xs text-slate-600">
                        <Mail className="h-4 w-4 text-[#095c7b] shrink-0" aria-hidden="true" />
                        <span>
                          Submitting automatically emails{' '}
                          <strong className="text-slate-800">operations@mailplus.com.au</strong>,{' '}
                          <strong className="text-slate-800">dispatcher@mailplus.com.au</strong> &amp;{' '}
                          <strong className="text-slate-800">customerservice@mailplus.com.au</strong>.
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-3 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setWizardStep(2);
                            formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          className="h-10 px-4 text-xs font-semibold cursor-pointer gap-1.5"
                        >
                          <ArrowLeft className="h-4 w-4" />
                          <span>Back to Relief</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={resetForm}
                          disabled={submitting}
                          className="h-10 px-4 text-xs font-semibold cursor-pointer"
                        >
                          {editingEntryId ? 'Discard Changes' : 'Reset Form'}
                        </Button>
                        <Button
                          type="submit"
                          disabled={submitting}
                          className="h-10 px-6 bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs shadow-sm cursor-pointer"
                        >
                          {submitting ? (
                            <>
                              <RefreshCw
                                className="h-4 w-4 mr-2 animate-spin"
                                aria-hidden="true"
                              />
                              Saving &amp; Notifying Teams...
                            </>
                          ) : editingEntryId ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 mr-2" aria-hidden="true" />
                              Save Updated Leave Details
                            </>
                          ) : (
                            <>
                              <CalendarCheck className="h-4 w-4 mr-2" aria-hidden="true" />
                              Submit Leave Registration
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </form>
            </CardContent>
          </Card>

          {/* LEAVE REGISTER HISTORY & DIRECTORY TABLE */}
          <Card className="bg-white border-slate-200 shadow-sm overflow-hidden">
            <Tabs
              value={activeTab}
              onValueChange={(val: any) => setActiveTab(val)}
              className="w-full"
            >
              <CardHeader className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
                  <TabsList className="bg-slate-200/70 p-1">
                    <TabsTrigger
                      value="leaves"
                      className="text-xs font-semibold gap-1.5 data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-2xs cursor-pointer"
                    >
                      <CalendarOff className="h-3.5 w-3.5" />
                      Registered Time Off &amp; Coverage ({filteredEntries.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="no_leave"
                      className="text-xs font-semibold gap-1.5 data-[state=active]:bg-white data-[state=active]:text-emerald-800 data-[state=active]:shadow-2xs cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Working As Normal / No Leave ({filteredNoLeaveRecords.length})
                    </TabsTrigger>
                  </TabsList>

                  <div className="flex items-center gap-2">
                    {isInternalStaff && activeTab === 'no_leave' && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setAdminNoLeaveFranId(
                            appliedFilters.selectedFranchiseeFilter !== 'ALL'
                              ? appliedFilters.selectedFranchiseeFilter
                              : ''
                          );
                          setIsAdminNoLeaveModalOpen(true);
                        }}
                        className="h-8 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white gap-1.5 cursor-pointer shadow-2xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Mark Franchisee as Working Normal
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => loadLeaveData(true)}
                      disabled={refreshing}
                      className="h-8 text-xs font-semibold bg-white shrink-0 cursor-pointer"
                    >
                      <RefreshCw
                        className={cn(
                          'h-3.5 w-3.5 mr-1.5',
                          refreshing && 'animate-spin'
                        )}
                        aria-hidden="true"
                      />
                      Refresh Register
                    </Button>
                  </div>
                </div>

                {activeTab === 'leaves' ? (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                          <FileText
                            className="h-5 w-5 text-[#095c7b]"
                            aria-hidden="true"
                          />
                          Registered Time Off &amp; Coverage Log ({filteredEntries.length})
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-600 mt-0.5">
                          {isFranchiseeUser
                            ? `View and manage registered leave periods and relief driver coverage for ${formFranchiseeName ||
                            tokenFranchiseeInfo?.franchiseeName ||
                            'your franchise territory'
                            }.`
                            : 'View, update, or manage all submitted franchisee leave periods, covering operator details, and customer notification statuses.'}
                        </CardDescription>
                      </div>
                    </div>

                    {/* Filter Bar */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
                      {/* Search */}
                      <div className="relative">
                        <Search
                          className="h-4 w-4 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none"
                          aria-hidden="true"
                        />
                        <Input
                          type="text"
                          placeholder="Search driver, notes, territory..."
                          aria-label="Search leave register"
                          value={draftFilters.searchQuery}
                          onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                          onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                          className="pl-8 h-9 text-xs bg-white"
                        />
                      </div>

                      {/* Franchisee Filter for Internal Staff */}
                      {!isFranchiseeUser && (
                        <SearchableSelect
                          value={draftFilters.selectedFranchiseeFilter}
                          onValueChange={(v) => updateDraftFilter('selectedFranchiseeFilter', v)}
                          placeholder="All Franchisees"
                          searchPlaceholder="Search franchisee..."
                          sortAlphabetically={true}
                          triggerClassName="h-9 text-xs bg-white w-full"
                          aria-label="Filter by franchisee territory"
                        >
                          <SearchableSelectItem value="ALL">All Franchisees (Network)</SearchableSelectItem>
                          {allFranchisees.map((f) => (
                            <SearchableSelectItem
                              key={f.internalId}
                              value={String(f.internalId)}
                            >
                              {f.name}
                            </SearchableSelectItem>
                          ))}
                        </SearchableSelect>
                      )}

                      {/* Status Filter */}
                      <SearchableSelect
                        value={draftFilters.statusFilter}
                        onValueChange={(v) => updateDraftFilter('statusFilter', v)}
                        placeholder="All Statuses"
                        searchPlaceholder="Search status..."
                        sortAlphabetically={false}
                        triggerClassName="h-9 text-xs bg-white w-full"
                        aria-label="Filter by leave status"
                      >
                        <SearchableSelectItem value="ALL">All Leave Statuses</SearchableSelectItem>
                        <SearchableSelectItem value="Active">Active (On Leave Now)</SearchableSelectItem>
                        <SearchableSelectItem value="Upcoming">Upcoming Leave</SearchableSelectItem>
                        <SearchableSelectItem value="Completed">Completed Leave</SearchableSelectItem>
                        <SearchableSelectItem value="Cancelled">Cancelled</SearchableSelectItem>
                      </SearchableSelect>

                      {/* Operator Coverage Filter */}
                      <SearchableSelect
                        value={draftFilters.coverageFilter}
                        onValueChange={(v) => updateDraftFilter('coverageFilter', v)}
                        placeholder="All Coverage"
                        searchPlaceholder="Search coverage..."
                        sortAlphabetically={false}
                        triggerClassName="h-9 text-xs bg-white w-full"
                        aria-label="Filter by operator coverage"
                      >
                        <SearchableSelectItem value="ALL">All Operator Coverage</SearchableSelectItem>
                        <SearchableSelectItem value="COVERED">
                          Has Operator / Driver Covering
                        </SearchableSelectItem>
                        <SearchableSelectItem value="UNCOVERED">
                          No Operator Covering
                        </SearchableSelectItem>
                      </SearchableSelect>

                      {/* Customer Notification Filter */}
                      <div className="flex items-center gap-2 flex-wrap">
                        <SearchableSelect
                          value={draftFilters.customerNoticeFilter}
                          onValueChange={(v) => updateDraftFilter('customerNoticeFilter', v)}
                          placeholder="Customer Status"
                          searchPlaceholder="Search notice status..."
                          sortAlphabetically={false}
                          triggerClassName="h-9 text-xs bg-white flex-1 min-w-[140px]"
                          aria-label="Filter by customer notification status"
                        >
                          <SearchableSelectItem value="ALL">All Customer Statuses</SearchableSelectItem>
                          <SearchableSelectItem value="INFORMED">Customers Informed</SearchableSelectItem>
                          <SearchableSelectItem value="NOT_INFORMED">
                            Customers Not Yet Informed
                          </SearchableSelectItem>
                        </SearchableSelect>

                        <ApplyFiltersButton
                          onApply={() => applyFilters()}
                          hasUnappliedFilters={hasUnappliedFilters}
                          hasActiveFilters={hasActiveFilters}
                          isLoading={refreshing}
                          onReset={clearTableFilters}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <CardTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
                          <CheckCircle2
                            className="h-5 w-5 text-emerald-600"
                            aria-hidden="true"
                          />
                          Franchisees Working as Normal ({filteredNoLeaveRecords.length})
                        </CardTitle>
                        <CardDescription className="text-xs text-slate-600 mt-0.5">
                          List of franchisees who have clicked &ldquo;No&rdquo; or confirmed
                          they are not taking leave during upcoming operational periods.
                        </CardDescription>
                      </div>
                    </div>

                    {/* Filter Bar for No-Leave */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
                      <div className="relative sm:col-span-2">
                        <Search
                          className="h-4 w-4 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none"
                          aria-hidden="true"
                        />
                        <Input
                          type="text"
                          placeholder="Search territory, confirmed by, notes..."
                          aria-label="Search working as normal records"
                          value={draftFilters.searchQuery}
                          onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                          onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                          className="pl-8 h-9 text-xs bg-white"
                        />
                      </div>

                      {/* Period / Cycle Filter */}
                      <SearchableSelect
                        value={draftFilters.selectedCycleFilter}
                        onValueChange={(v) => updateDraftFilter('selectedCycleFilter', v)}
                        placeholder="Leave Cycle"
                        searchPlaceholder="Search cycle..."
                        sortAlphabetically={false}
                        triggerClassName="h-9 text-xs bg-white w-full"
                        aria-label="Filter by leave period / cycle"
                      >
                        <SearchableSelectItem value="ACTIVE">
                          Active Cycle ({activeCycle?.name ? activeCycle.name.split(' ')[0] : 'Current'})
                        </SearchableSelectItem>
                        <SearchableSelectItem value="ALL">All Cycles &amp; History</SearchableSelectItem>
                        {cycles.map((c) => (
                          <SearchableSelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SearchableSelectItem>
                        ))}
                      </SearchableSelect>

                      {!isFranchiseeUser && (
                        <SearchableSelect
                          value={draftFilters.selectedFranchiseeFilter}
                          onValueChange={(v) => updateDraftFilter('selectedFranchiseeFilter', v)}
                          placeholder="All Franchisees"
                          searchPlaceholder="Search franchisee..."
                          sortAlphabetically={true}
                          triggerClassName="h-9 text-xs bg-white w-full"
                          aria-label="Filter by franchisee territory"
                        >
                          <SearchableSelectItem value="ALL">All Franchisees (Network)</SearchableSelectItem>
                          {allFranchisees.map((f) => (
                            <SearchableSelectItem
                              key={f.internalId}
                              value={String(f.internalId)}
                            >
                              {f.name}
                            </SearchableSelectItem>
                          ))}
                        </SearchableSelect>
                      )}

                      <div className="flex items-center gap-2 flex-wrap">
                        {isInternalStaff && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setIsCycleManagerOpen(true)}
                            className="h-9 text-xs font-semibold bg-white text-slate-700 hover:text-slate-900 border-slate-300 gap-1.5 cursor-pointer shadow-2xs flex-1"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 text-[#095c7b]" />
                            Cycle &amp; Reset
                          </Button>
                        )}
                        <ApplyFiltersButton
                          onApply={() => applyFilters()}
                          hasUnappliedFilters={hasUnappliedFilters}
                          hasActiveFilters={hasActiveFilters}
                          isLoading={refreshing}
                          onReset={clearTableFilters}
                        />
                      </div>
                    </div>
                  </>
                )}
              </CardHeader>

              <TabsContent value="leaves" className="m-0 p-0 focus:outline-none">
                <CardContent className="p-0">
                  {filteredEntries.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                      <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                        <CalendarOff className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-slate-800">
                          No Leave Registrations Found
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          {hasActiveTableFilters
                            ? 'No leave entries match your current filter selection. Try clearing your filters.'
                            : 'You have not registered any upcoming or past time off yet. Use the form above to log your leave dates and covering operator details.'}
                        </p>
                      </div>
                      {hasActiveTableFilters && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={clearTableFilters}
                          className="text-xs font-semibold cursor-pointer"
                        >
                          Reset Filters
                        </Button>
                      )}
                    </div>
                  ) : (
                    <TooltipProvider delayDuration={150}>
                      <div className="overflow-x-auto">
                        <Table className="min-w-[1080px]">
                          <TableHeader className="bg-slate-50/90">
                            <TableRow>
                              {!isFranchiseeUser && (
                                <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[150px] w-[170px]">
                                  Franchisee
                                </TableHead>
                              )}
                              <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[190px] w-[210px]">
                                Start Date – End Date
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[95px] w-[105px]">
                                Status
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[140px] w-[150px]">
                                Operator / Driver Covering?
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 min-w-[260px]">
                                Covering Driver Details
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[140px] w-[155px]">
                                Customers Know?
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 text-right whitespace-nowrap w-[150px] min-w-[150px]">
                                Actions
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredEntries.map((entry) => {
                              const isCancelled = entry.status === 'Cancelled';
                              return (
                                <TableRow
                                  key={entry.id}
                                  className={cn(
                                    'hover:bg-slate-50/80 transition-colors',
                                    isCancelled && 'opacity-60 bg-slate-50/40'
                                  )}
                                >
                                  {!isFranchiseeUser && (
                                    <TableCell className="align-top py-3.5">
                                      <div className="font-bold text-xs text-[#095c7b]">
                                        {entry.franchiseeName || entry.franchiseeId}
                                      </div>
                                      <div className="text-[11px] text-slate-500">
                                        By {entry.submittedByName}
                                      </div>
                                    </TableCell>
                                  )}

                                  {/* Dates & Duration */}
                                  <TableCell className="align-top py-3.5 min-w-[190px] w-[210px]">
                                    <div className="font-bold text-xs text-slate-900 whitespace-nowrap flex items-center gap-1.5">
                                      <CalendarRange
                                        className="h-3.5 w-3.5 text-[#095c7b] shrink-0"
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {formatAusDateDisplay(entry.startDate)} –{' '}
                                        {formatAusDateDisplay(entry.endDate)}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                      <Badge
                                        variant="outline"
                                        className="text-[10px] font-semibold bg-slate-50 text-slate-700 border-slate-200 whitespace-nowrap px-1.5 py-0"
                                      >
                                        {entry.totalCalendarDays} cal day
                                        {entry.totalCalendarDays === 1 ? '' : 's'} (
                                        {entry.totalBusinessDays} bus)
                                      </Badge>
                                      {entry.leaveType && (
                                        <span className="text-[11px] text-slate-500 font-medium whitespace-nowrap">
                                          {entry.leaveType}
                                        </span>
                                      )}
                                    </div>
                                    {entry.isOnlyPublicHolidays && (
                                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                        <Badge
                                          variant="outline"
                                          className="text-[10px] font-bold bg-amber-50 text-amber-900 border-amber-300 whitespace-nowrap"
                                          title={entry.detectedPublicHolidays?.join(', ')}
                                        >
                                          Public Holidays Only ({entry.franchiseeState || 'AU'})
                                        </Badge>
                                        {entry.publicHolidayWarningAnswer && (
                                          <Badge
                                            variant="outline"
                                            className={`text-[10px] font-semibold whitespace-nowrap ${entry.publicHolidayWarningAnswer === 'Yes'
                                              ? 'bg-blue-50 text-blue-800 border-blue-200'
                                              : 'bg-slate-100 text-slate-700 border-slate-200'
                                              }`}
                                          >
                                            Addl Leave: {entry.publicHolidayWarningAnswer}
                                          </Badge>
                                        )}
                                      </div>
                                    )}
                                  </TableCell>

                                  {/* Status Badge */}
                                  <TableCell className="align-top py-3.5 min-w-[95px] w-[105px]">
                                    {entry.status === 'Active' && (
                                      <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[11px] font-bold whitespace-nowrap">
                                        Active Now
                                      </Badge>
                                    )}
                                    {entry.status === 'Upcoming' && (
                                      <Badge className="bg-[#095c7b] hover:bg-[#095c7b] text-white text-[11px] font-bold whitespace-nowrap">
                                        Upcoming
                                      </Badge>
                                    )}
                                    {entry.status === 'Completed' && (
                                      <Badge
                                        variant="outline"
                                        className="bg-slate-100 text-slate-700 border-slate-300 text-[11px] font-semibold whitespace-nowrap"
                                      >
                                        Completed
                                      </Badge>
                                    )}
                                    {entry.status === 'Cancelled' && (
                                      <Badge
                                        variant="outline"
                                        className="bg-rose-50 text-rose-700 border-rose-200 text-[11px] font-semibold whitespace-nowrap"
                                      >
                                        Cancelled
                                      </Badge>
                                    )}
                                  </TableCell>

                                  {/* Has Operator Covering? */}
                                  <TableCell className="align-top py-3.5 min-w-[140px] w-[150px]">
                                    {(() => {
                                      const entryOps = normalizeOperatorsOnLeave(
                                        entry.operatorsOnLeave,
                                        entry.coveringOperators,
                                        entry.franchiseeName,
                                        entry.hasOperatorCovering,
                                        entry.noCoveragePlan
                                      );
                                      const allCovered =
                                        entryOps.length > 0 &&
                                        entryOps.every((o) => o.hasReliefDriver);
                                      const anyCovered = entryOps.some((o) => o.hasReliefDriver);
                                      const coveredCount = entryOps.filter(
                                        (o) => o.hasReliefDriver
                                      ).length;

                                      if (allCovered) {
                                        return (
                                          <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                            <CheckCircle2
                                              className="h-3 w-3 text-emerald-600"
                                              aria-hidden="true"
                                            />
                                            All Covered ({coveredCount}/{entryOps.length})
                                          </Badge>
                                        );
                                      }
                                      if (anyCovered) {
                                        return (
                                          <Badge className="bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                            <CheckCircle2
                                              className="h-3 w-3 text-sky-600"
                                              aria-hidden="true"
                                            />
                                            Partial ({coveredCount}/{entryOps.length})
                                          </Badge>
                                        );
                                      }
                                      return (
                                        <Badge className="bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                          <AlertTriangle
                                            className="h-3 w-3 text-amber-600"
                                            aria-hidden="true"
                                          />
                                          No Cover
                                        </Badge>
                                      );
                                    })()}
                                  </TableCell>

                                  {/* Operators on Leave & Relief Coverage */}
                                  <TableCell className="align-top py-3.5 min-w-[260px]">
                                    {(() => {
                                      const entryOps = normalizeOperatorsOnLeave(
                                        entry.operatorsOnLeave,
                                        entry.coveringOperators,
                                        entry.franchiseeName,
                                        entry.hasOperatorCovering,
                                        entry.noCoveragePlan
                                      );

                                      if (entryOps.length > 0) {
                                        return (
                                          <div className="space-y-2">
                                            {entryOps.map((op, opIdx) => (
                                              <div
                                                key={op.id || `table-op-${opIdx}`}
                                                className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-2 text-xs space-y-1"
                                              >
                                                <div className="font-bold text-slate-900 flex items-center justify-between gap-1">
                                                  <div className="flex items-center gap-1.5 truncate">
                                                    <span className="truncate">
                                                      {op.operatorName}
                                                    </span>
                                                    {op.isOwner && (
                                                      <Badge className="bg-[#095c7b] text-white text-[10px] px-1 py-0 h-3.5">
                                                        Owner
                                                      </Badge>
                                                    )}
                                                  </div>
                                                  {op.hasReliefDriver ? (
                                                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap">
                                                      {op.shiftScope || 'Covered'}
                                                    </span>
                                                  ) : (
                                                    <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap">
                                                      No Relief
                                                    </span>
                                                  )}
                                                </div>

                                                {op.hasReliefDriver ? (
                                                  <div className="text-[11px] text-slate-700 space-y-0.5 pt-0.5">
                                                    <div className="font-medium text-[#095c7b] flex items-center gap-1">
                                                      <UserCheck className="h-3 w-3 shrink-0" />
                                                      <span>
                                                        Relief: {op.reliefDriverName || 'Assigned'}
                                                      </span>
                                                    </div>
                                                    {op.reliefDriverPhone && (
                                                      <div className="flex items-center gap-1 text-slate-600">
                                                        <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                                        <span>{op.reliefDriverPhone}</span>
                                                      </div>
                                                    )}
                                                    {op.coverageNotes && (
                                                      <p className="text-[10px] text-slate-500 italic">
                                                        &ldquo;{op.coverageNotes}&rdquo;
                                                      </p>
                                                    )}
                                                  </div>
                                                ) : (
                                                  <p className="text-[11px] text-amber-800 italic pt-0.5">
                                                    {op.noReliefPlan ||
                                                      entry.noCoveragePlan ||
                                                      'No relief driver assigned'}
                                                  </p>
                                                )}
                                              </div>
                                            ))}
                                          </div>
                                        );
                                      }

                                      return (
                                        <span className="text-xs text-slate-500 italic">
                                          {entry.noCoveragePlan || 'No covering driver listed'}
                                        </span>
                                      );
                                    })()}
                                  </TableCell>

                                  {/* Do Customers Know? */}
                                  <TableCell className="align-top py-3.5 min-w-[140px] w-[155px]">
                                    <div className="space-y-1.5">
                                      {entry.customersInformed ? (
                                        <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                          <CheckCircle2
                                            className="h-3 w-3 text-emerald-600"
                                            aria-hidden="true"
                                          />
                                          Yes — Informed
                                        </Badge>
                                      ) : (
                                        <Badge className="bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                          <BellRing
                                            className="h-3 w-3 text-amber-600"
                                            aria-hidden="true"
                                          />
                                          Not Yet Informed
                                        </Badge>
                                      )}

                                      {entry.customersInformed &&
                                        entry.customerNotificationMethod && (
                                          <div className="text-[11px] text-slate-500">
                                            Via {entry.customerNotificationMethod}
                                          </div>
                                        )}

                                      {!entry.customersInformed &&
                                        entry.needsHeadOfficeAssistance && (
                                          <div className="text-[10px] font-bold text-amber-800 bg-amber-100/80 px-1.5 py-0.5 rounded inline-block whitespace-nowrap">
                                            Requested HO Help
                                          </div>
                                        )}

                                      {!entry.customersInformed && !isCancelled && (
                                        <div>
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={markingInformedId === entry.id}
                                            onClick={() =>
                                              handleQuickMarkCustomersInformed(entry)
                                            }
                                            className="h-6 px-2 text-[10px] font-semibold border-emerald-300 text-emerald-800 hover:bg-emerald-50 cursor-pointer whitespace-nowrap"
                                          >
                                            <Check
                                              className="h-3 w-3 mr-1"
                                              aria-hidden="true"
                                            />
                                            {markingInformedId === entry.id
                                              ? 'Updating...'
                                              : 'Mark Informed'}
                                          </Button>
                                        </div>
                                      )}
                                    </div>
                                  </TableCell>

                                  {/* Actions */}
                                  <TableCell className="align-top py-3.5 text-right whitespace-nowrap w-[150px] min-w-[150px]">
                                    <div className="inline-flex items-center justify-end gap-1">
                                      {isAdminOrSuperAdmin && (
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="icon"
                                              onClick={() =>
                                                handleGenerateLinkForFranchiseeId(
                                                  entry.franchiseeId,
                                                  true
                                                )
                                              }
                                              aria-label={`Copy shareable leave register link for ${entry.franchiseeName || entry.franchiseeId
                                                }`}
                                              className="h-8 w-8 text-slate-600 hover:text-[#095c7b] hover:bg-sky-50 transition-colors cursor-pointer"
                                            >
                                              <Share2
                                                className="h-4 w-4"
                                                aria-hidden="true"
                                              />
                                            </Button>
                                          </TooltipTrigger>
                                          <TooltipContent side="top">
                                            <p className="text-xs font-medium">
                                              Share leave register link
                                            </p>
                                          </TooltipContent>
                                        </Tooltip>
                                      )}

                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => setSelectedDetailEntry(entry)}
                                            aria-label="View full leave details"
                                            className="h-8 w-8 text-slate-600 hover:text-[#095c7b] hover:bg-sky-50 transition-colors cursor-pointer"
                                          >
                                            <Eye className="h-4 w-4" aria-hidden="true" />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top">
                                          <p className="text-xs font-medium">
                                            View leave details
                                          </p>
                                        </TooltipContent>
                                      </Tooltip>

                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            onClick={() => handleStartEdit(entry)}
                                            aria-label="Edit leave entry"
                                            className="h-8 w-8 text-slate-600 hover:text-[#095c7b] hover:bg-amber-50/70 transition-colors cursor-pointer"
                                          >
                                            <Edit3
                                              className="h-4 w-4"
                                              aria-hidden="true"
                                            />
                                          </Button>
                                        </TooltipTrigger>
                                        <TooltipContent side="top">
                                          <p className="text-xs font-medium">
                                            Edit leave entry
                                          </p>
                                        </TooltipContent>
                                      </Tooltip>

                                      {(entry.status === 'Upcoming' ||
                                        entry.status === 'Active') && (
                                          <Tooltip>
                                            <TooltipTrigger asChild>
                                              <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                disabled={cancellingId === entry.id}
                                                onClick={() =>
                                                  handleCancelLeaveEntry(entry)
                                                }
                                                aria-label="Cancel leave period"
                                                className="h-8 w-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                              >
                                                {cancellingId === entry.id ? (
                                                  <Loader2
                                                    className="h-4 w-4 animate-spin"
                                                    aria-hidden="true"
                                                  />
                                                ) : (
                                                  <XCircle
                                                    className="h-4 w-4"
                                                    aria-hidden="true"
                                                  />
                                                )}
                                              </Button>
                                            </TooltipTrigger>
                                            <TooltipContent side="top">
                                              <p className="text-xs font-medium">
                                                Cancel leave period
                                              </p>
                                            </TooltipContent>
                                          </Tooltip>
                                        )}

                                      {isAdminOrSuperAdmin && (
                                        <Tooltip>
                                          <TooltipTrigger asChild>
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="icon"
                                              disabled={
                                                isDeletingEntry &&
                                                deletingEntry?.id === entry.id
                                              }
                                              onClick={() => setDeletingEntry(entry)}
                                              aria-label="Permanently delete leave register (Admin only)"
                                              className="h-8 w-8 text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                            >
                                              <Trash2
                                                className="h-4 w-4"
                                                aria-hidden="true"
                                              />
                                            </Button>
                                          </TooltipTrigger>
                                          <TooltipContent side="top">
                                            <p className="text-xs font-medium">
                                              Permanently delete record
                                            </p>
                                          </TooltipContent>
                                        </Tooltip>
                                      )}
                                    </div>
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    </TooltipProvider>
                  )}
                </CardContent>
              </TabsContent>

              {/* TAB 2: FRANCHISEES WORKING AS NORMAL (NO LEAVE) */}
              <TabsContent value="no_leave" className="m-0 p-0 focus:outline-none">
                <CardContent className="p-0">
                  {filteredNoLeaveRecords.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                      <div className="mx-auto w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
                        <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-800">
                          No &ldquo;Working As Normal&rdquo; Declarations Found
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          {appliedFilters.searchQuery ||
                            (!isFranchiseeUser && appliedFilters.selectedFranchiseeFilter !== 'ALL')
                            ? 'No declarations matched your search/filter.'
                            : 'When franchisees click "No" in their leave email or confirm that they are not taking leave, their confirmed status will be tracked here.'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <TooltipProvider delayDuration={150}>
                      <div className="overflow-x-auto">
                        <Table className="min-w-[1050px]">
                          <TableHeader className="bg-slate-50/90">
                            <TableRow className="border-b border-slate-200">
                              <TableHead className="text-xs font-bold text-slate-700 py-3 whitespace-nowrap min-w-[150px] w-[170px]">
                                Franchise Territory
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 whitespace-nowrap min-w-[150px] w-[170px]">
                                Operational Cycle / Period
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 whitespace-nowrap min-w-[110px] w-[125px]">
                                Status
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 whitespace-nowrap min-w-[140px] w-[160px]">
                                Confirmed By
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 whitespace-nowrap min-w-[140px] w-[150px]">
                                Date &amp; Time Confirmed
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 min-w-[200px]">
                                Operational Notes
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 whitespace-nowrap min-w-[130px] w-[145px]">
                                Response Channel
                              </TableHead>
                              <TableHead className="text-xs font-bold text-slate-700 py-3 text-right whitespace-nowrap w-[90px] min-w-[90px]">
                                Actions
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredNoLeaveRecords.map((rec) => (
                              <TableRow
                                key={rec.id}
                                className="border-b border-slate-100 hover:bg-slate-50/70"
                              >
                                <TableCell className="py-3">
                                  <div className="font-bold text-xs text-slate-900">
                                    {rec.franchiseeName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    ID: {rec.franchiseeId}
                                  </div>
                                </TableCell>
                                <TableCell className="py-3">
                                  <div className="font-bold text-xs text-slate-900">
                                    {rec.periodName || 'General Cycle'}
                                  </div>
                                  {rec.validUntil && (
                                    <div className="text-[10px] text-slate-500">
                                      Expires: {formatAusDateDisplay(rec.validUntil.slice(0, 10))}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell className="py-3">
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      'text-[10px] font-semibold',
                                      rec.status === 'active'
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                        : rec.status === 'superseded'
                                          ? 'border-amber-300 bg-amber-50 text-amber-800'
                                          : rec.status === 'expired'
                                            ? 'border-slate-300 bg-slate-100 text-slate-600'
                                            : 'border-slate-200 bg-slate-50 text-slate-500'
                                    )}
                                  >
                                    {rec.status === 'active'
                                      ? 'Active (Working)'
                                      : rec.status === 'superseded'
                                        ? 'Superseded (Leave)'
                                        : rec.status === 'expired'
                                          ? 'Expired Cycle'
                                          : 'Archived'}
                                  </Badge>
                                </TableCell>
                                <TableCell className="py-3">
                                  <div className="text-xs font-medium text-slate-800">
                                    {rec.confirmedByName}
                                  </div>
                                  {rec.confirmedByEmail && (
                                    <div className="text-[11px] text-slate-500">
                                      {rec.confirmedByEmail}
                                    </div>
                                  )}
                                </TableCell>
                                <TableCell className="py-3">
                                  <div className="text-xs font-semibold text-slate-800">
                                    {new Date(rec.confirmedAt).toLocaleDateString(
                                      'en-AU',
                                      {
                                        day: 'numeric',
                                        month: 'short',
                                        year: 'numeric',
                                      }
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {new Date(rec.confirmedAt).toLocaleTimeString(
                                      'en-AU',
                                      {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                        timeZone: 'Australia/Sydney',
                                      }
                                    )}{' '}
                                    AEST
                                  </div>
                                </TableCell>
                                <TableCell className="py-3 max-w-xs">
                                  {rec.notes ? (
                                    <p className="text-xs text-slate-700 line-clamp-2">
                                      {rec.notes}
                                    </p>
                                  ) : (
                                    <span className="text-xs text-slate-400 italic">
                                      Operating normal schedules; no relief driver
                                      required.
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="py-3">
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      'text-[10px] font-semibold',
                                      rec.source === 'email_button'
                                        ? 'border-blue-300 bg-blue-50 text-blue-800'
                                        : rec.source === 'admin_manual'
                                          ? 'border-purple-300 bg-purple-50 text-purple-800'
                                          : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                    )}
                                  >
                                    {rec.source === 'email_button'
                                      ? 'Email "No" Button'
                                      : rec.source === 'admin_manual'
                                        ? 'Head Office Admin'
                                        : 'Franchisee Portal'}
                                  </Badge>
                                </TableCell>
                                <TableCell className="py-3 text-right whitespace-nowrap w-[90px] min-w-[90px]">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          onClick={() => {
                                            setNoLeaveConfirmedSuccess(false);
                                            setFormFranchiseeId(rec.franchiseeId);
                                            setFormFranchiseeName(rec.franchiseeName);
                                            setNoLeaveNotes(rec.notes || '');
                                            setIsNoLeaveModalOpen(true);
                                          }}
                                          aria-label="Edit operational notes"
                                          className="h-8 w-8 text-slate-600 hover:text-[#095c7b] hover:bg-sky-50 transition-colors cursor-pointer"
                                        >
                                          <Edit3 className="h-4 w-4" aria-hidden="true" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">
                                        <p className="text-xs font-medium">Edit notes</p>
                                      </TooltipContent>
                                    </Tooltip>

                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          onClick={() =>
                                            handleDeleteNoLeave(
                                              rec.franchiseeId,
                                              rec.franchiseeName
                                            )
                                          }
                                          aria-label="Clear declaration"
                                          className="h-8 w-8 text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                        >
                                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">
                                        <p className="text-xs font-medium">Clear declaration</p>
                                      </TooltipContent>
                                    </Tooltip>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </TooltipProvider>
                  )}
                </CardContent>
              </TabsContent>
            </Tabs>
          </Card>
        </div>

        {/* LEAVE ENTRY DETAIL DIALOG */}
        <Dialog
          open={Boolean(selectedDetailEntry)}
          onOpenChange={(open) => {
            if (!open) setSelectedDetailEntry(null);
          }}
        >
          <DialogContent className="max-w-2xl bg-white max-h-[88vh] overflow-y-auto">
            {selectedDetailEntry && (
              <>
                <DialogHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <DialogTitle className="text-lg font-bold text-slate-900">
                      Leave Registration Details
                    </DialogTitle>
                    <Badge className="bg-[#095c7b] text-white text-xs">
                      {selectedDetailEntry.status}
                    </Badge>
                  </div>
                  <DialogDescription className="text-xs text-slate-600">
                    {selectedDetailEntry.franchiseeName} • Submitted by{' '}
                    {selectedDetailEntry.submittedByName}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-2 text-sm">
                  {/* Admin Shareable Link Box */}
                  {isAdminOrSuperAdmin && (
                    <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Share2 className="h-4 w-4 text-[#095c7b]" />
                          <span className="text-xs font-bold text-sky-950">
                            Shareable Leave Register Link (Email Button Link)
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleGenerateLinkForFranchiseeId(selectedDetailEntry.franchiseeId, true)}
                            className="h-7 text-xs bg-white border-sky-300 text-sky-900 font-semibold cursor-pointer gap-1"
                          >
                            <Copy className="h-3 w-3" />
                            Copy Link
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleOpenShareLinkDialog(selectedDetailEntry.franchiseeId)}
                            className="h-7 text-xs text-sky-900 font-semibold cursor-pointer gap-1"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Open Generator Dialog
                          </Button>
                        </div>
                      </div>
                      <p className="text-[11px] text-sky-800 leading-relaxed">
                        This is the exact tokenized link generated for <strong>{selectedDetailEntry.franchiseeName}</strong>. You can share it directly with the franchise owner or relief drivers.
                      </p>
                    </div>
                  )}

                  {/* Dates Summary Box */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase text-slate-400 block">
                        Leave Period
                      </span>
                      <span className="font-bold text-slate-900 text-xs">
                        {formatAusDateDisplay(selectedDetailEntry.startDate)} –{' '}
                        {formatAusDateDisplay(selectedDetailEntry.endDate)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold uppercase text-slate-400 block">
                        Total Duration
                      </span>
                      <span className="font-bold text-[#095c7b] text-xs">
                        {selectedDetailEntry.totalCalendarDays} Calendar Days (
                        {selectedDetailEntry.totalBusinessDays} Business Days)
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold uppercase text-slate-400 block">
                        Emergency Phone
                      </span>
                      <span className="font-medium text-slate-800 text-xs">
                        {selectedDetailEntry.emergencyContactPhone || 'Not provided'}
                      </span>
                    </div>
                  </div>

                  {/* Public Holiday & Additional Leave Evaluation Box */}
                  {selectedDetailEntry.isOnlyPublicHolidays && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                          Public Holiday Leave Verification
                        </h4>
                        <Badge className="bg-amber-600 text-white text-[10px] font-bold">
                          Public Holidays Only ({selectedDetailEntry.franchiseeState || 'AU'})
                        </Badge>
                      </div>
                      <div className="text-xs text-amber-950 space-y-1.5 pt-1">
                        <p>
                          <strong className="text-amber-900">Detected Public Holidays:</strong>{' '}
                          {selectedDetailEntry.detectedPublicHolidays &&
                            selectedDetailEntry.detectedPublicHolidays.length > 0
                            ? selectedDetailEntry.detectedPublicHolidays.join(', ')
                            : 'Official Public Holidays'}
                        </p>
                        <p>
                          <strong className="text-amber-900">Warning Prompt:</strong>{' '}
                          &ldquo;{selectedDetailEntry.publicHolidayWarningPrompt || 'These dates are public holidays. Are you taking additional leave?'}&rdquo;
                        </p>
                        <div className="flex items-center gap-2 pt-0.5">
                          <strong className="text-amber-900">Taking Additional Leave:</strong>
                          <Badge
                            className={`text-xs font-bold ${selectedDetailEntry.publicHolidayWarningAnswer === 'Yes' ||
                              selectedDetailEntry.isTakingAdditionalLeave
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-700 text-white'
                              }`}
                          >
                            {selectedDetailEntry.publicHolidayWarningAnswer ||
                              (selectedDetailEntry.isTakingAdditionalLeave ? 'Yes' : 'No')}
                          </Badge>
                          {selectedDetailEntry.additionalLeaveNotes && (
                            <span className="text-slate-600 italic">
                              ({selectedDetailEntry.additionalLeaveNotes})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Operators on Leave & Relief Coverage Section */}
                  {(() => {
                    const detailOps = normalizeOperatorsOnLeave(
                      selectedDetailEntry.operatorsOnLeave,
                      selectedDetailEntry.coveringOperators,
                      selectedDetailEntry.franchiseeName,
                      selectedDetailEntry.hasOperatorCovering,
                      selectedDetailEntry.noCoveragePlan
                    );
                    const allDetailCovered =
                      detailOps.length > 0 &&
                      detailOps.every((o) => o.hasReliefDriver);
                    const coveredCount = detailOps.filter(
                      (o) => o.hasReliefDriver
                    ).length;

                    return (
                      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                            <Users
                              className="h-4 w-4 text-[#095c7b]"
                              aria-hidden="true"
                            />
                            Operators on Leave &amp; Relief Coverage ({detailOps.length})
                          </h4>
                          {allDetailCovered ? (
                            <Badge className="bg-emerald-600 text-white text-xs">
                              All Covered ({coveredCount}/{detailOps.length})
                            </Badge>
                          ) : coveredCount > 0 ? (
                            <Badge className="bg-sky-600 text-white text-xs">
                              Partially Covered ({coveredCount}/{detailOps.length})
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-600 text-white text-xs">
                              No Relief Drivers Assigned
                            </Badge>
                          )}
                        </div>

                        <div className="space-y-3">
                          {detailOps.map((op, idx) => (
                            <div
                              key={op.id || `detail-op-${idx}`}
                              className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                                <div className="flex items-center gap-2">
                                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#095c7b] text-white text-[10px] font-bold">
                                    #{idx + 1}
                                  </span>
                                  <span className="font-bold text-slate-900 text-sm">
                                    {op.operatorName}
                                  </span>
                                  <Badge
                                    className={cn(
                                      'text-[10px] px-1.5 py-0 h-4',
                                      op.isOwner
                                        ? 'bg-[#095c7b] text-white'
                                        : 'bg-slate-200 text-slate-800'
                                    )}
                                  >
                                    {op.isOwner
                                      ? 'Franchisee Owner'
                                      : op.roleOrTitle || 'Operator'}
                                  </Badge>
                                  {op.operatorPhone && (
                                    <span className="text-[11px] text-slate-500">
                                      • {op.operatorPhone}
                                    </span>
                                  )}
                                </div>

                                {op.hasReliefDriver ? (
                                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[11px] font-semibold">
                                    ✓ Relief Driver: {op.shiftScope}
                                  </Badge>
                                ) : (
                                  <Badge className="bg-amber-100 text-amber-800 border-amber-300 text-[11px] font-semibold">
                                    ⚠ No Relief Driver
                                  </Badge>
                                )}
                              </div>

                              {op.hasReliefDriver ? (
                                <div className="rounded-md bg-white border border-sky-100 p-2.5 space-y-1.5">
                                  <div className="text-slate-900 font-bold text-xs flex items-center gap-1.5 text-[#095c7b]">
                                    <Truck className="h-3.5 w-3.5" />
                                    <span>
                                      Relief Driver: {op.reliefDriverName || 'Assigned'}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                                    <div>
                                      <strong>Phone:</strong>{' '}
                                      {op.reliefDriverPhone || 'N/A'}
                                    </div>
                                    <div>
                                      <strong>Email:</strong>{' '}
                                      {op.reliefDriverEmail || 'N/A'}
                                    </div>
                                    {op.coverageNotes && (
                                      <div className="sm:col-span-2 text-slate-600 italic">
                                        <strong>Coverage Notes:</strong> &ldquo;
                                        {op.coverageNotes}&rdquo;
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div className="rounded-md bg-amber-50 border border-amber-200 p-2.5 text-amber-900">
                                  <strong>Operational Plan during leave:</strong>{' '}
                                  {op.noReliefPlan ||
                                    selectedDetailEntry.noCoveragePlan ||
                                    'No relief driver assigned; runs paused or handled internally.'}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Customer Awareness Section */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <BellRing className="h-4 w-4 text-[#095c7b]" aria-hidden="true" />
                        Do Customers Know About This Time Off?
                      </h4>
                      {selectedDetailEntry.customersInformed ? (
                        <Badge className="bg-emerald-600 text-white text-xs">
                          Yes — Customers Informed
                        </Badge>
                      ) : (
                        <Badge className="bg-amber-600 text-white text-xs">
                          No — Not Yet Informed
                        </Badge>
                      )}
                    </div>

                    {selectedDetailEntry.customersInformed &&
                      selectedDetailEntry.customerNotificationMethod && (
                        <p className="text-slate-700">
                          <strong>Notification Method:</strong>{' '}
                          {selectedDetailEntry.customerNotificationMethod}
                        </p>
                      )}

                    {!selectedDetailEntry.customersInformed &&
                      selectedDetailEntry.plannedNotificationDate && (
                        <p className="text-slate-700">
                          <strong>Planned Notification Date:</strong>{' '}
                          {formatAusDateDisplay(
                            selectedDetailEntry.plannedNotificationDate
                          )}
                        </p>
                      )}

                    {!selectedDetailEntry.customersInformed &&
                      selectedDetailEntry.needsHeadOfficeAssistance && (
                        <p className="font-semibold text-amber-800">
                          • Requested Head Office / Customer Service assistance to notify
                          customers.
                        </p>
                      )}

                    {selectedDetailEntry.customerNotificationNotes && (
                      <p className="text-slate-700">
                        <strong>Customer Notes:</strong>{' '}
                        {selectedDetailEntry.customerNotificationNotes}
                      </p>
                    )}
                  </div>

                  {/* Handover Notes */}
                  {selectedDetailEntry.handoverNotes && (
                    <div className="rounded-xl border border-slate-200 p-4 space-y-1 text-xs">
                      <h4 className="font-bold uppercase tracking-wider text-slate-700">
                        General Handover &amp; Access Notes
                      </h4>
                      <p className="text-slate-700 whitespace-pre-wrap">
                        {selectedDetailEntry.handoverNotes}
                      </p>
                    </div>
                  )}
                </div>

                <DialogFooter className="flex flex-col sm:flex-row items-center justify-between gap-2">
                  {isAdminOrSuperAdmin && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isDeletingEntry}
                      onClick={() => {
                        const target = selectedDetailEntry;
                        setDeletingEntry(target);
                      }}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 cursor-pointer w-full sm:w-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                      Delete Record
                    </Button>
                  )}
                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        const target = selectedDetailEntry;
                        setSelectedDetailEntry(null);
                        handleStartEdit(target);
                      }}
                      className="text-xs font-semibold cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                      Edit This Leave Record
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setSelectedDetailEntry(null)}
                      className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold cursor-pointer"
                    >
                      Close
                    </Button>
                  </div>
                </DialogFooter>
              </>
            )}
          </DialogContent>
        </Dialog>

        {/* Franchisee Modal: Confirm Not Taking Leave (Working as Normal) */}
        <Dialog
          open={isNoLeaveModalOpen}
          onOpenChange={(open) => {
            setIsNoLeaveModalOpen(open);
            if (!open) {
              setNoLeaveConfirmedSuccess(false);
            }
          }}
        >
          <DialogContent className="max-w-md bg-white">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-emerald-100 text-emerald-800">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <DialogTitle className="text-lg font-bold text-slate-900">
                  {noLeaveConfirmedSuccess
                    ? 'Confirmed: Working As Normal'
                    : 'Confirm Working As Normal'}
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs text-slate-600">
                {noLeaveConfirmedSuccess
                  ? 'Your response has been recorded. Operations and Customer Service have been notified.'
                  : 'Confirming that your territory has no planned time off and will run services as usual.'}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-sm">
              {noLeaveConfirmedSuccess && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-100/90 p-3.5 flex items-start gap-2.5 text-emerald-950 animate-in fade-in duration-200">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-emerald-900">
                      Thank you! Your response is confirmed and recorded.
                    </p>
                    <p className="text-emerald-800">
                      Operations, Dispatch, and Customer Service teams will be notified that your runs will operate as normal.
                    </p>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
                  Franchisee Territory
                </span>
                <p className="font-bold text-slate-900 text-sm">
                  {formFranchiseeName ||
                    tokenFranchiseeInfo?.franchiseeName ||
                    activeFranName ||
                    'MailPlus Franchise'}
                </p>
                {activeCycle && (
                  <div className="pt-2 border-t border-emerald-200/80 text-xs text-slate-700">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-emerald-950">
                        Operational Period: {activeCycle.name}
                      </span>
                      {activeCycle.validUntil && (
                        <span className="text-[11px] text-emerald-800">
                          Expires {formatAusDateDisplay(activeCycle.validUntil.slice(0, 10))}
                        </span>
                      )}
                    </div>
                    {activeCycle.startDate && activeCycle.endDate && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Coverage: {formatAusDateDisplay(activeCycle.startDate)} – {formatAusDateDisplay(activeCycle.endDate)}
                      </div>
                    )}
                  </div>
                )}
                <p className="text-xs text-slate-600 pt-1">
                  Operations, Dispatch, and Customer Service teams will be notified that your runs will operate as normal.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="no-leave-notes" className="text-xs font-semibold text-slate-800">
                  Operational Notes for Operations / Customer Service (Optional)
                </Label>
                <Textarea
                  id="no-leave-notes"
                  placeholder="e.g. Operating all morning pickup and afternoon delivery runs with usual operators."
                  value={noLeaveNotes}
                  onChange={(e) => setNoLeaveNotes(e.target.value)}
                  disabled={noLeaveConfirmedSuccess}
                  rows={3}
                  className="bg-white text-xs resize-none disabled:bg-slate-50 disabled:text-slate-600"
                />
              </div>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row gap-2">
              {noLeaveConfirmedSuccess ? (
                <Button
                  type="button"
                  onClick={() => {
                    setIsNoLeaveModalOpen(false);
                    setNoLeaveConfirmedSuccess(false);
                  }}
                  className="w-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer h-10 shadow-sm"
                >
                  <CheckCircle2 className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  Thank You - Please Close Screen
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsNoLeaveModalOpen(false)}
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    disabled={isSubmittingNoLeave}
                    onClick={() => handleConfirmNoLeave()}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                  >
                    {isSubmittingNoLeave ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                        Recording...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                        Confirm: Working as Normal
                      </>
                    )}
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Admin / Staff Modal: Record Franchisee Working As Normal */}
        <Dialog open={isAdminNoLeaveModalOpen} onOpenChange={setIsAdminNoLeaveModalOpen}>
          <DialogContent className="max-w-md bg-white">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-emerald-100 text-emerald-800">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <DialogTitle className="text-lg font-bold text-slate-900">
                  Record Franchisee Working As Normal
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs text-slate-600">
                Operations record: Mark a franchisee as not taking leave, confirming standard service operations.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-sm">
              <div className="space-y-1.5">
                <Label htmlFor="admin-no-leave-select" className="text-xs font-semibold text-slate-800">
                  Select Franchisee Territory <span className="text-red-600">*</span>
                </Label>
                <SearchableSelect
                  id="admin-no-leave-select"
                  value={adminNoLeaveFranId}
                  onValueChange={(val) => setAdminNoLeaveFranId(val)}
                  placeholder="Choose Franchisee Territory..."
                  searchPlaceholder="Search territory..."
                  sortAlphabetically={true}
                  triggerClassName="bg-white h-10 text-sm w-full"
                >
                  {allFranchisees.map((fran) => (
                    <SearchableSelectItem key={fran.internalId} value={String(fran.internalId)} label={fran.name}>
                      {fran.name}
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="admin-no-leave-notes" className="text-xs font-semibold text-slate-800">
                  Internal Operational Notes (Optional)
                </Label>
                <Textarea
                  id="admin-no-leave-notes"
                  placeholder="e.g. Spoke with franchisee via phone; confirmed 100% operational coverage."
                  value={noLeaveNotes}
                  onChange={(e) => setNoLeaveNotes(e.target.value)}
                  rows={3}
                  className="bg-white text-xs resize-none"
                />
              </div>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsAdminNoLeaveModalOpen(false);
                  setAdminNoLeaveFranId('');
                  setNoLeaveNotes('');
                }}
                className="text-xs font-semibold cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isSubmittingNoLeave || !adminNoLeaveFranId}
                onClick={() => handleConfirmNoLeave(adminNoLeaveFranId, noLeaveNotes)}
                className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                {isSubmittingNoLeave ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                    Saving...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                    Save as Working as Normal
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Admin / Operations Modal: Generate or Email Personalized Franchisee Leave Link */}
        <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
          <DialogContent className="max-w-xl bg-white">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <Badge className="bg-[#095c7b] text-white font-bold text-[10px] tracking-wide uppercase">
                  Admin &amp; Superadmin Tool
                </Badge>
              </div>
              <DialogTitle className="flex items-center gap-2 text-slate-900 text-lg font-bold">
                <Share2 className="h-5 w-5 text-[#095c7b]" aria-hidden="true" />
                Generate Shareable Franchisee Leave Links
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-600 leading-relaxed">
                Creates the exact personalized, secure tokenized link embedded in the email template&apos;s{' '}
                <strong>&ldquo;&#10003; Yes &mdash; Register Planned Time Off&rdquo;</strong> button (and the{' '}
                <strong>&ldquo;&#10005; No &mdash; I Am Not Taking Leave&rdquo;</strong> button). You can copy and share these directly via chat, SMS, WhatsApp, or direct email.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label
                  htmlFor="modal-link-franchisee"
                  className="text-xs font-semibold text-slate-800"
                >
                  Select Franchisee Territory <span className="text-red-600">*</span>
                </Label>
                <SearchableSelect
                  id="modal-link-franchisee"
                  value={linkTargetFranId}
                  onValueChange={(val) => {
                    setLinkTargetFranId(val);
                    const matched = allFranchisees.find(
                      (f) => String(f.internalId) === String(val)
                    );
                    if (matched?.email) {
                      setLinkRecipientEmail(matched.email);
                    }
                    // Automatically generate links immediately upon selecting territory
                    handleGenerateLinkForFranchiseeId(val, false);
                  }}
                  placeholder="Choose Franchisee Territory..."
                  searchPlaceholder="Search territory..."
                  sortAlphabetically={true}
                  triggerClassName="bg-white h-10 text-sm w-full"
                >
                  {allFranchisees.map((fran) => (
                    <SearchableSelectItem
                      key={fran.internalId}
                      value={String(fran.internalId)}
                      label={fran.name}
                    >
                      {fran.name}
                    </SearchableSelectItem>
                  ))}
                </SearchableSelect>
              </div>

              {/* Generated Yes Link (Email Button: Register Planned Time Off) */}
              <div className="rounded-xl border-2 border-sky-300 bg-sky-50/70 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <CalendarOff className="h-4 w-4 text-[#095c7b]" />
                    <span className="text-xs font-bold text-sky-950">
                      Leave Register Link (Email &ldquo;Yes&rdquo; Button)
                    </span>
                    <Badge className="bg-[#095c7b] text-white text-[10px] px-1.5 py-0 h-4">
                      Main Link
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {generatedLeaveLink && (
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-sky-900 hover:text-sky-950 hover:bg-sky-100 cursor-pointer gap-1"
                      >
                        <a href={generatedLeaveLink} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="h-3 w-3" />
                          Test Link
                        </a>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={!linkTargetFranId || isGeneratingOrSendingLink}
                      onClick={async () => {
                        if (generatedLeaveLink) {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            await navigator.clipboard.writeText(generatedLeaveLink);
                            toast({
                              title: 'Copied to Clipboard!',
                              description: 'Leave register link (email "Yes" button) copied.',
                            });
                          }
                        } else {
                          await handleGenerateLinkForFranchiseeId(linkTargetFranId, true);
                        }
                      }}
                      className="h-7 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-bold cursor-pointer gap-1"
                    >
                      <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
                      Copy Link
                    </Button>
                  </div>
                </div>
                <Input
                  readOnly
                  placeholder={isGeneratingOrSendingLink ? 'Generating link...' : 'Select a franchisee territory to generate link...'}
                  value={generatedLeaveLink}
                  className="bg-white text-xs font-mono h-8"
                />
                <p className="text-[11px] text-sky-800 leading-snug">
                  When opened, the franchisee or driver is automatically authenticated for their territory to register leave dates and relief drivers.
                </p>
              </div>

              {/* Generated No Link (Email Button: Working as Normal) */}
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    <span className="text-xs font-bold text-emerald-950">
                      &ldquo;Working as Normal&rdquo; Link (Email &ldquo;No&rdquo; Button)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {generatedNoLeaveLink && (
                      <Button
                        asChild
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-emerald-900 hover:text-emerald-950 hover:bg-emerald-100 cursor-pointer gap-1"
                      >
                        <a href={generatedNoLeaveLink} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="h-3 w-3" />
                          Test Link
                        </a>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!linkTargetFranId || isGeneratingOrSendingLink}
                      onClick={async () => {
                        if (generatedNoLeaveLink) {
                          if (typeof navigator !== 'undefined' && navigator.clipboard) {
                            await navigator.clipboard.writeText(generatedNoLeaveLink);
                            toast({
                              title: 'Copied to Clipboard!',
                              description: '"Working as Normal" link (email "No" button) copied.',
                            });
                          }
                        } else {
                          await handleGenerateLinkForFranchiseeId(linkTargetFranId, false);
                        }
                      }}
                      className="h-7 text-xs bg-white border-emerald-300 text-emerald-900 font-semibold hover:bg-emerald-100 cursor-pointer gap-1"
                    >
                      <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
                      Copy Link
                    </Button>
                  </div>
                </div>
                <Input
                  readOnly
                  placeholder={isGeneratingOrSendingLink ? 'Generating link...' : 'Select a franchisee territory to generate link...'}
                  value={generatedNoLeaveLink}
                  className="bg-white text-xs font-mono h-8"
                />
                <p className="text-[11px] text-emerald-800 leading-snug">
                  Opens directly to the &ldquo;Not Taking Leave / Working as Normal&rdquo; confirmation modal for this territory.
                </p>
              </div>

              <div className="space-y-1.5 pt-1">
                <Label
                  htmlFor="modal-link-email"
                  className="text-xs font-semibold text-slate-800"
                >
                  Optional: Dispatch Branded Email to Franchisee
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="modal-link-email"
                    type="email"
                    placeholder="e.g. franchisee@mailplus.com.au"
                    value={linkRecipientEmail}
                    onChange={(e) => setLinkRecipientEmail(e.target.value)}
                    className="bg-white h-9 text-xs"
                  />
                  <Button
                    type="button"
                    disabled={
                      isGeneratingOrSendingLink ||
                      !linkTargetFranId ||
                      !linkRecipientEmail.trim()
                    }
                    onClick={() => handleGenerateOrSendFranchiseeLink(true)}
                    className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold shrink-0 cursor-pointer h-9 px-3 gap-1"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    Send Email
                  </Button>
                </div>
                <p className="text-[11px] text-slate-500">
                  Emails the branded invitation with both buttons directly to this address.
                </p>
              </div>
            </div>

            <DialogFooter className="flex flex-col sm:flex-row justify-between gap-2 border-t border-slate-100 pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIsLinkDialogOpen(false)}
                className="text-xs cursor-pointer text-slate-600"
              >
                Close
              </Button>
              <Button
                type="button"
                disabled={isGeneratingOrSendingLink || !linkTargetFranId}
                onClick={() => handleGenerateLinkForFranchiseeId(linkTargetFranId, true)}
                className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold cursor-pointer gap-1.5"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Main Leave Register Link
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Admin / Operations Modal: Leave Cycle & Reset Manager */}
        <Dialog open={isCycleManagerOpen} onOpenChange={setIsCycleManagerOpen}>
          <DialogContent className="max-w-xl bg-white max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                  <CalendarRange className="h-5 w-5" aria-hidden="true" />
                </div>
                <DialogTitle className="text-lg font-bold text-slate-900">
                  Leave Cycle &amp; Reset Manager
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs text-slate-600">
                Manage operational leave periods (like Christmas / New Year shutdowns) and reset &ldquo;Working as Normal&rdquo; declarations for new cycles.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-6 py-2 text-sm">
              {/* Active Cycle Summary Card */}
              {activeCycle && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 block">
                        Active Operational Period
                      </span>
                      <h3 className="text-base font-extrabold text-slate-900 mt-0.5">
                        {activeCycle.name}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Dates: <strong>{formatAusDateDisplay(activeCycle.startDate)} – {formatAusDateDisplay(activeCycle.endDate)}</strong>
                        {activeCycle.validUntil && (
                          <> • Auto-expires: <strong>{formatAusDateDisplay(activeCycle.validUntil.slice(0, 10))}</strong></>
                        )}
                      </p>
                    </div>
                    <Badge className="bg-emerald-700 text-white text-xs">
                      ACTIVE NOW
                    </Badge>
                  </div>

                  <div className="pt-3 border-t border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-slate-700">
                      <span className="font-bold text-emerald-900">{kpiMetrics.currentCycleNoLeaveCount}</span> territory declaration(s) currently marked as working normal.
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isResettingCycle}
                      onClick={() => handleResetCycle(activeCycle.id)}
                      className="h-8 text-xs font-semibold bg-white border-amber-300 text-amber-900 hover:bg-amber-50 cursor-pointer shadow-2xs gap-1.5 shrink-0"
                    >
                      {isResettingCycle ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Resetting...
                        </>
                      ) : (
                        <>
                          <RotateCcw className="h-3.5 w-3.5 text-amber-700" />
                          Archive &amp; Reset Current Declarations
                        </>
                      )}
                    </Button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Resetting archives current declarations so franchisees start with a clean slate when the next leave notice is sent out.
                  </p>
                </div>
              )}

              {/* Create New / Next Leave Cycle Form */}
              <div className="rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="flex items-center gap-2">
                  <Plus className="h-4 w-4 text-[#095c7b]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Create / Schedule Next Leave Period
                  </h4>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cycle-name" className="text-xs font-semibold text-slate-800">
                      Cycle / Period Name <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="cycle-name"
                      placeholder="e.g. Christmas & New Year Break 2027–2028 or Easter Break 2027"
                      value={newCycleName}
                      onChange={(e) => setNewCycleName(e.target.value)}
                      className="bg-white h-9 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="cycle-start" className="text-xs font-semibold text-slate-800">
                        Coverage Start Date
                      </Label>
                      <Input
                        id="cycle-start"
                        type="date"
                        value={newCycleStartDate}
                        onChange={(e) => setNewCycleStartDate(e.target.value)}
                        className="bg-white h-9 text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cycle-end" className="text-xs font-semibold text-slate-800">
                        Coverage End Date
                      </Label>
                      <Input
                        id="cycle-end"
                        type="date"
                        value={newCycleEndDate}
                        onChange={(e) => {
                          setNewCycleEndDate(e.target.value);
                          if (!newCycleValidUntil && e.target.value) {
                            const endD = new Date(e.target.value);
                            endD.setDate(endD.getDate() + 5);
                            setNewCycleValidUntil(endD.toISOString().slice(0, 10));
                          }
                        }}
                        className="bg-white h-9 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="cycle-valid-until" className="text-xs font-semibold text-slate-800">
                        Auto-Expiry Date (When &ldquo;No&rdquo; Resets)
                      </Label>
                      <Input
                        id="cycle-valid-until"
                        type="date"
                        value={newCycleValidUntil}
                        onChange={(e) => setNewCycleValidUntil(e.target.value)}
                        className="bg-white h-9 text-xs"
                      />
                      <p className="text-[10px] text-slate-500">
                        Declarations will automatically expire and reset after this date.
                      </p>
                    </div>
                    <div className="flex items-center space-x-2 pt-6">
                      <Checkbox
                        id="cycle-is-annual"
                        checked={newCycleIsAnnual}
                        onCheckedChange={(c) => setNewCycleIsAnnual(Boolean(c))}
                      />
                      <Label htmlFor="cycle-is-annual" className="text-xs font-medium text-slate-700 cursor-pointer">
                        Annual Holiday Period
                      </Label>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cycle-desc" className="text-xs font-semibold text-slate-800">
                      Operational Description (Optional)
                    </Label>
                    <Input
                      id="cycle-desc"
                      placeholder="e.g. Annual network holiday shutdown and relief driver coverage"
                      value={newCycleDescription}
                      onChange={(e) => setNewCycleDescription(e.target.value)}
                      className="bg-white h-9 text-xs"
                    />
                  </div>

                  <div className="pt-2 flex justify-end">
                    <Button
                      type="button"
                      disabled={isSavingCycle || !newCycleName.trim()}
                      onClick={handleSaveCycle}
                      className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold cursor-pointer"
                    >
                      {isSavingCycle ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                          Saving Period...
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5 mr-1.5" />
                          Save &amp; Activate Leave Cycle
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>

              {/* Historical Cycles List */}
              {cycles.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    All Defined Cycles ({cycles.length})
                  </h4>
                  <div className="space-y-2">
                    {cycles.map((c) => (
                      <div
                        key={c.id}
                        className={cn(
                          'p-3 rounded-lg border text-xs flex items-center justify-between gap-3',
                          c.isActive
                            ? 'border-emerald-300 bg-emerald-50/50'
                            : 'border-slate-200 bg-slate-50'
                        )}
                      >
                        <div>
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            {c.name}
                            {c.isActive && (
                              <Badge className="bg-emerald-600 text-white text-[10px]">
                                Active
                              </Badge>
                            )}
                          </div>
                          <p className="text-slate-600 mt-0.5">
                            {formatAusDateDisplay(c.startDate)} – {formatAusDateDisplay(c.endDate)}
                            {c.validUntil && ` • Auto-expires ${formatAusDateDisplay(c.validUntil.slice(0, 10))}`}
                          </p>
                        </div>
                        {!c.isActive && isInternalStaff && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              const headers = await buildHeaders();
                              await fetch('/api/franchisee-leave', {
                                method: 'POST',
                                headers,
                                body: JSON.stringify({
                                  action: 'save_cycle',
                                  ...c,
                                  isActive: true,
                                }),
                              });
                              await loadLeaveData(true);
                            }}
                            className="h-7 text-xs text-[#095c7b] hover:bg-white cursor-pointer"
                          >
                            Set as Active
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsCycleManagerOpen(false)}
                className="text-xs font-semibold cursor-pointer"
              >
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* MODAL: PUBLIC HOLIDAY SUBMIT WARNING & ADDITIONAL LEAVE QUESTION */}
        <Dialog
          open={isPublicHolidayWarningModalOpen}
          onOpenChange={(open) => {
            if (!submitting) setIsPublicHolidayWarningModalOpen(open);
          }}
        >
          <DialogContent className="max-w-lg bg-white p-6 rounded-2xl shadow-xl">
            <DialogHeader className="space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                  <AlertTriangle className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-bold text-slate-900">
                    Public Holiday Leave Warning
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-600">
                    {formFranchiseeName || 'Franchise'} • Territory State:{' '}
                    <strong className="text-slate-900">{publicHolidayEval.state}</strong>
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4 py-2 text-sm">
              {/* Warning Callout */}
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50/90 p-4 space-y-2">
                <h4 className="font-bold text-amber-950 text-sm leading-snug">
                  These dates are public holidays. Are you taking additional leave?
                </h4>
                <p className="text-xs text-amber-900 leading-relaxed">
                  The selected period (
                  <strong>
                    {formatAusDateDisplay(startDate)} – {formatAusDateDisplay(endDate)}
                  </strong>
                  ) only contains official public holidays in <strong>{publicHolidayEval.state}</strong>:
                </p>
                <ul className="text-xs font-semibold text-amber-950 list-disc list-inside space-y-0.5 pl-1">
                  {publicHolidayEval.publicHolidayNames.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-amber-800 pt-1 leading-snug">
                  MailPlus network operations already observe these official holidays.
                </p>
              </div>

              {/* Question & Choices */}
              <div className="space-y-3">
                <Label className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Are you taking additional leave? <span className="text-red-600">*</span>
                </Label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setAdditionalLeaveChoice('Yes')}
                    className={`flex flex-col items-start p-3.5 rounded-xl border-2 text-left transition-all ${additionalLeaveChoice === 'Yes'
                      ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-sm ring-1 ring-[#095c7b]'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-bold text-xs text-slate-900">
                        Yes, Taking Additional Leave
                      </span>
                      <span
                        className={`h-4 w-4 rounded-full border flex items-center justify-center ${additionalLeaveChoice === 'Yes'
                          ? 'border-[#095c7b] bg-[#095c7b] text-white'
                          : 'border-slate-300 bg-white'
                          }`}
                      >
                        {additionalLeaveChoice === 'Yes' && (
                          <Check className="h-3 w-3 stroke-[3]" />
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                      I am taking extra personal or run leave adjacent to or beyond these public holidays.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAdditionalLeaveChoice('No')}
                    className={`flex flex-col items-start p-3.5 rounded-xl border-2 text-left transition-all ${additionalLeaveChoice === 'No'
                      ? 'border-[#095c7b] bg-[#095c7b]/5 shadow-sm ring-1 ring-[#095c7b]'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-bold text-xs text-slate-900">
                        No, Public Holidays Only
                      </span>
                      <span
                        className={`h-4 w-4 rounded-full border flex items-center justify-center ${additionalLeaveChoice === 'No'
                          ? 'border-[#095c7b] bg-[#095c7b] text-white'
                          : 'border-slate-300 bg-white'
                          }`}
                      >
                        {additionalLeaveChoice === 'No' && (
                          <Check className="h-3 w-3 stroke-[3]" />
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                      Only taking official public holidays off. Working as normal on all scheduled run days.
                    </p>
                  </button>
                </div>

                {/* Optional notes if user selected Yes */}
                {additionalLeaveChoice === 'Yes' && (
                  <div className="space-y-1.5 pt-1 animate-in fade-in duration-150">
                    <Label
                      htmlFor="additional-leave-notes"
                      className="text-xs font-semibold text-slate-700"
                    >
                      Additional Leave Details (Optional)
                    </Label>
                    <Textarea
                      id="additional-leave-notes"
                      rows={2}
                      placeholder="e.g. Taking extra days off before the public holiday / run covered by relief driver"
                      value={additionalLeaveNotesInput}
                      onChange={(e) => setAdditionalLeaveNotesInput(e.target.value)}
                      className="text-xs bg-white"
                    />
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="flex-col sm:flex-row gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsPublicHolidayWarningModalOpen(false)}
                disabled={submitting}
                className="w-full sm:w-auto text-xs"
              >
                Adjust Dates
              </Button>
              <Button
                type="button"
                disabled={submitting || !additionalLeaveChoice}
                onClick={() => {
                  if (!additionalLeaveChoice) return;
                  executeSubmitLeave({
                    isTakingAdditionalLeave: additionalLeaveChoice === 'Yes',
                    additionalLeaveNotes: additionalLeaveNotesInput.trim(),
                    publicHolidayWarningAnswer: additionalLeaveChoice,
                  });
                }}
                className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#095c7b]/90 text-white font-bold text-xs"
              >
                {submitting ? 'Saving Leave...' : 'Confirm & Register Time Off'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* MODAL: DUPLICATE / OVERLAPPING LEAVE SUBMISSION WARNING */}
        <Dialog
          open={isDuplicateWarningModalOpen}
          onOpenChange={(open) => {
            if (!submitting) setIsDuplicateWarningModalOpen(open);
          }}
        >
          <DialogContent className="max-w-lg bg-white p-6 rounded-2xl shadow-xl">
            <DialogHeader className="space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <AlertTriangle className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <DialogTitle className="text-lg font-bold text-slate-900">
                    Leave Already Submitted for These Dates
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-600">
                    {formFranchiseeName || activeFranName || 'Franchise'} • Overlapping Leave Detected
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4 py-2 text-sm">
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50/90 p-4 space-y-2.5">
                <h4 className="font-bold text-amber-950 text-sm leading-snug">
                  {serverConflictData?.message ||
                    `An active leave registration is already on record for ${activeFranName || formFranchiseeName} during this period.`}
                </h4>
                <div className="rounded-lg border border-amber-200 bg-white/90 p-3 space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="font-bold block text-slate-500 text-[11px] uppercase tracking-wider">
                        Dates on Record
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatAusDateDisplay(
                          serverConflictData?.existingEntry?.startDate ||
                          overlappingLeaveEval.primaryConflict?.startDate ||
                          ''
                        )}{' '}
                        &ndash;{' '}
                        {formatAusDateDisplay(
                          serverConflictData?.existingEntry?.endDate ||
                          overlappingLeaveEval.primaryConflict?.endDate ||
                          ''
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="font-bold block text-slate-500 text-[11px] uppercase tracking-wider">
                        Operator(s) on Leave
                      </span>
                      <span className="font-semibold text-slate-900">
                        {(
                          serverConflictData?.existingEntry?.operatorsOnLeave ||
                          overlappingLeaveEval.primaryConflict?.operatorsOnLeave ||
                          []
                        )
                          .map((o) => o.operatorName)
                          .join(', ') || 'Franchisee Owner / Driver'}
                      </span>
                    </div>
                  </div>
                  <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">
                      Relief Coverage:
                    </span>
                    <span className="font-semibold text-slate-800">
                      {(serverConflictData?.existingEntry || overlappingLeaveEval.primaryConflict)?.hasOperatorCovering
                        ? 'Relief Driver Covered'
                        : 'No Coverage Plan'}
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                To avoid creating duplicate registrations for the same dates, you can{' '}
                <strong>edit your existing leave registration</strong> to update dates or operators. Or, if this is a separate shift or operator, you may confirm and submit as an additional leave record.
              </p>
            </div>

            <DialogFooter className="flex-col sm:flex-row gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsDuplicateWarningModalOpen(false);
                  setWizardStep(1);
                }}
                disabled={submitting}
                className="w-full sm:w-auto text-xs"
              >
                Cancel &amp; Change Dates
              </Button>
              <Button
                type="button"
                onClick={() => {
                  const conflict =
                    serverConflictData?.existingEntry || overlappingLeaveEval.primaryConflict;
                  setIsDuplicateWarningModalOpen(false);
                  if (conflict) {
                    handleStartEdit(conflict);
                  }
                }}
                disabled={submitting}
                className="w-full sm:w-auto bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs"
              >
                <Edit3 className="h-3.5 w-3.5 mr-1.5" />
                Edit Existing Leave Instead
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={async () => {
                  setIsDuplicateWarningModalOpen(false);
                  setDismissedOverlapWarning(true);
                  await executeSubmitLeave(undefined, { allowOverlap: true });
                }}
                className="w-full sm:w-auto bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-xs"
              >
                Submit as Additional Leave
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Permanent Delete Confirmation Dialog (Admins Only) */}
        <AlertDialog
          open={Boolean(deletingEntry)}
          onOpenChange={(open) => {
            if (!open && !isDeletingEntry) {
              setDeletingEntry(null);
            }
          }}
        >
          <AlertDialogContent className="bg-white max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2 text-rose-700 text-base font-bold">
                <AlertTriangle className="h-5 w-5 text-rose-600 flex-shrink-0" aria-hidden="true" />
                Permanently Delete Leave Registration?
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="text-xs text-slate-600 space-y-3 pt-2">
                  <p>
                    Are you sure you want to permanently delete the leave registration for{' '}
                    <strong className="text-slate-900 font-semibold">{deletingEntry?.franchiseeName}</strong>?
                  </p>
                  {deletingEntry && (
                    <div className="p-3 rounded-lg bg-rose-50/70 border border-rose-200 text-slate-800 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-rose-900">Period:</span>
                        <span className="font-bold text-slate-900">
                          {formatAusDateDisplay(deletingEntry.startDate)} &ndash;{' '}
                          {formatAusDateDisplay(deletingEntry.endDate)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-rose-900">Status:</span>
                        <Badge className="text-[10px] bg-slate-800 text-white">
                          {deletingEntry.status}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-rose-900">Submitted By:</span>
                        <span>{deletingEntry.submittedByName}</span>
                      </div>
                    </div>
                  )}
                  <p className="text-slate-500 font-medium">
                    This record will be completely removed from the database and will no longer appear on rosters, reports, or the leave calendar. This action cannot be undone.
                  </p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="flex-col sm:flex-row gap-2 pt-2">
              <AlertDialogCancel
                disabled={isDeletingEntry}
                onClick={() => setDeletingEntry(null)}
                className="w-full sm:w-auto text-xs font-semibold cursor-pointer"
              >
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={isDeletingEntry}
                onClick={(e) => {
                  e.preventDefault();
                  if (deletingEntry) {
                    handleDeleteLeaveEntry(deletingEntry);
                  }
                }}
                className="w-full sm:w-auto bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs gap-1.5 cursor-pointer"
              >
                {isDeletingEntry ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
                    Deleting Record...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                    Confirm Permanent Delete
                  </>
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>
  );
}
