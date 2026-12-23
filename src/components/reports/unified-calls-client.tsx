"use client";

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { AnimatedMetric } from '@/components/ui/animated-number';
import {
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Calendar as CalendarIcon,
  Download,
  RefreshCw,
  Search,
  User,
  Users,
  Clock,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Copy,
  Check,
  BarChart2,
  Layers,
  List,
  Building,
  Volume2,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  Sparkles,
  FileText,
  Loader2,
  Moon,
  ChevronDown,
  Maximize2,
  Minimize2,
  X,
  ArrowDown,
  Link2,
} from 'lucide-react';
import { authFetch } from '@/lib/auth-fetch';
import { CallRecordingActions } from '@/components/call-recording-actions';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ChartTooltip,
  Legend,
} from 'recharts';
import {
  format,
  subDays,
  startOfDay,
  endOfDay,
  startOfMonth,
  endOfMonth,
  subMonths,
} from 'date-fns';
import type { DateRange } from 'react-day-picker';

import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { FullScreenLoader, UnifiedLoaderCard } from '@/components/ui/loader';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ToastAction } from '@/components/ui/toast';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox, type Option } from '@/components/ui/multi-select-combobox';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { LeadStatusBadge } from '@/components/lead-status-badge';
import { ResolveMissedCallDialog } from './resolve-missed-call-dialog';
import { TranscriptViewer } from '@/components/transcript-viewer';
import { initiateOutboundCall, buildInitiatedCallActivity, canViewAllCalls } from '@/lib/telephony';
import { logActivity, getAllTranscripts, getAllUsers } from '@/services/firebase';
import { invokeAiFlow } from '@/lib/ai-client';
import {
  buildTranscriptsCsv,
  buildTranscriptsTxt,
  triggerFileDownload,
  type ExportableTranscriptItem,
} from '@/lib/transcript-export';
import type { LeadStatus, Transcript, UserProfile } from '@/lib/types';
import type { EnrichedInboundCall } from '@/services/aircall-reporting-server';
import type {
  UnifiedCallsReportResponse,
  UnifiedCallRecord,
  UserCallMetric,
  UnifiedPhoneLine,
} from '@/services/unified-calls-reporting-server';
import { cn } from '@/lib/utils';

const CARD_CLASS =
  'bg-white rounded-2xl border border-[#1A3D33]/10 shadow-[0_1px_2px_rgba(26,61,51,0.04),0_10px_28px_-14px_rgba(26,61,51,0.12)]';

const CHART_TOOLTIP_PROPS = {
  cursor: { fill: 'rgba(9, 92, 123, 0.06)' },
  contentStyle: {
    backgroundColor: '#ffffff',
    borderColor: '#e2e8f0',
    borderRadius: '10px',
    boxShadow: '0 8px 20px -6px rgba(15, 23, 42, 0.14)',
    padding: '8px 11px',
    fontSize: '12px',
  },
  labelStyle: {
    fontWeight: 600,
    color: '#0f172a',
    marginBottom: '4px',
  },
  itemStyle: {
    padding: '1px 0',
    fontSize: '12px',
  },
};

const PAGE_SIZE = 50;

const DATE_PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'today_yesterday', label: 'Today & Yesterday' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'last_14_days', label: 'Last 14 Days' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'custom', label: 'Custom Range' },
];

const DIRECTION_OPTIONS = [
  { value: 'all', label: 'All Directions (Inbound & Outbound)' },
  { value: 'inbound', label: 'Inbound Only' },
  { value: 'outbound', label: 'Outbound Only' },
];

