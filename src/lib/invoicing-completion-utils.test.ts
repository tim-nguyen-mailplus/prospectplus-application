import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeFranchiseeCompletions,
  enrichRowsWithCsCancellationStatus,
  normalizeCancellationCsStage,
  computeCompletionSummary,
  filterCompletionRows,
  sortCompletionRows,
  getSortedFranchiseeNames,
  buildCompletionCsv,
  canUndoInvoicingCompletion,
  buildCompletionDocId,
  getCurrentAustraliaBillingMonth,
  getDefaultCompletionBillingMonth,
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
    assert.equal(summary.totalNoServicesCount, 1);
    assert.equal(summary.totalCancelledCount, 1);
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

  it('sorts completion rows across all columns', () => {
    const rows = mergeFranchiseeCompletions(
      SAMPLE_COMPLETIONS,
      SAMPLE_FRANCHISEES,
      [],
      '2026-11'
    );

    const byNameAsc = sortCompletionRows(rows, 'franchiseeName', 'asc');
    assert.deepEqual(
      byNameAsc.map((r) => r.franchiseeName),
      ['Brisbane North', 'Melbourne East', 'Sydney CBD']
    );

    const byStatusAsc = sortCompletionRows(rows, 'status', 'asc');
    assert.equal(byStatusAsc[0].franchiseeName, 'Brisbane North');

    const bySubmitterAsc = sortCompletionRows(rows, 'submittedByName', 'asc');
    assert.equal(bySubmitterAsc[0].submittedByName, 'Alice Smith');
    assert.equal(bySubmitterAsc[2].isCompleted, false);

    const byCompletedAtAsc = sortCompletionRows(rows, 'completedAt', 'asc');
    assert.equal(byCompletedAtAsc[0].franchiseeName, 'Sydney CBD');
    assert.equal(byCompletedAtAsc[2].isCompleted, false);

    const byInvoicedDesc = sortCompletionRows(rows, 'invoicedCustomersCount', 'desc');
    assert.equal(byInvoicedDesc[0].franchiseeName, 'Sydney CBD');

    const byNoServicesDesc = sortCompletionRows(rows, 'noServicesCount', 'desc');
    assert.equal(byNoServicesDesc[0].franchiseeName, 'Sydney CBD');

    const byCancelledDesc = sortCompletionRows(rows, 'cancelledCount', 'desc');
    assert.equal(byCancelledDesc[0].franchiseeName, 'Sydney CBD');

    const byReconciledDesc = sortCompletionRows(rows, 'totalReconciledCount', 'desc');
    assert.equal(byReconciledDesc[0].franchiseeName, 'Sydney CBD');

    const byAmountAsc = sortCompletionRows(rows, 'totalInvoicedAmount', 'asc');
    assert.equal(byAmountAsc[0].franchiseeName, 'Melbourne East');
    assert.equal(byAmountAsc[1].franchiseeName, 'Sydney CBD');
    assert.equal(byAmountAsc[2].isCompleted, false);
  });

  it('normalizes and enriches CS cancellation processing stages', () => {
    assert.deepEqual(normalizeCancellationCsStage('Pending'), {
      stage: 'pending',
      label: 'Awaiting CS Review',
      step: 1,
      rawStatus: 'Pending',
    });
    assert.equal(normalizeCancellationCsStage('Save Stage').step, 2);
    assert.equal(normalizeCancellationCsStage('Saved').stage, 'saved');
    assert.equal(normalizeCancellationCsStage('Cancelled').step, 3);

    const rows = mergeFranchiseeCompletions(
      [
        {
          ...SAMPLE_COMPLETIONS[0],
          cancelledCount: 2,
          cancelledCustomers: [
            { companyId: 'comp_1', companyName: 'Acme Co', action: 'cancel' },
            { companyId: 'comp_2', companyName: 'Beta Ltd', action: 'cancel' },
          ],
        },
      ],
      SAMPLE_FRANCHISEES,
      [],
      '2026-11'
    );

    const enriched = enrichRowsWithCsCancellationStatus(rows, [
      {
        id: 'cs_1',
        leadId: 'comp_1',
        status: 'Saved',
        saveStrategy: 'Discounted plan',
        processedBy: 'Sarah CS',
        savedDate: '2026-11-24',
      },
      {
        id: 'cs_2',
        leadId: 'comp_2',
        status: 'In Progress',
        assignedTo: 'Mark CS',
      },
    ]);

    const sydney = enriched.find((r) => r.franchiseeName === 'Sydney CBD');
    assert.ok(sydney);
    assert.equal(sydney.cancelledCustomers[0].csStage, 'saved');
    assert.equal(sydney.cancelledCustomers[0].csStageStep, 3);
    assert.equal(sydney.cancelledCustomers[0].csSaveStrategy, 'Discounted plan');
    assert.equal(sydney.cancelledCustomers[1].csStage, 'in_progress');
    assert.equal(sydney.cancelledCustomers[1].csStageStep, 2);
    assert.equal(sydney.cancelledCustomers[1].csProcessedBy, 'Mark CS');

    const summary = computeCompletionSummary(enriched);
    assert.deepEqual(summary.cancellationStageSummary, {
      pending: 0,
      inProgress: 1,
      finalized: 1,
    });
  });

  it('allows only admins, superadmins, and finance managers to undo completion', () => {
    assert.equal(canUndoInvoicingCompletion({ role: 'Admin' }), true);
    assert.equal(canUndoInvoicingCompletion({ role: 'superadmin' }), true);
    assert.equal(canUndoInvoicingCompletion({ activeRole: 'Super Admin' }), true);
    assert.equal(canUndoInvoicingCompletion({ activeRole: 'Finance Manager' }), true);
    assert.equal(canUndoInvoicingCompletion({ role: 'finance_manager' }), true);
    assert.equal(canUndoInvoicingCompletion({ assignedRoles: ['User', 'Finance Manager'] }), true);
    assert.equal(canUndoInvoicingCompletion(null, true), true);

    assert.equal(canUndoInvoicingCompletion({ role: 'Finance' }), false);
    assert.equal(canUndoInvoicingCompletion({ role: 'Franchisee' }), false);
    assert.equal(canUndoInvoicingCompletion({ role: 'Debt Management' }), false);
    assert.equal(canUndoInvoicingCompletion(null, false), false);
  });

  it('builds deterministic completion doc IDs', () => {
    assert.equal(buildCompletionDocId('Sydney CBD', '2026-11'), 'sydney_cbd_2026-11');
    assert.equal(buildCompletionDocId('  Melbourne / East  ', '2026-12'), 'melbourne___east_2026-12');
  });

  it('defaults to the previous month during the first 2 weeks (days 1-14 in Australia/Sydney)', () => {
    // 2026-12-01 06:30 AEDT (+11:00)
    assert.deepEqual(
      getDefaultCompletionBillingMonth(new Date('2026-12-01T06:30:00+11:00')),
      { yearMonth: '2026-11', isFirstTwoWeeksRule: true }
    );
    // 2026-12-14 23:59 AEDT (+11:00)
    assert.deepEqual(
      getDefaultCompletionBillingMonth(new Date('2026-12-14T23:59:00+11:00')),
      { yearMonth: '2026-11', isFirstTwoWeeksRule: true }
    );
    // 2026-12-15 00:01 AEDT (+11:00) -> switches to current month
    assert.deepEqual(
      getDefaultCompletionBillingMonth(new Date('2026-12-15T00:01:00+11:00')),
      { yearMonth: '2026-12', isFirstTwoWeeksRule: false }
    );
    // January rollover: 2027-01-05 AEDT -> previous month is 2026-12
    assert.deepEqual(
      getDefaultCompletionBillingMonth(new Date('2027-01-05T10:00:00+11:00')),
      { yearMonth: '2026-12', isFirstTwoWeeksRule: true }
    );
    // Current calendar month helper still returns 2026-12 on 2026-12-01
    assert.equal(
      getCurrentAustraliaBillingMonth(new Date('2026-12-01T06:30:00+11:00')),
      '2026-12'
    );
  });
});
