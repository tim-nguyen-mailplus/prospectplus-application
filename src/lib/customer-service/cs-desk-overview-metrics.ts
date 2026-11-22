import { Appointment, Lead, UserProfile } from '@/lib/types';
import { getSydneyDateString } from '@/lib/account-manager/compute-am-priority';
import { parseDateString } from '@/lib/utils';

export const CS_TICKET_CLOSED_STATUSES = new Set<string>([
  'Resolved',
  'Closed',
  'Lost in Transit',
  'Damaged',
]);

export interface CsDeskOverviewKpis {
  myOpenTicketsCount: number;
  myUrgentOrHighCount: number;
  unassignedOrNewCount: number;
  followUpsDueTodayCount: number;
  resolvedThisMonthCount: number;
  resolutionRatePct: number | null;
}

export interface CsDeskVolumeDayPoint {
  dateKey: string;
  label: string;
  created: number;
  resolved: number;
  isToday: boolean;
}

export interface CsDeskStatusRow {
  label: string;
  count: number;
  pctOfMax: number;
  href: string;
  tone: 'amber' | 'danger' | 'teal' | 'ink';
}

export interface CsDeskTodayItem {
  id: string;
  kind: 'task' | 'appointment' | 'ticket-followup';
  leadId?: string;
  ticketId?: string;
  companyName: string;
  title: string;
  timeLabel: string;
  sortMinutes: number;
  isCompleted: boolean;
  taskId?: string;
}

export interface CsDeskLeaderboardRow {
  uid: string;
  name: string;
  resolvedCount: number;
  openCount: number;
  isCurrentRep: boolean;
}

export interface CsDeskPriorityTicketRow {
  id: string;
  trackingIdentifier: string;
  companyName: string;
  priority: string;
  status: string;
  followUpLabel: string;
  isFollowUpDueToday: boolean;
}

export interface CsDeskOverviewMetrics {
  kpis: CsDeskOverviewKpis;
  volumeSeries: CsDeskVolumeDayPoint[];
  statusRows: CsDeskStatusRow[];
  todayItems: CsDeskTodayItem[];
  leaderboard: CsDeskLeaderboardRow[];
  priorityQueue: CsDeskPriorityTicketRow[];
}

function parseToDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (typeof (raw as any)?.toDate === 'function') return (raw as any).toDate();
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw;
  if (typeof raw === 'string') {
    const parsed = parseDateString(raw);
    if (parsed) return parsed;
    const ms = Date.parse(raw);
    return Number.isNaN(ms) ? null : new Date(ms);
  }
  return null;
}

function getDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

function getTimeMinutesAndLabel(date: Date | null, fallbackTime?: string): { minutes: number; label: string } {
  if (fallbackTime && /^\d{1,2}:\d{2}/.test(fallbackTime.trim())) {
    const [h, m] = fallbackTime.trim().split(':').map(Number);
    if (!Number.isNaN(h) && !Number.isNaN(m)) {
      return {
        minutes: h * 60 + m,
        label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
      };
    }
  }
  if (!date) return { minutes: 9999, label: 'Today' };
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date);
  const h = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
  const m = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
  if (h === 0 && m === 0) return { minutes: 9999, label: 'All day' };
  return {
    minutes: h * 60 + m,
    label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
  };
}

function getUserIdentifiers(user: UserProfile | null | undefined): string[] {
  if (!user) return [];
  const raw = [
    user.uid,
    user.displayName,
    user.name,
    [user.firstName, user.lastName].filter(Boolean).join(' '),
    user.email,
  ];
  return Array.from(
    new Set(
      raw
        .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
        .filter(Boolean)
    )
  );
}

export function isCustomerServiceUser(user: UserProfile): boolean {
  const roles = [user.activeRole, user.defaultRole, user.role, ...(user.assignedRoles || [])]
    .filter((r): r is NonNullable<typeof r> => typeof r === 'string' && r.length > 0)
    .map((r) => String(r).trim().toLowerCase());
  return roles.some(
    (r) =>
      r.includes('customer service') ||
      r.includes('customer_service') ||
      r.includes('customer-service') ||
      r.includes('service desk')
  );
}

