import { Appointment, Lead, UserProfile } from '@/lib/types';
import { calculateMonthlyValue } from '@/lib/mrr';
import { getSydneyDateString } from '@/lib/account-manager/compute-am-priority';
import {
  getScheduledCancellationFinishInfo,
  isScheduledCancellationActive,
} from '@/lib/scheduled-cancellation-helper';
import { parseDateString } from '@/lib/utils';

export interface CsOverviewKpis {
  pendingCancellationsCount: number;
  pendingCancellationsMrr: number;
  stoppingSoonCount: number;
  stoppingTodayCount: number;
  stoppingTomorrowCount: number;
  stoppingSoonMrr: number;
  savedThisMonthMrr: number;
  savedThisMonthCount: number;
  saveRatePct: number | null;
  openCsRequestsCount: number;
}

export interface CsRetentionMonthPoint {
  monthKey: string;
  label: string;
  savedMrr: number;
  churnedMrr: number;
  isCurrent: boolean;
}

export interface CsBreakdownRow {
  label: string;
  count: number;
  mrr: number | null;
  pctOfMax: number;
  href: string;
  tone: 'amber' | 'danger' | 'teal' | 'ink';
}

export interface CsTodayItem {
  id: string;
  kind: 'task' | 'appointment';
  leadId: string;
  companyName: string;
  title: string;
  timeLabel: string;
  sortMinutes: number;
  isCompleted: boolean;
  taskId?: string;
}

export interface CsLeaderboardRow {
  uid: string;
  name: string;
  savedMrr: number;
  savedCount: number;
  saveRatePct: number | null;
  isCurrentRep: boolean;
}

export interface CsStoppingServiceRow {
  id: string;
  leadId: string;
  companyName: string;
  franchisee: string;
  reason: string;
  mrr: number;
  stopDateFormatted: string;
  countdownLabel: string;
  daysUntilFinish: number;
  isFinishingToday: boolean;
  isPastDue: boolean;
}

export interface CsOverviewMetrics {
  kpis: CsOverviewKpis;
  retentionSeries: CsRetentionMonthPoint[];
  breakdownRows: CsBreakdownRow[];
  todayItems: CsTodayItem[];
  leaderboard: CsLeaderboardRow[];
  stoppingServiceSoon: CsStoppingServiceRow[];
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

function toSydneyMonthKey(date: Date): string {
  return getSydneyDateString(date).slice(0, 7);
}

function getMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  if (!year || !month) return monthKey;
  const d = new Date(Date.UTC(year, month - 1, 15));
  return new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Sydney',
    month: 'short',
  }).format(d);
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
    user.displayName,
    user.name,
    [user.firstName, user.lastName].filter(Boolean).join(' '),
    user.email,
    user.uid,
  ];
  return Array.from(
    new Set(
      raw
        .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
        .filter(Boolean)
    )
  );
}

function extractCancellationMrr(
  cancelDoc: Record<string, any>,
  leadLookup: Map<string, Lead>
): number {
  const explicit =
    Number(cancelDoc.savedMRR) ||
    Number(cancelDoc.mrr) ||
    Number(cancelDoc.monthlyValue) ||
    Number(cancelDoc.lostMrr) ||
    0;
  if (explicit > 0) return Math.round(explicit);

  const lead = cancelDoc.leadId ? leadLookup.get(String(cancelDoc.leadId)) : undefined;
  if (lead) return Math.round(calculateMonthlyValue(lead, true));

  if (Array.isArray(cancelDoc.services) && cancelDoc.services.length > 0) {
    return Math.round(calculateMonthlyValue(cancelDoc, true));
  }
  return 0;
}

export function isCustomerSuccessUser(user: UserProfile): boolean {
  const roles = [user.activeRole, user.defaultRole, user.role, ...(user.assignedRoles || [])]
    .filter((r): r is NonNullable<typeof r> => typeof r === 'string' && r.length > 0)
    .map((r) => String(r).trim().toLowerCase());
  return roles.some(
    (r) =>
      r.includes('customer success') ||
      r.includes('customer_success') ||
      r.includes('customer-success') ||
      r === 'cs'
  );
}

/**
 * Computes Customer Success overview metrics:
 * - Pending cancellations & MRR at stake
 * - Customers stopping service today / tomorrow / within 7 days
 * - Trailing 12-month Saved vs. Churned MRR
 * - Open CS requests
 * - Today's tasks & appointments scoped to `targetCsUser`
 * - CS Team Save Leaderboard
 */
