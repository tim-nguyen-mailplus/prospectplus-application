'use client';

import React, { useMemo, useState, useEffect } from 'react';
import Link from 'next/link';
import type { DateRange } from 'react-day-picker';
import { startOfDay, endOfDay } from 'date-fns';
import {
  Activity as ActivityIcon,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ClipboardEdit,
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
  AlertCircle,
  CheckCircle2,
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
import type { Activity, EmailRecord, Lead, Note, Transcript } from '@/lib/types';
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
    const isCancel = notesLower.includes('cancellation') || notesLower.includes('cancelled') || notesLower.includes('withdrawn');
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
}: LeadHistoryTabProps) {
  const [historyFilter, setHistoryFilter] = useState<HistorySectionFilter>('all');

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<HistoryTabFilters>(INITIAL_HISTORY_FILTERS);

  // Activity Log pagination & expansion state
  const [activityPage, setActivityPage] = useState<number>(1);
  const [activityPageSize, setActivityPageSize] = useState<number>(15);
  const [expandedActivityIds, setExpandedActivityIds] = useState<Record<string, boolean>>({});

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

  // Reset pagination when filtered activities or page size change
  useEffect(() => {
    setActivityPage(1);
  }, [filteredActivities.length, activityPageSize, appliedFilters]);

  const totalActivities = filteredActivities.length;
  const totalActivityPages =
    activityPageSize <= 0 ? 1 : Math.max(1, Math.ceil(totalActivities / activityPageSize));
  const safeActivityPage = Math.min(activityPage, totalActivityPages);

  const paginatedActivities = useMemo(() => {
    if (activityPageSize <= 0) return filteredActivities;
    const start = (safeActivityPage - 1) * activityPageSize;
    return filteredActivities.slice(start, start + activityPageSize);
  }, [filteredActivities, safeActivityPage, activityPageSize]);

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

  const toggleExpandActivity = (id: string) => {
    setExpandedActivityIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Unified History Section Pill Bar + Staged Filter Controls */}
      <div className="bg-white dark:bg-card p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
        {/* Section Switcher Pills */}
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

        {/* Staged Filter Bar (Date Range, Performed By, Keyword Search, Apply/Reset) */}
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
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <ClipboardEdit className="w-4 h-4 text-[#095c7b]" />
              Notes
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredNotes.length !== sortedNotes.length
                  ? `${filteredNotes.length} of ${sortedNotes.length}`
                  : filteredNotes.length}
              </Badge>
            </CardTitle>
            <Button variant="outline" size="sm" className="h-7 text-xs font-medium" onClick={onOpenLogNote}>
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Note
            </Button>
          </CardHeader>
          <CardContent className="pt-5 space-y-3">
            {filteredNotes.map((note) => (
              <div
                key={note.id}
                className="text-sm border-l-2 pl-4 py-1.5 border-[#095c7b]/40 bg-slate-50/50 rounded-r-lg pr-3 flex justify-between items-start group"
              >
                <div className="space-y-1 pr-4 flex-1">
                  <p className="whitespace-pre-wrap text-slate-800">{note.content}</p>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <p className="text-xs text-muted-foreground">
                      {safeFormatDate(note.date, 'PPpp')} by{' '}
                      <span className="font-medium text-slate-700">{note.author}</span>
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
            ))}
            {filteredNotes.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                {isFilteringApplied ? 'No notes match the selected filters.' : 'No notes found.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Calls Section */}
      {(historyFilter === 'all' || historyFilter === 'calls') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Phone className="w-4 h-4 text-[#095c7b]" />
              Calls
            </CardTitle>
            <Badge
              variant="secondary"
              className="font-semibold text-xs bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1.5"
            >
              <span>
                {filteredUniqueCallIdsCount} Unique Call{filteredUniqueCallIdsCount === 1 ? '' : 's'} (with Call ID)
              </span>
              {filteredPendingCalls.length > 0 && (
                <span className="text-purple-700 font-medium bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                  • {filteredPendingCalls.length} Pending Sync
                </span>
              )}
            </Badge>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {filteredPendingCalls.map((pCall) => {
              const isDialpad =
                pCall.telephonyProvider === 'dialpad' || pCall.notes?.toLowerCase().includes('dialpad');
              return (
                <div
                  key={pCall.id}
                  className="p-3 rounded-lg border border-purple-200 bg-purple-50/50 dark:bg-purple-950/20 dark:border-purple-800 space-y-2"
                >
                  <div className="flex justify-between items-start gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className="bg-purple-100 text-purple-800 border-purple-300 font-semibold text-[11px]"
                        >
                          {isDialpad
                            ? 'Dialpad Call Initiated (Pending Sync)'
                            : 'AirCall Call Initiated (Pending Sync)'}
                        </Badge>
                      </div>
                      <p className="font-medium text-foreground text-sm mt-1">
                        {cleanCallNotes(pCall.notes)}
                      </p>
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
                        onClick={() =>
                          onSyncDialpadCall(
                            pCall.id,
                            pCall.phoneNumber || lead.customerPhone || (lead as any).phone
                          )
                        }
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

            {filteredCallHistory.map((call) => {
              const isDialpadCall =
                call.telephonyProvider === 'dialpad' || call.notes?.toLowerCase().includes('dialpad');
              const recordingAssetUrl =
                call.recordingAssetUrl ||
                call.recordingUrl ||
                (call as any).recording ||
                (!isDialpadCall && call.callId
                  ? `https://assets.aircall.io/calls/${call.callId}/recording/info`
                  : undefined);
              const callStatus = call.telephonyStatus || call.aircallStatus || (call as any).status;
              return (
                <div key={call.id} className="text-sm border-b pb-3 last:border-b-0 space-y-2">
                  <div className="flex justify-between items-start gap-4">
                    <div>
                      <p className="font-medium text-foreground">{cleanCallNotes(call.notes)}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground mt-1">
                        {call.author && (
                          <span>
                            Performed by: <span className="font-medium text-slate-700">{call.author}</span>
                          </span>
                        )}
                        <span>
                          {isDialpadCall ? 'Dialpad' : 'AirCall'} ID:{' '}
                          <code className="bg-muted px-1.5 py-0.5 rounded font-mono text-[10px]">
                            {call.callId}
                          </code>
                        </span>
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
                        <a href={recordingAssetUrl} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          Recording Link
                        </a>
                      </Button>
                    )}
                    {call.callId &&
                      (() => {
                        const callTranscript = transcripts.find((t) => t.callId === call.callId);
                        return (
                          <>
                            {callTranscript ? (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 px-3 text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50/50 hover:text-emerald-800 font-semibold"
                                onClick={() => onSelectTranscript(callTranscript)}
                              >
                                <FileText className="mr-1.5 h-3.5 w-3.5" />
                                View Transcript
                              </Button>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 px-3 text-xs border-violet-200 text-violet-700 hover:bg-violet-50/50 hover:text-violet-800 font-semibold disabled:opacity-50"
                                onClick={() => onGetTranscriptForCall(call)}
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
                      authEmail,
                      authUid,
                    }) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-3 text-xs border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold"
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
                        <Move className="mr-1.5 h-3.5 w-3.5" />
                        Unlink / Reassign
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredCallHistory.length === 0 && filteredPendingCalls.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                {isFilteringApplied ? 'No calls match the selected filters.' : 'No calls found.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Activity Log Section (Paginated, Scannable Timeline) */}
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

            {totalActivities > 0 && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <span className="text-slate-500 hidden sm:inline">Rows per page:</span>
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50/70 p-0.5">
                  {[
                    { value: 15, label: '15' },
                    { value: 30, label: '30' },
                    { value: 50, label: '50' },
                    { value: 0, label: 'All' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setActivityPageSize(opt.value)}
                      className={cn(
                        'px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer',
                        activityPageSize === opt.value
                          ? 'bg-[#095c7b] text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </CardHeader>

          <CardContent className="pt-4">
            {paginatedActivities.length > 0 ? (
              <div
                className={cn(
                  'divide-y divide-slate-100',
                  activityPageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
                )}
              >
                {paginatedActivities.map((a) => {
                  const isCall = a.type === 'Call' && a.callId;
                  const isDialpadAct =
                    a.telephonyProvider === 'dialpad' || a.notes?.toLowerCase().includes('dialpad');
                  const recordingAssetUrl =
                    a.recordingAssetUrl ||
                    a.recordingUrl ||
                    (a as any).recording ||
                    (!isDialpadAct && a.callId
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
                  const isExpanded = Boolean(expandedActivityIds[a.id]);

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
                                onClick={() => toggleExpandActivity(a.id)}
                                className="text-[11px] font-semibold text-[#095c7b] hover:underline mt-0.5 cursor-pointer"
                              >
                                {isExpanded ? 'Show less' : 'Show more'}
                              </button>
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
                                  title={`Call initiated client-side; awaiting ${
                                    isDialpadAct ? 'Dialpad' : 'AirCall'
                                  } webhook completion to attach Call ID`}
                                >
                                  Initiated via {isDialpadAct ? 'Dialpad' : 'AirCall'} (Pending Sync)
                                </span>
                                {isDialpadAct && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-5 px-1.5 text-[10px] text-purple-700 hover:text-purple-800 hover:bg-purple-100/60 font-medium inline-flex items-center gap-1"
                                    onClick={() =>
                                      onSyncDialpadCall(
                                        a.id,
                                        a.phoneNumber || lead.customerPhone || (lead as any).phone
                                      )
                                    }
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
                                <span>
                                  {isDialpadAct ? 'Dialpad' : 'AirCall'} ID:{' '}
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
                          title={formatInTimezone(a.date, 'Australia/Sydney', 'PPpp')}
                        >
                          {formatInTimezone(a.date, 'Australia/Sydney', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                            hour12: true,
                          })}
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

            {/* Pagination Footer */}
            {activityPageSize > 0 && totalActivities > activityPageSize && (
              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  Showing{' '}
                  <span className="font-semibold text-slate-800">
                    {(safeActivityPage - 1) * activityPageSize + 1}
                  </span>
                  –
                  <span className="font-semibold text-slate-800">
                    {Math.min(safeActivityPage * activityPageSize, totalActivities)}
                  </span>{' '}
                  of <span className="font-semibold text-slate-800">{totalActivities}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={safeActivityPage <= 1}
                    onClick={() => setActivityPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
                    Prev
                  </Button>
                  <span className="px-2 font-medium text-slate-700">
                    Page {safeActivityPage} of {totalActivityPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    disabled={safeActivityPage >= totalActivityPages}
                    onClick={() => setActivityPage((p) => Math.min(totalActivityPages, p + 1))}
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Emails Section */}
      {(historyFilter === 'all' || historyFilter === 'emails') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Mail className="w-4 h-4 text-[#095c7b]" />
              Emails
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredEmails.length !== sortedEmails.length
                  ? `${filteredEmails.length} of ${sortedEmails.length}`
                  : filteredEmails.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {filteredEmails.map((email) => {
              const isReceived = email.status === 'received';
              const performer = getEmailPerformer(email);
              return (
                <div
                  key={email.id}
                  className="text-sm border-b pb-3 last:border-b-0 flex flex-col sm:flex-row justify-between items-start gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-slate-800 dark:text-slate-100">{email.subject}</p>
                      {isReceived ? (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border-emerald-300"
                        >
                          Inbound Reply
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-semibold text-blue-700 bg-blue-50 border-blue-200"
                        >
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
                      {safeFormatDate(email.sentAt, 'PPpp')}{' '}
                      {isReceived ? `from ${email.sender || 'Lead'}` : `to ${email.recipient}`}
                      {performer && !isReceived && ` • Performed by: ${performer}`}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onPreviewEmail(email)}>
                      Preview
                    </Button>
                    {!isFranchiseeRole(userProfile) && (
                      <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onForwardEmail(email)}>
                        Forward
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredEmails.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">
                {isFilteringApplied ? 'No emails match the selected filters.' : 'No emails sent yet.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Bucket History Section */}
      {(historyFilter === 'all' || historyFilter === 'bucket') && (
        <Card className="border-slate-200/80 shadow-xs bg-white">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Move className="w-4 h-4 text-[#095c7b]" />
              Bucket History
              <Badge variant="secondary" className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0">
                {isFilteringApplied && filteredBucketHistory.length !== (lead.bucketHistory?.length || 0)
                  ? `${filteredBucketHistory.length} of ${lead.bucketHistory?.length || 0}`
                  : filteredBucketHistory.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {filteredBucketHistory.length > 0 ? (
              <div className="space-y-3">
                {filteredBucketHistory.map((history) => (
                  <div key={history.id} className="text-sm border-l-2 pl-4 py-1 border-primary/30">
                    <p className="font-semibold text-slate-700">
                      Moved from <span className="capitalize">{history.oldBucket.replace('_', ' ')}</span> to{' '}
                      <span className="capitalize">{history.newBucket.replace('_', ' ')}</span>
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {safeFormatDate(history.date, 'PPpp')} by {history.author}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">
                {isFilteringApplied ? 'No bucket changes match the selected filters.' : 'No bucket changes recorded.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
