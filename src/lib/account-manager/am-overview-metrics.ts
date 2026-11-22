import { Appointment, Lead, UserProfile } from '@/lib/types';
import { calculateMonthlyValue } from '@/lib/mrr';
import { getSydneyDateString } from '@/lib/account-manager/compute-am-priority';
import { parseDateString } from '@/lib/utils';

export const AM_CANCELLATION_EXCLUDED_STATUSES = new Set<string>([
  'Cancellation Requested',
  'Cancellation Pending',
  'Save Stage',
  'Lost Customer Opportunity',
  'Lost Customer',
  'Cancelled',
]);

export const AM_SIGNED_STATUSES = new Set<string>(['Signed', 'Won', 'Customer']);
export const AM_LOST_STATUSES = new Set<string>(['Lost', 'Unqualified', 'Email Brush Off', 'Out of Territory']);
export const AM_TRIALING_STATUSES = new Set<string>(['Trialing ShipMate', 'Trialing LocalMile', 'Free Trial', 'Trialing']);
export const AM_OPEN_PIPELINE_STATUSES = new Set<string>([
  'Appointment Booked',
  'Quote Sent',
  'Trialing ShipMate',
  'Trialing LocalMile',
  'Free Trial',
  'Trialing',
]);

export const AM_STAGE_PROBABILITIES: Record<string, number> = {
  'New': 0.1,
  'Connected': 0.15,
  'In Qualification': 0.2,
  'Qualified': 0.25,
  'Appointment Booked': 0.35,
  'Priority Lead': 0.35,
  'Priority Field Lead': 0.35,
  'In Progress': 0.3,
  'Quote Sent': 0.55,
  'Trialing ShipMate': 0.7,
  'Trialing LocalMile': 0.7,
  'Free Trial': 0.65,
  'Trialing': 0.65,
  'LocalMile Opportunity': 0.45,
  'LocalMile Pending': 0.5,
  'Prospect Opportunity': 0.4,
  'Customer Opportunity': 0.5,
  'High Touch': 0.5,
  'LPO Review': 0.4,
};

export interface AmOverviewKpis {
  wonThisMonthMrr: number;
  wonThisMonthCount: number;
  prevMonthWonMrr: number;
  wonDeltaPct: number | null;
  targetMrr: number | null;
  targetPct: number | null;
  openPipelineMrr: number;
  openPipelineCount: number;
  weightedForecastMrr: number;
  winRatePct: number | null;
  closedWonCount: number;
  closedTotalCount: number;
}

export interface AmRevenueMonthPoint {
  monthKey: string;
  label: string;
  mrr: number;
  isCurrent: boolean;
}

export interface AmStageFunnelRow {
  stage: string;
  count: number;
  mrr: number;
  pctOfMax: number;
}

