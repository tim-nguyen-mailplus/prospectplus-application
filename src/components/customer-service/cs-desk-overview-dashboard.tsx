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
import { AlertCircle, ArrowRight, ChevronRight, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';

import { firestore } from '@/lib/firebase';
import { useAuth } from '@/hooks/use-auth';
import { getAllAppointments, updateTaskCompletion } from '@/services/firebase';
import type { Appointment, Lead, UserProfile } from '@/lib/types';
import {
  computeCsDeskOverviewMetrics,
  isCustomerServiceUser,
} from '@/lib/customer-service/cs-desk-overview-metrics';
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

function getUserDisplayName(user: UserProfile | null | undefined): string {
  if (!user) return 'Service Desk';
  return (
    user.displayName ||
    user.name ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    user.email ||
    'Service Desk'
  );
}

function getFirstName(user: UserProfile | null | undefined): string {
  if (!user) return 'there';
  if (user.firstName?.trim()) return user.firstName.trim();
  return getUserDisplayName(user).split(/\s+/)[0] || 'there';
}

export default function CsDeskOverviewDashboard() {
  const { userProfile, loading: authLoading, isSuperAdmin, isRealAdmin } = useAuth();

  const [tickets, setTickets] = useState<Array<Record<string, any>>>([]);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [appointments, setAppointments] = useState<Array<Appointment & { leadId?: string; leadName?: string }>>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [selectedUserUid, setSelectedUserUid] = useState<string>('');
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
        const [usersSnap, ticketsSnap, leadsSnap, apptsData] = await Promise.all([
          getDocs(collection(firestore, 'users')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'tickets')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(firestore, 'leads')).catch(() => ({ docs: [] as any[] })),
          getAllAppointments().catch(() => []),
        ]);

        if (cancelled) return;

        setUsers(
          usersSnap.docs.map((d) => ({
            uid: d.id,
            ...(d.data() as Omit<UserProfile, 'uid'>),
          }))
        );
        setTickets(ticketsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLeads(
          leadsSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Lead, 'id'>),
          }))
        );
        setAppointments(apptsData);
      } catch (err) {
        console.error('Failed to load Service Desk overview data:', err);
        if (!cancelled) {
          toast.error('Failed to load Service Desk overview data.');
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

  const csDeskUsers = useMemo(() => {
    return users
      .filter((u) => !u.disabled && isCustomerServiceUser(u))
      .sort((a, b) =>
        getUserDisplayName(a).localeCompare(getUserDisplayName(b), undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [users]);

  const userSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return csDeskUsers.map((u) => ({
      value: u.uid,
      label: getUserDisplayName(u),
      sublabel: u.email,
    }));
  }, [csDeskUsers]);

  useEffect(() => {
    if (!isAdminViewer || selectedUserUid || csDeskUsers.length === 0) return;
    if (userProfile && isCustomerServiceUser(userProfile)) {
      setSelectedUserUid(userProfile.uid);
    } else {
      setSelectedUserUid(csDeskUsers[0].uid);
    }
  }, [isAdminViewer, selectedUserUid, csDeskUsers, userProfile]);

  const effectiveUser = useMemo<UserProfile | null>(() => {
    if (!userProfile) return null;
    if (isAdminViewer && selectedUserUid) {
      return csDeskUsers.find((u) => u.uid === selectedUserUid) || userProfile;
    }
    return userProfile;
  }, [isAdminViewer, selectedUserUid, csDeskUsers, userProfile]);

  const metrics = useMemo(() => {
    return computeCsDeskOverviewMetrics({
      tickets,
      leads,
      appointments,
      users,
      targetUser: effectiveUser,
    });
  }, [tickets, leads, appointments, users, effectiveUser]);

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

  const effectiveName = getUserDisplayName(effectiveUser);
  const greetingName = getFirstName(effectiveUser);

  const statusItems = metrics.statusRows.map((row) => ({
    key: row.label,
    label: row.label,
    rightValue: String(row.count),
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
    subtitle: `${item.timeLabel} · ${item.kind === 'appointment'
        ? item.title
        : item.kind === 'ticket-followup'
          ? 'Ticket follow-up due today'
          : 'Task due today'
      }`,
    href: item.kind === 'ticket-followup' ? '/admin/tickets' : `/leads/${item.leadId}`,
    isCompleted: item.isCompleted,
  }));

  const leaderboardItems = metrics.leaderboard.map((row) => ({
    uid: row.uid,
    name: row.name,
    subtitle: `${row.openCount} currently open`,
    rightValue: `${row.resolvedCount} resolved`,
    isCurrent: row.isCurrentRep,
  }));

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-[#1A3D33]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {isAdminViewer && (
          <AdminMimicBanner
            roleLabel="Service Desk Rep"
            effectiveName={effectiveName}
            selectedUid={selectedUserUid}
            onSelectUid={setSelectedUserUid}
            options={userSelectOptions}
            emptyPlaceholder="No Service Desk users found"
          />
        )}

        <OverviewHeader
          greetingName={greetingName}
          subtitle={
            <>
              Service Desk Overview · {effectiveName} · {sydneyDateLabel} ·{' '}
              <span className="font-semibold text-[#1A3D33] tabular-nums">
                {metrics.kpis.myOpenTicketsCount}
              </span>{' '}
              open ticket{metrics.kpis.myOpenTicketsCount === 1 ? '' : 's'} ·{' '}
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
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/admin/tickets/reporting">Ticket Reporting</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="bg-white border-[#1A3D33]/15 text-[#1A3D33] hover:bg-white/90 shadow-sm"
              >
                <Link href="/admin/tickets/create">Create Ticket</Link>
              </Button>
              <Button asChild className="bg-[#1A3D33] text-white hover:bg-[#2A4E43] shadow-sm">
                <Link href="/admin/tickets">
                  All Tickets
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            </>
          }
        />

        {/* 4-KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Service Desk KPIs">
          <OverviewKpiCard
            label="My Open Tickets"
            value={metrics.kpis.myOpenTicketsCount}
            badge={
              metrics.kpis.myUrgentOrHighCount > 0 ? (
                <Badge className="bg-[#D32F2F] text-white text-[11px] font-semibold">
                  {metrics.kpis.myUrgentOrHighCount} Urgent/High
                </Badge>
              ) : null
            }
            footer="Active tickets assigned to you"
          />

          <OverviewKpiCard
            label="Unassigned / New Queue"
            valueTone="amber"
            value={metrics.kpis.unassignedOrNewCount}
            footer="Tickets awaiting triage or assignment"
          />

          <OverviewKpiCard
            label="Follow-Ups Due Today"
            valueTone="teal"
            value={metrics.kpis.followUpsDueTodayCount}
            footer="Assigned tickets due for follow-up today"
          />

          <OverviewKpiCard
            label="Resolved This Month"
            value={metrics.kpis.resolvedThisMonthCount}
            badge={
              metrics.kpis.resolutionRatePct !== null ? (
                <Badge variant="secondary" className="bg-[#095C7B]/10 text-[#095C7B] text-[11px] font-semibold">
                  {metrics.kpis.resolutionRatePct}% rate
                </Badge>
              ) : null
            }
            footer="Tickets closed or resolved this month"
          />
        </section>

        {/* 12-Column Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Row 1 Left: Ticket Volume vs Resolved (14 days) */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-8')}>
            <CardHeader className="pb-2 flex flex-row flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#095C7B]" />
                  Ticket Volume vs. Resolved
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Trailing 14 days created vs. resolved Service Desk tickets
                </CardDescription>
              </div>
              <div className="flex items-center gap-4 text-xs text-[#2A4E43]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#A8763A]" />
                  Created
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#095C7B]" />
                  Resolved
                </span>
              </div>
            </CardHeader>
            <CardContent className="pt-2">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.volumeSeries} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#1A3D33" strokeOpacity={0.08} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: '#2A4E43', fontSize: 11 }} />
                    <YAxis tickLine={false} axisLine={false} width={36} allowDecimals={false} tick={{ fill: '#2A4E43', fontSize: 11 }} />
                    <Tooltip
                      cursor={{ fill: '#d0dfcd', opacity: 0.3 }}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid rgba(26,61,51,0.12)',
                        boxShadow: '0 10px 25px -10px rgba(26,61,51,0.2)',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="created" name="Created" fill="#A8763A" radius={[4, 4, 0, 0]} maxBarSize={18} />
                    <Bar dataKey="resolved" name="Resolved" fill="#095C7B" radius={[4, 4, 0, 0]} maxBarSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <OverviewProgressCard
            title="Tickets by Status"
            description="Service Desk queue distribution"
            actionHref="/admin/tickets"
            actionLabel="All Tickets"
            items={statusItems}
          />

          <OverviewTodayCard
            items={todayItems}
            actionHref="/admin/tickets"
            actionLabel="Tickets"
            emptyText="All clear for today. Check the unassigned queue for new tickets."
            togglingTaskIds={togglingTaskIds}
            onToggleTask={handleToggleTask}
          />

          <OverviewLeaderboardCard
            title="Service Desk Leaderboard"
            description="Tickets resolved this month"
            actionHref="/admin/tickets/reporting"
            items={leaderboardItems}
            isAdminViewer={isAdminViewer}
            emptyText="No ticket resolutions recorded this month."
          />

          {/* Row 3 Full Width: Priority & Follow-Up Queue */}
          <Card className={cn(OVERVIEW_CARD_CLASS, 'lg:col-span-12')}>
            <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="text-lg font-medium text-[#1A3D33] flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-[#D32F2F]" />
                  Priority &amp; Follow-Up Queue
                </CardTitle>
                <CardDescription className="text-xs text-[#2A4E43] mt-0.5">
                  Your Urgent / High priority tickets and follow-ups due today
                </CardDescription>
              </div>
              <Link
                href="/admin/tickets"
                className="text-xs font-semibold text-[#095C7B] hover:text-[#07475f] hover:underline whitespace-nowrap"
              >
                Open Service Desk →
              </Link>
            </CardHeader>
            <CardContent>
              {metrics.priorityQueue.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#2A4E43]">
                  No urgent tickets or follow-ups due today.
                </div>
              ) : (
                <div className="divide-y divide-[#1A3D33]/10">
                  {metrics.priorityQueue.map((item) => (
                    <Link
                      key={item.id}
                      href="/admin/tickets"
                      className="group py-3 px-2.5 rounded-xl flex flex-wrap items-center justify-between gap-3 hover:bg-[#d0dfcd]/25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095C7B]"
                    >
                      <div className="min-w-[220px]">
                        <div className="text-sm font-semibold text-[#1A3D33] group-hover:text-[#095C7B] transition-colors">
                          {item.companyName}
                        </div>
                        <div className="text-xs text-[#2A4E43]">Tracking: {item.trackingIdentifier}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge
                          className={cn(
                            'text-xs font-semibold',
                            item.priority === 'Urgent'
                              ? 'bg-[#D32F2F] text-white'
                              : item.priority === 'High'
                                ? 'bg-[#A8763A] text-white'
                                : 'bg-[#095C7B]/15 text-[#095C7B]'
                          )}
                        >
                          {item.priority}
                        </Badge>
                        <Badge variant="outline" className="text-xs">
                          {item.status}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-xs font-semibold text-[#1A3D33]">{item.followUpLabel}</div>
                          <div className="text-[11px] text-[#2A4E43]">Follow-up</div>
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
