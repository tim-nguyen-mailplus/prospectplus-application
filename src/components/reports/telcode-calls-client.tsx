'use client';

import * as React from 'react';
import Link from 'next/link';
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
  PhoneCall,
  Search,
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
import { formatAustralianMobileDisplay, normalizeAustralianPhone } from '@/lib/phone-utils';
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
};

function summarizeEntityTypes(entities: MatchedTelcodeEntity[]): string {
  const counts = new Map<TelcodeEntityType, number>();
  for (const e of entities) {
    counts.set(e.type, (counts.get(e.type) || 0) + 1);
  }
  const order: TelcodeEntityType[] = ['companies', 'leads', 'franchisees', 'operators'];
  return order
    .filter((t) => (counts.get(t) || 0) > 0)
    .map((t) => {
      const n = counts.get(t)!;
      return `${n} ${n === 1 ? ENTITY_TYPE_META[t].label : ENTITY_TYPE_META[t].plural}`;
    })
    .join(' · ');
}

interface TelcodeFilterState {
  fromDate: string;
  toDate: string;
  direction: 'all' | 'inbound' | 'outbound';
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

export default function TelcodeCallsClient() {
  const initialFilters = React.useMemo<TelcodeFilterState>(() => {
    const today = new Date();
    return {
      fromDate: format(subDays(today, 14), 'yyyy-MM-dd'),
      toDate: format(today, 'yyyy-MM-dd'),
      direction: 'all',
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
  }, []);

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
    updateDraftFilter('matchStatus', patch.matchStatus ?? draftFilters.matchStatus);
    if (patch.priority !== undefined) updateDraftFilter('priority', patch.priority);
    if (patch.direction !== undefined) updateDraftFilter('direction', patch.direction);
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
          ? c.matchedEntities.map((e) => `${e.name} (${ENTITY_TYPE_META[e.type].label})`).join('; ')
          : c.matchedEntityName || '';
        const matchedTypes = c.matchedEntities?.length
          ? Array.from(new Set(c.matchedEntities.map((e) => ENTITY_TYPE_META[e.type].label))).join('; ')
          : c.matchedEntityType;
        return [
          c.date,
          c.direction,
          c.author,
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

  const matchStatusOptions = [
    { value: 'all', label: 'All Call Records' },
    { value: 'matched', label: 'Matched to CRM Profile' },
    { value: 'unassigned', label: 'Unassigned' },
  ];

  const getEntityHref = (row: TelcodeCallReportRow) => {
    if (row.matchedEntities?.length === 1) return row.matchedEntities[0].href;
    if (!row.matchedEntityId) return null;
    if (row.matchedEntityType === 'companies') return `/companies/${row.matchedEntityId}`;
    if (row.matchedEntityType === 'leads') return `/leads/${row.matchedEntityId}`;
    if (row.matchedEntityType === 'franchisees') return '/admin/franchisees/directory';
    if (row.matchedEntityType === 'operators') return '/admin/franchisees/operators';
    return null;
  };

  const totalCalls = report?.summary.totalCalls ?? 0;
  const matchedCalls = report?.summary.matchedCalls ?? 0;
  const unassignedCalls = report?.summary.unassignedCalls ?? 0;
  const urgentCalls = report?.summary.urgentCalls ?? 0;
  const inboundCalls = report?.summary.inboundCalls ?? 0;
  const outboundCalls = report?.summary.outboundCalls ?? 0;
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
          title="Telcode & Virtual Assistant Calls"
          description="Inbound and outbound Telcode & Virtual Assistant calls matched by normalized Australian phone number (+61 / 04) against ProspectPlus leads and companies."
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
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            <button
              type="button"
              onClick={() => handleQuickFilter({ matchStatus: 'all', direction: 'all', priority: 'all' })}
              className="text-left px-5 py-4 hover:bg-slate-50/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-inset"
            >
              <div className="text-xs font-medium text-[#2A4E43] uppercase tracking-wider">
                Total Telcode Calls
              </div>
              <div className="mt-1.5 flex items-baseline gap-3">
                <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {totalCalls}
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
                  {matchedCalls}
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
                  {unassignedCalls}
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
                  {urgentCalls}
                </span>
                <span className="text-xs text-slate-500">
                  {urgentCalls > 0 ? 'Requires follow-up' : 'None flagged'}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3.5 items-end">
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
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/90 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="text-left px-4 py-3 font-semibold">Date / Time</th>
                      <th className="text-left px-4 py-3 font-semibold">Direction &amp; User</th>
                      <th className="text-left px-4 py-3 font-semibold">External Number</th>
                      <th className="text-left px-4 py-3 font-semibold">CRM Profile / Business</th>
                      <th className="text-left px-4 py-3 font-semibold">AI Context &amp; Notes</th>
                      <th className="text-right px-4 py-3 font-semibold">Duration</th>
                      <th className="text-right px-4 py-3 font-semibold">Inspect</th>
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

                      return (
                        <tr
                          key={row.callId}
                          onClick={() => setSelectedCall(row)}
                          className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                        >
                          <td className="px-4 py-3 whitespace-nowrap text-slate-700 tabular-nums text-xs sm:text-sm">
                            {row.date ? format(new Date(row.date), 'dd MMM yyyy, HH:mm') : '—'}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border',
                                  isOutbound
                                    ? 'bg-sky-50 text-[#095c7b] border-sky-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                )}
                              >
                                {isOutbound ? (
                                  <ArrowUpRight className="h-3 w-3" />
                                ) : (
                                  <ArrowDownLeft className="h-3 w-3" />
                                )}
                                {isOutbound ? 'Outbound' : 'Inbound'}
                              </span>
                            </div>
                            <div className="text-xs font-medium text-slate-800 mt-1">
                              {row.author || row.aiAgentName || 'Telcode'}
                            </div>
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs sm:text-sm font-medium text-slate-900 tabular-nums">
                                {displayPhone}
                              </span>
                              {rawPhone && (
                                <button
                                  type="button"
                                  aria-label={`Copy ${rawPhone}`}
                                  onClick={(e) => handleCopyPhone(e, row.callId, rawPhone)}
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:bg-slate-200/70 text-slate-500 transition-opacity"
                                >
                                  {copiedId === row.callId ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              )}
                            </div>
                            {showDistinctCallerName && (
                              <div className="text-xs text-slate-500 mt-0.5">{row.callerName}</div>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            {row.matchedEntities && row.matchedEntities.length > 1 ? (
                              <div className="flex flex-col items-start gap-1">
                                <Popover>
                                  <PopoverTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/25 hover:bg-[#095c7b]/15 transition-colors"
                                    >
                                      <Layers className="h-3.5 w-3.5 shrink-0" />
                                      <span>Multiple Matches ({row.matchedEntities.length})</span>
                                      <ChevronDown className="h-3 w-3 opacity-70" />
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
                                      <div className="text-[11px] text-slate-500 mt-0.5">
                                        Phone {displayPhone} matches multiple records
                                      </div>
                                    </div>
                                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                                      {row.matchedEntities.map((entity) => {
                                        const meta = ENTITY_TYPE_META[entity.type];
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
                                                <div className="text-[11px] text-slate-500 truncate">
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
                                              <ExternalLink className="h-3 w-3 text-slate-400" />
                                            </div>
                                          </Link>
                                        );
                                      })}
                                    </div>
                                  </PopoverContent>
                                </Popover>
                                <span className="text-[11px] text-slate-500">
                                  {summarizeEntityTypes(row.matchedEntities)}
                                </span>
                              </div>
                            ) : row.matchedEntities && row.matchedEntities.length === 1 ? (
                              (() => {
                                const entity = row.matchedEntities[0];
                                const meta = ENTITY_TYPE_META[entity.type];
                                return (
                                  <div className="flex flex-col items-start gap-1">
                                    <Link
                                      href={entity.href}
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 font-medium text-[#095c7b] hover:underline"
                                    >
                                      <span>{entity.name || 'CRM Profile'}</span>
                                      <ExternalLink className="h-3 w-3 shrink-0" />
                                    </Link>
                                    <div className="flex items-center gap-1.5">
                                      <Badge
                                        variant="outline"
                                        className={cn('text-[10px] px-1.5 py-0 font-medium', meta.badgeClass)}
                                      >
                                        {meta.label}
                                      </Badge>
                                      {entity.subtitle && (
                                        <span className="text-[11px] text-slate-500 truncate max-w-[140px]">
                                          {entity.subtitle}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()
                            ) : href ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <Link
                                  href={href}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 font-medium text-[#095c7b] hover:underline"
                                >
                                  <span>{profileLabel || 'CRM Profile'}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </Link>
                                <span className="text-[11px] text-slate-500 capitalize">
                                  {row.matchedEntityType === 'companies' ? 'Company' : 'Lead'}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-start gap-1">
                                {profileLabel && (
                                  <span className="font-medium text-slate-800">{profileLabel}</span>
                                )}
                                <Badge
                                  variant="outline"
                                  className="text-[11px] bg-amber-50 text-amber-800 border-amber-200 font-medium"
                                >
                                  Unassigned
                                </Badge>
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3 max-w-md">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isUrgent && (
                                <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                                  URGENT
                                </Badge>
                              )}
                              {row.messageTeam && (
                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                                  {row.messageTeam}
                                </Badge>
                              )}
                              {row.recordingUrl && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1.5 py-0 bg-slate-50 text-slate-700 border-slate-200"
                                >
                                  <Volume2 className="h-2.5 w-2.5 mr-1 text-[#095c7b]" />
                                  Audio
                                </Badge>
                              )}
                              {row.callReason && (
                                <span className="text-xs font-semibold text-slate-800">
                                  {row.callReason}
                                </span>
                              )}
                            </div>
                            {row.summary ? (
                              <p className="text-xs text-slate-600 line-clamp-2 mt-1">{row.summary}</p>
                            ) : (
                              !row.callReason &&
                              !row.recordingUrl &&
                              !row.messageTeam && (
                                <span className="text-xs text-slate-400">Standard Telcode call</span>
                              )
                            )}
                          </td>

                          <td className="px-4 py-3 whitespace-nowrap text-right text-slate-700 tabular-nums text-xs sm:text-sm">
                            {row.durationLabel || `${row.durationSeconds}s`}
                          </td>

                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedCall(row);
                              }}
                              className="h-8 text-xs border-slate-200 hover:border-[#095c7b] hover:text-[#095c7b]"
                            >
                              <FileText className="h-3.5 w-3.5 mr-1" />
                              Inspect
                            </Button>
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
                  {selectedCall.author || selectedCall.aiAgentName || 'Telcode'}
                </SheetDescription>
              </SheetHeader>

              {/* Linked CRM Profiles */}
              {selectedCall.matchedEntities && selectedCall.matchedEntities.length > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-[#095c7b]" />
                      {selectedCall.matchedEntities.length === 1
                        ? `Linked ${ENTITY_TYPE_META[selectedCall.matchedEntities[0].type].label}`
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
                      const meta = ENTITY_TYPE_META[entity.type];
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
                    {selectedCall.author || selectedCall.aiAgentName || 'Telcode'}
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
              {selectedCall.recordingUrl && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-[#095c7b]" />
                    Call Recording
                  </div>
                  <audio controls src={selectedCall.recordingUrl} className="w-full" />
                </div>
              )}

              {/* AI Summary */}
              {selectedCall.summary && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700">AI Call Summary</div>
                  <p className="text-sm text-slate-700 bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 leading-relaxed">
                    {selectedCall.summary}
                  </p>
                </div>
              )}

              {/* Transcript */}
              {selectedCall.transcript && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700">Transcript</div>
                  <pre className="whitespace-pre-wrap text-xs text-slate-700 bg-slate-50 p-3.5 rounded-lg border border-slate-200/80 font-sans leading-relaxed">
                    {selectedCall.transcript}
                  </pre>
                </div>
              )}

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
