'use client';

import * as React from 'react';
import Link from 'next/link';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { format, subDays } from 'date-fns';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Layers,
  Loader2,
  Moon,
  MoreHorizontal,
  PhoneCall,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  Users,
  Volume2,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatAustralianMobileDisplay, normalizeAustralianPhone } from '@/lib/phone-utils';
import { auth } from '@/lib/firebase';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import type {
  MatchedTelcodeEntity,
  TelcodeCallReportRow,
  TelcodeCallsReportResponse,
  TelcodeEntityType,
} from '@/services/telcode-reporting-server';

const ENTITY_TYPE_META: Record<
  TelcodeEntityType,
  { label: string; plural: string; badgeClass: string }
> = {
  companies: {
    label: 'Company',
    plural: 'Companies',
    badgeClass: 'bg-sky-50 text-[#095c7b] border-sky-200',
  },
  leads: {
    label: 'Lead',
    plural: 'Leads',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  franchisees: {
    label: 'Franchisee',
    plural: 'Franchisees',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  operators: {
    label: 'Operator',
    plural: 'Operators',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  users: {
    label: 'User',
    plural: 'Users',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

function getEntityTypeMeta(type: string | undefined | null) {
  if (type && type in ENTITY_TYPE_META) {
    return ENTITY_TYPE_META[type as TelcodeEntityType];
  }
  const normalized = String(type || '').toLowerCase().trim();
  if (normalized === 'company') return ENTITY_TYPE_META.companies;
  if (normalized === 'lead') return ENTITY_TYPE_META.leads;
  if (normalized === 'franchisee') return ENTITY_TYPE_META.franchisees;
  if (normalized === 'operator') return ENTITY_TYPE_META.operators;
  if (normalized === 'user') return ENTITY_TYPE_META.users;
  return {
    label: normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : 'Profile',
    plural: 'Profiles',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  };
}

function summarizeEntityTypes(entities: MatchedTelcodeEntity[]): string {
  const counts = new Map<TelcodeEntityType, number>();
  for (const e of entities) {
    counts.set(e.type, (counts.get(e.type) || 0) + 1);
  }
  const order: TelcodeEntityType[] = ['companies', 'leads', 'franchisees', 'operators', 'users'];
  return order
    .filter((t) => (counts.get(t) || 0) > 0)
    .map((t) => {
      const n = counts.get(t)!;
      return `${n} ${n === 1 ? getEntityTypeMeta(t).label : getEntityTypeMeta(t).plural}`;
    })
    .join(' · ');
}

interface TelcodeFilterState {
  fromDate: string;
  toDate: string;
  direction: 'all' | 'inbound' | 'outbound';
  officeHours: 'all' | 'after_hours' | 'office_hours';
  priority: string;
  messageTeam: string;
  matchStatus: 'all' | 'matched' | 'unassigned';
  search: string;
}

const PAGE_SIZE = 25;

function formatPhoneReadable(raw: string): string {
  if (!raw) return '—';
  const norm = normalizeAustralianPhone(raw);
  if (norm && norm.startsWith('04') && norm.length === 10) {
    return formatAustralianMobileDisplay(norm);
  }
  if (norm && norm.length === 10 && norm.startsWith('0')) {
    return `${norm.slice(0, 2)} ${norm.slice(2, 6)} ${norm.slice(6)}`;
  }
  return raw;
}

export interface TelcodeCallsClientProps {
  sourceMode?: 'all' | 'virtual_assistant';
}

export default function TelcodeCallsClient({
  sourceMode = 'all',
}: TelcodeCallsClientProps) {
  const initialFilters = React.useMemo<TelcodeFilterState>(() => {
    const today = new Date();
    return {
      fromDate: format(subDays(today, 14), 'yyyy-MM-dd'),
      toDate: format(today, 'yyyy-MM-dd'),
      direction: 'all',
      officeHours: 'all',
      priority: 'all',
      messageTeam: 'all',
      matchStatus: 'all',
      search: '',
    };
  }, []);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<TelcodeFilterState>(initialFilters);

  const [report, setReport] = React.useState<TelcodeCallsReportResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [selectedCall, setSelectedCall] = React.useState<TelcodeCallReportRow | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [enrichingKey, setEnrichingKey] = React.useState<string | null>(null);
  const { toast } = useToast();

  const handleEnrichCall = async (
    row: TelcodeCallReportRow,
    action: 'fetch_media' | 'generate_summary',
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    const key = `${row.callId}:${action}`;
    setEnrichingKey(key);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Authentication required: please sign in again.');
      }
      const idToken = await currentUser.getIdToken();
      const res = await fetch('/api/reports/telcode-calls/enrich', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          action,
          id: row.id,
          callId: row.callId,
          matchedEntityType: row.matchedEntityType,
          matchedEntityId: row.matchedEntityId,
          phoneNumber: row.callerNumber || row.callbackNumber,
          date: row.date,
          author: getDisplayUser(row),
          transcript: row.transcript,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Request failed');
      }

      const patch: Partial<TelcodeCallReportRow> = {
        ...(json.recordingUrl ? { recordingUrl: json.recordingUrl } : {}),
        ...(json.transcript ? { transcript: json.transcript } : {}),
        ...(json.summary ? { summary: json.summary } : {}),
      };

      setReport((prev) =>
        prev
          ? {
              ...prev,
              calls: prev.calls.map((c) => (c.callId === row.callId ? { ...c, ...patch } : c)),
            }
          : prev
      );
      setSelectedCall((prev) => (prev && prev.callId === row.callId ? { ...prev, ...patch } : prev));

      if (action === 'fetch_media') {
        if (json.foundRecording || json.foundTranscript || json.foundSummary) {
          const foundParts = [
            json.foundRecording ? 'recording' : '',
            json.foundTranscript ? 'transcript' : '',
            json.foundSummary ? 'AI summary' : '',
          ].filter(Boolean);
          toast({
            title: 'Telcode media synced',
            description: `Fetched ${foundParts.join(', ')} for this call.`,
          });
        } else {
          toast({
            title: 'No media available in Telcode',
            description: 'Telcode has no recording or transcript stored for this call.',
          });
        }
      } else {
        toast({
          title: 'AI Summary ready',
          description: 'Generated and saved AI call summary.',
        });
      }
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: action === 'fetch_media' ? 'Failed to fetch from Telcode' : 'Failed to generate AI summary',
        description: err?.message || 'An unexpected error occurred.',
      });
    } finally {
      setEnrichingKey((prev) => (prev === key ? null : prev));
    }
  };

  const fetchReport = React.useCallback(async (filters: TelcodeFilterState) => {
    setLoading(true);
    setError(null);
    try {
      const fromIso = new Date(`${filters.fromDate}T00:00:00`).toISOString();
      const toIso = new Date(`${filters.toDate}T23:59:59`).toISOString();
      const params = new URLSearchParams({
        from: fromIso,
        to: toIso,
        direction: filters.direction,
        officeHours: filters.officeHours,
        sourceMode,
        priority: filters.priority,
        messageTeam: filters.messageTeam,
        matchStatus: filters.matchStatus,
        search: filters.search,
      });
      const res = await fetch(`/api/reports/telcode-calls?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to load Telcode calls report');
      }
      setReport(json);
      setCurrentPage(1);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Telcode calls report');
    } finally {
      setLoading(false);
    }
  }, [sourceMode]);

  React.useEffect(() => {
    fetchReport(appliedFilters);
  }, [appliedFilters, fetchReport]);

  const handleApply = () => {
    applyFilters();
  };

  const handleReset = () => {
    resetFilters();
  };

  const handleQuickFilter = (patch: Partial<TelcodeFilterState>) => {
    applyFilters((prev) => ({ ...prev, ...patch }));
    if (patch.matchStatus !== undefined) updateDraftFilter('matchStatus', patch.matchStatus);
    if (patch.priority !== undefined) updateDraftFilter('priority', patch.priority);
    if (patch.direction !== undefined) updateDraftFilter('direction', patch.direction);
    if (patch.officeHours !== undefined) updateDraftFilter('officeHours', patch.officeHours);
  };

  const handleCopyPhone = (e: React.MouseEvent, callId: string, phone: string) => {
    e.stopPropagation();
    if (!phone) return;
    navigator.clipboard?.writeText(phone).catch(() => {});
    setCopiedId(callId);
    setTimeout(() => setCopiedId((prev) => (prev === callId ? null : prev)), 1500);
  };

  const handleExportCsv = () => {
    if (!report?.calls?.length) return;
    const headers = [
      'Date',
      'Office Hours',
      'Direction',
      'User / Agent',
      'Call ID',
      'Caller Name',
      'External Number',
      'Callback Number',
      'Business Name',
      'Matched Entity',
      'Matched Type',
      'Priority',
      'Message Team',
      'Call Reason',
      'Duration (s)',
      'Summary',
    ];
    const escape = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...report.calls.map((c) => {
        const matchedNames = c.matchedEntities?.length
          ? c.matchedEntities.map((e) => `${e.name} (${getEntityTypeMeta(e.type).label})`).join('; ')
          : c.matchedEntityName || '';
        const matchedTypes = c.matchedEntities?.length
          ? Array.from(new Set(c.matchedEntities.map((e) => getEntityTypeMeta(e.type).label))).join('; ')
          : c.matchedEntityType;
        return [
          c.date,
          c.isAfterHours ? 'After Office Hours' : 'Office Hours',
          c.direction,
          getDisplayUser(c),
          c.callId,
          c.callerName,
          c.callerNumber,
          c.callbackNumber,
          c.businessName,
          matchedNames,
          matchedTypes,
          c.priority,
          c.messageTeam,
          c.callReason,
          c.durationSeconds,
          c.summary,
        ]
          .map(escape)
          .join(',');
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `telcode-calls-report-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const priorityOptions = React.useMemo(
    () => [
      { value: 'all', label: 'All Priorities' },
      ...(report?.availablePriorities || []).map((p) => ({ value: p, label: p })),
    ],
    [report?.availablePriorities]
  );

  const teamOptions = React.useMemo(
    () => [
      { value: 'all', label: 'All Teams' },
      ...(report?.availableTeams || []).map((t) => ({ value: t, label: t })),
    ],
    [report?.availableTeams]
  );

  const directionOptions = [
    { value: 'all', label: 'All Directions' },
    { value: 'inbound', label: 'Inbound' },
    { value: 'outbound', label: 'Outbound' },
  ];

  const officeHoursOptions = [
    { value: 'all', label: 'All Hours' },
    { value: 'after_hours', label: 'After Office Hours' },
    { value: 'office_hours', label: 'Office Hours (9am–5pm)' },
  ];

  const matchStatusOptions = [
    { value: 'all', label: 'All Call Records' },
    { value: 'matched', label: 'Matched to CRM Profile' },
    { value: 'unassigned', label: 'Unassigned' },
  ];

  const getDisplayUser = (row: TelcodeCallReportRow) => {
    if (
      row.direction === 'inbound' &&
      row.calledNumber &&
      (!row.author || row.author === 'Telcode' || row.author === row.calledNumber)
    ) {
      return formatPhoneReadable(row.calledNumber);
    }
    return row.author || row.aiAgentName || 'Telcode';
  };

  const getEntityHref = (row: TelcodeCallReportRow) => {
    if (row.matchedEntities?.length === 1) return row.matchedEntities[0].href;
    if (!row.matchedEntityId) return null;
    if (row.matchedEntityType === 'companies') return `/companies/${row.matchedEntityId}`;
    if (row.matchedEntityType === 'leads') return `/leads/${row.matchedEntityId}`;
    if (row.matchedEntityType === 'franchisees') return '/admin/franchisees/directory';
    if (row.matchedEntityType === 'operators') return '/admin/franchisees/operators';
    if (row.matchedEntityType === 'users') return '/admin/settings/telephony';
    return null;
  };

  const totalCalls = report?.summary.totalCalls ?? 0;
  const matchedCalls = report?.summary.matchedCalls ?? 0;
  const unassignedCalls = report?.summary.unassignedCalls ?? 0;
  const urgentCalls = report?.summary.urgentCalls ?? 0;
  const inboundCalls = report?.summary.inboundCalls ?? 0;
  const outboundCalls = report?.summary.outboundCalls ?? 0;
  const afterHoursCalls = report?.summary.afterHoursCalls ?? 0;
  const afterHoursRate = totalCalls > 0 ? Math.round((afterHoursCalls / totalCalls) * 100) : 0;
  const matchRate = totalCalls > 0 ? Math.round((matchedCalls / totalCalls) * 100) : 0;

  const allCalls = report?.calls || [];
  const totalPages = Math.max(1, Math.ceil(allCalls.length / PAGE_SIZE));
  const paginatedCalls = React.useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return allCalls.slice(start, start + PAGE_SIZE);
  }, [allCalls, currentPage]);

  return (
    <div className="min-h-screen bg-[#d0dfcd] pb-12">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
        <PageHeader
          title={sourceMode === 'virtual_assistant' ? 'Virtual Assistant Calls (Telcode AI)' : 'Telcode & Virtual Assistant Calls'}
          description={
            sourceMode === 'virtual_assistant'
              ? 'Dedicated reporting for AI Virtual Assistant calls via Telcode, including priority, team routing, after-hours tracking, transcripts, and AI summaries.'
              : 'Inbound and outbound Telcode & Virtual Assistant calls matched by normalized Australian phone number (+61 / 04) against ProspectPlus leads and companies.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild className="bg-white/95 border-[#1A3D33]/15 hover:bg-white">
                <Link href="/calls">
                  <PhoneCall className="h-4 w-4 mr-1.5 text-[#095c7b]" />
                  Unified Calls Report
                </Link>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={!allCalls.length}
                className="bg-white/95 border-[#1A3D33]/15 hover:bg-white"
              >
                <Download className="h-4 w-4 mr-1.5 text-[#095c7b]" />
                Export CSV
              </Button>
            </div>
          }
        />

        {/* Cohesive KPI Summary Strip */}
        <section
          aria-label="Call summary metrics"
          className="bg-white rounded-xl border border-[#1A3D33]/10 shadow-sm overflow-hidden"
        >
          <div className="grid grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            <button
              type="button"
              onClick={() =>
                handleQuickFilter({
                  matchStatus: 'all',
                  direction: 'all',
                  priority: 'all',
                  officeHours: 'all',
                })
              }
              className="text-left px-5 py-4 hover:bg-slate-50/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset"
            >
              <div className="text-xs font-medium text-[#2A4E43] uppercase tracking-wider">
                Total Telcode Calls
              </div>
              <div className="mt-1.5 flex items-baseline gap-3">
                <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  <AnimatedMetric value={totalCalls} />
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {inboundCalls} in · {outboundCalls} out
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleQuickFilter({ matchStatus: 'matched' })}
              className={cn(
                'text-left px-5 py-4 hover:bg-emerald-50/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset',
                appliedFilters.matchStatus === 'matched' && 'bg-emerald-50/50'
              )}
            >
              <div className="text-xs font-medium text-[#2A4E43] uppercase tracking-wider flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Matched to CRM
              </div>
              <div className="mt-1.5 flex items-baseline gap-2.5">
                <span className="text-3xl font-bold tracking-tight text-emerald-700 tabular-nums">
                  <AnimatedMetric value={matchedCalls} />
                </span>
                <span className="text-xs font-medium text-emerald-700/80 tabular-nums">
                  {matchRate}% match rate
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleQuickFilter({ matchStatus: 'unassigned' })}
              className={cn(
                'text-left px-5 py-4 hover:bg-amber-50/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset',
                appliedFilters.matchStatus === 'unassigned' && 'bg-amber-50/50'
              )}
            >
              <div className="text-xs font-medium text-[#2A4E43] uppercase tracking-wider flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-amber-600" />
                Unassigned
              </div>
              <div className="mt-1.5 flex items-baseline gap-2.5">
                <span className="text-3xl font-bold tracking-tight text-amber-700 tabular-nums">
                  <AnimatedMetric value={unassignedCalls} />
                </span>
                <span className="text-xs text-slate-500">
                  {unassignedCalls > 0 ? 'Needs profile link' : 'All matched'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleQuickFilter({ priority: urgentCalls > 0 ? 'URGENT' : 'all' })}
              className="text-left px-5 py-4 hover:bg-rose-50/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset"
            >
              <div className="text-xs font-medium text-[#2A4E43] uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className={cn('h-3.5 w-3.5', urgentCalls > 0 ? 'text-rose-600' : 'text-slate-400')} />
                Urgent Priority
              </div>
              <div className="mt-1.5 flex items-baseline gap-2.5">
                <span
                  className={cn(
                    'text-3xl font-bold tracking-tight tabular-nums',
                    urgentCalls > 0 ? 'text-rose-700' : 'text-slate-400'
                  )}
                >
                  <AnimatedMetric value={urgentCalls} />
                </span>
                <span className="text-xs text-slate-500">
                  {urgentCalls > 0 ? 'Requires follow-up' : 'None flagged'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                handleQuickFilter({
                  officeHours: appliedFilters.officeHours === 'after_hours' ? 'all' : 'after_hours',
                })
              }
              className={cn(
                'col-span-2 lg:col-span-1 text-left px-5 py-4 hover:bg-indigo-50/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset',
                appliedFilters.officeHours === 'after_hours' && 'bg-indigo-50/60'
              )}
            >
              <div className="text-xs font-medium text-[#2A4E43] uppercase tracking-wider flex items-center gap-1.5">
                <Moon className={cn('h-3.5 w-3.5', afterHoursCalls > 0 ? 'text-indigo-600' : 'text-slate-400')} />
                After Office Hours
              </div>
              <div className="mt-1.5 flex items-baseline gap-2.5">
                <span
                  className={cn(
                    'text-3xl font-bold tracking-tight tabular-nums',
                    afterHoursCalls > 0 ? 'text-indigo-700' : 'text-slate-400'
                  )}
                >
                  <AnimatedMetric value={afterHoursCalls} />
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {afterHoursCalls > 0 ? `${afterHoursRate}% of calls` : 'Outside 9–5 M–F'}
                </span>
              </div>
            </button>
          </div>
        </section>

        {/* Staged Filter Bar */}
        <section
          aria-label="Filter calls"
          className="bg-white rounded-xl border border-[#1A3D33]/10 shadow-sm px-5 py-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                From Date
              </label>
              <Input
                type="date"
                value={draftFilters.fromDate}
                onChange={(e) => updateDraftFilter('fromDate', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                className="h-9"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                To Date
              </label>
              <Input
                type="date"
                value={draftFilters.toDate}
                onChange={(e) => updateDraftFilter('toDate', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                className="h-9"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <PhoneCall className="h-3.5 w-3.5 text-slate-500" />
                Direction
              </label>
              <SearchableSelect
                value={draftFilters.direction}
                onValueChange={(v) =>
                  updateDraftFilter('direction', (v as TelcodeFilterState['direction']) || 'all')
                }
                options={directionOptions}
                placeholder="All Directions"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Moon className="h-3.5 w-3.5 text-slate-500" />
                Office Hours
              </label>
              <SearchableSelect
                value={draftFilters.officeHours}
                onValueChange={(v) =>
                  updateDraftFilter('officeHours', (v as TelcodeFilterState['officeHours']) || 'all')
                }
                options={officeHoursOptions}
                placeholder="All Hours"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-slate-500" />
                Match Status
              </label>
              <SearchableSelect
                value={draftFilters.matchStatus}
                onValueChange={(v) =>
                  updateDraftFilter('matchStatus', (v as TelcodeFilterState['matchStatus']) || 'all')
                }
                options={matchStatusOptions}
                placeholder="All Call Records"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-slate-500" />
                Message Team
              </label>
              <SearchableSelect
                value={draftFilters.messageTeam}
                onValueChange={(v) => updateDraftFilter('messageTeam', v || 'all')}
                options={teamOptions}
                placeholder="All Teams"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-slate-500" />
                Priority
              </label>
              <SearchableSelect
                value={draftFilters.priority}
                onValueChange={(v) => updateDraftFilter('priority', v || 'all')}
                options={priorityOptions}
                placeholder="All Priorities"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search
              </label>
              <Input
                placeholder="Phone, user, business..."
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                className="h-9"
              />
            </div>
          </div>

          <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {hasUnappliedFilters
                ? 'Filter changes staged — click Apply Filters to refresh.'
                : `Showing ${allCalls.length} call${allCalls.length === 1 ? '' : 's'} for selected range.`}
            </p>
            <ApplyFiltersButton
              onApply={handleApply}
              onReset={handleReset}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading}
            />
          </div>
        </section>

        {/* Call Log Table */}
        <section
          aria-label="Telcode call log"
          className="bg-white rounded-xl border border-[#1A3D33]/10 shadow-sm overflow-hidden"
        >
          {error ? (
            <div className="p-6 text-sm text-rose-700 bg-rose-50/50 border-b border-rose-100 flex items-center justify-between">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={() => fetchReport(appliedFilters)}>
                Retry
              </Button>
            </div>
          ) : loading ? (
            <div className="p-10 space-y-3">
              {[...Array(5)].map((_, idx) => (
                <div key={idx} className="h-11 bg-slate-100 animate-pulse rounded-md" />
              ))}
            </div>
          ) : !allCalls.length ? (
            <div className="p-12 text-center space-y-2">
              <PhoneCall className="h-8 w-8 text-slate-300 mx-auto" />
              <div className="text-sm font-medium text-slate-700">No Telcode calls match these filters</div>
              <p className="text-xs text-slate-500">
                Try expanding the date range or resetting your active filters.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead className="bg-[#f4f7f5] border-b border-[#1A3D33]/12 text-[11px] uppercase tracking-[0.06em] text-[#2A4E43]">
                    <tr>
                      <th scope="col" className="text-left px-4 py-3 font-semibold whitespace-nowrap w-[128px]">Date / Time</th>
                      <th scope="col" className="text-left px-4 py-3 font-semibold whitespace-nowrap">Direction &amp; User</th>
                      <th scope="col" className="text-left px-4 py-3 font-semibold whitespace-nowrap">External Number</th>
                      <th scope="col" className="text-left px-4 py-3 font-semibold whitespace-nowrap">CRM Profile / Business</th>
                      <th scope="col" className="text-left px-4 py-3 font-semibold min-w-[260px]">AI Context &amp; Notes</th>
                      <th scope="col" className="text-right px-4 py-3 font-semibold whitespace-nowrap w-[88px]">Duration</th>
                      <th scope="col" className="text-right px-4 py-3 font-semibold whitespace-nowrap w-[132px]">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedCalls.map((row) => {
                      const href = getEntityHref(row);
                      const isUrgent = row.priority.toUpperCase() === 'URGENT';
                      const isOutbound = row.direction === 'outbound';
                      const rawPhone = row.callerNumber || row.callbackNumber || '';
                      const displayPhone = formatPhoneReadable(rawPhone);
                      const profileLabel = row.matchedEntityName || row.businessName || '';
                      const showDistinctCallerName =
                        Boolean(row.callerName) &&
                        row.callerName.toLowerCase() !== profileLabel.toLowerCase();
                      const parsedDate = row.date ? new Date(row.date) : null;
                      const datePart = parsedDate && !isNaN(parsedDate.getTime()) ? format(parsedDate, 'dd MMM yyyy') : '—';
                      const timePart = parsedDate && !isNaN(parsedDate.getTime()) ? format(parsedDate, 'HH:mm') : '';
                      const hasDuration = row.durationSeconds > 0;

                      return (
                        <tr
                          key={row.callId}
                          tabIndex={0}
                          onClick={() => setSelectedCall(row)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedCall(row);
                            }
                          }}
                          className="hover:bg-[#d0dfcd]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset transition-colors cursor-pointer group align-middle"
                        >
                          <td className="px-4 py-3.5 whitespace-nowrap tabular-nums">
                            <div className="text-xs sm:text-sm font-medium text-slate-900">
                              {datePart}
                            </div>
                            {timePart && (
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {timePart}
                              </div>
                            )}
                            {row.isAfterHours && (
                              <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                                <Moon className="h-2.5 w-2.5 shrink-0" />
                                After Hours
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border leading-tight',
                                  isOutbound
                                    ? 'bg-sky-50 text-[#095c7b] border-sky-200/80'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                )}
                              >
                                {isOutbound ? (
                                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                                ) : (
                                  <ArrowDownLeft className="h-3 w-3 shrink-0" />
                                )}
                                {isOutbound ? 'Outbound' : 'Inbound'}
                              </span>
                              <span className="text-xs font-medium text-slate-800">
                                {getDisplayUser(row)}
                              </span>
                            </div>
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs sm:text-sm font-semibold text-slate-900 tabular-nums tracking-tight">
                                {displayPhone}
                              </span>
                              {rawPhone && (
                                <button
                                  type="button"
                                  aria-label={`Copy ${rawPhone}`}
                                  onClick={(e) => handleCopyPhone(e, row.callId, rawPhone)}
                                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-md hover:bg-[#1A3D33]/10 text-slate-500 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-all"
                                >
                                  {copiedId === row.callId ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                            {showDistinctCallerName && (
                              <div className="text-[11px] text-slate-600 mt-0.5 truncate max-w-[160px]">
                                {row.callerName}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {row.matchedEntities && row.matchedEntities.length > 1 ? (
                              <div className="flex flex-col items-start gap-1">
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#095c7b]/8 text-[#095c7b] border border-[#095c7b]/25 hover:bg-[#095c7b]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] transition-colors whitespace-nowrap"
                                    >
                                      <Layers className="h-3.5 w-3.5 shrink-0" />
                                      <span>Multiple Matches ({row.matchedEntities.length})</span>
                                      <ChevronDown className="h-3 w-3 opacity-75 shrink-0" />
                                    </button>
                                  </PopoverTrigger>
                                  <PopoverContent
                                    align="start"
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-80 p-0 bg-white shadow-lg border-slate-200"
                                  >
                                    <div className="px-3 py-2.5 border-b border-slate-100 bg-slate-50/80">
                                      <div className="text-xs font-semibold text-slate-800">
                                        {row.matchedEntities.length} Linked CRM Profiles
                                      </div>
                                      <div className="text-[11px] text-slate-600 mt-0.5">
                                        Phone {displayPhone} matches multiple records
                                      </div>
                                    </div>
                                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                                      {row.matchedEntities.map((entity) => {
                                        const meta = getEntityTypeMeta(entity.type);
                                        return (
                                          <Link
                                            key={`${entity.type}-${entity.id}`}
                                            href={entity.href}
                                            target="_blank"
                                            className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 transition-colors"
                                          >
                                            <div className="min-w-0">
                                              <div className="text-xs font-medium text-[#095c7b] truncate">
                                                {entity.name}
                                              </div>
                                              {entity.subtitle && (
                                                <div className="text-[11px] text-slate-600 truncate">
                                                  {entity.subtitle}
                                                </div>
                                              )}
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                              <Badge
                                                variant="outline"
                                                className={cn('text-[10px] px-1.5 py-0 font-medium', meta.badgeClass)}
                                              >
                                                {meta.label}
                                              </Badge>
                                              <ExternalLink className="h-3 w-3 text-slate-500" />
                                            </div>
                                          </Link>
                                        );
                                      })}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                                <span className="text-[11px] text-slate-600 pl-0.5">
                                  {summarizeEntityTypes(row.matchedEntities)}
                                </span>
                              </div>
                            ) : row.matchedEntities && row.matchedEntities.length === 1 ? (
                              (() => {
                                const entity = row.matchedEntities[0];
                                const meta = getEntityTypeMeta(entity.type);
                                return (
                                  <div className="flex flex-col items-start gap-1">
                                    <Link
                                      href={entity.href}
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 text-sm font-semibold text-[#095c7b] hover:underline underline-offset-2 max-w-[210px]"
                                    >
                                      <span className="truncate">{entity.name || 'CRM Profile'}</span>
                                      <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                                    </Link>
                                    <div className="flex items-center gap-1.5">
                                      <Badge
                                        variant="outline"
                                        className={cn('text-[10px] px-2 py-0 font-medium rounded-full', meta.badgeClass)}
                                      >
                                        {meta.label}
                                      </Badge>
                                      {entity.subtitle && (
                                        <span className="text-[11px] text-slate-600 truncate max-w-[140px]">
                                          {entity.subtitle}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()
                            ) : href ? (
                              <div className="flex flex-col items-start gap-1">
                                <Link
                                  href={href}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 text-sm font-semibold text-[#095c7b] hover:underline underline-offset-2 max-w-[210px]"
                                >
                                  <span className="truncate">{profileLabel || 'CRM Profile'}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />
                                </Link>
                                <span className="text-[11px] text-slate-600 capitalize">
                                  {row.matchedEntityType === 'companies' ? 'Company' : 'Lead'}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-start gap-1">
                                {profileLabel && (
                                  <span className="text-xs font-medium text-slate-700 max-w-[200px] truncate">
                                    {profileLabel}
                                  </span>
                                )}
                                <Badge
                                  variant="outline"
                                  className="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border-amber-200 font-medium"
                                >
                                  Unassigned
                                </Badge>
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 max-w-md">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isUrgent && (
                                <Badge variant="destructive" className="text-[10px] px-2 py-0 rounded-full">
                                  URGENT
                                </Badge>
                              )}
                              {row.messageTeam && (
                                <Badge variant="secondary" className="text-[10px] px-2 py-0 rounded-full font-medium">
                                  {row.messageTeam}
                                </Badge>
                              )}
                              {row.recordingUrl && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-2 py-0 rounded-full bg-slate-50 text-slate-700 border-slate-200 font-medium"
                                >
                                  <Volume2 className="h-2.5 w-2.5 mr-1 text-[#095c7b]" />
                                  Audio
                                </Badge>
                              )}
                              {row.callReason && (
                                <span className="text-xs font-semibold text-slate-900">
                                  {row.callReason}
                                </span>
                              )}
                            </div>
                            {row.summary ? (
                              <p className="text-xs text-slate-600 leading-relaxed line-clamp-2 mt-1">
                                {row.summary}
                              </p>
                            ) : (
                              !row.callReason &&
                              !row.recordingUrl &&
                              !row.messageTeam && (
                                <span className="text-xs text-slate-500">Standard Telcode call</span>
                              )
                            )}
                          </td>

                          <td
                            className={cn(
                              'px-4 py-3.5 whitespace-nowrap text-right tabular-nums text-xs sm:text-sm',
                              hasDuration ? 'font-semibold text-slate-900' : 'text-slate-500'
                            )}
                          >
                            {row.durationLabel || `${row.durationSeconds}s`}
                          </td>

                          <td className="px-4 py-3.5 text-right whitespace-nowrap w-[132px]">
                            <div
                              className="inline-flex items-center justify-end gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {hasDuration && (!row.recordingUrl || !row.transcript || !row.summary) && (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      aria-label="More call actions"
                                      title="Fetch recording, transcript, or AI summary"
                                      disabled={
                                        enrichingKey === `${row.callId}:fetch_media` ||
                                        enrichingKey === `${row.callId}:generate_summary`
                                      }
                                      className="h-8 w-8 p-0 border-slate-200 text-slate-600 hover:text-[#095c7b] hover:border-[#095c7b]/40 hover:bg-[#095c7b]/5 transition-colors"
                                    >
                                      {enrichingKey === `${row.callId}:fetch_media` ||
                                      enrichingKey === `${row.callId}:generate_summary` ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />
                                      ) : (
                                        <MoreHorizontal className="h-4 w-4" />
                                      )}
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-56 bg-white border-slate-200 shadow-lg">
                                    <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                                      Telcode Actions
                                    </DropdownMenuLabel>
                                    <DropdownMenuSeparator />
                                    {(!row.recordingUrl || !row.transcript) && (
                                      <DropdownMenuItem
                                        onClick={() => handleEnrichCall(row, 'fetch_media')}
                                        className="cursor-pointer text-xs font-medium text-slate-700 focus:text-[#095c7b] focus:bg-[#095c7b]/5"
                                      >
                                        <RefreshCw className="h-3.5 w-3.5 mr-2 text-[#095c7b]" />
                                        {row.recordingUrl ? 'Get Transcript' : 'Fetch Recording & Transcript'}
                                      </DropdownMenuItem>
                                    )}
                                    {!row.summary && (
                                      <DropdownMenuItem
                                        onClick={() => handleEnrichCall(row, 'generate_summary')}
                                        className="cursor-pointer text-xs font-medium text-slate-700 focus:text-indigo-700 focus:bg-indigo-50"
                                      >
                                        <Sparkles className="h-3.5 w-3.5 mr-2 text-indigo-600" />
                                        Get AI Summary
                                      </DropdownMenuItem>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              )}
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedCall(row);
                                }}
                                className="h-8 px-2.5 text-xs font-medium border-slate-200 text-slate-700 hover:bg-[#095c7b] hover:text-white hover:border-[#095c7b] transition-colors"
                              >
                                <FileText className="h-3.5 w-3.5 mr-1.5" />
                                Inspect
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Footer */}
              <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-600">
                <span className="tabular-nums">
                  Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(currentPage * PAGE_SIZE, allCalls.length)} of {allCalls.length} calls
                </span>
                {totalPages > 1 && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="h-7 px-2 bg-white"
                    >
                      <ChevronLeft className="h-3.5 w-3.5 mr-0.5" />
                      Prev
                    </Button>
                    <span className="px-2 tabular-nums font-medium">
                      Page {currentPage} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={currentPage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="h-7 px-2 bg-white"
                    >
                      Next
                      <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Right-Side Call Inspector Drawer */}
      <Sheet open={Boolean(selectedCall)} onOpenChange={(open) => !open && setSelectedCall(null)}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto bg-white">
          {selectedCall && (
            <div className="space-y-5">
              <SheetHeader className="border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <Badge
                    variant="outline"
                    className={
                      selectedCall.direction === 'outbound'
                        ? 'bg-sky-50 text-[#095c7b] border-sky-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    }
                  >
                    {selectedCall.direction === 'outbound' ? 'Outbound' : 'Inbound'}
                  </Badge>
                  {selectedCall.isAfterHours && (
                    <Badge
                      variant="outline"
                      className="bg-indigo-50 text-indigo-700 border-indigo-200 inline-flex items-center gap-1"
                    >
                      <Moon className="h-3 w-3" />
                      After Office Hours
                    </Badge>
                  )}
                  {selectedCall.priority && (
                    <Badge
                      variant={
                        selectedCall.priority.toUpperCase() === 'URGENT' ? 'destructive' : 'secondary'
                      }
                    >
                      {selectedCall.priority}
                    </Badge>
                  )}
                  {selectedCall.messageTeam && (
                    <Badge variant="secondary">{selectedCall.messageTeam}</Badge>
                  )}
                </div>
                <SheetTitle className="text-xl text-slate-900">
                  {selectedCall.matchedEntities && selectedCall.matchedEntities.length > 1
                    ? `${selectedCall.matchedEntities.length} Linked Profiles · ${formatPhoneReadable(selectedCall.callerNumber)}`
                    : selectedCall.matchedEntityName ||
                      selectedCall.businessName ||
                      selectedCall.callerName ||
                      formatPhoneReadable(selectedCall.callerNumber)}
                </SheetTitle>
                <SheetDescription className="text-xs text-slate-500 tabular-nums">
                  {selectedCall.date
                    ? format(new Date(selectedCall.date), 'dd MMM yyyy, HH:mm')
                    : '—'}{' '}
                  · {selectedCall.durationLabel || `${selectedCall.durationSeconds}s`} ·{' '}
                  {getDisplayUser(selectedCall)}
                </SheetDescription>
              </SheetHeader>

              {/* Linked CRM Profiles */}
              {selectedCall.matchedEntities && selectedCall.matchedEntities.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-[#095c7b]" />
                      {selectedCall.matchedEntities.length === 1
                        ? `Linked ${getEntityTypeMeta(selectedCall.matchedEntities[0].type).label}`
                        : `Linked CRM Profiles (${selectedCall.matchedEntities.length})`}
                    </div>
                    {selectedCall.matchedEntities.length > 1 && (
                      <span className="text-[11px] text-slate-500">
                        {summarizeEntityTypes(selectedCall.matchedEntities)}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                    {selectedCall.matchedEntities.map((entity) => {
                      const meta = getEntityTypeMeta(entity.type);
                      return (
                        <div
                          key={`${entity.type}-${entity.id}`}
                          className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#d0dfcd]/40 border border-[#1A3D33]/15"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="outline"
                                className={cn('text-[10px] px-1.5 py-0 font-medium', meta.badgeClass)}
                              >
                                {meta.label}
                              </Badge>
                              {entity.subtitle && (
                                <span className="text-[11px] text-[#2A4E43] truncate">
                                  {entity.subtitle}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-semibold text-[#1A3D33] truncate mt-1">
                              {entity.name}
                            </div>
                          </div>
                          <Button size="sm" asChild className="bg-[#095c7b] hover:bg-[#07475f] text-white shrink-0">
                            <Link href={entity.href} target="_blank">
                              Open
                              <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
                            </Link>
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : getEntityHref(selectedCall) ? (
                <div className="flex items-center justify-between p-3 rounded-lg bg-[#d0dfcd]/40 border border-[#1A3D33]/15">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider font-semibold text-[#2A4E43]">
                      Linked {selectedCall.matchedEntityType === 'companies' ? 'Company' : 'Lead'}
                    </div>
                    <div className="text-sm font-semibold text-[#1A3D33]">
                      {selectedCall.matchedEntityName || selectedCall.businessName || selectedCall.matchedEntityId}
                    </div>
                  </div>
                  <Button size="sm" asChild className="bg-[#095c7b] hover:bg-[#07475f] text-white">
                    <Link href={getEntityHref(selectedCall)!}>
                      Open Profile
                      <ExternalLink className="h-3.5 w-3.5 ml-1.5" />
                    </Link>
                  </Button>
                </div>
              ) : null}

              {/* Metadata Grid */}
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 text-sm">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    External Number
                  </div>
                  <div className="font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                    {formatPhoneReadable(selectedCall.callerNumber)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Callback Number
                  </div>
                  <div className="font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                    {formatPhoneReadable(selectedCall.callbackNumber)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    User / Agent
                  </div>
                  <div className="font-medium text-slate-800 mt-0.5">
                    {getDisplayUser(selectedCall)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Call Reason
                  </div>
                  <div className="font-medium text-slate-800 mt-0.5">
                    {selectedCall.callReason || '—'}
                  </div>
                </div>
              </div>

              {/* Recording */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-[#095c7b]" />
                    Call Recording
                  </div>
                  {(!selectedCall.recordingUrl || !selectedCall.transcript) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={enrichingKey === `${selectedCall.callId}:fetch_media`}
                      onClick={() => handleEnrichCall(selectedCall, 'fetch_media')}
                      className="h-7 px-2.5 text-xs border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white"
                    >
                      {enrichingKey === `${selectedCall.callId}:fetch_media` ? (
                        <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3 mr-1.5" />
                      )}
                      {selectedCall.recordingUrl ? 'Fetch Transcript' : 'Fetch Recording & Transcript'}
                    </Button>
                  )}
                </div>
                {selectedCall.recordingUrl ? (
                  <audio controls src={selectedCall.recordingUrl} className="w-full" />
                ) : (
                  <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200/80">
                    No recording saved yet. Click <strong>Fetch Recording &amp; Transcript</strong> to check Telcode.
                  </p>
                )}
              </div>

              {/* AI Summary */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#095c7b]" />
                    AI Call Summary
                  </div>
                  {!selectedCall.summary && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={enrichingKey === `${selectedCall.callId}:generate_summary`}
                      onClick={() => handleEnrichCall(selectedCall, 'generate_summary')}
                      className="h-7 px-2.5 text-xs border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white"
                    >
                      {enrichingKey === `${selectedCall.callId}:generate_summary` ? (
                        <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3 mr-1.5" />
                      )}
                      Get AI Summary
                    </Button>
                  )}
                </div>
                {selectedCall.summary ? (
                  <p className="text-sm text-slate-700 bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 leading-relaxed">
                    {selectedCall.summary}
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200/80">
                    No AI summary yet. Click <strong>Get AI Summary</strong> to fetch Telcode&apos;s analysis or summarize the transcript with AI.
                  </p>
                )}
              </div>

              {/* Transcript */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700">Transcript</div>
                {selectedCall.transcript ? (
                  <pre className="whitespace-pre-wrap text-xs text-slate-700 bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 font-sans leading-relaxed">
                    {selectedCall.transcript}
                  </pre>
                ) : (
                  <p className="text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200/80">
                    No transcript saved yet.
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-400 font-mono">
                Call ID: {selectedCall.callId}
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
