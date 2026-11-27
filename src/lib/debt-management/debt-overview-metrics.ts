import { Appointment, Lead, UserProfile } from '@/lib/types';
import { getSydneyDateString } from '@/lib/account-manager/compute-am-priority';
import { parseDateString } from '@/lib/utils';
import type { DebtAccount, DebtStatus } from '@/lib/debt-management-types';
import {
  summarizeCollectorContactReviews,
  type CollectorContactReviewSummary,
} from '@/lib/debt-management/contact-verification';
import type {
  DebtCollectorSummary,
  DebtPaidInvoiceItem,
} from '@/app/api/debt-management/overview/route';
import type {
  OverviewLeaderboardEntry,
  OverviewProgressBarItem,
  OverviewTodayEntry,
} from '@/components/overview/overview-primitives';

export interface DebtOverviewKpis {
  assignedOverdueAmount: number;
  assignedAccountsCount: number;
  assignedInvoicesCount: number;
  callbacksAndPromisesDueCount: number;
  callbacksDueTodayCount: number;
  promisesDueTodayCount: number;
  brokenPromisesCount: number;
  critical60PlusAmount: number;
  critical60PlusAccountsCount: number;
  critical60PlusSharePct: number;
  paidInvoicesCount: number;
  paidInvoicesAmount: number;
}

export interface DebtAgingChartPoint {
  bucket: '1-15' | '16-30' | '31-60' | '60+';
  label: string;
  amount: number;
  accountsCount: number;
  fill: string;
}

export interface DebtOverviewMetrics {
  kpis: DebtOverviewKpis;
  agingSeries: DebtAgingChartPoint[];
  statusRows: OverviewProgressBarItem[];
  todayItems: OverviewTodayEntry[];
  leaderboard: OverviewLeaderboardEntry[];
  recentPaidInvoices: DebtPaidInvoiceItem[];
  contactReviews: CollectorContactReviewSummary;
}