const PROVIDER_OPTIONS = [
  { value: 'all', label: 'All Providers (8x8 Work & DialPad)' },
  { value: '8x8', label: '8x8 Work Only' },
  // { value: 'telcode', label: 'Telcode Only' }, // Telcode disabled for now
  // { value: 'aircall', label: 'AirCall Only' }, // AirCall suspended
  { value: 'dialpad', label: 'DialPad Only' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Call Outcomes' },
  { value: 'answered', label: 'Answered / Connected' },
  { value: 'missed', label: 'Missed Inbound' },
  { value: 'outbound_unanswered', label: 'Unanswered Outbound' },
  { value: 'unaddressed', label: 'Unaddressed Missed Only' },
];

const OFFICE_HOURS_OPTIONS = [
  { value: 'all', label: 'All Hours' },
  { value: 'after_hours', label: 'After Office Hours' },
  { value: 'office_hours', label: 'Office Hours (9am–5pm)' },
];

function getDateRangeForPreset(preset: string): DateRange {
  const now = new Date();
  switch (preset) {
    case 'today':
      return { from: startOfDay(now), to: endOfDay(now) };
    case 'yesterday': {
      const y = subDays(now, 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }
    case 'today_yesterday':
      return { from: startOfDay(subDays(now, 1)), to: endOfDay(now) };
    case 'last_7_days':
      return { from: startOfDay(subDays(now, 7)), to: endOfDay(now) };
    case 'last_14_days':
      return { from: startOfDay(subDays(now, 14)), to: endOfDay(now) };
    case 'this_month':
      return { from: startOfMonth(now), to: endOfDay(now) };
    case 'last_month': {
      const prev = subMonths(now, 1);
      return { from: startOfMonth(prev), to: endOfMonth(prev) };
    }
    default:
      return { from: startOfDay(subDays(now, 1)), to: endOfDay(now) };
  }
}

function formatDuration(sec: number): string {
  if (!sec || sec <= 0) return '0s';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export interface UnifiedCallsFilterState {
  datePreset: string;
  dateRange: DateRange;
  provider: 'all' | 'aircall' | 'dialpad' | 'telcode' | '8x8';
  direction: 'all' | 'inbound' | 'outbound';
  lineKeys: string[];
  roles: string[];
  userIds: string[];
  callStatus: 'all' | 'answered' | 'missed' | 'outbound_unanswered' | 'unaddressed';
  officeHours: 'all' | 'after_hours' | 'office_hours';
  ivrOption: string;
  callSource: string;
  searchQuery: string;
}

export interface UnifiedCallsClientProps {
  defaultDirection?: 'all' | 'inbound' | 'outbound';
  defaultStatus?: 'all' | 'answered' | 'missed' | 'outbound_unanswered' | 'unaddressed';
  defaultTab?: 'users' | 'calls' | 'analytics';
  defaultViewMode?: 'reporting' | 'logs';
  defaultDatePreset?: string;
  pageTitle?: string;
  pageDescription?: string;
  canViewAllCalls?: boolean;
}

export default function UnifiedCallsClient({
  defaultDirection = 'all',
  defaultStatus = 'all',
  defaultTab = 'calls',
  defaultViewMode,
  defaultDatePreset = 'today_yesterday',
  pageTitle = 'Call Intelligence & Reporting',
  pageDescription = 'Unified 8x8 Work and DialPad inbound, outbound, and missed call activity across users and phone lines.',
  canViewAllCalls: canViewAllCallsProp,
}: UnifiedCallsClientProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const canSeeAllCalls = canViewAllCallsProp ?? canViewAllCalls(userProfile);
  const exportAccess = useExportAccess('sales_leads_reporting', 'Unified Calls');

  const initialFilters: UnifiedCallsFilterState = useMemo(
    () => ({
      datePreset: defaultDatePreset,
      dateRange: getDateRangeForPreset(defaultDatePreset),
      provider: 'all',
      direction: defaultDirection,
      lineKeys: [],
      roles: [],
      userIds: [],
      callStatus: defaultStatus,
      officeHours: 'all',
      ivrOption: 'all',
      callSource: 'all',
      searchQuery: '',
    }),
    [defaultDatePreset, defaultDirection, defaultStatus]
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<UnifiedCallsFilterState>(initialFilters);

  const [reportData, setReportData] = useState<UnifiedCallsReportResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<'reporting' | 'logs'>(
    defaultViewMode ?? (defaultTab === 'calls' ? 'logs' : 'reporting')
  );
  const [userView, setUserView] = useState<'table' | 'chart'>('table');
  const [teamScope, setTeamScope] = useState<'all' | 'users' | 'queues' | 'lines'>('all');
  const [teamSortKey, setTeamSortKey] = useState<
    'totalCalls' | 'inboundAnswered' | 'inboundMissed' | 'outboundTotal' | 'outboundConnected' | 'duration' | 'answerRate' | 'outboundConnectRate'
  >('totalCalls');
  const [teamSortDir, setTeamSortDir] = useState<'asc' | 'desc'>('desc');

  const toggleTeamSort = (key: typeof teamSortKey) => {
    if (teamSortKey === key) {
      setTeamSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setTeamSortKey(key);
      setTeamSortDir('desc');
    }
  };
  const callLogsRef = useRef<HTMLDivElement | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [copiedCallId, setCopiedCallId] = useState<string | null>(null);
  const [attachingCallId, setAttachingCallId] = useState<string | null>(null);
  const [linkedCallOverrides, setLinkedCallOverrides] = useState<
    Record<string, { id: string; type: 'companies' | 'leads' | 'franchisees' | 'operators'; name: string }>
  >({});
  const [onlyUnattachedInbound, setOnlyUnattachedInbound] = useState(false);
  const [resolvingCall, setResolvingCall] = useState<UnifiedCallRecord | null>(null);
  const [userSearch, setUserSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<'date' | 'duration' | 'user'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Transcripts state
  const [allTranscripts, setAllTranscripts] = useState<Transcript[]>([]);
  const [transientTranscripts, setTransientTranscripts] = useState<Record<string, Transcript>>({});
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [groupRepeatMissed, setGroupRepeatMissed] = useState<boolean>(false);
  const [selectedCallIds, setSelectedCallIds] = useState<Set<string>>(new Set());
  const [fetchingTranscriptId, setFetchingTranscriptId] = useState<string | null>(null);
  const [bulkFetchProgress, setBulkFetchProgress] = useState<{
    current: number;
    total: number;
    isRunning: boolean;
    found: number;
  } | null>(null);
  const bulkFetchCancelRef = useRef(false);
  const [selectedTranscriptViewer, setSelectedTranscriptViewer] = useState<{
    transcript: Transcript;
    leadId: string;
    leadName: string;
  } | null>(null);
  const [isTranscriptViewerOpen, setIsTranscriptViewerOpen] = useState(false);

  useEffect(() => {
    Promise.all([getAllTranscripts(), getAllUsers()])
      .then(([fetchedTranscripts, fetchedUsers]) => {
        setAllTranscripts(fetchedTranscripts);
        setAllUsers(fetchedUsers);
      })
      .catch((err) => {
        console.error('Failed to load transcripts/users:', err);
      });
  }, []);

  const fetchReport = useCallback(
    async (filters: UnifiedCallsFilterState, showRefresh = false) => {
      if (showRefresh) setIsRefreshing(true);
      else setLoading(true);

      try {
        const params = new URLSearchParams();
        if (filters.dateRange?.from) params.set('from', filters.dateRange.from.toISOString());
        if (filters.dateRange?.to) params.set('to', filters.dateRange.to.toISOString());
        if (filters.provider !== 'all') params.set('provider', filters.provider);
        if (filters.direction !== 'all') params.set('direction', filters.direction);
        if (filters.lineKeys.length > 0) params.set('lineKeys', filters.lineKeys.join(','));
        if (filters.userIds.length > 0) params.set('userIds', filters.userIds.join(','));

        const res = await authFetch(`/api/reports/unified-calls?${params.toString()}`);
        const json = await res.json();
        if (!json.success) {
          throw new Error(json.error || 'Failed to fetch call report');
        }
        setReportData(json);
      } catch (err: any) {
        console.error('[UnifiedCallsClient] Fetch error:', err);
        toast({
          variant: 'destructive',
          title: 'Failed to Load Call Report',
          description: err.message || 'Could not retrieve call data from 8x8 Work or DialPad.',
        });
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    fetchReport(appliedFilters);
    setCurrentPage(1);
  }, [
    appliedFilters.dateRange?.from?.getTime(),
    appliedFilters.dateRange?.to?.getTime(),
    appliedFilters.provider,
    appliedFilters.direction,
    appliedFilters.lineKeys.join(','),
    appliedFilters.userIds.join(','),
    fetchReport,
  ]);

  const handlePresetChange = (preset: string) => {
    updateDraftFilter('datePreset', preset);
    if (preset !== 'custom') {
      updateDraftFilter('dateRange', getDateRangeForPreset(preset));
    }
  };

  const handleApply = () => {
    applyFilters();
    setCurrentPage(1);
  };

  const handleReset = () => {
    resetFilters(initialFilters);
    setCurrentPage(1);
  };

  // Phone Line Options (sorted alphabetically, searchable)
  const phoneLineOptions: Option[] = useMemo(() => {
    const lines = reportData?.linesBreakdown || [];
    return lines.map((line) => ({
      value: line.lineKey,
      label: `${line.name} (${line.provider === '8x8' ? '8x8 Work' : line.provider === 'telcode' ? 'Telcode' : line.provider === 'aircall' ? 'AirCall' : 'DialPad'})`,
      sublabel: [line.digits, line.assignedUserName].filter(Boolean).join(' • '),
    }));
  }, [reportData?.linesBreakdown]);

  // Role Options (sorted alphabetically, searchable)
  const roleOptions: Option[] = useMemo(() => {
    const users = reportData?.telephonyUsers || [];
    const counts = new Map<string, number>();
    for (const u of users) {
      const r = (u.role || 'User').trim();
      counts.set(r, (counts.get(r) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }))
      .map(([role, count]) => ({
        value: role,
        label: role,
        sublabel: `${count} ${count === 1 ? 'user' : 'users'}`,
      }));
  }, [reportData?.telephonyUsers]);

  // Telephony User Options (filtered by selected draft roles if any)
  const userOptions: Option[] = useMemo(() => {
    const users = reportData?.telephonyUsers || [];
    const roleSet = draftFilters.roles.length > 0 ? new Set(draftFilters.roles) : null;
    return users
      .filter((u) => !roleSet || roleSet.has((u.role || 'User').trim()))
      .map((u) => ({
        value: u.uid,
        label: u.displayName,
        sublabel: [
          u.role,
          u.providers.map((p) => (p === '8x8' ? '8x8 Work' : p === 'telcode' ? 'Telcode' : p === 'aircall' ? 'AirCall' : 'DialPad')).join(' + '),
          u.eightByEightPhoneNumber || u.telcodePhoneNumber || u.aircallPhoneNumber || u.dialpadPhoneNumber || u.email,
        ]
          .filter(Boolean)
          .join(' • '),
      }));
  }, [reportData?.telephonyUsers, draftFilters.roles]);

  const ivrFilterOptions = useMemo(() => {
    const base = [
      { value: 'all', label: 'All IVR Options' },
      { value: '__direct__', label: 'Direct / No IVR' },
    ];
    const items = (reportData?.ivrBreakdown || []).map((b) => ({
      value: b.option,
      label: `${b.label} (${b.count})`,
    }));
    return [...base, ...items];
  }, [reportData?.ivrBreakdown]);

  const userRoleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of reportData?.telephonyUsers || []) {
      map.set(u.uid, (u.role || 'User').trim());
    }
    return map;
  }, [reportData?.telephonyUsers]);

  // Client-side filtering for roles + callStatus + officeHours + ivrOption + searchQuery
  const filteredCalls = useMemo(() => {
    const calls = reportData?.calls || [];
    const q = appliedFilters.searchQuery.trim().toLowerCase();
    const roleSet = appliedFilters.roles.length > 0 ? new Set(appliedFilters.roles) : null;

    const filtered = calls.filter((c) => {
      if (roleSet) {
        const resolvedRole = (c.userRole || (c.userId ? userRoleById.get(c.userId) : undefined) || 'Unassigned').trim();
        if (!roleSet.has(resolvedRole)) return false;
      }
      if (appliedFilters.callStatus === 'answered' && c.callType !== 'answered') return false;
      if (appliedFilters.callStatus === 'missed' && !(c.direction === 'inbound' && c.callType === 'missed')) return false;
      if (appliedFilters.callStatus === 'outbound_unanswered' && !(c.direction === 'outbound' && c.callType === 'missed')) return false;
      if (
        appliedFilters.callStatus === 'unaddressed' &&
        !(c.direction === 'inbound' && c.callType === 'missed' && c.followup.status === 'unreturned')
      ) {
        return false;
      }
      if (appliedFilters.officeHours === 'after_hours' && !c.isOutOfHours) return false;
      if (appliedFilters.officeHours === 'office_hours' && c.isOutOfHours) return false;
      if (appliedFilters.ivrOption === '__direct__' && c.ivrLabel) return false;
      if (
        appliedFilters.ivrOption &&
        appliedFilters.ivrOption !== 'all' &&
        appliedFilters.ivrOption !== '__direct__' &&
        c.ivrLabel !== appliedFilters.ivrOption
      ) {
        return false;
      }
      if (
        appliedFilters.callSource &&
        appliedFilters.callSource !== 'all' &&
        (c.callSource || 'Direct / Unmatched') !== appliedFilters.callSource
      ) {
        return false;
      }

      if (q) {
        const hay = [
          c.callerOrRecipientNumber,
          c.userName,
          c.lineName,
          c.lineDigits,
          c.ivrLabel,
          c.ivrOption,
          c.ivrDestinationName,
          c.matchedLead?.companyName,
          c.matchedLead?.contactName,
          c.matchedPartner?.name,
          ...(c.matchedEntities?.map((e) => `${e.name} ${e.subtitle || ''} ${e.type}`) || []),
          c.missedReason,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const afterUnattached = onlyUnattachedInbound
      ? filtered.filter(
          (c) =>
            c.direction === 'inbound' &&
            c.callType === 'answered' &&
            !c.isLinked &&
            !linkedCallOverrides[c.id]
        )
      : filtered;

    return [...afterUnattached].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'date') cmp = a.startedAtTimestamp - b.startedAtTimestamp;
      else if (sortBy === 'duration') cmp = a.duration - b.duration;
      else cmp = a.userName.localeCompare(b.userName);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [reportData?.calls, appliedFilters.roles, appliedFilters.callStatus, appliedFilters.officeHours, appliedFilters.ivrOption, appliedFilters.callSource, appliedFilters.searchQuery, sortBy, sortDir, userRoleById, onlyUnattachedInbound, linkedCallOverrides]);

  const unattachedInboundCount = useMemo(() => {
    return (reportData?.calls || []).filter(
      (c) =>
        c.direction === 'inbound' &&
        c.callType === 'answered' &&
        !c.isLinked &&
        !linkedCallOverrides[c.id]
    ).length;
  }, [reportData?.calls, linkedCallOverrides]);

  // Track repeat missed inbound attempts per normalized caller number
  const missedCountByCaller = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of filteredCalls) {
      if (c.direction === 'inbound' && c.callType === 'missed') {
        const norm = (c.callerOrRecipientNumber || '').replace(/\D/g, '').slice(-9);
        if (norm && norm.length >= 6) {
          counts.set(norm, (counts.get(norm) || 0) + 1);
        }
      }
    }
    return counts;
  }, [filteredCalls]);

  const displayedCalls = useMemo(() => {
    if (!groupRepeatMissed) return filteredCalls;
    const seenMissed = new Set<string>();
    return filteredCalls.filter((c) => {
      if (c.direction !== 'inbound' || c.callType !== 'missed') return true;
      const norm = (c.callerOrRecipientNumber || '').replace(/\D/g, '').slice(-9);
      if (!norm || norm.length < 6) return true;
      if (seenMissed.has(norm)) return false;
      seenMissed.add(norm);
      return true;
    });
  }, [filteredCalls, groupRepeatMissed]);

  const totalPages = Math.max(1, Math.ceil(displayedCalls.length / PAGE_SIZE));
  const paginatedCalls = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return displayedCalls.slice(start, start + PAGE_SIZE);
  }, [displayedCalls, currentPage]);

  const aircallUserMap = useMemo(() => {
    const map = new Map<string, string>();
    allUsers.forEach((u) => {
      const fullName = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.displayName || u.email || '';
      if (u.aircallUserId && fullName) {
        map.set(String(u.aircallUserId), fullName);
      }
    });
    return map;
  }, [allUsers]);

  const transcriptsByCallId = useMemo(() => {
    const map: Record<string, Transcript> = { ...transientTranscripts };
    for (const t of allTranscripts) {
      if (t.callId) {
        map[String(t.callId)] = t;
      }
    }
    return map;
  }, [allTranscripts, transientTranscripts]);

  const selectedCallsList = useMemo(
    () => filteredCalls.filter((c) => selectedCallIds.has(c.id)),
    [filteredCalls, selectedCallIds]
  );

  const allPageSelected =
    paginatedCalls.length > 0 && paginatedCalls.every((c) => selectedCallIds.has(c.id));

  const toggleSelectCall = (callId: string, checked: boolean) => {
    setSelectedCallIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(callId);
      else next.delete(callId);
      return next;
    });
  };

  const toggleSelectAllPage = (checked: boolean) => {
    setSelectedCallIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        paginatedCalls.forEach((c) => next.add(c.id));
      } else {
        paginatedCalls.forEach((c) => next.delete(c.id));
      }
      return next;
    });
  };

  const handleBulkDownloadTranscripts = (
    targetCalls: UnifiedCallRecord[],
    formatType: 'csv' | 'txt',
    transcriptMapOverride?: Record<string, Transcript>
  ) => {
    const mapToUse = transcriptMapOverride || transcriptsByCallId;
    const exportItems: ExportableTranscriptItem[] = [];
    let skipped = 0;

    for (const call of targetCalls) {
      const t = call.rawId ? mapToUse[String(call.rawId)] : undefined;
      if (!t) {
        skipped++;
        continue;
      }
      exportItems.push({
        leadName: call.matchedLead?.companyName || call.callerOrRecipientNumber || 'Unknown',
        callId: call.rawId,
        phoneNumber: t.phoneNumber || call.callerOrRecipientNumber,
        user: call.userName || 'Unassigned',
        accountManager: call.matchedLead?.assignedRep || '',
        date: call.startedAt || t.date,
        duration: formatDuration(call.duration),
        content: t.content,
        summary: t.analysis?.summary,
        author: t.author,
      });
    }

    if (exportItems.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No Transcripts Available',
        description: 'None of the selected/filtered calls have fetched transcripts yet. Click "Fetch" first.',
      });
      return;
    }

    const dateStamp = format(new Date(), 'yyyy-MM-dd');
    if (formatType === 'csv') {
      const csv = buildTranscriptsCsv(exportItems, aircallUserMap);
      triggerFileDownload(csv, `transcripts_export_${dateStamp}.csv`, 'text/csv;charset=utf-8;');
    } else {
      const txt = buildTranscriptsTxt(exportItems, aircallUserMap);
      triggerFileDownload(txt, `transcripts_export_${dateStamp}.txt`, 'text/plain;charset=utf-8;');
    }

    toast({
      title: 'Transcripts Downloaded',
      description:
        skipped > 0
          ? `Downloaded ${exportItems.length} transcript(s) as ${formatType.toUpperCase()} (${skipped} call(s) had no transcript).`
          : `Downloaded ${exportItems.length} transcript(s) as ${formatType.toUpperCase()}.`,
    });
  };

  const handleGetTranscriptForCall = async (call: UnifiedCallRecord) => {
    if (!call.rawId || !user) return;
    const authorName =
      user.displayName ||
      (userProfile ? `${userProfile.firstName} ${userProfile.lastName || ''}`.trim() : 'System');
    const callKey = String(call.rawId);
    setFetchingTranscriptId(callKey);
    try {
      const result = await invokeAiFlow('getCallTranscriptByCallId', {
        callId: callKey,
        leadId: call.matchedLead?.id || '',
        leadAuthor: authorName,
        provider: call.provider,
        collectionType: call.matchedLead?.type || 'leads',
        callDate: call.startedAt,
        caller: call.direction === 'inbound' ? call.callerOrRecipientNumber : call.lineDigits,
        callee: call.direction === 'outbound' ? call.callerOrRecipientNumber : call.lineDigits,
        durationSeconds: call.duration,
      });

      if (result?.transcriptFound) {
        const updatedTranscripts = await getAllTranscripts();
        setAllTranscripts(updatedTranscripts);

        let fetched = updatedTranscripts.find((t) => String(t.callId) === callKey);
        if (!fetched && result.content) {
          const transient: Transcript = {
            id: `transient-${callKey}`,
            callId: callKey,
            content: result.content,
            author: authorName,
            date: call.startedAt,
            phoneNumber: call.callerOrRecipientNumber,
          };
          setTransientTranscripts((prev) => ({ ...prev, [callKey]: transient }));
          fetched = transient;
        }

        toast({
          title: 'Transcript Fetched',
          description: `Transcript retrieved for ${call.matchedLead?.companyName || call.callerOrRecipientNumber}.`,
          action: fetched ? (
            <ToastAction
              altText="Download transcript"
              onClick={() => handleBulkDownloadTranscripts([call], 'txt', { [callKey]: fetched! })}
            >
              Download (.txt)
            </ToastAction>
          ) : undefined,
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Failed',
          description: result?.error || 'Could not retrieve transcript.',
        });
      }
    } catch (error: any) {
      console.error('Error fetching transcript:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error?.message || 'An unexpected error occurred.',
      });
    } finally {
      setFetchingTranscriptId(null);
    }
  };

  const handleBulkFetchTranscripts = async (targetCalls: UnifiedCallRecord[]) => {
    if (!user) return;
    const callsMissingTranscript = targetCalls.filter(
      (c) => c.rawId && !transcriptsByCallId[String(c.rawId)]
    );
    if (callsMissingTranscript.length === 0) {
      toast({
        title: 'All Transcripts Already Fetched',
        description: 'Every eligible call in your selection already has a transcript.',
      });
      return;
    }

    const authorName =
      user.displayName ||
      (userProfile ? `${userProfile.firstName} ${userProfile.lastName || ''}`.trim() : 'System');

    bulkFetchCancelRef.current = false;
    setBulkFetchProgress({
      current: 0,
      total: callsMissingTranscript.length,
      isRunning: true,
      found: 0,
    });

    let completed = 0;
    let found = 0;
    let fatalError: string | null = null;
    const newTransient: Record<string, Transcript> = {};
    const CONCURRENCY = 3;

    const queue = [...callsMissingTranscript];
    const worker = async () => {
      while (queue.length > 0 && !bulkFetchCancelRef.current && !fatalError) {
        const call = queue.shift();
        if (!call || !call.rawId) continue;
        const callKey = String(call.rawId);

        try {
          const result = await invokeAiFlow('getCallTranscriptByCallId', {
            callId: callKey,
            leadId: call.matchedLead?.id || '',
            leadAuthor: authorName,
            provider: call.provider,
            collectionType: call.matchedLead?.type || 'leads',
            skipRetry: true,
          });

          if (result?.transcriptFound) {
            found++;
            if (!call.matchedLead?.id && result.content) {
              newTransient[callKey] = {
                id: `transient-${callKey}`,
                callId: callKey,
                content: result.content,
                author: authorName,
                date: call.startedAt,
                phoneNumber: call.callerOrRecipientNumber,
              };
            }
          } else if (result?.statusCode === 401 || result?.statusCode === 403) {
            fatalError = result.error || 'AirCall authentication or plan permission error.';
          } else if (result?.statusCode === 429) {
            await new Promise((r) => setTimeout(r, 2000));
          }
        } catch (err) {
          console.error('Bulk fetch error for call', call.rawId, err);
        } finally {
          completed++;
          setBulkFetchProgress({
            current: completed,
            total: callsMissingTranscript.length,
            isRunning: true,
            found,
          });
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, callsMissingTranscript.length) }, () => worker())
    );

    const updatedTranscripts = await getAllTranscripts();
    setAllTranscripts(updatedTranscripts);
    if (Object.keys(newTransient).length > 0) {
      setTransientTranscripts((prev) => ({ ...prev, ...newTransient }));
    }

    const updatedMap: Record<string, Transcript> = { ...transientTranscripts, ...newTransient };
    for (const t of updatedTranscripts) {
      if (t.callId) updatedMap[String(t.callId)] = t;
    }

    setBulkFetchProgress(null);

    if (fatalError) {
      toast({
        variant: 'destructive',
        title: 'Bulk Fetch Stopped',
        description: fatalError,
      });
      return;
    }

    if (found > 0) {
      toast({
        title: 'Bulk Fetch Complete',
        description: `Fetched ${found} new transcript(s) out of ${completed} checked.`,
        action: (
          <ToastAction
            altText="Download fetched transcripts"
            onClick={() => handleBulkDownloadTranscripts(targetCalls, 'txt', updatedMap)}
          >
            Download (.txt)
          </ToastAction>
        ),
      });
    } else {
      toast({
        title: 'No New Transcripts Found',
        description: `Checked ${completed} call(s); no transcripts were available.`,
      });
    }
  };

  // Filtered user & extension breakdown
  const filteredUsersBreakdown = useMemo(() => {
    const list = reportData?.userBreakdown || [];
    const roleSet = appliedFilters.roles.length > 0 ? new Set(appliedFilters.roles) : null;
    const userSet = appliedFilters.userIds.length > 0 ? new Set(appliedFilters.userIds) : null;
    const q = userSearch.trim().toLowerCase();
    const filtered = list.filter((u) => {
      if (teamScope === 'users' && u.isQueueOrExtension) return false;
      if (teamScope === 'queues' && !u.isQueueOrExtension) return false;
      if (roleSet && !u.isQueueOrExtension && !roleSet.has((u.role || 'User').trim())) return false;
      if (userSet && !u.isQueueOrExtension && !userSet.has(u.uid)) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.role || '').toLowerCase().includes(q) ||
        (u.eightByEightPhoneNumber || '').toLowerCase().includes(q) ||
        (u.telcodePhoneNumber || '').toLowerCase().includes(q) ||
        (u.aircallPhoneNumber || '').toLowerCase().includes(q) ||
        (u.dialpadPhoneNumber || '').toLowerCase().includes(q)
      );
    });
    const mult = teamSortDir === 'desc' ? -1 : 1;
    return [...filtered].sort((a, b) => {
      const val = (item: UserCallMetric) => {
        switch (teamSortKey) {
          case 'inboundAnswered':
            return item.inboundAnswered;
          case 'inboundMissed':
            return item.inboundMissed;
          case 'outboundTotal':
            return item.outboundTotal;
          case 'outboundConnected':
            return item.outboundConnected;
          case 'duration':
            return item.totalDurationSeconds;
          case 'answerRate':
            return item.inboundTotal > 0 ? item.answerRate : -1;
          case 'outboundConnectRate':
            return item.outboundTotal > 0
              ? (item.outboundConnectRate ?? Math.round((item.outboundConnected / item.outboundTotal) * 1000) / 10)
              : -1;
          case 'totalCalls':
          default:
            return item.totalCalls;
        }
      };
      const diff = val(a) - val(b);
      if (diff !== 0) return diff * mult;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [reportData?.userBreakdown, teamScope, appliedFilters.roles, appliedFilters.userIds, userSearch, teamSortKey, teamSortDir]);

  const userChartData = useMemo(() => {
    return filteredUsersBreakdown
      .filter((u) => u.totalCalls > 0)
      .slice(0, 15)
      .map((u) => {
        let shortLabel: string;
        if (u.isQueueOrExtension) {
          const cleaned = u.displayName.replace(/^8[×x]8\s+/i, '').trim();
          shortLabel = cleaned.length > 20 ? `${cleaned.slice(0, 19)}…` : cleaned;
        } else {
          const parts = u.displayName.split(' ');
          shortLabel = parts[0] + (parts[1] ? ` ${parts[1][0]}.` : '');
        }
        return {
          name: shortLabel,
          fullName: u.displayName,
          'Inbound Answered': u.inboundAnswered,
          'Inbound Missed': u.inboundMissed,
          'Outbound Connected': u.outboundConnected,
          'Outbound Unanswered': u.outboundUnanswered,
        };
      });
  }, [filteredUsersBreakdown]);

  // Comprehensive Analytics Datasets (reactive to all active filters)
  const analyticsData = useMemo(() => {
    const shortName = (name: string) => {
      const parts = name.trim().split(/\s+/);
      if (parts.length <= 1) return name;
      return `${parts[0]} ${parts[1][0]}.`;
    };

    let inboundAnswered = 0;
    let inboundMissed = 0;
    let outboundConnected = 0;
    let outboundUnanswered = 0;

    const byUser = new Map<
      string,
      {
        name: string;
        inboundAnswered: number;
        inboundMissed: number;
        outboundConnected: number;
        outboundUnanswered: number;
        outboundTotal: number;
        durationSeconds: number;
      }
    >();

    const byRole = new Map<
      string,
      { role: string; inboundAnswered: number; inboundMissed: number; outbound: number; total: number }
    >();

    const hourly = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: `${hour.toString().padStart(2, '0')}:00`,
      totalCalls: 0,
      inboundAnswered: 0,
      inboundMissed: 0,
      outboundCount: 0,
    }));

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const byDate = new Map<
      string,
      { dateKey: string; day: string; totalCalls: number; inboundCount: number; outboundCount: number; missedCount: number }
    >();

    // Pre-populate calendar days in the selected range (up to 45 days) in chronological order (oldest -> latest)
    if (appliedFilters.dateRange?.from && appliedFilters.dateRange?.to) {
      const start = startOfDay(appliedFilters.dateRange.from);
      const end = startOfDay(appliedFilters.dateRange.to);
      const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays >= 0 && diffDays <= 45) {
        const cursor = new Date(start);
        while (cursor <= end) {
          const yyyy = cursor.getFullYear();
          const mm = String(cursor.getMonth() + 1).padStart(2, '0');
          const dd = String(cursor.getDate()).padStart(2, '0');
          const dateKey = `${yyyy}-${mm}-${dd}`;
          const label =
            diffDays <= 10
              ? `${dayNames[cursor.getDay()]} ${cursor.getDate()} ${monthNames[cursor.getMonth()]}`
              : `${cursor.getDate()} ${monthNames[cursor.getMonth()]}`;
          byDate.set(dateKey, {
            dateKey,
            day: label,
            totalCalls: 0,
            inboundCount: 0,
            outboundCount: 0,
            missedCount: 0,
          });
          cursor.setDate(cursor.getDate() + 1);
        }
      }
    }

    const ivrMap = new Map<string, { option: string; label: string; count: number; answered: number; missed: number }>();
    let totalIvrCalls = 0;

    const sourceMap = new Map<string, { source: string; total: number; outbound: number; inbound: number }>();

    const extMap = new Map<
      string,
      {
        lineKey: string;
        lineName: string;
        lineDigits: string;
        owner: string;
        provider: string;
        total: number;
        inboundAnswered: number;
        inboundMissed: number;
        outboundConnected: number;
        outboundUnanswered: number;
        outboundTotal: number;
        durationSeconds: number;
      }
    >();

    for (const call of filteredCalls) {
      const isIn = call.direction === 'inbound';
      const isMissed = call.callType === 'missed';
      if (isIn) {
        if (isMissed) inboundMissed++;
        else inboundAnswered++;
      } else {
        if (isMissed || call.duration <= 0) outboundUnanswered++;
        else outboundConnected++;
      }

      const uName = call.userName || 'Unassigned';
      const uEntry = byUser.get(uName) || {
        name: uName,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundConnected: 0,
        outboundUnanswered: 0,
        outboundTotal: 0,
        durationSeconds: 0,
      };
      if (isIn) {
        if (isMissed) uEntry.inboundMissed++;
        else uEntry.inboundAnswered++;
      } else {
        uEntry.outboundTotal++;
        if (isMissed || call.duration <= 0) uEntry.outboundUnanswered++;
        else uEntry.outboundConnected++;
      }
      uEntry.durationSeconds += call.duration || 0;
      byUser.set(uName, uEntry);

      const roleName = (call.userRole || (call.userId ? userRoleById.get(call.userId) : undefined) || 'Unassigned').trim();
      const rEntry = byRole.get(roleName) || {
        role: roleName,
        inboundAnswered: 0,
        inboundMissed: 0,
        outbound: 0,
        total: 0,
      };
      rEntry.total++;
      if (isIn) {
        if (isMissed) rEntry.inboundMissed++;
        else rEntry.inboundAnswered++;
      } else {
        rEntry.outbound++;
      }
      byRole.set(roleName, rEntry);

      const sourceName = call.callSource || 'Direct / Unmatched';
      const sEntry = sourceMap.get(sourceName) || { source: sourceName, total: 0, outbound: 0, inbound: 0 };
      sEntry.total++;
      if (isIn) sEntry.inbound++;
      else sEntry.outbound++;
      sourceMap.set(sourceName, sEntry);

      const eKey = call.lineKey || call.lineName || 'unknown';
      const eEntry = extMap.get(eKey) || {
        lineKey: eKey,
        lineName: call.lineName || 'Unknown',
        lineDigits: call.lineDigits || '',
        owner: call.userName || 'Unassigned',
        provider: call.provider,
        total: 0,
        inboundAnswered: 0,
        inboundMissed: 0,
        outboundConnected: 0,
        outboundUnanswered: 0,
        outboundTotal: 0,
        durationSeconds: 0,
      };
      eEntry.total++;
      if (isIn) {
        if (isMissed) eEntry.inboundMissed++;
        else eEntry.inboundAnswered++;
      } else {
        eEntry.outboundTotal++;
        if (isMissed || call.duration <= 0) eEntry.outboundUnanswered++;
        else eEntry.outboundConnected++;
      }
      eEntry.durationSeconds += call.duration || 0;
      extMap.set(eKey, eEntry);

      if (isIn && call.ivrLabel) {
        totalIvrCalls++;
        const iEntry = ivrMap.get(call.ivrLabel) || {
          option: call.ivrLabel,
          label: call.ivrLabel,
          count: 0,
          answered: 0,
          missed: 0,
        };
        iEntry.count++;
        if (isMissed) iEntry.missed++;
        else iEntry.answered++;
        ivrMap.set(call.ivrLabel, iEntry);
      }

      try {
        const d = new Date(call.startedAtTimestamp * 1000);
        const sydney = new Date(d.toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
        const h = sydney.getHours();
        if (h >= 0 && h < 24) {
          hourly[h].totalCalls++;
          if (isIn) {
            if (isMissed) hourly[h].inboundMissed++;
            else hourly[h].inboundAnswered++;
          } else {
            hourly[h].outboundCount++;
          }
        }
        const yyyy = sydney.getFullYear();
        const mm = String(sydney.getMonth() + 1).padStart(2, '0');
        const dd = String(sydney.getDate()).padStart(2, '0');
        const dateKey = `${yyyy}-${mm}-${dd}`;
        const existingDate = byDate.get(dateKey) || {
          dateKey,
          day: `${sydney.getDate()} ${monthNames[sydney.getMonth()]}`,
          totalCalls: 0,
          inboundCount: 0,
          outboundCount: 0,
          missedCount: 0,
        };
        existingDate.totalCalls++;
        if (isIn) {
          existingDate.inboundCount++;
          if (isMissed) existingDate.missedCount++;
        } else {
          existingDate.outboundCount++;
        }
        byDate.set(dateKey, existingDate);
      } catch {
        // ignore invalid timestamps
      }
    }

    const directionPie = [
      { name: 'Inbound Answered', value: inboundAnswered, color: '#10b981' },
      { name: 'Inbound Missed', value: inboundMissed, color: '#ef4444' },
      { name: 'Outbound Connected', value: outboundConnected, color: '#095c7b' },
      { name: 'Outbound Unanswered', value: outboundUnanswered, color: '#94a3b8' },
    ].filter((d) => d.value > 0);

    const userList = Array.from(byUser.values()).filter((u) => u.name !== 'Unassigned');

    const topInboundAnswerers = [...userList]
      .filter((u) => u.inboundAnswered + u.inboundMissed > 0)
      .sort((a, b) => b.inboundAnswered - a.inboundAnswered || a.inboundMissed - b.inboundMissed)
      .slice(0, 10)
      .map((u) => ({
        name: shortName(u.name),
        fullName: u.name,
        Answered: u.inboundAnswered,
        Missed: u.inboundMissed,
      }));

    const topOutboundCallers = [...userList]
      .filter((u) => u.outboundTotal > 0)
      .sort((a, b) => b.outboundTotal - a.outboundTotal || b.outboundConnected - a.outboundConnected)
      .slice(0, 10)
      .map((u) => ({
        name: shortName(u.name),
        fullName: u.name,
        Connected: u.outboundConnected,
        Unanswered: u.outboundUnanswered,
      }));

    const topTalkTime = [...userList]
      .filter((u) => u.durationSeconds > 0)
      .sort((a, b) => b.durationSeconds - a.durationSeconds)
      .slice(0, 10)
      .map((u) => ({
        name: shortName(u.name),
        fullName: u.name,
        Minutes: Math.round((u.durationSeconds / 60) * 10) / 10,
      }));

    const roleBreakdown = Array.from(byRole.values())
      .sort((a, b) => b.total - a.total)
      .map((r) => ({
        name: r.role,
        'Inbound Answered': r.inboundAnswered,
        'Inbound Missed': r.inboundMissed,
        Outbound: r.outbound,
      }));

    const ivrBreakdown = Array.from(ivrMap.values())
      .map((i) => ({
        ...i,
        percentage: totalIvrCalls > 0 ? Math.round((i.count / totalIvrCalls) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const totalSourceCalls = filteredCalls.length;
    const callSourceBreakdown = Array.from(sourceMap.values())
      .map((s) => ({
        ...s,
        percentage: totalSourceCalls > 0 ? Math.round((s.total / totalSourceCalls) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.total - a.total);

    const extensionSummary = Array.from(extMap.values())
      .map((e) => {
        const inboundTotal = e.inboundAnswered + e.inboundMissed;
        return {
          ...e,
          inboundTotal,
          answerRate: inboundTotal > 0 ? Math.round((e.inboundAnswered / inboundTotal) * 1000) / 10 : 0,
          outboundConnectRate: e.outboundTotal > 0 ? Math.round((e.outboundConnected / e.outboundTotal) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.total - a.total || a.lineName.localeCompare(b.lineName));

    const aaDropOffCount = ivrBreakdown.find((i) => i.label.endsWith('No Option'))?.count || 0;
    const totalDurationSeconds = filteredCalls.reduce((sum, c) => sum + (c.duration || 0), 0);

    return {
      totalCalls: filteredCalls.length,
      totalInbound: inboundAnswered + inboundMissed,
      inboundAnswered,
      inboundMissed,
      totalOutbound: outboundConnected + outboundUnanswered,
      outboundConnected,
      totalDurationSeconds,
      avgDurationSeconds: filteredCalls.length > 0 ? Math.round(totalDurationSeconds / filteredCalls.length) : 0,
      aaTotalCount: totalIvrCalls,
      aaDropOffCount,
      directionPie,
      topInboundAnswerers,
      topOutboundCallers,
      topTalkTime,
      roleBreakdown,
      hourly,
      dayOfWeek: Array.from(byDate.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
      ivrBreakdown,
      callSourceBreakdown,
      extensionSummary,
    };
  }, [filteredCalls, userRoleById, appliedFilters.dateRange]);

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 1500);
  };

  const handleCopyCallId = (callId: string) => {
    navigator.clipboard.writeText(callId);
    setCopiedCallId(callId);
    setTimeout(() => setCopiedCallId(null), 1500);
  };

  const handleAttachCall = async (
    call: UnifiedCallRecord,
    target: { id: string; type: 'companies' | 'leads' | 'franchisees' | 'operators'; name: string }
  ) => {
    const callIdToLink = String(call.rawId || call.id || '').trim();
    if (!callIdToLink) return;
    setAttachingCallId(call.id);
    try {
      const res = await authFetch('/api/calls/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: callIdToLink,
          targetCollection: target.type,
          targetId: target.id,
          targetName: target.name,
          callData: {
            date: call.startedAt,
            duration: formatDuration(call.duration),
            durationSeconds: call.duration,
            direction: call.direction,
            phoneNumber: call.callerOrRecipientNumber,
            author: call.userName,
            telephonyProvider: call.provider,
            recordingUrl: call.recordingUrl || '',
            notes: `${call.direction === 'inbound' ? 'Inbound' : 'Outbound'} call (${formatDuration(call.duration)}) attached from All Calls.`,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to attach call to CRM profile.');
      }
      setLinkedCallOverrides((prev) => ({ ...prev, [call.id]: target }));
      toast({
        title: 'Call Attached',
        description: `Linked call ${callIdToLink} to ${target.name}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Attach Failed',
        description: err?.message || 'Could not attach call.',
      });
    } finally {
      setAttachingCallId(null);
    }
  };

  const scrollToCallLogs = useCallback(() => {
    setTimeout(() => {
      callLogsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, []);

  const handleDrillToUser = (uid: string) => {
    const next = { ...draftFilters, userIds: [uid] };
    applyFilters(next);
    setCurrentPage(1);
    if (viewMode === 'reporting') {
      scrollToCallLogs();
    }
  };

  const handleDrillToLine = (lineKey: string) => {
    const next = { ...draftFilters, lineKeys: [lineKey] };
    applyFilters(next);
    setCurrentPage(1);
    if (viewMode === 'reporting') {
      scrollToCallLogs();
    }
  };

  const handleDrillToSource = (source: string) => {
    applyFilters((prev) => ({ ...prev, callSource: source }));
    setCurrentPage(1);
    if (viewMode === 'reporting') {
      scrollToCallLogs();
    }
  };

  const handleDrillToIvr = (option: string) => {
    applyFilters((prev) => ({ ...prev, ivrOption: option }));
    setCurrentPage(1);
    if (viewMode === 'reporting') {
      scrollToCallLogs();
    }
  };

  const handleDrillToKpi = (preset: 'all' | 'answered' | 'outbound' | 'unaddressed' | 'duration') => {
    if (preset === 'all') {
      updateDraftFilter('direction', 'all');
      updateDraftFilter('callStatus', 'all');
      applyFilters((prev) => ({ ...prev, direction: 'all', callStatus: 'all' }));
    } else if (preset === 'answered') {
      updateDraftFilter('direction', 'inbound');
      updateDraftFilter('callStatus', 'answered');
      applyFilters((prev) => ({ ...prev, direction: 'inbound', callStatus: 'answered' }));
    } else if (preset === 'outbound') {
      updateDraftFilter('direction', 'outbound');
      updateDraftFilter('callStatus', 'all');
      applyFilters((prev) => ({ ...prev, direction: 'outbound', callStatus: 'all' }));
    } else if (preset === 'unaddressed') {
      updateDraftFilter('direction', 'inbound');
      updateDraftFilter('callStatus', 'unaddressed');
      applyFilters((prev) => ({ ...prev, direction: 'inbound', callStatus: 'unaddressed' }));
    } else if (preset === 'duration') {
      setSortBy('duration');
      setSortDir('desc');
    }
    setCurrentPage(1);
    scrollToCallLogs();
  };

  const handleInitiateCallback = async (call: UnifiedCallRecord) => {
    const phone = call.callerOrRecipientNumber;
    if (!phone || phone === 'Unknown') {
      toast({ variant: 'destructive', title: 'No Phone Number', description: 'Cannot dial an unknown number.' });
      return;
    }
    initiateOutboundCall(phone, userProfile);
    if (call.matchedLead?.id && (call.matchedLead.type === 'leads' || call.matchedLead.type === 'companies')) {
      try {
        const act = buildInitiatedCallActivity(phone, userProfile, {
          contextLabel: `from Unified Call Report (${call.lineName})`,
        });
        await logActivity(call.matchedLead.id, act, call.matchedLead.type);
      } catch {
        // non-blocking
      }
    }
    toast({
      title: 'Dialing Initiated',
      description: `Calling ${phone} via your configured telephony provider.`,
    });
  };

  const mapToEnrichedInbound = (call: UnifiedCallRecord): EnrichedInboundCall => ({
    id: Number(call.rawId) || Date.now(),
    callType: call.callType,
    startedAt: call.startedAt,
    startedAtTimestamp: call.startedAtTimestamp,
    endedAt: call.endedAt,
    duration: call.duration,
    callerNumber: call.callerOrRecipientNumber,
    aircallNumberName: call.lineName,
    aircallNumberDigits: call.lineDigits,
    aircallUser: call.userName ? { name: call.userName, email: call.userEmail } : null,
    missedReason: call.missedReason,
    status: call.status,
    matchedLead: call.matchedLead,
    matchedPartner: call.matchedPartner,
    hasCallback: call.hasCallback,
    callbackDetails: call.callbackDetails,
    followup: call.followup,
  });

  const handleExportCsv = () => {
    const grant = exportAccess.getApprovedGrant('Unified Calls CSV');
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest('Unified Calls CSV', `${filteredCalls.length} calls`);
      return;
    }
    const rows = [
      [
        'Call ID',
        'Provider',
        'Direction',
        'Outcome',
        'Timestamp',
        'User',
        'Phone Line',
        'Line Digits',
        'Caller / Recipient',
        'Matched Record',
        'Duration (s)',
        'Missed Reason',
        'Follow-up Status',
      ].join(','),
      ...filteredCalls.map((c) =>
        [
          `"${c.rawId}"`,
          `"${c.provider}"`,
          `"${c.direction}"`,
          `"${c.callType}"`,
          `"${format(new Date(c.startedAt), 'yyyy-MM-dd HH:mm:ss')}"`,
          `"${(c.userName || '').replace(/"/g, '""')}"`,
          `"${(c.lineName || '').replace(/"/g, '""')}"`,
          `"${(c.lineDigits || '').replace(/"/g, '""')}"`,
          `"${(c.callerOrRecipientNumber || '').replace(/"/g, '""')}"`,
          `"${(c.matchedLead?.companyName || c.matchedPartner?.name || '').replace(/"/g, '""')}"`,
          c.duration,
          `"${(c.missedReason || '').replace(/"/g, '""')}"`,
          `"${(c.followup.label || '').replace(/"/g, '""')}"`,
        ].join(',')
      ),
    ];

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `unified-calls-report-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSort = (col: 'date' | 'duration' | 'user') => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const summary = reportData?.summary;

  if (loading && !reportData) {
    return <FullScreenLoader message={`Loading ${pageTitle.toLowerCase()}...`} />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-12">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <PageHeader
          title={pageTitle}
          description={pageDescription}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {/* Telcode report hidden — integration disabled for now */}
              {reportData && (
                <div className="flex items-center gap-1.5 mr-1">
                  {reportData.providerStatus.eightByEight && (
                    <Badge
                      variant="outline"
                      className={cn(
                        'bg-white/90 text-xs font-medium',
                        reportData.providerStatus.eightByEight.ok
                          ? 'border-emerald-300 text-emerald-800'
                          : reportData.providerStatus.eightByEight.configured
                          ? 'border-rose-300 text-rose-700'
                          : 'border-slate-300 text-slate-600'
                      )}
                    >
                      <span
                        className={cn(
                          'w-1.5 h-1.5 rounded-full mr-1.5',
                          reportData.providerStatus.eightByEight.ok
                            ? 'bg-emerald-500'
                            : reportData.providerStatus.eightByEight.configured
                            ? 'bg-rose-500'
                            : 'bg-slate-400'
                        )}
                      />
                      8x8 {reportData.providerStatus.eightByEight.ok ? `(${reportData.providerStatus.eightByEight.callCount})` : reportData.providerStatus.eightByEight.configured ? 'Error' : 'Off'}
                    </Badge>
                  )}
                  {/* Telcode status badge hidden — integration disabled for now */}
                  {/* AirCall status badge hidden — licenses suspended */}
                  <Badge
                    variant="outline"
                    className={cn(
                      'bg-white/90 text-xs font-medium',
                      reportData.providerStatus.dialpad.ok
                        ? 'border-emerald-300 text-emerald-800'
                        : reportData.providerStatus.dialpad.configured
                        ? 'border-rose-300 text-rose-700'
                        : 'border-slate-300 text-slate-600'
                    )}
                  >
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full mr-1.5',
                        reportData.providerStatus.dialpad.ok
                          ? 'bg-emerald-500'
                          : reportData.providerStatus.dialpad.configured
                          ? 'bg-rose-500'
                          : 'bg-slate-400'
                      )}
                    />
                    DialPad {reportData.providerStatus.dialpad.ok ? `(${reportData.providerStatus.dialpad.callCount})` : reportData.providerStatus.dialpad.configured ? 'Error' : 'Off'}
                  </Badge>
                </div>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchReport(appliedFilters, true)}
                disabled={loading || isRefreshing}
                className="bg-white text-slate-800 hover:bg-slate-50 border-[#1A3D33]/15"
              >
                <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', isRefreshing && 'animate-spin')} />
                Refresh
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={loading || filteredCalls.length === 0}
                className="bg-white text-slate-800 hover:bg-slate-50 border-[#1A3D33]/15"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export CSV
              </Button>
            </div>
          }
        />

        <ExportRestrictedBanner
          canExport={exportAccess.canExport}
          allowedRolesLabel={exportAccess.allowedRolesLabel}
          managerName={exportAccess.managerName}
          hasManager={exportAccess.hasManager}
          approvedGrants={exportAccess.approvedGrants}
        />

        {/* Staged Filter Bar */}
        <section className={cn(CARD_CLASS, 'p-4 sm:p-5')} aria-label="Call report filters">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end">
            {/* Date Preset */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CalendarIcon className="h-3.5 w-3.5 text-[#095c7b]" />
                Date Range
              </label>
              <SearchableSelect
                value={draftFilters.datePreset}
                onValueChange={handlePresetChange}
                options={DATE_PRESETS}
                sortAlphabetically={false}
                placeholder="Select date range"
              />
            </div>

            {/* Custom Date Picker */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#095c7b]" />
                Selected Dates
              </label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className="w-full justify-start text-left font-normal bg-white border-slate-200 h-9 px-3 text-xs"
                  >
                    <CalendarIcon className="mr-2 h-3.5 w-3.5 text-slate-500 shrink-0" />
                    <span className="truncate tabular-nums">
                      {draftFilters.dateRange?.from
                        ? draftFilters.dateRange.to
                          ? `${format(draftFilters.dateRange.from, 'dd MMM')} – ${format(draftFilters.dateRange.to, 'dd MMM yyyy')}`
                          : format(draftFilters.dateRange.from, 'dd MMM yyyy')
                        : 'Pick dates'}
                    </span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="range"
                    selected={draftFilters.dateRange}
                    onSelect={(range) => {
                      if (range?.from) {
                        updateDraftFilter('datePreset', 'custom');
                        updateDraftFilter('dateRange', {
                          from: startOfDay(range.from),
                          to: endOfDay(range.to || range.from),
                        });
                      }
                    }}
                    numberOfMonths={2}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>

            {/* Phone Line */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-[#095c7b]" />
                Phone Line
              </label>
              <MultiSelectCombobox
                options={phoneLineOptions}
                selected={draftFilters.lineKeys}
                onSelectedChange={(val) => updateDraftFilter('lineKeys', val)}
                placeholder="All Phone Lines"
                searchPlaceholder="Search line or number..."
                showBulkActions
              />
            </div>

            {/* Call Direction */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <PhoneCall className="h-3.5 w-3.5 text-[#095c7b]" />
                Call Direction
              </label>
              <SearchableSelect
                value={draftFilters.direction}
                onValueChange={(val) => updateDraftFilter('direction', val as 'all' | 'inbound' | 'outbound')}
                options={DIRECTION_OPTIONS}
                sortAlphabetically={false}
                placeholder="All Directions"
              />
            </div>

            {/* User Role & User (Telephony) — Managers / Admins only */}
            {canSeeAllCalls && (
              <>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-[#095c7b]" />
                    Role
                  </label>
                  <MultiSelectCombobox
                    options={roleOptions}
                    selected={draftFilters.roles}
                    onSelectedChange={(val) => updateDraftFilter('roles', val)}
                    placeholder="All Roles"
                    searchPlaceholder="Search role..."
                    showBulkActions
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-[#095c7b]" />
                    User (Telephony)
                  </label>
                  <MultiSelectCombobox
                    options={userOptions}
                    selected={draftFilters.userIds}
                    onSelectedChange={(val) => updateDraftFilter('userIds', val)}
                    placeholder="All Telephony Users"
                    searchPlaceholder="Search user..."
                    showBulkActions
                  />
                </div>
              </>
            )}

            {/* Provider */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#095c7b]" />
                Provider
              </label>
              <SearchableSelect
                value={draftFilters.provider}
                onValueChange={(val) => updateDraftFilter('provider', val as 'all' | 'aircall' | 'dialpad' | 'telcode' | '8x8')}
                options={PROVIDER_OPTIONS}
                sortAlphabetically={false}
                placeholder="All Providers"
              />
            </div>

            {/* Call Outcome */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#095c7b]" />
                Call Outcome
              </label>
              <SearchableSelect
                value={draftFilters.callStatus}
                onValueChange={(val) =>
                  updateDraftFilter('callStatus', val as 'all' | 'answered' | 'missed' | 'outbound_unanswered' | 'unaddressed')
                }
                options={STATUS_OPTIONS}
                sortAlphabetically={false}
                placeholder="All Outcomes"
              />
            </div>

            {/* Office Hours */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Moon className="h-3.5 w-3.5 text-[#095c7b]" />
                Office Hours
              </label>
              <SearchableSelect
                value={draftFilters.officeHours}
                onValueChange={(val) =>
                  updateDraftFilter('officeHours', (val as 'all' | 'after_hours' | 'office_hours') || 'all')
                }
                options={OFFICE_HOURS_OPTIONS}
                sortAlphabetically={false}
                placeholder="All Hours"
              />
            </div>

            {/* IVR / Auto Attendant Option */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-[#095c7b]" />
                IVR Option
              </label>
              <SearchableSelect
                value={draftFilters.ivrOption}
                onValueChange={(val) => updateDraftFilter('ivrOption', val || 'all')}
                options={ivrFilterOptions}
                sortAlphabetically={false}
                placeholder="All IVR Options"
              />
            </div>

            {/* Search & Apply */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-[#095c7b]" />
                Search Caller / Lead
              </label>
              <div className="flex items-center gap-2">
                <Input
                  value={draftFilters.searchQuery}
                  onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                  placeholder="Number, lead, user..."
                  className="h-9 bg-white text-xs"
                />
              </div>
            </div>
          </div>

          <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>
                Showing <strong className="text-slate-900 tabular-nums">{filteredCalls.length}</strong> calls
              </span>
              {reportData && (
                <>
                  <span className="text-slate-300">•</span>
                  <span>
                    <strong className="text-slate-900 tabular-nums">{reportData.summary.activeTelephonyUsersCount}</strong>{' '}
                    users with telephony accounts
                  </span>
                  <span className="text-slate-300">•</span>
                  <span>
                    <strong className="text-slate-900 tabular-nums">{reportData.linesBreakdown.length}</strong> phone lines
                  </span>
                </>
              )}
            </div>

            <ApplyFiltersButton
              onApply={handleApply}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading || isRefreshing}
              onReset={handleReset}
              showPendingHint
            />
          </div>
        </section>

        {/* Mode Switcher & Quick View Presets */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center bg-white border border-[#1A3D33]/10 p-1 rounded-xl shadow-sm" role="tablist" aria-label="View mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'reporting'}
              onClick={() => setViewMode('reporting')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3.5 py-1.5 transition-colors cursor-pointer',
                viewMode === 'reporting'
                  ? 'bg-[#095c7b] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              )}
            >
              <BarChart2 className="h-3.5 w-3.5" />
              Reporting
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'logs'}
              onClick={() => setViewMode('logs')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold px-3.5 py-1.5 transition-colors cursor-pointer tabular-nums',
                viewMode === 'logs'
                  ? 'bg-[#095c7b] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              )}
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Full-Screen Call Logs ({filteredCalls.length.toLocaleString()})
            </button>
          </div>

          {/* Quick View Presets (All Calls / Missed Calls / After Office Hours) */}
          <div className="flex flex-wrap items-center gap-1.5 bg-white border border-[#1A3D33]/10 p-1 rounded-xl shadow-sm">
            <Button
              type="button"
              size="sm"
              variant={appliedFilters.callStatus === 'all' && appliedFilters.officeHours === 'all' ? 'default' : 'ghost'}
              onClick={() => {
                updateDraftFilter('callStatus', 'all');
                updateDraftFilter('officeHours', 'all');
                applyFilters((prev) => ({ ...prev, callStatus: 'all', officeHours: 'all' }));
                setCurrentPage(1);
              }}
              className={cn(
                'h-7 px-2.5 text-xs font-semibold rounded-lg',
                appliedFilters.callStatus === 'all' && appliedFilters.officeHours === 'all'
                  ? 'bg-[#095c7b] text-white hover:bg-[#07475f]'
                  : 'text-slate-600'
              )}
            >
              All Calls
            </Button>
            <Button
              type="button"
              size="sm"
              variant={appliedFilters.callStatus === 'missed' ? 'default' : 'ghost'}
              onClick={() => {
                updateDraftFilter('callStatus', 'missed');
                applyFilters((prev) => ({ ...prev, callStatus: 'missed' }));
                setCurrentPage(1);
              }}
              className={cn(
                'h-7 px-2.5 text-xs font-semibold rounded-lg',
                appliedFilters.callStatus === 'missed'
                  ? 'bg-rose-600 text-white hover:bg-rose-700'
                  : 'text-slate-600'
              )}
            >
              <PhoneMissed className="h-3.5 w-3.5 mr-1" />
              Missed Calls
            </Button>
            <Button
              type="button"
              size="sm"
              variant={appliedFilters.officeHours === 'after_hours' ? 'default' : 'ghost'}
              onClick={() => {
                const next = appliedFilters.officeHours === 'after_hours' ? 'all' : 'after_hours';
                updateDraftFilter('officeHours', next);
                applyFilters((prev) => ({ ...prev, officeHours: next }));
                setCurrentPage(1);
              }}
              className={cn(
                'h-7 px-2.5 text-xs font-semibold rounded-lg',
                appliedFilters.officeHours === 'after_hours'
                  ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                  : 'text-slate-600'
              )}
            >
              <Moon className="h-3.5 w-3.5 mr-1" />
              After Office Hours
            </Button>
          </div>
        </div>

        {/* FULL-SCREEN LOGS MODE: Slim Summary Bar */}
        {viewMode === 'logs' && summary && (
          <div className={cn(CARD_CLASS, 'px-4 py-2.5 flex flex-wrap items-center justify-between gap-3')}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular-nums">
              <span className="text-slate-600">
                Total: <strong className="text-slate-900">{summary.totalCalls.toLocaleString()}</strong>
              </span>
              <span className="text-slate-600">
                Inbound: <strong className="text-emerald-700">{summary.totalInbound.toLocaleString()} ({summary.answerRate}%)</strong>
              </span>
              <span className="text-slate-600">
                Outbound:{' '}
                <strong className="text-[#095c7b]">
                  {summary.totalOutbound.toLocaleString()} (
                  {summary.totalOutbound > 0
                    ? Math.round((summary.outboundConnected / summary.totalOutbound) * 1000) / 10
                    : 0}
                  %)
                </strong>
              </span>
              <span className="text-slate-600">
                Unaddressed Missed:{' '}
                <strong className={summary.unreturnedCount > 0 ? 'text-rose-600' : 'text-emerald-700'}>
                  {summary.unreturnedCount.toLocaleString()}
                </strong>
              </span>
              <span className="text-slate-600">
                Talk Time: <strong className="text-slate-900">{formatDuration(summary.totalDurationSeconds)}</strong>
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setViewMode('reporting')}
              className="h-7 px-2.5 text-xs font-semibold text-[#095c7b] hover:bg-[#095c7b]/10"
            >
              <Minimize2 className="h-3.5 w-3.5 mr-1.5" />
              Back to Reporting
            </Button>
          </div>
        )}

        {/* REPORTING MODE */}
        {viewMode === 'reporting' && loading ? (
          <UnifiedLoaderCard
            mode="inline"
            minHeight="min-h-[45vh]"
            message="Refreshing call intelligence & reporting..."
          />
        ) : viewMode === 'reporting' && (
          <div className="space-y-5">
            {/* Executive KPI Strip (Single-row segmented strip: click any metric to scope & scroll to Call Logs) */}
            {summary ? (
              (() => {
                const outboundRate =
                  summary.totalOutbound > 0
                    ? Math.round((summary.outboundConnected / summary.totalOutbound) * 1000) / 10
                    : 0;
                return (
                  <div className={cn(CARD_CLASS, 'grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 overflow-hidden')}>
                    <button
                      type="button"
                      onClick={() => handleDrillToKpi('all')}
                      className="p-4 text-left group hover:bg-[#095c7b]/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <span>Total Calls</span>
                        <PhoneCall className="h-3.5 w-3.5 text-[#095c7b]" />
                      </div>
                      <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                        <AnimatedMetric value={summary.totalCalls} />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <span>{summary.totalInbound} in · {summary.totalOutbound} out</span>
                        <ArrowDown className="h-3 w-3 text-[#095c7b] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDrillToKpi('answered')}
                      className="p-4 text-left group hover:bg-emerald-50/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <span>Inbound Activity</span>
                        <PhoneIncoming className="h-3.5 w-3.5 text-emerald-600" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="text-2xl font-bold text-slate-900 tabular-nums">
                          <AnimatedMetric value={summary.totalInbound} />
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[11px] font-semibold px-1.5 py-0 leading-5 border-emerald-200 bg-emerald-50 text-emerald-800 tabular-nums"
                        >
                          {summary.answerRate}% ans
                        </Badge>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <span>{summary.inboundAnswered} ans · {summary.inboundMissed} missed</span>
                        <ArrowDown className="h-3 w-3 text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDrillToKpi('outbound')}
                      className="p-4 text-left group hover:bg-[#095c7b]/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <span>Outbound Activity</span>
                        <PhoneOutgoing className="h-3.5 w-3.5 text-[#095c7b]" />
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <span className="text-2xl font-bold text-slate-900 tabular-nums">
                          <AnimatedMetric value={summary.totalOutbound} />
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[11px] font-semibold px-1.5 py-0 leading-5 border-[#095c7b]/25 bg-[#095c7b]/10 text-[#095c7b] tabular-nums"
                        >
                          {outboundRate}% conn
                        </Badge>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <span>{summary.outboundConnected} conn · {summary.outboundUnanswered} unans</span>
                        <ArrowDown className="h-3 w-3 text-[#095c7b] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDrillToKpi('unaddressed')}
                      className="p-4 text-left group hover:bg-rose-50/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <span>Unaddressed Missed</span>
                        <PhoneMissed className="h-3.5 w-3.5 text-rose-600" />
                      </div>
                      <div
                        className={cn(
                          'mt-1.5 text-2xl font-bold tabular-nums',
                          summary.unreturnedCount > 0 ? 'text-rose-600' : 'text-emerald-700'
                        )}
                      >
                        <AnimatedMetric value={summary.unreturnedCount} />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <span>{summary.followupRate}% follow-up · {summary.resolvedCount} resolved</span>
                        <ArrowDown className="h-3 w-3 text-rose-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDrillToKpi('duration')}
                      className="p-4 col-span-2 lg:col-span-1 text-left group hover:bg-[#095c7b]/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <span>Total Talk Time</span>
                        <Clock className="h-3.5 w-3.5 text-[#095c7b]" />
                      </div>
                      <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                        {formatDuration(summary.totalDurationSeconds)}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <span>Avg {formatDuration(summary.avgDurationSeconds)} / call</span>
                        <ArrowDown className="h-3 w-3 text-[#095c7b] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                      </div>
                    </button>
                  </div>
                );
              })()
            ) : null}

            {/* Reporting Bento Row 1: Hourly & Daily Trends (Side-by-Side) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Hourly Call Distribution (Sydney Time)</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Inbound answered, inbound missed, and outbound volume by hour
                  </p>
                </div>
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analyticsData.hourly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#475569' }} axisLine={false} tickLine={false} interval={1} />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                      <ChartTooltip {...CHART_TOOLTIP_PROPS} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="inboundAnswered" name="Inbound Answered" stackId="a" fill="#10b981" />
                      <Bar dataKey="inboundMissed" name="Inbound Missed" stackId="a" fill="#ef4444" />
                      <Bar dataKey="outboundCount" name="Outbound" fill="#095c7b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Daily Call Volume (Oldest to Latest)</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Inbound, outbound, and missed calls by date
                  </p>
                </div>
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analyticsData.dayOfWeek}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis
                        dataKey="day"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={false}
                        tickLine={false}
                        interval={analyticsData.dayOfWeek.length <= 14 ? 0 : 'preserveStartEnd'}
                        angle={analyticsData.dayOfWeek.length > 8 ? -25 : 0}
                        textAnchor={analyticsData.dayOfWeek.length > 8 ? 'end' : 'middle'}
                        height={analyticsData.dayOfWeek.length > 8 ? 44 : 28}
                      />
                      <YAxis tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                      <ChartTooltip {...CHART_TOOLTIP_PROPS} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="inboundCount" name="Inbound" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="outboundCount" name="Outbound" fill="#095c7b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="missedCount" name="Missed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Reporting Bento Row 2: Direction & Health Mix + Call Volume by Role + Top Talk Time */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className={cn(CARD_CLASS, 'p-5 flex flex-col justify-between')}>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Inbound vs. Outbound Calls</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {analyticsData.totalInbound} inbound vs. {analyticsData.totalOutbound} outbound across active filters
                  </p>
                </div>
                {analyticsData.directionPie.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">No calls in this selection.</p>
                ) : (
                  <div className="h-[195px] w-full my-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analyticsData.directionPie}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={76}
                          paddingAngle={2}
                        >
                          {analyticsData.directionPie.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <ChartTooltip />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-100 text-xs tabular-nums">
                  <div>
                    <div className="text-slate-500 text-[11px]">Main AA Drop-Offs</div>
                    <div className="font-bold text-slate-900">
                      {analyticsData.aaDropOffCount}{' '}
                      <span className="font-normal text-slate-500">
                        ({analyticsData.aaTotalCount > 0 ? `${Math.round((analyticsData.aaDropOffCount / analyticsData.aaTotalCount) * 1000) / 10}%` : '0%'})
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px]">After-Hours Calls</div>
                    <div className="font-bold text-slate-900">
                      {summary?.outOfHoursTotal ?? 0}{' '}
                      <span className="font-normal text-slate-500">
                        ({summary && summary.totalCalls > 0 ? `${Math.round((summary.outOfHoursTotal / summary.totalCalls) * 100)}%` : '0%'})
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Call Volume by Role</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Inbound answered, inbound missed, and outbound grouped by role
                  </p>
                </div>
                {analyticsData.roleBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">No role data in this selection.</p>
                ) : (
                  <div className="h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={analyticsData.roleBreakdown}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={132}
                          interval={0}
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip {...CHART_TOOLTIP_PROPS} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="Inbound Answered" stackId="in" fill="#10b981" />
                        <Bar dataKey="Inbound Missed" stackId="in" fill="#ef4444" radius={[0, 4, 4, 0]} />
                        <Bar dataKey="Outbound" fill="#095c7b" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Top Talk Time by User (Minutes)</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Total call duration across inbound and outbound calls
                  </p>
                </div>
                {analyticsData.topTalkTime.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">No talk time recorded in this selection.</p>
                ) : (
                  <div className="h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analyticsData.topTalkTime} layout="vertical" margin={{ left: 8, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                        <ChartTooltip />
                        <Bar dataKey="Minutes" fill="#095c7b" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Reporting Bento Row 3: Top Inbound Answerers & Top Outbound Callers (Managers / Admins only) */}
            {canSeeAllCalls && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Top Inbound Call Answerers</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Users ranked by inbound calls answered (including missed calls)
                  </p>
                </div>
                {analyticsData.topInboundAnswerers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">No inbound calls in this selection.</p>
                ) : (
                  <div className="h-[270px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analyticsData.topInboundAnswerers} layout="vertical" margin={{ left: 8, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                        <ChartTooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="Answered" stackId="a" fill="#10b981" />
                        <Bar dataKey="Missed" stackId="a" fill="#ef4444" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="mb-3">
                  <h2 className="text-sm font-bold text-slate-900">Top Outbound Callers</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Users ranked by total outbound calls made (connected vs. unanswered)
                  </p>
                </div>
                {analyticsData.topOutboundCallers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-14 text-center">No outbound calls in this selection.</p>
                ) : (
                  <div className="h-[270px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analyticsData.topOutboundCallers} layout="vertical" margin={{ left: 8, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                        <ChartTooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="Connected" stackId="a" fill="#095c7b" />
                        <Bar dataKey="Unanswered" stackId="a" fill="#94a3b8" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
            )}

            {/* Reporting Bento Row 2: Unified Team & Extension Performance (Managers / Admins only) */}
            {canSeeAllCalls && (
            <div className={cn(CARD_CLASS, 'overflow-hidden')}>
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Team &amp; Extension Performance (
                    {teamScope === 'lines'
                      ? analyticsData.extensionSummary.filter((ext) => {
                          const q = userSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            ext.lineName.toLowerCase().includes(q) ||
                            ext.lineDigits.toLowerCase().includes(q) ||
                            ext.owner.toLowerCase().includes(q)
                          );
                        }).length
                      : filteredUsersBreakdown.length}
                    )
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Click any row to scope the Individual Call Logs below.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'users', label: 'Users' },
                        { id: 'queues', label: 'Queues' },
                        { id: 'lines', label: 'By Line' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTeamScope(opt.id)}
                        className={cn(
                          'px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap',
                          teamScope === opt.id
                            ? 'bg-white text-[#095c7b] shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-60">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, queue, or ext..."
                      className="pl-8 h-8 text-xs bg-white"
                    />
                  </div>
                  <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setUserView('table')}
                      className={cn(
                        'px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer',
                        userView === 'table' ? 'bg-white text-[#095c7b] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      Table
                    </button>
                    <button
                      type="button"
                      onClick={() => setUserView('chart')}
                      className={cn(
                        'px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer',
                        userView === 'chart' ? 'bg-white text-[#095c7b] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      Chart
                    </button>
                  </div>
                </div>
              </div>

              {teamScope === 'lines' ? (
                (() => {
                  const q = userSearch.trim().toLowerCase();
                  const mult = teamSortDir === 'desc' ? -1 : 1;
                  const filteredLines = analyticsData.extensionSummary
                    .filter((ext) => {
                      if (!q) return true;
                      return (
                        ext.lineName.toLowerCase().includes(q) ||
                        ext.lineDigits.toLowerCase().includes(q) ||
                        ext.owner.toLowerCase().includes(q)
                      );
                    })
                    .sort((a, b) => {
                      const val = (item: typeof a) => {
                        switch (teamSortKey) {
                          case 'inboundAnswered':
                            return item.inboundAnswered;
                          case 'inboundMissed':
                            return item.inboundMissed;
                          case 'outboundTotal':
                            return item.outboundTotal;
                          case 'outboundConnected':
                            return item.outboundConnected;
                          case 'duration':
                            return item.durationSeconds;
                          case 'answerRate':
                            return item.inboundTotal > 0 ? item.answerRate : -1;
                          case 'outboundConnectRate':
                            return item.outboundTotal > 0 ? item.outboundConnectRate : -1;
                          case 'totalCalls':
                          default:
                            return item.total;
                        }
                      };
                      const diff = val(a) - val(b);
                      if (diff !== 0) return diff * mult;
                      return a.lineName.localeCompare(b.lineName);
                    });

                  if (userView === 'chart') {
                    return (
                      <div className="p-5">
                        {filteredLines.length === 0 ? (
                          <p className="text-xs text-slate-500 py-10 text-center">No extension activity in this selection.</p>
                        ) : (
                          <div className="h-[280px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart
                                data={filteredLines.slice(0, 12)}
                                layout="vertical"
                                margin={{ left: 16, right: 16 }}
                              >
                                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                                <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                                <YAxis
                                  type="category"
                                  dataKey="lineName"
                                  width={150}
                                  tick={{ fontSize: 11, fill: '#334155' }}
                                  axisLine={false}
                                  tickLine={false}
                                />
                                <ChartTooltip />
                                <Legend wrapperStyle={{ fontSize: 12 }} />
                                <Bar dataKey="inboundAnswered" name="Inbound Answered" stackId="a" fill="#10b981" />
                                <Bar dataKey="inboundMissed" name="Inbound Missed" stackId="a" fill="#ef4444" />
                                <Bar dataKey="outboundConnected" name="Outbound Connected" stackId="a" fill="#095c7b" />
                                <Bar dataKey="outboundUnanswered" name="Outbound Unanswered" stackId="a" fill="#94a3b8" radius={[0, 4, 4, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        )}
                      </div>
                    );
                  }

                  return (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
                          <TableRow className="hover:bg-transparent">
                            <TableHead className="py-3 pl-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                              Extension / Line
                            </TableHead>
                            <TableHead className="py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                              Owner
                            </TableHead>
                            {(
                              [
                                { key: 'totalCalls', label: 'Total' },
                                { key: 'inboundAnswered', label: 'Inb. Ans' },
                                { key: 'inboundMissed', label: 'Inb. Missed' },
                                { key: 'outboundTotal', label: 'Outbound' },
                                { key: 'outboundConnected', label: 'Out. Conn' },
                                { key: 'duration', label: 'Talk Time' },
                                { key: 'answerRate', label: 'Inb. Rate' },
                                { key: 'outboundConnectRate', label: 'Out. Rate' },
                              ] as const
                            ).map((col) => (
                              <TableHead
                                key={col.key}
                                onClick={() => toggleTeamSort(col.key)}
                                className={cn(
                                  'py-3 text-[11px] font-semibold uppercase tracking-wider text-right whitespace-nowrap cursor-pointer select-none transition-colors hover:text-slate-900',
                                  teamSortKey === col.key ? 'text-[#095c7b]' : 'text-slate-500'
                                )}
                              >
                                <span className="inline-flex items-center justify-end gap-1">
                                  {col.label}
                                  <ArrowUpDown className="h-3 w-3 opacity-70" />
                                </span>
                              </TableHead>
                            ))}
                            <TableHead className="py-3 pr-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">
                              Logs
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="divide-y divide-slate-100">
                          {loading ? (
                            Array.from({ length: 5 }).map((_, i) => (
                              <TableRow key={i}>
                                <TableCell colSpan={11}>
                                  <Skeleton className="h-8 w-full" />
                                </TableCell>
                              </TableRow>
                            ))
                          ) : filteredLines.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={11} className="text-center py-10 text-sm text-slate-500">
                                No extension activity matching your filter.
                              </TableCell>
                            </TableRow>
                          ) : (
                            <>
                              {filteredLines.map((ext) => (
                                <TableRow
                                  key={ext.lineKey}
                                  onClick={() => handleDrillToLine(ext.lineKey)}
                                  className="group hover:bg-[#095c7b]/[0.03] cursor-pointer transition-colors"
                                >
                                  <TableCell className="py-3 pl-5">
                                    <div className="font-semibold text-slate-900 text-[13px] leading-snug">{ext.lineName}</div>
                                    {ext.lineDigits && (
                                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">{ext.lineDigits}</div>
                                    )}
                                  </TableCell>
                                  <TableCell className="py-3 text-xs text-slate-700 whitespace-nowrap">{ext.owner}</TableCell>
                                  <TableCell className="py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                    {ext.total}
                                  </TableCell>
                                  <TableCell className="py-3 text-right font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                                    {ext.inboundAnswered}
                                  </TableCell>
                                  <TableCell className="py-3 text-right font-medium tabular-nums whitespace-nowrap">
                                    <span className={ext.inboundMissed > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}>
                                      {ext.inboundMissed}
                                    </span>
                                  </TableCell>
                                  <TableCell className="py-3 text-right font-medium text-[#095c7b] tabular-nums whitespace-nowrap">
                                    {ext.outboundTotal}
                                  </TableCell>
                                  <TableCell className="py-3 text-right text-slate-700 tabular-nums whitespace-nowrap">
                                    {ext.outboundConnected}
                                  </TableCell>
                                  <TableCell className="py-3 text-right text-slate-700 tabular-nums whitespace-nowrap">
                                    {formatDuration(ext.durationSeconds)}
                                  </TableCell>
                                  <TableCell className="py-3 text-right tabular-nums whitespace-nowrap">
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        'text-[11px] font-semibold',
                                        ext.inboundTotal === 0
                                          ? 'border-slate-200 text-slate-400'
                                          : ext.answerRate >= 80
                                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                          : ext.answerRate >= 50
                                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                                          : 'border-rose-200 bg-rose-50 text-rose-800'
                                      )}
                                    >
                                      {ext.inboundTotal > 0 ? `${ext.answerRate}%` : '—'}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="py-3 text-right tabular-nums whitespace-nowrap">
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        'text-[11px] font-semibold',
                                        ext.outboundTotal === 0
                                          ? 'border-slate-200 text-slate-400'
                                          : ext.outboundConnectRate >= 70
                                          ? 'border-[#095c7b]/30 bg-[#095c7b]/10 text-[#095c7b]'
                                          : ext.outboundConnectRate >= 40
                                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                                          : 'border-rose-200 bg-rose-50 text-rose-800'
                                      )}
                                    >
                                      {ext.outboundTotal > 0 ? `${ext.outboundConnectRate}%` : '—'}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="py-3 pr-5 text-right whitespace-nowrap">
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDrillToLine(ext.lineKey);
                                      }}
                                      className="text-xs font-medium text-[#095c7b] hover:text-[#07475f] hover:bg-[#095c7b]/10 h-7 px-2.5"
                                    >
                                      Inspect
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              ))}
                              {(() => {
                                const totCalls = filteredLines.reduce((s, r) => s + r.total, 0);
                                const totInAns = filteredLines.reduce((s, r) => s + r.inboundAnswered, 0);
                                const totInMiss = filteredLines.reduce((s, r) => s + r.inboundMissed, 0);
                                const totIn = totInAns + totInMiss;
                                const totOut = filteredLines.reduce((s, r) => s + r.outboundTotal, 0);
                                const totOutConn = filteredLines.reduce((s, r) => s + r.outboundConnected, 0);
                                const totDur = filteredLines.reduce((s, r) => s + r.durationSeconds, 0);
                                const inRate = totIn > 0 ? Math.round((totInAns / totIn) * 1000) / 10 : 0;
                                const outRate = totOut > 0 ? Math.round((totOutConn / totOut) * 1000) / 10 : 0;
                                return (
                                  <TableRow className="bg-slate-50/90 font-semibold border-t border-slate-200 hover:bg-slate-50/90">
                                    <TableCell colSpan={2} className="py-2.5 pl-5 text-xs uppercase tracking-wider text-slate-600">
                                      Total ({filteredLines.length} lines)
                                    </TableCell>
                                    <TableCell className="py-2.5 text-right text-slate-900 tabular-nums">{totCalls}</TableCell>
                                    <TableCell className="py-2.5 text-right text-emerald-700 tabular-nums">{totInAns}</TableCell>
                                    <TableCell className="py-2.5 text-right text-rose-600 tabular-nums">{totInMiss}</TableCell>
                                    <TableCell className="py-2.5 text-right text-[#095c7b] tabular-nums">{totOut}</TableCell>
                                    <TableCell className="py-2.5 text-right text-slate-700 tabular-nums">{totOutConn}</TableCell>
                                    <TableCell className="py-2.5 text-right text-slate-700 tabular-nums whitespace-nowrap">{formatDuration(totDur)}</TableCell>
                                    <TableCell className="py-2.5 text-right text-slate-700 tabular-nums">{totIn > 0 ? `${inRate}%` : '—'}</TableCell>
                                    <TableCell className="py-2.5 text-right text-slate-700 tabular-nums">{totOut > 0 ? `${outRate}%` : '—'}</TableCell>
                                    <TableCell className="py-2.5 pr-5" />
                                  </TableRow>
                                );
                              })()}
                            </>
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  );
                })()
              ) : userView === 'chart' ? (
                <div className="p-5">
                  {userChartData.length === 0 ? (
                    <p className="text-xs text-slate-500 py-10 text-center">No user activity in this selection.</p>
                  ) : (
                    <div className="h-[280px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={userChartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                          <YAxis tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                          <ChartTooltip />
                          <Legend wrapperStyle={{ fontSize: 12 }} />
                          <Bar dataKey="Inbound Answered" stackId="in" fill="#10b981" />
                          <Bar dataKey="Inbound Missed" stackId="in" fill="#ef4444" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="Outbound Connected" stackId="out" fill="#095c7b" />
                          <Bar dataKey="Outbound Unanswered" stackId="out" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="py-3 pl-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                          User / Queue
                        </TableHead>
                        {(
                          [
                            { key: 'totalCalls', label: 'Total' },
                            { key: 'inboundAnswered', label: 'Inb. Ans' },
                            { key: 'inboundMissed', label: 'Inb. Missed' },
                            { key: 'outboundTotal', label: 'Outbound' },
                            { key: 'outboundConnected', label: 'Out. Conn' },
                            { key: 'duration', label: 'Talk Time' },
                            { key: 'answerRate', label: 'Inb. Rate' },
                            { key: 'outboundConnectRate', label: 'Out. Rate' },
                          ] as const
                        ).map((col) => (
                          <TableHead
                            key={col.key}
                            onClick={() => toggleTeamSort(col.key)}
                            className={cn(
                              'py-3 text-[11px] font-semibold uppercase tracking-wider text-right whitespace-nowrap cursor-pointer select-none transition-colors hover:text-slate-900',
                              teamSortKey === col.key ? 'text-[#095c7b]' : 'text-slate-500'
                            )}
                          >
                            <span className="inline-flex items-center justify-end gap-1">
                              {col.label}
                              <ArrowUpDown className="h-3 w-3 opacity-70" />
                            </span>
                          </TableHead>
                        ))}
                        <TableHead className="py-3 pr-5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">
                          Logs
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-slate-100">
                      {loading ? (
                        Array.from({ length: 5 }).map((_, i) => (
                          <TableRow key={i}>
                            <TableCell colSpan={10}>
                              <Skeleton className="h-8 w-full" />
                            </TableCell>
                          </TableRow>
                        ))
                      ) : filteredUsersBreakdown.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={10} className="text-center py-10 text-sm text-slate-500">
                            No users or extensions matching your filter.
                          </TableCell>
                        </TableRow>
                      ) : (
                        <>
                          {filteredUsersBreakdown.map((u: UserCallMetric) => (
                            <TableRow
                              key={u.uid}
                              onClick={() =>
                                u.isQueueOrExtension && u.lineKey
                                  ? handleDrillToLine(u.lineKey)
                                  : handleDrillToUser(u.uid)
                              }
                              className="group hover:bg-[#095c7b]/[0.03] cursor-pointer transition-colors"
                            >
                              <TableCell className="py-3 pl-5">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-slate-900 text-[13px] leading-snug">{u.displayName}</span>
                                  {u.isQueueOrExtension && (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] font-medium px-1.5 py-0 leading-4 bg-amber-50 text-amber-800 border-amber-200"
                                    >
                                      {u.role === 'IVR Queue' ? 'Queue' : 'Ext'}
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                  {u.role}
                                  {u.eightByEightPhoneNumber ? ` · ${u.eightByEightPhoneNumber}` : ''}
                                </div>
                                {u.answeredByBreakdown && u.answeredByBreakdown.length > 0 && (
                                  <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                                    <Popover>
                                      <PopoverTrigger asChild>
                                        <button
                                          type="button"
                                          className="group/ans inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50/90 pl-1 pr-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-[#095c7b]/35 hover:bg-[#095c7b]/[0.06] hover:text-[#095c7b] transition-colors cursor-pointer"
                                        >
                                          <span className="inline-flex -space-x-1.5 shrink-0">
                                            {u.answeredByBreakdown.slice(0, 3).map((rep, idx) => {
                                              const initials = rep.name
                                                .split(/\s+/)
                                                .slice(0, 2)
                                                .map((p) => p[0]?.toUpperCase() || '')
                                                .join('');
                                              const tone =
                                                idx === 0
                                                  ? 'bg-[#095c7b] text-white'
                                                  : idx === 1
                                                  ? 'bg-emerald-600 text-white'
                                                  : 'bg-slate-600 text-white';
                                              return (
                                                <span
                                                  key={rep.uid || rep.name}
                                                  className={cn(
                                                    'inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold ring-1 ring-white',
                                                    tone
                                                  )}
                                                >
                                                  {initials || '?'}
                                                </span>
                                              );
                                            })}
                                          </span>
                                          <span className="tabular-nums truncate max-w-[190px]">
                                            {u.answeredByBreakdown
                                              .slice(0, 2)
                                              .map((a) => `${a.name.split(' ')[0]} ${a.count}`)
                                              .join(' · ')}
                                            {u.answeredByBreakdown.length > 2
                                              ? ` +${u.answeredByBreakdown.length - 2}`
                                              : ''}
                                          </span>
                                          <ChevronDown className="h-3 w-3 opacity-60 group-hover/ans:opacity-100 shrink-0" />
                                        </button>
                                      </PopoverTrigger>
                                      <PopoverContent align="start" className="w-80 p-0 bg-white shadow-lg border-slate-200 overflow-hidden">
                                        <div className="px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between gap-2">
                                          <div className="min-w-0">
                                            <div className="text-xs font-semibold text-slate-900 truncate">
                                              Answered by Rep
                                            </div>
                                            <div className="text-[11px] text-slate-500 truncate">
                                              {u.displayName}
                                            </div>
                                          </div>
                                          <Badge
                                            variant="outline"
                                            className="text-[11px] font-semibold bg-emerald-50 text-emerald-800 border-emerald-200 tabular-nums shrink-0"
                                          >
                                            {u.inboundAnswered} ans
                                          </Badge>
                                        </div>
                                        <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                                          {u.answeredByBreakdown.map((rep) => {
                                            const pct =
                                              u.inboundAnswered > 0
                                                ? Math.round((rep.count / u.inboundAnswered) * 100)
                                                : 0;
                                            const initials = rep.name
                                              .split(/\s+/)
                                              .slice(0, 2)
                                              .map((p) => p[0]?.toUpperCase() || '')
                                              .join('');
                                            return (
                                              <div
                                                key={rep.uid || rep.name}
                                                className="px-3.5 py-2.5 hover:bg-slate-50/80 transition-colors"
                                              >
                                                <div className="flex items-center justify-between gap-2">
                                                  <div className="flex items-center gap-2 min-w-0">
                                                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#095c7b]/10 text-[#095c7b] text-[10px] font-bold shrink-0">
                                                      {initials || '?'}
                                                    </span>
                                                    <span className="text-xs font-semibold text-slate-900 truncate">
                                                      {rep.name}
                                                    </span>
                                                  </div>
                                                  <div className="flex items-center gap-2 shrink-0">
                                                    <span className="text-xs font-semibold text-slate-700 tabular-nums">
                                                      {rep.count}{' '}
                                                      <span className="text-[11px] font-normal text-slate-500">
                                                        ({pct}%)
                                                      </span>
                                                    </span>
                                                    {rep.uid && (
                                                      <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        onClick={() => handleDrillToUser(rep.uid!)}
                                                        className="h-6 px-2 text-[11px] font-medium text-[#095c7b] hover:bg-[#095c7b]/10"
                                                      >
                                                        Inspect
                                                      </Button>
                                                    )}
                                                  </div>
                                                </div>
                                                <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                                  <div
                                                    className="h-full rounded-full bg-emerald-500 transition-all"
                                                    style={{ width: `${Math.max(pct, 3)}%` }}
                                                  />
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                <div>{u.totalCalls}</div>
                                {(u.ringAttempts || 0) > u.totalCalls && (
                                  <div className="text-[10px] font-medium text-amber-700">
                                    {u.ringAttempts} rang
                                  </div>
                                )}
                              </TableCell>
                              <TableCell className="py-3 text-right font-medium text-emerald-700 tabular-nums whitespace-nowrap">
                                {u.inboundAnswered}
                              </TableCell>
                              <TableCell className="py-3 text-right font-medium tabular-nums whitespace-nowrap">
                                <span className={u.inboundMissed > 0 ? 'text-rose-600 font-semibold' : 'text-slate-400'}>
                                  {u.inboundMissed}
                                </span>
                              </TableCell>
                              <TableCell className="py-3 text-right font-medium text-[#095c7b] tabular-nums whitespace-nowrap">
                                {u.outboundTotal}
                              </TableCell>
                              <TableCell className="py-3 text-right text-slate-700 tabular-nums whitespace-nowrap">
                                {u.outboundConnected}
                              </TableCell>
                              <TableCell className="py-3 text-right text-slate-700 tabular-nums whitespace-nowrap">
                                {formatDuration(u.totalDurationSeconds)}
                              </TableCell>
                              <TableCell className="py-3 text-right tabular-nums whitespace-nowrap">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'text-[11px] font-semibold',
                                    u.inboundTotal === 0
                                      ? 'border-slate-200 text-slate-400'
                                      : u.answerRate >= 80
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : u.answerRate >= 50
                                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                                      : 'border-rose-200 bg-rose-50 text-rose-800'
                                  )}
                                >
                                  {u.inboundTotal > 0 ? `${u.answerRate}%` : '—'}
                                </Badge>
                              </TableCell>
                              <TableCell className="py-3 text-right tabular-nums whitespace-nowrap">
                                {(() => {
                                  const outRate =
                                    u.outboundConnectRate ??
                                    (u.outboundTotal > 0
                                      ? Math.round((u.outboundConnected / u.outboundTotal) * 1000) / 10
                                      : 0);
                                  return (
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        'text-[11px] font-semibold',
                                        u.outboundTotal === 0
                                          ? 'border-slate-200 text-slate-400'
                                          : outRate >= 70
                                          ? 'border-[#095c7b]/30 bg-[#095c7b]/10 text-[#095c7b]'
                                          : outRate >= 40
                                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                                          : 'border-rose-200 bg-rose-50 text-rose-800'
                                      )}
                                    >
                                      {u.outboundTotal > 0 ? `${outRate}%` : '—'}
                                    </Badge>
                                  );
                                })()}
                              </TableCell>
                              <TableCell className="py-3 pr-5 text-right whitespace-nowrap">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (u.isQueueOrExtension && u.lineKey) {
                                      handleDrillToLine(u.lineKey);
                                    } else {
                                      handleDrillToUser(u.uid);
                                    }
                                  }}
                                  className="text-xs font-medium text-[#095c7b] hover:text-[#07475f] hover:bg-[#095c7b]/10 h-7 px-2.5"
                                >
                                  Inspect
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))}
                          {(() => {
                            const totCalls = filteredUsersBreakdown.reduce((s, r) => s + r.totalCalls, 0);
                            const totInAns = filteredUsersBreakdown.reduce((s, r) => s + r.inboundAnswered, 0);
                            const totInMiss = filteredUsersBreakdown.reduce((s, r) => s + r.inboundMissed, 0);
                            const totIn = totInAns + totInMiss;
                            const totOut = filteredUsersBreakdown.reduce((s, r) => s + r.outboundTotal, 0);
                            const totOutConn = filteredUsersBreakdown.reduce((s, r) => s + r.outboundConnected, 0);
                            const totDur = filteredUsersBreakdown.reduce((s, r) => s + r.totalDurationSeconds, 0);
                            const inRate = totIn > 0 ? Math.round((totInAns / totIn) * 1000) / 10 : 0;
                            const outRate = totOut > 0 ? Math.round((totOutConn / totOut) * 1000) / 10 : 0;
                            return (
                              <TableRow className="bg-slate-50/90 font-semibold border-t border-slate-200 hover:bg-slate-50/90">
                                <TableCell className="py-2.5 pl-5 text-xs uppercase tracking-wider text-slate-600">
                                  Total ({filteredUsersBreakdown.length})
                                </TableCell>
                                <TableCell className="py-2.5 text-right text-slate-900 tabular-nums">{totCalls}</TableCell>
                                <TableCell className="py-2.5 text-right text-emerald-700 tabular-nums">{totInAns}</TableCell>
                                <TableCell className="py-2.5 text-right text-rose-600 tabular-nums">{totInMiss}</TableCell>
                                <TableCell className="py-2.5 text-right text-[#095c7b] tabular-nums">{totOut}</TableCell>
                                <TableCell className="py-2.5 text-right text-slate-700 tabular-nums">{totOutConn}</TableCell>
                                <TableCell className="py-2.5 text-right text-slate-700 tabular-nums whitespace-nowrap">{formatDuration(totDur)}</TableCell>
                                <TableCell className="py-2.5 text-right text-slate-700 tabular-nums">{totIn > 0 ? `${inRate}%` : '—'}</TableCell>
                                <TableCell className="py-2.5 text-right text-slate-700 tabular-nums">{totOut > 0 ? `${outRate}%` : '—'}</TableCell>
                                <TableCell className="py-2.5 pr-5" />
                              </TableRow>
                            );
                          })()}
                        </>
                      )}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
            )}

            {/* Reporting Bento Row 5: Inbound IVR / Auto Attendant Options */}
            <div className={cn(CARD_CLASS, 'p-5')}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Inbound IVR / Auto Attendant Options</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Menu selections on 8×8 Main AA vs. menu drop-offs (click any row to filter Individual Call Logs)
                  </p>
                </div>
                {appliedFilters.ivrOption !== 'all' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => applyFilters((prev) => ({ ...prev, ivrOption: 'all' }))}
                    className="h-7 px-2.5 text-xs"
                  >
                    Clear IVR Filter ({appliedFilters.ivrOption})
                  </Button>
                )}
              </div>
              {analyticsData.ivrBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No Auto Attendant calls recorded in this selection.
                </p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                  <div
                    className="w-full min-h-[260px]"
                    style={{ height: `${Math.max(260, analyticsData.ivrBreakdown.length * 44 + 52)}px` }}
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={analyticsData.ivrBreakdown}
                        layout="vertical"
                        margin={{ left: 12, right: 16, top: 4, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={145}
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="answered" name="Answered" stackId="a" fill="#10b981" />
                        <Bar dataKey="missed" name="Missed / Abandoned" stackId="a" fill="#ef4444" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="overflow-x-auto border border-slate-100 rounded-xl self-start">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="pl-3 pr-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">IVR Option</TableHead>
                          <TableHead className="px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">Calls</TableHead>
                          <TableHead className="px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">Answered</TableHead>
                          <TableHead className="px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">Missed</TableHead>
                          <TableHead className="pl-2 pr-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right whitespace-nowrap">Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="divide-y divide-slate-100">
                        {analyticsData.ivrBreakdown.map((item) => (
                          <TableRow
                            key={item.option}
                            className="cursor-pointer hover:bg-slate-50"
                            onClick={() => handleDrillToIvr(item.option)}
                          >
                            <TableCell className="pl-3 pr-2 text-xs font-semibold text-slate-900 py-2.5">
                              <Badge
                                variant="outline"
                                className={cn(
                                  'text-[11px] whitespace-nowrap',
                                  item.label.endsWith('No Option')
                                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                )}
                              >
                                {item.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="px-2 text-right font-bold text-slate-900 tabular-nums text-xs py-2.5 whitespace-nowrap">
                              {item.count}
                            </TableCell>
                            <TableCell className="px-2 text-right text-emerald-700 font-medium tabular-nums text-xs py-2.5 whitespace-nowrap">
                              {item.answered}
                            </TableCell>
                            <TableCell className="px-2 text-right text-rose-600 font-medium tabular-nums text-xs py-2.5 whitespace-nowrap">
                              {item.missed}
                            </TableCell>
                            <TableCell className="pl-2 pr-3 text-right text-slate-600 tabular-nums text-xs py-2.5 whitespace-nowrap">
                              {item.percentage}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>

            {/* Reporting Bento Row 6: Calls by Source / Workspace */}
            <div className={cn(CARD_CLASS, 'p-5')}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Calls by Source / Workspace</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Calls initiated from or matched to Company Profiles, Lead Profiles, Franchisees / Operators, Ticketing, CS Requests, and Accounts Enquiries (click a row to filter Individual Call Logs)
                  </p>
                </div>
                {appliedFilters.callSource !== 'all' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => applyFilters((prev) => ({ ...prev, callSource: 'all' }))}
                    className="h-7 px-2.5 text-xs"
                  >
                    Clear Source Filter ({appliedFilters.callSource})
                  </Button>
                )}
              </div>
              {analyticsData.callSourceBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">No call source data in this selection.</p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  <div className="h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={analyticsData.callSourceBreakdown}
                        layout="vertical"
                        margin={{ left: 20, right: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                        <YAxis
                          type="category"
                          dataKey="source"
                          width={145}
                          tick={{ fontSize: 11, fill: '#334155' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <ChartTooltip />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="outbound" name="Outbound" stackId="a" fill="#095c7b" />
                        <Bar dataKey="inbound" name="Inbound" stackId="a" fill="#10b981" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="overflow-x-auto border border-slate-100 rounded-xl">
                    <Table>
                      <TableHeader className="bg-slate-50/80">
                        <TableRow>
                          <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Source / Workspace</TableHead>
                          <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Total</TableHead>
                          <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Outbound</TableHead>
                          <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Inbound</TableHead>
                          <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="divide-y divide-slate-100">
                        {analyticsData.callSourceBreakdown.map((item) => (
                          <TableRow
                            key={item.source}
                            className="cursor-pointer hover:bg-slate-50"
                            onClick={() => handleDrillToSource(item.source)}
                          >
                            <TableCell className="text-xs font-semibold text-slate-900 py-2.5">
                              <Badge variant="outline" className="bg-slate-50 text-slate-800 border-slate-200 text-xs">
                                {item.source}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-bold text-slate-900 tabular-nums text-xs py-2.5">
                              {item.total}
                            </TableCell>
                            <TableCell className="text-right text-[#095c7b] font-medium tabular-nums text-xs py-2.5">
                              {item.outbound}
                            </TableCell>
                            <TableCell className="text-right text-emerald-700 font-medium tabular-nums text-xs py-2.5">
                              {item.inbound}
                            </TableCell>
                            <TableCell className="text-right text-slate-600 tabular-nums text-xs py-2.5">
                              {item.percentage}%
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>

          </div>
        )}

        {/* INDIVIDUAL CALL LOGS (Shared in both Reporting drill-down & Full-Screen Logs mode) */}
        {viewMode === 'logs' && loading ? (
          <UnifiedLoaderCard
            mode="inline"
            minHeight="min-h-[45vh]"
            message="Refreshing call logs..."
          />
        ) : !loading && (
        <div ref={callLogsRef} id="individual-call-logs" className={cn(CARD_CLASS, 'overflow-hidden scroll-mt-4')}>
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  Individual Call Logs ({filteredCalls.length.toLocaleString()})
                </h2>
                {selectedCallsList.length > 0 && (
                  <Badge
                    variant="outline"
                    className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 font-semibold tabular-nums"
                  >
                    {selectedCallsList.length} selected
                  </Badge>
                )}
                {appliedFilters.callSource !== 'all' && (
                  <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 text-xs gap-1">
                    Source: {appliedFilters.callSource}
                    <button
                      type="button"
                      onClick={() => applyFilters((prev) => ({ ...prev, callSource: 'all' }))}
                      className="hover:text-slate-950 cursor-pointer"
                      aria-label="Clear source filter"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                )}
                {appliedFilters.ivrOption !== 'all' && (
                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 text-xs gap-1">
                    IVR: {appliedFilters.ivrOption}
                    <button
                      type="button"
                      onClick={() => applyFilters((prev) => ({ ...prev, ivrOption: 'all' }))}
                      className="hover:text-amber-950 cursor-pointer"
                      aria-label="Clear IVR filter"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Inbound &amp; outbound calls across 8x8 Work and DialPad, with CRM lead matching and missed-call resolution.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600 tabular-nums">
              <Button
                type="button"
                variant={groupRepeatMissed ? 'default' : 'outline'}
                size="sm"
                onClick={() => {
                  setGroupRepeatMissed((prev) => !prev);
                  setCurrentPage(1);
                }}
                className={cn(
                  'h-8 text-xs font-semibold',
                  groupRepeatMissed
                    ? 'bg-[#095c7b] text-white hover:bg-[#07475f]'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                )}
              >
                {groupRepeatMissed ? 'Grouped Repeat Callers' : 'Group Repeat Callers'}
              </Button>
              {viewMode === 'reporting' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewMode('logs')}
                  className="border-[#095c7b]/25 text-[#095c7b] hover:bg-[#095c7b]/5 h-8 text-xs font-semibold"
                >
                  <Maximize2 className="h-3.5 w-3.5 mr-1.5" />
                  Full-Screen Logs
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setViewMode('reporting')}
                  className="border-[#1A3D33]/15 text-[#1A3D33] hover:bg-[#f6faf6] h-8 text-xs font-semibold"
                >
                  <Minimize2 className="h-3.5 w-3.5 mr-1.5" />
                  Back to Reporting
                </Button>
              )}
                  {(unattachedInboundCount > 0 || onlyUnattachedInbound) && (
                <Button
                  type="button"
                  variant={onlyUnattachedInbound ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => {
                    setOnlyUnattachedInbound((prev) => !prev);
                    setCurrentPage(1);
                  }}
                  className={cn(
                    'h-8 text-xs font-medium',
                    onlyUnattachedInbound
                      ? 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
                      : 'border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/80'
                  )}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1.5" />
                  Unattached Inbound ({unattachedInboundCount})
                </Button>
              )}
              {bulkFetchProgress?.isRunning && (
                    <div className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-700">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span className="tabular-nums">
                        Fetching {bulkFetchProgress.current}/{bulkFetchProgress.total} ({bulkFetchProgress.found} found)
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-5 px-1.5 text-xs text-violet-700 hover:bg-violet-100"
                        onClick={() => {
                          bulkFetchCancelRef.current = true;
                        }}
                      >
                        Stop
                      </Button>
                    </div>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={filteredCalls.length === 0 || Boolean(bulkFetchProgress?.isRunning)}
                        className="border-[#1A3D33]/15 text-[#1A3D33] hover:bg-[#f6faf6]"
                      >
                        <FileText className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                        Bulk Transcripts
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                      <DropdownMenuItem
                        onClick={() =>
                          handleBulkFetchTranscripts(
                            selectedCallsList.length > 0 ? selectedCallsList : filteredCalls
                          )
                        }
                        className="cursor-pointer flex items-center gap-2 text-violet-600 font-medium"
                      >
                        <Download className="h-4 w-4" />
                        <span>
                          {selectedCallsList.length > 0
                            ? `Fetch Selected (${selectedCallsList.length})`
                            : `Fetch All Missing (${filteredCalls.filter((c) => c.rawId && !transcriptsByCallId[String(c.rawId)]).length})`}
                        </span>
                      </DropdownMenuItem>
                      {selectedCallsList.length > 0 && (
                        <>
                          <DropdownMenuItem
                            onClick={() => handleBulkDownloadTranscripts(selectedCallsList, 'txt')}
                            className="cursor-pointer flex items-center gap-2"
                          >
                            <Download className="h-4 w-4" />
                            <span>Download Selected (.txt)</span>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => handleBulkDownloadTranscripts(selectedCallsList, 'csv')}
                            className="cursor-pointer flex items-center gap-2"
                          >
                            <Download className="h-4 w-4" />
                            <span>Download Selected (.csv)</span>
                          </DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuItem
                        onClick={() => handleBulkDownloadTranscripts(filteredCalls, 'txt')}
                        className="cursor-pointer flex items-center gap-2"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download All Filtered (.txt)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => handleBulkDownloadTranscripts(filteredCalls, 'csv')}
                        className="cursor-pointer flex items-center gap-2"
                      >
                        <Download className="h-4 w-4" />
                        <span>Download All Filtered (.csv)</span>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <span>
                    Page {currentPage} of {totalPages}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-7 w-7"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-7 w-7"
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      aria-label="Next page"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/90 border-b border-slate-200/80">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[44px] pl-4 py-3">
                        <Checkbox
                          checked={allPageSelected}
                          onCheckedChange={(checked) => toggleSelectAllPage(Boolean(checked))}
                          aria-label="Select all calls on this page"
                        />
                      </TableHead>
                      <TableHead className="w-[175px] py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Call &amp; Routing
                      </TableHead>
                      <TableHead
                        className="w-[115px] py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 cursor-pointer select-none hover:text-slate-800 transition-colors"
                        onClick={() => toggleSort('date')}
                      >
                        <span className="inline-flex items-center gap-1">
                          Date &amp; Time <ArrowUpDown className="h-3 w-3" />
                        </span>
                      </TableHead>
                      <TableHead
                        className="min-w-[190px] py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 cursor-pointer select-none hover:text-slate-800 transition-colors"
                        onClick={() => toggleSort('user')}
                      >
                        <span className="inline-flex items-center gap-1">
                          Rep &amp; Line <ArrowUpDown className="h-3 w-3" />
                        </span>
                      </TableHead>
                      <TableHead className="min-w-[270px] py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Contact &amp; CRM Match
                      </TableHead>
                      <TableHead
                        className="w-[88px] py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right cursor-pointer select-none hover:text-slate-800 transition-colors"
                        onClick={() => toggleSort('duration')}
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          Duration <ArrowUpDown className="h-3 w-3" />
                        </span>
                      </TableHead>
                      <TableHead className="w-[140px] py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Outcome
                      </TableHead>
                      <TableHead className="w-[155px] py-3 pr-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-right">
                        Recording &amp; AI
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-slate-100">
                    {loading ? (
                      Array.from({ length: 8 }).map((_, i) => (
                        <TableRow key={i}>
                          <TableCell colSpan={8} className="py-3">
                            <Skeleton className="h-10 w-full" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : paginatedCalls.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-14 text-sm text-slate-500">
                          No calls match the selected filters. Try widening the date range or resetting filters.
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedCalls.map((call) => {
                        const isMissedInbound = call.direction === 'inbound' && call.callType === 'missed';
                        const isUnaddressed = isMissedInbound && call.followup.status === 'unreturned';
                        const normCaller = (call.callerOrRecipientNumber || '').replace(/\D/g, '').slice(-9);
                        const repeatCount = isMissedInbound && normCaller.length >= 6 ? missedCountByCaller.get(normCaller) || 1 : 1;
                        const callKey = call.rawId ? String(call.rawId) : '';
                        const transcript = callKey ? transcriptsByCallId[callKey] : undefined;
                        const isSelected = selectedCallIds.has(call.id);

                        return (
                          <TableRow
                            key={call.id}
                            data-state={isSelected ? 'selected' : undefined}
                            className={cn(
                              'group transition-colors align-middle',
                              isUnaddressed
                                ? 'bg-rose-50/25 hover:bg-rose-50/45'
                                : 'hover:bg-slate-50/80',
                              'data-[state=selected]:bg-[#095c7b]/[0.06]'
                            )}
                          >
                            <TableCell className="w-[44px] pl-4 py-3 align-middle">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={(checked) => toggleSelectCall(call.id, Boolean(checked))}
                                aria-label={`Select call ${call.rawId || call.id}`}
                              />
                            </TableCell>

                            {/* Call & Routing */}
                            <TableCell className="py-3 align-middle">
                              <div className="flex flex-col gap-1.5">
                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                  {call.direction === 'inbound' ? (
                                    call.callType === 'missed' ? (
                                      <PhoneMissed className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                                    ) : (
                                      <PhoneIncoming className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                                    )
                                  ) : (
                                    <PhoneOutgoing className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
                                  )}
                                  <span className="text-xs font-semibold capitalize text-slate-900">
                                    {call.direction}
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      'text-[10px] font-medium px-1.5 py-0 leading-4 whitespace-nowrap',
                                      call.provider === '8x8'
                                        ? 'bg-emerald-50/80 text-emerald-800 border-emerald-200/80'
                                        : call.provider === 'telcode'
                                        ? 'bg-blue-50/80 text-blue-800 border-blue-200/80'
                                        : call.provider === 'aircall'
                                        ? 'bg-emerald-50/80 text-emerald-800 border-emerald-200/80'
                                        : 'bg-sky-50/80 text-sky-800 border-sky-200/80'
                                    )}
                                  >
                                    {call.provider === '8x8' ? '8×8 Work' : call.provider === 'telcode' ? 'Telcode' : call.provider === 'aircall' ? 'AirCall' : 'DialPad'}
                                  </Badge>
                                </div>
                                {call.ivrLabel && (
                                  <Badge
                                    variant="outline"
                                    title={call.aaPath || (call.ivrLabel.endsWith('No Option') ? 'Caller hung up on Main AA before pressing an option' : call.ivrLabel)}
                                    className={cn(
                                      'w-fit max-w-[165px] truncate text-[10px] font-medium px-1.5 py-0 leading-4 whitespace-nowrap',
                                      call.ivrLabel.endsWith('No Option')
                                        ? 'bg-slate-100/90 text-slate-600 border-slate-200/90'
                                        : 'bg-amber-50/90 text-amber-800 border-amber-200/80'
                                    )}
                                  >
                                    {call.ivrLabel}
                                  </Badge>
                                )}
                                {repeatCount > 1 && (
                                  <Badge
                                    variant="outline"
                                    className="w-fit text-[10px] font-semibold px-1.5 py-0 leading-4 bg-rose-50 text-rose-700 border-rose-200"
                                  >
                                    {repeatCount}× missed attempts
                                  </Badge>
                                )}
                                {call.rawId && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleCopyCallId(String(call.rawId));
                                    }}
                                    title={`Copy Call ID: ${call.rawId}`}
                                    className="group/cid inline-flex items-center gap-1 w-fit text-[10px] font-mono text-slate-500 hover:text-[#095c7b] transition-colors cursor-pointer"
                                  >
                                    <span className="truncate max-w-[148px]">ID: {call.rawId}</span>
                                    {copiedCallId === String(call.rawId) ? (
                                      <Check className="h-2.5 w-2.5 text-emerald-600 shrink-0" />
                                    ) : (
                                      <Copy className="h-2.5 w-2.5 opacity-0 group-hover/cid:opacity-100 transition-opacity shrink-0" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </TableCell>

                            {/* Date & Time */}
                            <TableCell className="py-3 align-middle tabular-nums whitespace-nowrap">
                              <div className="text-xs font-medium text-slate-900">
                                {format(new Date(call.startedAt), 'dd MMM yyyy')}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {format(new Date(call.startedAt), 'h:mm a')}
                              </div>
                            </TableCell>

                            {/* Rep & Line */}
                            <TableCell className="py-3 align-middle">
                              <div className="text-xs font-semibold text-slate-900 truncate max-w-[200px]">
                                {call.userName}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate max-w-[220px] mt-0.5 tabular-nums">
                                {[call.lineName, call.lineDigits].filter(Boolean).join(' · ')}
                              </div>
                            </TableCell>

                            {/* Contact & CRM Match */}
                            <TableCell className="py-3 align-middle min-w-[270px] max-w-[340px]">
                              <div className="flex items-center gap-1 whitespace-nowrap">
                                <span className="text-xs font-semibold text-slate-900 tabular-nums">
                                  {call.callerOrRecipientNumber}
                                </span>
                                {call.callerOrRecipientNumber !== 'Unknown' &&
                                  /\d/.test(call.callerOrRecipientNumber) && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyPhone(call.callerOrRecipientNumber)}
                                        className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                                        title="Copy number"
                                      >
                                        {copiedPhone === call.callerOrRecipientNumber ? (
                                          <Check className="h-3 w-3 text-emerald-600" />
                                        ) : (
                                          <Copy className="h-3 w-3" />
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleInitiateCallback(call)}
                                        className="p-0.5 rounded text-[#095c7b]/70 hover:text-[#095c7b] hover:bg-sky-50 transition-colors cursor-pointer"
                                        title="Call number"
                                      >
                                        <PhoneCall className="h-3 w-3" />
                                      </button>
                                    </>
                                  )}
                              </div>
                              <div className="mt-1">
                                {(() => {
                                  const linkedOverride = linkedCallOverrides[call.id];
                                  const isAttached = Boolean(call.isLinked || linkedOverride);
                                  const attachedId = linkedOverride?.id || call.linkedEntity?.id;
                                  const isAttachingThis = attachingCallId === call.id;

                                  if (call.matchedEntities && call.matchedEntities.length > 1) {
                                    return (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <Popover>
                                          <PopoverTrigger asChild>
                                            <button
                                              type="button"
                                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/25 hover:bg-[#095c7b]/15 transition-colors"
                                            >
                                              <Layers className="h-3 w-3 shrink-0" />
                                              <span>Multiple Matches ({call.matchedEntities.length})</span>
                                              <ChevronDown className="h-3 w-3 opacity-75 shrink-0" />
                                            </button>
                                          </PopoverTrigger>
                                          <PopoverContent align="start" className="w-80 p-0 bg-white shadow-lg border-slate-200">
                                            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80 text-xs font-semibold text-slate-800">
                                              {call.matchedEntities.length} Linked CRM Profiles
                                            </div>
                                            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                                              {call.matchedEntities.map((entity) => {
                                                const isLinkable =
                                                  entity.type === 'companies' ||
                                                  entity.type === 'leads' ||
                                                  entity.type === 'franchisees' ||
                                                  entity.type === 'operators';
                                                const isThisAttached = isAttached && attachedId === entity.id;
                                                return (
                                                  <div
                                                    key={`${entity.type}-${entity.id}`}
                                                    className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 transition-colors"
                                                  >
                                                    <Link href={entity.href} className="min-w-0 flex-1">
                                                      <div className="text-xs font-medium text-[#095c7b] hover:underline truncate">
                                                        {entity.name}
                                                      </div>
                                                      {entity.subtitle && (
                                                        <div className="text-[11px] text-slate-500 truncate">
                                                          {entity.subtitle}
                                                        </div>
                                                      )}
                                                    </Link>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 capitalize">
                                                        {entity.type === 'companies'
                                                          ? 'Company'
                                                          : entity.type === 'leads'
                                                          ? 'Lead'
                                                          : entity.type === 'franchisees'
                                                          ? 'Franchisee'
                                                          : entity.type === 'operators'
                                                          ? 'Operator'
                                                          : 'User'}
                                                      </Badge>
                                                      {isThisAttached ? (
                                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                                          Attached
                                                        </Badge>
                                                      ) : isLinkable ? (
                                                        <Button
                                                          type="button"
                                                          size="sm"
                                                          variant="outline"
                                                          disabled={isAttachingThis}
                                                          onClick={() =>
                                                            handleAttachCall(call, {
                                                              id: entity.id,
                                                              type: entity.type as 'companies' | 'leads' | 'franchisees' | 'operators',
                                                              name: entity.name,
                                                            })
                                                          }
                                                          className="h-6 px-2 text-[10px] font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10"
                                                        >
                                                          {isAttachingThis ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : 'Attach'}
                                                        </Button>
                                                      ) : null}
                                                    </div>
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          </PopoverContent>
                                        </Popover>
                                        {isAttached && (
                                          <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                            <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                                            Attached
                                          </Badge>
                                        )}
                                      </div>
                                    );
                                  }

                                  if (call.matchedLead) {
                                    const leadType: 'companies' | 'leads' = call.matchedLead.type === 'companies' ? 'companies' : 'leads';
                                    return (
                                      <div className="space-y-1">
                                        <Link
                                          href={call.matchedLead.leadUrl}
                                          className="inline-flex items-start gap-1.5 text-xs font-semibold text-[#095c7b] hover:underline leading-snug"
                                        >
                                          <Building className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                          <span>{call.matchedLead.companyName}</span>
                                          <ExternalLink className="h-2.5 w-2.5 shrink-0 mt-1 opacity-75" />
                                        </Link>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <LeadStatusBadge status={call.matchedLead.status as LeadStatus} />
                                          {isAttached ? (
                                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                              <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                                              Attached
                                            </Badge>
                                          ) : (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isAttachingThis}
                                              onClick={() =>
                                                handleAttachCall(call, {
                                                  id: call.matchedLead!.id,
                                                  type: leadType,
                                                  name: call.matchedLead!.companyName,
                                                })
                                              }
                                              title="Attach call to this CRM profile"
                                              className="h-5 px-1.5 text-[10px] font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10"
                                            >
                                              {isAttachingThis ? (
                                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                              ) : (
                                                <>
                                                  <Link2 className="h-2.5 w-2.5 mr-0.5" />
                                                  Attach
                                                </>
                                              )}
                                            </Button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  }

                                  if (call.matchedPartner) {
                                    const partnerType: 'franchisees' | 'operators' =
                                      call.matchedPartner.kind === 'operator' ? 'operators' : 'franchisees';
                                    return (
                                      <div className="space-y-1">
                                        <Link
                                          href={call.matchedPartner.url}
                                          className="inline-flex items-start gap-1.5 text-xs font-semibold text-indigo-700 hover:underline leading-snug"
                                        >
                                          <User className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                          <span>
                                            {call.matchedPartner.name} ({call.matchedPartner.kind})
                                          </span>
                                        </Link>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {isAttached ? (
                                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                              <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                                              Attached
                                            </Badge>
                                          ) : (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isAttachingThis}
                                              onClick={() =>
                                                handleAttachCall(call, {
                                                  id: call.matchedPartner!.id,
                                                  type: partnerType,
                                                  name: call.matchedPartner!.name,
                                                })
                                              }
                                              title="Attach call to this partner"
                                              className="h-5 px-1.5 text-[10px] font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10"
                                            >
                                              {isAttachingThis ? (
                                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                              ) : (
                                                <>
                                                  <Link2 className="h-2.5 w-2.5 mr-0.5" />
                                                  Attach
                                                </>
                                              )}
                                            </Button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  }

                                  if (call.matchedEntities?.[0]) {
                                    const first = call.matchedEntities[0];
                                    const isLinkable =
                                      first.type === 'companies' ||
                                      first.type === 'leads' ||
                                      first.type === 'franchisees' ||
                                      first.type === 'operators';
                                    return (
                                      <div className="space-y-1">
                                        <Link
                                          href={first.href}
                                          className="inline-flex items-start gap-1.5 text-xs font-semibold text-[#095c7b] hover:underline leading-snug"
                                        >
                                          <User className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                          <span>
                                            {first.name}
                                            {first.subtitle ? ` (${first.subtitle})` : ''}
                                          </span>
                                        </Link>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          {isAttached ? (
                                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-emerald-50 text-emerald-700 border-emerald-200">
                                              <CheckCircle2 className="h-2.5 w-2.5 mr-0.5" />
                                              Attached
                                            </Badge>
                                          ) : isLinkable ? (
                                            <Button
                                              type="button"
                                              size="sm"
                                              variant="outline"
                                              disabled={isAttachingThis}
                                              onClick={() =>
                                                handleAttachCall(call, {
                                                  id: first.id,
                                                  type: first.type as 'companies' | 'leads' | 'franchisees' | 'operators',
                                                  name: first.name,
                                                })
                                              }
                                              className="h-5 px-1.5 text-[10px] font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/10"
                                            >
                                              {isAttachingThis ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : 'Attach'}
                                            </Button>
                                          ) : null}
                                        </div>
                                      </div>
                                    );
                                  }

                                  return (
                                    <div className="flex items-center gap-2">
                                      <span className="text-[11px] text-slate-400">Unmatched number</span>
                                      <Link
                                        href="/unassigned-calls"
                                        className="text-[10px] font-medium text-[#095c7b] hover:underline whitespace-nowrap"
                                      >
                                        Assign →
                                      </Link>
                                    </div>
                                  );
                                })()}
                              </div>
                            </TableCell>

                            {/* Duration */}
                            <TableCell className="py-3 align-middle text-right tabular-nums whitespace-nowrap">
                              <span className={cn('text-xs font-semibold', call.duration > 0 ? 'text-slate-800' : 'text-slate-400')}>
                                {call.duration > 0 ? formatDuration(call.duration) : '—'}
                              </span>
                            </TableCell>

                            {/* Outcome */}
                            <TableCell className="py-3 align-middle">
                              <div className="flex flex-col items-start gap-1">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'w-fit text-[11px] font-medium whitespace-nowrap',
                                    call.callType === 'answered'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                                  )}
                                >
                                  {call.missedReason}
                                </Badge>
                                {isUnaddressed ? (
                                  <button
                                    type="button"
                                    onClick={() => setResolvingCall(call)}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    Resolve Needed
                                  </button>
                                ) : isMissedInbound ? (
                                  <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap">
                                    {call.followup.label}
                                  </span>
                                ) : null}
                              </div>
                            </TableCell>

                            {/* Recording & AI */}
                            <TableCell className="py-3 pr-4 align-middle text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                                {(call.recordingUrl || transcript?.recordingUrl || call.provider === '8x8' || callKey) && (
                                  <CallRecordingActions
                                    tableCompact
                                    allowOnDemandLookup={call.provider === '8x8'}
                                    callId={(call as any).callId || call.id}
                                    recordingUrl={call.recordingUrl || transcript?.recordingUrl}
                                    objectId={(call as any).eightByEightRecordingObjectId}
                                    region={(call as any).eightByEightStorageRegion}
                                    recordId={call.matchedLead?.id || (call as any).entityId}
                                    collectionType={
                                      (call.matchedLead as any)?.entityCollection ||
                                      ((call as any).entityType === 'company' ? 'companies' : (call as any).entityType === 'lead' ? 'leads' : undefined)
                                    }
                                    author={call.userName}
                                    callDate={call.startedAt}
                                    existingTranscript={transcript?.content}
                                    existingAnalysis={transcript?.analysis}
                                    hasSavedTranscript={Boolean(callKey && transcript)}
                                    isFetchingTranscript={Boolean(callKey && fetchingTranscriptId === callKey)}
                                    onFetchTranscript={callKey ? () => handleGetTranscriptForCall(call) : undefined}
                                    onViewTranscript={
                                      callKey && transcript
                                        ? () => {
                                            setSelectedTranscriptViewer({
                                              transcript,
                                              leadId: call.matchedLead?.id || '',
                                              leadName: call.matchedLead?.companyName || call.callerOrRecipientNumber || 'Unknown',
                                            });
                                            setIsTranscriptViewerOpen(true);
                                          }
                                        : undefined
                                    }
                                  />
                                )}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
        )}

      </div>

      <ResolveMissedCallDialog
        call={resolvingCall ? mapToEnrichedInbound(resolvingCall) : null}
        isOpen={Boolean(resolvingCall)}
        onClose={() => setResolvingCall(null)}
        onResolved={() => {
          setResolvingCall(null);
          fetchReport(appliedFilters, true);
        }}
      />

      <Dialog open={isTranscriptViewerOpen} onOpenChange={setIsTranscriptViewerOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Call Transcript</DialogTitle>
          </DialogHeader>
          {selectedTranscriptViewer && (
            <TranscriptViewer
              transcript={selectedTranscriptViewer.transcript}
              leadId={selectedTranscriptViewer.leadId}
              leadName={selectedTranscriptViewer.leadName}
              onAnalysisComplete={(analysis) => {
                setAllTranscripts((prev) =>
                  prev.map((t) =>
                    t.id === selectedTranscriptViewer.transcript.id ? { ...t, analysis } : t
                  )
                );
                setSelectedTranscriptViewer((prev) =>
                  prev ? { ...prev, transcript: { ...prev.transcript, analysis } } : null
                );
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
