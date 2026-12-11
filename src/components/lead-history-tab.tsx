'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import type { DateRange } from 'react-day-picker';
import { getTelephonyProviderLabel } from '@/lib/telephony';

function resolveActivityCallProvider(item: { telephonyProvider?: string; notes?: string }): 'telcode' | 'dialpad' | 'aircall' {
  if (item.telephonyProvider === 'telcode' || item.notes?.toLowerCase().includes('telcode')) return 'telcode';
  if (item.telephonyProvider === 'dialpad' || item.notes?.toLowerCase().includes('dialpad')) return 'dialpad';
  return 'aircall';
}
import { startOfDay, endOfDay } from 'date-fns';
import {
  Activity as ActivityIcon,
  AlertCircle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardEdit,
  Clock,
  Download,
  Edit,
  ExternalLink,
  FileText,
  History,
  Loader2,
  Mail,
  Move,
  Phone,
  Plus,
  RefreshCw,
  Search,
  User,
  Webhook,
} from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { cn, formatInTimezone, safeFormatDate } from '@/lib/utils';
import { authFetch } from '@/lib/auth-fetch';
import { useToast } from '@/hooks/use-toast';
import type { Activity, EmailRecord, Lead, Note, Transcript } from '@/lib/types';
import {
  resolveActivityAttachments,
  type CsRequestAttachmentSource,
} from '@/lib/activity-attachments';
import type { ReassignCallTarget } from '@/components/reassign-call-dialog';

export type HistorySectionFilter = 'all' | 'notes' | 'calls' | 'activity' | 'emails' | 'bucket';

interface HistoryTabFilters {
  dateRange: DateRange | undefined;
  performedBy: string;
  searchQuery: string;
}

const INITIAL_HISTORY_FILTERS: HistoryTabFilters = {
  dateRange: undefined,
  performedBy: 'all',
  searchQuery: '',
};

const PAGE_SIZE_OPTIONS = [
  { value: 5, label: '5' },
  { value: 10, label: '10' },
  { value: 25, label: '25' },
  { value: 50, label: '50' },
  { value: 0, label: 'All' },
];

type ActivityCategory = 'call' | 'api' | 'status' | 'email' | 'update';

function resolveHistoryDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === 'object' && raw !== null) {
    const maybeTs = raw as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof maybeTs.seconds === 'number') {
      const d = new Date(maybeTs.seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof raw === 'string' || typeof raw === 'number') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatCompactTimestamp(raw: unknown): string {
  const formatted = formatInTimezone(raw as any, 'Australia/Sydney', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return formatted || safeFormatDate(raw as any, 'PPpp');
}

function formatFullTimestamp(raw: unknown): string {
  return formatInTimezone(raw as any, 'Australia/Sydney', 'PPpp') || safeFormatDate(raw as any, 'PPpp');
}

function matchesDateRange(rawDate: unknown, range?: DateRange): boolean {
  if (!range?.from && !range?.to) return true;
  const parsed = resolveHistoryDate(rawDate);
  if (!parsed) return false;
  if (range.from && parsed < startOfDay(range.from)) return false;
  if (range.to && parsed > endOfDay(range.to)) return false;
  return true;
}

function normalizePerformer(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function matchesPerformer(performer: unknown, selected: string): boolean {
  if (!selected || selected === 'all') return true;
  return normalizePerformer(performer).toLowerCase() === selected.toLowerCase();
}

function matchesSearchQuery(fields: Array<unknown>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(q));
}

function getEmailPerformer(email: EmailRecord): string {
  const anyEmail = email as unknown as Record<string, unknown>;
  return normalizePerformer(anyEmail.sentBy || anyEmail.author || email.sender);
}

function formatBucketLabel(bucket?: string): string {
  if (!bucket) return 'Unknown';
  return bucket
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function classifyActivity(activity: Activity): {
  category: ActivityCategory;
  label: string;
  badgeClass: string;
  iconBgClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  const notesLower = (activity.notes || '').toLowerCase();
  const authorLower = (activity.author || '').toLowerCase();

  if (activity.type === 'Call' || activity.type === 'CS Call' || Boolean(activity.callId)) {
    return {
      category: 'call',
      label: 'Call',
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      iconBgClass: 'bg-sky-100 text-sky-700',
      Icon: Phone,
    };
  }

  if (
    notesLower.includes('cancellation') ||
    notesLower.includes('cancelled') ||
    notesLower.includes('withdrawn') ||
    notesLower.includes('status:') ||
    notesLower.includes('signed')
  ) {
    const isCancel =
      notesLower.includes('cancellation') ||
      notesLower.includes('cancelled') ||
      notesLower.includes('withdrawn');
    return {
      category: 'status',
      label: isCancel ? 'Cancellation' : 'Status',
      badgeClass: isCancel
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200',
      iconBgClass: isCancel ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700',
      Icon: isCancel ? AlertCircle : CheckCircle2,
    };
  }

  if (
    authorLower.includes('api') ||
    notesLower.includes('via api') ||
    notesLower.includes('via external api') ||
    notesLower.includes('service sync')
  ) {
    return {
      category: 'api',
      label: 'API Sync',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      iconBgClass: 'bg-indigo-100 text-indigo-700',
      Icon: Webhook,
    };
  }

  if (activity.type === 'Email') {
    return {
      category: 'email',
      label: 'Email',
      badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
      iconBgClass: 'bg-teal-100 text-teal-700',
      Icon: Mail,
    };
  }

  return {
    category: 'update',
    label: activity.type || 'Update',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    iconBgClass: 'bg-slate-100 text-slate-600',
    Icon: ActivityIcon,
  };
}

function useSectionPagination<T>(items: T[], resetKey: unknown, defaultPageSize = 5) {
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);

  useEffect(() => {
    setPage(1);
  }, [items.length, pageSize, resetKey]);

  const totalItems = items.length;
  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);

  const pagedItems = useMemo(() => {
    if (pageSize <= 0) return items;
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    pagedItems,
  };
}

function HistoryRowsPerPageSelector({
  totalItems,
  pageSize,
  onPageSizeChange,
}: {
  totalItems: number;
  pageSize: number;
  onPageSizeChange: (size: number) => void;
}) {
  if (totalItems <= 5) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-slate-600">
      <span className="text-slate-500 hidden sm:inline">Rows:</span>
      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50/70 p-0.5">
        {PAGE_SIZE_OPTIONS.map((opt) => (
          <button
            key={opt.label}
            type="button"
            onClick={() => onPageSizeChange(opt.value)}
            className={cn(
              'px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer',
              pageSize === opt.value
                ? 'bg-[#095c7b] text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function HistoryPaginationFooter({
  page,
  totalPages,
  pageSize,
  totalItems,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (pageSize <= 0 || totalItems <= pageSize) return null;
  return (
    <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
      <span>
        Showing{' '}
        <span className="font-semibold text-slate-800">{(page - 1) * pageSize + 1}</span>–
        <span className="font-semibold text-slate-800">
          {Math.min(page * pageSize, totalItems)}
        </span>{' '}
        of <span className="font-semibold text-slate-800">{totalItems}</span>
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
          Prev
        </Button>
        <span className="px-2 font-medium text-slate-700">
          Page {page} of {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          Next
          <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
        </Button>
      </div>
    </div>
  );
}

export interface LeadHistoryTabProps {
  lead: Lead;
  sortedNotes: Note[];
  callHistory: Activity[];
  pendingCalls: Activity[];
  sortedActivities: Activity[];
  sortedEmails: EmailRecord[];
  transcripts: Transcript[];
  fetchingTranscriptId: string | null;
  syncingDialpadActivityId: string | null;
  userDisplayName?: string | null;
  userProfile: any;
  isSuperAdmin: boolean;
  authEmail?: string | null;
  authUid?: string | null;
  cleanCallNotes: (notes: string) => string;
  canManageCallLink: (
    profile: any,
    call: Activity,
    ctx: { isSuperAdmin: boolean; authEmail?: string | null; authUid?: string | null }
  ) => boolean;
  isFranchiseeRole: (profile: any) => boolean;
  isSignedOrWonCompany: (lead: Lead) => boolean;
  onOpenLogNote: () => void;
  onStartEditNote: (note: Note) => void;
  onSyncDialpadCall: (activityId: string, phone?: string) => void;
  onGetTranscriptForCall: (call: Activity) => void;
  onSelectTranscript: (transcript: Transcript) => void;
  onSetReassignCallTarget: (target: ReassignCallTarget) => void;
  onPreviewEmail: (email: EmailRecord) => void;
  onForwardEmail: (email: EmailRecord) => void;
  csRequests?: CsRequestAttachmentSource[];
}

export function LeadHistoryTab({
  lead,
  sortedNotes,
  callHistory,
  pendingCalls,
  sortedActivities,
  sortedEmails,
  transcripts,
  fetchingTranscriptId,
  syncingDialpadActivityId,
  userDisplayName,
  userProfile,
  isSuperAdmin,
  authEmail,
  authUid,
  cleanCallNotes,
  canManageCallLink,
  isFranchiseeRole,
  isSignedOrWonCompany,
  onOpenLogNote,
  onStartEditNote,
  onSyncDialpadCall,
  onGetTranscriptForCall,
  onSelectTranscript,
  onSetReassignCallTarget,
  onPreviewEmail,
  onForwardEmail,
  csRequests,
}: LeadHistoryTabProps) {
  const [historyFilter, setHistoryFilter] = useState<HistorySectionFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [syncingTelcodeActivityId, setSyncingTelcodeActivityId] = useState<string | null>(null);
  const { toast } = useToast();

  const handleSyncTelcodeCall = async (activityId: string, phone?: string) => {
    if (!phone) {
      toast({ variant: 'destructive', title: 'Missing Phone Number', description: 'No phone number found on this call activity.' });
      return;
    }
    setSyncingTelcodeActivityId(activityId);
    try {
      const res = await authFetch('/api/telcode/sync-call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: lead.id,
          phoneNumber: phone,
          activityId,
          collectionType: isSignedOrWonCompany(lead) ? 'companies' : 'leads',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        toast({ title: 'Telcode Call Synced', description: data.message || 'Call details updated from Telcode.' });
      } else {
        toast({ variant: 'destructive', title: 'Telcode Sync', description: data.message || 'No matching Telcode call found yet.' });
      }
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Telcode Sync Failed', description: err?.message || 'Network error' });
    } finally {
      setSyncingTelcodeActivityId(null);
    }
  };

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<HistoryTabFilters>(INITIAL_HISTORY_FILTERS);

  const toggleExpand = (key: string) => {
    setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Build sorted, deduplicated "Performed By" options across all History sections
  const performerOptions = useMemo(() => {
    const unique = new Map<string, string>();
    const add = (raw: unknown) => {
      const cleaned = normalizePerformer(raw);
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (!unique.has(key)) {
        unique.set(key, cleaned);
      }
    };

    sortedNotes.forEach((n) => add(n.author));
    pendingCalls.forEach((c) => add(c.author));
    callHistory.forEach((c) => add(c.author));
    sortedActivities.forEach((a) => add(a.author));
    sortedEmails.forEach((e) => add(getEmailPerformer(e)));
    (lead.bucketHistory || []).forEach((b) => add(b.author));

    const sorted = Array.from(unique.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
    );

    return [
      { value: 'all', label: 'All Performers' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [sortedNotes, pendingCalls, callHistory, sortedActivities, sortedEmails, lead.bucketHistory]);

  // Apply staged filters to each History section
  const filteredNotes = useMemo(() => {
    return sortedNotes.filter((note) => {
      const dateVal = note.date || (note as any).createdAt;
      return (
        matchesDateRange(dateVal, appliedFilters.dateRange) &&
        matchesPerformer(note.author, appliedFilters.performedBy) &&
        matchesSearchQuery([note.content, note.author], appliedFilters.searchQuery)
      );
    });
  }, [sortedNotes, appliedFilters]);

  const filteredPendingCalls = useMemo(() => {
    return pendingCalls.filter((call) => {
      const dateVal = call.date || (call as any).createdAt;
      return (
        matchesDateRange(dateVal, appliedFilters.dateRange) &&
        matchesPerformer(call.author, appliedFilters.performedBy) &&
        matchesSearchQuery([call.notes, call.author, call.phoneNumber], appliedFilters.searchQuery)
      );
    });
  }, [pendingCalls, appliedFilters]);

  const filteredCallHistory = useMemo(() => {
    return callHistory.filter((call) => {
      const dateVal = call.date || (call as any).createdAt;
      return (
        matchesDateRange(dateVal, appliedFilters.dateRange) &&
        matchesPerformer(call.author, appliedFilters.performedBy) &&
        matchesSearchQuery(
          [call.notes, call.author, call.callId, call.event, call.telephonyStatus, call.aircallStatus],
          appliedFilters.searchQuery
        )
      );
    });
  }, [callHistory, appliedFilters]);

  const filteredUniqueCallIdsCount = useMemo(() => {
    const ids = new Set<string>();
    filteredCallHistory.forEach((c) => {
      if (c.callId) ids.add(c.callId);
    });
    return ids.size;
  }, [filteredCallHistory]);

  const combinedFilteredCalls = useMemo(() => {
    type UnifiedCallEntry =
      | { kind: 'pending'; item: Activity; timeMs: number }
      | { kind: 'synced'; item: Activity; timeMs: number };

    const toTimeMs = (call: Activity) =>
      resolveHistoryDate(call.date || (call as any).createdAt)?.getTime() ?? 0;

    const merged: UnifiedCallEntry[] = [
      ...filteredPendingCalls.map((item) => ({
        kind: 'pending' as const,
        item,
        timeMs: toTimeMs(item),
      })),
      ...filteredCallHistory.map((item) => ({
        kind: 'synced' as const,
        item,
        timeMs: toTimeMs(item),
      })),
    ];

    merged.sort((a, b) => b.timeMs - a.timeMs);
    return merged;
  }, [filteredPendingCalls, filteredCallHistory]);

  const filteredActivities = useMemo(() => {
    return sortedActivities.filter((a) => {
      const dateVal = a.date || (a as any).createdAt;
      return (
        matchesDateRange(dateVal, appliedFilters.dateRange) &&
        matchesPerformer(a.author, appliedFilters.performedBy) &&
        matchesSearchQuery([a.notes, a.author, a.type, a.callId], appliedFilters.searchQuery)
      );
    });
  }, [sortedActivities, appliedFilters]);

  const filteredEmails = useMemo(() => {
    return sortedEmails.filter((email) => {
      const dateVal = email.sentAt || (email as any).date || (email as any).createdAt;
      const performer = getEmailPerformer(email);
      return (
        matchesDateRange(dateVal, appliedFilters.dateRange) &&
        matchesPerformer(performer, appliedFilters.performedBy) &&
        matchesSearchQuery(
          [email.subject, email.sender, email.recipient, performer],
          appliedFilters.searchQuery
        )
      );
    });
  }, [sortedEmails, appliedFilters]);

  const filteredBucketHistory = useMemo(() => {
    const list = lead.bucketHistory || [];
    return list.filter((h) => {
      return (
        matchesDateRange(h.date, appliedFilters.dateRange) &&
        matchesPerformer(h.author, appliedFilters.performedBy) &&
        matchesSearchQuery([h.oldBucket, h.newBucket, h.author], appliedFilters.searchQuery)
      );
    });
  }, [lead.bucketHistory, appliedFilters]);

  // Pagination for every History section
  const notesPagination = useSectionPagination(filteredNotes, appliedFilters);
  const callsPagination = useSectionPagination(combinedFilteredCalls, appliedFilters);
  const activityPagination = useSectionPagination(filteredActivities, appliedFilters);
  const emailsPagination = useSectionPagination(filteredEmails, appliedFilters);
  const bucketPagination = useSectionPagination(filteredBucketHistory, appliedFilters);

  const totalUnfilteredCount =
    sortedNotes.length +
    callHistory.length +
    pendingCalls.length +
    sortedActivities.length +
    sortedEmails.length +
    (lead.bucketHistory?.length || 0);

  const totalFilteredCount =
    filteredNotes.length +
    filteredCallHistory.length +
    filteredPendingCalls.length +
    filteredActivities.length +
    filteredEmails.length +
    filteredBucketHistory.length;

  const isFilteringApplied =
    Boolean(appliedFilters.dateRange?.from || appliedFilters.dateRange?.to) ||
    appliedFilters.performedBy !== 'all' ||
    appliedFilters.searchQuery.trim().length > 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Unified History Section Pill Bar + Staged Filter Controls */}
      <div className="bg-white dark:bg-card p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: 'All History', icon: History, count: totalFilteredCount, total: totalUnfilteredCount },
              { id: 'notes', label: 'Notes', icon: ClipboardEdit, count: filteredNotes.length, total: sortedNotes.length },
              { id: 'calls', label: 'Calls', icon: Phone, count: filteredCallHistory.length + filteredPendingCalls.length, total: callHistory.length + pendingCalls.length },
              { id: 'activity', label: 'Activity', icon: ActivityIcon, count: filteredActivities.length, total: sortedActivities.length },
              { id: 'emails', label: 'Emails', icon: Mail, count: filteredEmails.length, total: sortedEmails.length },
              { id: 'bucket', label: 'Bucket Moves', icon: Move, count: filteredBucketHistory.length, total: lead.bucketHistory?.length || 0 },
            ].map((item) => {
              const IconComp = item.icon;
              const isActive = historyFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setHistoryFilter(item.id as HistorySectionFilter)}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                    isActive
                      ? 'bg-[#095c7b] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                  )}
                >
                  <IconComp className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                  <span
                    className={cn(
                      'px-1.5 py-0.2 rounded-full text-[10px] font-bold',
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    )}
                  >
                    {isFilteringApplied && item.count !== item.total
                      ? `${item.count}/${item.total}`
                      : item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Staged Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
          <div className="lg:col-span-4 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <CalendarIcon className="w-3.5 h-3.5 text-[#095c7b]" />
              Date Range
            </label>
            <DateRangePicker
              value={draftFilters.dateRange}
              onChange={(range) => updateDraftFilter('dateRange', range)}
              placeholder="All dates..."
              triggerClassName="w-full h-9 text-xs bg-white"
              clearable
              showPresets
            />
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-[#095c7b]" />
              Performed By
            </label>
            <SearchableSelect
              value={draftFilters.performedBy}
              onValueChange={(val) => updateDraftFilter('performedBy', val || 'all')}
              options={performerOptions}
              placeholder="All Performers"
              searchPlaceholder="Search performer..."
              emptyMessage="No matching performers"
              triggerClassName="w-full h-9 text-xs bg-white"
            />
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-[#095c7b]" />
              Search History
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={draftFilters.searchQuery}
                onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                placeholder="Keyword, subject, Call ID..."
                className="h-9 pl-8 text-xs bg-white"
              />
            </div>
          </div>

          <div className="lg:col-span-2 flex items-center justify-start lg:justify-end">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={() => resetFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              size="sm"
              className="w-full lg:w-auto justify-end"
            />
          </div>
        </div>
      </div>

      {/* Notes Section */}
      {(historyFilter === 'all' || historyFilter === 'notes') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ClipboardEdit className="w-4 h-4 text-[#095c7b]" />
              Notes
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredNotes.length !== sortedNotes.length
                  ? `${filteredNotes.length} of ${sortedNotes.length}`
                  : filteredNotes.length}
              </Badge>
            </CardTitle>
            <div className="flex items-center gap-2.5">
              <HistoryRowsPerPageSelector
                totalItems={notesPagination.totalItems}
                pageSize={notesPagination.pageSize}
                onPageSizeChange={notesPagination.setPageSize}
              />
              <Button variant="outline" size="sm" className="h-7 text-xs font-medium" onClick={onOpenLogNote}>
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Note
              </Button>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {notesPagination.pagedItems.length > 0 ? (
              <div
                className={cn(
                  'space-y-2.5',
                  notesPagination.pageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
                )}
              >
                {notesPagination.pagedItems.map((note) => {
                  const expandKey = `note-${note.id}`;
                  const isLong = (note.content || '').length > 260;
                  const isExpanded = Boolean(expandedIds[expandKey]);
                  return (
                    <div
                      key={note.id}
                      className="rounded-lg border border-slate-200/80 border-l-[3px] border-l-[#095c7b] bg-slate-50/40 hover:bg-slate-50/90 p-3 transition-colors group"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <p
                            className={cn(
                              'text-sm text-slate-800 whitespace-pre-wrap leading-relaxed',
                              isLong && !isExpanded && 'line-clamp-3'
                            )}
                          >
                            {note.content}
                          </p>
                          {isLong && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(expandKey)}
                              className="text-[11px] font-semibold text-[#095c7b] hover:underline cursor-pointer"
                            >
                              {isExpanded ? 'Show less' : 'Show more'}
                            </button>
                          )}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {note.author && (
                              <span className="inline-flex items-center gap-1 bg-white border border-slate-200/80 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-medium">
                                <User className="w-2.5 h-2.5 text-slate-500" />
                                {note.author}
                              </span>
                            )}
                            {(note as any).enquiryId && (
                              <Link
                                href={`/admin/accounts-enquiries?enquiryId=${encodeURIComponent(
                                  String((note as any).enquiryId)
                                )}`}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#095c7b] hover:underline bg-sky-50 border border-sky-200 rounded px-1.5 py-0.5"
                              >
                                <ExternalLink className="h-3 w-3" />
                                View Accounts Enquiry
                              </Link>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap"
                            title={formatFullTimestamp(note.date)}
                          >
                            {formatCompactTimestamp(note.date)}
                          </span>
                          {note.author === userDisplayName && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-slate-400 hover:text-slate-900 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                              onClick={() => onStartEditNote(note)}
                            >
                              <Edit className="h-3.5 w-3.5" />
                              <span className="sr-only">Edit note</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-6">
                {isFilteringApplied ? 'No notes match the selected filters.' : 'No notes found.'}
              </p>
            )}
            <HistoryPaginationFooter
              page={notesPagination.page}
              totalPages={notesPagination.totalPages}
              pageSize={notesPagination.pageSize}
              totalItems={notesPagination.totalItems}
              onPageChange={notesPagination.setPage}
            />
          </CardContent>
        </Card>
      )}

      {/* Calls Section */}
      {(historyFilter === 'all' || historyFilter === 'calls') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Phone className="w-4 h-4 text-[#095c7b]" />
              Calls
              <div className="ml-1 flex items-center gap-1.5 flex-wrap">
                <Badge
                  variant="secondary"
                  className="font-medium text-xs bg-slate-100 text-slate-700 border border-slate-200"
                >
                  {filteredUniqueCallIdsCount} Unique Call{filteredUniqueCallIdsCount === 1 ? '' : 's'} (with Call ID)
                </Badge>
                {filteredPendingCalls.length > 0 && (
                  <Badge
                    variant="outline"
                    className="font-medium text-xs bg-amber-50/80 text-amber-800 border-amber-200/80 inline-flex items-center gap-1.5"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    {filteredPendingCalls.length} Pending Sync
                  </Badge>
                )}
              </div>
            </CardTitle>
            <HistoryRowsPerPageSelector
              totalItems={callsPagination.totalItems}
              pageSize={callsPagination.pageSize}
              onPageSizeChange={callsPagination.setPageSize}
            />
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {callsPagination.pagedItems.length > 0 && (
              <div
                className={cn(
                  'divide-y divide-slate-100',
                  callsPagination.pageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
                )}
              >
                {callsPagination.pagedItems.map((entry) => {
                  if (entry.kind === 'pending') {
                    const pCall = entry.item;
                    const provider = resolveActivityCallProvider(pCall);
                    const providerLabel = getTelephonyProviderLabel(provider);
                    const isDialpad = provider === 'dialpad';
                    const isTelcode = provider === 'telcode';
                    const isSyncing = isTelcode
                      ? syncingTelcodeActivityId === pCall.id
                      : syncingDialpadActivityId === pCall.id;
                    return (
                      <div
                        key={`pending-${pCall.id}`}
                        className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="mt-0.5 w-7 h-7 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                            <Phone className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium text-slate-900 leading-snug">
                              {cleanCallNotes(pCall.notes)}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                {providerLabel} · Pending sync
                              </span>
                              {pCall.author && (
                                <>
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <User className="w-3 h-3 text-slate-400" />
                                    {pCall.author}
                                  </span>
                                </>
                              )}
                              {pCall.phoneNumber && (
                                <>
                                  <span className="text-slate-300" aria-hidden="true">·</span>
                                  <span className="tabular-nums">{pCall.phoneNumber}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-10 sm:pl-0">
                          <span
                            className="text-xs text-slate-500 tabular-nums whitespace-nowrap"
                            title={formatFullTimestamp(pCall.date)}
                          >
                            {formatCompactTimestamp(pCall.date)}
                          </span>
                          {(isDialpad || isTelcode) && (
                            <Button
                              size="sm"
                              variant="outline"
                              title={`Sync Call ID from ${providerLabel}`}
                              className="h-7 px-2.5 text-xs font-medium text-[#095c7b] border-slate-200 bg-white hover:bg-slate-50 hover:text-[#07475f] inline-flex items-center gap-1.5"
                              onClick={() =>
                                isTelcode
                                  ? handleSyncTelcodeCall(
                                      pCall.id,
                                      pCall.phoneNumber || lead.customerPhone || (lead as any).phone
                                    )
                                  : onSyncDialpadCall(
                                      pCall.id,
                                      pCall.phoneNumber || lead.customerPhone || (lead as any).phone
                                    )
                              }
                              disabled={isSyncing}
                            >
                              {isSyncing ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              Sync Call ID
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const call = entry.item;
                  const provider = resolveActivityCallProvider(call);
                  const providerLabel = getTelephonyProviderLabel(provider);
                  const isDialpadCall = provider === 'dialpad';
                  const recordingAssetUrl =
                    call.recordingAssetUrl ||
                    call.recordingUrl ||
                    (call as any).recording ||
                    (provider === 'aircall' && call.callId
                      ? `https://assets.aircall.io/calls/${call.callId}/recording/info`
                      : undefined);
                  const callStatus = call.telephonyStatus || call.aircallStatus || (call as any).status;
                  return (
                    <div
                      key={call.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-start gap-3 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
                    >
                      <div
                        className={cn(
                          'mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0',
                          isDialpadCall ? 'bg-purple-100 text-purple-700' : 'bg-sky-100 text-sky-700'
                        )}
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-4">
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm font-medium text-slate-900 leading-snug">
                              {cleanCallNotes(call.notes)}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                              <Badge
                                variant="outline"
                                className={cn(
                                  'text-[10px] px-1.5 py-0 h-4 font-semibold',
                                  isDialpadCall
                                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                                    : 'bg-sky-50 text-sky-700 border-sky-200'
                                )}
                              >
                                {providerLabel}
                              </Badge>
                              {call.author && (
                                <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-medium">
                                  <User className="w-2.5 h-2.5 text-slate-500" />
                                  {call.author}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-medium">
                                <Clock className="w-2.5 h-2.5 text-slate-500" />
                                {call.duration || '0s'}
                              </span>
                              {callStatus && (
                                <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 capitalize">
                                  {callStatus}
                                </Badge>
                              )}
                              {call.event && (
                                <span className="text-[10px] text-slate-600">
                                  Event: <span className="font-medium text-slate-800">{call.event}</span>
                                </span>
                              )}
                              <span className="text-[10px]">
                                ID:{' '}
                                <code className="bg-muted px-1 py-0.5 rounded font-mono text-[10px]">
                                  {call.callId}
                                </code>
                              </span>
                            </div>
                          </div>
                          <span
                            className="text-[11px] text-slate-500 shrink-0 tabular-nums whitespace-nowrap"
                            title={formatFullTimestamp(call.date)}
                          >
                            {formatCompactTimestamp(call.date)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {recordingAssetUrl && (
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-xs border-blue-200 text-blue-700 hover:bg-blue-50/50 hover:text-blue-800 font-semibold"
                            >
                              <a href={recordingAssetUrl} target="_blank" rel="noopener noreferrer">
                                <ExternalLink className="mr-1.5 h-3 w-3" />
                                Recording Link
                              </a>
                            </Button>
                          )}
                          {call.callId &&
                            (() => {
                              const callTranscript = transcripts.find((t) => t.callId === call.callId);
                              return callTranscript ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2.5 text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50/50 hover:text-emerald-800 font-semibold"
                                  onClick={() => onSelectTranscript(callTranscript)}
                                >
                                  <FileText className="mr-1.5 h-3 w-3" />
                                  View Transcript
                                </Button>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2.5 text-xs border-violet-200 text-violet-700 hover:bg-violet-50/50 hover:text-violet-800 font-semibold disabled:opacity-50"
                                  onClick={() => onGetTranscriptForCall(call)}
                                  disabled={fetchingTranscriptId === call.callId}
                                >
                                  {fetchingTranscriptId === call.callId ? (
                                    <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                                  ) : (
                                    <Download className="mr-1.5 h-3 w-3" />
                                  )}
                                  Fetch Transcript
                                </Button>
                              );
                            })()}
                          {canManageCallLink(userProfile, call, {
                            isSuperAdmin,
                            authEmail,
                            authUid,
                          }) && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-xs border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
                              onClick={() =>
                                onSetReassignCallTarget({
                                  activityId: call.id,
                                  callId: call.callId!,
                                  sourceCollection: isSignedOrWonCompany(lead) ? 'companies' : 'leads',
                                  sourceId: lead.id,
                                  currentName: lead.companyName || 'Unknown',
                                  duration: call.duration,
                                  date: call.date,
                                  notes: call.notes,
                                })
                              }
                            >
                              <Move className="mr-1.5 h-3 w-3" />
                              Unlink / Reassign
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {filteredCallHistory.length === 0 && filteredPendingCalls.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">
                {isFilteringApplied ? 'No calls match the selected filters.' : 'No calls found.'}
              </p>
            )}

            <HistoryPaginationFooter
              page={callsPagination.page}
              totalPages={callsPagination.totalPages}
              pageSize={callsPagination.pageSize}
              totalItems={callsPagination.totalItems}
              onPageChange={callsPagination.setPage}
            />
          </CardContent>
        </Card>
      )}

      {/* Activity Log Section */}
      {(historyFilter === 'all' || historyFilter === 'activity') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ActivityIcon className="w-4 h-4 text-[#095c7b]" />
              Activity Log
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredActivities.length !== sortedActivities.length
                  ? `${filteredActivities.length} of ${sortedActivities.length}`
                  : filteredActivities.length}
              </Badge>
            </CardTitle>
            <HistoryRowsPerPageSelector
              totalItems={activityPagination.totalItems}
              pageSize={activityPagination.pageSize}
              onPageSizeChange={activityPagination.setPageSize}
            />
          </CardHeader>

          <CardContent className="pt-4">
            {activityPagination.pagedItems.length > 0 ? (
              <div
                className={cn(
                  'divide-y divide-slate-100',
                  activityPagination.pageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
                )}
              >
                {activityPagination.pagedItems.map((a) => {
                  const isCall = a.type === 'Call' && a.callId;
                  const actProvider = resolveActivityCallProvider(a);
                  const actProviderLabel = getTelephonyProviderLabel(actProvider);
                  const isDialpadAct = actProvider === 'dialpad';
                  const isTelcodeAct = actProvider === 'telcode';
                  const recordingAssetUrl =
                    a.recordingAssetUrl ||
                    a.recordingUrl ||
                    (a as any).recording ||
                    (actProvider === 'aircall' && a.callId
                      ? `https://assets.aircall.io/calls/${a.callId}/recording/info`
                      : undefined);
                  const isInitiated =
                    a.type === 'Call' &&
                    !a.callId &&
                    (a.notes?.includes('Initiated call') ||
                      a.aircallStatus === 'initiated' ||
                      a.telephonyStatus === 'initiated');

                  const { label: catLabel, badgeClass, iconBgClass, Icon: CatIcon } = classifyActivity(a);
                  const displayText = a.type === 'Call' ? cleanCallNotes(a.notes) : a.notes;
                  const isLongText = (displayText || '').length > 180;
                  const expandKey = `activity-${a.id}`;
                  const isExpanded = Boolean(expandedIds[expandKey]);
                  const activityAttachments = resolveActivityAttachments(
                    a,
                    csRequests,
                    (lead as any)?.attachments
                  );

                  return (
                    <div
                      key={a.id}
                      className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-3 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
                    >
                      <div
                        className={cn(
                          'mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                          iconBgClass
                        )}
                      >
                        <CatIcon className="w-3.5 h-3.5" />
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-4">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-xs text-slate-800 leading-relaxed">
                            <p className={cn('font-medium', isLongText && !isExpanded && 'line-clamp-2')}>
                              {displayText}
                            </p>
                            {isLongText && (
                              <button
                                type="button"
                                onClick={() => toggleExpand(expandKey)}
                                className="text-[11px] font-semibold text-[#095c7b] hover:underline mt-0.5 cursor-pointer"
                              >
                                {isExpanded ? 'Show less' : 'Show more'}
                              </button>
                            )}
                            {activityAttachments.length > 0 && (
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {activityAttachments.map((att, idx) => (
                                  <a
                                    key={`${a.id}-att-${idx}`}
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-[#095c7b] hover:bg-sky-100/80 font-semibold text-[11px] transition-colors"
                                    title={`Open ${att.name}`}
                                  >
                                    <FileText className="w-3 h-3 shrink-0" />
                                    <span className="truncate max-w-[200px]">{att.name}</span>
                                    <ExternalLink className="w-2.5 h-2.5 opacity-70 shrink-0" />
                                  </a>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                            <Badge
                              variant="outline"
                              className={cn('text-[10px] px-1.5 py-0 font-semibold h-4', badgeClass)}
                            >
                              {catLabel}
                            </Badge>
                            {a.author && (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-medium">
                                <User className="w-2.5 h-2.5 text-slate-500" />
                                {a.author}
                              </span>
                            )}
                            {isInitiated && (
                              <>
                                <span
                                  className={`inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                                    isDialpadAct
                                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                                      : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                                  title={`Call initiated client-side; awaiting ${actProviderLabel} webhook completion to attach Call ID`}
                                >
                                  Initiated via {actProviderLabel} (Pending Sync)
                                </span>
                                {(isDialpadAct || isTelcodeAct) && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className={`h-5 px-1.5 text-[10px] font-medium inline-flex items-center gap-1 ${
                                      isTelcodeAct
                                        ? 'text-blue-700 hover:text-blue-800 hover:bg-blue-100/60'
                                        : 'text-purple-700 hover:text-purple-800 hover:bg-purple-100/60'
                                    }`}
                                    onClick={() =>
                                      isTelcodeAct
                                        ? handleSyncTelcodeCall(
                                            a.id,
                                            a.phoneNumber || lead.customerPhone || (lead as any).phone
                                          )
                                        : onSyncDialpadCall(
                                            a.id,
                                            a.phoneNumber || lead.customerPhone || (lead as any).phone
                                          )
                                    }
                                    disabled={isTelcodeAct ? syncingTelcodeActivityId === a.id : syncingDialpadActivityId === a.id}
                                    title={`Check ${actProviderLabel} for concluded call details and sync Call ID`}
                                  >
                                    {(isTelcodeAct ? syncingTelcodeActivityId === a.id : syncingDialpadActivityId === a.id) ? (
                                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                    ) : (
                                      <RefreshCw className="w-2.5 h-2.5" />
                                    )}
                                    Sync {actProviderLabel}
                                  </Button>
                                )}
                              </>
                            )}
                            {isCall && (
                              <>
                                <span>
                                  {actProviderLabel} ID:{' '}
                                  <code className="bg-muted px-1 rounded font-mono text-[9px]">{a.callId}</code>
                                </span>
                                {a.duration && <span>• Duration: {a.duration}</span>}
                                {recordingAssetUrl && (
                                  <a
                                    href={recordingAssetUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-blue-600 hover:underline inline-flex items-center gap-0.5 font-medium"
                                  >
                                    <ExternalLink className="w-2.5 h-2.5" />
                                    Recording
                                  </a>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        <span
                          className="text-[11px] text-slate-500 shrink-0 tabular-nums whitespace-nowrap"
                          title={formatFullTimestamp(a.date)}
                        >
                          {formatCompactTimestamp(a.date)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-6">
                {isFilteringApplied ? 'No activity matches the selected filters.' : 'No activity found.'}
              </p>
            )}

            <HistoryPaginationFooter
              page={activityPagination.page}
              totalPages={activityPagination.totalPages}
              pageSize={activityPagination.pageSize}
              totalItems={activityPagination.totalItems}
              onPageChange={activityPagination.setPage}
            />
          </CardContent>
        </Card>
      )}

      {/* Emails Section */}
      {(historyFilter === 'all' || historyFilter === 'emails') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Mail className="w-4 h-4 text-[#095c7b]" />
              Emails
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredEmails.length !== sortedEmails.length
                  ? `${filteredEmails.length} of ${sortedEmails.length}`
                  : filteredEmails.length}
              </Badge>
            </CardTitle>
            <HistoryRowsPerPageSelector
              totalItems={emailsPagination.totalItems}
              pageSize={emailsPagination.pageSize}
              onPageSizeChange={emailsPagination.setPageSize}
            />
          </CardHeader>
          <CardContent className="pt-4">
            {emailsPagination.pagedItems.length > 0 ? (
              <div
                className={cn(
                  'divide-y divide-slate-100',
                  emailsPagination.pageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
                )}
              >
                {emailsPagination.pagedItems.map((email) => {
                  const isReceived = email.status === 'received';
                  const performer = getEmailPerformer(email);
                  return (
                    <div
                      key={email.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-start gap-3 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
                    >
                      <div
                        className={cn(
                          'mt-0.5 w-7 h-7 rounded-full flex items-center justify-center shrink-0',
                          isReceived
                            ? 'bg-emerald-100 text-emerald-700'
                            : 'bg-blue-100 text-blue-700'
                        )}
                      >
                        {isReceived ? (
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {email.subject || '(No Subject)'}
                            </p>
                            {isReceived ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border-emerald-300 h-4 px-1.5 py-0"
                              >
                                Inbound Reply
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold text-blue-700 bg-blue-50 border-blue-200 h-4 px-1.5 py-0"
                              >
                                Outbound
                              </Badge>
                            )}
                            {(email as any).intent && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] font-medium bg-slate-100 text-slate-700 h-4 px-1.5 py-0"
                              >
                                {(email as any).intent}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span>
                              {isReceived
                                ? `From: ${email.sender || 'Lead'}`
                                : `To: ${email.recipient}`}
                            </span>
                            {performer && !isReceived && (
                              <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-medium">
                                <User className="w-2.5 h-2.5 text-slate-500" />
                                {performer}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap mr-1"
                            title={formatFullTimestamp(email.sentAt)}
                          >
                            {formatCompactTimestamp(email.sentAt)}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => onPreviewEmail(email)}
                          >
                            Preview
                          </Button>
                          {!isFranchiseeRole(userProfile) && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-xs"
                              onClick={() => onForwardEmail(email)}
                            >
                              Forward
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-6">
                {isFilteringApplied ? 'No emails match the selected filters.' : 'No emails sent yet.'}
              </p>
            )}
            <HistoryPaginationFooter
              page={emailsPagination.page}
              totalPages={emailsPagination.totalPages}
              pageSize={emailsPagination.pageSize}
              totalItems={emailsPagination.totalItems}
              onPageChange={emailsPagination.setPage}
            />
          </CardContent>
        </Card>
      )}

      {/* Bucket History Section */}
      {(historyFilter === 'all' || historyFilter === 'bucket') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Move className="w-4 h-4 text-[#095c7b]" />
              Bucket History
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredBucketHistory.length !== (lead.bucketHistory?.length || 0)
                  ? `${filteredBucketHistory.length} of ${lead.bucketHistory?.length || 0}`
                  : filteredBucketHistory.length}
              </Badge>
            </CardTitle>
            <HistoryRowsPerPageSelector
              totalItems={bucketPagination.totalItems}
              pageSize={bucketPagination.pageSize}
              onPageSizeChange={bucketPagination.setPageSize}
            />
          </CardHeader>
          <CardContent className="pt-4">
            {bucketPagination.pagedItems.length > 0 ? (
              <div
                className={cn(
                  'divide-y divide-slate-100',
                  bucketPagination.pageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
                )}
              >
                {bucketPagination.pagedItems.map((history) => (
                  <div
                    key={history.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-start gap-3 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
                  >
                    <div className="mt-0.5 w-6 h-6 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <Move className="w-3.5 h-3.5" />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="text-slate-500 font-medium">Moved from</span>
                          <Badge
                            variant="outline"
                            className="bg-slate-50 text-slate-700 border-slate-200 font-semibold text-[11px] px-2 py-0"
                          >
                            {formatBucketLabel(history.oldBucket)}
                          </Badge>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <Badge
                            variant="outline"
                            className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 font-semibold text-[11px] px-2 py-0"
                          >
                            {formatBucketLabel(history.newBucket)}
                          </Badge>
                        </div>
                        {history.author && (
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[10px] font-medium">
                              <User className="w-2.5 h-2.5 text-slate-500" />
                              {history.author}
                            </span>
                          </div>
                        )}
                      </div>
                      <span
                        className="text-[11px] text-slate-500 shrink-0 tabular-nums whitespace-nowrap"
                        title={formatFullTimestamp(history.date)}
                      >
                        {formatCompactTimestamp(history.date)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-6">
                {isFilteringApplied
                  ? 'No bucket changes match the selected filters.'
                  : 'No bucket changes recorded.'}
              </p>
            )}
            <HistoryPaginationFooter
              page={bucketPagination.page}
              totalPages={bucketPagination.totalPages}
              pageSize={bucketPagination.pageSize}
              totalItems={bucketPagination.totalItems}
              onPageChange={bucketPagination.setPage}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