export function isDebtManagementUser(user: Partial<UserProfile> | null | undefined): boolean {
  if (!user) return false;
  const roles = [
    user.activeRole,
    user.defaultRole,
    user.role,
    ...(Array.isArray(user.assignedRoles) ? user.assignedRoles : []),
  ]
    .filter(Boolean)
    .map((r) => String(r).trim().toLowerCase());

  return roles.some((r) =>
    ['debt management', 'debt_management', 'debt-management', 'finance', 'finance manager', 'finanace manager'].includes(
      r
    )
  );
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

function matchesUserIdentity(
  candidate: string | undefined | null,
  targetUser: Partial<UserProfile> | null | undefined
): boolean {
  if (!candidate || !targetUser) return false;
  const norm = candidate.trim().toLowerCase();
  if (!norm) return false;
  const keys = [
    targetUser.uid,
    targetUser.displayName,
    targetUser.name,
    [targetUser.firstName, targetUser.lastName].filter(Boolean).join(' '),
    targetUser.email,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  return keys.includes(norm);
}

const DEBT_STATUS_ORDER: Array<{ status: DebtStatus; tone: OverviewProgressBarItem['tone'] }> = [
  { status: 'Pending Call', tone: 'teal' },
  { status: 'Callback Scheduled', tone: 'ink' },
  { status: 'Promise to Pay', tone: 'teal' },
  { status: 'Disputed', tone: 'amber' },
  { status: 'Escalated to CS', tone: 'danger' },
];

export function computeDebtOverviewMetrics({
  accounts,
  paidInvoices,
  collectorSummaries,
  leads,
  appointments,
  targetUser,
  now = new Date(),
}: {
  accounts: DebtAccount[];
  paidInvoices: DebtPaidInvoiceItem[];
  collectorSummaries: DebtCollectorSummary[];
  leads: Lead[];
  appointments: Array<Appointment & { leadId?: string; leadName?: string }>;
  targetUser: Partial<UserProfile> | null | undefined;
  now?: Date;
}): DebtOverviewMetrics {
  const todayKey = getSydneyDateString(now);

  let assignedOverdueAmount = 0;
  let assignedInvoicesCount = 0;
  let callbacksDueTodayCount = 0;
  let promisesDueTodayCount = 0;
  let brokenPromisesCount = 0;
  let critical60PlusAmount = 0;
  let critical60PlusAccountsCount = 0;

  const agingMap: Record<'1-15' | '16-30' | '31-60' | '60+', { amount: number; count: number }> = {
    '1-15': { amount: 0, count: 0 },
    '16-30': { amount: 0, count: 0 },
    '31-60': { amount: 0, count: 0 },
    '60+': { amount: 0, count: 0 },
  };

  const statusMap = new Map<DebtStatus, { count: number; amount: number }>();
  for (const s of DEBT_STATUS_ORDER) {
    statusMap.set(s.status, { count: 0, amount: 0 });
  }

  const todayCallbackItems: Array<OverviewTodayEntry & { sortMinutes: number }> = [];

  for (const acc of accounts) {
    const balance = Number(acc.totalOverdueBalance || 0);
    assignedOverdueAmount += balance;
    assignedInvoicesCount += Number(acc.overdueInvoicesCount || acc.invoices?.length || 0);

    const bucket = acc.agingBucket || '1-15';
    if (agingMap[bucket]) {
      agingMap[bucket].amount += balance;
      agingMap[bucket].count += 1;
    }

    if (bucket === '60+') {
      critical60PlusAmount += balance;
      critical60PlusAccountsCount += 1;
    }

    const st = statusMap.get(acc.debtStatus);
    if (st) {
      st.count += 1;
      st.amount += balance;
    }

    const cbDate = acc.nextCallbackDate ? acc.nextCallbackDate.slice(0, 10) : '';
    const ptpDate = acc.promiseToPayDate ? acc.promiseToPayDate.slice(0, 10) : '';

    if (cbDate && cbDate <= todayKey) {
      callbacksDueTodayCount += 1;
      todayCallbackItems.push({
        id: `debt-cb-${acc.companyId}`,
        kind: 'ticket-followup',
        title: `Callback due · ${acc.companyName}`,
        subtitle: `Debt Follow-up · $${Math.round(balance).toLocaleString()} overdue`,
        href: `/admin/debt-management`,
        isCompleted: false,
        sortMinutes: 540,
      });
    }

    if (ptpDate && ptpDate === todayKey) {
      promisesDueTodayCount += 1;
    } else if (ptpDate && ptpDate < todayKey && acc.debtStatus === 'Promise to Pay') {
      brokenPromisesCount += 1;
    }
  }

  const critical60PlusSharePct =
    assignedOverdueAmount > 0
      ? Math.round((critical60PlusAmount / assignedOverdueAmount) * 1000) / 10
      : 0;

  const paidInvoicesCount = paidInvoices.length;
  const paidInvoicesAmount = paidInvoices.reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const agingSeries: DebtAgingChartPoint[] = [
    {
      bucket: '1-15',
      label: '1–15 Days',
      amount: Math.round(agingMap['1-15'].amount),
      accountsCount: agingMap['1-15'].count,
      fill: '#095C7B',
    },
    {
      bucket: '16-30',
      label: '16–30 Days',
      amount: Math.round(agingMap['16-30'].amount),
      accountsCount: agingMap['16-30'].count,
      fill: '#1A3D33',
    },
    {
      bucket: '31-60',
      label: '31–60 Days',
      amount: Math.round(agingMap['31-60'].amount),
      accountsCount: agingMap['31-60'].count,
      fill: '#A8763A',
    },
    {
      bucket: '60+',
      label: '60+ Days',
      amount: Math.round(agingMap['60+'].amount),
      accountsCount: agingMap['60+'].count,
      fill: '#D32F2F',
    },
  ];

  const maxStatusCount = Math.max(
    ...Array.from(statusMap.values()).map((v) => v.count),
    1
  );

  const statusRows: OverviewProgressBarItem[] = DEBT_STATUS_ORDER.map(({ status, tone }) => {
    const entry = statusMap.get(status) || { count: 0, amount: 0 };
    return {
      key: status,
      label: status,
      countLabel: `${entry.count} accts`,
      rightValue: `$${Math.round(entry.amount).toLocaleString()}`,
      pct: Math.round((entry.count / maxStatusCount) * 100),
      href: '/admin/debt-management',
      tone,
    };
  });

  // Today's tasks & appointments for the logged-in / target user (Sydney date === today)
  const rawTodayItems: Array<OverviewTodayEntry & { sortMinutes: number }> = [
    ...todayCallbackItems,
  ];

  for (const lead of leads) {
    if (!Array.isArray(lead.tasks)) continue;
    for (const task of lead.tasks) {
      if (!task.dueDate) continue;
      if (!task.isCompleted && (task as any).snoozedUntil) {
        const snoozeTime = new Date((task as any).snoozedUntil).getTime();
        if (!isNaN(snoozeTime) && snoozeTime > Date.now()) continue;
      }
      const d = parseToDate(task.dueDate);
      if (!d || getSydneyDateString(d) !== todayKey) continue;

      const belongsToUser =
        matchesUserIdentity(task.author, targetUser) ||
        matchesUserIdentity((task as any).assignedTo, targetUser) ||
        matchesUserIdentity(lead.dialerAssigned, targetUser) ||
        matchesUserIdentity((lead as any).debtAssignedTo?.uid, targetUser);
      if (!belongsToUser) continue;

      const timeInfo = getTimeMinutesAndLabel(d);
      rawTodayItems.push({
        id: `task-${lead.id}-${task.id}`,
        kind: 'task',
        leadId: lead.id,
        taskId: task.id,
        title: task.title,
        subtitle: `${lead.companyName} · ${timeInfo.label}`,
        href: `/leads/${lead.id}`,
        isCompleted: Boolean(task.isCompleted),
        sortMinutes: timeInfo.minutes,
      });
    }
  }

  for (const appt of appointments) {
    if (!appt.duedate) continue;
    const d = parseToDate(appt.duedate);
    if (!d || getSydneyDateString(d) !== todayKey) continue;

    const belongsToUser =
      matchesUserIdentity(appt.assignedTo, targetUser) ||
      matchesUserIdentity(appt.dialerAssigned, targetUser) ||
      matchesUserIdentity((appt as any).userId, targetUser);
    if (!belongsToUser) continue;

    const timeInfo = getTimeMinutesAndLabel(d, appt.starttime);
    const companyLabel = appt.leadName || appt.companyName || 'Appointment';
    rawTodayItems.push({
      id: `appt-${appt.id}`,
      kind: 'appointment',
      leadId: appt.leadId,
      title: (appt as any).title || `Appointment · ${companyLabel}`,
      subtitle: `${companyLabel} · ${timeInfo.label}`,
      href: appt.leadId ? `/leads/${appt.leadId}` : '/admin/debt-management',
      isCompleted: appt.appointmentStatus === 'Completed',
      sortMinutes: timeInfo.minutes,
    });
  }

  rawTodayItems.sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    return a.sortMinutes - b.sortMinutes;
  });

  const todayItems: OverviewTodayEntry[] = rawTodayItems.map(({ sortMinutes: _sm, ...rest }) => rest);

  const leaderboard: OverviewLeaderboardEntry[] = collectorSummaries.map((c) => ({
    uid: c.uid,
    name: c.name,
    subtitle: `${c.assignedAccountsCount} active accounts · $${Math.round(c.assignedOverdueBalance).toLocaleString()} overdue`,
    rightValue:
      c.paidInvoicesCount > 0
        ? `${c.paidInvoicesCount} paid ($${Math.round(c.paidAmount).toLocaleString()})`
        : `${c.assignedAccountsCount} accts`,
    isCurrent: Boolean(targetUser?.uid && c.uid === targetUser.uid),
  }));

  const recentPaidInvoices = [...paidInvoices].sort((a, b) =>
    b.paidAtIso.localeCompare(a.paidAtIso)
  );
  const contactReviews = summarizeCollectorContactReviews(accounts, now);

  return {
    kpis: {
      assignedOverdueAmount,
      assignedAccountsCount: accounts.length,
      assignedInvoicesCount,
      callbacksAndPromisesDueCount: callbacksDueTodayCount + promisesDueTodayCount,
      callbacksDueTodayCount,
      promisesDueTodayCount,
      brokenPromisesCount,
      critical60PlusAmount,
      critical60PlusAccountsCount,
      critical60PlusSharePct,
      paidInvoicesCount,
      paidInvoicesAmount,
    },
    agingSeries,
    statusRows,
    todayItems,
    leaderboard,
    recentPaidInvoices,
    contactReviews,
  };
}
