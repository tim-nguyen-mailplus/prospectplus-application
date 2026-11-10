import assert from 'node:assert/strict';
import {
  normalizeState,
  normalizeInvoiceType,
  extractBillingMonth,
  formatMonthLabel,
  computeFinancialReport,
  RawInvoiceData,
  RawFranchiseeBillData,
} from '../../../lib/financial-reporting-helper';

async function runTests() {
  let passed = 0;

  // 1. State normalization
  assert.equal(normalizeState('nsw'), 'NSW');
  assert.equal(normalizeState('Victoria'), 'VIC');
  assert.equal(normalizeState('Queensland'), 'QLD');
  assert.equal(normalizeState('WA'), 'WA');
  assert.equal(normalizeState(''), 'Other / National');
  passed++;

  // 2. Invoice type normalization
  assert.equal(normalizeInvoiceType('MP Products'), 'MP Products');
  assert.equal(normalizeInvoiceType('consumable satchels'), 'MP Products');
  assert.equal(normalizeInvoiceType('Service'), 'Service');
  assert.equal(normalizeInvoiceType('standard'), 'Standard');
  assert.equal(normalizeInvoiceType('- None -'), 'Service');
  passed++;

  // 3. Billing month extraction
  assert.equal(extractBillingMonth('2026-10-15'), '2026-10');
  assert.equal(extractBillingMonth('15/10/2026'), '2026-10');
  assert.equal(extractBillingMonth('2026-09-01T00:00:00.000Z'), '2026-09');
  assert.equal(formatMonthLabel('2026-10'), 'Oct 2026');
  passed++;

  // 4. End-to-end report computation
  const mockInvoices: RawInvoiceData[] = [
    {
      id: 'INV-1001',
      invoiceDate: '2026-10-05',
      invoiceTotal: 1100, // $1000 ex GST, $100 GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-01',
      customerName: 'Acme Corp',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW', suburb: 'Alexandria', postcode: '2015' },
      items: [
        { service: 'Express Courier Satchel', qty: 10, rate: 100, totalAmount: 1100 },
      ],
    },
    {
      id: 'INV-1002',
      invoiceDate: '2026-10-12',
      invoiceTotal: 550, // $500 ex GST, $50 GST
      invoiceType: 'Service',
      invoiceStatus: 'Awaiting Payment',
      customerId: 'CUST-02',
      customerName: 'Beta Logistics',
      franchiseeId: 'FRAN-WAT',
      franchiseeName: 'MailPlus Waterloo',
      billingAddress: { state: 'NSW', suburb: 'Waterloo', postcode: '2017' },
      items: [
        { service: 'Daily Mail Run', qty: 5, rate: 100, totalAmount: 550 },
      ],
    },
    {
      id: 'INV-1003',
      invoiceDate: '2026-10-20',
      invoiceTotal: 220, // $200 ex GST, $20 GST
      invoiceType: 'MP Products',
      invoiceStatus: 'Paid',
      customerId: 'CUST-03',
      customerName: 'Gamma Retail',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'VIC', suburb: 'Richmond', postcode: '3121' },
      items: [
        { service: 'Packaging Satchels 500g', qty: 20, rate: 10, totalAmount: 220 },
      ],
    },
  ];

  const mockBills: RawFranchiseeBillData[] = [
    {
      id: 'BILL-INV-1001',
      linkedInvoiceId: 'INV-1001',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      customerInvoiceSubtotalExGst: 1000,
      customerInvoiceGstTotal: 100,
      customerInvoiceTotalIncGst: 1100,
      billSubtotalExGst: 700, // 70% commission
      billGstTotal: 70,
      billTotalIncGst: 770,
      franchisorRetainedExGst: 300, // 30% margin
      status: 'Paid',
      lines: [
        {
          itemCode: 'EXP-01',
          itemName: 'Express Courier Satchel',
          qty: 10,
          customerLineTotalExGst: 1000,
          billLineTotalExGst: 700,
          franchisorRetainedExGst: 300,
        },
      ],
    },
    {
      id: 'BILL-INV-1002',
      linkedInvoiceId: 'INV-1002',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-WAT',
      franchiseeName: 'MailPlus Waterloo',
      customerInvoiceSubtotalExGst: 500,
      customerInvoiceGstTotal: 50,
      customerInvoiceTotalIncGst: 550,
      billSubtotalExGst: 350,
      billGstTotal: 35,
      billTotalIncGst: 385,
      franchisorRetainedExGst: 150,
      status: 'Awaiting Customer Payment',
      lines: [
        {
          itemCode: 'MAIL-01',
          itemName: 'Daily Mail Run',
          qty: 5,
          customerLineTotalExGst: 500,
          billLineTotalExGst: 350,
          franchisorRetainedExGst: 150,
        },
      ],
    },
    {
      id: 'BILL-INV-1003',
      linkedInvoiceId: 'INV-1003',
      billingMonth: '2026-10',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      customerInvoiceSubtotalExGst: 200,
      customerInvoiceGstTotal: 20,
      customerInvoiceTotalIncGst: 220,
      billSubtotalExGst: 140,
      billGstTotal: 14,
      billTotalIncGst: 154,
      franchisorRetainedExGst: 60,
      status: 'Paid',
      lines: [
        {
          itemCode: 'PROD-01',
          itemName: 'Packaging Satchels 500g',
          qty: 20,
          customerLineTotalExGst: 200,
          billLineTotalExGst: 140,
          franchisorRetainedExGst: 60,
        },
      ],
    },
  ];

  const stateMap = new Map<string, string>([
    ['FRAN-ALEX', 'NSW'],
    ['FRAN-WAT', 'NSW'],
  ]);

  const report = computeFinancialReport(mockInvoices, mockBills, stateMap, { month: '2026-10' });

  // Verify KPIs
  assert.equal(report.kpis.totalInvoicedExGst, 1700);
  assert.equal(report.kpis.totalInvoicedIncGst, 1870);
  assert.equal(report.kpis.totalCommissionExGst, 1190);
  assert.equal(report.kpis.totalCommissionIncGst, 1309);
  assert.equal(report.kpis.franchisorRetainedExGst, 510);
  assert.equal(report.kpis.franchisorEffectiveMarginPercent, 30); // 510 / 1700 = 30%
  assert.equal(report.kpis.totalInvoicesCount, 3);
  assert.equal(report.kpis.paidInvoicesCount, 2);
  assert.equal(report.kpis.awaitingInvoicesCount, 1);
  assert.equal(report.kpis.averageInvoiceValueExGst, 566.67);
  passed++;

  // Verify Top Franchisee
  assert.ok(report.kpis.topFranchisee);
  assert.equal(report.kpis.topFranchisee?.id, 'FRAN-ALEX');
  assert.equal(report.kpis.topFranchisee?.name, 'MailPlus Alexandria');
  assert.equal(report.kpis.topFranchisee?.totalInvoicedExGst, 1200);
  assert.equal(report.kpis.topFranchisee?.totalCommissionExGst, 840);
  passed++;

  // Verify State Breakdown
  assert.equal(report.byState.length, 2);
  const nsw = report.byState.find((s) => s.state === 'NSW');
  assert.ok(nsw);
  assert.equal(nsw.customerInvoicedExGst, 1500);
  const vic = report.byState.find((s) => s.state === 'VIC');
  assert.ok(vic);
  assert.equal(vic.customerInvoicedExGst, 200);
  passed++;

  // Verify Service Breakdown
  assert.equal(report.byService.length, 3);
  const courier = report.byService.find((s) => s.serviceName.includes('Courier'));
  assert.ok(courier);
  assert.equal(courier.totalBilledExGst, 1000);
  assert.equal(courier.totalCommissionExGst, 700);
  assert.equal(courier.quantity, 10);
  passed++;

  // Verify Invoice Type Breakdown
  assert.equal(report.byInvoiceType.length, 2);
  const serviceType = report.byInvoiceType.find((t) => t.invoiceType === 'Service');
  assert.ok(serviceType);
  assert.equal(serviceType.totalInvoicedExGst, 1500);
  const prodType = report.byInvoiceType.find((t) => t.invoiceType === 'MP Products');
  assert.ok(prodType);
  assert.equal(prodType.totalInvoicedExGst, 200);
  passed++;

  // Verify Customer Concentration Breakdown
  assert.equal(report.byCustomer.length, 3);
  assert.equal(report.byCustomer[0].customerName, 'Acme Corp');
  assert.equal(report.byCustomer[0].totalInvoicedExGst, 1000);
  passed++;

  // Verify Executive Commentary
  assert.ok(report.executiveCommentary.length >= 4);
  assert.ok(report.executiveCommentary[0].includes('$1,700.00 ex GST'));
  assert.ok(report.executiveCommentary[1].includes('$1,190.00 ex GST'));
  assert.ok(report.executiveCommentary[2].includes('MailPlus Alexandria'));
  passed++;

  // 11. Multi-month test with month='all' to guarantee it does not filter down to only the latest month
  const multiMonthInvoices: RawInvoiceData[] = [
    ...mockInvoices,
    {
      id: 'INV-NOV-01',
      invoiceDate: '2026-11-02',
      invoiceTotal: 880, // $800 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-04',
      customerName: 'Delta Transport',
      franchiseeId: 'FRAN-WAT',
      franchiseeName: 'MailPlus Waterloo',
      billingAddress: { state: 'NSW', suburb: 'Waterloo', postcode: '2017' },
      items: [{ service: 'Express Freight', qty: 2, rate: 400, totalAmount: 880 }],
    },
  ];

  const allMonthsReport = computeFinancialReport(multiMonthInvoices, mockBills, stateMap, { month: 'all' });
  // Total should include both Oct ($1700 ex GST) and Nov ($800 ex GST) = $2500 ex GST
  assert.equal(allMonthsReport.kpis.totalInvoicesCount, 4);
  assert.equal(allMonthsReport.kpis.totalInvoicedExGst, 2500);
  assert.equal(allMonthsReport.selectedMonth, 'all');
  assert.ok(allMonthsReport.availableMonths.includes('2026-10'));
  assert.ok(allMonthsReport.availableMonths.includes('2026-11'));
  passed++;

  console.log(`✓ All ${passed} financial reporting helper and aggregation tests passed!`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
