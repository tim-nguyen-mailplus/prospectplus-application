import {
  AccountsEnquiry,
  AccountsEnquiryColor,
  AccountsEnquiryOwner,
  AccountsEnquiryStatus,
  AccountsEnquiryType,
  AccountsEnquiryTypeConfig,
  AccountsEnquiryTypeDefaultTrack,
  MultiCustomerRole,
  StraightToSarahReason,
  WeeklyEnquiryReportMetrics,
} from './accounts-enquiry-types';
import { replaceTemplatePlaceholders } from './template-replacer';

export const DEFAULT_OFFERED_FUEL_SURCHARGE_RATE = 22.8;
export const DEFAULT_CURRENT_FUEL_SURCHARGE_RATE = 32.8;
export const HIGH_VALUE_THRESHOLD_MONTHLY_SPEND = 500;
export const THREE_DAY_REMINDER_MS = 3 * 24 * 60 * 60 * 1000;

export const ENQUIRY_TYPE_LABELS: Record<string, string> = {
  fuel_surcharge: 'Fuel Surcharge',
  admin_fee: 'Account Admin Fee ($9.00)',
  rate_dispute: 'Service Rate / Pricing Query',
  incorrect_quantity: 'Incorrect Quantity / Volume',
  extra_charges: 'Extra Bag / Package / Ad-hoc Charge',
  missing_service_credit: 'Missed Service / Credit Request',
  invoice_copy_billing_details: 'Invoice Copy / PO# / Billing Details',
  payment_terms_arrangement: 'Payment Terms / Arrangement',
  short_pay: 'Short-Pay / Partial Payment',
  duplicate_or_cancelled_billing: 'Billed After Cancellation / Duplicate',
  invoicing_general: 'General Invoicing Question',
  terms_enquiry: 'Payment Terms',
  other: 'Other',
};

export const FRANCHISEE_CHASE_ENQUIRY_TYPES = new Set<string>([
  'missing_service_credit',
  'extra_charges',
  'rate_dispute',
  'incorrect_quantity',
]);

export const DEFAULT_ENQUIRY_TYPE_CONFIGS: Array<
  Omit<AccountsEnquiryTypeConfig, 'id' | 'createdAt' | 'updatedAt'>
> = Object.entries(ENQUIRY_TYPE_LABELS).map(([key, label], index) => {
  let defaultTrack: AccountsEnquiryTypeDefaultTrack = 'accounts';
  if (key === 'short_pay' || key === 'terms_enquiry') {
    defaultTrack = 'cs';
  } else if (FRANCHISEE_CHASE_ENQUIRY_TYPES.has(key)) {
    defaultTrack = 'franchisee_chase';
  }
  return {
    key,
    label,
    defaultTrack,
    triggersSarahEscalation: key === 'short_pay' || key === 'terms_enquiry',
    requiresFranchiseeChase: FRANCHISEE_CHASE_ENQUIRY_TYPES.has(key),
    active: true,
    isSystem: true,
    sortOrder: index + 1,
  };
});

export function getEnquiryTypes(
  enquiry: Pick<AccountsEnquiry, 'enquiryType' | 'enquiryTypes'>
): string[] {
  if (Array.isArray(enquiry.enquiryTypes) && enquiry.enquiryTypes.length > 0) {
    return Array.from(new Set(enquiry.enquiryTypes.filter(Boolean)));
  }
  return enquiry.enquiryType ? [enquiry.enquiryType] : ['other'];
}

export function getEnquiryTypeLabel(
  typeKey: string,
  customMap?: Record<string, string>
): string {
  return customMap?.[typeKey] || ENQUIRY_TYPE_LABELS[typeKey] || typeKey;
}

export const STRAIGHT_TO_SARAH_LABELS: Record<StraightToSarahReason, string> = {
  request_cancellation: 'Request Cancellation',
  request_service_change: 'Request Service Change',
  cancelling: 'Cancelling Service',
  competitor: 'Competitor Mentioned',
  terms: 'Payment Terms Issue',
  short_pay: 'Short-Paying Invoice',
  high_value_500_plus: '$500+ Account',
};

export interface StatusMetadata {
  label: string;
  owner: AccountsEnquiryOwner;
  colorCode: AccountsEnquiryColor;
  badgeClass: string;
  rowClass: string;
}

export const STATUS_METADATA_MAP: Record<AccountsEnquiryStatus, StatusMetadata> = {
  logged_not_actioned: {
    label: 'Not Actioned',
    owner: 'Accounts',
    colorCode: 'slate',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    rowClass: 'bg-slate-50/70',
  },
  logged_explaining: {
    label: 'Waiting on Customer',
    owner: 'Accounts',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40',
  },
  resolved_full_rate: {
    label: 'Saved (Current Rate)',
    owner: 'Accounts',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    rowClass: 'bg-emerald-50/75 hover:bg-emerald-100/60',
  },
  offer_sent: {
    label: 'Waiting on Customer (Offer Sent)',
    owner: 'Accounts',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    rowClass: 'bg-amber-50/55 hover:bg-amber-100/50',
  },
  offer_applied: {
    label: 'Saved (Lower Rate)',
    owner: 'Accounts',
    colorCode: 'teal',
    badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-300',
    rowClass: 'bg-cyan-50/75 hover:bg-cyan-100/60',
  },
  sarah_followup: {
    label: 'CS Follow-up',
    owner: 'Sarah',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40',
  },
  franchisee_followup: {
    label: 'Waiting on Franchisee',
    owner: 'Franchisee',
    colorCode: 'amber',
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    rowClass: 'bg-orange-50/45',
  },
  sarah_cancellation_risk: {
    label: 'CS Escalated (Pending)',
    owner: 'Sarah',
    colorCode: 'red',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    rowClass: 'bg-rose-50/85 hover:bg-rose-100/70',
  },
  am_followup: {
    label: 'Escalated to AM',
    owner: 'AM',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    rowClass: 'bg-amber-50/70 hover:bg-amber-100/60',
  },
  saved: {
    label: 'Saved (Same Rate)',
    owner: 'Sarah',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rowClass: 'bg-emerald-50/50',
  },
  saved_service_change: {
    label: 'Saved (Service Change)',
    owner: 'Sarah',
    colorCode: 'blue',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
    rowClass: 'bg-sky-50/50',
  },
  service_change_completed: {
    label: 'Change of Service',
    owner: 'Sarah',
    colorCode: 'indigo',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    rowClass: 'bg-indigo-50/50',
  },
  closed_credit_issued: {
    label: 'Closed (Credit Issued)',
    owner: 'Accounts',
    colorCode: 'teal',
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-300',
    rowClass: 'bg-teal-50/75 hover:bg-teal-100/60',
  },
  closed_no_change: {
    label: 'Closed (No Change)',
    owner: 'Accounts',
    colorCode: 'slate',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    rowClass: 'bg-slate-50/70',
  },
  cancelled: {
    label: 'Processed for Cancellation',
    owner: 'Sarah',
    colorCode: 'red',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    rowClass: 'bg-rose-50/60',
  },
};

