import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeFranchiseeCompletions,
  computeCompletionSummary,
  filterCompletionRows,
  getSortedFranchiseeNames,
  buildCompletionCsv,
  type RawCompletionDoc,
  type RawFranchiseeDoc,
} from './invoicing-completion-utils';

const SAMPLE_FRANCHISEES: RawFranchiseeDoc[] = [
  { id: '10', internalId: '10', name: 'Sydney CBD', state: 'NSW', status: 'Active' },
  { id: '2', internalId: '2', name: 'Brisbane North', state: 'QLD', status: 'Active' },
  { id: '99', internalId: '99', name: 'Closed Territory', state: 'VIC', status: 'Inactive' },
  { id: '5', internalId: '5', name: 'Melbourne East', state: 'VIC', status: 'Active' },
];

const SAMPLE_COMPLETIONS: RawCompletionDoc[] = [
  {
    id: 'sydney_cbd_2026-11',
    franchiseeName: 'Sydney CBD',
    franchiseeId: '10',
    billingMonth: '2026-11',
    billingMonthLabel: 'November 2026',
    submittedByName: 'Alice Smith',
    submittedByEmail: 'alice@mailplus.com.au',
    completedAt: '2026-11-20T10:00:00.000Z',
    isLocked: true,
    totalSignedCustomers: 12,
    invoicedCustomersCount: 10,
    totalInvoicedAmount: 4500.5,
    noServicesCount: 1,
    cancelledCount: 1,
    accountsAssistanceCount: 0,
    salesFollowupCount: 0,
  },
  {
    id: 'melbourne_east_2026-11',
    franchiseeName: 'Melbourne East',
    franchiseeId: '5',
    billingMonth: '2026-11',
    billingMonthLabel: 'November 2026',
    submittedByName: 'Bob Jones',
    submittedByEmail: 'bob@mailplus.com.au',
    completedAt: '2026-11-22T09:00:00.000Z',
    isLocked: true,
    totalSignedCustomers: 8,
    invoicedCustomersCount: 8,
    totalInvoicedAmount: 3200,
    noServicesCount: 0,
    cancelledCount: 0,
    accountsAssistanceCount: 0,
    salesFollowupCount: 0,
  },
];

describe('invoicing-completion-utils', () => {
  it('merges completions with active franchisees and ignores inactive territories', () => {
    const rows = mergeFranchiseeCompletions(
      SAMPLE_COMPLETIONS,
      SAMPLE_FRANCHISEES,
      [],
      '2026-11'
    );

    assert.equal(rows.length, 3);
    assert.equal(rows[0].franchiseeName, 'Melbourne East');
    assert.equal(rows[0].isCompleted, true);
    assert.equal(rows[1].franchiseeName, 'Sydney CBD');
    assert.equal(rows[1].isCompleted, true);
    assert.equal(rows[2].franchiseeName, 'Brisbane North');
    assert.equal(rows[2].isCompleted, false);
  });

  it('computes accurate summary KPIs', () => {
    const rows = mergeFranchiseeCompletions(
      SAMPLE_COMPLETIONS,
      SAMPLE_FRANCHISEES,
      [],
      '2026-11'
    );
    const summary = computeCompletionSummary(rows);

    assert.equal(summary.totalActiveFranchisees, 3);
    assert.equal(summary.completedCount, 2);
    assert.equal(summary.pendingCount, 1);
    assert.equal(summary.completionRatePct, 67);
    assert.equal(summary.totalCustomersInvoiced, 18);
    assert.equal(summary.totalSignedCustomers, 20);
    assert.equal(summary.totalInvoicedAmount, 7700.5);
    assert.equal(summary.totalReconciledCount, 2);
  });

  it('filters by status, franchisee, and search query', () => {
    const rows = mergeFranchiseeCompletions(
      SAMPLE_COMPLETIONS,
      SAMPLE_FRANCHISEES,
      [],
      '2026-11'
    );

    assert.equal(
      filterCompletionRows(rows, { status: 'completed', franchisee: 'all', search: '' }).length,
      2
    );

    assert.equal(
      filterCompletionRows(rows, { status: 'pending', franchisee: 'all', search: '' }).length,
      1
    );

    assert.equal(
      filterCompletionRows(rows, { status: 'all', franchisee: 'all', search: 'alice' }).length,
      1
    );

    assert.equal(
      filterCompletionRows(rows, { status: 'all', franchisee: 'Sydney CBD', search: '' }).length,
      1
    );
  });

  it('sorts franchisee dropdown names alphabetically with numeric awareness', () => {
    const rows = mergeFranchiseeCompletions(
      [],
      [
        { id: '1', name: 'Zone 10', status: 'Active' },
        { id: '2', name: 'Zone 2', status: 'Active' },
        { id: '3', name: 'Adelaide', status: 'Active' },
      ],
      [],
      '2026-11'
    );
    assert.deepEqual(getSortedFranchiseeNames(rows), ['Adelaide', 'Zone 2', 'Zone 10']);
  });

  it('generates properly escaped CSV output', () => {
    const rows = mergeFranchiseeCompletions(
      SAMPLE_COMPLETIONS,
      SAMPLE_FRANCHISEES,
      [],
      '2026-11'
    );
    const completed = filterCompletionRows(rows, {
      status: 'completed',
      franchisee: 'all',
      search: '',
    });
    const csv = buildCompletionCsv(completed);
    const lines = csv.split('\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[0].includes('Franchisee,Franchisee ID,State,Billing Month'));
    assert.ok(lines[1].includes('Melbourne East,5,VIC,2026-11,Completed,Yes,Bob Jones'));
  });
});
