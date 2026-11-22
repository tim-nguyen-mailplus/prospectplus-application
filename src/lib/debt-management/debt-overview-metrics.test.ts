import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDebtOverviewMetrics,
  isDebtManagementUser,
} from './debt-overview-metrics';
import type { DebtAccount } from '@/lib/debt-management-types';
import type { Lead, UserProfile } from '@/lib/types';

function makeAccount(overrides: Partial<DebtAccount> = {}): DebtAccount {
  return {
    companyId: 'comp-1',
    companyName: 'Acme Logistics',
    accountNumber: 'ACC-100',
    phone: '0400000000',
    email: 'ap@acme.com',
    contactName: 'Jane',
    assignedTo: { uid: 'debt-1', name: 'Sarah Jenkins', email: 'sarah@mailplus.com.au' },
    debtStatus: 'Pending Call',
    nextCallbackDate: null,
    promiseToPayDate: null,
    promisedAmount: null,
    totalOverdueBalance: 1500,
    overdueInvoicesCount: 2,
    oldestDueDate: '2026-10-01',
    maxDaysOverdue: 45,
    agingBucket: '31-60',
    lastContactedAt: null,
    lastContactOutcome: null,
    lastNoteSnippet: null,
    cancellationRequested: false,
    invoices: [],
    ...overrides,
  };
}

describe('isDebtManagementUser', () => {
  it('detects Debt Management and Finance roles', () => {
    assert.equal(isDebtManagementUser({ activeRole: 'Debt Management' }), true);
    assert.equal(isDebtManagementUser({ role: 'Finance' }), true);
    assert.equal(isDebtManagementUser({ role: 'Account Manager' }), false);
  });
});

describe('computeDebtOverviewMetrics', () => {
  const now = new Date('2026-11-23T01:00:00.000Z'); // 2026-11-23 12:00 Sydney
  const targetUser: Partial<UserProfile> = {
    uid: 'debt-1',
    displayName: 'Sarah Jenkins',
    email: 'sarah@mailplus.com.au',
  };

  it('computes assigned KPIs, aging buckets, paid invoices, and today items scoped to the user', () => {
    const accounts: DebtAccount[] = [
      makeAccount({
        companyId: 'c1',
        companyName: 'Alpha Co',
        totalOverdueBalance: 2000,
        overdueInvoicesCount: 2,
        agingBucket: '60+',
        debtStatus: 'Callback Scheduled',
        nextCallbackDate: '2026-11-23',
      }),
      makeAccount({
        companyId: 'c2',
        companyName: 'Beta Co',
        totalOverdueBalance: 1000,
        overdueInvoicesCount: 1,
        agingBucket: '1-15',
        debtStatus: 'Promise to Pay',
        promiseToPayDate: '2026-11-20', // broken promise
      }),
    ];

    const paidInvoices = [
      {
        id: 'inv-1',
        invoiceDocumentID: 'INV-1001',
        companyId: 'c3',
        companyName: 'Paid Customer',
        amount: 3250,
        paidDate: '2026-11-22',
        paidAtIso: '2026-11-22T05:00:00.000Z',
        source: 'Assigned Account' as const,
      },
    ];

    const leads: Lead[] = [
      {
        id: 'lead-1',
        companyName: 'Alpha Co',
        status: 'Signed',
        tasks: [
          {
            id: 't1',
            title: 'Send statement',
            dueDate: '2026-11-23T02:00:00.000Z',
            isCompleted: false,
            author: 'Sarah Jenkins',
            createdAt: '2026-11-20T00:00:00.000Z',
          },
          {
            id: 't2',
            title: 'Other user task',
            dueDate: '2026-11-23T02:00:00.000Z',
            isCompleted: false,
            author: 'Someone Else',
            createdAt: '2026-11-20T00:00:00.000Z',
          },
        ],
      } as unknown as Lead,
    ];

    const res = computeDebtOverviewMetrics({
      accounts,
      paidInvoices,
      collectorSummaries: [
        {
          uid: 'debt-1',
          name: 'Sarah Jenkins',
          assignedAccountsCount: 2,
          assignedOverdueBalance: 3000,
          paidInvoicesCount: 1,
          paidAmount: 3250,
        },
      ],
      leads,
      appointments: [
        {
          id: 'a1',
          duedate: '2026-11-23T03:00:00.000Z',
          starttime: '14:00',
          assignedTo: 'debt-1',
          leadId: 'lead-1',
          leadName: 'Alpha Co',
        } as any,
      ],
      targetUser,
      now,
    });

    assert.equal(res.kpis.assignedOverdueAmount, 3000);
    assert.equal(res.kpis.assignedAccountsCount, 2);
    assert.equal(res.kpis.assignedInvoicesCount, 3);
    assert.equal(res.kpis.callbacksDueTodayCount, 1);
    assert.equal(res.kpis.brokenPromisesCount, 1);
    assert.equal(res.kpis.critical60PlusAmount, 2000);
    assert.equal(res.kpis.critical60PlusAccountsCount, 1);
    assert.equal(res.kpis.paidInvoicesCount, 1);
    assert.equal(res.kpis.paidInvoicesAmount, 3250);

    // Today items: 1 debt callback + 1 user task + 1 user appointment = 3 (excludes 'Someone Else')
    assert.equal(res.todayItems.length, 3);
    assert.equal(res.recentPaidInvoices.length, 1);
    assert.equal(res.agingSeries.find((b) => b.bucket === '60+')?.amount, 2000);
  });

  it('handles empty state cleanly', () => {
    const res = computeDebtOverviewMetrics({
      accounts: [],
      paidInvoices: [],
      collectorSummaries: [],
      leads: [],
      appointments: [],
      targetUser,
      now,
    });

    assert.equal(res.kpis.assignedOverdueAmount, 0);
    assert.equal(res.kpis.paidInvoicesCount, 0);
    assert.deepEqual(res.todayItems, []);
    assert.deepEqual(res.recentPaidInvoices, []);
  });
});
