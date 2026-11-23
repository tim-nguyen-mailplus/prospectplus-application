import type { DebtCallOutcome, DebtContactMethod } from '@/lib/debt-management-types';

export const STALE_CONTACT_DAYS = 7;
export const CRITICAL_STALE_CONTACT_DAYS = 14;

export type LastContactStatus = 'never' | 'recent' | 'aging' | 'stale';

export type LastContactFilterValue =
  | 'all'
  | 'never'
  | '7d_plus'
  | '14d_plus'
  | 'recent_7d';

export interface LastContactEvaluation {
  status: LastContactStatus;
  daysSinceContact: number | null;
  label: string;
  formattedDate: string | null;
  formattedDateTime: string | null;
}

const MS_PER_DAY = 86_400_000;

/**
 * Infers the contact channel from a Debt Management outcome.
 */
export function inferContactMethodFromOutcome(
  outcome?: DebtCallOutcome | string | null
): DebtContactMethod {
  switch (outcome) {
    case 'Sent Email / SMS':
      return 'email';
    case 'Spoke - Payment Promised':
    case 'Spoke - Payment Disputed':
    case 'Spoke - Customer Hardship':
    case 'Left Voicemail':
    case 'No Answer':
      return 'call';
    case 'General Note':
      return 'note';
    default:
      return 'other';
  }
}

/**
 * Parses an ISO/date string into a valid timestamp in ms, or null if invalid.
 */
export function parseContactTimestampMs(raw?: string | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Evaluates when a company was last contacted by the debt management team.
 */
export function evaluateLastContact(
  lastContactedAt?: string | null,
  now: Date = new Date()
): LastContactEvaluation {
  const contactMs = parseContactTimestampMs(lastContactedAt);
  if (contactMs === null) {
    return {
      status: 'never',
      daysSinceContact: null,
      label: 'Never contacted',
      formattedDate: null,
      formattedDateTime: null,
    };
  }

  const diffMs = now.getTime() - contactMs;
  const daysSinceContact = Math.max(0, Math.floor(diffMs / MS_PER_DAY));

  let status: LastContactStatus = 'recent';
  if (daysSinceContact >= CRITICAL_STALE_CONTACT_DAYS) {
    status = 'stale';
  } else if (daysSinceContact >= STALE_CONTACT_DAYS) {
    status = 'aging';
  }

  const label =
    daysSinceContact === 0
      ? 'Today'
      : daysSinceContact === 1
        ? '1d ago'
        : `${daysSinceContact}d ago`;

  const contactDate = new Date(contactMs);
  const formattedDate = contactDate.toLocaleDateString('en-AU', {
    timeZone: 'Australia/Sydney',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const formattedDateTime = contactDate.toLocaleString('en-AU', {
    timeZone: 'Australia/Sydney',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return {
    status,
    daysSinceContact,
    label,
    formattedDate,
    formattedDateTime,
  };
}

/**
 * Matches an account's `lastContactedAt` timestamp against the staged dashboard filter.
 */
export function matchesLastContactFilter(
  lastContactedAt: string | null | undefined,
  filter: LastContactFilterValue,
  now: Date = new Date()
): boolean {
  if (filter === 'all') return true;
  const evaluation = evaluateLastContact(lastContactedAt, now);

  switch (filter) {
    case 'never':
      return evaluation.status === 'never';
    case '7d_plus':
      return (
        evaluation.status === 'never' ||
        (evaluation.daysSinceContact !== null && evaluation.daysSinceContact >= STALE_CONTACT_DAYS)
      );
    case '14d_plus':
      return (
        evaluation.status === 'never' ||
        (evaluation.daysSinceContact !== null &&
          evaluation.daysSinceContact >= CRITICAL_STALE_CONTACT_DAYS)
      );
    case 'recent_7d':
      return evaluation.daysSinceContact !== null && evaluation.daysSinceContact < STALE_CONTACT_DAYS;
    default:
      return true;
  }
}

/**
 * Compares two `lastContactedAt` strings for table sorting.
 * Uncontacted (`null`) accounts sort before dated accounts in ascending order
 * (so ascending surfaces neglected accounts first).
 */
export function compareLastContacted(
  a?: string | null,
  b?: string | null
): number {
  const msA = parseContactTimestampMs(a);
  const msB = parseContactTimestampMs(b);
  if (msA === null && msB === null) return 0;
  if (msA === null) return -1;
  if (msB === null) return 1;
  return msA - msB;
}