export const FINAL_CLOSED_STATUSES: AccountsEnquiryStatus[] = [
  'resolved_full_rate',
  'offer_applied',
  'saved',
  'saved_service_change',
  'service_change_completed',
  'closed_credit_issued',
  'closed_no_change',
  'cancelled',
];

export function isOpenEnquiry(enquiry: Pick<AccountsEnquiry, 'status'>): boolean {
  return !FINAL_CLOSED_STATUSES.includes(enquiry.status);
}

/**
 * Returns true when the team is waiting on a franchisee to reply/respond,
 * either as the primary status or via an active Finance franchisee-chase track.
 */
export function isWaitingOnFranchisee(
  enquiry: Pick<AccountsEnquiry, 'status' | 'financeFranchiseeTrack'>
): boolean {
  return (
    enquiry.status === 'franchisee_followup' ||
    Boolean(
      enquiry.financeFranchiseeTrack?.enabled &&
        enquiry.financeFranchiseeTrack.status !== 'resolved'
    )
  );
}

/**
 * Returns true when the team is waiting on the customer to reply/respond
 * (e.g. after sending an explanation or fuel surcharge offer).
 */
export function isWaitingOnCustomer(
  enquiry: Pick<AccountsEnquiry, 'status'>
): boolean {
  return enquiry.status === 'logged_explaining' || enquiry.status === 'offer_sent';
}

/**
 * Returns true when an enquiry is actively shared/handled by both CS and Finance.
 */
export function isDualTeamEnquiry(
  enquiry: Pick<AccountsEnquiry, 'isParallelOwnership' | 'csTrack' | 'financeFranchiseeTrack' | 'amTrack'>
): boolean {
  const activeCount =
    (enquiry.csTrack?.enabled ? 1 : 0) +
    (enquiry.financeFranchiseeTrack?.enabled ? 1 : 0) +
    (enquiry.amTrack?.enabled ? 1 : 0);
  return Boolean(enquiry.isParallelOwnership || activeCount >= 2);
}

/**
 * Formats the multi-hop escalation chain (e.g. "Accounts → Sarah → AM (John Doe)").
 */
export function getEscalationChainLabel(
  enquiry: Pick<
    AccountsEnquiry,
    'isStraightToSarah' | 'csTrack' | 'amTrack' | 'assignedCsUserName' | 'accountManager' | 'csRequestDocId' | 'status'
  >
): string | undefined {
  const hasCs = Boolean(
    enquiry.csTrack?.enabled ||
      enquiry.isStraightToSarah ||
      enquiry.csRequestDocId ||
      enquiry.status === 'sarah_cancellation_risk' ||
      enquiry.status === 'sarah_followup'
  );
  const hasAm = Boolean(enquiry.amTrack?.enabled || enquiry.status === 'am_followup');
  if (!hasCs && !hasAm) return undefined;

  const parts = ['Accounts'];
  if (hasCs) {
    const csName = enquiry.csTrack?.assignedToName || enquiry.assignedCsUserName || 'Sarah';
    const shortCs = csName.toLowerCase().includes('sarah') ? 'Sarah' : csName;
    parts.push(shortCs);
  }
  if (hasAm) {
    const amName = enquiry.amTrack?.assignedToName || enquiry.accountManager;
    parts.push(amName ? `AM (${amName})` : 'AM');
  }
  return parts.join(' → ');
}

/**
 * Resolves the actual user name handling (or who closed/logged) an enquiry.
 */
export function getEnquiryOwnerUserName(
  enquiry: Pick<
    AccountsEnquiry,
    | 'owner'
    | 'currentHandler'
    | 'assignedCsUserName'
    | 'accountManager'
    | 'amTrack'
    | 'ppPic'
    | 'loggedBy'
    | 'closedBy'
    | 'closedAt'
  >
): string | undefined {
  const candidate = enquiry.closedAt
    ? enquiry.closedBy || enquiry.currentHandler || enquiry.ppPic || enquiry.loggedBy
    : enquiry.owner === 'AM'
      ? enquiry.amTrack?.assignedToName || enquiry.accountManager || enquiry.currentHandler || enquiry.ppPic || enquiry.loggedBy
      : enquiry.owner === 'Sarah'
        ? enquiry.assignedCsUserName || enquiry.currentHandler || enquiry.ppPic || enquiry.loggedBy
        : enquiry.currentHandler || enquiry.ppPic || enquiry.loggedBy;
  const trimmed = candidate?.trim();
  if (!trimmed || trimmed === enquiry.owner) return undefined;
  return trimmed;
}

/**
 * Formats the owner label with the actual user name when available, e.g. "Accounts (Jane Doe)".
 */
export function formatOwnerWithUserName(
  ownerLabel: string,
  userName?: string
): string {
  if (!userName || userName === ownerLabel) return ownerLabel;
  return `${ownerLabel} (${userName})`;
}

/**
 * Returns true if an enquiry had an initial email sent while logging,
 * remains open in an Accounts/awaiting-response state, has had no subsequent
 * action for at least 3 days (72 hours), and has not yet received a reminder.
 */
export function isEligibleForThreeDayReminder(
  enquiry: Pick<
    AccountsEnquiry,
    | 'status'
    | 'createdAt'
    | 'updatedAt'
    | 'initialEmailSentAt'
    | 'standardTemplateSentAt'
    | 'offerSentAt'
    | 'offerDecision'
    | 'threeDayReminderSentAt'
    | 'sarahFollowUpAttempts'
    | 'emailsSent'
    | 'timeline'
  >,
  now: Date = new Date()
): boolean {
  if (enquiry.threeDayReminderSentAt) return false;
  if (!isOpenEnquiry(enquiry)) return false;

  // Already handed off to CS/Franchisee follow-up or cancellation risk
  if (
    enquiry.status === 'sarah_followup' ||
    enquiry.status === 'franchisee_followup' ||
    enquiry.status === 'sarah_cancellation_risk'
  ) {
    return false;
  }

  // Must have had an initial email sent while logging
  const createdMs = new Date(enquiry.createdAt).getTime();
  let initialEmailMs = enquiry.initialEmailSentAt
    ? new Date(enquiry.initialEmailSentAt).getTime()
    : NaN;

  if (Number.isNaN(initialEmailMs)) {
    const firstEmailAt =
      enquiry.emailsSent?.[0]?.sentAt ||
      enquiry.standardTemplateSentAt ||
      enquiry.offerSentAt;
    if (firstEmailAt && !Number.isNaN(createdMs)) {
      const firstMs = new Date(firstEmailAt).getTime();
      if (!Number.isNaN(firstMs) && Math.abs(firstMs - createdMs) <= 5 * 60 * 1000) {
        initialEmailMs = firstMs;
      }
    }
  }

  if (Number.isNaN(initialEmailMs)) return false;

  // Must have had NO subsequent action since the initial email
  if (enquiry.offerDecision) return false;
  if ((enquiry.sarahFollowUpAttempts?.length || 0) > 0) return false;
  if ((enquiry.emailsSent?.length || 0) > 1) return false;

  const timelineLatestMs = (enquiry.timeline || []).reduce((max, entry) => {
    const t = new Date(entry.timestamp).getTime();
    return !Number.isNaN(t) && t > max ? t : max;
  }, 0);
  const updatedMs = new Date(enquiry.updatedAt).getTime();
  const lastActivityMs = Math.max(
    initialEmailMs,
    Number.isNaN(updatedMs) ? 0 : updatedMs,
    timelineLatestMs
  );

  // If any activity occurred more than 5 minutes after the initial email, action was taken
  if (lastActivityMs - initialEmailMs > 5 * 60 * 1000) {
    return false;
  }

  return now.getTime() - initialEmailMs >= THREE_DAY_REMINDER_MS;
}

