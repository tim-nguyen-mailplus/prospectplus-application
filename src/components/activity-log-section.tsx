'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  Activity as ActivityIcon,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  User,
  UserCog,
  Webhook,
} from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CallRecordingActions } from '@/components/call-recording-actions';
import { cn, formatInTimezone, safeFormatDate } from '@/lib/utils';
import {
  getTelephonyProviderLabel,
  resolveActivityCallProvider,
} from '@/lib/telephony';
import {
  resolveActivityAttachments,
  type CsRequestAttachmentSource,
} from '@/lib/activity-attachments';
import {
  classifyActivityEntry,
  PROFILE_SECTION_META,
  type ActivityChannel,
  type ClassifiedActivity,
  type ProfileFieldSection,
} from '@/lib/activity-categorizer';
import type { Activity } from '@/lib/types';

export type ActivityChannelFilter = 'all' | ActivityChannel;

const PAGE_SIZE_OPTIONS = [
  { value: 5, label: '5' },
  { value: 10, label: '10' },
  { value: 25, label: '25' },
  { value: 50, label: '50' },
  { value: 0, label: 'All' },
];

const CHANNEL_TABS: Array<{
  id: ActivityChannelFilter;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  emptyLabel: string;
}> = [
  {
    id: 'all',
    label: 'All Activity',
    Icon: Layers,
    emptyLabel: 'No activity found.',
  },
  {
    id: 'profile_changes',
    label: 'Profile Changes',
    Icon: UserCog,
    emptyLabel: 'No profile field or status changes recorded.',
  },
  {
    id: 'imports_billing',
    label: 'Imports & Billing',
    Icon: FileSpreadsheet,
    emptyLabel: 'No invoice, bill, payment, or CSV imports recorded.',
  },
  {
    id: 'api_sync',
    label: 'API & Syncs',
    Icon: Webhook,
    emptyLabel: 'No API or automated sync updates recorded.',
  },
  {
    id: 'general',
    label: 'Other',
    Icon: ActivityIcon,
    emptyLabel: 'No general activity recorded.',
  },
];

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
  return (
    formatInTimezone(raw as any, 'Australia/Sydney', 'PPpp') ||
    safeFormatDate(raw as any, 'PPpp')
  );
}

function getChannelVisuals(
  activity: Activity,
  classified: ClassifiedActivity
): {
  badgeClass: string;
  iconBgClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  if (classified.channel === 'imports_billing') {
    return {
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      iconBgClass: 'bg-amber-100 text-amber-800',
      Icon: FileSpreadsheet,
    };
  }
  if (classified.channel === 'api_sync') {
    return {
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      iconBgClass: 'bg-indigo-100 text-indigo-700',
      Icon: Webhook,
    };
  }
  if (classified.channel === 'profile_changes') {
    const isCancel = classified.subLabel === 'Cancellation';
    const isStatus = classified.subLabel === 'Status Change';
    if (isCancel) {
      return {
        badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
        iconBgClass: 'bg-rose-100 text-rose-700',
        Icon: AlertCircle,
      };
    }
    if (isStatus) {
      return {
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        iconBgClass: 'bg-emerald-100 text-emerald-700',
        Icon: CheckCircle2,
      };
    }
    return {
      badgeClass: 'bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25',
      iconBgClass: 'bg-[#095c7b]/15 text-[#095c7b]',
      Icon: UserCog,
    };
  }
  if (activity.type === 'Call' || activity.type === 'CS Call' || Boolean(activity.callId)) {
    return {
      badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      iconBgClass: 'bg-sky-100 text-sky-700',
      Icon: Phone,
    };
  }
  if (activity.type === 'Email') {
    return {
      badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
      iconBgClass: 'bg-teal-100 text-teal-700',
      Icon: Mail,
    };
  }
  return {
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    iconBgClass: 'bg-slate-100 text-slate-600',
    Icon: ActivityIcon,
  };
}

