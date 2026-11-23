'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { collection, getDocs } from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, BellRing, CheckCircle2, ChevronRight, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { usePermissions } from '@/hooks/use-permissions';
import { getAllAppointments, updateTaskCompletion } from '@/services/firebase';
import type { Appointment, Lead, UserProfile } from '@/lib/types';
import {
  formatCurrency,
  formatCurrencyRounded,
  type DebtAccount,
  type DebtAssignedUser,
} from '@/lib/debt-management-types';
import type {
  DebtCollectorSummary,
  DebtPaidInvoiceItem,
} from '@/app/api/debt-management/overview/route';
import {
  computeDebtOverviewMetrics,
  isDebtManagementUser,
} from '@/lib/debt-management/debt-overview-metrics';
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
import { canManageDebtAllocations } from '@/lib/lead-permissions';
import { cn } from '@/lib/utils';

function getFirstName(user: Partial<UserProfile> | null | undefined): string {
  if (!user) return 'there';
  if (user.firstName?.trim()) return user.firstName.trim();
  const display =
    user.displayName ||
    user.name ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.email ||
    '';
  return display.split(/\s+/)[0] || 'there';
}

export default function DebtOverviewDashboard() {
  const { user, userProfile, loading: authLoading, isSuperAdmin, isRealAdmin } = useAuth();
  const { canView } = usePermissions();

  const [accounts, setAccounts] = useState<DebtAccount[]>([]);
  const [paidInvoices, setPaidInvoices] = useState<DebtPaidInvoiceItem[]>([]);
  const [collectorSummaries, setCollectorSummaries] = useState<DebtCollectorSummary[]>([]);
  const [teamMembers, setTeamMembers] = useState<DebtAssignedUser[]>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [appointments, setAppointments] = useState<
    Array<Appointment & { leadId?: string; leadName?: string }>
  >([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedUserUid, setSelectedUserUid] = useState<string>('');
  const [togglingTaskIds, setTogglingTaskIds] = useState<Set<string>>(new Set());

  const isManagerViewer = useMemo(
    () =>
      Boolean(isSuperAdmin || isRealAdmin) ||
      canManageDebtAllocations(userProfile, Boolean(isSuperAdmin), user?.uid),
    [isSuperAdmin, isRealAdmin, userProfile, user?.uid]
  );

  const effectiveTargetUid = useMemo(() => {
    if (isManagerViewer && selectedUserUid) return selectedUserUid;
    return userProfile?.uid || user?.uid || '';
  }, [isManagerViewer, selectedUserUid, userProfile?.uid, user?.uid]);

  const effectiveUser = useMemo<Partial<UserProfile> | null>(() => {
    if (isManagerViewer && selectedUserUid) {
      const matchedUser = users.find((u) => u.uid === selectedUserUid);
      if (matchedUser) return matchedUser;
      const matchedMember = teamMembers.find((m) => m.uid === selectedUserUid);
      if (matchedMember) {
        return {
          uid: matchedMember.uid,
          displayName: matchedMember.name,
          email: matchedMember.email,
        };
      }
    }
    return userProfile || (user ? { uid: user.uid, email: user.email || '' } : null);
  }, [isManagerViewer, selectedUserUid, users, teamMembers, userProfile, user]);

  const loadOverview = useCallback(
    async (forceRefresh = false) => {
      if (!user && !userProfile) return;
      if (forceRefresh) {
        setRefreshing(true);
      } else {
        setLoadingData(true);
      }

      try {
        const params = new URLSearchParams();
        if (isManagerViewer && selectedUserUid) {
          params.set('targetUid', selectedUserUid);
        }
        if (forceRefresh) {
          params.set('refresh', '1');
        }

        const headers: Record<string, string> = {};
        const uid = userProfile?.uid || user?.uid;
        const role = String(userProfile?.activeRole || userProfile?.role || '');
        const email = String(userProfile?.email || user?.email || '');
        if (uid) headers['x-user-uid'] = uid;
        if (role) headers['x-user-role'] = role;
        if (email) headers['x-user-email'] = email;

        const [overviewRes, leadsSnap, apptsData, usersSnap] = await Promise.all([
          fetch(`/api/debt-management/overview?${params.toString()}`, { headers }).then((r) =>
            r.json()
          ),
          getDocs(collection(firestore, 'leads')).catch(() => ({ docs: [] as any[] })),
          getAllAppointments().catch(() => []),
          getDocs(collection(firestore, 'users')).catch(() => ({ docs: [] as any[] })),
        ]);

        if (overviewRes?.success) {
          setAccounts(Array.isArray(overviewRes.assignedAccounts) ? overviewRes.assignedAccounts : []);
          setPaidInvoices(Array.isArray(overviewRes.paidInvoices) ? overviewRes.paidInvoices : []);
          setCollectorSummaries(
            Array.isArray(overviewRes.collectorSummaries) ? overviewRes.collectorSummaries : []
          );
          setTeamMembers(Array.isArray(overviewRes.teamMembers) ? overviewRes.teamMembers : []);
        } else {
          toast.error(overviewRes?.error || 'Failed to load Debt Management Overview');
        }

        setLeads(
          leadsSnap.docs.map((d: any) => ({
            id: d.id,
            ...(d.data() as Omit<Lead, 'id'>),
          }))
        );
        setAppointments(apptsData);
        setUsers(
          usersSnap.docs.map((d: any) => ({
            uid: d.id,
            ...(d.data() as Omit<UserProfile, 'uid'>),
          }))
        );
      } catch (err) {
        console.error('[DebtOverviewDashboard] Failed to load overview:', err);
        toast.error('Failed to load Debt Management Overview');
      } finally {
        setLoadingData(false);
        setRefreshing(false);
      }
    },
    [user, userProfile, isManagerViewer, selectedUserUid]
  );

  useEffect(() => {
    if (!authLoading && (user || userProfile)) {
      loadOverview(false);
    }
  }, [authLoading, user, userProfile, loadOverview]);

  const collectorOptions = useMemo<SearchableSelectOption[]>(() => {
    const debtUsers = users.filter((u) => isDebtManagementUser(u));
    const sourceList =
      debtUsers.length > 0
        ? debtUsers.map((u) => ({
          value: u.uid,
          label:
            u.displayName ||
            u.name ||
            [u.firstName, u.lastName].filter(Boolean).join(' ') ||
            u.email ||
            u.uid,
        }))
        : teamMembers.map((m) => ({ value: m.uid, label: m.name }));

    return sourceList.sort((a, b) => a.label.localeCompare(b.label));
  }, [users, teamMembers]);

  const metrics = useMemo(
    () =>
      computeDebtOverviewMetrics({
        accounts,
        paidInvoices,
        collectorSummaries,
        leads,
        appointments,
        targetUser: effectiveUser,
      }),
    [accounts, paidInvoices, collectorSummaries, leads, appointments, effectiveUser]
  );

  const handleToggleTask = async (
    leadId: string | undefined,
    taskId: string | undefined,
    nextCompleted: boolean
  ) => {
    if (!leadId || !taskId) return;
    setTogglingTaskIds((prev) => new Set(prev).add(taskId));
    try {
      await updateTaskCompletion(leadId, taskId, nextCompleted);
      setLeads((prev) =>
        prev.map((l) =>
          l.id !== leadId
            ? l
            : {
              ...l,
              tasks: (l.tasks || []).map((t) =>
                t.id === taskId ? { ...t, isCompleted: nextCompleted } : t
              ),
            }
        )
      );
      toast.success(nextCompleted ? 'Task marked complete' : 'Task reopened');
    } catch (err) {
      console.error('[DebtOverviewDashboard] Failed to toggle task:', err);
      toast.error('Could not update task');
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

  const sydneyDateLabel = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date());

  const firstName = getFirstName(effectiveUser);
  const effectiveName =
    effectiveUser?.displayName ||
    effectiveUser?.name ||
    [effectiveUser?.firstName, effectiveUser?.lastName].filter(Boolean).join(' ') ||
    effectiveUser?.email ||
    'Collector';

  const canSeeDebtReport = canView('debtReporting');

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {isManagerViewer && (
          <AdminMimicBanner
            roleLabel="Collector"
            effectiveName={effectiveName}
            selectedUid={effectiveTargetUid}
            onSelectUid={setSelectedUserUid}
            options={collectorOptions}
            emptyPlaceholder="No collectors found"
          />
        )}

        <OverviewHeader
          greetingName={firstName}
          subtitle={
            <>
              Debt Management Overview · {sydneyDateLabel} ·{' '}
              <strong className="font-semibold text-[#1A3D33]">
                {metrics.kpis.assignedAccountsCount}
              </strong>{' '}
              assigned accounts ·{' '}
              <strong className="font-semibold text-[#095C7B]">
                {metrics.kpis.paidInvoicesCount}
              </strong>{' '}
              paid recently ·{' '}
              <strong className="font-semibold text-[#1A3D33]">
                {metrics.todayItems.filter((i) => !i.isCompleted).length}
              </strong>{' '}
              due today
            </>
          }
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => loadOverview(true)}
                disabled={refreshing}
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/80"
              >
                <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', refreshing && 'animate-spin')} />
                Refresh
              </Button>
              {canSeeDebtReport && (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/80"
                >
                  <Link href="/admin/debt-reporting">Debt Report</Link>
                </Button>
              )}
              <Button
                asChild
                variant="outline"
                size="sm"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/80"
              >
                <Link href="/admin/accounts-enquiries">Accounts Enquiries</Link>
              </Button>
              <Button
                asChild
                size="sm"
                className="bg-[#1A3D33] text-white hover:bg-[#132e26]"
              >
                <Link href="/admin/debt-management">
                  Open Collections
                  <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                </Link>
              </Button>
            </>
          }
        />

        {metrics.contactReviews.totalNeedingReview > 0 && (
          <div className="rounded-2xl bg-white border border-amber-300/80 px-5 py-3.5 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <div className="text-xs sm:text-sm text-[#1A3D33]">
                <span className="font-semibold">
                  {metrics.contactReviews.totalNeedingReview} assigned account
                  {metrics.contactReviews.totalNeedingReview === 1 ? '' : 's'} need
                  {metrics.contactReviews.totalNeedingReview === 1 ? 's' : ''} contact verification
                </span>
                <span className="text-[#2A4E43] ml-1.5">
                  ({metrics.contactReviews.needsUpdateCount} flagged outdated ·{' '}
                  {metrics.contactReviews.dueReviewCount} due for 30-day review)
                </span>
              </div>
            </div>
            <Button
              asChild
              size="sm"
              className="bg-[#095C7B] hover:bg-[#074760] text-white h-8 text-xs font-semibold"
            >
              <Link href="/admin/debt-management?tab=contact_review">
                Review Contacts
                <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
              </Link>
            </Button>
          </div>
        )}

        {/* 4-KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <OverviewKpiCard
            label="My Assigned Overdue"
            value={formatCurrencyRounded(metrics.kpis.assignedOverdueAmount)}
            badge={
              <Badge className="bg-[#095C7B]/10 text-[#095C7B] hover:bg-[#095C7B]/10 font-semibold text-[11px]">
                {metrics.kpis.assignedAccountsCount} accounts
              </Badge>
            }
            footer={`Across ${metrics.kpis.assignedInvoicesCount} overdue invoices`}
            valueTone="ink"
          />

          <OverviewKpiCard
            label="Callbacks & Promises Due"
            value={metrics.kpis.callbacksAndPromisesDueCount}
            badge={
              metrics.kpis.brokenPromisesCount > 0 ? (
                <Badge className="bg-[#D32F2F]/10 text-[#D32F2F] hover:bg-[#D32F2F]/10 font-semibold text-[11px]">
                  {metrics.kpis.brokenPromisesCount} broken
                </Badge>
              ) : (
                <Badge className="bg-[#1A3D33]/10 text-[#1A3D33] hover:bg-[#1A3D33]/10 font-semibold text-[11px]">
                  On track
                </Badge>
              )
            }
            footer={`${metrics.kpis.callbacksDueTodayCount} callbacks · ${metrics.kpis.promisesDueTodayCount} promises due today`}
            valueTone={metrics.kpis.brokenPromisesCount > 0 ? 'amber' : 'ink'}
          />

          <OverviewKpiCard
            label="Critical (60+ Days)"
            value={formatCurrencyRounded(metrics.kpis.critical60PlusAmount)}
            badge={
              <Badge
                className={cn(
                  'font-semibold text-[11px]',
                  metrics.kpis.critical60PlusAccountsCount > 0
                    ? 'bg-[#D32F2F]/10 text-[#D32F2F] hover:bg-[#D32F2F]/10'
                    : 'bg-[#1A3D33]/10 text-[#1A3D33] hover:bg-[#1A3D33]/10'
                )}
              >
                {metrics.kpis.critical60PlusAccountsCount} accounts
              </Badge>
            }
            footer={`${metrics.kpis.critical60PlusSharePct}% of assigned overdue balance`}
            valueTone={metrics.kpis.critical60PlusAmount > 0 ? 'danger' : 'ink'}
          />

          <OverviewKpiCard
            label="Assigned Invoices Paid"
            value={`${metrics.kpis.paidInvoicesCount} paid`}
            badge={
              <Badge className="bg-[#095C7B]/10 text-[#095C7B] hover:bg-[#095C7B]/10 font-semibold text-[11px]">
                Last 30d
              </Badge>
            }
            footer={`${formatCurrencyRounded(metrics.kpis.paidInvoicesAmount)} collected on assigned/watched`}
            valueTone="teal"
          />
        </section>

        {/* 12-Column Bento Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Row 1 Left: Assigned Aging & Exposure */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-8')}>
            <CardHeader className="pb-2 flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33]">
                  Assigned Aging & Exposure
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Overdue balance across aging buckets for your assigned accounts
                </CardDescription>
              </div>
              <Link
                href="/admin/debt-management"
                className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap"
              >
                Open Queue →
              </Link>
            </CardHeader>
            <CardContent className="pt-2">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={metrics.agingSeries}
                    margin={{ top: 12, right: 12, left: 0, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(26,61,51,0.1)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#2A4E43' }}
                      axisLine={{ stroke: 'rgba(26,61,51,0.15)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#2A4E43' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `$${Math.round(Number(v) / 1000)}k`}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(208,223,205,0.28)' }}
                      formatter={(value: any, _name: any, props: any) => [
                        `${formatCurrencyRounded(value)} (${props?.payload?.accountsCount ?? 0} accounts)`,
                        'Overdue',
                      ]}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(26,61,51,0.15)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="amount" radius={[8, 8, 0, 0]} maxBarSize={64}>
                      {metrics.agingSeries.map((entry) => (
                        <Cell key={entry.bucket} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Row 1 Right: Workload by Status */}
          <OverviewProgressCard
            title="Workload by Status"
            description="Your assigned accounts by collection stage"
            actionHref="/admin/debt-management"
            actionLabel="View All"
            items={metrics.statusRows}
          />

          {/* Row 2 Left: Today */}
          <OverviewTodayCard
            items={metrics.todayItems}
            actionHref="/admin/debt-management"
            actionLabel="Collections Queue"
            emptyText="No tasks, appointments, or callbacks scheduled for today."
            togglingTaskIds={togglingTaskIds}
            onToggleTask={handleToggleTask}
          />

          {/* Row 2 Right: Collector Workload / Leaderboard */}
          <OverviewLeaderboardCard
            title={isManagerViewer ? 'Collector Workload' : 'My Collection Summary'}
            description={
              isManagerViewer
                ? 'Assigned accounts & recent paid invoices by collector'
                : 'Your assigned workload & recent paid invoices'
            }
            actionHref={canSeeDebtReport ? '/admin/debt-reporting' : '/admin/debt-management'}
            items={metrics.leaderboard}
            isAdminViewer={isManagerViewer && Boolean(selectedUserUid)}
            emptyText="No assigned collection activity recorded yet."
          />

          {/* Row 3 Full Width: Assigned Invoices Changed to Paid */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-12')}>
            <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <CardTitle className="text-lg font-medium text-[#1A3D33]">
                    Assigned Invoices Changed to Paid
                  </CardTitle>
                  <Badge className="bg-[#095C7B]/10 text-[#095C7B] hover:bg-[#095C7B]/10 text-[11px] font-semibold">
                    Last 30 Days
                  </Badge>
                </div>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Invoices on your assigned accounts or watched invoices that have been marked Paid
                </CardDescription>
              </div>
              <Link
                href="/admin/debt-management"
                className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap"
              >
                Open Debt Management →
              </Link>
            </CardHeader>
            <CardContent>
              {metrics.recentPaidInvoices.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#2A4E43]">
                  <CheckCircle2 className="h-8 w-8 mx-auto mb-2.5 text-[#095C7B]/45" />
                  <p className="max-w-md mx-auto leading-relaxed">
                    No assigned or watched invoices have been marked Paid in the last 30 days.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#1A3D33]/10">
                  {metrics.recentPaidInvoices.slice(0, 12).map((inv) => (
                    <li
                      key={`${inv.companyId}-${inv.id}`}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-8 h-8 rounded-full bg-[#095C7B]/10 text-[#095C7B] flex items-center justify-center shrink-0">
                          <CheckCircle2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-[#1A3D33]">
                              #{inv.invoiceDocumentID}
                            </span>
                            <span className="text-xs font-semibold text-[#1A3D33] truncate">
                              {inv.companyName}
                            </span>
                            <Badge
                              className={cn(
                                'text-[11px] font-medium',
                                inv.source === 'Watched Invoice'
                                  ? 'bg-[#A8763A]/15 text-[#A8763A] hover:bg-[#A8763A]/15'
                                  : 'bg-[#1A3D33]/10 text-[#1A3D33] hover:bg-[#1A3D33]/10'
                              )}
                            >
                              {inv.source}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-[#2A4E43] mt-0.5">
                            Marked Paid · {inv.paidDate}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-[#095C7B] tabular-nums">
                          {formatCurrency(inv.amount)}
                        </span>
                        <Link
                          href={`/leads/${inv.companyId}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1A3D33] px-2.5 py-1 rounded-lg border border-[#1A3D33]/15 hover:bg-[#d0dfcd]/30 transition-colors"
                        >
                          View
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