/**
 * Returns true when an open enquiry awaiting customer reply/confirmation has had
 * no outbound follow-up for at least 3 working days (excluding weekends).
 */
export function getCustomerFollowUpDueInfo(
  enquiry: Pick<
    AccountsEnquiry,
    | 'status'
    | 'offerDecision'
    | 'offerSentAt'
    | 'standardTemplateSentAt'
    | 'firstAccountsReplyAt'
    | 'emailsSent'
    | 'updatedAt'
  >,
  now: Date = new Date()
): {
  isDue: boolean;
  workingDaysSinceLastContact: number | null;
  lastContactAt?: string;
} {
  if (!isOpenEnquiry(enquiry)) {
    return { isDue: false, workingDaysSinceLastContact: null };
  }
  if (
    enquiry.status === 'sarah_followup' ||
    enquiry.status === 'franchisee_followup' ||
    enquiry.status === 'sarah_cancellation_risk'
  ) {
    return { isDue: false, workingDaysSinceLastContact: null };
  }
  if (enquiry.offerDecision) {
    return { isDue: false, workingDaysSinceLastContact: null };
  }

  const emailDates = (enquiry.emailsSent || []).map((e) => e.sentAt);
  const candidates = [
    ...emailDates,
    enquiry.offerSentAt,
    enquiry.standardTemplateSentAt,
    enquiry.firstAccountsReplyAt,
  ]
    .filter((d): d is string => Boolean(d))
    .filter((d) => !Number.isNaN(new Date(d).getTime()))
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime());

  const lastContactAt = candidates[0];
  if (!lastContactAt) {
    return { isDue: false, workingDaysSinceLastContact: null };
  }

  const workingDaysSinceLastContact = calculateWorkingDaysBetween(
    lastContactAt,
    now.toISOString()
  );
  const isDue =
    workingDaysSinceLastContact !== null && workingDaysSinceLastContact >= 3;

  return {
    isDue,
    workingDaysSinceLastContact,
    lastContactAt,
  };
}

export interface EnquiryNoActionStatus {
  /** True when no first reply/action has been recorded and 24h+ or 1+ working day has elapsed. */
  awaitingReplyUrgent: boolean;
  /** True when no first reply/action has been recorded and 3+ working days have elapsed. */
  noAction3PlusWorkingDays: boolean;
  /** Working days elapsed since first customer contact while awaiting first reply, or null if already replied/closed. */
  workingDaysWaiting: number | null;
}

/**
 * Computes whether an open enquiry is still awaiting its first reply/action
 * and whether it has breached the 24h/1wd urgent or 3+ working-day no-action SLA.
 */
export function getEnquiryNoActionStatus(
  row: {
    status: AccountsEnquiryStatus;
    workingDaysToReply?: number | null;
    firstCustomerContactAt?: string;
    firstAccountsReplyAt?: string;
    emailsSent?: Array<{ sentAt?: string }>;
    createdAt?: string;
    closedAt?: string;
    resolvedAt?: string;
    daysOpen?: number | null;
  },
  now: Date = new Date()
): EnquiryNoActionStatus {
  if (!isOpenEnquiry(row)) {
    return {
      awaitingReplyUrgent: false,
      noAction3PlusWorkingDays: false,
      workingDaysWaiting: null,
    };
  }

  const firstContactAt = row.firstCustomerContactAt || row.createdAt;
  const resolvedWorkingDaysToReply =
    row.workingDaysToReply !== undefined
      ? row.workingDaysToReply
      : calculateWorkingDaysBetween(
          firstContactAt,
          row.firstAccountsReplyAt ||
            row.emailsSent?.[0]?.sentAt ||
            row.closedAt ||
            row.resolvedAt
        );

  if (resolvedWorkingDaysToReply !== null) {
    return {
      awaitingReplyUrgent: false,
      noAction3PlusWorkingDays: false,
      workingDaysWaiting: null,
    };
  }

  const contactMs = firstContactAt
    ? new Date(firstContactAt).getTime()
    : NaN;
  const hoursSinceContact = !Number.isNaN(contactMs)
    ? (now.getTime() - contactMs) / (1000 * 60 * 60)
    : 0;
  const workingDaysWaiting = firstContactAt
    ? calculateWorkingDaysBetween(firstContactAt, now.toISOString())
    : row.daysOpen ?? null;

  const noAction3PlusWorkingDays =
    workingDaysWaiting !== null && workingDaysWaiting >= 3;
  const awaitingReplyUrgent =
    noAction3PlusWorkingDays ||
    hoursSinceContact >= 24 ||
    (workingDaysWaiting !== null && workingDaysWaiting >= 1);

  return {
    awaitingReplyUrgent,
    noAction3PlusWorkingDays,
    workingDaysWaiting,
  };
}

export function isNotActionedEnquiry(
  enquiry: Pick<
    AccountsEnquiry,
    'status' | 'standardTemplateSentAt' | 'offerSentAt' | 'sarahFollowUpAttempts'
  >
): boolean {
  if (enquiry.status === 'logged_not_actioned') return true;
  if (
    enquiry.status === 'logged_explaining' &&
    !enquiry.standardTemplateSentAt &&
    !enquiry.offerSentAt &&
    (!enquiry.sarahFollowUpAttempts || enquiry.sarahFollowUpAttempts.length === 0)
  ) {
    return true;
  }
  return false;
}

export function getStatusMetadata(
  status: AccountsEnquiryStatus,
  sarahAttemptCount = 0
): StatusMetadata {
  const base = STATUS_METADATA_MAP[status] || STATUS_METADATA_MAP.logged_explaining;
  if (status === 'sarah_followup' && sarahAttemptCount > 0) {
    return {
      ...base,
      label: `Sarah Follow-up (${Math.min(sarahAttemptCount, 3)}/3)`,
    };
  }
  return base;
}

/**
 * Evaluates whether an enquiry must skip Accounts explanation/offer
 * and go straight to Sarah based on workflow rules:
 * Cancelling, Competitor, Terms, Short-pay, or $500+ account.
 */
