'use client';

import React from 'react';
import Link from 'next/link';
import { Calendar, CheckCircle2, ChevronRight, Clock, Eye, Ticket, Trophy, Users } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { cn } from '@/lib/utils';

export const OVERVIEW_CARD_CLASS =
  'bg-white rounded-2xl border border-[#1A3D33]/10 shadow-[0_1px_2px_rgba(26,61,51,0.04),0_10px_28px_-14px_rgba(26,61,51,0.14)] transition-shadow duration-200 hover:shadow-[0_2px_6px_rgba(26,61,51,0.06),0_14px_32px_-14px_rgba(26,61,51,0.18)]';

export function OverviewSkeleton() {
  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 animate-pulse">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="space-y-2.5">
            <div className="h-9 w-64 rounded-lg bg-white/70" />
            <div className="h-4 w-80 rounded bg-white/50" />
          </div>
          <div className="flex gap-2.5">
            <div className="h-9 w-28 rounded-lg bg-white/70" />
            <div className="h-9 w-36 rounded-lg bg-[#1A3D33]/20" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-white/85 border border-[#1A3D33]/10 p-5 space-y-3">
              <div className="h-3 w-24 rounded bg-[#d0dfcd]/70" />
              <div className="h-8 w-32 rounded bg-[#d0dfcd]/80" />
              <div className="h-3 w-40 rounded bg-[#d0dfcd]/50" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 h-80 rounded-2xl bg-white/85 border border-[#1A3D33]/10" />
          <div className="lg:col-span-4 h-80 rounded-2xl bg-white/85 border border-[#1A3D33]/10" />
          <div className="lg:col-span-6 h-72 rounded-2xl bg-white/85 border border-[#1A3D33]/10" />
          <div className="lg:col-span-6 h-72 rounded-2xl bg-white/85 border border-[#1A3D33]/10" />
        </div>
      </div>
    </div>
  );
}

interface AdminMimicBannerProps {
  roleLabel: string;
  effectiveName: string;
  selectedUid: string;
  onSelectUid: (uid: string) => void;
  options: SearchableSelectOption[];
  emptyPlaceholder: string;
}

export function AdminMimicBanner({
  roleLabel,
  effectiveName,
  selectedUid,
  onSelectUid,
  options,
  emptyPlaceholder,
}: AdminMimicBannerProps) {
  return (
    <div className="bg-white/95 rounded-xl border border-[#095C7B]/20 px-4 py-2.5 shadow-[0_1px_2px_rgba(9,92,123,0.06)] flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 text-xs">
        <Badge className="bg-[#095C7B] text-white hover:bg-[#095C7B] gap-1.5 font-semibold px-2.5 py-0.5">
          <Eye className="h-3 w-3" />
          Admin Mimic Mode
        </Badge>
        <span className="text-[#2A4E43]">
          Viewing as <strong className="font-semibold text-[#1A3D33]">{effectiveName}</strong>
        </span>
      </div>
      <div className="flex items-center gap-2.5 w-full sm:w-auto">
        <span className="text-xs font-medium text-[#2A4E43] whitespace-nowrap">
          View as {roleLabel}:
        </span>
        <div className="w-full sm:w-64">
          <SearchableSelect
            value={selectedUid}
            onValueChange={onSelectUid}
            options={options}
            placeholder={options.length > 0 ? `Select ${roleLabel}...` : emptyPlaceholder}
            searchPlaceholder={`Search ${roleLabel}...`}
            sortAlphabetically={false}
            triggerClassName="h-8 bg-white text-xs border-[#1A3D33]/15"
          />
        </div>
      </div>
    </div>
  );
}

export function getTimeOfDayGreeting(name: string, date: Date = new Date()): string {
  const hour = date.getHours();
  const day = date.getDay();
  if (hour >= 5 && hour < 12) {
    return day === 1 ? `Happy Monday, ${name}` : `Good morning, ${name}`;
  }
  if (hour >= 12 && hour < 17) {
    return day === 5 ? `Happy Friday, ${name}` : `Good afternoon, ${name}`;
  }
  if (hour >= 17 && hour < 21) {
    return `Good evening, ${name}`;
  }
  return `Working late, ${name}?`;
}

export function useTimeOfDayGreeting(name: string): string {
  const [greeting, setGreeting] = React.useState<string>(`Good morning, ${name}`);

  React.useEffect(() => {
    const updateGreeting = () => setGreeting(getTimeOfDayGreeting(name));
    updateGreeting();
    const intervalId = window.setInterval(updateGreeting, 60_000);
    return () => window.clearInterval(intervalId);
  }, [name]);

  return greeting;
}

interface OverviewHeaderProps {
  greetingName: string;
  subtitle: React.ReactNode;
  actions: React.ReactNode;
}

export function OverviewHeader({ greetingName, subtitle, actions }: OverviewHeaderProps) {
  const greeting = useTimeOfDayGreeting(greetingName);

  return (
    <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pt-1">
      <div>
        <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
          {greeting}
        </h1>
        <p className="text-sm text-[#2A4E43] mt-1.5">{subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">{actions}</div>
    </header>
  );
}

interface OverviewKpiCardProps {
  label: string;
  value: React.ReactNode;
  badge?: React.ReactNode;
  footer: React.ReactNode;
  progressPct?: number | null;
  valueTone?: 'ink' | 'teal' | 'amber' | 'danger';
}

export function OverviewKpiCard({
  label,
  value,
  badge,
  footer,
  progressPct = null,
  valueTone = 'ink',
}: OverviewKpiCardProps) {
  const toneClass =
    valueTone === 'danger'
      ? 'text-[#D32F2F]'
      : valueTone === 'amber'
        ? 'text-[#A8763A]'
        : valueTone === 'teal'
          ? 'text-[#095C7B]'
          : 'text-[#1A3D33]';

  return (
    <Card className={OVERVIEW_CARD_CLASS}>
      <CardContent className="p-5 flex flex-col justify-between h-full">
        <div>
          <div className="flex items-center justify-between gap-2 min-h-[22px]">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#2A4E43]">
              {label}
            </span>
            {badge}
          </div>
          <div className={cn('text-3xl font-bold mt-2 tracking-[-0.02em] tabular-nums', toneClass)}>
            {value}
          </div>
        </div>
        <div className="mt-3.5 space-y-2">
          {progressPct !== null && (
            <div className="w-full h-1.5 rounded-full bg-[#d0dfcd]/65 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#095C7B] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
              />
            </div>
          )}
          <div className="text-xs text-[#2A4E43]">{footer}</div>
        </div>
      </CardContent>
    </Card>
  );
}

export interface OverviewProgressBarItem {
  key: string;
  label: string;
  countLabel?: string;
  rightValue: string;
  pct: number;
  href: string;
  tone: 'amber' | 'danger' | 'teal' | 'ink';
}

export function OverviewProgressCard({
  title,
  description,
  actionHref,
  actionLabel,
  items,
}: {
  title: string;
  description: string;
  actionHref: string;
  actionLabel: string;
  items: OverviewProgressBarItem[];
}) {
  return (
    <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-4 flex flex-col justify-between')}>
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="text-lg font-medium text-[#1A3D33]">{title}</CardTitle>
          <CardDescription className="text-xs text-[#2A4E43] mt-0.5">{description}</CardDescription>
        </div>
        <Link
          href={actionHref}
          className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B] rounded"
        >
          {actionLabel} →
        </Link>
      </CardHeader>
      <CardContent className="space-y-3.5">
        {items.map((row) => (
          <Link
            key={row.key}
            href={row.href}
            className="block group rounded-lg p-1.5 -mx-1.5 hover:bg-[#d0dfcd]/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]"
          >
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold text-[#1A3D33] group-hover:text-[#095C7B] transition-colors">
                {row.label}
                {row.countLabel ? (
                  <span className="font-normal text-[#2A4E43]"> · {row.countLabel}</span>
                ) : null}
              </span>
              <span className="font-semibold tabular-nums text-[#1A3D33]">{row.rightValue}</span>
            </div>
            <div className="h-2 rounded-full bg-[#d0dfcd]/55 overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-300',
                  row.tone === 'danger'
                    ? 'bg-[#D32F2F]'
                    : row.tone === 'amber'
                      ? 'bg-[#A8763A]'
                      : row.tone === 'ink'
                        ? 'bg-[#1A3D33]'
                        : 'bg-[#095C7B]'
                )}
                style={{ width: `${row.pct}%` }}
              />
            </div>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

export interface OverviewTodayEntry {
  id: string;
  kind: 'task' | 'appointment' | 'ticket-followup';
  leadId?: string;
  taskId?: string;
  title: string;
  subtitle: string;
  href: string;
  isCompleted: boolean;
}

export function OverviewTodayCard({
  items,
  actionHref,
  actionLabel,
  emptyText,
  togglingTaskIds,
  onToggleTask,
}: {
  items: OverviewTodayEntry[];
  actionHref: string;
  actionLabel: string;
  emptyText: string;
  togglingTaskIds: Set<string>;
  onToggleTask: (leadId: string | undefined, taskId: string | undefined, nextCompleted: boolean) => void;
}) {
  const remaining = items.filter((i) => !i.isCompleted).length;

  return (
    <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-6')}>
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[#095C7B]" />
            Today
          </CardTitle>
          <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
            {items.length > 0
              ? `${remaining} remaining of ${items.length} scheduled today`
              : 'Nothing scheduled for today'}
          </CardDescription>
        </div>
        <Link
          href={actionHref}
          className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B] rounded"
        >
          {actionLabel} →
        </Link>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#2A4E43]">
            <CheckCircle2 className="h-8 w-8 mx-auto mb-2.5 text-[#095C7B]/50" />
            <p className="max-w-xs mx-auto leading-relaxed">{emptyText}</p>
          </div>
        ) : (
          <ul className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            {items.map((item) => (
              <li
                key={item.id}
                className="group flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-[#d0dfcd]/25 transition-colors"
              >
                {item.kind === 'task' && item.taskId ? (
                  <Checkbox
                    checked={item.isCompleted}
                    disabled={togglingTaskIds.has(item.taskId)}
                    onCheckedChange={(checked) =>
                      onToggleTask(item.leadId, item.taskId, Boolean(checked))
                    }
                    className="mt-0.5"
                    aria-label={`Mark ${item.title} complete`}
                  />
                ) : item.kind === 'ticket-followup' ? (
                  <Ticket className="h-4 w-4 mt-0.5 text-[#A8763A] shrink-0" />
                ) : (
                  <Clock className="h-4 w-4 mt-0.5 text-[#095C7B] shrink-0" />
                )}
                <Link
                  href={item.href}
                  className="flex-1 min-w-0 flex items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B] rounded"
                >
                  <div className="min-w-0">
                    <div
                      className={cn(
                        'text-xs font-semibold truncate group-hover:text-[#095C7B] transition-colors',
                        item.isCompleted ? 'line-through text-[#2A4E43]/60' : 'text-[#1A3D33]'
                      )}
                    >
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[#2A4E43] mt-0.5">{item.subtitle}</div>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 text-[#2A4E43]/40 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export interface OverviewLeaderboardEntry {
  uid: string;
  name: string;
  subtitle: string;
  rightValue: string;
  isCurrent: boolean;
}

export function OverviewLeaderboardCard({
  title,
  description,
  actionHref,
  items,
  isAdminViewer,
  emptyText,
}: {
  title: string;
  description: string;
  actionHref: string;
  items: OverviewLeaderboardEntry[];
  isAdminViewer: boolean;
  emptyText: string;
}) {
  return (
    <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-6')}>
      <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
            <Trophy className="h-4 w-4 text-[#A8763A]" />
            {title}
          </CardTitle>
          <CardDescription className="text-xs text-[#2A4E43] mt-0.5">{description}</CardDescription>
        </div>
        <Link
          href={actionHref}
          className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B] rounded"
        >
          Full Report →
        </Link>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#2A4E43]">
            <Users className="h-8 w-8 mx-auto mb-2.5 text-[#095C7B]/50" />
            <p>{emptyText}</p>
          </div>
        ) : (
          <ol className="divide-y divide-[#1A3D33]/10">
            {items.slice(0, 6).map((row, idx) => (
              <li
                key={row.uid}
                className={cn(
                  'py-2.5 px-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors',
                  row.isCurrent ? 'bg-[#d0dfcd]/45' : 'hover:bg-[#d0dfcd]/20'
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={cn(
                      'w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums',
                      idx === 0 ? 'bg-[#EAF044] text-[#1A3D33]' : 'bg-[#d0dfcd] text-[#1A3D33]'
                    )}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1A3D33] truncate">
                      {row.name}{' '}
                      {row.isCurrent && (
                        <span className="text-[11px] font-semibold text-[#095C7B]">
                          ({isAdminViewer ? 'Viewing' : 'You'})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#2A4E43]">{row.subtitle}</div>
                  </div>
                </div>
                <span className="text-sm font-bold tabular-nums text-[#1A3D33] shrink-0">
                  {row.rightValue}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
