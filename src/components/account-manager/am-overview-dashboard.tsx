'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, ChevronRight, Clock, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';

import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { getAllAppointments, updateTaskCompletion } from '@/services/firebase';
import type { Appointment, Lead, UserProfile } from '@/lib/types';
import {
  computeAmOverviewMetrics,
  isAccountManagerUser,
} from '@/lib/account-manager/am-overview-metrics';
import {
  AdminMimicBanner,
  OVERVIEW_CARD_CLASS,
  OverviewHeader,
  OverviewKpiCard,
  OverviewLeaderboardCard,
  OverviewProgressCard,
  OverviewTodayCard,
} from '@/components/overview/overview-primitives';
import { FullScreenLoader } from '@/components/ui/loader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { SearchableSelectOption } from '@/components/ui/searchable-select';
import { cn } from '@/lib/utils';

function formatCurrency(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-AU')}`;
}

function getUserDisplayName(user: UserProfile | null | undefined): string {
  if (!user) return 'Account Manager';
  return (
    user.displayName ||
    user.name ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.email ||
    'Account Manager'
  );
}

function getFirstName(user: UserProfile | null | undefined): string {
  if (!user) return 'there';
  if (user.firstName?.trim()) return user.firstName.trim();
  return getUserDisplayName(user).split(/\s+/)[0] || 'there';
}

