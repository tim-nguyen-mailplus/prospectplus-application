'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowRight, ChevronRight, ShieldCheck, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';

import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { getAllAppointments, updateTaskCompletion } from '@/services/firebase';
import type { Appointment, Lead, UserProfile } from '@/lib/types';
import {
  computeCsOverviewMetrics,
  isCustomerSuccessUser,
} from '@/lib/customer-success/cs-overview-metrics';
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
  if (!user) return 'Customer Success';
  return (
    user.displayName ||
    user.name ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.email ||
    'Customer Success'
  );
}

function getFirstName(user: UserProfile | null | undefined): string {
  if (!user) return 'there';
  if (user.firstName?.trim()) return user.firstName.trim();
  return getUserDisplayName(user).split(/\s+/)[0] || 'there';
}

export default function CsOverviewDashboard() {
  const { userProfile, loading: authLoading, isSuperAdmin, isRealAdmin } = useAuth();

  const [cancellations, setCancellations] = useState<Array<Record<string, any>>>([]);
  const [csRequests, setCsRequests] = useState<Array<Record<string, any>>>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [companies, setCompanies] = useState<Array<Record<string, any>>>([]);
  const [appointments, setAppointments] = useState<Array<Appointment & { leadId?: string; leadName?: string }>>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [selectedCsUid, setSelectedCsUid] = useState<string>('');
  const [togglingTaskIds, setTogglingTaskIds] = useState<Set<string>>(new Set());

  const activeRoleLower = (userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || '')
    .trim()
    .toLowerCase();

  const isAdminViewer = useMemo(
    () =>
      Boolean(isSuperAdmin || isRealAdmin) ||
      ['admin', 'superadmin', 'super user', 'sales manager'].includes(activeRoleLower),
    [isSuperAdmin, isRealAdmin, activeRoleLower]
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadingData(true);
      try {
        const [usersSnap, cancelSnap, csReqSnap, leadsSnap, compSnap, apptsData] = await Promise.all([
          getDocs(collection(firestore, 'users')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'cancellations')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'cs_requests')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'leads')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'companies')).catch(() => ({ docs: [] as any[] })),
          getAllAppointments().catch(() => []),
        ]);

        if (cancelled) return;

        setUsers(
          usersSnap.docs.map((d) => ({
            uid: d.id,
            ...(d.data() as Omit<UserProfile, 'uid'>),
          }))
        );
        setCancellations(cancelSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setCsRequests(csReqSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLeads(
          leadsSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Lead, 'id'>),
          }))
        );
        setCompanies(compSnap.docs.map((d: any) => ({ id: d.id, ...d.data() })));
        setAppointments(apptsData);
      } catch (err) {
        console.error('Failed to load CS overview data:', err);
        if (!cancelled) {
          toast.error('Failed to load Customer Success overview data.');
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

  const csUsers = useMemo(() => {
    return users
      .filter((u) => !u.disabled && isCustomerSuccessUser(u))
      .sort((a, b) =>
        getUserDisplayName(a).localeCompare(getUserDisplayName(b), undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [users]);

  const csSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return csUsers.map((u) => ({
      value: u.uid,
      label: getUserDisplayName(u),
      sublabel: u.email,
    }));
  }, [csUsers]);

  useEffect(() => {
    if (!isAdminViewer || selectedCsUid || csUsers.length === 0) return;
    if (userProfile && isCustomerSuccessUser(userProfile)) {
      setSelectedCsUid(userProfile.uid);
    } else {
      setSelectedCsUid(csUsers[0].uid);
    }
  }, [isAdminViewer, selectedCsUid, csUsers, userProfile]);

  const effectiveCsUser = useMemo<UserProfile | null>(() => {
    if (!userProfile) return null;
    if (isAdminViewer && selectedCsUid) {
      return csUsers.find((u) => u.uid === selectedCsUid) || userProfile;
    }
    return userProfile;
  }, [isAdminViewer, selectedCsUid, csUsers, userProfile]);

  const metrics = useMemo(() => {
    return computeCsOverviewMetrics({
      cancellations,
      csRequests,
      leads,
      companies,
      appointments,
      users,
      targetCsUser: effectiveCsUser,
    });
  }, [cancellations, csRequests, leads, companies, appointments, users, effectiveCsUser]);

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

  const effectiveName = getUserDisplayName(effectiveCsUser);
  const greetingName = getFirstName(effectiveCsUser);

  const breakdownItems = metrics.breakdownRows.map((row) => ({
    key: row.label,
    label: row.label,
    countLabel: String(row.count),
    rightValue: row.mrr !== null ? formatCurrency(row.mrr) : `${row.count} open`,
    pct: row.pctOfMax,
    href: row.href,
    tone: row.tone,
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
    subtitle: `${row.saveRatePct !== null ? `${row.saveRatePct}% save rate · ` : ''}${row.savedCount} saved`,
    rightValue: formatCurrency(row.savedMrr),
    isCurrent: row.isCurrentRep,
  }));

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {isAdminViewer && (
          <AdminMimicBanner
            roleLabel="CS Rep"
            effectiveName={effectiveName}
            selectedUid={selectedCsUid}
            onSelectUid={setSelectedCsUid}
            options={csSelectOptions}
            emptyPlaceholder="No CS users found"
          />
        )}

        <OverviewHeader
          greetingName={greetingName}
          subtitle={
            <>
              Customer Success Overview · {effectiveName} · {sydneyDateLabel} ·{' '}
              <span
                className={cn(
                  'tabular-nums font-semibold',
                  metrics.kpis.stoppingSoonCount > 0 ? 'text-[#D32F2F]' : 'text-[#1A3D33]'
                )}
              >
                {metrics.kpis.stoppingSoonCount} stopping today/tomorrow
              </span>{' '}
              · {metrics.todayItems.length} scheduled today
            </>
          }
          actions={
            <>
              <Button
                asChild
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/customer-success/churn-risk">Churn-Risk Queue</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/customer-success/requests">CS Requests</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/customer-success/cancellations">Cancellations</Link>
              </Button>
              <Button asChild className="bg-[#1A3D33] text-white hover:bg-[#2A4E43] shadow-sm">
                <Link href="/customer-success/pipeline">
                  Open CS Pipeline
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            </>
          }
        />

        {/* 4-KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Customer Success KPIs">
          <OverviewKpiCard
            label="Pending Cancellations"
            valueTone="amber"
            value={metrics.kpis.pendingCancellationsCount}
            footer={`${formatCurrency(metrics.kpis.pendingCancellationsMrr)} MRR at stake`}
          />

          <OverviewKpiCard
            label="Stopping Today / Tomorrow"
            valueTone="danger"
            value={metrics.kpis.stoppingSoonCount}
            badge={
              metrics.kpis.stoppingTodayCount > 0 ? (
                <Badge className="bg-[#D32F2F] text-white text-[11px] font-semibold">
                  {metrics.kpis.stoppingTodayCount} Today
                </Badge>
              ) : null
            }
            footer={`${metrics.kpis.stoppingTodayCount} today · ${metrics.kpis.stoppingTomorrowCount} tomorrow · ${formatCurrency(metrics.kpis.stoppingSoonMrr)} MRR`}
          />

          <OverviewKpiCard
            label="Saved This Month"
            value={
              <>
                {formatCurrency(metrics.kpis.savedThisMonthMrr)}{' '}
                <span className="text-xs font-medium text-[#2A4E43]">MRR</span>
              </>
            }
            badge={
              metrics.kpis.saveRatePct !== null ? (
                <Badge variant="secondary" className="bg-[#095C7B]/10 text-[#095C7B] text-[11px] font-semibold">
                  {metrics.kpis.saveRatePct}% save rate
                </Badge>
              ) : null
            }
            footer={`${metrics.kpis.savedThisMonthCount} customer${metrics.kpis.savedThisMonthCount === 1 ? '' : 's'} retained this month`}
          />

          <OverviewKpiCard
            label="Open CS Requests"
            valueTone="teal"
            value={metrics.kpis.openCsRequestsCount}
            footer="Pending or in-progress service requests"
          />
        </section>

        {/* 12-Column Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Row 1 Left: Saved vs Churned MRR (12 months) */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-8')}>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#095C7B]" />
                  Saved vs. Churned MRR
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Trailing 12 months retention vs. cancellation MRR
                </CardDescription>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#2A4E43]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#095C7B]" />
                  Saved MRR
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#D32F2F]" />
                  Churned MRR
                </span>
              </div>
            </CardHeader>
            <CardContent className="pt-2">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.retentionSeries} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1A3D33" strokeOpacity={0.08} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#2A4E43', fontSize: 11 }} />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      width={52}
                      tick={{ fill: '#2A4E43', fontSize: 11 }}
                      tickFormatter={(val: number) => (val >= 1000 ? `$${Math.round(val / 1000)}k` : `$${val}`)}
                    />
                    <Tooltip
                      cursor={{ fill: '#d0dfcd', opacity: 0.3 }}
                      formatter={(value: number, name: string) => [
                        formatCurrency(value),
                        name === 'savedMrr' ? 'Saved MRR' : 'Churned MRR',
                      ]}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(26,61,51,0.12)',
                        boxShadow: '0 10px 25px -10px rgba(26,61,51,0.2)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="savedMrr" fill="#095C7B" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="churnedMrr" fill="#D32F2F" radius={[4, 4, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <OverviewProgressCard
            title="Cancellations & Requests"
            description="Current queue & monthly retention"
            actionHref="/customer-success/cancellations"
            actionLabel="Queue"
            items={breakdownItems}
          />

          <OverviewTodayCard
            items={todayItems}
            actionHref="/customer-success/pipeline"
            actionLabel="CS Pipeline"
            emptyText="All clear for today. Check pending cancellations or CS requests."
            togglingTaskIds={togglingTaskIds}
            onToggleTask={handleToggleTask}
          />

          <OverviewLeaderboardCard
            title="Team Save Leaderboard"
            description="MRR retained this month"
            actionHref="/customer-success/cancellation-reporting"
            items={leaderboardItems}
            isAdminViewer={isAdminViewer}
            emptyText="No retention activity recorded this month."
          />

          {/* Row 3 Full Width: Stopping Service Today & Tomorrow */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-12')}>
            <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#D32F2F]" />
                  Stopping Service Today &amp; Tomorrow
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Customers with cancellation effective date today or tomorrow
                </CardDescription>
              </div>
              <Link
                href="/customer-success/cancellations"
                className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap"
              >
                View all cancellations →
              </Link>
            </CardHeader>
            <CardContent>
              {metrics.stoppingServiceSoon.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#2A4E43] flex flex-col items-center gap-2">
                  <ShieldCheck className="h-7 w-7 text-[#095C7B]/60" />
                  No customers have a cancellation effective date today or tomorrow.
                </div>
              ) : (
                <div className="divide-y divide-[#1A3D33]/10">
                  {metrics.stoppingServiceSoon.map((item) => (
                    <Link
                      key={item.id}
                      href={`/leads/${item.leadId}`}
                      className="group py-3 px-2.5 rounded-xl flex flex-wrap items-center justify-between gap-3 hover:bg-[#d0dfcd]/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]"
                    >
                      <div className="min-w-[220px]">
                        <div className="text-sm font-semibold text-[#1A3D33] group-hover:text-[#095C7B] transition-colors">
                          {item.companyName}
                        </div>
                        <div className="text-xs text-[#2A4E43]">
                          Franchisee: {item.franchisee} · Reason: {item.reason}
                        </div>
                      </div>
                      <Badge
                        className={cn(
                          'text-xs font-semibold capitalize',
                          item.isFinishingToday
                            ? 'bg-[#D32F2F] text-white'
                            : 'bg-[#A8763A] text-white'
                        )}
                      >
                        {item.countdownLabel} ({item.stopDateFormatted})
                      </Badge>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-bold tabular-nums text-[#1A3D33]">
                            {formatCurrency(item.mrr)}/mo
                          </div>
                          <div className="text-xs text-[#2A4E43]">MRR at risk</div>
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