export function computeCsOverviewMetrics({
  cancellations,
  csRequests,
  leads,
  companies = [],
  appointments,
  users,
  targetCsUser,
  now = new Date(),
}: {
  cancellations: Array<Record<string, any>>;
  csRequests: Array<Record<string, any>>;
  leads: Lead[];
  companies?: Array<Record<string, any>>;
  appointments: Array<Appointment & { leadId?: string; leadName?: string }>;
  users: UserProfile[];
  targetCsUser: UserProfile | null;
  now?: Date;
}): CsOverviewMetrics {
  const todayStr = getSydneyDateString(now);
  const currentMonthKey = todayStr.slice(0, 7);

  const [curY, curM] = currentMonthKey.split('-').map(Number);
  const monthKeys: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(curY, curM - 1 - i, 15));
    monthKeys.push(toSydneyMonthKey(d));
  }

  const leadLookup = new Map<string, Lead>(leads.map((l) => [l.id, l]));
  const monthlySavedMap = new Map<string, number>(monthKeys.map((k) => [k, 0]));
  const monthlyChurnedMap = new Map<string, number>(monthKeys.map((k) => [k, 0]));

  let pendingCancellationsCount = 0;
  let pendingCancellationsMrr = 0;
  let savedThisMonthMrr = 0;
  let savedThisMonthCount = 0;
  let cancelledThisMonthCount = 0;

  const cancelByLeadId = new Map<string, Record<string, any>>();
  for (const c of cancellations) {
    if (c.leadId) cancelByLeadId.set(String(c.leadId), c);
    const status = String(c.status || '').trim();
    const mrr = extractCancellationMrr(c, leadLookup);

    if (status === 'Pending' || status === 'In Progress' || status === 'Save Stage') {
      pendingCancellationsCount += 1;
      pendingCancellationsMrr += mrr;
    } else if (status === 'Saved') {
      const sd = parseToDate(c.savedDate || c.processedAt || c.updatedAt || c.createdAt);
      if (sd) {
        const mk = toSydneyMonthKey(sd);
        if (monthlySavedMap.has(mk)) {
          monthlySavedMap.set(mk, (monthlySavedMap.get(mk) || 0) + mrr);
        }
        if (mk === currentMonthKey) {
          savedThisMonthMrr += mrr;
          savedThisMonthCount += 1;
        }
      }
    } else if (status === 'Cancelled' || status === 'Completed' || status === 'Lost') {
      const cd = parseToDate(
        c.trueServiceCancellationDate || c.cancellationDate || c.cancelledAt || c.processedAt || c.updatedAt || c.createdAt
      );
      if (cd) {
        const mk = toSydneyMonthKey(cd);
        if (monthlyChurnedMap.has(mk)) {
          monthlyChurnedMap.set(mk, (monthlyChurnedMap.get(mk) || 0) + mrr);
        }
        if (mk === currentMonthKey) {
          cancelledThisMonthCount += 1;
        }
      }
    }
  }

  const closedThisMonth = savedThisMonthCount + cancelledThisMonthCount;
  const saveRatePct =
    closedThisMonth > 0 ? Math.round((savedThisMonthCount / closedThisMonth) * 100) : null;

  const openCsRequestsCount = csRequests.filter((r) => {
    const s = String(r.status || 'Pending').trim();
    return s === 'Pending' || s === 'In Progress' || s === 'Open';
  }).length;

  const retentionSeries: CsRetentionMonthPoint[] = monthKeys.map((mk) => ({
    monthKey: mk,
    label: getMonthLabel(mk),
    savedMrr: Math.round(monthlySavedMap.get(mk) || 0),
    churnedMrr: Math.round(monthlyChurnedMap.get(mk) || 0),
    isCurrent: mk === currentMonthKey,
  }));

  // Customers stopping service today, tomorrow, or within 7 days (or past-due active scheduled cancellation)
  const stoppingServiceSoon: CsStoppingServiceRow[] = [];
  const seenStoppingIds = new Set<string>();
  const sydneyNowParts = todayStr.split('-').map(Number);
  const sydneyRefDate = new Date(sydneyNowParts[0], sydneyNowParts[1] - 1, sydneyNowParts[2]);

  const inspectRecordForStop = (rec: Record<string, any>, isCompanyRecord: boolean) => {
    const id = String(rec.id || rec.leadId || '');
    if (!id || seenStoppingIds.has(id)) return;
    const status = String(rec.customerStatus || rec.status || '').trim();
    if (status === 'Lost' || status === 'Lost Customer') return;

    const matchedCancel = cancelByLeadId.get(id);
    const hasScheduled =
      isScheduledCancellationActive(rec, matchedCancel) ||
      Boolean(
        matchedCancel &&
          String(matchedCancel.status || '').trim() === 'Pending' &&
          (matchedCancel.trueServiceCancellationDate || matchedCancel.cancellationDate)
      );

    if (!hasScheduled) return;

    const stopDateRaw =
      rec.scheduledCancellation?.cancellationDate ||
      rec.scheduledCancellation?.effectiveDate ||
      matchedCancel?.trueServiceCancellationDate ||
      matchedCancel?.cancellationDate ||
      rec.cancellationDate ||
      rec.cancellationdate;

    const finishInfo = getScheduledCancellationFinishInfo(stopDateRaw, sydneyRefDate);
    if (finishInfo.daysUntilFinish !== 0 && finishInfo.daysUntilFinish !== 1) return;

    seenStoppingIds.add(id);
    const mrr = matchedCancel
      ? extractCancellationMrr(matchedCancel, leadLookup)
      : Math.round(calculateMonthlyValue(rec, true));

    stoppingServiceSoon.push({
      id: matchedCancel?.id ? String(matchedCancel.id) : id,
      leadId: isCompanyRecord && rec.leadId ? String(rec.leadId) : id,
      companyName: String(rec.companyName || matchedCancel?.companyName || 'Unknown Company'),
      franchisee: String(rec.franchisee || matchedCancel?.franchisee || 'Unassigned'),
      reason: String(
        matchedCancel?.reason ||
          rec.scheduledCancellation?.reason ||
          rec.statusReason ||
          'Cancellation scheduled'
      ),
      mrr,
      stopDateFormatted: finishInfo.formattedDate,
      countdownLabel: finishInfo.countdownLabel,
      daysUntilFinish: finishInfo.daysUntilFinish,
      isFinishingToday: finishInfo.isFinishingToday,
      isPastDue: finishInfo.isPastDue,
    });
  };

  for (const lead of leads) inspectRecordForStop(lead as any, false);
  for (const comp of companies) inspectRecordForStop(comp, true);
  for (const cancelDoc of cancellations) {
    const cStatus = String(cancelDoc.status || '').trim();
    if (cStatus === 'Saved') continue;
    const stopDateRaw = cancelDoc.trueServiceCancellationDate || cancelDoc.cancellationDate;
    if (!stopDateRaw) continue;
    const targetId = String(cancelDoc.leadId || cancelDoc.id || '');
    if (!targetId || seenStoppingIds.has(targetId)) continue;
    const finishInfo = getScheduledCancellationFinishInfo(stopDateRaw, sydneyRefDate);
    if (finishInfo.daysUntilFinish !== 0 && finishInfo.daysUntilFinish !== 1) continue;
    seenStoppingIds.add(targetId);
    stoppingServiceSoon.push({
      id: String(cancelDoc.id || targetId),
      leadId: String(cancelDoc.leadId || targetId),
      companyName: String(cancelDoc.companyName || 'Unknown Company'),
      franchisee: String(cancelDoc.franchisee || 'Unassigned'),
      reason: String(cancelDoc.reason || 'Cancellation scheduled'),
      mrr: extractCancellationMrr(cancelDoc, leadLookup),
      stopDateFormatted: finishInfo.formattedDate,
      countdownLabel: finishInfo.countdownLabel,
      daysUntilFinish: finishInfo.daysUntilFinish,
      isFinishingToday: finishInfo.isFinishingToday,
      isPastDue: finishInfo.isPastDue,
    });
  }

  stoppingServiceSoon.sort((a, b) => a.daysUntilFinish - b.daysUntilFinish || b.mrr - a.mrr);

  const stoppingTodayRows = stoppingServiceSoon.filter((r) => r.daysUntilFinish === 0);
  const stoppingTomorrowRows = stoppingServiceSoon.filter((r) => r.daysUntilFinish === 1);
  const stoppingTodayOrTomorrow = [...stoppingTodayRows, ...stoppingTomorrowRows];
  const stoppingSoonMrr = stoppingTodayOrTomorrow.reduce((sum, r) => sum + r.mrr, 0);

  // Breakdown funnel rows
  const rawBreakdown = [
    {
      label: 'Pending Cancellations',
      count: pendingCancellationsCount,
      mrr: pendingCancellationsMrr,
      href: '/customer-success/cancellations',
      tone: 'amber' as const,
    },
    {
      label: 'Stopping Today / Tomorrow',
      count: stoppingTodayOrTomorrow.length,
      mrr: stoppingSoonMrr,
      href: '/customer-success/cancellations',
      tone: 'danger' as const,
    },
    {
      label: 'Open CS Requests',
      count: openCsRequestsCount,
      mrr: null,
      href: '/customer-success/requests',
      tone: 'teal' as const,
    },
    {
      label: 'Saved (This Month)',
      count: savedThisMonthCount,
      mrr: savedThisMonthMrr,
      href: '/customer-success/cancellation-reporting',
      tone: 'ink' as const,
    },
  ];
  const maxCount = Math.max(1, ...rawBreakdown.map((b) => b.count));
  const breakdownRows: CsBreakdownRow[] = rawBreakdown.map((b) => ({
    ...b,
    pctOfMax: b.count > 0 ? Math.max(8, Math.round((b.count / maxCount) * 100)) : 0,
  }));

  // Today's Tasks & Appointments for logged-in / target CS user
  const targetIds = getUserIdentifiers(targetCsUser);
  const matchesTargetUser = (candidate: unknown): boolean => {
    if (targetIds.length === 0) return true;
    if (typeof candidate !== 'string' || !candidate.trim()) return false;
    return targetIds.includes(candidate.trim().toLowerCase());
  };

  const todayItems: CsTodayItem[] = [];
  const seenApptKeys = new Set<string>();

  for (const lead of leads) {
    const leadOwnedByTarget =
      matchesTargetUser((lead as any).customerSuccessAssigned) ||
      matchesTargetUser(lead.accountManagerAssigned) ||
      matchesTargetUser(lead.salesRepAssigned);

    if (Array.isArray(lead.tasks)) {
      for (const task of lead.tasks) {
        const due = parseToDate(task.dueDate);
        if (!due || getSydneyDateString(due) !== todayStr) continue;
        const taskOwned =
          matchesTargetUser((task as any).assignedTo) ||
          matchesTargetUser(task.author) ||
          leadOwnedByTarget;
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
        const apptOwned =
          matchesTargetUser(appt.assignedTo) ||
          leadOwnedByTarget;
        if (targetIds.length > 0 && !apptOwned) continue;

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

    const apptOwned =
      matchesTargetUser(appt.assignedTo) ||
      (lead &&
        (matchesTargetUser((lead as any).customerSuccessAssigned) ||
          matchesTargetUser(lead.accountManagerAssigned)));
    if (targetIds.length > 0 && !apptOwned) continue;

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

  // CS Team Save Leaderboard
  const csUsers = users.filter((u) => !u.disabled && isCustomerSuccessUser(u));
  const leaderboard: CsLeaderboardRow[] = csUsers
    .map((u) => {
      const ids = getUserIdentifiers(u);
      let repSavedMrr = 0;
      let repSavedCount = 0;
      let repCancelledCount = 0;

      for (const c of cancellations) {
        const actor = String(
          c.savedBy || c.processedBy || c.resolvedBy || c.updatedBy || c.assignedTo || ''
        )
          .trim()
          .toLowerCase();
        if (!actor || !ids.includes(actor)) continue;
        const status = String(c.status || '').trim();
        if (status === 'Saved') {
          const sd = parseToDate(c.savedDate || c.processedAt || c.updatedAt || c.createdAt);
          if (sd && toSydneyMonthKey(sd) === currentMonthKey) {
            repSavedMrr += extractCancellationMrr(c, leadLookup);
            repSavedCount += 1;
          }
        } else if (status === 'Cancelled' || status === 'Completed') {
          const cd = parseToDate(c.processedAt || c.cancelledAt || c.updatedAt || c.createdAt);
          if (cd && toSydneyMonthKey(cd) === currentMonthKey) {
            repCancelledCount += 1;
          }
        }
      }

      const total = repSavedCount + repCancelledCount;
      return {
        uid: u.uid,
        name: u.displayName || u.name || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
        savedMrr: Math.round(repSavedMrr),
        savedCount: repSavedCount,
        saveRatePct: total > 0 ? Math.round((repSavedCount / total) * 100) : null,
        isCurrentRep: Boolean(targetCsUser && targetCsUser.uid === u.uid),
      };
    })
    .sort((a, b) => b.savedMrr - a.savedMrr || b.savedCount - a.savedCount);

  return {
    kpis: {
      pendingCancellationsCount,
      pendingCancellationsMrr: Math.round(pendingCancellationsMrr),
      stoppingSoonCount: stoppingTodayOrTomorrow.length,
      stoppingTodayCount: stoppingTodayRows.length,
      stoppingTomorrowCount: stoppingTomorrowRows.length,
      stoppingSoonMrr: Math.round(stoppingSoonMrr),
      savedThisMonthMrr: Math.round(savedThisMonthMrr),
      savedThisMonthCount,
      saveRatePct,
      openCsRequestsCount,
    },
    retentionSeries,
    breakdownRows,
    todayItems,
    leaderboard,
    stoppingServiceSoon: stoppingServiceSoon.slice(0, 12),
  };
}
