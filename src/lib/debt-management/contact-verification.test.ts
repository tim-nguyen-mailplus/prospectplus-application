import { describe, it, expect } from 'vitest';
import {
  CONTACT_VERIFICATION_INTERVAL_DAYS,
  evaluateContactVerification,
  summarizeCollectorContactReviews,
} from './contact-verification';
import type { DebtAccount } from '@/lib/debt-management-types';

function makeAccount(overrides: Partial<DebtAccount> = {}): DebtAccount {
  return {
    companyId: 'comp-1',
    companyName: 'Acme Logistics Pty Ltd',
    accountNumber: 'ACC-1001',
    phone: '0400000000',
    email: 'ap@acme.test',
    contactName: 'Jane Doe',
    contacts: [
      { id: 'c1', name: 'Jane Doe', phone: '0400000000', email: 'ap@acme.test', isPrimary: true },
    ],
    assignedTo: { uid: 'u1', name: 'Collector One', email: 'c1@mailplus.test' },
    debtStatus: 'Pending Call',
    nextCallbackDate: null,
    promiseToPayDate: null,
    promisedAmount: null,
    totalOverdueBalance: 1200,
    overdueInvoicesCount: 2,
    oldestDueDate: '2026-10-01',
    maxDaysOverdue: 25,
    agingBucket: '16-30',
    lastContactedAt: null,
    lastContactOutcome: null,
    lastNoteSnippet: null,
    cancellationRequested: false,
    invoices: [],
    ...overrides,
  };
}

describe('evaluateContactVerification', () => {
  const now = new Date('2026-11-24T00:00:00.000Z');

  it('flags needs_update even if verified recently', () => {
    const res = evaluateContactVerification(
      {
        contactVerificationStatus: 'needs_update',
        contactNeedsUpdateReason: 'Contact left company',
        contactsLastVerifiedAt: '2026-11-20T00:00:00.000Z',
        contacts: [
          { id: 'c1', name: 'Jane Doe', isInactive: true },
          { id: 'c2', name: 'Bob Smith' },
        ],
      },
      now
    );

    expect(res.state).toBe('needs_update');
    expect(res.isReminderDue).toBe(true);
    expect(res.inactiveContactsCount).toBe(1);
    expect(res.activeContactsCount).toBe(1);
    expect(res.description).toContain('Contact left company');
  });

  it('returns due when contactsLastVerifiedAt is missing', () => {
    const res = evaluateContactVerification(
      {
        contactsLastVerifiedAt: null,
        contacts: [],
      },
      now
    );

    expect(res.state).toBe('due');
    expect(res.isReminderDue).toBe(true);
    expect(res.daysSinceVerified).toBeNull();
    expect(res.badgeLabel).toBe('Verify Contact');
  });

  it('returns verified when verified within 30 days', () => {
    const verifiedAt = new Date(now.getTime() - (CONTACT_VERIFICATION_INTERVAL_DAYS - 1) * 86_400_000).toISOString();
    const res = evaluateContactVerification(
      {
        contactsLastVerifiedAt: verifiedAt,
        contactVerificationStatus: 'verified',
        contacts: [{ id: 'c1', name: 'Jane Doe' }],
      },
      now
    );

    expect(res.state).toBe('verified');
    expect(res.isReminderDue).toBe(false);
    expect(res.daysSinceVerified).toBe(29);
  });

  it('returns due when verified 30 or more days ago', () => {
    const verifiedAt = new Date(now.getTime() - CONTACT_VERIFICATION_INTERVAL_DAYS * 86_400_000).toISOString();
    const res = evaluateContactVerification(
      {
        contactsLastVerifiedAt: verifiedAt,
        contactVerificationStatus: 'verified',
        contacts: [{ id: 'c1', name: 'Jane Doe' }],
      },
      now
    );

    expect(res.state).toBe('due');
    expect(res.isReminderDue).toBe(true);
    expect(res.daysSinceVerified).toBe(30);
    expect(res.badgeLabel).toBe('Verify (30d)');
  });
});

describe('summarizeCollectorContactReviews', () => {
  const now = new Date('2026-11-24T00:00:00.000Z');

  it('aggregates and prioritizes needs_update ahead of due reviews', () => {
    const dueAccount = makeAccount({ companyId: 'due-1', contactsLastVerifiedAt: null });
    const updateAccount = makeAccount({
      companyId: 'upd-1',
      contactVerificationStatus: 'needs_update',
      contactNeedsUpdateReason: 'Wrong number',
    });
    const verifiedAccount = makeAccount({
      companyId: 'ok-1',
      contactsLastVerifiedAt: '2026-11-22T00:00:00.000Z',
      contactVerificationStatus: 'verified',
    });

    const summary = summarizeCollectorContactReviews([dueAccount, verifiedAccount, updateAccount], now);

    expect(summary.totalNeedingReview).toBe(2);
    expect(summary.needsUpdateCount).toBe(1);
    expect(summary.dueReviewCount).toBe(1);
    expect(summary.accountsNeedingReview.map((a) => a.companyId)).toEqual(['upd-1', 'due-1']);
  });
});