export interface AmTodayItem {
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

export interface AmLeaderboardRow {
  uid: string;
  name: string;
  wonMrr: number;
  signedCount: number;
  targetMrr: number | null;
  quotaPct: number | null;
  isCurrentAm: boolean;
}

export interface AmClosingSoonRow {
  leadId: string;
  companyName: string;
  franchisee: string;
  status: string;
  mrr: number;
  targetDate: string;
  targetDateLabel: string;
  daysRemaining: number;
}

export interface AmOverviewMetrics {
  kpis: AmOverviewKpis;
  revenueSeries: AmRevenueMonthPoint[];
  pipelineStages: AmStageFunnelRow[];
  todayItems: AmTodayItem[];
  leaderboard: AmLeaderboardRow[];
  closingSoon: AmClosingSoonRow[];
}

function getAmIdentifiers(user: UserProfile | null | undefined): string[] {
  if (!user) return [];
  const raw = [
    user.displayName,
    user.name,
    [user.firstName, user.lastName].filter(Boolean).join(' '),
    user.email,
    user.uid,
    user.accountManagerId,
    user.salesRepId,
  ];
  return Array.from(
    new Set(
      raw
        .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
        .filter(Boolean)
    )
  );
}

export function doesLeadBelongToAm(lead: Lead, amUser: UserProfile | null | undefined): boolean {
  const ids = getAmIdentifiers(amUser);
  if (ids.length === 0) return false;
  const candidates = [lead.accountManagerAssigned, lead.salesRepAssigned]
    .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
    .filter(Boolean);
  return candidates.some((c) => ids.includes(c));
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

function resolveSignedDate(lead: Lead): Date | null {
  const raw: unknown =
    (lead as any).signedDate ||
    lead.startDate ||
    (lead as any).updatedAt ||
    (lead as any).createdAt;
  if (!raw) return null;
  if (typeof (raw as any)?.toDate === 'function') {
    return (raw as any).toDate();
  }
  if (typeof raw === 'string') {
    return parseDateString(raw) || (Number.isNaN(Date.parse(raw)) ? null : new Date(raw));
  }
  if (raw instanceof Date) return raw;
  return null;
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

export function isAccountManagerUser(user: UserProfile): boolean {
  const roles = [user.activeRole, user.defaultRole, user.role, ...(user.assignedRoles || [])]
    .filter((r): r is NonNullable<typeof r> => typeof r === 'string' && r.length > 0)
    .map((r) => String(r).trim().toLowerCase());
  return roles.some((r) =>
    r === 'account manager' || r === 'account managers' || r === 'account_manager' || r === 'account_managers'
  );
}

/**
 * Computes all Account Manager overview metrics scoped to `targetAm`,
 * excluding cancellation-requested / Save Stage leads and restricting
 * the Today list to tasks & appointments due today for `targetAm`.
 */
export function computeAmOverviewMetrics({
  leads,
  appointments,
  users,
  targetAm,
  now = new Date(),
}: {
  leads: Lead[];
  appointments: Array<Appointment & { leadId?: string; leadName?: string }>;
  users: UserProfile[];
  targetAm: UserProfile | null;
  now?: Date;
}): AmOverviewMetrics {
  const todayStr = getSydneyDateString(now);
  const currentMonthKey = todayStr.slice(0, 7);

  // Build trailing 12 month keys in Sydney time
  const [curY, curM] = currentMonthKey.split('-').map(Number);
  const monthKeys: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(curY, curM - 1 - i, 15));
    monthKeys.push(toSydneyMonthKey(d));
  }
  const prevMonthKey = monthKeys[10];

  const nonCancelledLeads = leads.filter(
    (l) => !AM_CANCELLATION_EXCLUDED_STATUSES.has((l.status || '').trim())
  );

  const amLeads = targetAm
    ? nonCancelledLeads.filter((l) => doesLeadBelongToAm(l, targetAm))
    : nonCancelledLeads;

  // 1. KPIs & 12-month Revenue Won
  const monthlyMrrMap = new Map<string, number>(monthKeys.map((k) => [k, 0]));
  let wonThisMonthMrr = 0;
  let wonThisMonthCount = 0;
  let prevMonthWonMrr = 0;
  let openPipelineMrr = 0;
  let openPipelineCount = 0;
  let weightedForecastMrr = 0;
  let closedLostThisMonthCount = 0;

  for (const lead of amLeads) {
    const status = (lead.status || '').trim();
    const mrr = calculateMonthlyValue(lead, true);

    if (AM_SIGNED_STATUSES.has(status)) {
      const signedDate = resolveSignedDate(lead);
      if (signedDate) {
        const mk = toSydneyMonthKey(signedDate);
        if (monthlyMrrMap.has(mk)) {
          monthlyMrrMap.set(mk, (monthlyMrrMap.get(mk) || 0) + mrr);
        }
        if (mk === currentMonthKey) {
          wonThisMonthMrr += mrr;
          wonThisMonthCount += 1;
        } else if (mk === prevMonthKey) {
          prevMonthWonMrr += mrr;
        }
      }
      continue;
    }

    if (AM_LOST_STATUSES.has(status)) {
      const lostDate = resolveSignedDate(lead);
      if (lostDate && toSydneyMonthKey(lostDate) === currentMonthKey) {
        closedLostThisMonthCount += 1;
      }
      continue;
    }

    if (!AM_OPEN_PIPELINE_STATUSES.has(status)) {
      continue;
    }

    openPipelineMrr += mrr;
    openPipelineCount += 1;
    const prob = AM_STAGE_PROBABILITIES[status] ?? 0.25;
    weightedForecastMrr += mrr * prob;
  }

  const targetMrr =
    typeof targetAm?.monthlyMrrTarget === 'number' && targetAm.monthlyMrrTarget > 0
      ? targetAm.monthlyMrrTarget
      : null;
  const targetPct = targetMrr ? Math.round((wonThisMonthMrr / targetMrr) * 100) : null;
  const wonDeltaPct =
    prevMonthWonMrr > 0
      ? Math.round(((wonThisMonthMrr - prevMonthWonMrr) / prevMonthWonMrr) * 100)
      : null;

  const closedTotalCount = wonThisMonthCount + closedLostThisMonthCount;
  const winRatePct =
    closedTotalCount > 0 ? Math.round((wonThisMonthCount / closedTotalCount) * 100) : null;

  const revenueSeries: AmRevenueMonthPoint[] = monthKeys.map((mk) => ({
    monthKey: mk,
    label: getMonthLabel(mk),
    mrr: Math.round(monthlyMrrMap.get(mk) || 0),
    isCurrent: mk === currentMonthKey,
  }));

  // 2. Pipeline by Stage (no cancellation-requested stages)
  const stageBuckets = [
    { stage: 'Appointment Booked', match: (s: string) => s === 'Appointment Booked' },
    { stage: 'Quote Sent', match: (s: string) => s === 'Quote Sent' },
    { stage: 'Trialing ShipMate', match: (s: string) => s === 'Trialing ShipMate' },
    { stage: 'Trialing LocalMile', match: (s: string) => s === 'Trialing LocalMile' || s === 'Free Trial' || s === 'Trialing' },
    { stage: 'Signed (This Month)', match: (s: string) => AM_SIGNED_STATUSES.has(s) },
  ];

  const rawStages = stageBuckets.map((bucket) => {
    let count = 0;
    let mrr = 0;
    for (const lead of amLeads) {
      const s = (lead.status || '').trim();
      if (!bucket.match(s)) continue;
      if (bucket.stage === 'Signed (This Month)') {
        const sd = resolveSignedDate(lead);
        if (!sd || toSydneyMonthKey(sd) !== currentMonthKey) continue;
      }
      count += 1;
      mrr += calculateMonthlyValue(lead, true);
    }
    return { stage: bucket.stage, count, mrr: Math.round(mrr) };
  });

  const maxStageMrr = Math.max(1, ...rawStages.map((r) => r.mrr));
  const pipelineStages: AmStageFunnelRow[] = rawStages.map((r) => ({
    ...r,
    pctOfMax: r.mrr > 0 ? Math.max(6, Math.round((r.mrr / maxStageMrr) * 100)) : 0,
  }));

  // 3. Today's Tasks & Appointments ONLY (signed-in/effective AM, due today in Sydney)
  const todayItems: AmTodayItem[] = [];
  const amLeadMap = new Map<string, Lead>(amLeads.map((l) => [l.id, l]));
  const seenApptKeys = new Set<string>();

  for (const lead of amLeads) {
    if (Array.isArray(lead.tasks)) {
      for (const task of lead.tasks) {
        const due = parseToDate(task.dueDate);
        if (!due) continue;
        if (getSydneyDateString(due) !== todayStr) continue;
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
    const lead = amLeadMap.get(leadId);
    if (!lead) continue;
    const start = parseToDate(appt.duedate || appt.starttime);
    if (!start || getSydneyDateString(start) !== todayStr) continue;
    if (appt.appointmentStatus === 'Cancelled') continue;
    const key = `${leadId}-${appt.id || appt.starttime}`;
    if (seenApptKeys.has(key)) continue;
    seenApptKeys.add(key);
    const { minutes, label } = getTimeMinutesAndLabel(start, appt.starttime);
    todayItems.push({
      id: `appt-${key}`,
      kind: 'appointment',
      leadId,
      companyName: lead.companyName,
      title: appt.appointmentStatus ? `Appointment (${appt.appointmentStatus})` : 'Scheduled appointment',
      timeLabel: label,
      sortMinutes: minutes,
      isCompleted: appt.appointmentStatus === 'Completed',
    });
  }

  todayItems.sort((a, b) => a.sortMinutes - b.sortMinutes);

  // 4. Team Leaderboard (all Account Managers, highlighting targetAm)
  const amUsers = users.filter((u) => !u.disabled && isAccountManagerUser(u));
  const leaderboard: AmLeaderboardRow[] = amUsers
    .map((u) => {
      let wonMrr = 0;
      let signedCount = 0;
      for (const lead of nonCancelledLeads) {
        if (!AM_SIGNED_STATUSES.has((lead.status || '').trim())) continue;
        if (!doesLeadBelongToAm(lead, u)) continue;
        const sd = resolveSignedDate(lead);
        if (!sd || toSydneyMonthKey(sd) !== currentMonthKey) continue;
        wonMrr += calculateMonthlyValue(lead, true);
        signedCount += 1;
      }
      const uTarget = typeof u.monthlyMrrTarget === 'number' && u.monthlyMrrTarget > 0 ? u.monthlyMrrTarget : null;
      return {
        uid: u.uid,
        name: u.displayName || u.name || [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email,
        wonMrr: Math.round(wonMrr),
        signedCount,
        targetMrr: uTarget,
        quotaPct: uTarget ? Math.round((wonMrr / uTarget) * 100) : null,
        isCurrentAm: Boolean(targetAm && targetAm.uid === u.uid),
      };
    })
    .sort((a, b) => b.wonMrr - a.wonMrr || b.signedCount - a.signedCount);

  // 5. Closing Soon (next 21 days for targetAm, non-cancellation)
  const closingSoon: AmClosingSoonRow[] = [];
  const todayMidnight = new Date(`${todayStr}T00:00:00Z`).getTime();

  for (const lead of amLeads) {
    const status = (lead.status || '').trim();
    if (AM_SIGNED_STATUSES.has(status) || AM_LOST_STATUSES.has(status)) continue;
    const isEligibleStage = AM_TRIALING_STATUSES.has(status) || status === 'Quote Sent';
    if (!isEligibleStage) continue;

    const rawTarget =
      lead.expectedCloseDate ||
      (lead.discoveryData as any)?.trialEndDate ||
      lead.followUpDate;
    const targetDate = parseToDate(rawTarget);
    if (!targetDate) continue;

    const targetStr = getSydneyDateString(targetDate);
    const targetMidnight = new Date(`${targetStr}T00:00:00Z`).getTime();
    const daysRemaining = Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
    if (daysRemaining < 0 || daysRemaining > 21) continue;

    closingSoon.push({
      leadId: lead.id,
      companyName: lead.companyName,
      franchisee: lead.franchisee || 'Unassigned',
      status,
      mrr: Math.round(calculateMonthlyValue(lead, true)),
      targetDate: targetStr,
      targetDateLabel: daysRemaining === 0 ? 'Today' : daysRemaining === 1 ? 'Tomorrow' : `In ${daysRemaining}d`,
      daysRemaining,
    });
  }

  closingSoon.sort((a, b) => a.daysRemaining - b.daysRemaining || b.mrr - a.mrr);

  return {
    kpis: {
      wonThisMonthMrr: Math.round(wonThisMonthMrr),
      wonThisMonthCount,
      prevMonthWonMrr: Math.round(prevMonthWonMrr),
      wonDeltaPct,
      targetMrr,
      targetPct,
      openPipelineMrr: Math.round(openPipelineMrr),
      openPipelineCount,
      weightedForecastMrr: Math.round(weightedForecastMrr),
      winRatePct,
      closedWonCount: wonThisMonthCount,
      closedTotalCount,
    },
    revenueSeries,
    pipelineStages,
    todayItems,
    leaderboard,
    closingSoon: closingSoon.slice(0, 10),
  };
}
