import type { DebtAccount, DebtContact } from '@/lib/debt-management-types';

export const CONTACT_VERIFICATION_INTERVAL_DAYS = 30;
const MS_PER_DAY = 86_400_000;

export type ContactVerificationState = 'needs_update' | 'due' | 'verified';

export interface ContactVerificationEvaluation {
  state: ContactVerificationState;
  isReminderDue: boolean;
  daysSinceVerified: number | null;
  activeContactsCount: number;
  inactiveContactsCount: number;
  badgeLabel: string;
  description: string;
}

export interface CollectorContactReviewSummary {
  totalNeedingReview: number;
  needsUpdateCount: number;
  dueReviewCount: number;
  accountsNeedingReview: DebtAccount[];
}

export type ContactVerificationInput = Pick<
  DebtAccount,
  'contactsLastVerifiedAt' | 'contactVerificationStatus' | 'contactNeedsUpdateReason' | 'contacts'
>;

/**
 * Evaluates whether a debt account's customer contact details are verified,
 * due for periodic review (30+ days or never verified), or flagged as needing update.
 */
export function evaluateContactVerification(
  account: ContactVerificationInput,
  now: Date = new Date()
): ContactVerificationEvaluation {
  const contacts: DebtContact[] = Array.isArray(account.contacts) ? account.contacts : [];
  const inactiveContactsCount = contacts.filter((c) => Boolean(c.isInactive)).length;
  const activeContactsCount = contacts.length - inactiveContactsCount;

  if (account.contactVerificationStatus === 'needs_update') {
    const reason = account.contactNeedsUpdateReason?.trim();
    return {
      state: 'needs_update',
      isReminderDue: true,
      daysSinceVerified: computeDaysSince(account.contactsLastVerifiedAt, now),
      activeContactsCount,
      inactiveContactsCount,
      badgeLabel: 'Update Contact',
      description: reason
        ? `Contact flagged for update: ${reason}`
        : 'Existing contact was flagged as outdated or unreachable. Please add a replacement contact.',
    };
  }

  const daysSinceVerified = computeDaysSince(account.contactsLastVerifiedAt, now);

  if (daysSinceVerified === null) {
    return {
      state: 'due',
      isReminderDue: true,
      daysSinceVerified: null,
      activeContactsCount,
      inactiveContactsCount,
      badgeLabel: 'Verify Contact',
      description: 'Customer contacts have not been verified yet. Confirm or update details on this call.',
    };
  }

  if (daysSinceVerified >= CONTACT_VERIFICATION_INTERVAL_DAYS) {
    return {
      state: 'due',
      isReminderDue: true,
      daysSinceVerified,
      activeContactsCount,
      inactiveContactsCount,
      badgeLabel: `Verify (${daysSinceVerified}d)`,
      description: `Contacts were last verified ${daysSinceVerified} days ago. Please review and confirm details.`,
    };
  }

  return {
    state: 'verified',
    isReminderDue: false,
    daysSinceVerified,
    activeContactsCount,
    inactiveContactsCount,
    badgeLabel: daysSinceVerified === 0 ? 'Verified today' : `Verified ${daysSinceVerified}d ago`,
    description:
      daysSinceVerified === 0
        ? 'Contact details were verified today.'
        : `Contact details were verified ${daysSinceVerified} day${daysSinceVerified === 1 ? '' : 's'} ago.`,
  };
}

/**
 * Summarizes all accounts needing contact review or replacement for a collector.
 * Accounts flagged 'needs_update' are ordered ahead of periodic 30-day reviews.
 */
export function summarizeCollectorContactReviews(
  accounts: DebtAccount[],
  now: Date = new Date()
): CollectorContactReviewSummary {
  const needsUpdate: DebtAccount[] = [];
  const dueReview: DebtAccount[] = [];

  for (const account of accounts) {
    const evaluation = evaluateContactVerification(account, now);
    if (!evaluation.isReminderDue) continue;
    if (evaluation.state === 'needs_update') {
      needsUpdate.push(account);
    } else {
      dueReview.push(account);
    }
  }

  return {
    totalNeedingReview: needsUpdate.length + dueReview.length,
    needsUpdateCount: needsUpdate.length,
    dueReviewCount: dueReview.length,
    accountsNeedingReview: [...needsUpdate, ...dueReview],
  };
}

function computeDaysSince(isoDate: string | null | undefined, now: Date): number | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return null;
  const diffDays = Math.floor((now.getTime() - parsed) / MS_PER_DAY);
  return diffDays < 0 ? 0 : diffDays;
}
