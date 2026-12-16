"use client";

import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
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
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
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
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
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
import { initiateOutboundCall, buildInitiatedCallActivity } from '@/lib/telephony';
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
  { value: 'all', label: 'All Providers (8x8, Telcode & DialPad)' },
  { value: '8x8', label: '8x8 Work Only' },
  { value: 'telcode', label: 'Telcode Only' },
  // { value: 'aircall', label: 'AirCall Only' }, // AirCall suspended
  { value: 'dialpad', label: 'DialPad Only' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Call Outcomes' },
  { value: 'answered', label: 'Answered / Connected' },
  { value: 'missed', label: 'Missed / Unanswered' },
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
  userIds: string[];
  callStatus: 'all' | 'answered' | 'missed' | 'unaddressed';
  officeHours: 'all' | 'after_hours' | 'office_hours';
  searchQuery: string;
}

export interface UnifiedCallsClientProps {
  defaultDirection?: 'all' | 'inbound' | 'outbound';
  defaultStatus?: 'all' | 'answered' | 'missed' | 'unaddressed';
  defaultTab?: 'users' | 'calls' | 'lines' | 'analytics';
  pageTitle?: string;
  pageDescription?: string;
}

export default function UnifiedCallsClient({
  defaultDirection = 'all',
  defaultStatus = 'all',
  defaultTab = 'users',
  pageTitle = 'Call Intelligence & Reporting',
  pageDescription = 'Unified Telcode and DialPad inbound, outbound, and missed call activity across users and phone lines.',
}: UnifiedCallsClientProps) {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const exportAccess = useExportAccess('sales_leads_reporting', 'Unified Calls');

  const initialFilters: UnifiedCallsFilterState = useMemo(
    () => ({
      datePreset: 'today_yesterday',
      dateRange: getDateRangeForPreset('today_yesterday'),
      provider: 'all',
      direction: defaultDirection,
      lineKeys: [],
      userIds: [],
      callStatus: defaultStatus,
      officeHours: 'all',
      searchQuery: '',
    }),
    [defaultDirection, defaultStatus]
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
  const [activeTab, setActiveTab] = useState<'users' | 'calls' | 'lines' | 'analytics'>(defaultTab);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [resolvingCall, setResolvingCall] = useState<UnifiedCallRecord | null>(null);
  const [userSearch, setUserSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<'date' | 'duration' | 'user'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Transcripts state
  const [allTranscripts, setAllTranscripts] = useState<Transcript[]>([]);
  const [transientTranscripts, setTransientTranscripts] = useState<Record<string, Transcript>>({});
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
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

        const res = await fetch(`/api/reports/unified-calls?${params.toString()}`);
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
          description: err.message || 'Could not retrieve call data from Telcode or DialPad.',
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

  // Telephony User Options (all users with AirCall or DialPad account)
  const userOptions: Option[] = useMemo(() => {
    const users = reportData?.telephonyUsers || [];
    return users.map((u) => ({
      value: u.uid,
      label: u.displayName,
      sublabel: [
        u.providers.map((p) => (p === '8x8' ? '8x8 Work' : p === 'telcode' ? 'Telcode' : p === 'aircall' ? 'AirCall' : 'DialPad')).join(' + '),
        u.telcodePhoneNumber || u.aircallPhoneNumber || u.dialpadPhoneNumber || u.email,
      ]
        .filter(Boolean)
        .join(' • '),
    }));
  }, [reportData?.telephonyUsers]);

  // Client-side filtering for callStatus + searchQuery
  const filteredCalls = useMemo(() => {
    const calls = reportData?.calls || [];
    const q = appliedFilters.searchQuery.trim().toLowerCase();

    const filtered = calls.filter((c) => {
      if (appliedFilters.callStatus === 'answered' && c.callType !== 'answered') return false;
      if (appliedFilters.callStatus === 'missed' && c.callType !== 'missed') return false;
      if (
        appliedFilters.callStatus === 'unaddressed' &&
        !(c.direction === 'inbound' && c.callType === 'missed' && c.followup.status === 'unreturned')
      ) {
        return false;
      }
      if (appliedFilters.officeHours === 'after_hours' && !c.isOutOfHours) return false;
      if (appliedFilters.officeHours === 'office_hours' && c.isOutOfHours) return false;

      if (q) {
        const hay = [
          c.callerOrRecipientNumber,
          c.userName,
          c.lineName,
          c.lineDigits,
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

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'date') cmp = a.startedAtTimestamp - b.startedAtTimestamp;
      else if (sortBy === 'duration') cmp = a.duration - b.duration;
      else cmp = a.userName.localeCompare(b.userName);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [reportData?.calls, appliedFilters.callStatus, appliedFilters.officeHours, appliedFilters.searchQuery, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredCalls.length / PAGE_SIZE));
  const paginatedCalls = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredCalls.slice(start, start + PAGE_SIZE);
  }, [filteredCalls, currentPage]);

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

  // Filtered user breakdown
  const filteredUsersBreakdown = useMemo(() => {
    const list = reportData?.userBreakdown || [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.telcodePhoneNumber || '').toLowerCase().includes(q) ||
        (u.aircallPhoneNumber || '').toLowerCase().includes(q) ||
        (u.dialpadPhoneNumber || '').toLowerCase().includes(q)
    );
  }, [reportData?.userBreakdown, userSearch]);

  const userChartData = useMemo(() => {
    return (reportData?.userBreakdown || [])
      .filter((u) => u.totalCalls > 0)
      .slice(0, 15)
      .map((u) => ({
        name: u.displayName.split(' ')[0] + (u.displayName.split(' ')[1] ? ` ${u.displayName.split(' ')[1][0]}.` : ''),
        fullName: u.displayName,
        'Inbound Answered': u.inboundAnswered,
        'Inbound Missed': u.inboundMissed,
        Outbound: u.outboundTotal,
      }));
  }, [reportData?.userBreakdown]);

  const handleCopyPhone = (phone: string) => {
    navigator.clipboard.writeText(phone);
    setCopiedPhone(phone);
    setTimeout(() => setCopiedPhone(null), 1500);
  };

  const handleDrillToUser = (uid: string) => {
    const next = { ...draftFilters, userIds: [uid] };
    applyFilters(next);
    setActiveTab('calls');
    setCurrentPage(1);
  };

  const handleDrillToLine = (lineKey: string) => {
    const next = { ...draftFilters, lineKeys: [lineKey] };
    applyFilters(next);
    setActiveTab('calls');
    setCurrentPage(1);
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

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-12">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">
        <PageHeader
          title={pageTitle}
          description={pageDescription}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild className="bg-white/95">
                <Link href="/reports/telcode-calls">
                  Virtual Assistant / Telcode Report
                </Link>
              </Button>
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
                  {reportData.providerStatus.telcode && (
                    <Badge
                      variant="outline"
                      className={cn(
                        'bg-white/90 text-xs font-medium',
                        reportData.providerStatus.telcode.ok
                          ? 'border-emerald-300 text-emerald-800'
                          : reportData.providerStatus.telcode.configured
                          ? 'border-rose-300 text-rose-700'
                          : 'border-slate-300 text-slate-600'
                      )}
                    >
                      <span
                        className={cn(
                          'w-1.5 h-1.5 rounded-full mr-1.5',
                          reportData.providerStatus.telcode.ok
                            ? 'bg-emerald-500'
                            : reportData.providerStatus.telcode.configured
                            ? 'bg-rose-500'
                            : 'bg-slate-400'
                        )}
                      />
                      Telcode {reportData.providerStatus.telcode.ok ? `(${reportData.providerStatus.telcode.callCount})` : reportData.providerStatus.telcode.configured ? 'Error' : 'Off'}
                    </Badge>
                  )}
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

            {/* User (Telcode / AirCall / DialPad) */}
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
                  updateDraftFilter('callStatus', val as 'all' | 'answered' | 'missed' | 'unaddressed')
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

        {/* KPI Strip */}
        {loading ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className={cn(CARD_CLASS, 'p-4 space-y-2')}>
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-7 w-16" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          </div>
        ) : summary ? (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
            <div className={cn(CARD_CLASS, 'p-4')}>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Total Calls</span>
                <PhoneCall className="h-4 w-4 text-[#095c7b]" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {summary.totalCalls.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                {summary.totalInbound} inbound · {summary.totalOutbound} outbound
              </div>
            </div>

            <div className={cn(CARD_CLASS, 'p-4')}>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Inbound Answer Rate</span>
                <PhoneIncoming className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">
                {summary.answerRate}%
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                {summary.inboundAnswered} answered · {summary.inboundMissed} missed
              </div>
            </div>

            <div className={cn(CARD_CLASS, 'p-4')}>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Outbound Activity</span>
                <PhoneOutgoing className="h-4 w-4 text-[#095c7b]" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {summary.totalOutbound.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                {summary.outboundConnected} connected · {summary.outboundUnanswered} unanswered
              </div>
            </div>

            <div className={cn(CARD_CLASS, 'p-4')}>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Unaddressed Missed</span>
                <PhoneMissed className="h-4 w-4 text-rose-600" />
              </div>
              <div
                className={cn(
                  'mt-1.5 text-2xl font-bold tabular-nums',
                  summary.unreturnedCount > 0 ? 'text-rose-600' : 'text-emerald-700'
                )}
              >
                {summary.unreturnedCount.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                {summary.followupRate}% follow-up rate ({summary.resolvedCount} resolved)
              </div>
            </div>

            <div className={cn(CARD_CLASS, 'p-4 col-span-2 lg:col-span-1')}>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Total Talk Time</span>
                <Clock className="h-4 w-4 text-[#095c7b]" />
              </div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {formatDuration(summary.totalDurationSeconds)}
              </div>
              <div className="mt-1 text-xs text-slate-600 tabular-nums">
                Avg {formatDuration(summary.avgDurationSeconds)} / call
              </div>
            </div>
          </div>
        ) : null}

        {/* Main 4-Tab Workspace */}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList className="bg-white border border-[#1A3D33]/10 p-1 rounded-xl shadow-sm">
              <TabsTrigger
                value="users"
                className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-lg text-xs font-semibold px-3.5 py-1.5"
              >
                <Users className="h-3.5 w-3.5 mr-1.5" />
                Per User ({reportData?.userBreakdown.length || 0})
              </TabsTrigger>
              <TabsTrigger
                value="calls"
                className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-lg text-xs font-semibold px-3.5 py-1.5"
              >
                <List className="h-3.5 w-3.5 mr-1.5" />
                Call Log ({filteredCalls.length})
              </TabsTrigger>
              <TabsTrigger
                value="lines"
                className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-lg text-xs font-semibold px-3.5 py-1.5"
              >
                <Layers className="h-3.5 w-3.5 mr-1.5" />
                Phone Lines ({reportData?.linesBreakdown.length || 0})
              </TabsTrigger>
              <TabsTrigger
                value="analytics"
                className="data-[state=active]:bg-[#095c7b] data-[state=active]:text-white rounded-lg text-xs font-semibold px-3.5 py-1.5"
              >
                <BarChart2 className="h-3.5 w-3.5 mr-1.5" />
                Analytics
              </TabsTrigger>
            </TabsList>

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
                  setActiveTab('calls');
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
                  setActiveTab('calls');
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

          {/* TAB 1: PER USER (AIRCALL & DIALPAD) */}
          <TabsContent value="users" className="space-y-4 mt-0">
            {userChartData.length > 0 && (
              <div className={cn(CARD_CLASS, 'p-5')}>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Inbound vs Outbound Calls by User</h2>
                    <p className="text-xs text-slate-600">
                      Top active users across Telcode and DialPad in the selected date range
                    </p>
                  </div>
                </div>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={userChartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#334155' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                      <ChartTooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="Inbound Answered" stackId="in" fill="#10b981" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="Inbound Missed" stackId="in" fill="#ef4444" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Outbound" fill="#095c7b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className={cn(CARD_CLASS, 'overflow-hidden')}>
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Calls per User (Telcode &amp; DialPad)
                  </h2>
                  <p className="text-xs text-slate-600">
                    Every active user with a Telcode or DialPad account configured in ProspectPlus. Click a row to view their calls.
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users by name or phone..."
                    className="pl-8 h-8 text-xs bg-white"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead className="text-xs font-semibold text-slate-700">User</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Telephony Account(s)</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Total Calls</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inbound</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inbound Answered</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inbound Missed</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Outbound</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Outbound Connected</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Talk Time</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Answer Rate</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      Array.from({ length: 6 }).map((_, i) => (
                        <TableRow key={i}>
                          <TableCell colSpan={11}>
                            <Skeleton className="h-8 w-full" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : filteredUsersBreakdown.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={11} className="text-center py-10 text-sm text-slate-500">
                          No users found with telephony accounts matching your filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredUsersBreakdown.map((u: UserCallMetric) => (
                        <TableRow
                          key={u.uid}
                          onClick={() => handleDrillToUser(u.uid)}
                          className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                        >
                          <TableCell>
                            <div className="font-semibold text-slate-900 text-sm">{u.displayName}</div>
                            <div className="text-xs text-slate-500">{u.role}</div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {u.providers.includes('8x8') && (
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[11px]">
                                  8x8 Work {u.eightByEightPhoneNumber ? `· ${u.eightByEightPhoneNumber}` : ''}
                                </Badge>
                              )}
                              {u.providers.includes('telcode') && (
                                <Badge variant="outline" className="bg-violet-50 text-violet-800 border-violet-200 text-[11px]">
                                  Telcode {u.telcodePhoneNumber ? `· ${u.telcodePhoneNumber}` : ''}
                                </Badge>
                              )}
                              {u.providers.includes('aircall') && (
                                <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[11px]">
                                  AirCall {u.aircallPhoneNumber ? `· ${u.aircallPhoneNumber}` : ''}
                                </Badge>
                              )}
                              {u.providers.includes('dialpad') && (
                                <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200 text-[11px]">
                                  DialPad {u.dialpadPhoneNumber ? `· ${u.dialpadPhoneNumber}` : ''}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-bold text-slate-900 tabular-nums">
                            {u.totalCalls}
                          </TableCell>
                          <TableCell className="text-right font-medium text-slate-800 tabular-nums">
                            {u.inboundTotal}
                          </TableCell>
                          <TableCell className="text-right font-medium text-emerald-700 tabular-nums">
                            {u.inboundAnswered}
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">
                            <span className={u.inboundMissed > 0 ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
                              {u.inboundMissed}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-medium text-[#095c7b] tabular-nums">
                            {u.outboundTotal}
                          </TableCell>
                          <TableCell className="text-right text-slate-700 tabular-nums">
                            {u.outboundConnected}
                          </TableCell>
                          <TableCell className="text-right text-slate-700 tabular-nums">
                            {formatDuration(u.totalDurationSeconds)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            <Badge
                              variant="outline"
                              className={cn(
                                'text-[11px] font-semibold',
                                u.inboundTotal === 0
                                  ? 'border-slate-200 text-slate-500'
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
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDrillToUser(u.uid);
                              }}
                              className="text-xs text-[#095c7b] hover:text-[#07475f]"
                            >
                              View Calls
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          </TabsContent>

          {/* TAB 2: UNIFIED CALL LOG (ALL + MISSED) */}
          <TabsContent value="calls" className="space-y-4 mt-0">
            <div className={cn(CARD_CLASS, 'overflow-hidden')}>
              <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900">Unified Call Log</h2>
                    {selectedCallsList.length > 0 && (
                      <Badge
                        variant="outline"
                        className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 font-semibold tabular-nums"
                      >
                        {selectedCallsList.length} selected
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    Inbound &amp; outbound calls across Telcode and DialPad, with CRM lead matching and missed-call resolution.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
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
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead className="w-[40px] pl-4">
                        <Checkbox
                          checked={allPageSelected}
                          onCheckedChange={(checked) => toggleSelectAllPage(Boolean(checked))}
                          aria-label="Select all calls on this page"
                        />
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Direction &amp; Provider</TableHead>
                      <TableHead
                        className="text-xs font-semibold text-slate-700 cursor-pointer select-none"
                        onClick={() => toggleSort('date')}
                      >
                        <span className="inline-flex items-center gap-1">
                          Date &amp; Time <ArrowUpDown className="h-3 w-3" />
                        </span>
                      </TableHead>
                      <TableHead
                        className="text-xs font-semibold text-slate-700 cursor-pointer select-none"
                        onClick={() => toggleSort('user')}
                      >
                        <span className="inline-flex items-center gap-1">
                          User <ArrowUpDown className="h-3 w-3" />
                        </span>
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Phone Line</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Caller / Recipient &amp; CRM Match</TableHead>
                      <TableHead
                        className="text-xs font-semibold text-slate-700 text-right cursor-pointer select-none"
                        onClick={() => toggleSort('duration')}
                      >
                        <span className="inline-flex items-center justify-end gap-1">
                          Duration <ArrowUpDown className="h-3 w-3" />
                        </span>
                      </TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Outcome / Follow-up</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loading ? (
                      Array.from({ length: 8 }).map((_, i) => (
                        <TableRow key={i}>
                          <TableCell colSpan={9}>
                            <Skeleton className="h-10 w-full" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : paginatedCalls.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="text-center py-12 text-sm text-slate-500">
                          No calls match the selected filters. Try widening the date range or resetting filters.
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedCalls.map((call) => {
                        const isMissedInbound = call.direction === 'inbound' && call.callType === 'missed';
                        const isUnaddressed = isMissedInbound && call.followup.status === 'unreturned';
                        const callKey = call.rawId ? String(call.rawId) : '';
                        const transcript = callKey ? transcriptsByCallId[callKey] : undefined;
                        const isSelected = selectedCallIds.has(call.id);

                        return (
                          <TableRow
                            key={call.id}
                            data-state={isSelected ? 'selected' : undefined}
                            className="hover:bg-slate-50/90 transition-colors data-[state=selected]:bg-[#095c7b]/[0.06]"
                          >
                            <TableCell className="w-[40px] pl-4">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={(checked) => toggleSelectCall(call.id, Boolean(checked))}
                                aria-label={`Select call ${call.rawId || call.id}`}
                              />
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                  {call.direction === 'inbound' ? (
                                    call.callType === 'missed' ? (
                                      <PhoneMissed className="h-4 w-4 text-rose-600 shrink-0" />
                                    ) : (
                                      <PhoneIncoming className="h-4 w-4 text-emerald-600 shrink-0" />
                                    )
                                  ) : (
                                    <PhoneOutgoing className="h-4 w-4 text-[#095c7b] shrink-0" />
                                  )}
                                  <span className="text-xs font-semibold capitalize text-slate-900">
                                    {call.direction}
                                  </span>
                                </div>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'w-fit text-[10px] px-1.5 py-0',
                                    call.provider === '8x8'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : call.provider === 'telcode'
                                      ? 'bg-blue-50 text-blue-800 border-blue-200'
                                      : call.provider === 'aircall'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-sky-50 text-sky-800 border-sky-200'
                                  )}
                                >
                                  {call.provider === '8x8' ? '8x8 Work' : call.provider === 'telcode' ? 'Telcode' : call.provider === 'aircall' ? 'AirCall' : 'DialPad'}
                                </Badge>
                              </div>
                            </TableCell>

                            <TableCell className="tabular-nums whitespace-nowrap">
                              <div className="text-xs font-medium text-slate-900">
                                {format(new Date(call.startedAt), 'dd MMM yyyy')}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {format(new Date(call.startedAt), 'h:mm a')}
                              </div>
                            </TableCell>

                            <TableCell>
                              <div className="text-xs font-semibold text-slate-900">{call.userName}</div>
                              {call.userEmail && <div className="text-[11px] text-slate-500">{call.userEmail}</div>}
                            </TableCell>

                            <TableCell>
                              <div className="text-xs font-medium text-slate-800">{call.lineName}</div>
                              {call.lineDigits && (
                                <div className="text-[11px] text-slate-500 tabular-nums">{call.lineDigits}</div>
                              )}
                            </TableCell>

                            <TableCell>
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-semibold text-slate-900 tabular-nums">
                                  {call.callerOrRecipientNumber}
                                </span>
                                {call.callerOrRecipientNumber !== 'Unknown' && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopyPhone(call.callerOrRecipientNumber)}
                                    className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                    title="Copy number"
                                  >
                                    {copiedPhone === call.callerOrRecipientNumber ? (
                                      <Check className="h-3 w-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                              {call.matchedEntities && call.matchedEntities.length > 1 ? (
                                <div className="mt-1 flex flex-col items-start gap-1">
                                  <Popover>
                                    <PopoverTrigger asChild>
                                      <button
                                        type="button"
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/25 hover:bg-[#095c7b]/15 transition-colors"
                                      >
                                        <Layers className="h-3 w-3 shrink-0" />
                                        <span>Multiple Matches ({call.matchedEntities.length})</span>
                                        <ChevronDown className="h-3 w-3 opacity-75 shrink-0" />
                                      </button>
                                    </PopoverTrigger>
                                    <PopoverContent align="start" className="w-72 p-0 bg-white shadow-lg border-slate-200">
                                      <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/80 text-xs font-semibold text-slate-800">
                                        {call.matchedEntities.length} Linked CRM Profiles
                                      </div>
                                      <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                                        {call.matchedEntities.map((entity) => (
                                          <Link
                                            key={`${entity.type}-${entity.id}`}
                                            href={entity.href}
                                            className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 transition-colors"
                                          >
                                            <div className="min-w-0">
                                              <div className="text-xs font-medium text-[#095c7b] truncate">
                                                {entity.name}
                                              </div>
                                              {entity.subtitle && (
                                                <div className="text-[11px] text-slate-500 truncate">
                                                  {entity.subtitle}
                                                </div>
                                              )}
                                            </div>
                                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 capitalize shrink-0">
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
                                          </Link>
                                        ))}
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                </div>
                              ) : call.matchedLead ? (
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <Link
                                    href={call.matchedLead.leadUrl}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] hover:underline"
                                  >
                                    <Building className="h-3 w-3" />
                                    {call.matchedLead.companyName}
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </Link>
                                  <LeadStatusBadge status={call.matchedLead.status as LeadStatus} />
                                </div>
                              ) : call.matchedPartner ? (
                                <Link
                                  href={call.matchedPartner.url}
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline"
                                >
                                  <User className="h-3 w-3" />
                                  {call.matchedPartner.name} ({call.matchedPartner.kind})
                                </Link>
                              ) : call.matchedEntities?.[0] ? (
                                <Link
                                  href={call.matchedEntities[0].href}
                                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] hover:underline"
                                >
                                  <User className="h-3 w-3" />
                                  {call.matchedEntities[0].name}
                                  {call.matchedEntities[0].subtitle ? ` (${call.matchedEntities[0].subtitle})` : ''}
                                </Link>
                              ) : (
                                <span className="text-[11px] text-slate-400">Unmatched number</span>
                              )}
                            </TableCell>

                            <TableCell className="text-right tabular-nums text-xs font-medium text-slate-800">
                              {formatDuration(call.duration)}
                            </TableCell>

                            <TableCell>
                              <div className="flex flex-col gap-1">
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'w-fit text-[11px]',
                                    call.callType === 'answered'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-rose-50 text-rose-800 border-rose-200'
                                  )}
                                >
                                  {call.missedReason}
                                </Badge>
                                {isMissedInbound && (
                                  <span
                                    className={cn(
                                      'text-[11px] font-medium',
                                      isUnaddressed ? 'text-rose-600' : 'text-emerald-700'
                                    )}
                                  >
                                    {call.followup.label}
                                  </span>
                                )}
                              </div>
                            </TableCell>

                            <TableCell className="text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                {callKey && transcript && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      setSelectedTranscriptViewer({
                                        transcript,
                                        leadId: call.matchedLead?.id || '',
                                        leadName: call.matchedLead?.companyName || call.callerOrRecipientNumber || 'Unknown',
                                      });
                                      setIsTranscriptViewerOpen(true);
                                    }}
                                    className="h-7 px-2 text-xs text-emerald-700 hover:bg-emerald-50"
                                    title="View transcript"
                                  >
                                    <FileText className="h-3.5 w-3.5 mr-1" />
                                    Transcript
                                  </Button>
                                )}
                                {callKey && !transcript && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleGetTranscriptForCall(call)}
                                    disabled={fetchingTranscriptId === callKey}
                                    className="h-7 px-2 text-xs text-violet-700 hover:bg-violet-50"
                                    title="Fetch transcript"
                                  >
                                    {fetchingTranscriptId === callKey ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                                    ) : (
                                      <FileText className="h-3.5 w-3.5 mr-1" />
                                    )}
                                    Fetch
                                  </Button>
                                )}
                                {call.recordingUrl && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    asChild
                                    className="h-7 px-2 text-xs text-slate-700"
                                    title="Listen to recording"
                                  >
                                    <a href={call.recordingUrl} target="_blank" rel="noopener noreferrer">
                                      <Volume2 className="h-3.5 w-3.5" />
                                    </a>
                                  </Button>
                                )}
                                {isUnaddressed && (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setResolvingCall(call)}
                                    className="h-7 px-2 text-xs border-rose-200 text-rose-700 hover:bg-rose-50"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                    Resolve
                                  </Button>
                                )}
                                {call.callerOrRecipientNumber !== 'Unknown' && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleInitiateCallback(call)}
                                    className="h-7 px-2 text-xs text-[#095c7b] hover:bg-sky-50"
                                    title="Call number"
                                  >
                                    <PhoneCall className="h-3.5 w-3.5" />
                                  </Button>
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
          </TabsContent>

          {/* TAB 3: PHONE LINES */}
          <TabsContent value="lines" className="space-y-4 mt-0">
            <div className={cn(CARD_CLASS, 'overflow-hidden')}>
              <div className="p-4 border-b border-slate-100">
                <h2 className="text-base font-bold text-slate-900">Phone Line Performance (Telcode &amp; DialPad)</h2>
                <p className="text-xs text-slate-600">
                  Inbound, outbound, missed rate, and follow-up rate per phone line. Click any line to filter the call log.
                </p>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/80">
                    <TableRow>
                      <TableHead className="text-xs font-semibold text-slate-700">Phone Line</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Provider</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700">Owner</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Total Calls</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inbound</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inbound Missed</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Outbound</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Missed Rate</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Follow-up Rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(reportData?.linesBreakdown || []).map((line: UnifiedPhoneLine) => (
                      <TableRow
                        key={line.lineKey}
                        onClick={() => handleDrillToLine(line.lineKey)}
                        className="hover:bg-slate-50/90 cursor-pointer transition-colors"
                      >
                        <TableCell>
                          <div className="font-semibold text-slate-900 text-xs">{line.name}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">{line.digits || line.lineId}</div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[11px]',
                              line.provider === 'telcode'
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : line.provider === 'aircall'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                            )}
                          >
                            {line.provider === 'telcode' ? 'Telcode' : line.provider === 'aircall' ? 'AirCall' : 'DialPad'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-slate-700">{line.assignedUserName}</TableCell>
                        <TableCell className="text-right font-bold text-slate-900 tabular-nums">{line.totalCalls}</TableCell>
                        <TableCell className="text-right text-slate-800 tabular-nums">{line.inboundTotal}</TableCell>
                        <TableCell className="text-right text-rose-600 font-medium tabular-nums">{line.inboundMissed}</TableCell>
                        <TableCell className="text-right text-[#095c7b] font-medium tabular-nums">{line.outboundTotal}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">{line.missedRate}%</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">{line.followupRate}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </TabsContent>

          {/* TAB 4: ANALYTICS */}
          <TabsContent value="analytics" className="space-y-4 mt-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className={cn(CARD_CLASS, 'p-5')}>
                <h2 className="text-base font-bold text-slate-900">Hourly Call Distribution (Sydney Time)</h2>
                <p className="text-xs text-slate-600 mb-4">Inbound answered, inbound missed, and outbound volume by hour</p>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={reportData?.hourlyDistribution || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#334155' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                      <ChartTooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="inboundAnswered" name="Inbound Answered" stackId="a" fill="#10b981" />
                      <Bar dataKey="inboundMissed" name="Inbound Missed" stackId="a" fill="#ef4444" />
                      <Bar dataKey="outboundCount" name="Outbound" fill="#095c7b" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className={cn(CARD_CLASS, 'p-5')}>
                <h2 className="text-base font-bold text-slate-900">Day of Week Breakdown</h2>
                <p className="text-xs text-slate-600 mb-4">Inbound, outbound, and missed calls across the week</p>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={reportData?.dayOfWeekDistribution || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#334155' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#334155' }} />
                      <ChartTooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="inboundCount" name="Inbound" fill="#10b981" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="outboundCount" name="Outbound" fill="#095c7b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="missedCount" name="Missed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </TabsContent>
        </Tabs>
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
