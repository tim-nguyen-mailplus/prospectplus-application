'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { useToast } from '@/hooks/use-toast';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import {
  CalendarOff,
  CalendarRange,
  CheckCircle2,
  AlertTriangle,
  Users,
  UserCheck,
  Phone,
  Mail,
  BellRing,
  Search,
  RefreshCw,
  FileText,
  SlidersHorizontal,
  ExternalLink,
  Share2,
  Eye,
  Edit3,
  Trash2,
  XCircle,
  Check,
  FilterX,
  Download,
  CalendarCheck,
  ShieldCheck,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Table as TableIcon,
  Calendar as CalendarIcon,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Plus,
  Loader2,
  Info,
  Clock,
} from 'lucide-react';
import {
  FranchiseeLeaveEntry,
  FranchiseeNoLeaveRecord,
  FranchiseeLeaveCycle,
  CoverageShiftScope,
  CoveringOperatorDetail,
  normalizeOperatorsOnLeave,
  formatAusDateDisplay,
  getLeaveCycleActionedKeys,
  isFranchiseeUnactionedForCycle,
} from '@/lib/franchisee-leave-types';
import {
  AustralianState,
  getAustralianPublicHolidays,
  HolidayDetail,
  normalizeState,
} from '@/lib/australian-state-holidays';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  SearchableSelect,
  SearchableSelectItem,
} from '@/components/ui/searchable-select';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FullScreenLoader } from '@/components/ui/loader';
import { AccessDenied } from '@/components/access-denied';
import { cn } from '@/lib/utils';
import { getAllFranchisees } from '@/services/firebase';
import type { Franchisee } from '@/lib/types';

type ViewMode = 'table' | 'timeline';
type TriageFilter = 'ALL' | 'GAPS' | 'COVERED' | 'WORKING_NORMAL' | 'NOT_INFORMED' | 'UNACTIONED';