export function evaluateStraightToSarah(input: {
  monthlySpend?: number;
  enquiryType?: AccountsEnquiryType;
  enquiryTypes?: AccountsEnquiryType[];
  explicitReasons?: StraightToSarahReason[];
  typeConfigs?: AccountsEnquiryTypeConfig[];
}): {
  isStraightToSarah: boolean;
  isHighValue500Plus: boolean;
  reasons: StraightToSarahReason[];
} {
  const reasons = new Set<StraightToSarahReason>(input.explicitReasons || []);
  const monthlySpend = Number(input.monthlySpend || 0);
  const isHighValue500Plus = monthlySpend >= HIGH_VALUE_THRESHOLD_MONTHLY_SPEND;

  const selectedTypes =
    input.enquiryTypes && input.enquiryTypes.length > 0
      ? input.enquiryTypes
      : input.enquiryType
      ? [input.enquiryType]
      : [];

  if (isHighValue500Plus) {
    reasons.add('high_value_500_plus');
  }
  if (selectedTypes.includes('short_pay')) {
    reasons.add('short_pay');
  }
  if (selectedTypes.includes('terms_enquiry')) {
    reasons.add('terms');
  }
  if (input.typeConfigs) {
    for (const key of selectedTypes) {
      const cfg = input.typeConfigs.find((t) => t.key === key);
      if (cfg?.triggersSarahEscalation || cfg?.defaultTrack === 'cs' || cfg?.defaultTrack === 'dual') {
        reasons.add('request_service_change');
      }
    }
  }

  const reasonList = Array.from(reasons);
  return {
    isStraightToSarah: reasonList.length > 0,
    isHighValue500Plus,
    reasons: reasonList,
  };
}

export function evaluateParallelTracks(input: {
  enquiryTypes: string[];
  typeConfigs?: AccountsEnquiryTypeConfig[];
  isSarahEscalated: boolean;
  enableFinanceChaseAlongsideCs?: boolean;
}): {
  needsCsTrack: boolean;
  needsFinanceFranchiseeTrack: boolean;
  isParallelOwnership: boolean;
  financeChaseReasons: string[];
} {
  const financeChaseReasons: string[] = [];
  for (const key of input.enquiryTypes) {
    const cfg = input.typeConfigs?.find((t) => t.key === key);
    if (
      cfg?.requiresFranchiseeChase ||
      cfg?.defaultTrack === 'franchisee_chase' ||
      cfg?.defaultTrack === 'dual' ||
      FRANCHISEE_CHASE_ENQUIRY_TYPES.has(key)
    ) {
      financeChaseReasons.push(key);
    }
  }

  const needsCsTrack = input.isSarahEscalated;
  const needsFinanceFranchiseeTrack =
    Boolean(input.enableFinanceChaseAlongsideCs) || financeChaseReasons.length > 0;

  return {
    needsCsTrack,
    needsFinanceFranchiseeTrack,
    isParallelOwnership: needsCsTrack && needsFinanceFranchiseeTrack,
    financeChaseReasons,
  };
}

/**
 * Estimates monthly dollar concession when a customer moves from their current
 * fuel surcharge rate (e.g. 32.8%) to the offered rate (e.g. 22.8%).
 */
export function estimateMonthlyConcessionDollars(
  monthlySpend: number,
  previousRatePercent: number,
  appliedRatePercent: number
): number {
  if (!monthlySpend || monthlySpend <= 0) return 0;
  const diffPoints = Math.max(0, previousRatePercent - appliedRatePercent);
  if (diffPoints <= 0) return 0;
  return Number(((monthlySpend * diffPoints) / 100).toFixed(2));
}

/**
 * Counts Mon-Fri working days elapsed between two ISO timestamps/dates.
 * Same-day replies return 0.
 */
export function calculateWorkingDaysBetween(
  startIso?: string,
  endIso?: string
): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;

  const startDay = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())
  );
  const endDay = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate())
  );
  if (endDay.getTime() <= startDay.getTime()) return 0;

  let count = 0;
  const cursor = new Date(startDay);
  while (cursor.getTime() < endDay.getTime()) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      count += 1;
    }
  }
  return count;
}

export function calculateCalendarDaysBetween(
  startIso?: string,
  endIso?: string
): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diffMs = Math.max(0, end.getTime() - start.getTime());
  return Math.floor(diffMs / (24 * 60 * 60 * 1000));
}

export function deriveAveInvValueExFuelGst(
  monthlySpendIncGst: number,
  currentRatePercent = DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
): number {
  if (!monthlySpendIncGst || monthlySpendIncGst <= 0) return 0;
  const exGst = monthlySpendIncGst / 1.1;
  const divisor = 1 + Math.max(0, currentRatePercent) / 100;
  return Number((exGst / divisor).toFixed(2));
}

export function deriveSurchargeBilledEst(
  aveInvValueExFuelGst: number,
  currentRatePercent = DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
): number {
  if (!aveInvValueExFuelGst || aveInvValueExFuelGst <= 0) return 0;
  return Number(((aveInvValueExFuelGst * Math.max(0, currentRatePercent)) / 100).toFixed(2));
}

/**
 * Aggregates weekly metrics for the Accounts Enquiries report:
 * - Enquiries received (channel & type breakdown)
 * - Resolved at full rate
 * - What we have conceded (22.8% / 10% offers applied)
 * - What is at risk (Red cancellation risks + pending Sarah/Franchisee follow-ups)
 * - Saved vs Cancelled outcomes
 */