export default function AmOverviewDashboard() {
  const { userProfile, loading: authLoading, isSuperAdmin, isRealAdmin } = useAuth();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [appointments, setAppointments] = useState<Array<Appointment & { leadId?: string; leadName?: string }>>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [selectedAmUid, setSelectedAmUid] = useState<string>('');
  const [togglingTaskIds, setTogglingTaskIds] = useState<Set<string>>(new Set());

  const activeRoleLower = (userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || '')
    .trim()
    .toLowerCase();

  const isAdminViewer = useMemo(
    () =>
      Boolean(isSuperAdmin || isRealAdmin) ||
      ['admin', 'superadmin', 'super user', 'sales manager', 'marketing specialist'].includes(activeRoleLower),
    [isSuperAdmin, isRealAdmin, activeRoleLower]
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadingData(true);
      try {
        const [usersSnap, leadsSnap, apptsData] = await Promise.all([
          getDocs(collection(firestore, 'users')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'leads')).catch(() => ({ docs: [] as any[] })),
          getAllAppointments().catch(() => []),
        ]);

        if (cancelled) return;

        setUsers(
          usersSnap.docs.map((docSnap) => ({
            uid: docSnap.id,
            ...(docSnap.data() as Omit<UserProfile, 'uid'>),
          }))
        );
        setLeads(
          leadsSnap.docs.map((docSnap) => ({
            id: docSnap.id,
            ...(docSnap.data() as Omit<Lead, 'id'>),
          }))
        );
        setAppointments(apptsData);
      } catch (err) {
        console.error('Failed to load AM overview data:', err);
        if (!cancelled) {
          toast.error('Failed to load Account Manager overview data.');
        }
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    }

    if (!authLoading && userProfile) {
      load();
    }

    return () => {
      cancelled = true;
    };
  }, [authLoading, userProfile]);

  const amUsers = useMemo(() => {
    return users
      .filter((u) => !u.disabled && isAccountManagerUser(u))
      .sort((a, b) =>
        getUserDisplayName(a).localeCompare(getUserDisplayName(b), undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [users]);

  const amSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return amUsers.map((u) => ({
      value: u.uid,
      label: getUserDisplayName(u),
      sublabel: u.email,
    }));
  }, [amUsers]);

  useEffect(() => {
    if (!isAdminViewer || selectedAmUid || amUsers.length === 0) return;
    if (userProfile && isAccountManagerUser(userProfile)) {
      setSelectedAmUid(userProfile.uid);
    } else {
      setSelectedAmUid(amUsers[0].uid);
    }
  }, [isAdminViewer, selectedAmUid, amUsers, userProfile]);

  const effectiveAm = useMemo<UserProfile | null>(() => {
    if (!userProfile) return null;
    if (isAdminViewer && selectedAmUid) {
      return amUsers.find((u) => u.uid === selectedAmUid) || userProfile;
    }
    return userProfile;
  }, [isAdminViewer, selectedAmUid, amUsers, userProfile]);

  const metrics = useMemo(() => {
    return computeAmOverviewMetrics({
      leads,
      appointments,
      users,
      targetAm: effectiveAm,
    });
  }, [leads, appointments, users, effectiveAm]);

  const sydneyDateLabel = useMemo(() => {
    return new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date());
  }, []);

  const handleToggleTask = async (
    leadId: string | undefined,
    taskId: string | undefined,
    nextCompleted: boolean
  ) => {
    if (!leadId || !taskId) return;
    setTogglingTaskIds((prev) => new Set(prev).add(taskId));

    setLeads((prev) =>
      prev.map((lead) => {
        if (lead.id !== leadId || !Array.isArray(lead.tasks)) return lead;
        return {
          ...lead,
          tasks: lead.tasks.map((t) => (t.id === taskId ? { ...t, isCompleted: nextCompleted } : t)),
        };
      })
    );

    try {
      await updateTaskCompletion(leadId, taskId, nextCompleted);
      toast.success(nextCompleted ? 'Task marked completed' : 'Task reopened');
    } catch (err) {
      console.error('Failed to update task:', err);
      toast.error('Could not update task status.');
      setLeads((prev) =>
        prev.map((lead) => {
          if (lead.id !== leadId || !Array.isArray(lead.tasks)) return lead;
          return {
            ...lead,
            tasks: lead.tasks.map((t) => (t.id === taskId ? { ...t, isCompleted: !nextCompleted } : t)),
          };
        })
      );
    } finally {
      setTogglingTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
    }
  };

  if (authLoading || loadingData) {
    return <FullScreenLoader />;
  }

  const effectiveName = getUserDisplayName(effectiveAm);
  const greetingName = getFirstName(effectiveAm);

  const stageItems = metrics.pipelineStages.map((row) => ({
    key: row.stage,
    label: row.stage,
    countLabel: String(row.count),
    rightValue: formatCurrency(row.mrr),
    pct: row.pctOfMax,
    href: `/account-manager/pipeline?stage=${encodeURIComponent(row.stage)}`,
    tone: row.stage.startsWith('Signed')
      ? ('ink' as const)
      : row.stage.startsWith('Trialing')
        ? ('amber' as const)
        : ('teal' as const),
  }));

  const todayItems = metrics.todayItems.map((item) => ({
    id: item.id,
    kind: item.kind,
    leadId: item.leadId,
    taskId: item.taskId,
    title:
      item.kind === 'appointment'
        ? `Appointment: ${item.companyName}`
        : `${item.title} — ${item.companyName}`,
    subtitle: `${item.timeLabel} · ${item.kind === 'appointment' ? item.title : 'Task due today'}`,
    href: `/leads/${item.leadId}`,
    isCompleted: item.isCompleted,
  }));

  const leaderboardItems = metrics.leaderboard.map((row) => ({
    uid: row.uid,
    name: row.name,
    subtitle: `${row.quotaPct !== null ? `${row.quotaPct}% of quota · ` : ''}${row.signedCount} signed`,
    rightValue: formatCurrency(row.wonMrr),
    isCurrent: row.isCurrentAm,
  }));

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {isAdminViewer && (
          <AdminMimicBanner
            roleLabel="Account Manager"
            effectiveName={effectiveName}
            selectedUid={selectedAmUid}
            onSelectUid={setSelectedAmUid}
            options={amSelectOptions}
            emptyPlaceholder="No Account Managers found"
          />
        )}

        <OverviewHeader
          greetingName={greetingName}
          subtitle={
            <>
              Account Manager Overview · {effectiveName} · {sydneyDateLabel} ·{' '}
              <span className="font-semibold text-[#1A3D33] tabular-nums">
                {metrics.todayItems.length}
              </span>{' '}
              scheduled today
            </>
          }
          actions={
            <>
              <Button
                asChild
                variant="outline"
                className="bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100 shadow-sm"
              >
                <Link href="/account-manager/escalations">CS Escalations</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/account-manager/reports">AM Reports</Link>
              </Button>
              <Button asChild className="bg-[#1A3D33] text-white hover:bg-[#2A4E43] shadow-sm">
                <Link href="/account-manager/pipeline">
                  Open Pipeline
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            </>
          }
        />

        {/* 4-KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Account Manager KPIs">
          <OverviewKpiCard
            label="Won This Month"
            value={
              <>
                {formatCurrency(metrics.kpis.wonThisMonthMrr)}{' '}
                <span className="text-xs font-medium text-[#2A4E43]">MRR</span>
              </>
            }
            badge={
              metrics.kpis.wonDeltaPct !== null ? (
                <Badge
                  variant="secondary"
                  className={cn(
                    'text-[11px] font-semibold tabular-nums',
                    metrics.kpis.wonDeltaPct >= 0
                      ? 'bg-[#095C7B]/10 text-[#095C7B]'
                      : 'bg-[#D32F2F]/10 text-[#D32F2F]'
                  )}
                >
                  {metrics.kpis.wonDeltaPct >= 0 ? '+' : ''}
                  {metrics.kpis.wonDeltaPct}% vs last mo
                </Badge>
              ) : null
            }
            progressPct={metrics.kpis.targetPct}
            footer={
              <>
                {metrics.kpis.targetMrr && metrics.kpis.targetPct !== null
                  ? `${metrics.kpis.targetPct}% of ${formatCurrency(metrics.kpis.targetMrr)} target · `
                  : ''}
                {metrics.kpis.wonThisMonthCount} signed this month
              </>
            }
          />

          <OverviewKpiCard
            label="Open Pipeline"
            value={
              <>
                {formatCurrency(metrics.kpis.openPipelineMrr)}{' '}
                <span className="text-xs font-medium text-[#2A4E43]">MRR</span>
              </>
            }
            footer={`${metrics.kpis.openPipelineCount} active lead${metrics.kpis.openPipelineCount === 1 ? '' : 's'} in 4 pipeline stages`}
          />

          <OverviewKpiCard
            label="Weighted Forecast"
            valueTone="amber"
            value={
              <>
                {formatCurrency(metrics.kpis.weightedForecastMrr)}{' '}
                <span className="text-xs font-medium text-[#2A4E43]">MRR</span>
              </>
            }
            footer="Weighted by stage win probability"
          />

          <OverviewKpiCard
            label="Win Rate"
            value={metrics.kpis.winRatePct !== null ? `${metrics.kpis.winRatePct}%` : '—'}
            footer={
              metrics.kpis.closedTotalCount > 0
                ? `${metrics.kpis.closedWonCount} Signed of ${metrics.kpis.closedTotalCount} closed this month`
                : 'No closed leads recorded this month'
            }
          />
        </section>

        {/* 12-Column Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Row 1 Left: Revenue Won (12 months) */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-8')}>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#095C7B]" />
                  Revenue Won (MRR)
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Trailing 12 months signed MRR{metrics.kpis.targetMrr ? ' against monthly target' : ''}
                </CardDescription>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#2A4E43]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#095C7B]" />
                  Signed MRR
                </span>
                {metrics.kpis.targetMrr && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-4 border-t-2 border-dashed border-[#A8763A]" />
                    Target {formatCurrency(metrics.kpis.targetMrr)}
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-2">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.revenueSeries} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1A3D33" strokeOpacity={0.08} />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: '#2A4E43', fontSize: 11 }}
                    />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={52}
                      tick={{ fill: '#2A4E43', fontSize: 11 }}
                      tickFormatter={(val: number) => (val >= 1000 ? `$${Math.round(val / 1000)}k` : `$${val}`)}
                    />
                    <Tooltip
                      cursor={{ fill: '#d0dfcd', opacity: 0.3 }}
                      formatter={(value: number) => [formatCurrency(value), 'Signed MRR']}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(26,61,51,0.12)',
                        boxShadow: '0 10px 25px -10px rgba(26,61,51,0.2)',
                        fontSize: '12px',
                      }}
                    />
                    {metrics.kpis.targetMrr && (
                      <ReferenceLine
                        y={metrics.kpis.targetMrr}
                        stroke="#A8763A"
                        strokeDasharray="4 4"
                        strokeWidth={2}
                      />
                    )}
                    <Bar dataKey="mrr" radius={[6, 6, 0, 0]} maxBarSize={36}>
                      {metrics.revenueSeries.map((entry) => (
                        <Cell
                          key={entry.monthKey}
                          fill={entry.isCurrent ? '#1A3D33' : '#095C7B'}
                          fillOpacity={entry.isCurrent ? 1 : 0.85}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <OverviewProgressCard
            title="Pipeline by Stage"
            description="Active MRR across your stages"
            actionHref="/account-manager/pipeline"
            actionLabel="Pipeline"
            items={stageItems}
          />

          <OverviewTodayCard
            items={todayItems}
            actionHref="/account-manager/pipeline"
            actionLabel="Pipeline"
            emptyText="All clear for today. Check your pipeline for upcoming follow-ups."
            togglingTaskIds={togglingTaskIds}
            onToggleTask={handleToggleTask}
          />

          <OverviewLeaderboardCard
            title="Team Leaderboard"
            description="Signed MRR this month"
            actionHref="/account-manager/reports"
            items={leaderboardItems}
            isAdminViewer={isAdminViewer}
            emptyText="No Account Manager activity recorded this month."
          />

          {/* Row 3 Full Width: Closing Soon */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-12')}>
            <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#A8763A]" />
                  Closing Soon
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Trials ending &amp; late-stage quotes due within 21 days
                </CardDescription>
              </div>
              <span className="text-xs font-medium text-[#2A4E43] tabular-nums">
                {metrics.closingSoon.length} upcoming
              </span>
            </CardHeader>
            <CardContent>
              {metrics.closingSoon.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#2A4E43]">
                  No trials or quotes closing in the next 21 days.
                </div>
              ) : (
                <div className="divide-y divide-[#1A3D33]/10">
                  {metrics.closingSoon.map((item) => (
                    <Link
                      key={item.leadId}
                      href={`/leads/${item.leadId}`}
                      className="group py-3 px-2.5 rounded-xl flex flex-wrap items-center justify-between gap-3 hover:bg-[#d0dfcd]/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]"
                    >
                      <div className="min-w-[200px]">
                        <div className="text-sm font-semibold text-[#1A3D33] group-hover:text-[#095C7B] transition-colors">
                          {item.companyName}
                        </div>
                        <div className="text-xs text-[#2A4E43]">Franchisee: {item.franchisee}</div>
                      </div>
                      <Badge
                        variant="secondary"
                        className={cn(
                          'text-xs font-semibold',
                          item.status.startsWith('Trialing')
                            ? 'bg-[#A8763A]/15 text-[#A8763A]'
                            : 'bg-[#095C7B]/15 text-[#095C7B]'
                        )}
                      >
                        {item.status}
                      </Badge>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-bold tabular-nums text-[#1A3D33]">
                            {formatCurrency(item.mrr)}/mo
                          </div>
                          <div className="text-xs text-[#2A4E43]">{item.targetDateLabel}</div>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[#2A4E43]/40 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
