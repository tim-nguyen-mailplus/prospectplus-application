import assert from 'node:assert/strict';
import { DebtCallNote } from './debt-management-types';
import {
  classifyCallOutcome,
  computeDebtReportingMetrics,
  RawCompanyMeta,
  RawPaidInvoiceRecord,
} from './debt-reporting-server';

function runTests() {
  let passed = 0;

  // 1. Outcome classification
  assert.equal(classifyCallOutcome('Spoke - Payment Promised'), 'connected_call');
  assert.equal(classifyCallOutcome('Spoke - Payment Disputed'), 'connected_call');
  assert.equal(classifyCallOutcome('Spoke - Customer Hardship'), 'connected_call');
  assert.equal(classifyCallOutcome('Left Voicemail'), 'attempt_no_contact');
  assert.equal(classifyCallOutcome('No Answer'), 'attempt_no_contact');
  assert.equal(classifyCallOutcome('Sent Email / SMS'), 'digital_outreach');
  assert.equal(classifyCallOutcome('Escalated to CS'), 'escalation');
  assert.equal(classifyCallOutcome('Fee Concession Applied'), 'concession');
  assert.equal(classifyCallOutcome('General Note'), 'internal_note');
  passed++;

  const companiesMeta = new Map<string, RawCompanyMeta>([
    [
      'comp-1',
      {
        companyId: 'comp-1',
        companyName: 'Acme Logistics Pty Ltd',
        franchiseeId: 'fran-syd',
        franchiseeName: 'Sydney CBD',
      },
    ],
    [
      'comp-2',
      {
        companyId: 'comp-2',
        companyName: 'Beta Freight Co',
        franchiseeId: 'fran-mel',
        franchiseeName: 'Melbourne East',
      },
    ],
    [
      'comp-3',
      {
        companyId: 'comp-3',
        companyName: 'Gamma Retail',
        franchiseeId: 'fran-syd',
        franchiseeName: 'Sydney CBD',
      },
    ],
  ]);

  const notes: DebtCallNote[] = [
    // Collector Alice called comp-1 on Nov 02 -> Promise to Pay Nov 06 ($1,200) -> Paid Nov 05 (Kept, 3 days)
    {
      id: 'n1',
      companyId: 'comp-1',
      note: 'Spoke to AP, EFT scheduled for Nov 06',
      outcome: 'Spoke - Payment Promised',
      promiseToPayDate: '2026-11-06',
      promisedAmount: 1200,
      authorUid: 'u-alice',
      authorName: 'Alice Collector',
      authorEmail: 'alice@mailplus.com.au',
      createdAt: '2026-11-02T10:00:00.000Z',
    },
    // Collector Bob left voicemail for comp-1 earlier on Nov 01 (last-touch should attribute to Alice's Nov 02 call)
    {
      id: 'n0',
      companyId: 'comp-1',
      note: 'Left voicemail',
      outcome: 'Left Voicemail',
      authorUid: 'u-bob',
      authorName: 'Bob Collector',
      authorEmail: 'bob@mailplus.com.au',
      createdAt: '2026-11-01T09:00:00.000Z',
    },
    // Collector Bob called comp-2 on Nov 03 -> Promise to Pay Nov 05 ($800) -> Unpaid by Nov 15 (Broken)
    {
      id: 'n2',
      companyId: 'comp-2',
      note: 'Promised to pay by Nov 05',
      outcome: 'Spoke - Payment Promised',
      promiseToPayDate: '2026-11-05',
      promisedAmount: 800,
      authorUid: 'u-bob',
      authorName: 'Bob Collector',
      authorEmail: 'bob@mailplus.com.au',
      createdAt: '2026-11-03T11:00:00.000Z',
    },
    // Collector Bob No Answer on comp-2 Nov 04
    {
      id: 'n3',
      companyId: 'comp-2',
      note: 'No answer',
      outcome: 'No Answer',
      authorUid: 'u-bob',
      authorName: 'Bob Collector',
      authorEmail: 'bob@mailplus.com.au',
      createdAt: '2026-11-04T14:00:00.000Z',
    },
    // General Note by Alice (should NOT inflate phone calls or attribute)
    {
      id: 'n4',
      companyId: 'comp-3',
      note: 'Internal account review',
      outcome: 'General Note',
      authorUid: 'u-alice',
      authorName: 'Alice Collector',
      authorEmail: 'alice@mailplus.com.au',
      createdAt: '2026-11-05T14:00:00.000Z',
    },
  ];

  const paidInvoices: RawPaidInvoiceRecord[] = [
    {
      invoiceId: 'inv-1',
      invoiceDocumentID: 'INV-1001',
      companyId: 'comp-1',
      companyName: 'Acme Logistics Pty Ltd',
      franchiseeId: 'fran-syd',
      franchiseeName: 'Sydney CBD',
      invoiceTotal: 1200,
      paidAtIso: '2026-11-05T15:00:00.000Z',
      paidDate: '2026-11-05',
    },
    {
      invoiceId: 'inv-2',
      invoiceDocumentID: 'INV-1002',
      companyId: 'comp-3',
      companyName: 'Gamma Retail',
      franchiseeId: 'fran-syd',
      franchiseeName: 'Sydney CBD',
      invoiceTotal: 500,
      paidAtIso: '2026-11-10T10:00:00.000Z',
      paidDate: '2026-11-10',
    },
  ];

  // 2. Full report computation
  const report = computeDebtReportingMetrics({
    notes,
    paidInvoices,
    companiesMeta,
    filters: {
      startDate: '2026-11-01',
      endDate: '2026-11-15',
      attributionWindowDays: 14,
      collectorUid: 'all',
      franchiseeId: 'all',
    },
    todayStr: '2026-11-15',
  });

  // 4 phone calls (n1, n0, n2, n3) — n4 is General Note so excluded from phone calls
  assert.equal(report.kpis.totalPhoneCalls, 4);
  assert.equal(report.kpis.connectedCalls, 2); // n1, n2
  assert.equal(report.kpis.contactRatePercent, 50);
  // inv-1 attributed to Alice (n1), inv-2 is organic (only General Note on comp-3)
  assert.equal(report.kpis.invoicesPaidPostCallCount, 1);
  assert.equal(report.kpis.dollarsCollectedPostCall, 1200);
  assert.equal(report.kpis.organicPaidInvoicesCount, 1);
  assert.equal(report.kpis.organicDollarsCollected, 500);
  assert.equal(report.kpis.avgDaysToPayAfterCall, 3);
  assert.equal(report.postCallPaidInvoices[0].collectorUid, 'u-alice');
  // Promises: n1 Kept, n2 Broken -> 50% kept rate
  assert.equal(report.kpis.promisesMadeCount, 2);
  assert.equal(report.kpis.promisesKeptCount, 1);
  assert.equal(report.kpis.promisesBrokenCount, 1);
  assert.equal(report.kpis.promiseKeptRatePercent, 50);
  passed++;

  // 3. Collector filter scopes calls & post-call paid invoices
  const bobReport = computeDebtReportingMetrics({
    notes,
    paidInvoices,
    companiesMeta,
    filters: {
      startDate: '2026-11-01',
      endDate: '2026-11-15',
      attributionWindowDays: 14,
      collectorUid: 'u-bob',
      franchiseeId: 'all',
    },
    todayStr: '2026-11-15',
  });
  assert.equal(bobReport.kpis.totalPhoneCalls, 3);
  assert.equal(bobReport.kpis.invoicesPaidPostCallCount, 0);
  passed++;

  // 4. Franchisee filter scopes to Melbourne East (comp-2 only)
  const melReport = computeDebtReportingMetrics({
    notes,
    paidInvoices,
    companiesMeta,
    filters: {
      startDate: '2026-11-01',
      endDate: '2026-11-15',
      attributionWindowDays: 14,
      collectorUid: 'all',
      franchiseeId: 'fran-mel',
    },
    todayStr: '2026-11-15',
  });
  assert.equal(melReport.kpis.totalPhoneCalls, 2);
  assert.equal(melReport.kpis.invoicesPaidPostCallCount, 0);
  assert.equal(melReport.kpis.promisesBrokenCount, 1);
  passed++;

  console.log(`All ${passed} test suites in debt-reporting.test.ts PASSED!`);
}

runTests();