export default function FranchiseeLeaveCoverageClient() {
  const { user, userProfile, isSuperAdmin, isImpersonating, loading: authLoading } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const exportAccess = useExportAccess('franchisee_operations_directory', 'Leave Coverage');

  // Core Data States
  const [entries, setEntries] = useState<FranchiseeLeaveEntry[]>([]);
  const [noLeaveRecords, setNoLeaveRecords] = useState<FranchiseeNoLeaveRecord[]>([]);
  const [allFranchisees, setAllFranchisees] = useState<Franchisee[]>([]);
  const [cycles, setCycles] = useState<FranchiseeLeaveCycle[]>([]);
  const [activeCycle, setActiveCycle] = useState<FranchiseeLeaveCycle | null>(null);
  const [isInternalStaff, setIsInternalStaff] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // View & Filter States
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [triageFilter, setTriageFilter] = useState<TriageFilter>('ALL');
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<{
    searchQuery: string;
    stateFilter: string;
    cycleFilter: string;
    statusFilter: string;
  }>({
    searchQuery: '',
    stateFilter: 'ALL',
    cycleFilter: 'ACTIVE',
    statusFilter: 'ALL',
  });

  // Timeline Navigation States
  const [timelineStartOffsetDays, setTimelineStartOffsetDays] = useState<number>(0);
  const [timelineWindowDays, setTimelineWindowDays] = useState<number>(21); // 3 weeks

  // Inspection Drawer & Modal States
  const [selectedEntry, setSelectedEntry] = useState<FranchiseeLeaveEntry | null>(null);
  const [selectedNoLeave, setSelectedNoLeave] = useState<FranchiseeNoLeaveRecord | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [markingInformedId, setMarkingInformedId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<FranchiseeLeaveEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Permissions calculation
  const effectiveRoleLower = useMemo(() => {
    return String(
      userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
    )
      .toLowerCase()
      .trim();
  }, [userProfile]);

  const isFranchiseeRole = useMemo(() => {
    if (effectiveRoleLower === 'franchisee') return true;
    if (isImpersonating) return false;
    if (isSuperAdmin || isInternalStaff) return false;
    return false;
  }, [effectiveRoleLower, isImpersonating, isSuperAdmin, isInternalStaff]);

  const isAdminOrSuperAdmin = useMemo(() => {
    if (isFranchiseeRole) return false;
    if (isSuperAdmin) return true;
    if (isInternalStaff) return true;
    if (!userProfile) return false;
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
      'marketing manager',
      'finance',
      'debt management',
    ];
    return adminRoles.some((r) => effectiveRoleLower === r || assigned.includes(r));
  }, [isFranchiseeRole, isSuperAdmin, isInternalStaff, userProfile, effectiveRoleLower]);

  // Franchisee identity resolution for role-based data isolation
  const activeFranchiseeId = useMemo(() => {
    const linked = Array.isArray(userProfile?.linkedFranchisees) ? userProfile.linkedFranchisees : [];
    return String(
      (userProfile as any)?.activeFranchiseeId ||
      userProfile?.franchiseeId ||
      userProfile?.franchiseeInternalId ||
      linked[0]?.franchiseeId ||
      ''
    ).trim();
  }, [userProfile]);

  const activeFranchiseeName = useMemo(() => {
    const linked = Array.isArray(userProfile?.linkedFranchisees) ? userProfile.linkedFranchisees : [];
    const matched = linked.find((f: any) => String(f.franchiseeId) === activeFranchiseeId);
    return String(
      matched?.franchiseeName ||
      userProfile?.franchisee ||
      (userProfile as any)?.franchiseeName ||
      ''
    ).trim();
  }, [userProfile, activeFranchiseeId]);

  const userFranchiseeNames = useMemo(() => {
    const names = new Set<string>();
    if (activeFranchiseeName) names.add(activeFranchiseeName.toLowerCase());
    if (userProfile?.franchisee) names.add(userProfile.franchisee.trim().toLowerCase());
    if (Array.isArray(userProfile?.linkedFranchisees)) {
      userProfile.linkedFranchisees.forEach((f: any) => {
        if (f.franchiseeName) names.add(String(f.franchiseeName).trim().toLowerCase());
        if (f.name) names.add(String(f.name).trim().toLowerCase());
      });
    }
    return names;
  }, [userProfile, activeFranchiseeName]);

  const userFranchiseeIds = useMemo(() => {
    const ids = new Set<string>();
    if (activeFranchiseeId) ids.add(activeFranchiseeId.toLowerCase());
    if (userProfile?.franchiseeId) ids.add(String(userProfile.franchiseeId).trim().toLowerCase());
    if (userProfile?.franchiseeInternalId) ids.add(String(userProfile.franchiseeInternalId).trim().toLowerCase());
    if (Array.isArray(userProfile?.linkedFranchisees)) {
      userProfile.linkedFranchisees.forEach((f: any) => {
        if (f.franchiseeId) ids.add(String(f.franchiseeId).trim().toLowerCase());
        if (f.id) ids.add(String(f.id).trim().toLowerCase());
      });
    }
    return ids;
  }, [userProfile, activeFranchiseeId]);

  const isTerritoryLinkedToUser = useCallback(
    (franchiseeId?: string, franchiseeName?: string) => {
      // Internal staff and super admins can see all territories
      if (!isFranchiseeRole) return true;
      if (franchiseeId && userFranchiseeIds.has(String(franchiseeId).trim().toLowerCase())) return true;
      if (franchiseeName && userFranchiseeNames.has(String(franchiseeName).trim().toLowerCase())) return true;
      return false;
    },
    [isFranchiseeRole, userFranchiseeIds, userFranchiseeNames]
  );

  const buildAuthHeaders = useCallback(async () => {
    const idToken = user ? await user.getIdToken() : '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
    }
    if (isImpersonating && userProfile?.uid) {
      headers['x-impersonate-uid'] = userProfile.uid;
    }
    return headers;
  }, [user, isImpersonating, userProfile?.uid]);

  // Load Leave Data from API
  const loadCoverageData = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        const headers = await buildAuthHeaders();

        const params = new URLSearchParams();
        if (isFranchiseeRole) {
          if (activeFranchiseeId) params.set('franchiseeId', activeFranchiseeId);
          if (activeFranchiseeName) params.set('franchiseeName', activeFranchiseeName);
        } else {
          params.set('franchiseeId', 'ALL');
        }
        const url = `/api/franchisee-leave${params.toString() ? `?${params.toString()}` : ''}`;

        const res = await fetch(url, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        const data = await res.json();

        if (res.ok && data.success) {
          const rawEntries = Array.isArray(data.entries) ? data.entries : [];
          const rawNoLeave = Array.isArray(data.noLeaveRecords) ? data.noLeaveRecords : [];

          // Double defense: filter strictly to linked franchisee territories if user has Franchisee role
          const safeEntries = isFranchiseeRole
            ? rawEntries.filter((e: FranchiseeLeaveEntry) => isTerritoryLinkedToUser(e.franchiseeId, e.franchiseeName))
            : rawEntries;
          const safeNoLeave = isFranchiseeRole
            ? rawNoLeave.filter((r: FranchiseeNoLeaveRecord) => isTerritoryLinkedToUser(r.franchiseeId, r.franchiseeName))
            : rawNoLeave;

          setEntries(safeEntries);
          setNoLeaveRecords(safeNoLeave);
          if (Array.isArray(data.cycles)) setCycles(data.cycles);
          if (data.activeCycle) setActiveCycle(data.activeCycle);
          setIsInternalStaff(isFranchiseeRole ? false : Boolean(data.isInternalStaff));
        } else {
          toast({
            title: 'Failed to load coverage data',
            description: data?.message || 'Could not retrieve leave entries.',
            variant: 'destructive',
          });
        }
      } catch (err: any) {
        console.error('Failed to load coverage data:', err);
        toast({
          title: 'Connection error',
          description: 'Could not connect to the leave register service.',
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildAuthHeaders, isFranchiseeRole, activeFranchiseeId, activeFranchiseeName, isTerritoryLinkedToUser, toast]
  );

  useEffect(() => {
    if (!authLoading) {
      loadCoverageData();
    }
  }, [authLoading, loadCoverageData]);

  // Load franchisee directory for internal staff so we can identify unactioned territories during Christmas cycle
  useEffect(() => {
    if (authLoading || isFranchiseeRole) return;
    getAllFranchisees()
      .then((list) => {
        setAllFranchisees(Array.isArray(list) ? list : []);
      })
      .catch((err) => console.error('Failed to load franchisees directory:', err));
  }, [authLoading, isFranchiseeRole]);

  // Synchronize initial timeline start date with active cycle if available
  useEffect(() => {
    if (activeCycle?.startDate) {
      const cycleStart = new Date(activeCycle.startDate);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      cycleStart.setHours(0, 0, 0, 0);
      const diffDays = Math.round((cycleStart.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      // Anchor 2 days before cycle start so context is visible
      setTimelineStartOffsetDays(Math.max(-5, diffDays - 2));
    }
  }, [activeCycle]);

  // Derived state resolution helper for territory
  const getTerritoryState = useCallback((franchiseeName?: string, stateExplicit?: string): AustralianState => {
    if (stateExplicit) return normalizeState(stateExplicit);
    const name = (franchiseeName || '').toUpperCase();
    if (name.includes('NSW') || name.includes('SYDNEY') || name.includes('NEWCASTLE') || name.includes('WOLLONGONG')) return 'NSW';
    if (name.includes('VIC') || name.includes('MELBOURNE') || name.includes('GEELONG') || name.includes('DANDENONG') || name.includes('HALLAM')) return 'VIC';
    if (name.includes('QLD') || name.includes('BRISBANE') || name.includes('GOLD COAST') || name.includes('SUNSHINE')) return 'QLD';
    if (name.includes('WA') || name.includes('PERTH') || name.includes('FREMANTLE')) return 'WA';
    if (name.includes('SA') || name.includes('ADELAIDE')) return 'SA';
    if (name.includes('TAS') || name.includes('HOBART') || name.includes('LAUNCESTON')) return 'TAS';
    if (name.includes('ACT') || name.includes('CANBERRA')) return 'ACT';
    if (name.includes('NT') || name.includes('DARWIN')) return 'NT';
    return 'NSW';
  }, []);

  // Filtered records
  const filteredEntries = useMemo(() => {
    return entries.filter((entry) => {
      // 0. Franchisee Role Scoping: Strictly isolate to linked franchisee territories
      if (!isTerritoryLinkedToUser(entry.franchiseeId, entry.franchiseeName)) {
        return false;
      }

      // 1. Search Query
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchesName = (entry.franchiseeName || '').toLowerCase().includes(q);
        const matchesDriver = (entry.submittedByName || '').toLowerCase().includes(q);
        const matchesNotes = (entry.noCoveragePlan || entry.handoverNotes || '').toLowerCase().includes(q);
        const matchesRelief = (entry.coveringOperators || []).some((co) =>
          (co.name || '').toLowerCase().includes(q) || (co.phone || '').includes(q)
        );
        const matchesOps = (entry.operatorsOnLeave || []).some((op) =>
          (op.operatorName || '').toLowerCase().includes(q) || (op.reliefDriverName || '').toLowerCase().includes(q)
        );
        if (!matchesName && !matchesDriver && !matchesNotes && !matchesRelief && !matchesOps) {
          return false;
        }
      }

      // 2. State Filter
      if (appliedFilters.stateFilter !== 'ALL') {
        const entryState = getTerritoryState(entry.franchiseeName, entry.franchiseeState);
        if (entryState !== appliedFilters.stateFilter) return false;
      }

      // 3. Status Filter
      if (appliedFilters.statusFilter !== 'ALL' && entry.status !== appliedFilters.statusFilter) {
        return false;
      }

      // 4. Cycle Filter
      if (appliedFilters.cycleFilter === 'ACTIVE' && activeCycle) {
        // Overlaps with active cycle
        const entryStart = entry.startDate;
        const entryEnd = entry.endDate;
        if (entryEnd < activeCycle.startDate || entryStart > activeCycle.endDate) {
          return false;
        }
      }

      // 5. Triage Quick Filter
      const entryOps = normalizeOperatorsOnLeave(
        entry.operatorsOnLeave,
        entry.coveringOperators,
        entry.franchiseeName,
        entry.hasOperatorCovering,
        entry.noCoveragePlan
      );
      const isUncovered = entryOps.length === 0 || entryOps.some((o) => !o.hasReliefDriver);

      if (triageFilter === 'GAPS') {
        if (!isUncovered || entry.status === 'Cancelled') return false;
      } else if (triageFilter === 'COVERED') {
        if (isUncovered || entry.status === 'Cancelled') return false;
      } else if (triageFilter === 'NOT_INFORMED') {
        if (entry.customersInformed || entry.status === 'Cancelled') return false;
      } else if (triageFilter === 'WORKING_NORMAL') {
        return false;
      }

      return true;
    });
  }, [entries, appliedFilters, triageFilter, activeCycle, getTerritoryState]);

  // Filtered No-Leave Records
  const filteredNoLeave = useMemo(() => {
    return noLeaveRecords.filter((rec) => {
      // 0. Franchisee Role Scoping: Strictly isolate to linked franchisee territories
      if (!isTerritoryLinkedToUser(rec.franchiseeId, rec.franchiseeName)) {
        return false;
      }

      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchesName = (rec.franchiseeName || '').toLowerCase().includes(q);
        const matchesBy = (rec.confirmedByName || '').toLowerCase().includes(q);
        const matchesNotes = (rec.notes || '').toLowerCase().includes(q);
        if (!matchesName && !matchesBy && !matchesNotes) return false;
      }
      if (appliedFilters.stateFilter !== 'ALL') {
        const recState = getTerritoryState(rec.franchiseeName);
        if (recState !== appliedFilters.stateFilter) return false;
      }
      return true;
    });
  }, [noLeaveRecords, appliedFilters.searchQuery, appliedFilters.stateFilter, getTerritoryState]);

  // Detect whether we are currently scoped to the Christmas / Annual Holiday cycle
  const isChristmasCycleActive = useMemo(() => {
    if (!activeCycle || appliedFilters.cycleFilter !== 'ACTIVE') return false;
    const idLower = (activeCycle.id || '').toLowerCase();
    const nameLower = (activeCycle.name || '').toLowerCase();
    return Boolean(
      activeCycle.isAnnualHoliday ||
      idLower.startsWith('xmas_') ||
      nameLower.includes('christmas')
    );
  }, [activeCycle, appliedFilters.cycleFilter]);

  // Reset triageFilter if user switches away from Christmas cycle while on UNACTIONED
  useEffect(() => {
    if ((!isChristmasCycleActive || isFranchiseeRole) && triageFilter === 'UNACTIONED') {
      setTriageFilter('ALL');
    }
  }, [isChristmasCycleActive, isFranchiseeRole, triageFilter]);

  // Franchisees who have neither logged leave overlapping activeCycle nor declared Working As Normal for activeCycle
  const unactionedFranchisees = useMemo(() => {
    if (isFranchiseeRole || !isChristmasCycleActive || !activeCycle || allFranchisees.length === 0) {
      return [] as Franchisee[];
    }

    const actionedKeys = getLeaveCycleActionedKeys(entries, noLeaveRecords, activeCycle);

    return allFranchisees
      .filter((fran) => isFranchiseeUnactionedForCycle(fran, actionedKeys))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }));
  }, [isFranchiseeRole, isChristmasCycleActive, activeCycle, allFranchisees, entries, noLeaveRecords]);

  // Search & State filtered unactioned franchisees
  const filteredUnactionedFranchisees = useMemo(() => {
    return unactionedFranchisees.filter((fran) => {
      if (appliedFilters.searchQuery.trim()) {
        const q = appliedFilters.searchQuery.toLowerCase().trim();
        const matchesName = (fran.name || '').toLowerCase().includes(q);
        const matchesId = (fran.internalId || fran.id || '').toLowerCase().includes(q);
        const matchesContact = (fran.mainContact || '').toLowerCase().includes(q);
        const matchesEmail = (fran.email || '').toLowerCase().includes(q);
        const matchesMobile = (fran.mobile || '').toLowerCase().includes(q);
        if (!matchesName && !matchesId && !matchesContact && !matchesEmail && !matchesMobile) {
          return false;
        }
      }
      if (appliedFilters.stateFilter !== 'ALL') {
        const franState = getTerritoryState(fran.name, (fran as any).state);
        if (franState !== appliedFilters.stateFilter) return false;
      }
      return true;
    });
  }, [unactionedFranchisees, appliedFilters.searchQuery, appliedFilters.stateFilter, getTerritoryState]);

  const handleExportUnactionedCsv = useCallback(() => {
    const grant = exportAccess.getApprovedGrant('Unactioned Leave Coverage CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Unactioned Leave Coverage CSV', `${filteredUnactionedFranchisees.length} franchisees`);
      return;
    }
    const headers = ['Territory', 'State', 'Franchisee ID', 'Main Contact', 'Email', 'Mobile', 'Cycle'];
    const escapeCell = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const rows = filteredUnactionedFranchisees.map((f) => [
      escapeCell(f.name || ''),
      escapeCell(getTerritoryState(f.name, (f as any).state)),
      escapeCell(f.internalId || f.id || ''),
      escapeCell(f.mainContact || ''),
      escapeCell(f.email || ''),
      escapeCell(f.mobile || ''),
      escapeCell(activeCycle?.name || 'Christmas Cycle'),
    ].join(','));

    const csvContent = [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `MailPlus_Unactioned_Christmas_Leave_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Unactioned list exported',
      description: `Downloaded ${filteredUnactionedFranchisees.length} unactioned franchisees as CSV.`,
    });
  }, [filteredUnactionedFranchisees, getTerritoryState, activeCycle, toast]);

  // Executive Telemetry Metrics
  const telemetry = useMemo(() => {
    const relevantEntries = isFranchiseeRole
      ? entries.filter((e) => isTerritoryLinkedToUser(e.franchiseeId, e.franchiseeName))
      : entries;
    const relevantNoLeave = isFranchiseeRole
      ? noLeaveRecords.filter((r) => isTerritoryLinkedToUser(r.franchiseeId, r.franchiseeName))
      : noLeaveRecords;

    const totalLeaves = relevantEntries.filter((e) => e.status !== 'Cancelled').length;
    const activeNow = relevantEntries.filter((e) => e.status === 'Active').length;

    // Critical gaps: registered leave with at least one operator without a relief driver
    const criticalGaps = relevantEntries.filter((e) => {
      if (e.status === 'Cancelled') return false;
      const ops = normalizeOperatorsOnLeave(
        e.operatorsOnLeave,
        e.coveringOperators,
        e.franchiseeName,
        e.hasOperatorCovering,
        e.noCoveragePlan
      );
      return ops.some((o) => !o.hasReliefDriver);
    }).length;

    const customersPending = relevantEntries.filter(
      (e) => !e.customersInformed && e.status !== 'Cancelled'
    ).length;

    const totalWorkingNormal = relevantNoLeave.filter((r) => r.status === 'active').length;

    // Total declared territories
    const totalDeclared = totalLeaves + totalWorkingNormal;
    const totalCoveredLeaves = totalLeaves - criticalGaps;
    const coverageHealthRate = totalDeclared > 0
      ? Math.round(((totalCoveredLeaves + totalWorkingNormal) / totalDeclared) * 100)
      : 100;

    return {
      totalLeaves,
      activeNow,
      criticalGaps,
      customersPending,
      totalWorkingNormal,
      totalDeclared,
      coverageHealthRate,
    };
  }, [entries, noLeaveRecords, isFranchiseeRole, isTerritoryLinkedToUser]);

  // Handlers for Quick Actions
  const handleQuickMarkInformed = async (entry: FranchiseeLeaveEntry) => {
    setMarkingInformedId(entry.id);
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch('/api/franchisee-leave', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'mark_customers_informed',
          entryId: entry.id,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({
          title: 'Customers Marked Informed',
          description: `Customer status updated for ${entry.franchiseeName || 'leave entry'}.`,
        });
        setEntries((prev) =>
          prev.map((e) =>
            e.id === entry.id ? { ...e, customersInformed: true } : e
          )
        );
        if (selectedEntry?.id === entry.id) {
          setSelectedEntry((prev) => (prev ? { ...prev, customersInformed: true } : null));
        }
      } else {
        toast({
          title: 'Update failed',
          description: data?.message || 'Could not update customer notification status.',
          variant: 'destructive',
        });
      }
    } catch (err: any) {
      toast({
        title: 'Error updating status',
        description: err?.message || 'Network request failed.',
        variant: 'destructive',
      });
    } finally {
      setMarkingInformedId(null);
    }
  };

  const handleCancelLeave = async (entry: FranchiseeLeaveEntry) => {
    if (!confirm(`Are you sure you want to cancel the leave registration for ${entry.franchiseeName || 'this territory'}?`)) {
      return;
    }
    setCancellingId(entry.id);
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch(`/api/franchisee-leave?id=${encodeURIComponent(entry.id)}`, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({
          title: 'Leave Cancelled',
          description: `Leave for ${entry.franchiseeName} has been cancelled.`,
        });
        setEntries((prev) =>
          prev.map((e) => (e.id === entry.id ? { ...e, status: 'Cancelled' } : e))
        );
        if (selectedEntry?.id === entry.id) {
          setSelectedEntry((prev) => (prev ? { ...prev, status: 'Cancelled' } : null));
        }
      } else {
        toast({
          title: 'Cancellation failed',
          description: data?.message || 'Could not cancel leave record.',
          variant: 'destructive',
        });
      }
    } catch (err: any) {
      toast({
        title: 'Cancellation error',
        description: err?.message || 'Network error.',
        variant: 'destructive',
      });
    } finally {
      setCancellingId(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deletingEntry) return;
    setIsDeleting(true);
    try {
      const headers = await buildAuthHeaders();
      const res = await fetch(
        `/api/franchisee-leave?id=${encodeURIComponent(deletingEntry.id)}&permanent=true`,
        {
          method: 'DELETE',
          headers,
        }
      );
      const data = await res.json();
      if (res.ok && data.success) {
        toast({
          title: 'Record Permanently Deleted',
          description: 'Leave entry removed from database.',
        });
        setEntries((prev) => prev.filter((e) => e.id !== deletingEntry.id));
        if (selectedEntry?.id === deletingEntry.id) {
          setSelectedEntry(null);
          setIsDrawerOpen(false);
        }
      } else {
        toast({
          title: 'Delete failed',
          description: data?.message || 'Only administrators can delete records.',
          variant: 'destructive',
        });
      }
    } catch (err: any) {
      toast({
        title: 'Delete error',
        description: err?.message || 'Network error.',
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
      setDeletingEntry(null);
    }
  };

  // CSV Run-Sheet Export Handler
  const handleExportCsv = () => {
    if (filteredEntries.length === 0) {
      toast({
        title: 'No records to export',
        description: 'Current filters returned zero leave records.',
      });
      return;
    }
    const grant = exportAccess.getApprovedGrant('Leave Coverage Run-Sheet CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Leave Coverage Run-Sheet CSV', `${filteredEntries.length} records`);
      return;
    }

    const headers = [
      'Franchisee Territory',
      'State',
      'Start Date',
      'End Date',
      'Calendar Days',
      'Business Days',
      'Leave Type',
      'Status',
      'Has Relief Driver',
      'Relief Driver Name',
      'Relief Driver Phone',
      'Shift Scope',
      'Customers Informed',
      'Notification Channel',
      'Emergency Contact',
      'Coverage Plan / Notes',
    ];

    const rows = filteredEntries.map((e) => {
      const ops = normalizeOperatorsOnLeave(
        e.operatorsOnLeave,
        e.coveringOperators,
        e.franchiseeName,
        e.hasOperatorCovering,
        e.noCoveragePlan
      );
      const reliefNames = ops
        .filter((o) => o.hasReliefDriver && o.reliefDriverName)
        .map((o) => o.reliefDriverName)
        .join('; ');
      const reliefPhones = ops
        .filter((o) => o.hasReliefDriver && o.reliefDriverPhone)
        .map((o) => o.reliefDriverPhone)
        .join('; ');
      const shiftScopes = ops
        .filter((o) => o.hasReliefDriver)
        .map((o) => o.shiftScope || 'Full')
        .join('; ');
      const hasCover = ops.length > 0 && ops.every((o) => o.hasReliefDriver);

      return [
        `"${(e.franchiseeName || e.franchiseeId).replace(/"/g, '""')}"`,
        `"${getTerritoryState(e.franchiseeName, e.franchiseeState)}"`,
        `"${e.startDate}"`,
        `"${e.endDate}"`,
        e.totalCalendarDays,
        e.totalBusinessDays,
        `"${(e.leaveType || 'Annual Leave').replace(/"/g, '""')}"`,
        `"${e.status}"`,
        hasCover ? 'Yes' : 'No',
        `"${reliefNames.replace(/"/g, '""')}"`,
        `"${reliefPhones.replace(/"/g, '""')}"`,
        `"${shiftScopes.replace(/"/g, '""')}"`,
        e.customersInformed ? 'Yes' : 'No',
        `"${(e.customerNotificationMethod || 'None').replace(/"/g, '""')}"`,
        `"${(e.emergencyContactPhone || '').replace(/"/g, '""')}"`,
        `"${(e.noCoveragePlan || e.handoverNotes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `MailPlus_Coverage_Register_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Coverage Run-Sheet Exported',
      description: `Downloaded ${filteredEntries.length} territory records as CSV.`,
    });
  };

  // Timeline Days Computation
  const timelineDays = useMemo(() => {
    const days: Array<{
      date: Date;
      dateStr: string;
      dayOfWeek: string;
      dayNum: number;
      monthShort: string;
      isWeekend: boolean;
      isToday: boolean;
      holidays: HolidayDetail[];
    }> = [];

    const base = new Date();
    base.setHours(0, 0, 0, 0);
    base.setDate(base.getDate() + timelineStartOffsetDays);

    const todayStr = new Date().toISOString().slice(0, 10);
    const year = base.getFullYear();
    const nationalHolidays = getAustralianPublicHolidays(year);

    for (let i = 0; i < timelineWindowDays; i++) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const dateStr = d.toISOString().slice(0, 10);
      const dayOfWeekIndex = d.getDay();
      const isWeekend = dayOfWeekIndex === 0 || dayOfWeekIndex === 6;
      const dayOfWeek = d.toLocaleDateString('en-AU', { weekday: 'short' });
      const dayNum = d.getDate();
      const monthShort = d.toLocaleDateString('en-AU', { month: 'short' });
      const matchedHolidays = nationalHolidays.filter((h) => h.date === dateStr);

      days.push({
        date: d,
        dateStr,
        dayOfWeek,
        dayNum,
        monthShort,
        isWeekend,
        isToday: dateStr === todayStr,
        holidays: matchedHolidays,
      });
    }

    return days;
  }, [timelineStartOffsetDays, timelineWindowDays]);

  // Group territories for timeline matrix
  const timelineTerritories = useMemo(() => {
    // Unique map of territories present in entries or no-leave
    const map = new Map<string, {
      franchiseeId: string;
      franchiseeName: string;
      state: AustralianState;
      entries: FranchiseeLeaveEntry[];
      noLeave?: FranchiseeNoLeaveRecord;
    }>();

    // 1. Populate leave entries if NOT filtering strictly for Working Normal
    if (triageFilter !== 'WORKING_NORMAL') {
      filteredEntries.forEach((entry) => {
        const id = entry.franchiseeId || entry.franchiseeName;
        if (!map.has(id)) {
          map.set(id, {
            franchiseeId: entry.franchiseeId,
            franchiseeName: entry.franchiseeName,
            state: getTerritoryState(entry.franchiseeName, entry.franchiseeState),
            entries: [],
          });
        }
        map.get(id)!.entries.push(entry);
      });
    }

    // 2. Populate Working Normal records if filter is 'ALL' or 'WORKING_NORMAL'
    if (triageFilter === 'ALL' || triageFilter === 'WORKING_NORMAL') {
      filteredNoLeave.forEach((rec) => {
        const id = rec.franchiseeId || rec.franchiseeName;
        if (!map.has(id)) {
          map.set(id, {
            franchiseeId: rec.franchiseeId,
            franchiseeName: rec.franchiseeName,
            state: getTerritoryState(rec.franchiseeName),
            entries: [],
            noLeave: rec,
          });
        } else {
          map.get(id)!.noLeave = rec;
        }
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.state !== b.state) return a.state.localeCompare(b.state);
      return a.franchiseeName.localeCompare(b.franchiseeName);
    });
  }, [filteredEntries, filteredNoLeave, triageFilter, getTerritoryState]);

  // Loading screen
  if (authLoading || loading) {
    return (
      <FullScreenLoader message="Loading Leave &amp; Coverage Tracker..." />
    );
  }

  // Not signed in
  if (!user && !userProfile) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
        <Card className="max-w-md w-full bg-white border-slate-200 shadow-md">
          <CardHeader className="text-center space-y-2">
            <div className="mx-auto w-12 h-12 rounded-xl bg-[#095c7b]/10 text-[#095c7b] flex items-center justify-center">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <CardTitle className="text-xl font-bold text-slate-900">
              Sign In Required
            </CardTitle>
            <CardDescription className="text-xs text-slate-600">
              Please sign in to access the Leave &amp; Coverage Tracker.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 flex justify-center">
            <Button
              asChild
              className="bg-[#095c7b] hover:bg-[#074760] text-white font-bold text-xs"
            >
              <Link href={`/signin?redirect=${encodeURIComponent('/franchisee/leave-coverage')}`}>
                Sign In to MailPlus
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={150}>
      <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-6">
        {/* TOP COMMAND HEADER */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Badge className="bg-white text-[#095c7b] border border-[#1A3D33]/10 text-[10px] font-bold px-2.5 py-0.5 shadow-2xs">
                {isFranchiseeRole ? 'My Territory Scope' : 'Network Overview'}
              </Badge>
            </div>
            <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
              {isFranchiseeRole
                ? `${activeFranchiseeName || userProfile?.franchisee || 'My Territory'} Leave & Coverage Tracker`
                : 'Leave & Coverage Tracker'}
            </h1>
            <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
              {isFranchiseeRole
                ? 'Track your territory leave, relief driver assignments, and holiday coverage.'
                : 'Track franchisee and operator leaves, relief driver assignments, and network seasonal coverage.'}
            </p>
          </div>

          {/* Top Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* View Mode Toggle */}
            <div className="bg-slate-100 p-1 rounded-xl flex items-center border border-slate-200/80">
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'table' ? 'default' : 'ghost'}
                onClick={() => setViewMode('table')}
                className={cn(
                  'h-8 text-xs font-bold gap-1.5 px-3 rounded-lg cursor-pointer transition-all',
                  viewMode === 'table'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <TableIcon className="h-3.5 w-3.5" />
                Ledger Table
              </Button>
              <Button
                type="button"
                size="sm"
                variant={viewMode === 'timeline' ? 'default' : 'ghost'}
                onClick={() => setViewMode('timeline')}
                className={cn(
                  'h-8 text-xs font-bold gap-1.5 px-3 rounded-lg cursor-pointer transition-all',
                  viewMode === 'timeline'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                Timeline Matrix
              </Button>
            </div>

            {/* Export CSV Run-Sheet */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              className="h-9 text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:text-[#095c7b] hover:bg-sky-50 gap-1.5 cursor-pointer shadow-2xs"
            >
              <Download className="h-3.5 w-3.5 text-[#095c7b]" />
              Export Run-Sheet
            </Button>

            {/* Back to Form */}
            <Button
              asChild
              size="sm"
              className="h-9 bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold gap-1.5 cursor-pointer shadow-xs"
            >
              <Link href="/franchisee/leave-register">
                <Plus className="h-4 w-4" />
                Book Leave Form
              </Link>
            </Button>

            {/* Refresh */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => loadCoverageData(true)}
                  disabled={refreshing}
                  aria-label="Refresh coverage records"
                  className="h-9 w-9 bg-white border-slate-300 text-slate-600 hover:text-[#095c7b] hover:bg-sky-50 cursor-pointer shrink-0"
                >
                  <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p className="text-xs font-medium">Refresh live records</p>
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* 4 TELEMETRY KPI METRIC CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Network Health */}
          <Card
            onClick={() => setTriageFilter('ALL')}
            className={cn(
              'bg-white border-slate-200/90 shadow-xs cursor-pointer transition-all hover:border-[#095c7b]/50 hover:shadow-sm',
              triageFilter === 'ALL' && 'ring-2 ring-[#095c7b]'
            )}
          >
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {isFranchiseeRole ? 'Territory Coverage Health' : 'Network Coverage Health'}
                </span>
                <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                  <ShieldCheck className="h-4 w-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 tracking-tight">
                  {telemetry.coverageHealthRate}%
                </span>
                <span className="text-xs font-medium text-slate-500">
                  {isFranchiseeRole
                    ? (telemetry.criticalGaps === 0 ? 'Relief driver secured' : 'Relief driver required')
                    : `of ${telemetry.totalDeclared} territories secured`}
                </span>
              </div>
              {/* Mini Health Bar */}
              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-600 w-full h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
                  style={{ transform: `scaleX(${Math.min(100, Math.max(0, telemetry.coverageHealthRate)) / 100})` }}
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Active on Leave */}
          <Card
            onClick={() => {
              setTriageFilter('ALL');
              applyFilters((prev) => ({ ...prev, statusFilter: 'Active' }));
            }}
            className={cn(
              'bg-white border-slate-200/90 shadow-xs cursor-pointer transition-all hover:border-sky-400 hover:shadow-sm',
              appliedFilters.statusFilter === 'Active' && 'ring-2 ring-sky-500'
            )}
          >
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Active On Leave Today
                </span>
                <span className="p-1.5 rounded-lg bg-sky-50 text-sky-700">
                  <CalendarRange className="h-4 w-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 tracking-tight">
                  {telemetry.activeNow}
                </span>
                <span className="text-xs font-medium text-slate-500">
                  {isFranchiseeRole
                    ? (telemetry.activeNow > 0 ? 'On leave today' : 'Operating runs today')
                    : 'territories currently away'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">
                {isFranchiseeRole
                  ? (telemetry.activeNow > 0 ? 'Relief driver operating run' : 'Normal run operations')
                  : 'Relief drivers actively operating runs'}
              </p>
            </CardContent>
          </Card>

          {/* Card 3: 🚨 Critical Gaps (No Relief) */}
          <Card
            onClick={() => setTriageFilter((prev) => (prev === 'GAPS' ? 'ALL' : 'GAPS'))}
            className={cn(
              'bg-white border-slate-200/90 shadow-xs cursor-pointer transition-all hover:border-rose-400 hover:shadow-sm',
              triageFilter === 'GAPS' && 'ring-2 ring-rose-500 bg-rose-50/20'
            )}
          >
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-rose-700">
                    Critical Coverage Gaps
                  </span>
                  {telemetry.criticalGaps > 0 && (
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                    </span>
                  )}
                </div>
                <span className="p-1.5 rounded-lg bg-rose-100 text-rose-700">
                  <AlertTriangle className="h-4 w-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-rose-700 tracking-tight">
                  {telemetry.criticalGaps}
                </span>
                <span className="text-xs font-medium text-rose-600">
                  {isFranchiseeRole ? 'driver required' : 'no relief driver arranged'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                {telemetry.criticalGaps === 0
                  ? (isFranchiseeRole ? 'Your booked leaves have relief drivers' : 'All registered leaves have relief drivers')
                  : (isFranchiseeRole ? 'Arrange relief driver for booked time off' : 'Click to filter and triage urgent gaps')}
              </p>
            </CardContent>
          </Card>

          {/* Card 4: Customer Notices Pending */}
          <Card
            onClick={() => setTriageFilter((prev) => (prev === 'NOT_INFORMED' ? 'ALL' : 'NOT_INFORMED'))}
            className={cn(
              'bg-white border-slate-200/90 shadow-xs cursor-pointer transition-all hover:border-amber-400 hover:shadow-sm',
              triageFilter === 'NOT_INFORMED' && 'ring-2 ring-amber-500 bg-amber-50/20'
            )}
          >
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-800">
                  Customer Notices Pending
                </span>
                <span className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                  <BellRing className="h-4 w-4" />
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-amber-800 tracking-tight">
                  {telemetry.customersPending}
                </span>
                <span className="text-xs font-medium text-amber-700">
                  not yet informed
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium">
                {isFranchiseeRole
                  ? 'Notify your customers about upcoming time off'
                  : 'Runs needing customer email or run notice'}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* ACTIVE SEASONAL CYCLE BANNER */}
        {activeCycle && (
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-2.5 rounded-xl bg-[#095c7b]/10 text-[#095c7b] shrink-0 mt-0.5 sm:mt-0">
                <CalendarCheck className="h-5 w-5" />
              </div>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className="bg-[#095c7b] text-white text-[10px] font-bold px-2 py-0.5">
                    Active Operational Focus
                  </Badge>
                  <span className="text-sm font-bold text-slate-900">
                    {activeCycle.name}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Window: <strong className="text-slate-700">{formatAusDateDisplay(activeCycle.startDate)}</strong> through{' '}
                  <strong className="text-slate-700">{formatAusDateDisplay(activeCycle.endDate)}</strong>
                  {activeCycle.description && ` — ${activeCycle.description}`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isFranchiseeRole && isChristmasCycleActive && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setViewMode('table');
                    setTriageFilter('UNACTIONED');
                  }}
                  className={cn(
                    'h-8 text-xs font-semibold border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100 hover:text-violet-900 cursor-pointer gap-1.5',
                    triageFilter === 'UNACTIONED' && 'ring-2 ring-violet-500 bg-violet-100'
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {unactionedFranchisees.length} Not Actioned
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  applyFilters((prev) => ({ ...prev, cycleFilter: prev.cycleFilter === 'ACTIVE' ? 'ALL' : 'ACTIVE' }));
                }}
                className={cn(
                  'h-8 text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:text-[#095c7b] cursor-pointer',
                  appliedFilters.cycleFilter === 'ACTIVE' && 'border-[#095c7b] text-[#095c7b] bg-sky-50/50'
                )}
              >
                {appliedFilters.cycleFilter === 'ACTIVE' ? 'Showing Cycle Window Only' : 'Filter by This Cycle'}
              </Button>
            </div>
          </div>
        )}

        {/* UNIFIED FILTER TOOLBAR */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#095c7b]" />
              <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Filter Registry
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
            {/* Search */}
            <div className="relative">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                type="text"
                placeholder={isFranchiseeRole ? "Search operator, relief driver, notes..." : "Search territory, relief driver, notes..."}
                aria-label="Search coverage register"
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                className="pl-8 h-9 text-xs bg-white"
              />
            </div>

            {/* State Filter */}
            <SearchableSelect
              value={draftFilters.stateFilter}
              onValueChange={(v) => updateDraftFilter('stateFilter', v)}
              placeholder="All States"
              searchPlaceholder="Search state..."
              sortAlphabetically={false}
              triggerClassName="h-9 text-xs bg-white w-full"
              aria-label="Filter by Australian state"
            >
              <SearchableSelectItem value="ALL">All States (National)</SearchableSelectItem>
              <SearchableSelectItem value="NSW">New South Wales (NSW)</SearchableSelectItem>
              <SearchableSelectItem value="VIC">Victoria (VIC)</SearchableSelectItem>
              <SearchableSelectItem value="QLD">Queensland (QLD)</SearchableSelectItem>
              <SearchableSelectItem value="WA">Western Australia (WA)</SearchableSelectItem>
              <SearchableSelectItem value="SA">South Australia (SA)</SearchableSelectItem>
              <SearchableSelectItem value="TAS">Tasmania (TAS)</SearchableSelectItem>
              <SearchableSelectItem value="ACT">Australian Capital Territory (ACT)</SearchableSelectItem>
              <SearchableSelectItem value="NT">Northern Territory (NT)</SearchableSelectItem>
            </SearchableSelect>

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

            {/* Apply & Reset Filters */}
            <div className="flex items-center gap-2">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                onReset={() => resetFilters()}
                resetLabel="Reset Filters"
              />
            </div>
          </div>
        </div>

        {/* SMART TRIAGE TABS (Outside Filter Region — switches table view immediately) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="bg-white p-1.5 rounded-2xl border border-slate-200/90 shadow-xs inline-flex max-w-full overflow-x-auto">
            <Tabs
              value={triageFilter}
              onValueChange={(val) => setTriageFilter(val as TriageFilter)}
              className="w-auto"
            >
              <TabsList className="bg-slate-100 p-1 h-8 rounded-xl">
                <TabsTrigger
                  value="ALL"
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#095c7b] data-[state=active]:shadow-2xs cursor-pointer"
                >
                  All ({telemetry.totalLeaves})
                </TabsTrigger>
                <TabsTrigger
                  value="GAPS"
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg data-[state=active]:bg-rose-600 data-[state=active]:text-white data-[state=active]:shadow-2xs cursor-pointer text-rose-700"
                >
                  🚨 Gaps ({telemetry.criticalGaps})
                </TabsTrigger>
                <TabsTrigger
                  value="COVERED"
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg data-[state=active]:bg-emerald-600 data-[state=active]:text-white data-[state=active]:shadow-2xs cursor-pointer text-emerald-800"
                >
                  Covered ({telemetry.totalLeaves - telemetry.criticalGaps})
                </TabsTrigger>
                <TabsTrigger
                  value="WORKING_NORMAL"
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg data-[state=active]:bg-emerald-700 data-[state=active]:text-white data-[state=active]:shadow-2xs cursor-pointer text-slate-700 hover:text-slate-900"
                >
                  Working Normal ({telemetry.totalWorkingNormal})
                </TabsTrigger>
                <TabsTrigger
                  value="NOT_INFORMED"
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg data-[state=active]:bg-amber-600 data-[state=active]:text-white data-[state=active]:shadow-2xs cursor-pointer text-amber-800"
                >
                  Notice Pending ({telemetry.customersPending})
                </TabsTrigger>
                {!isFranchiseeRole && isChristmasCycleActive && (
                  <TabsTrigger
                    value="UNACTIONED"
                    className="text-xs font-semibold px-2.5 py-1 rounded-lg data-[state=active]:bg-violet-600 data-[state=active]:text-white data-[state=active]:shadow-2xs cursor-pointer text-violet-800"
                  >
                    ⏳ Not Actioned ({unactionedFranchisees.length})
                  </TabsTrigger>
                )}
              </TabsList>
            </Tabs>
          </div>
        </div>

        {/* MAIN VIEW CONTAINER: TABLE OR TIMELINE */}
        {triageFilter === 'UNACTIONED' && !isFranchiseeRole && isChristmasCycleActive ? (
          /* ======================== MODE A.3: UNACTIONED CHRISTMAS FRANCHISEES TABLE ======================== */
          <Card className="bg-white border-slate-200/90 shadow-sm overflow-hidden rounded-2xl">
            <CardHeader className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-violet-600" />
                  Franchisees Not Yet Actioned — {activeCycle?.name} ({filteredUnactionedFranchisees.length})
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  Active territories that have neither submitted a leave entry nor confirmed &ldquo;Working As Normal&rdquo; for the current Christmas &amp; New Year period.
                </CardDescription>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportUnactionedCsv}
                disabled={filteredUnactionedFranchisees.length === 0}
                className="h-8 text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:text-[#095c7b] gap-1.5 shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#095c7b]" />
                Export Unactioned CSV
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {filteredUnactionedFranchisees.length === 0 ? (
                <div className="p-12 text-center space-y-3">
                  <div className="mx-auto w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-bold text-slate-800">
                    {unactionedFranchisees.length === 0
                      ? 'All Franchisees Have Actioned the Christmas Leave Register!'
                      : 'No Unactioned Franchisees Matched Your Filters'}
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    {unactionedFranchisees.length === 0
                      ? 'Every active franchisee territory has either registered leave or confirmed Working As Normal for this cycle.'
                      : 'Try clearing or adjusting your search query or state filter.'}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table className="min-w-[920px]">
                    <TableHeader className="bg-slate-50/90">
                      <TableRow>
                        <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[200px]">
                          Territory &amp; State
                        </TableHead>
                        <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[160px]">
                          Main Contact
                        </TableHead>
                        <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[220px]">
                          Contact Details
                        </TableHead>
                        <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[160px]">
                          Christmas Cycle Status
                        </TableHead>
                        <TableHead className="text-xs font-bold text-slate-700 text-right whitespace-nowrap min-w-[200px]">
                          Actions
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredUnactionedFranchisees.map((fran) => {
                        const territoryState = getTerritoryState(fran.name, (fran as any).state);
                        const franId = fran.internalId || fran.id || '';
                        const mailSubject = encodeURIComponent(
                          `Action Required: ${activeCycle?.name || 'Christmas & New Year'} Leave Register`
                        );
                        return (
                          <TableRow key={franId || fran.name} className="hover:bg-slate-50/80 transition-colors">
                            <TableCell className="align-top py-3.5">
                              <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                                <span>{fran.name}</span>
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-bold border-slate-300 bg-slate-100 text-slate-700 px-1 py-0 h-4"
                                >
                                  {territoryState}
                                </Badge>
                              </div>
                              {franId && (
                                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                                  ID: {franId}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="align-top py-3.5">
                              <div className="text-xs font-semibold text-slate-900">
                                {fran.mainContact || '—'}
                              </div>
                            </TableCell>
                            <TableCell className="align-top py-3.5 space-y-1">
                              {fran.email ? (
                                <a
                                  href={`mailto:${fran.email}?subject=${mailSubject}`}
                                  className="flex items-center gap-1.5 text-xs text-[#095c7b] hover:underline truncate max-w-[230px]"
                                >
                                  <Mail className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{fran.email}</span>
                                </a>
                              ) : (
                                <span className="text-xs text-slate-400">No email</span>
                              )}
                              {fran.mobile && (
                                <a
                                  href={`tel:${fran.mobile}`}
                                  className="flex items-center gap-1.5 text-[11px] text-slate-600 hover:text-slate-900"
                                >
                                  <Phone className="h-3 w-3 shrink-0" />
                                  <span>{fran.mobile}</span>
                                </a>
                              )}
                            </TableCell>
                            <TableCell className="align-top py-3.5">
                              <Badge className="bg-violet-100 text-violet-800 hover:bg-violet-100 border border-violet-200 text-[10px] font-semibold">
                                Not Actioned
                              </Badge>
                              <div className="text-[10px] text-slate-500 mt-1">
                                Awaiting leave or Working Normal
                              </div>
                            </TableCell>
                            <TableCell className="align-top py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {fran.email && (
                                  <Button
                                    asChild
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs font-semibold border-slate-200 text-slate-700 hover:text-[#095c7b] gap-1"
                                  >
                                    <a href={`mailto:${fran.email}?subject=${mailSubject}`}>
                                      <Mail className="h-3 w-3" />
                                      Email
                                    </a>
                                  </Button>
                                )}
                                <Button
                                  asChild
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-sky-50 gap-1"
                                >
                                  <Link
                                    href={`/franchisee/leave-register${franId ? `?franchiseeId=${encodeURIComponent(franId)}` : ''}`}
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    Leave Register
                                  </Link>
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        ) : viewMode === 'table' ? (
          triageFilter === 'WORKING_NORMAL' ? (
            /* ======================== MODE A.2: WORKING AS NORMAL TABLE ======================== */
            <Card className="bg-white border-slate-200/90 shadow-sm overflow-hidden rounded-2xl">
              <CardHeader className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-4 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Franchisees Operating As Normal ({filteredNoLeave.length} Declarations)
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Territories that have formally confirmed they are operating as normal and taking no leave during the active operational period.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {filteredNoLeave.length === 0 ? (
                  <div className="p-12 text-center space-y-3">
                    <div className="mx-auto w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-600">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-bold text-slate-800">
                      No &ldquo;Working As Normal&rdquo; Declarations Found
                    </p>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      No territory declarations matched your current search or state filter. Try resetting filters.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table className="min-w-[1080px]">
                      <TableHeader className="bg-slate-50/90">
                        <TableRow>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[170px] w-[190px]">
                            Territory &amp; State
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[190px] w-[210px]">
                            Operational Cycle / Period
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[110px] w-[125px]">
                            Status
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[170px] w-[190px]">
                            Confirmed By
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[150px] w-[170px]">
                            Date &amp; Time Confirmed
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 min-w-[200px]">
                            Operational Notes
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[130px] w-[140px]">
                            Channel
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 text-right whitespace-nowrap w-[110px] min-w-[110px]">
                            Actions
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredNoLeave.map((rec) => {
                          const territoryState = getTerritoryState(rec.franchiseeName);
                          return (
                            <TableRow
                              key={rec.id}
                              className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                              onClick={() => {
                                setSelectedNoLeave(rec);
                                setSelectedEntry(null);
                                setIsDrawerOpen(true);
                              }}
                            >
                              {/* Territory & State */}
                              <TableCell className="align-top py-3.5 min-w-[170px] w-[190px]">
                                <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                                  <span>{rec.franchiseeName || rec.franchiseeId}</span>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] font-bold border-slate-300 bg-slate-100 text-slate-700 px-1 py-0 h-4"
                                  >
                                    {territoryState}
                                  </Badge>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                                  ID: {rec.franchiseeId}
                                </div>
                              </TableCell>

                              {/* Cycle / Period */}
                              <TableCell className="align-top py-3.5 min-w-[190px] w-[210px]">
                                <div className="font-bold text-xs text-slate-900 whitespace-nowrap">
                                  {rec.periodName || 'General Cycle'}
                                </div>
                                {rec.validUntil && (
                                  <div className="text-[10px] text-slate-500 mt-0.5">
                                    Expires: {formatAusDateDisplay(rec.validUntil.slice(0, 10))}
                                  </div>
                                )}
                              </TableCell>

                              {/* Status */}
                              <TableCell className="align-top py-3.5 min-w-[110px] w-[125px]">
                                <Badge
                                  className={cn(
                                    'text-[10px] font-semibold whitespace-nowrap',
                                    rec.status === 'active'
                                      ? 'bg-emerald-600 hover:bg-emerald-600 text-white'
                                      : rec.status === 'superseded'
                                        ? 'bg-amber-500 hover:bg-amber-500 text-white'
                                        : 'bg-slate-500 hover:bg-slate-500 text-white'
                                  )}
                                >
                                  {rec.status === 'active'
                                    ? 'Operating As Normal'
                                    : rec.status === 'superseded'
                                      ? 'Superseded (On Leave)'
                                      : 'Expired'}
                                </Badge>
                              </TableCell>

                              {/* Confirmed By */}
                              <TableCell className="align-top py-3.5 min-w-[170px] w-[190px]">
                                <div className="font-semibold text-xs text-slate-900">
                                  {rec.confirmedByName || 'Franchisee'}
                                </div>
                                {rec.confirmedByEmail && (
                                  <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                                    {rec.confirmedByEmail}
                                  </div>
                                )}
                              </TableCell>

                              {/* Date Confirmed */}
                              <TableCell className="align-top py-3.5 min-w-[150px] w-[170px]">
                                <div className="text-xs text-slate-800 font-medium whitespace-nowrap">
                                  {rec.confirmedAt
                                    ? new Date(rec.confirmedAt).toLocaleDateString('en-AU', {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                    })
                                    : '—'}
                                </div>
                                {rec.confirmedAt && (
                                  <div className="text-[10px] text-slate-400">
                                    {new Date(rec.confirmedAt).toLocaleTimeString('en-AU', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </div>
                                )}
                              </TableCell>

                              {/* Operational Notes */}
                              <TableCell className="align-top py-3.5 min-w-[200px]">
                                <p className="text-xs text-slate-600 line-clamp-2">
                                  {rec.notes || 'Operating standard delivery & pickup runs as normal.'}
                                </p>
                              </TableCell>

                              {/* Channel */}
                              <TableCell className="align-top py-3.5 min-w-[130px] w-[140px]">
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-semibold border-slate-200 bg-slate-50 text-slate-600"
                                >
                                  {rec.source === 'email_button'
                                    ? 'Email Link'
                                    : rec.source === 'portal_button'
                                      ? 'Portal Button'
                                      : 'Staff Manual'}
                                </Badge>
                              </TableCell>

                              {/* Actions */}
                              <TableCell className="align-top py-3.5 text-right whitespace-nowrap w-[110px] min-w-[110px]">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 text-xs text-[#095c7b] hover:text-[#074760] hover:bg-sky-50 font-semibold gap-1 cursor-pointer"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedNoLeave(rec);
                                    setSelectedEntry(null);
                                    setIsDrawerOpen(true);
                                  }}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Dossier
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            /* ======================== MODE A: COMMAND TABLE ======================== */
            <Card className="bg-white border-slate-200/90 shadow-sm overflow-hidden rounded-2xl">
              <CardHeader className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-4 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[#095c7b]" />
                    Coverage Ledger ({filteredEntries.length} Active Records)
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Click any territory row to inspect driver contacts, emergency details, and customer notices.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {filteredEntries.length === 0 ? (
                  <div className="p-12 text-center space-y-3">
                    <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                      <CalendarOff className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-bold text-slate-800">
                      No Matching Leave Records Found
                    </p>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      No territory leave records matched your current search or triage criteria. Try resetting filters.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table className="min-w-[1080px]">
                      <TableHeader className="bg-slate-50/90">
                        <TableRow>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[170px] w-[190px]">
                            Territory &amp; State
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[190px] w-[210px]">
                            Dates &amp; Working Days
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[95px] w-[105px]">
                            Status
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[140px] w-[150px]">
                            Coverage Health
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 min-w-[260px]">
                            Relief Driver Contacts
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 whitespace-nowrap min-w-[140px] w-[155px]">
                            Customers Informed?
                          </TableHead>
                          <TableHead className="text-xs font-bold text-slate-700 text-right whitespace-nowrap w-[150px] min-w-[150px]">
                            Actions
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredEntries.map((entry) => {
                          const isCancelled = entry.status === 'Cancelled';
                          const entryOps = normalizeOperatorsOnLeave(
                            entry.operatorsOnLeave,
                            entry.coveringOperators,
                            entry.franchiseeName,
                            entry.hasOperatorCovering,
                            entry.noCoveragePlan
                          );
                          const allCovered = entryOps.length > 0 && entryOps.every((o) => o.hasReliefDriver);
                          const anyCovered = entryOps.some((o) => o.hasReliefDriver);
                          const coveredCount = entryOps.filter((o) => o.hasReliefDriver).length;
                          const territoryState = getTerritoryState(entry.franchiseeName, entry.franchiseeState);

                          return (
                            <TableRow
                              key={entry.id}
                              className={cn(
                                'hover:bg-slate-50/80 transition-colors cursor-pointer',
                                isCancelled && 'opacity-60 bg-slate-50/40',
                                !allCovered && !isCancelled && 'bg-rose-50/20'
                              )}
                              onClick={() => {
                                setSelectedEntry(entry);
                                setSelectedNoLeave(null);
                                setIsDrawerOpen(true);
                              }}
                            >
                              {/* Territory & State */}
                              <TableCell className="align-top py-3.5 min-w-[170px] w-[190px]">
                                <div className="font-bold text-xs text-[#095c7b] flex items-center gap-1.5">
                                  <span>{entry.franchiseeName || entry.franchiseeId}</span>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] font-bold border-slate-300 bg-slate-100 text-slate-700 px-1 py-0 h-4"
                                  >
                                    {territoryState}
                                  </Badge>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  Logged by {entry.submittedByName}
                                </div>
                              </TableCell>

                              {/* Dates & Duration */}
                              <TableCell className="align-top py-3.5 min-w-[190px] w-[210px]">
                                <div className="font-bold text-xs text-slate-900 whitespace-nowrap flex items-center gap-1.5">
                                  <CalendarRange className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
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
                                    {entry.totalCalendarDays === 1 ? '' : 's'} ({entry.totalBusinessDays} bus)
                                  </Badge>
                                  {entry.leaveType && (
                                    <span className="text-[11px] text-slate-500 font-medium whitespace-nowrap">
                                      {entry.leaveType}
                                    </span>
                                  )}
                                </div>
                              </TableCell>

                              {/* Status */}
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

                              {/* Coverage Health */}
                              <TableCell className="align-top py-3.5 min-w-[140px] w-[150px]">
                                {allCovered ? (
                                  <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                    All Covered ({coveredCount}/{entryOps.length})
                                  </Badge>
                                ) : anyCovered ? (
                                  <Badge className="bg-sky-50 text-sky-800 border border-sky-200 hover:bg-sky-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                    <CheckCircle2 className="h-3 w-3 text-sky-600" />
                                    Partial ({coveredCount}/{entryOps.length})
                                  </Badge>
                                ) : (
                                  <Badge className="bg-rose-50 text-rose-900 border border-rose-300 hover:bg-rose-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                    <AlertTriangle className="h-3 w-3 text-rose-600" />
                                    🚨 No Relief
                                  </Badge>
                                )}
                              </TableCell>

                              {/* Relief Driver Contacts */}
                              <TableCell className="align-top py-3.5 min-w-[260px]">
                                {entryOps.length > 0 ? (
                                  <div className="space-y-1.5">
                                    {entryOps.map((op, opIdx) => (
                                      <div
                                        key={op.id || `table-op-${opIdx}`}
                                        className="rounded-lg border border-slate-200/90 bg-slate-50/70 p-2 text-xs space-y-1"
                                      >
                                        <div className="font-bold text-slate-900 flex items-center justify-between gap-1">
                                          <span className="truncate">{op.operatorName}</span>
                                          {op.hasReliefDriver ? (
                                            <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap">
                                              {op.shiftScope || 'Covered'}
                                            </span>
                                          ) : (
                                            <span className="text-[10px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded shrink-0 whitespace-nowrap">
                                              No Driver
                                            </span>
                                          )}
                                        </div>

                                        {op.hasReliefDriver && (
                                          <div className="text-[11px] text-slate-700 flex flex-wrap items-center gap-2 pt-0.5">
                                            <span className="font-semibold text-[#095c7b] flex items-center gap-1">
                                              <UserCheck className="h-3 w-3" />
                                              {op.reliefDriverName || 'Assigned Driver'}
                                            </span>
                                            {op.reliefDriverPhone && (
                                              <a
                                                href={`tel:${op.reliefDriverPhone}`}
                                                onClick={(e) => e.stopPropagation()}
                                                className="flex items-center gap-1 text-slate-600 hover:text-[#095c7b] underline"
                                              >
                                                <Phone className="h-3 w-3 text-slate-400" />
                                                {op.reliefDriverPhone}
                                              </a>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <span className="text-xs text-slate-400 italic">
                                    {entry.noCoveragePlan || 'Services paused during leave'}
                                  </span>
                                )}
                              </TableCell>

                              {/* Customers Informed */}
                              <TableCell className="align-top py-3.5 min-w-[140px] w-[155px]">
                                <div className="space-y-1.5">
                                  {entry.customersInformed ? (
                                    <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                      <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                      Yes — Informed
                                    </Badge>
                                  ) : (
                                    <Badge className="bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-50 text-[11px] font-semibold gap-1 whitespace-nowrap">
                                      <BellRing className="h-3 w-3 text-amber-600" />
                                      Not Yet Informed
                                    </Badge>
                                  )}

                                  {!entry.customersInformed && !isCancelled && (
                                    <div onClick={(e) => e.stopPropagation()}>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={markingInformedId === entry.id}
                                        onClick={() => handleQuickMarkInformed(entry)}
                                        className="h-6 px-2 text-[10px] font-semibold border-emerald-300 text-emerald-800 hover:bg-emerald-50 cursor-pointer whitespace-nowrap"
                                      >
                                        <Check className="h-3 w-3 mr-1" />
                                        {markingInformedId === entry.id ? 'Updating...' : 'Mark Informed'}
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              </TableCell>

                              {/* Actions (Icon-Only with Tooltips) */}
                              <TableCell
                                className="align-top py-3.5 text-right whitespace-nowrap w-[150px] min-w-[150px]"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => {
                                          setSelectedEntry(entry);
                                          setSelectedNoLeave(null);
                                          setIsDrawerOpen(true);
                                        }}
                                        aria-label="Inspect territory dossier"
                                        className="h-8 w-8 text-slate-600 hover:text-[#095c7b] hover:bg-sky-50 transition-colors cursor-pointer"
                                      >
                                        <Eye className="h-4 w-4" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <p className="text-xs font-medium">Inspect territory dossier</p>
                                    </TooltipContent>
                                  </Tooltip>

                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        onClick={() => {
                                          router.push(`/franchisee/leave-register?franchiseeId=${encodeURIComponent(entry.franchiseeId)}`);
                                        }}
                                        aria-label="Edit leave in form"
                                        className="h-8 w-8 text-slate-600 hover:text-[#095c7b] hover:bg-amber-50/70 transition-colors cursor-pointer"
                                      >
                                        <Edit3 className="h-4 w-4" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <p className="text-xs font-medium">Edit in leave form</p>
                                    </TooltipContent>
                                  </Tooltip>

                                  {(entry.status === 'Upcoming' || entry.status === 'Active') && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          disabled={cancellingId === entry.id}
                                          onClick={() => handleCancelLeave(entry)}
                                          aria-label="Cancel leave"
                                          className="h-8 w-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                        >
                                          {cancellingId === entry.id ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                          ) : (
                                            <XCircle className="h-4 w-4" />
                                          )}
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">
                                        <p className="text-xs font-medium">Cancel leave</p>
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
                                          onClick={() => setDeletingEntry(entry)}
                                          aria-label="Permanently delete record"
                                          className="h-8 w-8 text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </Button>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">
                                        <p className="text-xs font-medium">Permanently delete (Admin)</p>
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
                )}
              </CardContent>
            </Card>
          )
        ) : (
          /* ======================== MODE B: TIMELINE GANTT MATRIX ======================== */
          <Card className="bg-white border-slate-200/90 shadow-sm overflow-hidden rounded-2xl space-y-0">
            {/* Timeline Controls */}
            <div className="bg-slate-50/80 border-b border-slate-200/80 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CalendarRange className="h-4 w-4 text-[#095c7b]" />
                  Visual Fleet Timeline Matrix
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  Showing {timelineWindowDays} days starting {timelineDays[0]?.dateStr} across {timelineTerritories.length} territories. Australian state holidays shaded.
                </CardDescription>
              </div>

              {/* Day offset navigator */}
              <div className="flex items-center gap-1.5 self-end sm:self-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTimelineStartOffsetDays((prev) => prev - 7)}
                  className="h-8 text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:text-[#095c7b] gap-1 cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                  -7 Days
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTimelineStartOffsetDays(0)}
                  className="h-8 text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:text-[#095c7b] cursor-pointer"
                >
                  Today
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTimelineStartOffsetDays((prev) => prev + 7)}
                  className="h-8 text-xs font-semibold bg-white border-slate-300 text-slate-700 hover:text-[#095c7b] gap-1 cursor-pointer"
                >
                  +7 Days
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Matrix Legend */}
            <div className="px-6 py-2.5 bg-slate-50/40 border-b border-slate-200/60 flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span className="font-bold text-slate-700 text-[11px] uppercase tracking-wider">Legend:</span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500 inline-block" />
                <span>Fully Covered Leave</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-rose-500 inline-block" />
                <span>🚨 Uncovered / No Relief</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-400 inline-block" />
                <span>Working As Normal</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-200 border border-amber-300 inline-block" />
                <span>Gazetted Public Holiday</span>
              </span>
            </div>

            {/* Timeline Scroll Area */}
            <div className="overflow-x-auto">
              <div className="min-w-[1200px]">
                {/* Header Row with Days */}
                <div className="grid grid-cols-[220px_repeat(21,1fr)] bg-slate-100/90 border-b border-slate-200 sticky top-0 z-10 text-xs">
                  <div className="p-3 font-bold text-slate-700 border-r border-slate-200 bg-slate-100 flex items-center">
                    Franchise Territory
                  </div>
                  {timelineDays.map((day) => (
                    <div
                      key={day.dateStr}
                      className={cn(
                        'p-2 text-center border-r border-slate-200/80 flex flex-col justify-center transition-colors',
                        day.isWeekend && 'bg-slate-200/40',
                        day.isToday && 'bg-sky-100 font-extrabold text-[#095c7b]',
                        day.holidays.length > 0 && 'bg-amber-100/70'
                      )}
                    >
                      <span className="text-[10px] uppercase font-bold text-slate-500">
                        {day.dayOfWeek}
                      </span>
                      <span className="text-xs font-black text-slate-900">
                        {day.dayNum} {day.monthShort}
                      </span>
                      {day.holidays.length > 0 && (
                        <span
                          className="text-[9px] font-bold text-amber-900 truncate"
                          title={day.holidays.map((h) => `${h.name} (${h.state})`).join(', ')}
                        >
                          PH
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {/* Territory Rows */}
                <div className="divide-y divide-slate-100">
                  {timelineTerritories.length === 0 ? (
                    <div className="p-12 text-center text-xs text-slate-500">
                      No territories found for current filter selection.
                    </div>
                  ) : (
                    timelineTerritories.map((t) => {
                      return (
                        <div
                          key={t.franchiseeId || t.franchiseeName}
                          className="grid grid-cols-[220px_repeat(21,1fr)] hover:bg-slate-50/70 transition-colors min-h-[48px]"
                        >
                          {/* Territory Title Cell */}
                          <div
                            className="p-3 border-r border-slate-200 bg-white flex items-center justify-between gap-1.5 cursor-pointer hover:bg-sky-50/40"
                            onClick={() => {
                              if (t.entries[0]) {
                                setSelectedEntry(t.entries[0]);
                                setSelectedNoLeave(null);
                                setIsDrawerOpen(true);
                              } else if (t.noLeave) {
                                setSelectedNoLeave(t.noLeave);
                                setSelectedEntry(null);
                                setIsDrawerOpen(true);
                              }
                            }}
                          >
                            <span className="font-bold text-xs text-slate-900 truncate">
                              {t.franchiseeName}
                            </span>
                            <Badge
                              variant="outline"
                              className="text-[9px] font-bold border-slate-300 bg-slate-50 text-slate-600 px-1 py-0 h-4 shrink-0"
                            >
                              {t.state}
                            </Badge>
                          </div>

                          {/* 21 Day Cells */}
                          {timelineDays.map((day) => {
                            // Check if this territory has leave spanning this day
                            const activeEntry = t.entries.find(
                              (e) => e.status !== 'Cancelled' && day.dateStr >= e.startDate && day.dateStr <= e.endDate
                            );

                            const isWorkingNormal = !activeEntry && Boolean(t.noLeave);

                            let cellContent = null;
                            if (activeEntry) {
                              const ops = normalizeOperatorsOnLeave(
                                activeEntry.operatorsOnLeave,
                                activeEntry.coveringOperators,
                                activeEntry.franchiseeName,
                                activeEntry.hasOperatorCovering,
                                activeEntry.noCoveragePlan
                              );
                              const isUncovered = ops.length === 0 || ops.some((o) => !o.hasReliefDriver);

                              cellContent = (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <div
                                      onClick={() => {
                                        setSelectedEntry(activeEntry);
                                        setSelectedNoLeave(null);
                                        setIsDrawerOpen(true);
                                      }}
                                      className={cn(
                                        'w-full h-7 rounded-sm flex items-center justify-center text-[10px] font-bold text-white shadow-2xs cursor-pointer transition-transform hover:scale-105',
                                        isUncovered
                                          ? 'bg-rose-600 hover:bg-rose-700'
                                          : 'bg-emerald-600 hover:bg-emerald-700'
                                      )}
                                    >
                                      {isUncovered ? '⚠️' : '✓'}
                                    </div>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="max-w-xs text-xs space-y-1">
                                    <p className="font-bold text-white">
                                      {t.franchiseeName} — {isUncovered ? 'NO COVER' : 'Covered'}
                                    </p>
                                    <p className="text-slate-200">
                                      {formatAusDateDisplay(activeEntry.startDate)} to {formatAusDateDisplay(activeEntry.endDate)}
                                    </p>
                                    <p className="text-slate-300 italic">Click to view full dossier</p>
                                  </TooltipContent>
                                </Tooltip>
                              );
                            } else if (isWorkingNormal) {
                              cellContent = (
                                <div
                                  className="w-full h-7 rounded-sm bg-slate-200/80 flex items-center justify-center text-[10px] text-slate-600 font-semibold cursor-pointer"
                                  onClick={() => {
                                    if (t.noLeave) {
                                      setSelectedNoLeave(t.noLeave);
                                      setSelectedEntry(null);
                                      setIsDrawerOpen(true);
                                    }
                                  }}
                                  title="Declared Working As Normal"
                                >
                                  —
                                </div>
                              );
                            }

                            return (
                              <div
                                key={day.dateStr}
                                className={cn(
                                  'p-1.5 border-r border-slate-100 flex items-center justify-center',
                                  day.isWeekend && 'bg-slate-50/50',
                                  day.holidays.length > 0 && 'bg-amber-50/40'
                                )}
                              >
                                {cellContent}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* SLIDE-OVER TERRITORY INSPECTION DRAWER */}
        <Sheet open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
          <SheetContent side="right" className="sm:max-w-lg w-full bg-white p-6 overflow-y-auto space-y-6">
            <SheetHeader className="border-b border-slate-100 pb-4 text-left">
              <div className="flex items-center gap-2">
                <Badge className="bg-[#095c7b] text-white text-[10px] font-bold">
                  Territory Dossier
                </Badge>
                {selectedEntry && (
                  <Badge
                    variant="outline"
                    className={cn(
                      'text-[10px] font-bold',
                      selectedEntry.status === 'Active'
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : selectedEntry.status === 'Upcoming'
                          ? 'border-sky-300 bg-sky-50 text-[#095c7b]'
                          : 'border-slate-300 bg-slate-50 text-slate-600'
                    )}
                  >
                    {selectedEntry.status}
                  </Badge>
                )}
              </div>
              <SheetTitle className="text-xl font-extrabold text-slate-900 mt-1">
                {selectedEntry?.franchiseeName || selectedNoLeave?.franchiseeName || 'Territory Overview'}
              </SheetTitle>
              <SheetDescription className="text-xs text-slate-500">
                Detailed leave duration, covering operator assignments, customer communication status, and emergency contacts.
              </SheetDescription>
            </SheetHeader>

            {/* LEAVE ENTRY DETAILS */}
            {selectedEntry && (
              <div className="space-y-5 text-xs text-slate-700">
                {/* Time & Duration Card */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                    <CalendarRange className="h-4 w-4 text-[#095c7b]" />
                    <span>
                      {formatAusDateDisplay(selectedEntry.startDate)} –{' '}
                      {formatAusDateDisplay(selectedEntry.endDate)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="bg-white border-slate-300 text-slate-800 text-[11px] font-bold">
                      {selectedEntry.totalCalendarDays} Calendar Days
                    </Badge>
                    <Badge variant="outline" className="bg-white border-slate-300 text-slate-800 text-[11px] font-bold">
                      {selectedEntry.totalBusinessDays} Working Days
                    </Badge>
                    <span className="text-slate-500 font-medium">
                      {selectedEntry.leaveType || 'Annual Leave'}
                    </span>
                  </div>
                </div>

                {/* Operators on Leave & Relief Coverage */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                      Operators &amp; Relief Drivers
                    </h3>
                  </div>

                  {(() => {
                    const ops = normalizeOperatorsOnLeave(
                      selectedEntry.operatorsOnLeave,
                      selectedEntry.coveringOperators,
                      selectedEntry.franchiseeName,
                      selectedEntry.hasOperatorCovering,
                      selectedEntry.noCoveragePlan
                    );

                    if (ops.length === 0) {
                      return (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-amber-900">
                          <p className="font-bold">No covering operators configured</p>
                          <p className="mt-0.5 text-[11px]">{selectedEntry.noCoveragePlan || 'Services paused during shutdown.'}</p>
                        </div>
                      );
                    }

                    return ops.map((op, idx) => (
                      <div
                        key={op.id || `drawer-op-${idx}`}
                        className={cn(
                          'rounded-xl border p-3.5 space-y-2',
                          op.hasReliefDriver
                            ? 'border-emerald-200 bg-emerald-50/30'
                            : 'border-rose-200 bg-rose-50/40'
                        )}
                      >
                        <div className="flex items-center justify-between font-bold text-slate-900">
                          <span>{op.operatorName}</span>
                          {op.hasReliefDriver ? (
                            <Badge className="bg-emerald-600 text-white text-[10px] font-bold">
                              {op.shiftScope || 'Covered'}
                            </Badge>
                          ) : (
                            <Badge className="bg-rose-600 text-white text-[10px] font-bold">
                              🚨 No Relief Driver
                            </Badge>
                          )}
                        </div>

                        {op.hasReliefDriver ? (
                          <div className="space-y-1.5 pt-1 text-slate-700">
                            <div className="flex items-center gap-1.5 font-semibold text-[#095c7b]">
                              <UserCheck className="h-3.5 w-3.5 shrink-0" />
                              <span>Relief: {op.reliefDriverName || 'Assigned Driver'}</span>
                            </div>
                            {op.reliefDriverPhone && (
                              <div className="flex items-center gap-1.5">
                                <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                <a
                                  href={`tel:${op.reliefDriverPhone}`}
                                  className="underline text-slate-800 font-semibold hover:text-[#095c7b]"
                                >
                                  {op.reliefDriverPhone}
                                </a>
                              </div>
                            )}
                            {op.coverageNotes && (
                              <p className="text-[11px] text-slate-500 italic bg-white/70 p-2 rounded-lg border border-slate-200">
                                &ldquo;{op.coverageNotes}&rdquo;
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-rose-800 font-medium italic pt-1">
                            {op.noReliefPlan || selectedEntry.noCoveragePlan || 'No relief driver has been arranged for this shift.'}
                          </p>
                        )}
                      </div>
                    ));
                  })()}
                </div>

                {/* Customer Notification Card */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <BellRing className="h-3.5 w-3.5 text-[#095c7b]" />
                      Customer Notification Status
                    </span>
                    {selectedEntry.customersInformed ? (
                      <Badge className="bg-emerald-600 text-white text-[10px] font-bold">
                        Informed
                      </Badge>
                    ) : (
                      <Badge className="bg-amber-600 text-white text-[10px] font-bold">
                        Pending
                      </Badge>
                    )}
                  </div>
                  {selectedEntry.customersInformed ? (
                    <p className="text-[11px] text-slate-600">
                      Notified via <strong>{selectedEntry.customerNotificationMethod || 'Email/SMS'}</strong>
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11px] text-amber-800">
                        Customers on this territory run have not yet received notice regarding holiday coverage.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        disabled={markingInformedId === selectedEntry.id}
                        onClick={() => handleQuickMarkInformed(selectedEntry)}
                        className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                      >
                        <Check className="h-3.5 w-3.5 mr-1" />
                        Mark Customers As Informed
                      </Button>
                    </div>
                  )}
                </div>

                {/* Emergency Contact & Notes */}
                {(selectedEntry.emergencyContactPhone || selectedEntry.handoverNotes) && (
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
                    <h4 className="font-bold text-slate-900 text-xs">
                      Emergency &amp; Handover Notes
                    </h4>
                    {selectedEntry.emergencyContactPhone && (
                      <p className="text-[11px] text-slate-600 flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 text-slate-400" />
                        Emergency Contact: <strong>{selectedEntry.emergencyContactPhone}</strong>
                      </p>
                    )}
                    {selectedEntry.handoverNotes && (
                      <p className="text-[11px] text-slate-600 italic bg-slate-50 p-2 rounded border border-slate-100">
                        &ldquo;{selectedEntry.handoverNotes}&rdquo;
                      </p>
                    )}
                  </div>
                )}

                {/* Drawer Footer Actions */}
                <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      router.push(
                        `/franchisee/leave-register?franchiseeId=${encodeURIComponent(
                          selectedEntry.franchiseeId
                        )}`
                      );
                    }}
                    className="text-xs font-semibold"
                  >
                    <Edit3 className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
                    Edit in Leave Form
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setIsDrawerOpen(false)}
                    className="text-xs text-slate-600"
                  >
                    Close Dossier
                  </Button>
                </div>
              </div>
            )}

            {/* NO-LEAVE (WORKING AS NORMAL) DETAILS */}
            {selectedNoLeave && (
              <div className="space-y-4 text-xs text-slate-700">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2">
                  <div className="flex items-center gap-2 font-bold text-emerald-900 text-sm">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>Operating As Normal</span>
                  </div>
                  <p className="text-xs text-emerald-800">
                    Confirmed not taking leave during the current operational focus period. Normal pickup and delivery schedules will continue uninterrupted.
                  </p>
                </div>

                <div className="space-y-1.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                  <div className="text-[11px] text-slate-500">Confirmed by:</div>
                  <div className="font-bold text-slate-900 text-xs">
                    {selectedNoLeave.confirmedByName} ({selectedNoLeave.confirmedByEmail || 'Portal'})
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Date: {new Date(selectedNoLeave.confirmedAt).toLocaleString('en-AU')}
                  </div>
                  {selectedNoLeave.notes && (
                    <div className="mt-2 text-xs text-slate-700 italic border-t border-slate-200 pt-2">
                      &ldquo;{selectedNoLeave.notes}&rdquo;
                    </div>
                  )}
                </div>

                <div className="pt-4 flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsDrawerOpen(false)}
                    className="text-xs"
                  >
                    Close
                  </Button>
                </div>
              </div>
            )}
          </SheetContent>
        </Sheet>

        {/* DELETE CONFIRMATION DIALOG */}
        <AlertDialog
          open={Boolean(deletingEntry)}
          onOpenChange={(open) => !open && setDeletingEntry(null)}
        >
          <AlertDialogContent className="bg-white">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-base font-bold text-slate-900">
                Permanently Delete Leave Registration?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs text-slate-600">
                This will permanently delete the leave record for{' '}
                <strong>{deletingEntry?.franchiseeName || 'this territory'}</strong> from the
                database. This action is restricted to administrators and cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting} className="text-xs">
                Cancel
              </AlertDialogCancel>
              <AlertDialogAction
                disabled={isDeleting}
                onClick={handleConfirmPermanentDelete}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs"
              >
                {isDeleting ? 'Deleting...' : 'Delete Permanently'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <ExportRequestDialog {...exportAccess.dialogProps} />
      </div>
    </TooltipProvider>
  );
}