export function calculateWeeklyEnquiryMetrics(
  enquiries: AccountsEnquiry[],
  periodStart: string,
  periodEnd: string
): WeeklyEnquiryReportMetrics {
  const startMs = new Date(periodStart).getTime();
  const endMs = new Date(periodEnd).getTime();

  const inPeriod = enquiries.filter((item) => {
    const createdMs = new Date(item.createdAt).getTime();
    if (Number.isNaN(createdMs)) return false;
    return createdMs >= startMs && createdMs <= endMs;
  });

  const byChannel = { phone: 0, email: 0 };
  const byType = { fuelSurcharge: 0, otherInvoicing: 0 };

  let resolvedFullCount = 0;
  let resolvedFullMrr = 0;

  const concededAccounts: WeeklyEnquiryReportMetrics['conceded']['accounts'] = [];
  let concededTotal = 0;

  const atRiskAccounts: WeeklyEnquiryReportMetrics['atRisk']['accounts'] = [];
  let atRiskTotalMrr = 0;
  let straightToSarahCount = 0;
  let sarahFollowUpCount = 0;
  let franchiseeFollowUpCount = 0;
  let cancellationRiskCount = 0;
  let amEscalatedCount = 0;

  let savedCount = 0;
  let savedMonthlyRevenue = 0;
  let cancelledCount = 0;
  let cancelledMonthlyRevenue = 0;

  let notActionedCount = 0;
  let openInProgressCount = 0;
  let closedCount = 0;
  const byOpenStage = {
    notActioned: 0,
    explaining: 0,
    offerSent: 0,
    sarahFollowup: 0,
    franchiseeFollowup: 0,
    csPending: 0,
    amFollowup: 0,
  };

  const outcomeBreakdown = {
    savedSameRate: { count: 0, mrr: 0 },
    savedLowerRate: { count: 0, mrr: 0 },
    savedServiceChange: { count: 0, mrr: 0 },
    changeOfService: { count: 0, mrr: 0 },
    processedCancellation: { count: 0, mrr: 0 },
  };

  const handlerMap = new Map<string, { openCount: number; mrrAtStake: number }>();
  const closerMap = new Map<
    string,
    { closedCount: number; savedCount: number; cancelledCount: number }
  >();
  const enquiryRows: WeeklyEnquiryReportMetrics['enquiryRows'] = [];
  const enquiryTypeMap = new Map<string, { count: number; mrr: number }>();
  let debtManagementSourcedCount = 0;
  let parallelOwnershipCount = 0;
  let totalOneOffCreditsIssued = 0;
  let totalOtherMonthlyReduction = 0;
  let totalEmailsSent = 0;

  for (const item of inPeriod) {
    if (item.channel === 'phone') byChannel.phone += 1;
    else byChannel.email += 1;

    const itemTypes = getEnquiryTypes(item);
    if (itemTypes.includes('fuel_surcharge')) byType.fuelSurcharge += 1;
    else byType.otherInvoicing += 1;

    const spend = Number(item.monthlySpend || 0);
    for (const t of itemTypes) {
      const etEntry = enquiryTypeMap.get(t) || { count: 0, mrr: 0 };
      etEntry.count += 1;
      etEntry.mrr += spend;
      enquiryTypeMap.set(t, etEntry);
    }
    if (item.source === 'debt_management') debtManagementSourcedCount += 1;
    if (item.isParallelOwnership) parallelOwnershipCount += 1;
    const currentHandler =
      item.currentHandler || item.assignedCsUserName || item.loggedBy || item.owner;

    if (isNotActionedEnquiry(item)) {
      notActionedCount += 1;
      byOpenStage.notActioned += 1;
    }

    if (isOpenEnquiry(item)) {
      openInProgressCount += 1;
      if (item.status === 'logged_explaining' && !isNotActionedEnquiry(item)) {
        byOpenStage.explaining += 1;
      } else if (item.status === 'offer_sent') {
        byOpenStage.offerSent += 1;
      } else if (item.status === 'sarah_followup') {
        byOpenStage.sarahFollowup += 1;
      } else if (item.status === 'franchisee_followup') {
        byOpenStage.franchiseeFollowup += 1;
      } else if (item.status === 'sarah_cancellation_risk') {
        byOpenStage.csPending += 1;
      } else if (item.status === 'am_followup') {
        byOpenStage.amFollowup += 1;
      }

      const existingHandler = handlerMap.get(currentHandler) || {
        openCount: 0,
        mrrAtStake: 0,
      };
      existingHandler.openCount += 1;
      existingHandler.mrrAtStake += spend;
      handlerMap.set(currentHandler, existingHandler);
    } else {
      closedCount += 1;
      const closer = item.closedBy || currentHandler || 'System';
      const existingCloser = closerMap.get(closer) || {
        closedCount: 0,
        savedCount: 0,
        cancelledCount: 0,
      };
      existingCloser.closedCount += 1;
      if (item.status === 'cancelled') {
        existingCloser.cancelledCount += 1;
      } else if (item.status !== 'closed_no_change') {
        existingCloser.savedCount += 1;
      }
      closerMap.set(closer, existingCloser);
    }

    if (item.status === 'resolved_full_rate') {
      resolvedFullCount += 1;
      resolvedFullMrr += spend;
      outcomeBreakdown.savedSameRate.count += 1;
      outcomeBreakdown.savedSameRate.mrr += spend;
    }

    if (item.status === 'offer_applied') {
      const prevRate = Number(
        item.currentFuelSurchargeRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
      );
      const appliedRate = Number(
        item.finalSurchargeRate !== undefined
          ? item.finalSurchargeRate
          : item.offeredFuelSurchargeRate !== undefined
          ? item.offeredFuelSurchargeRate
          : DEFAULT_OFFERED_FUEL_SURCHARGE_RATE
      );
      const aveExFuelGstForOffer =
        item.aveInvValueExFuelGst !== undefined
          ? Number(item.aveInvValueExFuelGst)
          : deriveAveInvValueExFuelGst(spend, prevRate);
      const concession = estimateMonthlyConcessionDollars(
        aveExFuelGstForOffer || spend,
        prevRate,
        appliedRate
      );
      concededTotal += concession;
      outcomeBreakdown.savedLowerRate.count += 1;
      outcomeBreakdown.savedLowerRate.mrr += spend;
      concededAccounts.push({
        id: item.id,
        companyName: item.companyName,
        franchisee: item.franchisee,
        monthlySpend: spend,
        previousRate: prevRate,
        appliedRate,
        estimatedMonthlyConcession: concession,
        offerAcceptedAt: item.offerAcceptedAt,
      });
    }

    if (
      item.status === 'sarah_cancellation_risk' ||
      item.status === 'sarah_followup' ||
      item.status === 'franchisee_followup' ||
      item.status === 'am_followup'
    ) {
      atRiskTotalMrr += spend;
      if (item.isStraightToSarah) straightToSarahCount += 1;
      if (item.status === 'sarah_followup') sarahFollowUpCount += 1;
      if (item.status === 'franchisee_followup') franchiseeFollowUpCount += 1;
      if (item.status === 'sarah_cancellation_risk') cancellationRiskCount += 1;
      if (item.status === 'am_followup' || item.amTrack?.enabled) amEscalatedCount += 1;

      atRiskAccounts.push({
        id: item.id,
        companyName: item.companyName,
        franchisee: item.franchisee,
        monthlySpend: spend,
        status: item.status,
        owner: item.owner,
        reasons: item.straightToSarahReasons || [],
        createdAt: item.createdAt,
      });
    }

    if (item.status === 'saved') {
      savedCount += 1;
      savedMonthlyRevenue += spend;
      outcomeBreakdown.savedSameRate.count += 1;
      outcomeBreakdown.savedSameRate.mrr += spend;
    }

    if (item.status === 'saved_service_change') {
      savedCount += 1;
      savedMonthlyRevenue += spend;
      outcomeBreakdown.savedServiceChange.count += 1;
      outcomeBreakdown.savedServiceChange.mrr += spend;
    }

    if (item.status === 'service_change_completed') {
      outcomeBreakdown.changeOfService.count += 1;
      outcomeBreakdown.changeOfService.mrr += spend;
    }

    if (item.status === 'cancelled') {
      cancelledCount += 1;
      cancelledMonthlyRevenue += spend;
      outcomeBreakdown.processedCancellation.count += 1;
      outcomeBreakdown.processedCancellation.mrr += spend;
    }

    const meta = getStatusMetadata(item.status, item.sarahFollowUpAttempts?.length || 0);
    const rawEmails = Array.isArray(item.emailsSent) && item.emailsSent.length > 0
      ? item.emailsSent
      : [
          ...(item.standardTemplateSentAt
            ? [{
                id: 'legacy-std',
                template: 'standard_explanation' as const,
                templateLabel: 'Standard Explanation',
                campaignName: 'Fuel Surcharge Templates',
                to: item.contactEmail || '',
                subject: 'Fuel Surcharge & Invoicing Enquiry',
                sentAt: item.standardTemplateSentAt,
                sentBy: item.loggedBy,
              }]
            : []),
          ...(item.offerSentAt
            ? [{
                id: 'legacy-offer',
                template: 'offer_22_8' as const,
                templateLabel: `Reduced Rate Offer (${item.offeredFuelSurchargeRate}%)`,
                campaignName: 'Fuel Surcharge Templates',
                to: item.contactEmail || '',
                subject: 'Special Fuel Surcharge Rate Offer',
                sentAt: item.offerSentAt,
                sentBy: item.loggedBy,
              }]
            : []),
          ...(item.offerAcceptedAt && item.staffNotifiedAt
            ? [{
                id: 'legacy-confirm',
                template: 'offer_accepted_confirmation' as const,
                templateLabel: 'Offer Accepted Confirmation',
                campaignName: 'Fuel Surcharge Templates',
                to: item.contactEmail || '',
                subject: 'Fuel Surcharge Updated',
                sentAt: item.offerAcceptedAt,
                sentBy: item.closedBy || item.loggedBy,
              }]
            : []),
        ];
    // Report emails under "Fuel Surcharge Templates" as well as CS outreach emails
    const emailsSent = rawEmails.filter(
      (em) =>
        em.campaignName === 'Fuel Surcharge Templates' ||
        em.template === 'standard_explanation' ||
        em.template === 'offer_22_8' ||
        em.template === 'offer_accepted_confirmation' ||
        em.template === 'cs_outreach'
    );
    totalEmailsSent += emailsSent.length;

    const isFuelSurcharge = itemTypes.includes('fuel_surcharge');
    const prevRate = Number(
      item.currentFuelSurchargeRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
    );
    const aveExFuelGst =
      item.aveInvValueExFuelGst !== undefined
        ? Number(item.aveInvValueExFuelGst)
        : deriveAveInvValueExFuelGst(spend, prevRate);
    const surchargeBilledEst =
      item.surchargeBilledEst !== undefined
        ? Number(item.surchargeBilledEst)
        : deriveSurchargeBilledEst(aveExFuelGst, prevRate);
    const firstContactAt = item.firstCustomerContactAt || item.createdAt;
    const firstReplyAt =
      item.firstAccountsReplyAt ||
      rawEmails[0]?.sentAt ||
      (isOpenEnquiry(item) ? undefined : item.closedAt || item.resolvedAt);
    const workingDaysToReply = calculateWorkingDaysBetween(firstContactAt, firstReplyAt);

    const finalSurchargeRate =
      item.finalSurchargeRate !== undefined
        ? Number(item.finalSurchargeRate)
        : item.status === 'offer_applied'
        ? Number(item.offeredFuelSurchargeRate || DEFAULT_OFFERED_FUEL_SURCHARGE_RATE)
        : isFuelSurcharge &&
          (item.status === 'resolved_full_rate' ||
            item.status === 'saved' ||
            item.status === 'saved_service_change' ||
            item.status === 'service_change_completed' ||
            item.status === 'closed_no_change' ||
            item.status === 'closed_credit_issued')
        ? prevRate
        : undefined;

    const fuelConceded =
      isFuelSurcharge && finalSurchargeRate !== undefined && finalSurchargeRate < prevRate
        ? estimateMonthlyConcessionDollars(aveExFuelGst || spend, prevRate, finalSurchargeRate)
        : 0;
    const otherReduction = Number(
      item.otherMonthlyReduction !== undefined
        ? item.otherMonthlyReduction
        : item.serviceChangeDetails?.previousMrr !== undefined &&
          item.serviceChangeDetails?.newMrr !== undefined
        ? Math.max(0, item.serviceChangeDetails.previousMrr - item.serviceChangeDetails.newMrr)
        : 0
    );
    const creditIssuedAmount = Number(item.creditIssuedAmount || 0);
    totalOneOffCreditsIssued += creditIssuedAmount;
    totalOtherMonthlyReduction += otherReduction;

    const latestCorrespondenceAt =
      [
        item.updatedAt,
        rawEmails[rawEmails.length - 1]?.sentAt,
        item.lastFranchiseeChasedAt,
        item.offerRespondedAt,
      ]
        .filter((d): d is string => Boolean(d))
        .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || item.createdAt;

    const daysOpen = isOpenEnquiry(item)
      ? calculateWorkingDaysBetween(firstContactAt, new Date().toISOString())
      : null;

    const customerResponseLabel =
      item.offerDecision === 'accepted'
        ? 'Accepted offer'
        : item.offerDecision === 'declined'
        ? 'Declined offer'
        : item.status === 'resolved_full_rate'
        ? 'Accepted full rate'
        : undefined;

    const escalationReasonLabel =
      (item.straightToSarahReasons || []).length > 0
        ? item.straightToSarahReasons
            .map((r) => STRAIGHT_TO_SARAH_LABELS[r] || r)
            .join(', ')
        : undefined;

    const sarahOutcomeLabel =
      item.status === 'saved'
        ? 'Saved'
        : item.status === 'offer_applied' && (item.csRequestDocId || item.csTrack?.enabled)
        ? 'Saved (Lower Rate)'
        : item.status === 'saved_service_change'
        ? 'Saved (Service Change)'
        : item.status === 'service_change_completed'
        ? 'Service Change Completed'
        : item.status === 'closed_no_change'
        ? 'Closed (No Change)'
        : item.status === 'cancelled'
        ? 'Cancelled'
        : item.csTrack?.outcome;

    const followUpInfo = getCustomerFollowUpDueInfo(item);

    enquiryRows.push({
      id: item.id,
      companyName: item.companyName,
      franchisee: item.franchisee,
      enquiryType: item.enquiryType,
      enquiryTypes: itemTypes,
      channel: item.channel,
      status: item.status,
      owner: meta.owner,
      colorCode: meta.colorCode,
      currentHandler,
      closedBy: item.closedBy,
      monthlySpend: spend,
      createdAt: item.createdAt,
      closedAt: item.closedAt || item.resolvedAt,
      serviceChangeSummary: item.serviceChangeDetails?.summary,
      emailsSentCount: emailsSent.length,
      emailsSent,
      callsMadeCount: 0,
      callsMade: [],
      franchiseeChaseCount:
        item.franchiseeChaseCount ?? item.franchiseeChaseLogs?.length ?? 0,
      lastFranchiseeChasedAt: item.lastFranchiseeChasedAt,
      source: item.source,
      isParallelOwnership: item.isParallelOwnership,
      isFuelSurcharge,
      netsuiteId: item.netsuiteId,
      contactName: item.contactName,
      invoiceNumber: item.invoiceNumber,
      invoiceStatus: item.invoiceStatus || (item.dateInvoicePaid ? 'Paid in Full' : undefined),
      aveInvValueExFuelGst: aveExFuelGst,
      surchargeBilledEst,
      isHighValue500Plus: Boolean(item.isHighValue500Plus || spend >= HIGH_VALUE_THRESHOLD_MONTHLY_SPEND),
      firstCustomerContactAt: firstContactAt,
      templateSentLabel: rawEmails[0]?.templateLabel,
      firstAccountsReplyAt: firstReplyAt,
      workingDaysToReply,
      offerSentAt: item.offerSentAt,
      customerResponseLabel,
      dateEscalatedToSarah: item.cancellationRaisedAt,
      escalationReasonLabel,
      sarahAttemptCount: item.sarahFollowUpAttempts?.length || 0,
      sarahOutcomeLabel,
      escalatedToAm: Boolean(item.amTrack?.enabled || item.status === 'am_followup'),
      dateEscalatedToAm: item.amTrack?.escalatedAt,
      assignedAmName: item.amTrack?.assignedToName || item.accountManager,
      amEscalationReasonLabel: (item.amTrack?.reasons || []).join(', ') || undefined,
      amOutcomeLabel: item.amTrack?.outcome,
      escalationChainLabel: getEscalationChainLabel(item),
      finalSurchargeRate,
      otherMonthlyReduction: Number(otherReduction.toFixed(2)),
      creditIssuedAmount: Number(creditIssuedAmount.toFixed(2)),
      fuelSurchargeConcededPerMonth: Number(fuelConceded.toFixed(2)),
      totalConcededPerMonth: Number((fuelConceded + otherReduction).toFixed(2)),
      latestCorrespondenceAt,
      emailThreadUrl: item.emailThreadUrl,
      dateInvoicePaid: item.dateInvoicePaid,
      daysOpen,
      isFollowUpDue: followUpInfo.isDue,
      workingDaysSinceLastContact: followUpInfo.workingDaysSinceLastContact,
      ppPic: item.ppPic || currentHandler,
      nextStepComments: item.nextStepComments || item.summary,
    });
  }

  return {
    periodStart,
    periodEnd,
    totalReceived: inPeriod.length,
    byChannel,
    byType,
    resolvedAtFullRate: {
      count: resolvedFullCount,
      monthlyRevenueRetained: Number(resolvedFullMrr.toFixed(2)),
    },
    conceded: {
      count: concededAccounts.length,
      estimatedMonthlyConcession: Number(concededTotal.toFixed(2)),
      accounts: concededAccounts,
    },
    atRisk: {
      count: atRiskAccounts.length,
      totalMonthlySpendAtRisk: Number(atRiskTotalMrr.toFixed(2)),
      straightToSarahCount,
      sarahFollowUpCount,
      franchiseeFollowUpCount,
      cancellationRiskCount,
      amEscalatedCount,
      accounts: atRiskAccounts,
    },
    outcomes: {
      savedCount,
      savedMonthlyRevenue: Number(savedMonthlyRevenue.toFixed(2)),
      cancelledCount,
      cancelledMonthlyRevenue: Number(cancelledMonthlyRevenue.toFixed(2)),
    },
    funnelCounts: {
      notActionedCount,
      openInProgressCount,
      closedCount,
      byOpenStage,
    },
    outcomeBreakdown: {
      savedSameRate: {
        count: outcomeBreakdown.savedSameRate.count,
        mrr: Number(outcomeBreakdown.savedSameRate.mrr.toFixed(2)),
      },
      savedLowerRate: {
        count: outcomeBreakdown.savedLowerRate.count,
        mrr: Number(outcomeBreakdown.savedLowerRate.mrr.toFixed(2)),
      },
      savedServiceChange: {
        count: outcomeBreakdown.savedServiceChange.count,
        mrr: Number(outcomeBreakdown.savedServiceChange.mrr.toFixed(2)),
      },
      changeOfService: {
        count: outcomeBreakdown.changeOfService.count,
        mrr: Number(outcomeBreakdown.changeOfService.mrr.toFixed(2)),
      },
      processedCancellation: {
        count: outcomeBreakdown.processedCancellation.count,
        mrr: Number(outcomeBreakdown.processedCancellation.mrr.toFixed(2)),
      },
    },
    byHandler: Array.from(handlerMap.entries())
      .map(([handler, stats]) => ({
        handler,
        openCount: stats.openCount,
        mrrAtStake: Number(stats.mrrAtStake.toFixed(2)),
      }))
      .sort((a, b) => b.openCount - a.openCount),
    byCloser: Array.from(closerMap.entries())
      .map(([closer, stats]) => ({
        closer,
        closedCount: stats.closedCount,
        savedCount: stats.savedCount,
        cancelledCount: stats.cancelledCount,
        saveRatePercent:
          stats.closedCount > 0
            ? Math.round((stats.savedCount / stats.closedCount) * 100)
            : 0,
      }))
      .sort((a, b) => b.closedCount - a.closedCount),
    enquiryRows,
    byEnquiryType: Array.from(enquiryTypeMap.entries())
      .map(([enquiryType, stats]) => ({
        enquiryType,
        label: ENQUIRY_TYPE_LABELS[enquiryType] || enquiryType,
        count: stats.count,
        mrr: Number(stats.mrr.toFixed(2)),
      }))
      .sort((a, b) => b.count - a.count),
    debtManagementSourcedCount,
    parallelOwnershipCount,
    totalOneOffCreditsIssued: Number(totalOneOffCreditsIssued.toFixed(2)),
    totalOtherMonthlyReduction: Number(totalOtherMonthlyReduction.toFixed(2)),
    totalEmailsSent,
    totalCallsMade: 0,
  };
}

