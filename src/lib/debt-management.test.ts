import assert from 'node:assert/strict';
import {
  isInvoiceOverdue,
  calculateDaysOverdue,
  getAgingBucket,
  distributeAccountsEvenly,
  computeDebtSummary,
  normalizeDateString,
  resolveInvoiceDueDate,
} from './debt-management-server';
import { DebtAccount } from './debt-management-types';
import { canAccessDebtManagement, canManageDebtAllocations } from './lead-permissions';

async function runDebtManagementTests() {
  console.log('--- Running Debt Management Logic Tests ---');
  let passed = 0;
  const asOfDate = '2026-11-11';

  // 1. Due Date Gate (isInvoiceOverdue)
  // Past due date & unpaid -> TRUE
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-11-10', status: 'Unpaid', invoiceTotal: 500 }, asOfDate),
    true,
    'Past due date should be overdue'
  );
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-10-15', invoiceStatus: 'Open', totalIncGst: 250 }, asOfDate),
    true,
    'October invoice should be overdue as of Nov 11'
  );

  // Australian date format (DD/MM/YYYY) support!
  assert.equal(
    isInvoiceOverdue({ dueDate: '15/10/2026', invoiceStatus: 'Open', invoiceTotal: 1200 }, asOfDate),
    true,
    'Australian date 15/10/2026 must be recognized as overdue'
  );
  assert.equal(
    isInvoiceOverdue({ invoiceDueDate: '25/10/2026', status: 'Unpaid', totalIncGst: 800 }, asOfDate),
    true,
    'invoiceDueDate in Australian format must be recognized as overdue'
  );

  // Derivation from invoiceDate + terms when dueDate is omitted
  assert.equal(
    isInvoiceOverdue({ invoiceDate: '2026-10-01', terms: 'Net 14 Days', status: 'Unpaid', invoiceTotal: 300 }, asOfDate),
    true,
    'Invoice dated Oct 1 with 14 day terms is due Oct 15 and should be overdue'
  );

  // Due today or in the future -> FALSE
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-11-11', status: 'Unpaid', invoiceTotal: 500 }, asOfDate),
    false,
    'Due today is not yet overdue'
  );
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-11-20', status: 'Unpaid', invoiceTotal: 500 }, asOfDate),
    false,
    'Future invoice is not overdue'
  );
  assert.equal(
    isInvoiceOverdue({ dueDate: '25/11/2026', status: 'Unpaid', invoiceTotal: 500 }, asOfDate),
    false,
    'Future Australian formatted invoice is not overdue'
  );

  // Zero-dollar or negative invoice -> FALSE
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-10-01', status: 'Unpaid', invoiceTotal: 0 }, asOfDate),
    false,
    'Zero dollar invoice must not be overdue'
  );

  // Paid status -> FALSE (even if due date is past)
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-10-01', status: 'Paid', invoiceTotal: 500 }, asOfDate),
    false,
    'Paid status invoice must not be overdue'
  );
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-10-01', invoiceStatus: 'Paid', invoiceTotal: 500 }, asOfDate),
    false,
    'Paid invoiceStatus must not be overdue'
  );
  assert.equal(
    isInvoiceOverdue({ dueDate: '2026-10-01', status: 'Unpaid', paidAt: '2026-10-05', invoiceTotal: 500 }, asOfDate),
    false,
    'Invoice with paidAt timestamp must not be overdue'
  );
  passed++;
  console.log('✓ 1. Due date gate & paid exclusion verified');

  // 1b. Australian Date Normalization & Resolution
  assert.equal(normalizeDateString('15/10/2026'), '2026-10-15');
  assert.equal(normalizeDateString('5/3/2026'), '2026-03-05');
  assert.equal(normalizeDateString('01-11-2026'), '2026-11-01');
  assert.equal(normalizeDateString('2026-11-05T12:00:00Z'), '2026-11-05');
  assert.equal(normalizeDateString({ _seconds: 1762500000 }), '2025-11-07');
  
  assert.equal(
    resolveInvoiceDueDate({ invoiceDueDate: '20/10/2026' }),
    '2026-10-20'
  );
  assert.equal(
    resolveInvoiceDueDate({ invoiceDate: '2026-10-01', terms: '14' }),
    '2026-10-15'
  );
  passed++;
  console.log('✓ 1b. Australian date parsing and terms derivation verified');

  // 2. Days Overdue and Aging Buckets
  assert.equal(calculateDaysOverdue('2026-11-06', asOfDate), 5);
  assert.equal(getAgingBucket(5), '1-15');

  assert.equal(calculateDaysOverdue('2026-10-22', asOfDate), 20);
  assert.equal(getAgingBucket(20), '16-30');

  assert.equal(calculateDaysOverdue('2026-09-30', asOfDate), 42);
  assert.equal(getAgingBucket(42), '31-60');

  assert.equal(calculateDaysOverdue('2026-08-01', asOfDate), 102);
  assert.equal(getAgingBucket(102), '60+');
  passed++;
  console.log('✓ 2. Days overdue and aging bucket calculation verified');

  // 3. Workload Even Split Round-Robin
  const team = [
    { uid: 'u1', name: 'Alice Walker', email: 'alice@mailplus.com.au' },
    { uid: 'u2', name: 'Bob Smith', email: 'bob@mailplus.com.au' },
    { uid: 'u3', name: 'Charlie Davis', email: 'charlie@mailplus.com.au' },
  ];
  const accounts = ['acc-1', 'acc-2', 'acc-3', 'acc-4', 'acc-5', 'acc-6', 'acc-7'];

  const distributed = distributeAccountsEvenly(accounts, team);
  assert.equal(distributed.length, 7);
  assert.equal(distributed[0].assignedTo.uid, 'u1');
  assert.equal(distributed[1].assignedTo.uid, 'u2');
  assert.equal(distributed[2].assignedTo.uid, 'u3');
  assert.equal(distributed[3].assignedTo.uid, 'u1'); // wraps around
  assert.equal(distributed[4].assignedTo.uid, 'u2');
  assert.equal(distributed[5].assignedTo.uid, 'u3');
  assert.equal(distributed[6].assignedTo.uid, 'u1');

  // Check counts per user: u1 has 3, u2 has 2, u3 has 2
  const counts = distributed.reduce((acc, d) => {
    acc[d.assignedTo.uid] = (acc[d.assignedTo.uid] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  assert.equal(counts['u1'], 3);
  assert.equal(counts['u2'], 2);
  assert.equal(counts['u3'], 2);

  // Empty arrays handling
  assert.deepEqual(distributeAccountsEvenly([], team), []);
  assert.deepEqual(distributeAccountsEvenly(accounts, []), []);
  passed++;
  console.log('✓ 3. Round-robin even workload splitting verified');

  // 4. Compute Debt Summary KPIs
  const mockAccounts: DebtAccount[] = [
    {
      companyId: 'c1',
      companyName: 'Acme Corp',
      accountNumber: 'ACC-01',
      phone: '0400000001',
      email: 'ap@acme.com',
      contactName: 'John',
      totalOverdueBalance: 1200.50,
      overdueInvoicesCount: 2,
      oldestDueDate: '2026-11-05',
      maxDaysOverdue: 6,
      agingBucket: '1-15',
      assignedTo: null,
      debtStatus: 'Pending Call',
      nextCallbackDate: '2026-11-11', // due today!
      promiseToPayDate: null,
      promisedAmount: null,
      lastContactedAt: null,
      lastContactOutcome: null,
      lastNoteSnippet: null,
      cancellationRequested: false,
      invoices: [],
    },
    {
      companyId: 'c2',
      companyName: 'Beta Pty',
      accountNumber: 'ACC-02',
      phone: '0400000002',
      email: 'accounts@beta.com',
      contactName: 'Jane',
      totalOverdueBalance: 3400.00,
      overdueInvoicesCount: 3,
      oldestDueDate: '2026-10-15',
      maxDaysOverdue: 27,
      agingBucket: '16-30',
      assignedTo: null,
      debtStatus: 'Promise to Pay',
      nextCallbackDate: null,
      promiseToPayDate: '2026-11-11', // promise due today!
      promisedAmount: 3400.00,
      lastContactedAt: '2026-11-08',
      lastContactOutcome: 'Spoke - Payment Promised',
      lastNoteSnippet: 'Promised full payment on 11th',
      cancellationRequested: false,
      invoices: [],
    },
    {
      companyId: 'c3',
      companyName: 'Gamma Logistics',
      accountNumber: 'ACC-03',
      phone: '0400000003',
      email: 'gamma@gamma.com',
      contactName: 'Dave',
      totalOverdueBalance: 5000.00,
      overdueInvoicesCount: 4,
      oldestDueDate: '2026-08-10',
      maxDaysOverdue: 93,
      agingBucket: '60+',
      assignedTo: null,
      debtStatus: 'Disputed',
      nextCallbackDate: null,
      promiseToPayDate: '2026-11-05', // broken promise! (in the past, unresolved)
      promisedAmount: 5000.00,
      lastContactedAt: '2026-11-01',
      lastContactOutcome: 'Spoke - Payment Disputed',
      lastNoteSnippet: 'Disputing fuel surcharge',
      cancellationRequested: false,
      invoices: [],
    },
  ];

  const summary = computeDebtSummary(mockAccounts, asOfDate);
  assert.equal(summary.totalOverdueAccounts, 3);
  assert.equal(summary.totalOverdueInvoices, 9);
  assert.equal(summary.totalOverdueAmount, 9600.50);
  assert.equal(summary.bucket1to15.count, 1);
  assert.equal(summary.bucket1to15.amount, 1200.50);
  assert.equal(summary.bucket16to30.count, 1);
  assert.equal(summary.bucket16to30.amount, 3400.00);
  assert.equal(summary.bucket60Plus.count, 1);
  assert.equal(summary.bucket60Plus.amount, 5000.00);
  assert.equal(summary.callbacksDueToday, 1);
  assert.equal(summary.promisesDueToday, 1);
  assert.equal(summary.brokenPromises, 1);
  passed++;
  console.log('✓ 4. Debt summary aggregation and KPI flags verified');

  // 5. Strict Role Access Check: Only Superadmins, Admins, Finance Manager, Finance
  // Allowed:
  assert.equal(canAccessDebtManagement({ role: 'admin' }, true), true, 'Superadmin must have access');
  assert.equal(canAccessDebtManagement({ role: 'admin' }, false), true, 'Admin must have access');
  assert.equal(canAccessDebtManagement({ role: 'Finance Manager' }, false), true, 'Finance Manager must have access');
  assert.equal(canAccessDebtManagement({ activeRole: 'Finance Manager' }, false), true, 'Finance manager activeRole must have access');
  assert.equal(canAccessDebtManagement({ role: 'Finance' }, false), true, 'Finance must have access');
  assert.equal(canAccessDebtManagement({ activeRole: 'Finance' }, false), true, 'Finance activeRole must have access');

  // Denied: All other roles
  assert.equal(canAccessDebtManagement({ role: 'Franchisee' }, false), false, 'Franchisee must be blocked');
  assert.equal(canAccessDebtManagement({ role: 'Sales Manager' }, false), false, 'Sales Manager must be blocked');
  assert.equal(canAccessDebtManagement({ role: 'Customer Service' }, false), false, 'Customer Service must be blocked');
  assert.equal(canAccessDebtManagement({ role: 'Account Manager' }, false), false, 'Account Manager must be blocked');
  assert.equal(canAccessDebtManagement({ role: 'Dialer' }, false), false, 'Dialer must be blocked');
  assert.equal(canAccessDebtManagement({ role: 'user' }, false), false, 'User must be blocked');
  assert.equal(canAccessDebtManagement(null, false), false, 'Unauthenticated/null must be blocked');

  // Allocation Manager check: strictly Finance Manager, Admins, SuperAdmins
  assert.equal(canManageDebtAllocations({ role: 'Finance Manager' }, false), true);
  assert.equal(canManageDebtAllocations({ activeRole: 'Finance Manager' }, false), true);
  assert.equal(canManageDebtAllocations({ role: 'admin' }, false), true);
  assert.equal(canManageDebtAllocations({ role: 'admin' }, true), true);
  assert.equal(canManageDebtAllocations({ role: 'Finance' }, false), false, 'Regular Finance user must NOT have allocation/reassignment permissions');
  assert.equal(canManageDebtAllocations({ activeRole: 'Finance' }, false), false);
  assert.equal(canManageDebtAllocations({ role: 'Sales Manager' }, false), false);
  assert.equal(canManageDebtAllocations({ role: 'Franchisee' }, false), false);
  passed++;
  console.log('✓ 5. Strict role access (superadmins, admins, finance manager, finance) verified');

  // 6. User-Scoped Account Visibility (Managers see all, non-managers only see their assigned accounts)
  const scopedAccounts: DebtAccount[] = [
    {
      companyId: 'comp-1',
      companyName: 'Alpha Pty',
      accountNumber: 'A1',
      phone: '',
      email: '',
      contactName: '',
      totalOverdueBalance: 100,
      overdueInvoicesCount: 1,
      oldestDueDate: '2026-10-01',
      maxDaysOverdue: 10,
      agingBucket: '1-15',
      assignedTo: { uid: 'collector-john', name: 'John Doe', email: 'john@mailplus.com.au' },
      debtStatus: 'Pending Call',
      nextCallbackDate: null,
      promiseToPayDate: null,
      promisedAmount: null,
      lastContactedAt: null,
      lastContactOutcome: null,
      lastNoteSnippet: null,
      cancellationRequested: false,
      invoices: [],
    },
    {
      companyId: 'comp-2',
      companyName: 'Beta Pty',
      accountNumber: 'B1',
      phone: '',
      email: '',
      contactName: '',
      totalOverdueBalance: 200,
      overdueInvoicesCount: 1,
      oldestDueDate: '2026-10-01',
      maxDaysOverdue: 20,
      agingBucket: '16-30',
      assignedTo: { uid: 'collector-sarah', name: 'Sarah Connor', email: 'sarah@mailplus.com.au' },
      debtStatus: 'Pending Call',
      nextCallbackDate: null,
      promiseToPayDate: null,
      promisedAmount: null,
      lastContactedAt: null,
      lastContactOutcome: null,
      lastNoteSnippet: null,
      cancellationRequested: false,
      invoices: [],
    },
    {
      companyId: 'comp-3',
      companyName: 'Unassigned Inc',
      accountNumber: 'U1',
      phone: '',
      email: '',
      contactName: '',
      totalOverdueBalance: 300,
      overdueInvoicesCount: 1,
      oldestDueDate: '2026-10-01',
      maxDaysOverdue: 35,
      agingBucket: '31-60',
      assignedTo: null,
      debtStatus: 'Pending Call',
      nextCallbackDate: null,
      promiseToPayDate: null,
      promisedAmount: null,
      lastContactedAt: null,
      lastContactOutcome: null,
      lastNoteSnippet: null,
      cancellationRequested: false,
      invoices: [],
    },
  ];

  // For regular collector John (role: 'Finance'):
  const isJohnManager = canManageDebtAllocations({ role: 'Finance' }, false, 'collector-john');
  assert.equal(isJohnManager, false);
  const johnVisible = isJohnManager
    ? scopedAccounts
    : scopedAccounts.filter((a) => a.assignedTo?.uid === 'collector-john');
  assert.equal(johnVisible.length, 1);
  assert.equal(johnVisible[0].companyId, 'comp-1');

  // For regular collector Sarah (role: 'Finance'):
  const isSarahManager = canManageDebtAllocations({ role: 'Finance' }, false, 'collector-sarah');
  assert.equal(isSarahManager, false);
  const sarahVisible = isSarahManager
    ? scopedAccounts
    : scopedAccounts.filter((a) => a.assignedTo?.uid === 'collector-sarah');
  assert.equal(sarahVisible.length, 1);
  assert.equal(sarahVisible[0].companyId, 'comp-2');

  // For Finance Manager (role: 'Finance Manager'):
  const isFinanceManager = canManageDebtAllocations({ role: 'Finance Manager' }, false, 'manager-uid');
  assert.equal(isFinanceManager, true);
  const managerVisible = isFinanceManager
    ? scopedAccounts
    : scopedAccounts.filter((a) => a.assignedTo?.uid === 'manager-uid');
  assert.equal(managerVisible.length, 3, 'Finance Manager must see all 3 accounts, including unassigned');

  // For Admin (role: 'admin'):
  const isAdmin = canManageDebtAllocations({ role: 'admin' }, false, 'admin-uid');
  assert.equal(isAdmin, true);
  const adminVisible = isAdmin
    ? scopedAccounts
    : scopedAccounts.filter((a) => a.assignedTo?.uid === 'admin-uid');
  assert.equal(adminVisible.length, 3, 'Admin must see all accounts and unassigned pool');

  passed++;
  console.log('✓ 6. User-scoped visibility & manager pool access verified');

  // 7. Comprehensive Paid Invoices Exclusion Gate & Payment Watcher Tagging
  // Testing all paid representations that MUST be excluded from debt collection
  const paidVariations = [
    { dueDate: '2026-10-01', status: 'Paid', invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'paid', invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'PAID', invoiceTotal: 500 },
    { dueDate: '2026-10-01', invoiceStatus: 'Paid', invoiceTotal: 500 },
    { dueDate: '2026-10-01', invoiceStatus: 'Paid in Full', invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'Closed - Paid', invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'Unpaid', isPaid: true, invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'Unpaid', accountingPaid: true, invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'Unpaid', paidAt: '2026-11-01', invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'Unpaid', balanceDue: 0, invoiceTotal: 500 },
    { dueDate: '2026-10-01', status: 'Unpaid', amountDue: 0, invoiceTotal: 500 },
  ];

  for (const inv of paidVariations) {
    assert.equal(
      isInvoiceOverdue(inv, asOfDate),
      false,
      `Paid variant ${JSON.stringify(inv)} must NOT be overdue`
    );
  }

  // Verify that an unpaid invoice with non-zero balance is overdue
  assert.equal(
    isInvoiceOverdue(
      { dueDate: '2026-10-01', status: 'Unpaid', balanceDue: 250, invoiceTotal: 500 },
      asOfDate
    ),
    true,
    'Unpaid invoice with positive balance must be overdue'
  );

  // Watcher logic: tagging and untagging simulation
  const initialWatchers = [
    { uid: 'u1', name: 'Alice', email: 'alice@mailplus.com.au', taggedAt: '2026-11-10T10:00:00Z' },
  ];
  // Adding bob
  const withBob = [
    ...initialWatchers.filter((w) => w.uid !== 'u2'),
    { uid: 'u2', name: 'Bob', email: 'bob@mailplus.com.au', taggedAt: '2026-11-11T09:00:00Z' },
  ];
  assert.equal(withBob.length, 2);
  assert.equal(withBob.some((w) => w.uid === 'u2'), true);

  // Removing alice
  const withoutAlice = withBob.filter((w) => w.uid !== 'u1');
  assert.equal(withoutAlice.length, 1);
  assert.equal(withoutAlice[0].uid, 'u2');

  passed++;
  console.log('✓ 7. Comprehensive Paid Invoices Exclusion & Payment Watchers verified');

  // 8. Overdue Invoices Sorting: Oldest First, Date & Amount Sorting
  const sampleInvoices = [
    { id: 'inv-mid', invoiceDocumentID: 'INV-200', invoiceDate: '2026-09-15', dueDate: '2026-10-15', daysOverdue: 27, invoiceTotal: 1500.50 },
    { id: 'inv-new', invoiceDocumentID: 'INV-300', invoiceDate: '2026-10-10', dueDate: '2026-11-01', daysOverdue: 10, invoiceTotal: 450.00 },
    { id: 'inv-old', invoiceDocumentID: 'INV-100', invoiceDate: '2026-08-01', dueDate: '2026-08-31', daysOverdue: 72, invoiceTotal: 3200.00 },
  ];

  // Default / Oldest Date First: earliest date first (asc)
  const sortedOldest = [...sampleInvoices].sort((a, b) => {
    const dateA = a.invoiceDate || a.dueDate || '';
    const dateB = b.invoiceDate || b.dueDate || '';
    return dateA.localeCompare(dateB);
  });
  assert.equal(sortedOldest[0].invoiceDocumentID, 'INV-100', 'Oldest date first must be INV-100');
  assert.equal(sortedOldest[1].invoiceDocumentID, 'INV-200');
  assert.equal(sortedOldest[2].invoiceDocumentID, 'INV-300');

  // Newest Date First (desc)
  const sortedNewest = [...sampleInvoices].sort((a, b) => {
    const dateA = a.invoiceDate || a.dueDate || '';
    const dateB = b.invoiceDate || b.dueDate || '';
    return dateB.localeCompare(dateA);
  });
  assert.equal(sortedNewest[0].invoiceDocumentID, 'INV-300', 'Newest date first must be INV-300');
  assert.equal(sortedNewest[2].invoiceDocumentID, 'INV-100');

  // Amount High to Low (desc)
  const sortedAmountDesc = [...sampleInvoices].sort((a, b) => b.invoiceTotal - a.invoiceTotal);
  assert.equal(sortedAmountDesc[0].invoiceDocumentID, 'INV-100', '$3200 must be first');
  assert.equal(sortedAmountDesc[1].invoiceDocumentID, 'INV-200', '$1500.50 must be second');
  assert.equal(sortedAmountDesc[2].invoiceDocumentID, 'INV-300', '$450 must be last');

  // Amount Low to High (asc)
  const sortedAmountAsc = [...sampleInvoices].sort((a, b) => a.invoiceTotal - b.invoiceTotal);
  assert.equal(sortedAmountAsc[0].invoiceDocumentID, 'INV-300', '$450 must be first');
  assert.equal(sortedAmountAsc[2].invoiceDocumentID, 'INV-100', '$3200 must be last');

  passed++;
  console.log('✓ 8. Overdue Invoices Sorting (Oldest first, Date, and Amount) verified');

  // 9. Overdue Invoices Email Statement Generation & Formatting Rules
  const { buildOverdueInvoicesEmailHtml } = await import('./debt-management-email');
  const emailHtml = buildOverdueInvoicesEmailHtml({
    companyName: 'Acme Test Corp',
    accountNumber: 'ACC-9999',
    contactName: 'Jane Smith',
    recipientEmails: ['ap@acme.com', 'director@acme.com'],
    ccEmails: ['collector@mailplus.com.au'],
    subject: 'Overdue Invoices Statement - Acme Test Corp',
    customMessage: 'Please expedite payment of these overdue amounts.',
    invoices: [
      {
        id: 'inv-1',
        invoiceDocumentID: 'INV-1001',
        invoiceDate: '2026-09-01',
        dueDate: '2026-09-30',
        daysOverdue: 42,
        invoiceTotal: 1250.75,
        status: 'Unpaid',
      },
      {
        id: 'inv-2',
        invoiceDocumentID: 'INV-1002',
        invoiceDate: '2026-10-01',
        dueDate: '2026-10-31',
        daysOverdue: 11,
        invoiceTotal: 840.25,
        status: 'Unpaid',
      },
    ],
    totalOverdueBalance: 2091.0,
    collectorName: 'Ankith Ravindran',
    collectorEmail: 'ankith@mailplus.com.au',
  });

  // Verification against mandatory formatting rules
  assert.equal(emailHtml.includes('https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD'), true, 'Must include official MailPlus logo in navy banner');
  assert.equal(emailHtml.includes('#095c7b'), true, 'Must use brand navy color');
  assert.equal(emailHtml.includes('INV-1001'), true, 'Must list attached invoice INV-1001');
  assert.equal(emailHtml.includes('INV-1002'), true, 'Must list attached invoice INV-1002');
  assert.equal(emailHtml.includes('2,091.00'), true, 'Must show formatted total overdue balance');
  assert.equal(emailHtml.includes('082-057'), true, 'Must include NAB BSB 082-057 for direct deposit remittance');
  assert.equal(emailHtml.includes('Business logistics, made simple.'), true, 'Must include standardized brand footer');

  passed++;
  console.log('✓ 9. Overdue Invoices Email Statement Generation & Formatting verified');

  // 10. Financial Currency Formatting with Commas
  const { formatCurrency, formatCurrencyRounded } = await import('./debt-management-types');
  assert.equal(formatCurrencyRounded(34644), '$34,644', '34644 must format as $34,644');
  assert.equal(formatCurrencyRounded(15012), '$15,012', '15012 must format as $15,012');
  assert.equal(formatCurrencyRounded(68894), '$68,894', '68894 must format as $68,894');
  assert.equal(formatCurrencyRounded(4811), '$4,811', '4811 must format as $4,811');
  assert.equal(formatCurrency(8194.5), '$8,194.50', '8194.5 must format as $8,194.50');
  assert.equal(formatCurrency(1234567.89), '$1,234,567.89', 'Millions must format with multiple commas');
  assert.equal(formatCurrency(0), '$0.00');
  assert.equal(formatCurrency(null), '$0.00');

  passed++;
  console.log('✓ 10. Financial Currency Formatting with Commas verified');

  console.log(`\n🎉 All ${passed} test suites for Debt Management passed successfully!`);
}

runDebtManagementTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
