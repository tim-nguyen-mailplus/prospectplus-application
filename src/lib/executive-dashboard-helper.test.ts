import assert from 'node:assert/strict';
import {
  buildFinancialSummaryFromReport,
  formatExecutiveMonthLabel,
  formatFlexibleDateDisplay,
  parseFlexibleDateToMonthKey,
  summarizeCurrentMonthCancelled,
  summarizeCurrentMonthLeads,
  summarizeCurrentMonthSigned,
} from './executive-dashboard-helper';

function runTests() {
  // 1. Date parsing across formats
  assert.equal(parseFlexibleDateToMonthKey('16/11/2026'), '2026-11');
  assert.equal(parseFlexibleDateToMonthKey('5/11/26 14:30'), '2026-11');
  assert.equal(parseFlexibleDateToMonthKey('2026-11-04'), '2026-11');
  assert.equal(parseFlexibleDateToMonthKey('2026-11-16T05:10:00.000Z'), '2026-11');
  assert.equal(parseFlexibleDateToMonthKey(null), null);
  assert.equal(formatExecutiveMonthLabel('2026-11'), 'November 2026');
  assert.equal(
    formatFlexibleDateDisplay('Wed Nov 04 2026 14:22:00 GMT+1100 (Australian Eastern Daylight Time)'),
    '04 Nov 2026'
  );
  assert.equal(formatFlexibleDateDisplay('15/11/2026'), '15 Nov 2026');
  assert.equal(formatFlexibleDateDisplay('2026-11-12T05:10:00.000Z'), '12 Nov 2026');

  // 2. Leads summary & status breakdown
  const leads = [
    { id: '1', dateLeadEntered: '02/11/2026', customerStatus: 'Hot Lead' },
    { id: '2', dateLeadEntered: '2026-11-05', bucket: 'inbound', customerStatus: 'Quote Sent' },
    { id: '3', dateCreated: '2026-11-10T01:00:00Z', fieldSales: true, customerStatus: 'Won', signedUpAt: '2026-11-12' },
    { id: '4', dateLeadEntered: '15/11/2026', customerStatus: 'Won', signedUpAt: '2026-11-15' },
    { id: '5', dateLeadEntered: '10/10/2026', customerStatus: 'Hot Lead' }, // previous month -> excluded
    { id: '6', dateLeadEntered: '2026-11-06', bucket: 'outbound', originalBucket: 'inbound', customerStatus: 'Quote Sent' }, // moved from inbound -> still inbound
    { id: '7', dateLeadEntered: '2026-11-07', bucket: 'outbound', bucketHistory: [{ oldBucket: 'inbound', newBucket: 'outbound' }], customerStatus: 'Hot Lead' }, // history inbound -> inbound
    { id: '8', dateLeadEntered: '2026-11-08', customerSource: 'Website', customerStatus: 'Hot Lead' }, // website source -> inbound
    { id: '9', dateLeadEntered: '2026-11-09', bucket: 'inbound', isDuplicate: true, customerStatus: 'Hot Lead' }, // duplicate -> excluded from leads
    { id: '10', dateLeadEntered: '2026-08-22', bucket: 'account_manager', originalBucket: 'inbound', isDuplicate: true, customerStatus: 'Won', signedUpAt: '2026-11-16T05:10:23.681Z' }, // signed in Nov even if duplicate flag on lead
  ];

  const leadsSummary = summarizeCurrentMonthLeads(leads, '2026-11');
  assert.equal(leadsSummary.totalLeads, 7);
  assert.deepEqual(leadsSummary.channelTotals, { outbound: 2, inbound: 4, field: 1 });
  assert.equal(leadsSummary.statusBreakdown[0].status, 'Hot Lead');
  assert.equal(leadsSummary.statusBreakdown[0].count, 3);

  // 3. Signed customers summary
  const signed = summarizeCurrentMonthSigned(leads, '2026-11');
  assert.equal(signed.signedCount, 3);
  assert.deepEqual(signed.signedByChannel, { outbound: 1, inbound: 1, field: 1 });

  // 4. Cancelled customers summary (deduped + excludes Saved)
  const cancellations = [
    { id: 'c1', netsuiteId: 'NS-1', cancellationDate: '2026-11-03', status: 'Cancelled', cancellationReason: 'Pricing' },
    { id: 'c2', netsuiteId: 'NS-1', cancellationDate: '2026-11-04', status: 'Cancelled', cancellationReason: 'Pricing' }, // duplicate
    { id: 'c3', netsuiteId: 'NS-2', cancellationDate: '2026-11-08', status: 'Saved', cancellationReason: 'Pricing' }, // saved -> excluded
    { id: 'c4', netsuiteId: 'NS-3', trueServiceCancellationDate: '2026-11-14', status: 'Lost', cancellationReason: 'Closed Business' },
    { id: 'c5', netsuiteId: 'NS-4', cancellationDate: '2026-10-20', status: 'Cancelled', cancellationReason: 'Pricing' }, // wrong month
  ];

  const cancelled = summarizeCurrentMonthCancelled(cancellations, '2026-11');
  assert.equal(cancelled.cancelledCount, 2);
  assert.deepEqual(cancelled.cancelledReasons, [
    { reason: 'Closed Business', count: 1 },
    { reason: 'Pricing', count: 1 },
  ]);

  // 5. Financial summary reconciliation
  const fin = buildFinancialSummaryFromReport({
    totalInvoicedExGst: 9000,
    totalInvoicedIncGst: 9900,
    totalCreditMemosExGst: 1000,
    totalCreditMemosIncGst: 1100,
    grossInvoicedExGst: 10000,
    totalCommissionExGst: 6000,
    totalCommissionIncGst: 6600,
    totalBillCreditsExGst: 500,
    totalBillCreditsIncGst: 550,
    grossCommissionExGst: 6500,
    franchisorRetainedExGst: 3000,
    totalInvoicesCount: 20,
    paidInvoicesCount: 15,
    awaitingInvoicesCount: 5,
    collectionRatePercent: 75,
  });

  assert.equal(fin.grossInvoicedExGst, 10000);
  assert.equal(fin.creditMemosExGst, 1000);
  assert.equal(fin.netRevenueExGst, 9000);
  assert.equal(fin.grossBillsExGst, 6500);
  assert.equal(fin.billCreditsExGst, 500);
  assert.equal(fin.netBillsExGst, 6000);
  assert.equal(fin.retainedMarginExGst, 3000);
  assert.equal(fin.marginPercent, 33.3);

  console.log('All executive-dashboard-helper tests passed!');
}

runTests();