export interface ActivityLogSectionProps {
  activities: Activity[];
  totalUnfilteredCount?: number;
  isFilteringApplied?: boolean;
  /** Optional inline search box (e.g. on Company Profile where there is no outer search bar) */
  showInlineSearch?: boolean;
  /** Optional card wrapper; set false if already inside a parent Card */
  withCard?: boolean;
  defaultChannel?: ActivityChannelFilter;
  defaultPageSize?: number;
  attachments?: unknown;
  csRequests?: CsRequestAttachmentSource[];
  fallbackPhone?: string;
  cleanCallNotes?: (notes: string) => string;
  syncingDialpadActivityId?: string | null;
  syncingTelcodeActivityId?: string | null;
  syncing8x8ActivityId?: string | null;
  onSyncDialpadCall?: (activityId: string, phone?: string) => void;
  onSyncTelcodeCall?: (activityId: string, phone?: string) => void;
  onSync8x8Call?: (activityId: string, phone?: string) => void;
}

export function ActivityLogSection({
  activities,
  totalUnfilteredCount,
  isFilteringApplied = false,
  showInlineSearch = false,
  withCard = true,
  defaultChannel = 'all',
  defaultPageSize = 5,
  attachments,
  csRequests,
  fallbackPhone,
  cleanCallNotes,
  syncingDialpadActivityId,
  syncingTelcodeActivityId,
  syncing8x8ActivityId,
  onSyncDialpadCall,
  onSyncTelcodeCall,
  onSync8x8Call,
}: ActivityLogSectionProps) {
  const [activeChannel, setActiveChannel] = useState<ActivityChannelFilter>(defaultChannel);
  const [selectedSection, setSelectedSection] = useState<'all' | ProfileFieldSection>('all');
  const [inlineSearch, setInlineSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(defaultPageSize);

  const toggleExpand = (key: string) => {
    setExpandedIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Pre-classify every activity once
  const classifiedItems = useMemo(() => {
    const q = inlineSearch.trim().toLowerCase();
    return activities
      .map((activity) => ({
        activity,
        classified: classifyActivityEntry(activity),
      }))
      .filter(({ activity, classified }) => {
        if (!q) return true;
        const inNotes = (activity.notes || '').toLowerCase().includes(q);
        const inAuthor = (activity.author || '').toLowerCase().includes(q);
        const inSub = classified.subLabel.toLowerCase().includes(q);
        const inDiffs = classified.fieldDiffs.some(
          (d) =>
            d.fieldLabel.toLowerCase().includes(q) ||
            d.oldValue.toLowerCase().includes(q) ||
            d.newValue.toLowerCase().includes(q)
        );
        return inNotes || inAuthor || inSub || inDiffs;
      });
  }, [activities, inlineSearch]);

  // Channel counts
  const channelCounts = useMemo(() => {
    const counts: Record<ActivityChannelFilter, number> = {
      all: classifiedItems.length,
      profile_changes: 0,
      imports_billing: 0,
      api_sync: 0,
      general: 0,
    };
    for (const item of classifiedItems) {
      counts[item.classified.channel] += 1;
      if (item.classified.isProfileChange && item.classified.channel !== 'profile_changes') {
        counts.profile_changes += 1;
      }
    }
    return counts;
  }, [classifiedItems]);

  // Available profile sections within Profile Changes
  const availableProfileSections = useMemo(() => {
    const sectionCounts = new Map<ProfileFieldSection, number>();
    for (const item of classifiedItems) {
      if (!item.classified.isProfileChange && item.classified.channel !== 'profile_changes') continue;
      for (const sec of item.classified.sections) {
        sectionCounts.set(sec, (sectionCounts.get(sec) || 0) + 1);
      }
    }
    return Array.from(sectionCounts.entries()).map(([section, count]) => ({
      section,
      count,
      ...PROFILE_SECTION_META[section],
    }));
  }, [classifiedItems]);

  // Reset section filter if switching away from profile_changes
  useEffect(() => {
    if (activeChannel !== 'profile_changes' && selectedSection !== 'all') {
      setSelectedSection('all');
    }
  }, [activeChannel, selectedSection]);

  // Filter items by active channel + optional profile section
  const visibleItems = useMemo(() => {
    return classifiedItems.filter(({ classified }) => {
      if (activeChannel === 'profile_changes') {
        if (!classified.isProfileChange && classified.channel !== 'profile_changes') {
          return false;
        }
      } else if (activeChannel !== 'all' && classified.channel !== activeChannel) {
        return false;
      }
      if (
        activeChannel === 'profile_changes' &&
        selectedSection !== 'all' &&
        !classified.sections.includes(selectedSection)
      ) {
        return false;
      }
      return true;
    });
  }, [classifiedItems, activeChannel, selectedSection]);

  useEffect(() => {
    setPage(1);
  }, [visibleItems.length, pageSize, activeChannel, selectedSection, inlineSearch]);

  const totalItems = visibleItems.length;
  const totalPages = pageSize <= 0 ? 1 : Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedItems = useMemo(() => {
    if (pageSize <= 0) return visibleItems;
    const start = (safePage - 1) * pageSize;
    return visibleItems.slice(start, start + pageSize);
  }, [visibleItems, safePage, pageSize]);

  const activeTabMeta = CHANNEL_TABS.find((t) => t.id === activeChannel) || CHANNEL_TABS[0];

  const headerAndControls = (
    <div className="space-y-3">
      {/* Top Row: Title + Rows Per Page + Optional Inline Search */}
      <div className="flex flex-row flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <ActivityIcon className="w-4 h-4 text-[#095c7b]" aria-hidden="true" />
          <span>Activity Log</span>
          <Badge
            variant="secondary"
            className="ml-1 bg-slate-100 text-slate-700 font-bold text-xs px-2 py-0"
          >
            {isFilteringApplied &&
            typeof totalUnfilteredCount === 'number' &&
            activities.length !== totalUnfilteredCount
              ? `${activities.length} of ${totalUnfilteredCount}`
              : activities.length}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showInlineSearch && (
            <div className="relative w-52 sm:w-64">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                value={inlineSearch}
                onChange={(e) => setInlineSearch(e.target.value)}
                placeholder="Search field, value, author..."
                className="h-8 pl-8 text-xs bg-white"
              />
            </div>
          )}

          {totalItems > 5 && (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span className="text-slate-500 hidden sm:inline">Rows:</span>
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50/70 p-0.5">
                {PAGE_SIZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setPageSize(opt.value)}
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
          )}
        </div>
      </div>

      {/* Category Sub-Tabs (wrapping cleanly) */}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {CHANNEL_TABS.map((tab) => {
          const IconComp = tab.Icon;
          const isActive = activeChannel === tab.id;
          const count = channelCounts[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveChannel(tab.id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer border',
                isActive
                  ? 'bg-[#095c7b] text-white border-[#095c7b] shadow-2xs'
                  : 'bg-slate-50/80 text-slate-600 border-slate-200/80 hover:text-slate-900 hover:bg-slate-100'
              )}
            >
              <IconComp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              <span
                className={cn(
                  'px-1.5 py-0 rounded-full text-[10px] font-bold tabular-nums',
                  isActive ? 'bg-white/20 text-white' : 'bg-white text-slate-600 border border-slate-200/80'
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Profile Field Section Filter Chips (only shown on Profile Changes when multiple sections exist) */}
      {activeChannel === 'profile_changes' && availableProfileSections.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 pl-0.5">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Profile Section:</span>
          <button
            type="button"
            onClick={() => setSelectedSection('all')}
            className={cn(
              'px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer',
              selectedSection === 'all'
                ? 'bg-slate-800 text-white border-slate-800'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            )}
          >
            All Fields ({channelCounts.profile_changes})
          </button>
          {availableProfileSections.map((sec) => {
            const isSelected = selectedSection === sec.section;
            return (
              <button
                key={sec.section}
                type="button"
                onClick={() => setSelectedSection(isSelected ? 'all' : sec.section)}
                className={cn(
                  'px-2 py-0.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-[#095c7b]/15 text-[#095c7b] border-[#095c7b]/40'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                )}
              >
                {sec.label} ({sec.count})
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const listBody = (
    <>
      {pagedItems.length > 0 ? (
        <div
          className={cn(
            'divide-y divide-slate-100',
            pageSize === 0 && 'max-h-[560px] overflow-y-auto pr-1'
          )}
        >
          {pagedItems.map(({ activity: a, classified }) => {
            const isCall = a.type === 'Call' && a.callId;
            const actProvider = resolveActivityCallProvider(a);
            const actProviderLabel = getTelephonyProviderLabel(actProvider);
            const isDialpadAct = actProvider === 'dialpad';
            const isTelcodeAct = actProvider === 'telcode';
            const is8x8Act = actProvider === '8x8';
            const recordingAssetUrl =
              a.recordingAssetUrl ||
              a.recordingUrl ||
              (a as any).recording ||
              undefined;
            const isInitiated =
              a.type === 'Call' &&
              !a.callId &&
              (a.notes?.includes('Initiated call') ||
                a.aircallStatus === 'initiated' ||
                a.telephonyStatus === 'initiated' ||
                a.telephonyStatus === 'intent_logged');

            const { badgeClass, iconBgClass, Icon: CatIcon } = getChannelVisuals(a, classified);
            const rawDisplayText =
              a.type === 'Call' && cleanCallNotes ? cleanCallNotes(a.notes) : a.notes;
            const hasDiffs = classified.fieldDiffs.length > 0;
            const expandKey = `activity-${a.id}`;
            const isExpanded = Boolean(expandedIds[expandKey]);
            const isLongText = !hasDiffs && (rawDisplayText || '').length > 180;
            const diffsExpandKey = `diffs-${a.id}`;
            const areAllDiffsExpanded = Boolean(expandedIds[diffsExpandKey]);
            const visibleDiffs =
              hasDiffs && !areAllDiffsExpanded && classified.fieldDiffs.length > 4
                ? classified.fieldDiffs.slice(0, 4)
                : classified.fieldDiffs;

            const activityAttachments = resolveActivityAttachments(a, csRequests, attachments);

            return (
              <div
                key={a.id}
                className="py-3 first:pt-0 last:pb-0 flex items-start gap-3 hover:bg-slate-50/70 rounded-lg px-2 -mx-2 transition-colors"
              >
                <div
                  className={cn(
                    'mt-0.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0',
                    iconBgClass
                  )}
                >
                  <CatIcon className="w-3.5 h-3.5" aria-hidden="true" />
                </div>

                <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1.5 sm:gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {hasDiffs ? (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900">
                            {classified.summaryText}
                          </span>
                          {classified.sections.map((sec) => {
                            const meta = PROFILE_SECTION_META[sec];
                            return (
                              <Badge
                                key={sec}
                                variant="outline"
                                className={cn(
                                  'text-[10px] px-1.5 py-0 h-4 font-medium',
                                  meta.badgeClass
                                )}
                              >
                                {meta.label}
                              </Badge>
                            );
                          })}
                        </div>

                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 divide-y divide-slate-200/60">
                          {visibleDiffs.map((diff, idx) => (
                            <div
                              key={`${a.id}-diff-${idx}`}
                              className="px-2.5 py-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
                            >
                              <span className="font-semibold text-slate-700 min-w-[120px]">
                                {diff.fieldLabel}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[11px] line-through decoration-slate-400/70 max-w-[220px] truncate" title={diff.oldValue}>
                                  {diff.oldValue}
                                </span>
                                <ArrowRight
                                  className="w-3 h-3 text-slate-400 shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-medium max-w-[240px] truncate" title={diff.newValue}>
                                  {diff.newValue}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {classified.fieldDiffs.length > 4 && (
                          <button
                            type="button"
                            onClick={() => toggleExpand(diffsExpandKey)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#095c7b] hover:underline cursor-pointer"
                          >
                            {areAllDiffsExpanded ? (
                              <>
                                <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                Show fewer field changes
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                Show all {classified.fieldDiffs.length} field changes
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-800 leading-relaxed">
                        <p
                          className={cn(
                            'font-medium whitespace-pre-line',
                            isLongText && !isExpanded && 'line-clamp-2'
                          )}
                        >
                          {rawDisplayText}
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
                      </div>
                    )}

                    {activityAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {activityAttachments.map((att, idx) => (
                          <a
                            key={`${a.id}-att-${idx}`}
                            href={att.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-sky-50 border border-sky-200 text-[#095c7b] hover:bg-sky-100/80 font-semibold text-[11px] transition-colors"
                            title={`Open ${att.name}`}
                          >
                            <FileText className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[200px]">{att.name}</span>
                            <ExternalLink className="w-2.5 h-2.5 opacity-70 shrink-0" aria-hidden="true" />
                          </a>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <Badge
                        variant="outline"
                        className={cn('text-[10px] px-1.5 py-0 font-semibold h-4', badgeClass)}
                      >
                        {classified.subLabel}
                      </Badge>
                      {a.author && (
                        <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-medium">
                          <User className="w-2.5 h-2.5 text-slate-500" aria-hidden="true" />
                          {a.author}
                        </span>
                      )}
                      {isInitiated && (
                        <>
                          <span
                            className={`inline-flex items-center text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                              isDialpadAct
                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                : is8x8Act
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                            title={`Call initiated client-side; awaiting ${actProviderLabel} sync to attach Call ID`}
                          >
                            Initiated via {actProviderLabel} (Pending Sync)
                          </span>
                          {(isDialpadAct || isTelcodeAct || is8x8Act) &&
                            (onSyncDialpadCall || onSyncTelcodeCall || onSync8x8Call) && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className={`h-5 px-1.5 text-[10px] font-medium inline-flex items-center gap-1 ${
                                is8x8Act
                                  ? 'text-emerald-700 hover:text-emerald-800 hover:bg-emerald-100/60'
                                  : isTelcodeAct
                                    ? 'text-blue-700 hover:text-blue-800 hover:bg-blue-100/60'
                                    : 'text-purple-700 hover:text-purple-800 hover:bg-purple-100/60'
                              }`}
                              onClick={() => {
                                const phone = a.phoneNumber || fallbackPhone;
                                if (is8x8Act) return onSync8x8Call?.(a.id, phone);
                                if (isTelcodeAct) return onSyncTelcodeCall?.(a.id, phone);
                                return onSyncDialpadCall?.(a.id, phone);
                              }}
                              disabled={
                                is8x8Act
                                  ? syncing8x8ActivityId === a.id
                                  : isTelcodeAct
                                    ? syncingTelcodeActivityId === a.id
                                    : syncingDialpadActivityId === a.id
                              }
                              title={`Check ${actProviderLabel} for concluded call details and sync Call ID`}
                            >
                              {(is8x8Act
                                ? syncing8x8ActivityId === a.id
                                : isTelcodeAct
                                  ? syncingTelcodeActivityId === a.id
                                  : syncingDialpadActivityId === a.id) ? (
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
                            <code className="bg-muted px-1 rounded font-mono text-[9px]">
                              {a.callId}
                            </code>
                          </span>
                          {a.duration && <span>• Duration: {a.duration}</span>}
                          {recordingAssetUrl && (
                            <a
                              href={recordingAssetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:underline inline-flex items-center gap-0.5 font-medium"
                            >
                              <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                              Recording
                            </a>
                          )}
                          {(recordingAssetUrl || (a as any).eightByEightRecordingObjectId) && (
                            <CallRecordingActions
                              compact
                              callId={a.callId}
                              recordingUrl={recordingAssetUrl || undefined}
                              objectId={(a as any).eightByEightRecordingObjectId}
                              region={(a as any).eightByEightStorageRegion}
                              recordId={a.crmRecordId || a.leadId}
                              collectionType={a.entityCollection === 'companies' ? 'companies' : a.entityCollection === 'leads' ? 'leads' : undefined}
                              author={a.author}
                              callDate={a.date}
                            />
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
          {isFilteringApplied || inlineSearch.trim()
            ? 'No activity matches the selected filters.'
            : activeTabMeta.emptyLabel}
        </p>
      )}

      {pageSize > 0 && totalItems > pageSize && (
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            Showing{' '}
            <span className="font-semibold text-slate-800">{(safePage - 1) * pageSize + 1}</span>–
            <span className="font-semibold text-slate-800">
              {Math.min(safePage * pageSize, totalItems)}
            </span>{' '}
            of <span className="font-semibold text-slate-800">{totalItems}</span>
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={safePage <= 1}
              onClick={() => setPage(Math.max(1, safePage - 1))}
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-0.5" />
              Prev
            </Button>
            <span className="px-2 font-medium text-slate-700">
              Page {safePage} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={safePage >= totalPages}
              onClick={() => setPage(Math.min(totalPages, safePage + 1))}
            >
              Next
              <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
            </Button>
          </div>
        </div>
      )}
    </>
  );

  if (!withCard) {
    return (
      <div className="space-y-4">
        {headerAndControls}
        {listBody}
      </div>
    );
  }

  return (
    <Card className="border-slate-200/80 shadow-xs bg-white">
      <CardHeader className="pb-3 border-b border-slate-100 space-y-0">
        {headerAndControls}
      </CardHeader>
      <CardContent className="pt-4">{listBody}</CardContent>
    </Card>
  );
}
