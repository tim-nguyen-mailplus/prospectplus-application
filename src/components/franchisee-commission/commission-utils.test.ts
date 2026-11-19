import assert from 'node:assert/strict';
import {
  computeMoMDelta,
  getPreviousMonth,
  formatCurrency,
  formatBillingMonth,
  computeMonthlyCommissionSummary,
  buildHistoricalMoMSeries,
  buildFranchiseeLeagueRows,
  sortFranchiseesAlphabetically,
  aggregateAllHistoricalSummaries,
  inferFranchiseeState,
  extractTopCustomerAccounts,
  isBillPaid,
  isBillVoided,
} from './commission-utils';
import { FranchiseeBill } from '@/lib/accounting-types';

async function runTests() {
  let passed = 0;

  // 1. computeMoMDelta
  const pos = computeMoMDelta(1200, 1000);
  assert.equal(pos.delta, 200);
  assert.equal(pos.percentChange, 20);
  assert.equal(pos.isPositive, true);
  assert.equal(pos.formattedPercent, '+20.0%');
  passed++;

  const neg = computeMoMDelta(800, 1000);
  assert.equal(neg.delta, -200);
  assert.equal(neg.percentChange, -20);
  assert.equal(neg.isPositive, false);
  assert.equal(neg.formattedPercent, '-20.0%');
  passed++;

  const zeroPrior = computeMoMDelta(500, 0);
  assert.equal(zeroPrior.delta, 500);
  assert.equal(zeroPrior.percentChange, 100);
  assert.equal(zeroPrior.isPositive, true);
  assert.equal(zeroPrior.formattedPercent, '+100.0%');
  passed++;

  const equalVal = computeMoMDelta(1000, 1000);
  assert.equal(equalVal.delta, 0);
  assert.equal(equalVal.percentChange, 0);
  assert.equal(equalVal.isPositive, true);
  assert.equal(equalVal.formattedPercent, '0.0%');
  passed++;

  // 2. getPreviousMonth
  assert.equal(getPreviousMonth('2026-10'), '2026-09');
  assert.equal(getPreviousMonth('2026-02'), '2026-01');
  assert.equal(getPreviousMonth('2026-01'), '2025-12');
  assert.equal(getPreviousMonth('invalid'), '');
  passed++;

  // 3. Formatting
  assert.equal(formatCurrency(1234.5), '$1,234.50');
  assert.equal(formatCurrency(0), '$0.00');
  assert.equal(formatBillingMonth('2026-10'), 'Oct 2026');
  assert.equal(formatBillingMonth('all'), 'All Billing Months');
  passed++;

  // 4. computeMonthlyCommissionSummary
  const mockBills: Partial<FranchiseeBill>[] = [
    {
      id: 'BILL-1',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-01',
      franchiseeName: 'MailPlus Sydney Central',
      customerInvoiceSubtotalExGst: 1000,
      billSubtotalExGst: 700,
      billTotalIncGst: 770,
      franchisorRetainedExGst: 300,
      commissionRatePercent: 70,
      status: 'Paid',
    },
    {
      id: 'BILL-2',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-01',
      franchiseeName: 'MailPlus Sydney Central',
      customerInvoiceSubtotalExGst: 500,
      billSubtotalExGst: 350,
      billTotalIncGst: 385,
      franchisorRetainedExGst: 150,
      commissionRatePercent: 70,
      status: 'Awaiting Customer Payment',
    },
    {
      id: 'BILL-3',
      billingMonth: '2026-09',
      franchiseeId: 'FRAN-01',
      franchiseeName: 'MailPlus Sydney Central',
      customerInvoiceSubtotalExGst: 1200,
      billSubtotalExGst: 840,
      billTotalIncGst: 924,
      franchisorRetainedExGst: 360,
      commissionRatePercent: 70,
      status: 'Paid',
    },
  ];

  const summary = computeMonthlyCommissionSummary(mockBills as FranchiseeBill[], '2026-10');
  assert.equal(summary.customerInvoicedExGst, 1500);
  assert.equal(summary.totalCommissionExGst, 1050);
  assert.equal(summary.totalCommissionIncGst, 1155);
  assert.equal(summary.paidCommissionIncGst, 770);
  assert.equal(summary.awaitingCommissionIncGst, 385);
  assert.equal(summary.franchisorRetainedExGst, 450);
  assert.equal(summary.billsCount, 2);
  assert.equal(summary.paidBillsCount, 1);
  assert.equal(summary.awaitingBillsCount, 1);
  assert.equal(summary.momDeltaCommissionExGst?.delta, 210);
  assert.equal(summary.momDeltaCommissionExGst?.percentChange, 25);
  assert.equal(summary.momDeltaCommissionExGst?.isPositive, true);
  passed++;

  // 5. buildHistoricalMoMSeries
  const series = buildHistoricalMoMSeries(mockBills as FranchiseeBill[]);
  assert.equal(series.length, 2);
  assert.equal(series[0].month, '2026-09');
  assert.equal(series[1].month, '2026-10');
  assert.equal(series[1].momDeltaCommissionExGst?.delta, 210);
  passed++;

  // 6. buildFranchiseeLeagueRows
  const mockLeagueBills: Partial<FranchiseeBill>[] = [
    {
      id: 'BILL-A1',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney East',
      customerInvoiceSubtotalExGst: 2000,
      billSubtotalExGst: 1400,
      billTotalIncGst: 1540,
      commissionRatePercent: 70,
      status: 'Paid',
    },
    {
      id: 'BILL-B1',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-MELB',
      franchiseeName: 'Melbourne CBD',
      customerInvoiceSubtotalExGst: 5000,
      billSubtotalExGst: 3500,
      billTotalIncGst: 3850,
      commissionRatePercent: 70,
      status: 'Paid',
    },
  ];

  const league = buildFranchiseeLeagueRows(mockLeagueBills as FranchiseeBill[], '2026-10');
  assert.equal(league.length, 2);
  assert.equal(league[0].franchiseeName, 'Melbourne CBD');
  assert.equal(league[0].totalCommissionExGst, 3500);
  assert.equal(league[1].franchiseeName, 'Sydney East');
  assert.equal(league[1].totalCommissionExGst, 1400);
  passed++;

  // 7. sortFranchiseesAlphabetically
  const list = [
    { name: 'MailPlus Brisbane 2' },
    { name: 'MailPlus Adelaide' },
    { name: 'MailPlus Brisbane 10' },
    { name: 'MailPlus Brisbane 1' },
  ];
  const sorted = sortFranchiseesAlphabetically(list);
  assert.deepEqual(
    sorted.map((s) => s.name),
    ['MailPlus Adelaide', 'MailPlus Brisbane 1', 'MailPlus Brisbane 2', 'MailPlus Brisbane 10']
  );
  passed++;

  // 8. aggregateAllHistoricalSummaries
  const sampleSeries = [
    {
      month: '2026-09',
      formattedMonth: 'Sep 2026',
      customerInvoicedExGst: 10000,
      totalCommissionExGst: 7000,
      totalCommissionIncGst: 7700,
      paidCommissionIncGst: 5000,
      awaitingCommissionIncGst: 2700,
      franchisorRetainedExGst: 3000,
      retainedMarginPercent: 30,
      billsCount: 50,
      paidBillsCount: 30,
      awaitingBillsCount: 20,
      averageCommissionRate: 70,
    },
    {
      month: '2026-10',
      formattedMonth: 'Oct 2026',
      customerInvoicedExGst: 12000,
      totalCommissionExGst: 8400,
      totalCommissionIncGst: 9240,
      paidCommissionIncGst: 9240,
      awaitingCommissionIncGst: 0,
      franchisorRetainedExGst: 3600,
      retainedMarginPercent: 30,
      billsCount: 60,
      paidBillsCount: 60,
      awaitingBillsCount: 0,
      averageCommissionRate: 70,
    },
  ];
  const cumulative = aggregateAllHistoricalSummaries(sampleSeries);
  assert.equal(cumulative.month, 'all');
  assert.equal(cumulative.customerInvoicedExGst, 22000);
  assert.equal(cumulative.totalCommissionExGst, 15400);
  assert.equal(cumulative.totalCommissionIncGst, 16940);
  assert.equal(cumulative.paidCommissionIncGst, 14240);
  assert.equal(cumulative.awaitingCommissionIncGst, 2700);
  assert.equal(cumulative.billsCount, 110);
  assert.equal(cumulative.paidBillsCount, 90);
  assert.equal(cumulative.awaitingBillsCount, 20);
  assert.equal(cumulative.retainedMarginPercent, 30);
  passed++;

  // 12. inferFranchiseeState
  assert.equal(inferFranchiseeState('MailPlus Sydney Central'), 'NSW');
  assert.equal(inferFranchiseeState('MailPlus Melbourne CBD'), 'VIC');
  assert.equal(inferFranchiseeState('MailPlus Brisbane North'), 'QLD');
  assert.equal(inferFranchiseeState('MailPlus Perth Central'), 'WA');
  assert.equal(inferFranchiseeState('MailPlus Adelaide Metro'), 'SA');
  assert.equal(inferFranchiseeState('MailPlus Hobart'), 'TAS');
  assert.equal(inferFranchiseeState('MailPlus Darwin'), 'NT');
  assert.equal(inferFranchiseeState('MailPlus Canberra Fyshwick'), 'ACT');
  assert.equal(inferFranchiseeState('MailPlus Regional QLD'), 'QLD');
  assert.equal(inferFranchiseeState('MailPlus Unknown', 'NSW'), 'NSW');
  passed++;

  // 13. extractTopCustomerAccounts
  const customerBills: Partial<FranchiseeBill>[] = [
    {
      customerId: 'CUST-A',
      customerName: 'Acme Logistics',
      customerInvoiceSubtotalExGst: 1000,
      billSubtotalExGst: 700,
      billTotalIncGst: 770,
      status: 'Paid',
    },
    {
      customerId: 'CUST-A',
      customerName: 'Acme Logistics',
      customerInvoiceSubtotalExGst: 500,
      billSubtotalExGst: 350,
      billTotalIncGst: 385,
      status: 'Paid',
    },
    {
      customerId: 'CUST-B',
      customerName: 'Beta Retail',
      customerInvoiceSubtotalExGst: 800,
      billSubtotalExGst: 560,
      billTotalIncGst: 616,
      status: 'Awaiting Customer Payment',
    },
  ];
  const topAccounts = extractTopCustomerAccounts(customerBills as FranchiseeBill[]);
  assert.equal(topAccounts.length, 2);
  assert.equal(topAccounts[0].customerName, 'Acme Logistics');
  assert.equal(topAccounts[0].customerInvoicedExGst, 1500);
  assert.equal(topAccounts[0].billsCount, 2);
  assert.equal(topAccounts[0].paymentStatus, 'Paid');
  assert.equal(topAccounts[1].customerName, 'Beta Retail');
  assert.equal(topAccounts[1].customerInvoicedExGst, 800);
  assert.equal(topAccounts[1].paymentStatus, 'Awaiting');
  passed++;

  // 14. isBillPaid & isBillVoided (Resolving "Paid in Full" vs "Awaiting pay")
  assert.equal(isBillPaid({ status: 'Paid in Full' }), true);
  assert.equal(isBillPaid({ status: 'Paid In Full' }), true);
  assert.equal(isBillPaid({ status: 'PAID IN FULL' }), true);
  assert.equal(isBillPaid({ status: 'Paid' }), true);
  assert.equal(isBillPaid({ status: 'paid' }), true);
  assert.equal(isBillPaid({ status: 'Fully Paid' }), true);
  assert.equal(isBillPaid({ status: 'Closed - Paid' }), true);
  assert.equal(isBillPaid({ customerInvoiceStatus: 'Paid in Full' }), true);
  assert.equal(isBillPaid({ customerInvoiceStatus: 'Paid' }), true);
  assert.equal(isBillPaid({ paidAt: '2026-10-15T00:00:00Z' }), true);
  assert.equal(isBillPaid({ paymentDate: '2026-10-15' }), true);
  assert.equal(isBillPaid({ amountOutstandingIncGst: 0, amountPaidIncGst: 770 }), true);

  // Awaiting checks
  assert.equal(isBillPaid({ status: 'Awaiting Customer Payment' }), false);
  assert.equal(isBillPaid({ status: 'Open' }), false);
  assert.equal(isBillPaid({ status: 'Pending' }), false);
  assert.equal(isBillPaid({}), false);

  // Voided checks
  assert.equal(isBillVoided({ status: 'Voided' }), true);
  assert.equal(isBillVoided({ status: 'Void' }), true);
  assert.equal(isBillVoided({ customerInvoiceStatus: 'Voided' }), true);
  assert.equal(isBillVoided({ status: 'Paid' }), false);
  assert.equal(isBillPaid({ status: 'Voided' }), false);
  assert.equal(isBillPaid({ status: 'Paid in Full', customerInvoiceStatus: 'Voided' }), false);
  passed++;

  // 15. Bill Credits deduction across MoM series, League Rows, Top Customers, and All-History Rollup
  const creditedBills: any[] = [
    {
      id: 'BILL-CR-1',
      franchiseeId: 'FRAN-CR',
      franchiseeName: 'Test Territory NSW',
      customerId: 'CUST-CR-1',
      customerName: 'Credited Corp',
      billingMonth: '2026-10',
      customerInvoiceSubtotalExGst: 1000,
      billSubtotalExGst: 700,
      billTotalIncGst: 770,
      billCreditTotalExGst: 200,
      billCreditTotalIncGst: 220,
      netBillPayableExGst: 500,
      netBillPayableIncGst: 550,
      commissionRatePercent: 70,
      franchisorRetainedExGst: 300,
      status: 'Awaiting Customer Payment',
    },
    {
      id: 'BILL-CR-2',
      franchiseeId: 'FRAN-CR',
      franchiseeName: 'Test Territory NSW',
      customerId: 'CUST-CR-2',
      customerName: 'Full Credit Corp',
      billingMonth: '2026-10',
      customerInvoiceSubtotalExGst: 500,
      billSubtotalExGst: 350,
      billTotalIncGst: 385,
      billCreditTotalExGst: 350,
      billCreditTotalIncGst: 385,
      netBillPayableExGst: 0,
      netBillPayableIncGst: 0,
      commissionRatePercent: 70,
      franchisorRetainedExGst: 150,
      status: 'Credited',
    },
  ];
  const crSeries = buildHistoricalMoMSeries(creditedBills as FranchiseeBill[], 'FRAN-CR');
  assert.equal(crSeries.length, 1);
  assert.equal(crSeries[0].totalCommissionExGst, 1050);
  assert.equal(crSeries[0].totalBillCreditsExGst, 550);
  assert.equal(crSeries[0].totalBillCreditsIncGst, 605);
  assert.equal(crSeries[0].netCommissionPayableExGst, 500);
  assert.equal(crSeries[0].netCommissionPayableIncGst, 550);
  assert.equal(crSeries[0].awaitingCommissionIncGst, 550);
  assert.equal(crSeries[0].creditedBillsCount, 1);
  assert.equal(crSeries[0].awaitingBillsCount, 1);

  const crAll = aggregateAllHistoricalSummaries(crSeries);
  assert.equal(crAll.totalBillCreditsExGst, 550);
  assert.equal(crAll.netCommissionPayableExGst, 500);
  assert.equal(crAll.creditedBillsCount, 1);

  const crLeague = buildFranchiseeLeagueRows(creditedBills as FranchiseeBill[], '2026-10');
  assert.equal(crLeague.length, 1);
  assert.equal(crLeague[0].totalBillCreditsExGst, 550);
  assert.equal(crLeague[0].netCommissionPayableExGst, 500);
  assert.equal(crLeague[0].awaitingCommissionIncGst, 550);

  const crTop = extractTopCustomerAccounts(creditedBills as FranchiseeBill[]);
  assert.equal(crTop[0].franchiseeCommissionExGst, 500);
  assert.equal(crTop[1].franchiseeCommissionExGst, 0);
  passed++;

  console.log(`[PASS] All ${passed} Commission Utils unit tests passed successfully.`);
}

runTests().catch((err) => {
  console.error('[FAIL] Commission Utils test failure:', err);
  process.exit(1);
});
