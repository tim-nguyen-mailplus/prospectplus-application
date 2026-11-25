import assert from 'node:assert/strict';
import {
  computeCollectorWorkloadSummary,
  distributeAccountsByQuota,
  filterAccountsForTransfer,
} from './allocation-engine';
import { DebtAccount, DebtAssignedUser, DebtCollectorTargetConfig } from '../debt-management-types';

function makeAccount(
  id: string,
  balance: number,
  invoicesCount: number,
  assignedTo: DebtAssignedUser | null = null,
  overrides: Partial<DebtAccount> = {}
): DebtAccount {
  return {
    companyId: id,
    companyName: `Company ${id}`,
    accountNumber: `ACC-${id}`,
    phone: '',
    email: '',
    contactName: '',
    assignedTo,
    debtStatus: 'Pending Call',
    nextCallbackDate: null,
    promiseToPayDate: null,
    promisedAmount: null,
    totalOverdueBalance: balance,
    overdueInvoicesCount: invoicesCount,
    oldestDueDate: '2026-10-01',
    maxDaysOverdue: 35,
    agingBucket: '31-60',
    lastContactedAt: null,
    lastContactOutcome: null,
    lastNoteSnippet: null,
    cancellationRequested: false,
    invoices: [],
    ...overrides,
  };
}

function runAllocationEngineTests() {
  console.log('--- Running Debt Allocation Engine Tests ---');

  const alice: DebtAssignedUser = { uid: 'u1', name: 'Alice', email: 'alice@mailplus.com.au' };
  const bob: DebtAssignedUser = { uid: 'u2', name: 'Bob', email: 'bob@mailplus.com.au' };
  const carol: DebtAssignedUser = { uid: 'u3', name: 'Carol', email: 'carol@mailplus.com.au' };

  const targets: DebtCollectorTargetConfig[] = [
    { uid: 'u1', name: 'Alice', email: alice.email, status: 'active', targetSharePct: 75 },
    { uid: 'u2', name: 'Bob', email: bob.email, status: 'active', targetSharePct: 25 },
    { uid: 'u3', name: 'Carol', email: carol.email, status: 'on_leave', targetSharePct: 0 },
  ];

  // 1. Exclude on_leave / offboarded collectors from distribution
  const unassigned = [
    makeAccount('c1', 4000, 5),
    makeAccount('c2', 3000, 4),
    makeAccount('c3', 2000, 3),
    makeAccount('c4', 1000, 2),
  ];

  const assigned = distributeAccountsByQuota(
    unassigned,
    unassigned,
    targets,
    'weighted_balance',
    'Manager'
  );

  assert.equal(assigned.length, 4, 'All 4 accounts should be assigned');
  assert.equal(
    assigned.some((a) => a.assignedTo.uid === 'u3'),
    false,
    'On-leave collector Carol must not receive accounts'
  );

  const aliceTotal = assigned
    .filter((a) => a.assignedTo.uid === 'u1')
    .reduce((s, a) => s + (unassigned.find((u) => u.companyId === a.companyId)?.totalOverdueBalance || 0), 0);
  const bobTotal = assigned
    .filter((a) => a.assignedTo.uid === 'u2')
    .reduce((s, a) => s + (unassigned.find((u) => u.companyId === a.companyId)?.totalOverdueBalance || 0), 0);

  assert.ok(aliceTotal > bobTotal, `Alice (75%) should get more balance (${aliceTotal}) than Bob (25%, ${bobTotal})`);

  // 2. Workload summary computes customer count, invoice count, and coveredAwayCount
  const allAccounts = [
    makeAccount('c1', 4000, 5, alice, {
      coveredFor: {
        coveredForUid: 'u3',
        coveredForName: 'Carol',
        reason: 'Annual Leave',
        coveredAt: '2026-11-26T00:00:00.000Z',
      },
    }),
    makeAccount('c2', 1000, 2, bob),
    makeAccount('c3', 500, 1, null),
  ];

  const summary = computeCollectorWorkloadSummary(allAccounts, [alice, bob, carol], targets);
  assert.equal(summary.totalOverdueCustomers, 3);
  assert.equal(summary.totalOverdueInvoices, 8);
  assert.equal(summary.unassigned.customerCount, 1);
  assert.equal(summary.unassigned.invoiceCount, 1);

  const aliceRow = summary.collectors.find((c) => c.uid === 'u1')!;
  assert.equal(aliceRow.customerCount, 1);
  assert.equal(aliceRow.invoiceCount, 5);
  assert.equal(aliceRow.coveringCount, 1);

  const carolRow = summary.collectors.find((c) => c.uid === 'u3')!;
  assert.equal(carolRow.status, 'on_leave');
  assert.equal(carolRow.coveredAwayCount, 1);

  // 3. Transfer scope filtering
  const scopeTestAccounts = [
    makeAccount('s1', 1000, 2, alice, { agingBucket: '60+', maxDaysOverdue: 75 }),
    makeAccount('s2', 500, 1, alice, { debtStatus: 'Callback Scheduled', nextCallbackDate: '2026-11-27' }),
    makeAccount('s3', 200, 1, alice, { agingBucket: '1-15', maxDaysOverdue: 5 }),
  ];

  assert.equal(filterAccountsForTransfer(scopeTestAccounts, 'u1', 'all').length, 3);
  assert.equal(filterAccountsForTransfer(scopeTestAccounts, 'u1', 'urgent_60_plus').length, 1);
  assert.equal(filterAccountsForTransfer(scopeTestAccounts, 'u1', 'callbacks_and_promises').length, 1);

  console.log('All Debt Allocation Engine tests passed!');
}

runAllocationEngineTests();