/**
 * Computes Service Desk / Customer Service overview metrics:
 * - My Open Tickets, Unassigned/New Queue, Follow-Ups Due Today, Resolved This Month
 * - Trailing 14-day Created vs. Resolved ticket volume
 * - Tickets by Status breakdown
 * - Today's tasks, appointments & ticket follow-ups scoped to `targetUser`
 * - Service Desk Leaderboard
 * - Priority & Follow-Up Queue
 */
export function computeCsDeskOverviewMetrics({
  tickets,
  leads,
  appointments,
  users,
  targetUser,
  now = new Date(),
}: {
  tickets: Array<Record<string, any>>;
  leads: Lead[];
  appointments: Array<Appointment & { leadId?: string; leadName?: string }>;
  users: UserProfile[];
  targetUser: UserProfile | null;
  now?: Date;
}): CsDeskOverviewMetrics {
  const todayStr = getSydneyDateString(now);
  const currentMonthKey = todayStr.slice(0, 7);

  // Trailing 14 days in Sydney time
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const dayKeys: string[] = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.UTC(ty, tm - 1, td - i, 12, 0, 0));
    dayKeys.push(getSydneyDateString(d));
  }

  const createdByDay = new Map<string, number>(dayKeys.map((k) => [k, 0]));
  const resolvedByDay = new Map<string, number>(dayKeys.map((k) => [k, 0]));

  const targetIds = getUserIdentifiers(targetUser);
  const matchesTargetUser = (candidate: unknown): boolean => {
    if (targetIds.length === 0) return false;
    if (typeof candidate !== 'string' || !candidate.trim()) return false;
    return targetIds.includes(candidate.trim().toLowerCase());
  };

  let myOpenTicketsCount = 0;
  let myUrgentOrHighCount = 0;
  let unassignedOrNewCount = 0;
  let followUpsDueTodayCount = 0;
  let resolvedThisMonthCount = 0;
  let myTotalThisMonthCount = 0;

  let newOrAwaitingCount = 0;
  let openOrInvestigatingCount = 0;
  let awaitingOpsOrItCount = 0;
  let awaitingCustomerCount = 0;
  let deskResolvedThisMonthCount = 0;

  const priorityQueue: CsDeskPriorityTicketRow[] = [];
  const todayItems: CsDeskTodayItem[] = [];

  for (const t of tickets) {
    const status = String(t.status || 'New').trim();
    const priority = String(t.priority || 'Standard').trim();
    const isClosed = CS_TICKET_CLOSED_STATUSES.has(status);
    const assignedRaw = String(t.assignedUser || '').trim();
    const isUnassigned = !assignedRaw || assignedRaw.toLowerCase() === 'unassigned';
    const isMine = matchesTargetUser(assignedRaw);

    const createdAt = parseToDate(t.createdAt);
    const createdDay = createdAt ? getSydneyDateString(createdAt) : null;
    if (createdDay && createdByDay.has(createdDay)) {
      createdByDay.set(createdDay, (createdByDay.get(createdDay) || 0) + 1);
    }

    const resolvedAt = parseToDate(t.resolvedAt || t.closedAt || (isClosed ? t.updatedAt : null));
    const resolvedDay = resolvedAt ? getSydneyDateString(resolvedAt) : null;
    if (isClosed && resolvedDay && resolvedByDay.has(resolvedDay)) {
      resolvedByDay.set(resolvedDay, (resolvedByDay.get(resolvedDay) || 0) + 1);
    }

    if (isUnassigned || status === 'New' || status === 'Awaiting Assignment') {
      if (!isClosed) unassignedOrNewCount += 1;
    }

    if (status === 'New' || status === 'Awaiting Assignment') {
      newOrAwaitingCount += 1;
    } else if (status === 'Open' || status === 'Investigating') {
      openOrInvestigatingCount += 1;
    } else if (status === 'Awaiting Operations' || status === 'Awaiting IT') {
      awaitingOpsOrItCount += 1;
    } else if (status === 'Awaiting Customer') {
      awaitingCustomerCount += 1;
    } else if (isClosed && resolvedDay && resolvedDay.slice(0, 7) === currentMonthKey) {
      deskResolvedThisMonthCount += 1;
    }

    if (isMine) {
      if (createdDay && createdDay.slice(0, 7) === currentMonthKey) {
        myTotalThisMonthCount += 1;
      }

      if (isClosed) {
        if (resolvedDay && resolvedDay.slice(0, 7) === currentMonthKey) {
          resolvedThisMonthCount += 1;
        }
      } else {
        myOpenTicketsCount += 1;
        if (priority === 'Urgent' || priority === 'High') {
          myUrgentOrHighCount += 1;
        }

        const followUp = parseToDate(t.followUpDate);
        const followUpDay = followUp ? getSydneyDateString(followUp) : null;
        const isFollowUpDueToday = followUpDay === todayStr;
        if (isFollowUpDueToday) {
          followUpsDueTodayCount += 1;
          todayItems.push({
            id: `ticket-fu-${t.id}`,
            kind: 'ticket-followup',
            ticketId: String(t.id),
            companyName: String(t.customerCompany || t.customerName || 'Customer'),
            title: `Ticket follow-up (${t.trackingIdentifier || t.id})`,
            timeLabel: 'Today',
            sortMinutes: 600,
            isCompleted: false,
          });
        }

        if (priority === 'Urgent' || priority === 'High' || isFollowUpDueToday) {
          priorityQueue.push({
            id: String(t.id),
            trackingIdentifier: String(t.trackingIdentifier || t.connoteNumber || t.id),
            companyName: String(t.customerCompany || t.customerName || 'Unknown Customer'),
            priority,
            status,
            followUpLabel: isFollowUpDueToday ? 'Due today' : followUpDay || '—',
            isFollowUpDueToday,
          });
        }
      }
    }
  }

  const denom = resolvedThisMonthCount + myOpenTicketsCount;
  const resolutionRatePct = denom > 0 ? Math.round((resolvedThisMonthCount / denom) * 100) : null;

  const volumeSeries: CsDeskVolumeDayPoint[] = dayKeys.map((dk) => ({
    dateKey: dk,
    label: getDayLabel(dk),
    created: createdByDay.get(dk) || 0,
    resolved: resolvedByDay.get(dk) || 0,
    isToday: dk === todayStr,
  }));

  const rawStatusRows = [
    {
      label: 'New / Awaiting Assignment',
      count: newOrAwaitingCount,
      href: '/admin/tickets',
      tone: 'danger' as const,
    },
    {
      label: 'Open / Investigating',
      count: openOrInvestigatingCount,
      href: '/admin/tickets',
      tone: 'teal' as const,
    },
    {
      label: 'Awaiting Ops / IT',
      count: awaitingOpsOrItCount,
      href: '/admin/tickets/operations',
      tone: 'amber' as const,
    },
    {
      label: 'Awaiting Customer',
      count: awaitingCustomerCount,
      href: '/admin/tickets',
      tone: 'teal' as const,
    },
    {
      label: 'Resolved / Closed (This Month)',
      count: deskResolvedThisMonthCount,
      href: '/admin/tickets/reporting',
      tone: 'ink' as const,
    },
  ];
  const maxStatusCount = Math.max(1, ...rawStatusRows.map((r) => r.count));
  const statusRows: CsDeskStatusRow[] = rawStatusRows.map((r) => ({
    ...r,
    pctOfMax: r.count > 0 ? Math.max(6, Math.round((r.count / maxStatusCount) * 100)) : 0,
  }));

  // Today's Tasks & Appointments for logged-in / target CS user
  const leadLookup = new Map<string, Lead>(leads.map((l) => [l.id, l]));
  const seenApptKeys = new Set<string>();

  for (const lead of leads) {
    if (Array.isArray(lead.tasks)) {
      for (const task of lead.tasks) {
        const due = parseToDate(task.dueDate);
        if (!due || getSydneyDateString(due) !== todayStr) continue;
        const taskOwned =
          matchesTargetUser((task as any).assignedTo) ||
          matchesTargetUser(task.author);
        if (targetIds.length > 0 && !taskOwned) continue;

        const { minutes, label } = getTimeMinutesAndLabel(due);
        todayItems.push({
          id: `task-${lead.id}-${task.id}`,
          kind: 'task',
          leadId: lead.id,
          companyName: lead.companyName,
          title: task.title || 'Follow-up task',
          timeLabel: label,
          sortMinutes: minutes,
          isCompleted: Boolean(task.isCompleted),
          taskId: task.id,
        });
      }
    }

    if (Array.isArray(lead.appointments)) {
      for (const appt of lead.appointments) {
        const start = parseToDate(appt.duedate || appt.starttime);
        if (!start || getSydneyDateString(start) !== todayStr) continue;
        if (appt.appointmentStatus === 'Cancelled') continue;
        if (targetIds.length > 0 && !matchesTargetUser(appt.assignedTo)) continue;

        const key = `${lead.id}-${appt.id || appt.starttime}`;
        if (seenApptKeys.has(key)) continue;
        seenApptKeys.add(key);
        const { minutes, label } = getTimeMinutesAndLabel(start, appt.starttime);
        todayItems.push({
          id: `appt-${key}`,
          kind: 'appointment',
          leadId: lead.id,
          companyName: lead.companyName,
          title: appt.appointmentStatus ? `Appointment (${appt.appointmentStatus})` : 'Scheduled appointment',
          timeLabel: label,
          sortMinutes: minutes,
          isCompleted: appt.appointmentStatus === 'Completed',
        });
      }
    }
  }

  for (const appt of appointments) {
    const leadId = appt.leadId || '';
    const lead = leadLookup.get(leadId);
    const start = parseToDate(appt.duedate || appt.starttime);
    if (!start || getSydneyDateString(start) !== todayStr) continue;
    if (appt.appointmentStatus === 'Cancelled') continue;
    if (targetIds.length > 0 && !matchesTargetUser(appt.assignedTo)) continue;

    const key = `${leadId}-${appt.id || appt.starttime}`;
    if (seenApptKeys.has(key)) continue;
    seenApptKeys.add(key);
    const { minutes, label } = getTimeMinutesAndLabel(start, appt.starttime);
    todayItems.push({
      id: `appt-${key}`,
      kind: 'appointment',
      leadId,
      companyName: lead?.companyName || appt.leadName || 'Customer',
      title: appt.appointmentStatus ? `Appointment (${appt.appointmentStatus})` : 'Scheduled appointment',
      timeLabel: label,
      sortMinutes: minutes,
      isCompleted: appt.appointmentStatus === 'Completed',
    });
  }

  todayItems.sort((a, b) => a.sortMinutes - b.sortMinutes);

  // Service Desk Leaderboard
  const csDeskUsers = users.filter((u) => !u.disabled && isCustomerServiceUser(u));
  const leaderboard: CsDeskLeaderboardRow[] = csDeskUsers
    .map((u) => {
      const ids = getUserIdentifiers(u);
      let repResolved = 0;
      let repOpen = 0;
      for (const t of tickets) {
        const assigned = String(t.assignedUser || '').trim().toLowerCase();
        if (!assigned || !ids.includes(assigned)) continue;
        const status = String(t.status || 'New').trim();
        if (CS_TICKET_CLOSED_STATUSES.has(status)) {
          const rd = parseToDate(t.resolvedAt || t.closedAt || t.updatedAt);
          if (rd && getSydneyDateString(rd).slice(0, 7) === currentMonthKey) {
            repResolved += 1;
          }
        } else {
          repOpen += 1;
        }
      }
      return {
        uid: u.uid,
        name: u.displayName || u.name || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
        resolvedCount: repResolved,
        openCount: repOpen,
        isCurrentRep: Boolean(targetUser && targetUser.uid === u.uid),
      };
    })
    .sort((a, b) => b.resolvedCount - a.resolvedCount || a.openCount - b.openCount);

  const priorityRank: Record<string, number> = { Urgent: 0, High: 1, Standard: 2 };
  priorityQueue.sort((a, b) => {
    if (a.isFollowUpDueToday !== b.isFollowUpDueToday) return a.isFollowUpDueToday ? -1 : 1;
    return (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
  });

  return {
    kpis: {
      myOpenTicketsCount,
      myUrgentOrHighCount,
      unassignedOrNewCount,
      followUpsDueTodayCount,
      resolvedThisMonthCount,
      resolutionRatePct,
    },
    volumeSeries,
    statusRows,
    todayItems,
    leaderboard,
    priorityQueue: priorityQueue.slice(0, 12),
  };
}