export interface CompileEnquiryEmailParams {
  subject?: string;
  body?: string;
  companyName?: string;
  contactName?: string;
  contactEmail?: string;
  franchisee?: string;
  currentRate?: number | string | null;
  offeredRate?: number | string | null;
  invoiceNumber?: string;
  invoiceMonth?: string;
  customMessage?: string;
  senderName?: string;
  senderEmail?: string;
  accountManagerName?: string;
  accountManagerEmail?: string;
  acceptUrl?: string;
  declineUrl?: string;
  leadId?: string;
}

/**
 * Resolves all dynamic placeholders in an accounts enquiry email subject and body.
 * Shared by both the client-side live preview and server-side email compiler.
 */
export function compileEnquiryEmailContent(params: CompileEnquiryEmailParams): {
  subject: string;
  html: string;
} {
  const companyName = (params.companyName || '').trim() || 'Customer';
  const contactName = (params.contactName || '').trim() || 'there';
  const franchisee = (params.franchisee || '').trim() || 'MailPlus';
  const senderName = (params.senderName || '').trim() || 'MailPlus Accounts';
  const currentRateStr =
    params.currentRate !== undefined && params.currentRate !== null && String(params.currentRate).trim() !== ''
      ? String(params.currentRate).trim().replace(/%+$/, '')
      : String(DEFAULT_CURRENT_FUEL_SURCHARGE_RATE);
  const offeredRateStr =
    params.offeredRate !== undefined && params.offeredRate !== null && String(params.offeredRate).trim() !== ''
      ? String(params.offeredRate).trim().replace(/%+$/, '')
      : String(DEFAULT_OFFERED_FUEL_SURCHARGE_RATE);
  const customNote = (params.customMessage || '').trim();
  const invoiceMonthStr =
    (params.invoiceMonth || '').trim() ||
    new Date().toLocaleDateString('en-AU', { month: 'long' });

  const applyVars = (input: string): string => {
    if (!input) return '';
    // First apply enquiry-specific variables
    const withEnquiryVars = input
      .replace(/%7B%7B/gi, '{{')
      .replace(/%7D%7D/gi, '}}')
      .replace(/\{\{\s*companyName\s*\}\}|\{\{\s*Company\.Name\s*\}\}/gi, companyName)
      .replace(
        /\{\{\s*contactName\s*\}\}|\{\{\s*Contact\.Name\s*\}\}|\{\{\s*FirstName\s*\}\}/gi,
        contactName
      )
      .replace(/\{\{\s*franchisee\s*\}\}|\{\{\s*Franchisee\.Name\s*\}\}/gi, franchisee)
      .replace(/\{\{\s*currentRate\s*\}\}|\{\{\s*CurrentRate\s*\}\}/gi, currentRateStr)
      .replace(
        /\{\{\s*offeredRate\s*\}\}|\{\{\s*OfferedRate\s*\}\}|\{\{\s*OfferedFuelSurchargeRate\s*\}\}|\{\{\s*FuelSurcharge\.OfferedRate\s*\}\}/gi,
        offeredRateStr
      )
      .replace(/\{\{\s*invoiceNumber\s*\}\}|\{\{\s*Invoice\.Number\s*\}\}/gi, params.invoiceNumber || '')
      .replace(
        /\{\{\s*Invoice\.Month\s*\}\}|\{\{\s*invoiceMonth\s*\}\}|\{\{\s*invoice_month\s*\}\}/gi,
        invoiceMonthStr
      )
      .replace(/\{\{\s*senderName\s*\}\}/gi, senderName)
      .replace(/(?:https?:\/\/)?\{\{\s*(?:acceptUrl|fs_accept_link)\s*\}\}/gi, params.acceptUrl || '')
      .replace(/(?:https?:\/\/)?\{\{\s*(?:declineUrl|fs_decline_link)\s*\}\}/gi, params.declineUrl || '')
      .replace(/\{\{\s*customMessage\s*\}\}/gi, customNote);

    // Then run the shared marketing template replacer for any remaining standard placeholders
    return replaceTemplatePlaceholders(withEnquiryVars, {
      lead: {
        id: params.leadId,
        companyName,
        contactName,
        contactPersonName: contactName,
        customerServiceEmail: params.contactEmail || '',
        franchisee,
        accountManagerAssigned: params.accountManagerName || '',
        accountManagerEmail: params.accountManagerEmail || '',
      },
      contact: {
        name: contactName,
        firstName: contactName === 'there' ? 'there' : contactName.split(' ')[0] || 'there',
        email: params.contactEmail || '',
      },
      accountManager: {
        name: params.accountManagerName,
        email: params.accountManagerEmail,
      },
      currentUser: {
        name: senderName,
        email: params.senderEmail,
      },
      franchisee: {
        name: franchisee,
      },
      fuelSurchargeRate: currentRateStr,
      senderEmail: params.senderEmail,
      customLinks: {
        acceptUrl: params.acceptUrl,
        declineUrl: params.declineUrl,
      },
    });
  };

  const rawBody = params.body || '';
  let html = applyVars(rawBody);
  const hasCustomMsgPlaceholder = /\{\{\s*customMessage\s*\}\}/i.test(rawBody);
  if (customNote && !hasCustomMsgPlaceholder) {
    html = `${html}<div style="margin-top:16px;padding:12px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-family:Inter,system-ui,sans-serif;font-size:14px;color:#1e293b;">${customNote}</div>`;
  }

  return {
    subject: applyVars(params.subject || ''),
    html,
  };
}

/**
 * Wraps an email HTML body (fragment or full document) in a clean HTML shell for iframe preview.
 */
export function wrapEnquiryEmailHtmlForPreview(html: string): string {
  const trimmed = (html || '').trim();
  if (!trimmed) {
    return '<!DOCTYPE html><html><body style="font-family:Inter,system-ui,sans-serif;color:#64748b;font-size:13px;padding:16px;">No email body content in this template.</body></html>';
  }
  if (/<!doctype\s+html|<html[\s>]/i.test(trimmed)) {
    return trimmed;
  }
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body {
        font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        color: #1e293b;
        font-size: 14px;
        line-height: 1.6;
        margin: 0;
        padding: 16px;
        background-color: #ffffff;
      }
      p { margin: 0 0 12px; }
      a { color: #095c7b; }
      table { border-collapse: collapse; max-width: 100%; }
    </style>
  </head>
  <body>${trimmed}</body>
</html>`;
}

export interface MultiCustomerInfo {
  isMultiCustomer: boolean;
  role?: MultiCustomerRole;
  parentCompanyId?: string;
  parentCompanyName?: string;
  accountType?: string;
}

/**
 * Resolves whether a company/lead document represents a multi-customer (Multi-Site / Corporate / Parent / Child).
 */
export function resolveMultiCustomerInfo(
  data: Record<string, any> | undefined | null,
  childCount = 0
): MultiCustomerInfo {
  if (!data) return { isMultiCustomer: false };

  const rawType = String(data.accountType || '').trim();
  const rawTypeLower = rawType.toLowerCase();
  const leadType = String(data.leadType || '').toLowerCase().trim();
  const bucket = String(data.bucket || data.leadBucket || '').toLowerCase().trim();
  const campaign = String(data.campaign || '').toLowerCase().trim();

  const parentCompanyId =
    String(data.parentCompanyId || data.parentLeadId || data.parentProspectPlusId || '').trim() ||
    undefined;
  const parentCompanyName = String(data.parentCompanyName || '').trim() || undefined;

  const isParent = Boolean(
    data.isMultiSiteParent === true ||
      data.isParentLead === true ||
      data.isParent === true ||
      leadType === 'parent' ||
      rawTypeLower === 'parent' ||
      childCount > 0
  );

  const isChild = Boolean(parentCompanyId);

  const isMultisiteAccount = Boolean(
    isParent ||
      isChild ||
      rawType === 'Corporate / Multisite' ||
      rawTypeLower === 'corporate / multisite' ||
      rawTypeLower === 'corporate' ||
      rawTypeLower === 'multisite' ||
      data.isMultisite === true ||
      data.isMultiSite === true ||
      data.isCorporateAccount === true ||
      leadType === 'corporate' ||
      leadType === 'multisite' ||
      bucket === 'multisite' ||
      bucket === 'multi-site' ||
      campaign === 'multisite' ||
      campaign === 'multi-site' ||
      campaign.includes('multi site') ||
      (Array.isArray(data.multiSiteLocations) && data.multiSiteLocations.length > 0)
  );

  if (!isMultisiteAccount) {
    return {
      isMultiCustomer: false,
      accountType: rawType || undefined,
    };
  }

  const role: MultiCustomerRole = isParent ? 'parent' : isChild ? 'child' : 'multisite';

  return {
    isMultiCustomer: true,
    role,
    parentCompanyId,
    parentCompanyName,
    accountType: rawType || undefined,
  };
}

export function formatMultiCustomerLabel(info: {
  multiCustomerRole?: MultiCustomerRole;
  role?: MultiCustomerRole;
  parentCompanyName?: string;
}): string {
  const role = info.multiCustomerRole || info.role;
  if (role === 'parent') {
    return 'Multi-Customer (Parent Account)';
  }
  if (role === 'child') {
    return info.parentCompanyName
      ? `Multi-Customer (Child Site of ${info.parentCompanyName})`
      : 'Multi-Customer (Child Site)';
  }
  return 'Multi-Customer (Multi-Site / Corporate)';
}
