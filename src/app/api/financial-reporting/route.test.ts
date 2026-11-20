import assert from 'node:assert/strict';
import {
  normalizeState,
  normalizeInvoiceType,
  extractBillingMonth,
  formatMonthLabel,
  resolveCustomerPartnerChannel,
  computeFinancialReport,
  buildPnLLedger,
  isFuelSurchargeItem,
  extractInvoiceFuelSurcharge,
  RawInvoiceData,
  RawFranchiseeBillData,
  RawCreditMemoData,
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

  // 12. Test resolveCustomerPartnerChannel logic
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'SC - Westpac Alexandria' },
      { items: [{ service: 'Counter Banking' }] }
    ),
    'Secure Cash'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'SC - Westpac Alexandria' },
      { items: [{ service: 'Counter Banking:Petty Cash' }] }
    ),
    'Secure Cash'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'SC - mycar - Chermside' },
      { lines: [{ itemName: 'Counter Banking > 10 bags' }] }
    ),
    'Secure Cash'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'SC - Westpac Alexandria' },
      { items: [{ service: 'Standard Parcel Delivery' }] }
    ),
    'Standard (BAU)'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { specialCustomerType: 'secure_cash', companyName: 'ANZ Branch' },
      { items: [{ service: 'Counter Banking' }] }
    ),
    'Standard (BAU)'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'NP - Sydney Hub' },
      { items: [{ service: 'Neopost Package: Standard' }] }
    ),
    'NeoPost'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'NP - Sydney Hub' },
      { items: [{ service: 'Standard Parcel Delivery' }] }
    ),
    'Standard (BAU)'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { accountType: 'neopost', source: 'NeoPost', companyName: 'Acme Corp' },
      { items: [{ service: 'Neopost Package: Standard' }] }
    ),
    'Standard (BAU)'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ companyName: 'IM - Iron Mountain VIC Archive' }, {}),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ specialCustomerType: 'iron_mountain' }, {}),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ id: '1868658', companyName: 'Example Company' }, {}),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({}, { companyId: '1868658', companyName: 'Example Company' }),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ companyName: 'Acme Corp', source: 'Iron Mountain' }, {}),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ companyName: 'Acme Corp', campaign: 'Iron Mountain' }, {}),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ companyName: 'Acme Corp', source: 'Iron Mountain', campaign: 'Iron Mountain' }, {}),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel(
      { companyName: 'Dept of Tourism, Fair Trading & Wine Industry Development' },
      { companyName: 'IM - Office of Fair Trading', customerName: 'IM - Office of Fair Trading' }
    ),
    'Iron Mountain'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ companyName: 'Dashback - Hilton Sydney' }, {}),
    'Dashback'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ specialCustomerType: 'dashback' }, {}),
    'Dashback'
  );
  assert.equal(
    resolveCustomerPartnerChannel({ companyName: 'General Logistics Co' }, {}),
    'Standard (BAU)'
  );
  passed++;

  // 13. Test Partner Channel Aggregation & Filtering in computeFinancialReport
  const partnerInvoices: RawInvoiceData[] = [
    {
      id: 'INV-SC-01',
      invoiceDate: '2026-10-02',
      invoiceTotal: 1100, // 1000 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-SC-01',
      customerName: 'SC - Westpac Sydney',
      partnerChannel: 'Secure Cash',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-NP-01',
      invoiceDate: '2026-10-03',
      invoiceTotal: 550, // 500 ex GST
      invoiceType: 'MP Products',
      invoiceStatus: 'Paid',
      customerId: 'CUST-NP-01',
      customerName: 'NeoPost - Franking NSW',
      partnerChannel: 'NeoPost',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-IM-01',
      invoiceDate: '2026-10-04',
      invoiceTotal: 330, // 300 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-IM-01',
      customerName: 'IM - Iron Mountain VIC Storage',
      partnerChannel: 'Iron Mountain',
      franchiseeId: 'FRAN-WAT',
      franchiseeName: 'MailPlus Waterloo',
      billingAddress: { state: 'VIC' },
    },
    {
      id: 'INV-DB-01',
      invoiceDate: '2026-10-04',
      invoiceTotal: 165, // 150 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-DB-01',
      customerName: 'Dashback - Hilton Sydney',
      partnerChannel: 'Dashback',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-STD-01',
      invoiceDate: '2026-10-05',
      invoiceTotal: 220, // 200 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-STD-01',
      customerName: 'Standard Customer Pty Ltd',
      partnerChannel: 'Standard (BAU)',
      franchiseeId: 'FRAN-WAT',
      franchiseeName: 'MailPlus Waterloo',
      billingAddress: { state: 'NSW' },
    },
  ];

  const partnerReport = computeFinancialReport(partnerInvoices, [], stateMap, { month: '2026-10' });
  assert.equal(partnerReport.byPartnerChannel.length, 5);
  const scRow = partnerReport.byPartnerChannel.find((p) => p.channel === 'Secure Cash');
  assert.ok(scRow);
  assert.equal(scRow.totalInvoicedExGst, 1000);
  assert.equal(scRow.invoicesCount, 1);
  assert.equal(scRow.customersCount, 1);

  const npRow = partnerReport.byPartnerChannel.find((p) => p.channel === 'NeoPost');
  assert.ok(npRow);
  assert.equal(npRow.totalInvoicedExGst, 500);

  const imRow = partnerReport.byPartnerChannel.find((p) => p.channel === 'Iron Mountain');
  assert.ok(imRow);
  assert.equal(imRow.totalInvoicedExGst, 300);

  const dbRow = partnerReport.byPartnerChannel.find((p) => p.channel === 'Dashback');
  assert.ok(dbRow);
  assert.equal(dbRow.totalInvoicedExGst, 150);

  const stdRow = partnerReport.byPartnerChannel.find((p) => p.channel === 'Standard (BAU)');
  assert.ok(stdRow);
  assert.equal(stdRow.totalInvoicedExGst, 200);

  // Test filtering specifically by Secure Cash channel
  const scFilteredReport = computeFinancialReport(partnerInvoices, [], stateMap, {
    month: '2026-10',
    partnerChannel: 'Secure Cash',
  });
  assert.equal(scFilteredReport.kpis.totalInvoicesCount, 1);
  assert.equal(scFilteredReport.kpis.totalInvoicedExGst, 1000);
  assert.equal(scFilteredReport.byCustomer[0].customerName, 'SC - Westpac Sydney');
  assert.equal(scFilteredReport.byCustomer[0].partnerChannel, 'Secure Cash');

  // Test filtering specifically by Dashback channel
  const dbFilteredReport = computeFinancialReport(partnerInvoices, [], stateMap, {
    month: '2026-10',
    partnerChannel: 'Dashback',
  });
  assert.equal(dbFilteredReport.kpis.totalInvoicesCount, 1);
  assert.equal(dbFilteredReport.kpis.totalInvoicedExGst, 150);
  assert.equal(dbFilteredReport.byCustomer[0].customerName, 'Dashback - Hilton Sydney');
  assert.equal(dbFilteredReport.byCustomer[0].partnerChannel, 'Dashback');
  passed++;

  // 14. Full Customer Ledger test (> 50 customers without truncation) & Portfolio KPIs
  const largeCustomerInvoices: RawInvoiceData[] = [];
  for (let i = 1; i <= 65; i++) {
    largeCustomerInvoices.push({
      id: `INV-CUST-${i}`,
      invoiceDate: '2026-10-15',
      invoiceTotal: 110 * i, // gives distinct spend to test Pareto / concentration
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: `CUST-${i}`,
      customerName: `Corporate Client ${i}`,
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW' },
    });
  }
  // Add a recurring invoice for client 1
  largeCustomerInvoices.push({
    id: `INV-CUST-1-EXTRA`,
    invoiceDate: '2026-10-25',
    invoiceTotal: 550,
    invoiceType: 'Service',
    invoiceStatus: 'Paid',
    customerId: 'CUST-1',
    customerName: 'Corporate Client 1',
    franchiseeId: 'FRAN-ALEX',
    franchiseeName: 'MailPlus Alexandria',
    billingAddress: { state: 'NSW' },
  });

  const fullLedgerReport = computeFinancialReport(largeCustomerInvoices, [], stateMap, { month: '2026-10' });
  // Verify all 65 unique customers are returned (no 50 truncation limit!)
  assert.equal(fullLedgerReport.byCustomer.length, 65);
  // Verify customer 1 has 2 invoices
  const c1 = fullLedgerReport.byCustomer.find((c) => c.customerId === 'CUST-1');
  assert.ok(c1);
  assert.equal(c1.invoicesCount, 2);

  // Verify Portfolio health summary
  assert.equal(fullLedgerReport.customerPortfolio.totalCustomersCount, 65);
  assert.equal(fullLedgerReport.customerPortfolio.singleInvoiceCustomersCount, 64);
  assert.equal(fullLedgerReport.customerPortfolio.recurringCustomersCount, 1);
  assert.ok(fullLedgerReport.customerPortfolio.top10ConcentrationPercent > 0);
  assert.ok(fullLedgerReport.customerPortfolio.averageSpendPerCustomerExGst > 0);
  assert.ok(fullLedgerReport.customerPortfolio.medianSpendPerCustomerExGst > 0);
  passed++;

  // 15. Quarterly & Yearly rollups
  const multiPeriodInvoices: RawInvoiceData[] = [
    {
      id: 'INV-Q1-1',
      invoiceDate: '2026-02-10',
      invoiceTotal: 1100, // 1000 ex GST
      invoiceType: 'Service',
      customerId: 'C1',
    },
    {
      id: 'INV-Q2-1',
      invoiceDate: '2026-05-15',
      invoiceTotal: 2200, // 2000 ex GST
      invoiceType: 'Service',
      customerId: 'C2',
    },
    {
      id: 'INV-Q3-1',
      invoiceDate: '2026-08-20',
      invoiceTotal: 3300, // 3000 ex GST
      invoiceType: 'Service',
      customerId: 'C3',
    },
    {
      id: 'INV-Q4-1',
      invoiceDate: '2026-10-05',
      invoiceTotal: 4400, // 4000 ex GST
      invoiceType: 'Service',
      customerId: 'C4',
    },
  ];

  const trendReport = computeFinancialReport(multiPeriodInvoices, [], stateMap, { month: 'all' });
  assert.ok(trendReport.quarterlyTrends.length >= 4);
  const q4 = trendReport.quarterlyTrends.find((q) => q.quarter === '2026-Q4');
  assert.ok(q4);
  assert.equal(q4.invoicedExGst, 4000);
  assert.ok(trendReport.yearlyTrends.length >= 1);
  const y26 = trendReport.yearlyTrends.find((y) => y.year === '2026');
  assert.ok(y26);
  assert.equal(y26.invoicedExGst, 10000);
  passed++;

  // 16. Period Comparison & Movement Analysis (MoM / QoQ / YoY)
  const comparisonInvoices: RawInvoiceData[] = [
    // Prior Month (Sep 2026)
    {
      id: 'INV-SEP-01',
      invoiceDate: '2026-09-10',
      invoiceTotal: 1100, // 1000 ex
      invoiceType: 'Service',
      customerId: 'CUST-EXP',
      customerName: 'Expanding Corp',
      partnerChannel: 'Secure Cash',
      franchiseeId: 'FRAN-ALEX',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-SEP-02',
      invoiceDate: '2026-09-15',
      invoiceTotal: 1650, // 1500 ex
      invoiceType: 'Service',
      customerId: 'CUST-CONT',
      customerName: 'Contracting Corp',
      partnerChannel: 'Standard (BAU)',
      franchiseeId: 'FRAN-ALEX',
      billingAddress: { state: 'NSW' },
    },
    // Current Month (Oct 2026)
    {
      id: 'INV-OCT-01',
      invoiceDate: '2026-10-10',
      invoiceTotal: 3300, // 3000 ex (+2000 growth)
      invoiceType: 'Service',
      customerId: 'CUST-EXP',
      customerName: 'Expanding Corp',
      partnerChannel: 'Secure Cash',
      franchiseeId: 'FRAN-ALEX',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-OCT-02',
      invoiceDate: '2026-10-15',
      invoiceTotal: 550, // 500 ex (-1000 contraction)
      invoiceType: 'Service',
      customerId: 'CUST-CONT',
      customerName: 'Contracting Corp',
      partnerChannel: 'Standard (BAU)',
      franchiseeId: 'FRAN-ALEX',
      billingAddress: { state: 'NSW' },
    },
  ];

  const momReport = computeFinancialReport(comparisonInvoices, [], stateMap, {
    month: '2026-10',
    comparisonMode: 'mom',
  });
  assert.ok(momReport.periodComparison);
  assert.equal(momReport.periodComparison?.mode, 'mom');
  assert.equal(momReport.periodComparison?.revenueExGst.current, 3500); // 3000 + 500
  assert.equal(momReport.periodComparison?.revenueExGst.prior, 2500); // 1000 + 1500
  assert.equal(momReport.periodComparison?.revenueExGst.delta, 1000); // +1000
  assert.equal(momReport.periodComparison?.revenueExGst.percentDelta, 40); // +40%
  assert.equal(momReport.periodComparison?.revenueExGst.favorable, true);

  // Check Account Movement drivers
  assert.ok(momReport.periodComparison?.topExpandingAccounts.length > 0);
  assert.equal(momReport.periodComparison?.topExpandingAccounts[0].customerId, 'CUST-EXP');
  assert.equal(momReport.periodComparison?.topExpandingAccounts[0].deltaExGst, 2000);

  assert.ok(momReport.periodComparison?.topContractingAccounts.length > 0);
  assert.equal(momReport.periodComparison?.topContractingAccounts[0].customerId, 'CUST-CONT');
  assert.equal(momReport.periodComparison?.topContractingAccounts[0].deltaExGst, -1000);
  passed++;

  // 17. Daily Revenue aggregation and peak day verification
  const dailyTestInvoices: RawInvoiceData[] = [
    {
      id: 'D-01',
      invoiceDate: '2026-10-04',
      invoiceTotal: 1100, // 1000 ex
      customerId: 'CUST-A',
      customerName: 'Customer Alpha',
      franchiseeId: 'FRAN-SYD',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'D-02',
      invoiceDate: '2026-10-04',
      invoiceTotal: 550, // 500 ex
      customerId: 'CUST-B',
      customerName: 'Customer Beta',
      franchiseeId: 'FRAN-SYD',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'D-03',
      invoiceDate: '2026-10-15',
      invoiceTotal: 3300, // 3000 ex (Peak Day)
      customerId: 'CUST-C',
      customerName: 'Customer Gamma',
      franchiseeId: 'FRAN-MEL',
      billingAddress: { state: 'VIC' },
    },
  ];

  const dailyReport = computeFinancialReport(dailyTestInvoices, [], stateMap, { month: '2026-10' });
  assert.ok(dailyReport.dailyRevenue);
  assert.equal(dailyReport.dailyRevenue.length, 31); // All 31 calendar days initialized
  assert.equal(dailyReport.dailyRevenueSummary.totalWorkingDays, 22); // Max working days across NSW (21) and VIC (22)
  assert.equal(dailyReport.dailyRevenueSummary.totalDaysWithRevenue, 22); // 22 working days have revenue
  assert.equal(dailyReport.dailyRevenueSummary.averageDailyRevenueExGst, 204.55); // 4500 ex GST / 22 working days

  // Verify state-by-state working days breakdown
  assert.ok(dailyReport.dailyRevenueSummary.stateWorkingDays.length >= 2);
  const nswSchedule = dailyReport.dailyRevenueSummary.stateWorkingDays.find((s) => s.state === 'NSW');
  assert.ok(nswSchedule);
  assert.equal(nswSchedule?.workingDays, 21); // NSW has Labour Day on 2026-10-05
  assert.equal(nswSchedule?.publicHolidaysCount, 1);
  assert.equal(nswSchedule?.totalInvoicedExGst, 1500);
  assert.equal(nswSchedule?.customersCount, 2);
  assert.equal(nswSchedule?.avgDailyRevenueExGst, 71.43); // 1500 / 21
  assert.equal(nswSchedule?.avgDailyRevenuePerCustomerExGst, 35.71); // 1500 / 2 customers / 21 working days

  const vicSchedule = dailyReport.dailyRevenueSummary.stateWorkingDays.find((s) => s.state === 'VIC');
  assert.ok(vicSchedule);
  assert.equal(vicSchedule?.workingDays, 22); // VIC has no public holidays in Oct 2026
  assert.equal(vicSchedule?.publicHolidaysCount, 0);
  assert.equal(vicSchedule?.totalInvoicedExGst, 3000);
  assert.equal(vicSchedule?.customersCount, 1);
  assert.equal(vicSchedule?.avgDailyRevenueExGst, 136.36); // 3000 / 22
  assert.equal(vicSchedule?.avgDailyRevenuePerCustomerExGst, 136.36); // 3000 / 1 customer / 22 working days

  // Verify customer-level daily averages
  assert.ok(dailyReport.dailyRevenueSummary.customerDailyAverages.length >= 3);
  const custA = dailyReport.dailyRevenueSummary.customerDailyAverages.find((c) => c.customerId === 'CUST-A');
  assert.ok(custA);
  assert.equal(custA?.state, 'NSW');
  assert.equal(custA?.workingDays, 21);
  assert.equal(custA?.totalInvoicedExGst, 1000);
  assert.equal(custA?.avgDailyRevenueExGst, 47.62); // 1000 / 21 working days

  const custB = dailyReport.dailyRevenueSummary.customerDailyAverages.find((c) => c.customerId === 'CUST-B');
  assert.ok(custB);
  assert.equal(custB?.state, 'NSW');
  assert.equal(custB?.workingDays, 21);
  assert.equal(custB?.totalInvoicedExGst, 500);
  assert.equal(custB?.avgDailyRevenueExGst, 23.81); // 500 / 21 working days

  const custC = dailyReport.dailyRevenueSummary.customerDailyAverages.find((c) => c.customerId === 'CUST-C');
  assert.ok(custC);
  assert.equal(custC?.state, 'VIC');
  assert.equal(custC?.workingDays, 22);
  assert.equal(custC?.totalInvoicedExGst, 3000);
  assert.equal(custC?.avgDailyRevenueExGst, 136.36); // 3000 / 22 working days

  // 2026-10-04 is a Sunday (Weekend) - should have zero revenue
  const sun04 = dailyReport.dailyRevenue.find((d) => d.date === '2026-10-04');
  assert.ok(sun04);
  assert.equal(sun04?.isWeekend, true);
  assert.equal(sun04?.isWorkingDay, false);
  assert.equal(sun04?.customerInvoicedExGst, 0);

  // 2026-10-05 is Labour Day in NSW (public holiday) but working day in VIC
  const mon05 = dailyReport.dailyRevenue.find((d) => d.date === '2026-10-05');
  assert.ok(mon05);
  assert.equal(mon05?.isPublicHoliday, true);
  assert.ok(mon05?.publicHolidayStates?.includes('NSW'));
  // Only VIC operates on 2026-10-05: 3000 / 22 = 136.36
  assert.equal(mon05?.customerInvoicedExGst, 136.36);

  // 2026-10-06 is a normal working day for both NSW and VIC: 71.43 + 136.36 = 207.79
  const tue06 = dailyReport.dailyRevenue.find((d) => d.date === '2026-10-06');
  assert.ok(tue06);
  assert.equal(tue06?.isWorkingDay, true);
  assert.equal(tue06?.isWeekend, false);
  assert.equal(tue06?.customerInvoicedExGst, 207.79);
  assert.equal(tue06?.invoicesCount, 3);
  assert.equal(tue06?.customersCount, 3);

  // Sum of all daily distributed revenues must equal total invoiced
  const totalDailySum = Math.round(dailyReport.dailyRevenue.reduce((acc, d) => acc + d.customerInvoicedExGst, 0));
  assert.equal(totalDailySum, 4500);
  passed++;

  // 18. Daily Revenue filtered by Customer level (Customer Alpha in NSW)
  const custAlphaReport = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    customerId: 'CUST-A',
  });
  assert.equal(custAlphaReport.kpis.totalInvoicedExGst, 1000);
  assert.equal(custAlphaReport.kpis.totalInvoicesCount, 1);
  assert.equal(custAlphaReport.dailyRevenueSummary.totalWorkingDays, 21); // NSW working days
  assert.equal(custAlphaReport.dailyRevenueSummary.totalDaysWithRevenue, 21);
  assert.equal(custAlphaReport.dailyRevenueSummary.averageDailyRevenueExGst, 47.62); // 1000 / 21

  // Alpha is NSW, so on 2026-10-05 (NSW Labour Day) revenue is $0
  const alphaMon05 = custAlphaReport.dailyRevenue.find((d) => d.date === '2026-10-05');
  assert.equal(alphaMon05?.customerInvoicedExGst, 0);
  // On 2026-10-06, revenue is 1000 / 21 = 47.62
  const alphaTue06 = custAlphaReport.dailyRevenue.find((d) => d.date === '2026-10-06');
  assert.equal(alphaTue06?.customerInvoicedExGst, 47.62);
  passed++;

  // 19. Daily Revenue filtered by State level (NSW)
  const nswReport = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    state: 'NSW',
  });
  assert.equal(nswReport.kpis.totalInvoicedExGst, 1500);
  assert.equal(nswReport.kpis.totalInvoicesCount, 2);
  assert.equal(nswReport.dailyRevenueSummary.totalWorkingDays, 21);
  assert.equal(nswReport.dailyRevenueSummary.totalDaysWithRevenue, 21);
  assert.equal(nswReport.dailyRevenueSummary.averageDailyRevenueExGst, 71.43); // 1500 / 21
  const nswHoliday = nswReport.dailyRevenue.find((d) => d.date === '2026-10-05');
  assert.equal(nswHoliday?.customerInvoicedExGst, 0);
  passed++;

  // 20. Daily Revenue filtered by Franchisee level (FRAN-MEL in VIC)
  const melReport = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    franchiseeId: 'FRAN-MEL',
  });
  assert.equal(melReport.kpis.totalInvoicedExGst, 3000);
  assert.equal(melReport.dailyRevenueSummary.totalWorkingDays, 22);
  assert.equal(melReport.dailyRevenueSummary.totalDaysWithRevenue, 22);
  assert.equal(melReport.dailyRevenueSummary.averageDailyRevenueExGst, 136.36); // 3000 / 22
  passed++;

  // 21. Multi-Select State Filter (array and comma-separated string)
  const multiStateReportArray = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    state: ['NSW', 'VIC'],
  });
  assert.equal(multiStateReportArray.kpis.totalInvoicedExGst, 4500);
  assert.equal(multiStateReportArray.kpis.totalInvoicesCount, 3);
  assert.equal(multiStateReportArray.dailyRevenueSummary.totalWorkingDays, 22); // Union of NSW & VIC working days
  assert.equal(multiStateReportArray.dailyRevenueSummary.totalDaysWithRevenue, 22);

  const multiStateReportCsv = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    state: 'NSW,VIC',
  });
  assert.equal(multiStateReportCsv.kpis.totalInvoicedExGst, 4500);
  assert.equal(multiStateReportCsv.kpis.totalInvoicesCount, 3);
  passed++;

  // 22. Multi-Select Franchisee Filter (array and comma-separated string)
  const multiFranReport = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    franchiseeId: ['FRAN-SYD', 'FRAN-MEL'],
  });
  assert.equal(multiFranReport.kpis.totalInvoicedExGst, 4500); // 1000 + 500 + 3000
  assert.equal(multiFranReport.kpis.totalInvoicesCount, 3);

  const multiFranReportCsv = computeFinancialReport(dailyTestInvoices, [], stateMap, {
    month: '2026-10',
    franchiseeId: 'FRAN-SYD',
  });
  assert.equal(multiFranReportCsv.kpis.totalInvoicedExGst, 1500);
  assert.equal(multiFranReportCsv.kpis.totalInvoicesCount, 2);
  passed++;

  // 23. Available Franchisees Alphabetically Sorted
  assert.ok(dailyReport.availableFranchisees);
  assert.equal(dailyReport.availableFranchisees.length, 2); // FRAN-SYD and FRAN-MEL
  for (let i = 0; i < dailyReport.availableFranchisees.length - 1; i++) {
    const a = dailyReport.availableFranchisees[i].franchiseeName;
    const b = dailyReport.availableFranchisees[i + 1].franchiseeName;
    assert.ok(a.localeCompare(b) <= 0, `Franchisees should be sorted alphabetically: ${a} <= ${b}`);
  }
  passed++;

  // 24. Fuel Surcharge Item Detection and Extraction
  assert.equal(isFuelSurchargeItem({ itemId: 'fuel_surcharge', service: 'Fuel Levy' }), true);
  assert.equal(isFuelSurchargeItem({ service: 'Fuel Surcharge (28.60%)' }), true);
  assert.equal(isFuelSurchargeItem({ service: 'Express Courier' }), false);

  const fuelLineInv: RawInvoiceData = {
    id: 'INV-FUEL-1',
    invoiceDate: '2026-10-10',
    invoiceTotal: 1386, // $1260 ex GST ($1000 base + $260 fuel) + 10% GST = $1386 inc GST
    invoiceType: 'Service',
    items: [
      { service: 'Daily Express Run', qty: 10, rate: 100, totalAmount: 1000 },
      { service: 'Fuel Surcharge', itemId: 'fuel_surcharge', qty: 1, rate: 260, totalAmount: 260 },
    ],
  };
  const extractedFromLine = extractInvoiceFuelSurcharge(fuelLineInv);
  assert.equal(extractedFromLine.hasFuelSurcharge, true);
  assert.equal(extractedFromLine.fuelSurchargeExGst, 260);
  assert.equal(extractedFromLine.fuelSurchargeGst, 26);
  assert.equal(extractedFromLine.fuelSurchargeIncGst, 286);

  const fuelHeaderInv: RawInvoiceData = {
    id: 'INV-FUEL-2',
    invoiceDate: '2026-10-15',
    invoiceTotal: 1320, // $1200 ex GST
    invoiceType: 'Service',
    includeFuelSurcharge: true,
    fuelSurchargeAmount: 200,
    fuelSurchargePercent: 20,
    items: [
      { service: 'Daily Mail Run', qty: 1, rate: 1000, totalAmount: 1000 },
    ],
  };
  const extractedFromHeader = extractInvoiceFuelSurcharge(fuelHeaderInv);
  assert.equal(extractedFromHeader.hasFuelSurcharge, true);
  assert.equal(extractedFromHeader.fuelSurchargeExGst, 200);
  assert.equal(extractedFromHeader.fuelSurchargeGst, 20);
  assert.equal(extractedFromHeader.fuelSurchargeIncGst, 220);
  passed++;

  // 25. Report Payload with Fuel Surcharge Metrics in 'with_fuel' mode (default)
  const fuelTestInvoices: RawInvoiceData[] = [
    {
      id: 'INV-F-1',
      invoiceDate: '2026-10-05',
      invoiceTotal: 1320, // $1200 ex GST ($1000 base + $200 fuel)
      invoiceType: 'Service',
      includeFuelSurcharge: true,
      fuelSurchargeAmount: 200,
      franchiseeId: 'FRAN-1',
      commissionRate: 70,
      items: [
        { service: 'Postal Delivery', qty: 10, rate: 100, totalAmount: 1000 },
        { service: 'Fuel Surcharge', itemId: 'fuel_surcharge', qty: 1, rate: 200, totalAmount: 200 },
      ],
    },
    {
      id: 'INV-F-2',
      invoiceDate: '2026-10-10',
      invoiceTotal: 550, // $500 ex GST (pure base, no fuel)
      invoiceType: 'Service',
      franchiseeId: 'FRAN-1',
      commissionRate: 70,
      items: [
        { service: 'Parcel Drop', qty: 5, rate: 100, totalAmount: 500 },
      ],
    },
  ];

  const reportWithFuel = computeFinancialReport(fuelTestInvoices, [], stateMap, {
    month: '2026-10',
    fuelSurchargeMode: 'with_fuel',
  });
  assert.equal(reportWithFuel.fuelSurchargeMode, 'with_fuel');
  assert.equal(reportWithFuel.kpis.totalInvoicedExGst, 1700); // 1200 + 500
  assert.equal(reportWithFuel.fuelSurchargeMetrics.totalFuelSurchargeExGst, 200);
  assert.equal(reportWithFuel.fuelSurchargeMetrics.serviceRevenueWithFuelExGst, 1700);
  assert.equal(reportWithFuel.fuelSurchargeMetrics.serviceRevenueWithoutFuelExGst, 1500); // 1700 - 200
  assert.equal(reportWithFuel.fuelSurchargeMetrics.serviceInvoicesWithFuelCount, 1);
  assert.equal(reportWithFuel.fuelSurchargeMetrics.totalServiceInvoicesCount, 2);
  // Effective rate on base = 200 / 1500 = 13.33%
  assert.equal(reportWithFuel.fuelSurchargeMetrics.fuelSurchargeEffectiveRatePercent, 13.33);

  // In with_fuel mode, byService includes Fuel Surcharge
  const fuelServiceLine = reportWithFuel.byService.find((s) => s.serviceName === 'Fuel Surcharge');
  assert.ok(fuelServiceLine);
  assert.equal(fuelServiceLine?.category, 'Fuel Surcharge');
  assert.equal(fuelServiceLine?.totalBilledExGst, 200);
  passed++;

  // 26. Report Payload in 'without_fuel' mode (Base Service isolation)
  const reportWithoutFuel = computeFinancialReport(fuelTestInvoices, [], stateMap, {
    month: '2026-10',
    fuelSurchargeMode: 'without_fuel',
  });
  assert.equal(reportWithoutFuel.fuelSurchargeMode, 'without_fuel');
  assert.equal(reportWithoutFuel.kpis.totalInvoicedExGst, 1500); // 1000 + 500 (200 fuel deducted!)
  assert.equal(reportWithoutFuel.kpis.totalCommissionExGst, 1050); // 70% of 1500
  assert.equal(reportWithoutFuel.kpis.franchisorRetainedExGst, 450); // 30% of 1500
  // Service line breakdown in without_fuel mode excludes Fuel Surcharge
  const noFuelServiceLine = reportWithoutFuel.byService.find((s) => s.serviceName === 'Fuel Surcharge');
  assert.equal(noFuelServiceLine, undefined);
  passed++;

  // 27. Period Comparison respects 'without_fuel' mode
  const momReportWithoutFuel = computeFinancialReport(fuelTestInvoices, [], stateMap, {
    month: '2026-10',
    fuelSurchargeMode: 'without_fuel',
    comparisonMode: 'mom',
  });
  assert.ok(momReportWithoutFuel.periodComparison);
  assert.equal(momReportWithoutFuel.periodComparison?.revenueExGst.current, 1500);
  passed++;

  // 28. Monthly, quarterly, and yearly trends respect franchiseeId and non-month filters
  const trendFilterInvoices: RawInvoiceData[] = [
    {
      id: 'INV-SEP-A',
      invoiceDate: '2026-09-10',
      invoiceTotal: 1100, // 1000 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-A1',
      customerName: 'Alpha Co',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-SEP-B',
      invoiceDate: '2026-09-15',
      invoiceTotal: 5500, // 5000 ex GST (other franchisee)
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-B1',
      customerName: 'Other Co',
      franchiseeId: 'FRAN-WAT',
      franchiseeName: 'MailPlus Waterloo',
      billingAddress: { state: 'NSW' },
    },
    {
      id: 'INV-OCT-A',
      invoiceDate: '2026-10-10',
      invoiceTotal: 2200, // 2000 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      customerId: 'CUST-A1',
      customerName: 'Alpha Co',
      franchiseeId: 'FRAN-ALEX',
      franchiseeName: 'MailPlus Alexandria',
      billingAddress: { state: 'NSW' },
    },
  ];

  const franFilteredAllMonths = computeFinancialReport(trendFilterInvoices, [], stateMap, {
    month: 'all',
    franchiseeId: 'FRAN-ALEX',
  });
  assert.equal(franFilteredAllMonths.kpis.totalInvoicedExGst, 3000);
  assert.equal(franFilteredAllMonths.monthlyTrends.length, 2);
  assert.equal(franFilteredAllMonths.monthlyTrends[0].month, '2026-09');
  assert.equal(franFilteredAllMonths.monthlyTrends[0].invoicedExGst, 1000);
  assert.equal(franFilteredAllMonths.monthlyTrends[0].invoicesCount, 1);
  assert.equal(franFilteredAllMonths.monthlyTrends[1].month, '2026-10');
  assert.equal(franFilteredAllMonths.monthlyTrends[1].invoicedExGst, 2000);
  assert.equal(franFilteredAllMonths.yearlyTrends[0].invoicedExGst, 3000);

  // When a specific month is selected, KPIs are scoped to that month while monthlyTrends keeps historical context for that franchisee
  const franFilteredOctOnly = computeFinancialReport(trendFilterInvoices, [], stateMap, {
    month: '2026-10',
    franchiseeId: 'FRAN-ALEX',
  });
  assert.equal(franFilteredOctOnly.kpis.totalInvoicedExGst, 2000);
  assert.equal(franFilteredOctOnly.monthlyTrends.length, 2);
  assert.equal(franFilteredOctOnly.monthlyTrends[0].invoicedExGst, 1000);
  assert.equal(franFilteredOctOnly.monthlyTrends[1].invoicedExGst, 2000);
  passed++;

  // 29. Explicit 12-month trendMonths zero-fills inactive months and trims to 12
  const rolling12 = [
    '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04',
    '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10',
  ];
  const zeroFilled12 = computeFinancialReport(trendFilterInvoices, [], stateMap, {
    month: '2026-10',
    franchiseeId: 'FRAN-ALEX',
    trendMonths: rolling12,
  });
  assert.equal(zeroFilled12.monthlyTrends.length, 12);
  assert.equal(zeroFilled12.monthlyTrends[0].month, '2025-11');
  assert.equal(zeroFilled12.monthlyTrends[0].invoicedExGst, 0);
  assert.equal(zeroFilled12.monthlyTrends[10].month, '2026-09');
  assert.equal(zeroFilled12.monthlyTrends[10].invoicedExGst, 1000);
  assert.equal(zeroFilled12.monthlyTrends[11].month, '2026-10');
  assert.equal(zeroFilled12.monthlyTrends[11].invoicedExGst, 2000);
  passed++;

  // 30. Customer Breakdown rows propagate companyStatus from invoice metadata
  const statusInvoices: RawInvoiceData[] = [
    {
      id: 'INV-ST-1',
      invoiceDate: '2026-10-05',
      invoiceTotal: 1100,
      invoiceType: 'Service',
      customerId: 'C-STATUS-1',
      customerName: 'Active Customer Pty Ltd',
      companyStatus: 'Won',
      hasScheduledCancellation: true,
      scheduledCancellationDate: '2026-11-30',
    },
    {
      id: 'INV-ST-2',
      invoiceDate: '2026-10-08',
      invoiceTotal: 550,
      invoiceType: 'Service',
      customerId: 'C-STATUS-2',
      customerName: 'Churned Customer Pty Ltd',
      companyStatus: 'Lost Customer',
      hasScheduledCancellation: false,
      cancellationDate: '2026-10-15',
    },
  ];
  const statusReport = computeFinancialReport(statusInvoices, [], stateMap, { month: '2026-10' });
  const activeRow = statusReport.byCustomer.find((c) => c.customerId === 'C-STATUS-1');
  const lostRow = statusReport.byCustomer.find((c) => c.customerId === 'C-STATUS-2');
  assert.equal(activeRow?.companyStatus, 'Won');
  assert.equal(activeRow?.hasScheduledCancellation, true);
  assert.equal(activeRow?.scheduledCancellationDate, '2026-11-30');
  assert.equal(lostRow?.companyStatus, 'Lost Customer');
  assert.equal(lostRow?.hasScheduledCancellation, false);
  assert.equal(lostRow?.cancellationDate, '2026-10-15');

  const wonOnlyReport = computeFinancialReport(statusInvoices, [], stateMap, {
    month: '2026-10',
    companyStatus: 'Won',
  });
  assert.equal(wonOnlyReport.byCustomer.length, 1);
  assert.equal(wonOnlyReport.byCustomer[0].customerId, 'C-STATUS-1');

  const scheduledCancelReport = computeFinancialReport(statusInvoices, [], stateMap, {
    month: '2026-10',
    scheduledCancellation: 'scheduled',
  });
  assert.equal(scheduledCancelReport.byCustomer.length, 1);
  assert.equal(scheduledCancelReport.byCustomer[0].customerId, 'C-STATUS-1');

  const noCancelReport = computeFinancialReport(statusInvoices, [], stateMap, {
    month: '2026-10',
    scheduledCancellation: 'none',
  });
  assert.equal(noCancelReport.byCustomer.length, 1);
  assert.equal(noCancelReport.byCustomer[0].customerId, 'C-STATUS-2');
  passed++;

  // 31. Franchisee leaderboard tracks uniqueCompaniesCount per franchisee
  const franCompanyInvoices: RawInvoiceData[] = [
    {
      id: 'INV-FC-1',
      invoiceDate: '2026-10-02',
      invoiceTotal: 1100,
      invoiceType: 'Service',
      franchiseeId: 'FRAN-BNE',
      franchiseeName: 'Brisbane',
      state: 'QLD',
      customerId: 'CUST-A',
      companyStatus: 'Won',
    },
    {
      id: 'INV-FC-2',
      invoiceDate: '2026-10-09',
      invoiceTotal: 550,
      invoiceType: 'Service',
      franchiseeId: 'FRAN-BNE',
      franchiseeName: 'Brisbane',
      state: 'QLD',
      customerId: 'CUST-A', // same company, second invoice
      companyStatus: 'Won',
    },
    {
      id: 'INV-FC-3',
      invoiceDate: '2026-10-12',
      invoiceTotal: 880,
      invoiceType: 'Service',
      franchiseeId: 'FRAN-BNE',
      franchiseeName: 'Brisbane',
      state: 'QLD',
      customerId: 'CUST-B', // second unique company (even if Lost Customer)
      companyStatus: 'Lost Customer',
    },
  ];
  const franCompanyReport = computeFinancialReport(franCompanyInvoices, [], stateMap, { month: '2026-10' });
  const bneRow = franCompanyReport.byFranchisee.find((f) => f.franchiseeId === 'FRAN-BNE');
  assert.equal(bneRow?.invoicesCount, 3);
  assert.equal(bneRow?.uniqueCompaniesCount, 2);
  const qldRow = franCompanyReport.byState.find((s) => s.state === 'QLD');
  assert.equal(qldRow?.invoicesCount, 3);
  assert.equal(qldRow?.uniqueCompaniesCount, 2);
  const coreSvcRow = franCompanyReport.byService.find((s) => s.serviceName === 'Core Logistics Services');
  assert.equal(coreSvcRow?.uniqueCompaniesCount, 2);
  passed++;

  // 32. Customer Ledger lastInvoiceDate, normalized cancellationDate, and invoices list
  const ledgerInvoices: RawInvoiceData[] = [
    {
      id: 'INV-LDG-1',
      documentId: 'INV-1001',
      invoiceDate: '2026-10-03',
      invoiceTotal: 550,
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-LDG-1',
      customerName: 'Acme Logistics',
      companyStatus: 'Lost Customer',
      cancellationDate: '13/11/2026',
    },
    {
      id: 'INV-LDG-2',
      documentId: 'INV-1009',
      invoiceDate: '21/10/2026',
      invoiceTotal: 1100,
      invoiceType: 'Product',
      invoiceStatus: 'Awaiting Payment',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-LDG-1',
      customerName: 'Acme Logistics',
      companyStatus: 'Lost Customer',
      cancellationDate: '13/11/2026',
    },
    {
      id: 'INV-LDG-3',
      documentId: 'INV-1010',
      invoiceDate: '2026-10-15',
      invoiceTotal: 330,
      invoiceType: 'Service',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-LDG-2',
      customerName: 'Beta Retail',
      companyStatus: 'Won',
      hasScheduledCancellation: true,
      scheduledCancellationDate: '10 Sept 2026',
    },
  ];
  const ledgerReport = computeFinancialReport(ledgerInvoices, [], stateMap, { month: '2026-10' });
  const acmeRow = ledgerReport.byCustomer.find((c) => c.customerId === 'CUST-LDG-1');
  assert.ok(acmeRow, 'Acme Logistics row should exist');
  assert.equal(acmeRow.lastInvoiceDate, '2026-10-21');
  assert.equal(acmeRow.cancellationDate, '2026-11-13');
  assert.equal(acmeRow.invoices.length, 2);
  assert.equal(acmeRow.invoices[0].documentId, 'INV-1009');
  assert.equal(acmeRow.invoices[0].invoiceDate, '2026-10-21');
  assert.equal(acmeRow.invoices[0].isPaid, false);
  assert.equal(acmeRow.invoices[1].documentId, 'INV-1001');
  assert.equal(acmeRow.invoices[1].invoiceDate, '2026-10-03');
  assert.equal(acmeRow.invoices[1].isPaid, true);

  const betaRow = ledgerReport.byCustomer.find((c) => c.customerId === 'CUST-LDG-2');
  assert.ok(betaRow, 'Beta Retail row should exist');
  assert.equal(betaRow.lastInvoiceDate, '2026-10-15');
  assert.equal(betaRow.scheduledCancellationDate, '2026-09-10');
  assert.equal(betaRow.invoices.length, 1);
  passed++;

  // 33. Invoice-Level Ledger & Line Items extraction (bill.lines + inv.items + fuel toggle)
  const invLedgerInvoices: RawInvoiceData[] = [
    {
      id: 'INV-LINE-1',
      documentId: 'INV-2001',
      invoiceDate: '2026-10-05',
      invoiceTotal: 550, // $500 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-LINE-1',
      customerName: 'Gamma Corp',
      items: [
        { itemName: 'Same Day Courier', qty: 10, rate: 40, totalAmount: 400 },
        { itemName: 'Fuel Surcharge', qty: 1, rate: 100, totalAmount: 100 },
      ],
    },
    {
      id: 'INV-LINE-2',
      documentId: 'INV-2002',
      invoiceDate: '2026-10-18',
      invoiceTotal: 660, // $600 ex GST
      invoiceType: 'Product',
      invoiceStatus: 'Awaiting Payment',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-LINE-2',
      customerName: 'Delta Pty Ltd',
    },
  ];
  const invLedgerBills: RawFranchiseeBillData[] = [
    {
      id: 'BILL-LINE-2',
      linkedInvoiceId: 'INV-LINE-2',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      customerInvoiceSubtotalExGst: 600,
      customerInvoiceGstTotal: 60,
      customerInvoiceTotalIncGst: 660,
      billSubtotalExGst: 420,
      billTotalIncGst: 462,
      franchisorRetainedExGst: 180,
      lines: [
        {
          itemName: 'Express Satchel 5kg',
          itemCode: 'SAT-5KG',
          qty: 20,
          customerUnitRate: 30,
          customerLineTotalExGst: 600,
          billLineTotalExGst: 420,
          franchisorRetainedExGst: 180,
        },
      ],
    },
  ];
  const invLedgerWithFuel = computeFinancialReport(invLedgerInvoices, invLedgerBills, stateMap, {
    month: '2026-10',
    fuelSurchargeMode: 'with_fuel',
  });
  assert.equal(invLedgerWithFuel.invoicesLedger.length, 2);
  // Newest-first ordering
  assert.equal(invLedgerWithFuel.invoicesLedger[0].documentId, 'INV-2002');
  assert.equal(invLedgerWithFuel.invoicesLedger[1].documentId, 'INV-2001');
  // Bill lines extraction
  assert.equal(invLedgerWithFuel.invoicesLedger[0].lineItemsCount, 1);
  assert.equal(invLedgerWithFuel.invoicesLedger[0].lineItems[0].qty, 20);
  assert.equal(invLedgerWithFuel.invoicesLedger[0].lineItems[0].unitRateExGst, 30);
  assert.equal(invLedgerWithFuel.invoicesLedger[0].lineItems[0].lineTotalExGst, 600);
  assert.equal(invLedgerWithFuel.invoicesLedger[0].lineItems[0].commissionTotalExGst, 420);
  assert.equal(invLedgerWithFuel.invoicesLedger[0].lineItems[0].retainedExGst, 180);
  // Invoice items extraction (with fuel)
  assert.equal(invLedgerWithFuel.invoicesLedger[1].lineItemsCount, 2);
  assert.equal(invLedgerWithFuel.invoicesLedger[1].lineItems[0].qty, 10);
  assert.equal(invLedgerWithFuel.invoicesLedger[1].lineItems[0].unitRateExGst, 40);
  assert.equal(invLedgerWithFuel.invoicesLedger[1].lineItems[0].lineTotalExGst, 400);

  const invLedgerNoFuel = computeFinancialReport(invLedgerInvoices, invLedgerBills, stateMap, {
    month: '2026-10',
    fuelSurchargeMode: 'without_fuel',
  });
  assert.equal(invLedgerNoFuel.invoicesLedger[1].lineItemsCount, 1);
  assert.equal(invLedgerNoFuel.invoicesLedger[1].lineItems[0].itemName, 'Same Day Courier');
  passed++;

  // 34. Multi-select months and custom date range filtering
  const rangeInvoices: RawInvoiceData[] = [
    {
      id: 'INV-RNG-1',
      documentId: 'INV-3001',
      invoiceDate: '2026-09-20',
      invoiceTotal: 220, // $200 ex GST
      invoiceType: 'Service',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-RNG-1',
    },
    {
      id: 'INV-RNG-2',
      documentId: 'INV-3002',
      invoiceDate: '2026-10-06',
      invoiceTotal: 330, // $300 ex GST
      invoiceType: 'Service',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-RNG-1',
    },
    {
      id: 'INV-RNG-3',
      documentId: 'INV-3003',
      invoiceDate: '2026-10-25',
      invoiceTotal: 550, // $500 ex GST
      invoiceType: 'Service',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-RNG-1',
    },
  ];
  const multiMonthReport = computeFinancialReport(rangeInvoices, [], stateMap, {
    months: ['2026-09', '2026-10'],
  });
  assert.equal(multiMonthReport.selectedMonth, '2026-09,2026-10');
  assert.equal(multiMonthReport.kpis.totalInvoicesCount, 3);
  assert.equal(multiMonthReport.kpis.totalInvoicedExGst, 1000);

  const customRangeReport = computeFinancialReport(rangeInvoices, [], stateMap, {
    startDate: '2026-10-01',
    endDate: '2026-10-15',
  });
  assert.equal(customRangeReport.selectedMonth, '2026-10-01..2026-10-15');
  assert.equal(customRangeReport.kpis.totalInvoicesCount, 1);
  assert.equal(customRangeReport.kpis.totalInvoicedExGst, 300);
  passed++;

  // 35. Lean overview payload (includeInvoices: false)
  const leanReport = computeFinancialReport(rangeInvoices, [], stateMap, {
    includeInvoices: false,
  });
  assert.equal(leanReport.kpis.totalInvoicesCount, 3);
  assert.equal(leanReport.byCustomer[0].invoicesCount, 3);
  assert.equal(leanReport.byCustomer[0].lastInvoiceDate, '2026-10-25');
  assert.equal(leanReport.byCustomer[0].invoices.length, 0);
  assert.equal(leanReport.invoicesLedger.length, 0);
  passed++;

  // 36. Paid In Full status recognition and negative Credit Memo line items
  const cmInvoices: RawInvoiceData[] = [
    {
      id: 'INV-CM-PAID',
      invoiceDocumentID: 'INV1373094',
      invoiceDate: '2026-10-31',
      invoiceTotal: 289.23,
      invoiceType: 'Service',
      invoiceStatus: 'Paid In Full',
      franchiseeId: 'FRAN-WIL',
      franchiseeName: 'Willoughby',
      state: 'NSW',
      customerId: 'CUST-CM-1',
      customerName: '31 May Pty Ltd',
      items: [{ itemName: 'Package: Pickup from PO', qty: 4, rate: 49.5, totalAmount: 198 }],
    },
    {
      id: 'INV-CM-CREDITED',
      invoiceDocumentID: 'INV1373095',
      invoiceDate: '2026-10-30',
      invoiceTotal: 550, // $500 ex GST
      invoiceType: 'Service',
      invoiceStatus: 'Credited',
      franchiseeId: 'FRAN-WIL',
      franchiseeName: 'Willoughby',
      state: 'NSW',
      customerId: 'CUST-CM-1',
      customerName: '31 May Pty Ltd',
      creditAmountTotalExGst: 500,
      creditAmountTotalIncGst: 550,
      creditMemos: [
        {
          documentNumber: 'CM-9001',
          amountExGst: 500,
          amountIncGst: 550,
          reason: 'Service Cancelled',
        },
      ],
      items: [{ itemName: 'Monthly Pickup', qty: 1, rate: 500, totalAmount: 500 }],
    } as any,
  ];
  const cmReport = computeFinancialReport(cmInvoices, [], stateMap, {
    month: '2026-10',
  });
  const paidRow = cmReport.invoicesLedger.find((r) => r.documentId === 'INV1373094');
  assert.ok(paidRow, 'Paid In Full row should exist');
  assert.equal(paidRow.isPaid, true);
  assert.equal(paidRow.status, 'Paid In Full');

  const creditedRow = cmReport.invoicesLedger.find((r) => r.documentId === 'INV1373095');
  assert.ok(creditedRow, 'Credited row should exist');
  assert.equal(creditedRow.isPaid, false);
  assert.equal(creditedRow.lineItemsCount, 2);
  const cmLine = creditedRow.lineItems.find((li) => li.isCreditMemo);
  assert.ok(cmLine, 'Credit memo negative line item should exist');
  assert.equal(cmLine.category, 'Credit Memo');
  assert.equal(cmLine.lineTotalExGst, -500);
  assert.equal(cmLine.unitRateExGst, -500);
  passed++;

  // 37. Dynamic availableInvoiceTypes reflects actual invoice types (Service, MP Products, MP Shop, NeoPost)
  const typeInvoices: RawInvoiceData[] = [
    {
      id: 'INV-T-1',
      invoiceDocumentID: 'INV-T-1',
      invoiceDate: '2026-10-15',
      invoiceTotal: 110,
      invoiceType: 'Service',
      invoiceStatus: 'Paid',
      franchiseeId: 'FRAN-1',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-T-1',
      customerName: 'Alpha Co',
      items: [{ itemName: 'Courier', qty: 1, rate: 100, totalAmount: 100 }],
    },
    {
      id: 'INV-T-2',
      invoiceDocumentID: 'INV-T-2',
      invoiceDate: '2026-10-16',
      invoiceTotal: 220,
      invoiceType: 'MP Products',
      invoiceStatus: 'Paid',
      franchiseeId: 'FRAN-1',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-T-1',
      customerName: 'Alpha Co',
      items: [{ itemName: 'Satchels', qty: 1, rate: 200, totalAmount: 200 }],
    },
    {
      id: 'INV-T-3',
      invoiceDocumentID: 'INV-T-3',
      invoiceDate: '2026-10-17',
      invoiceTotal: 330,
      invoiceType: 'MP Shop',
      invoiceStatus: 'Paid',
      franchiseeId: 'FRAN-1',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-T-1',
      customerName: 'Alpha Co',
      items: [{ itemName: 'Shop Order', qty: 1, rate: 300, totalAmount: 300 }],
    },
    {
      id: 'INV-T-4',
      invoiceDocumentID: 'INV-T-4',
      invoiceDate: '2026-10-18',
      invoiceTotal: 440,
      invoiceType: 'NeoPost',
      invoiceStatus: 'Paid',
      franchiseeId: 'FRAN-1',
      franchiseeName: 'Sydney',
      state: 'NSW',
      customerId: 'CUST-T-1',
      customerName: 'Alpha Co',
      items: [{ itemName: 'NeoPost', qty: 1, rate: 400, totalAmount: 400 }],
    },
  ];
  const allTypesReport = computeFinancialReport(typeInvoices, [], stateMap, {
    month: '2026-10',
    invoiceType: 'MP Shop',
  });
  assert.deepEqual(allTypesReport.availableInvoiceTypes, ['MP Products', 'MP Shop', 'NeoPost', 'Service']);
  assert.equal(allTypesReport.invoicesLedger.length, 1);
  assert.equal(allTypesReport.kpis.paidInvoicesCount, 1);
  assert.equal(allTypesReport.invoicesLedger[0].invoiceType, 'MP Shop');
  passed++;

  // 38. P&L Ledger combines Gross Invoices (+) and Credit Memos (-) without double counting
  const pnlCreditMemos: RawCreditMemoData[] = [
    {
      id: 'CM-9001',
      creditMemoNumber: 'CM-9001',
      creditDate: '2026-10-31',
      creditMonth: '2026-10',
      linkedInvoiceId: 'INV-CM-CREDITED',
      invoiceDocumentNumber: 'INV1373095',
      linkedCompanyId: 'CUST-CM-1',
      companyName: '31 May Pty Ltd',
      franchiseeId: 'FRAN-WIL',
      franchiseeName: 'Willoughby',
      state: 'NSW',
      amountExGst: 500,
      gstAmount: 50,
      amountIncGst: 550,
      creditType: 'Full',
      lines: [
        {
          lineNumber: 1,
          itemName: 'Monthly Pickup',
          itemRate: 500,
          quantity: 1,
          amountExGst: 500,
          taxItem: 'GST',
          gstAmount: 50,
          amountIncGst: 550,
        },
      ],
    },
    {
      id: 'CM-9002',
      creditMemoNumber: 'CM-9002',
      creditDate: '2026-10-29',
      creditMonth: '2026-10',
      linkedInvoiceId: 'INV-PREV-MONTH',
      invoiceDocumentNumber: 'INV1300001',
      linkedCompanyId: 'CUST-CM-2',
      companyName: 'Prior Month Co',
      franchiseeId: 'FRAN-WIL',
      franchiseeName: 'Willoughby',
      state: 'NSW',
      amountExGst: 100,
      gstAmount: 10,
      amountIncGst: 110,
      creditType: 'Partial',
    },
  ];
  const pnlResult = buildPnLLedger(cmInvoices, [], pnlCreditMemos, stateMap, {
    month: '2026-10',
  });
  // 2 invoices + 2 credit memos (CM-9001 embedded on INV-CM-CREDITED is deduped against standalone CM-9001!)
  assert.equal(pnlResult.rows.length, 4);
  assert.equal(pnlResult.totals.invoicesCount, 2);
  assert.equal(pnlResult.totals.creditMemosCount, 2);
  // Gross: 262.94 + 500 = 762.94 ex GST; Credits: 500 + 100 = 600 ex GST; Net: 162.94
  assert.equal(pnlResult.totals.grossSubtotalExGst, 762.94);
  assert.equal(pnlResult.totals.creditMemosExGst, 600);
  assert.equal(pnlResult.totals.subtotalExGst, 162.94);
  const cmLedgerRow = pnlResult.rows.find((r) => r.documentId === 'CM-9001');
  assert.ok(cmLedgerRow, 'Credit memo CM-9001 should appear as a ledger row');
  assert.equal(cmLedgerRow.entryType, 'credit_memo');
  assert.equal(cmLedgerRow.subtotalExGst, -500);
  assert.equal(cmLedgerRow.linkedInvoiceDocumentId, 'INV1373095');
  passed++;

  // 39. P&L Ledger entryType filter ('credit_memo' vs 'invoice')
  const cmOnlyResult = buildPnLLedger(cmInvoices, [], pnlCreditMemos, stateMap, {
    month: '2026-10',
    entryType: 'credit_memo',
  });
  assert.equal(cmOnlyResult.rows.length, 2);
  assert.ok(cmOnlyResult.rows.every((r) => r.entryType === 'credit_memo'));
  // Totals still report gross & credit memo counts accurately
  assert.equal(cmOnlyResult.totals.creditMemosCount, 2);
  assert.equal(cmOnlyResult.totals.invoicesCount, 2);
  passed++;

  // 40. Linked bill lookup via linkedInvoiceDocId / linkedInvoiceDocumentId / linkedBillId + 100% COGS (no GST)
  const cogsInvoices: RawInvoiceData[] = [
    {
      id: '5506802',
      invoiceDocumentID: 'INV1370539',
      documentId: '5506802',
      invoiceDate: '2026-10-16',
      invoiceTotal: 1345.51,
      subtotalExGst: 1345.51,
      gstTotal: 0,
      invoiceType: 'Service',
      franchiseeId: '119988',
      franchiseeName: 'Ryde',
      linkedBillId: 'BILL-1370539',
      items: [
        {
          service: 'COGS (no GST)',
          itemName: 'COGS (no GST)',
          qty: 1,
          rate: 1345.51,
          totalAmount: 1345.51,
        },
      ],
    },
  ];
  const cogsBills: RawFranchiseeBillData[] = [
    {
      id: 'BILL-1370539',
      billNumber: '5506803',
      linkedInvoiceId: '1370539',
      linkedInvoiceDocId: '5506802',
      linkedInvoiceDocumentId: 'INV1370539',
      franchiseeId: '119988',
      franchiseeName: 'Ryde',
      customerInvoiceSubtotalExGst: 1345.51,
      billSubtotalExGst: 1345.51,
      billTotalIncGst: 1345.51,
      franchisorRetainedExGst: 0,
      lines: [
        {
          itemName: 'COGS (no GST)',
          service: 'COGS (no GST)',
          qty: 1,
          rate: 1345.51,
          amount: 1345.51,
          customerUnitRate: 1345.51,
          customerLineTotalExGst: 1345.51,
          franchisorRetainedExGst: 0,
        },
      ],
    },
  ];
  const cogsReport = computeFinancialReport(cogsInvoices, cogsBills, stateMap, {
    month: '2026-10',
  });
  assert.equal(cogsReport.invoicesLedger.length, 1);
  assert.equal(cogsReport.invoicesLedger[0].subtotalExGst, 1345.51);
  assert.equal(cogsReport.invoicesLedger[0].gstAmount, 0);
  assert.equal(cogsReport.invoicesLedger[0].commissionExGst, 1345.51);
  assert.equal(cogsReport.invoicesLedger[0].retainedExGst, 0);
  assert.equal(cogsReport.invoicesLedger[0].lineItems[0].commissionTotalExGst, 1345.51);
  assert.equal(cogsReport.invoicesLedger[0].lineItems[0].retainedExGst, 0);
  assert.equal(cogsReport.byService[0].totalCommissionExGst, 1345.51);
  passed++;

  // 41. Zero-commission linked bill (billSubtotalExGst === 0) must not fall back to 70%
  const zeroCommInvoices: RawInvoiceData[] = [
    {
      id: '5474889',
      invoiceDocumentID: 'INV1362864',
      invoiceDate: '2026-10-16',
      invoiceTotal: 110,
      subtotalExGst: 100,
      gstTotal: 10,
      invoiceType: 'Service',
      franchiseeId: 'FRAN-SYD',
      franchiseeName: 'Sydney',
    },
  ];
  const zeroCommBills: RawFranchiseeBillData[] = [
    {
      id: 'BILL-1362864',
      linkedInvoiceId: '1362864',
      linkedInvoiceDocId: '5474889',
      linkedInvoiceDocumentId: 'INV1362864',
      customerInvoiceSubtotalExGst: 100,
      billSubtotalExGst: 0,
      billTotalIncGst: 0,
      franchisorRetainedExGst: 100,
    },
  ];
  const zeroCommReport = computeFinancialReport(zeroCommInvoices, zeroCommBills, stateMap, {
    month: '2026-10',
  });
  assert.equal(zeroCommReport.invoicesLedger[0].commissionExGst, 0);
  assert.equal(zeroCommReport.invoicesLedger[0].retainedExGst, 100);
  passed++;

  // 42. Live invoice subtotalExGst/gstTotal takes precedence over stale linkedBill.customerInvoiceSubtotalExGst
  const staleBillInv: RawInvoiceData[] = [
    {
      id: '5506802',
      invoiceDocumentID: 'INV1370539',
      invoiceDate: '2026-10-16',
      invoiceTotal: 2691.02,
      subtotalExGst: 2691.02,
      gstTotal: 0,
      invoiceType: 'Service',
      franchiseeId: '119988',
      franchiseeName: 'Ryde',
      linkedBillId: 'BILL-1370539',
      items: [
        {
          service: 'COGS (no GST)',
          itemName: 'COGS (no GST)',
          qty: 2,
          rate: 1345.51,
          totalAmount: 2691.02,
        },
      ],
    },
  ];
  const staleBillBills: RawFranchiseeBillData[] = [
    {
      id: 'BILL-1370539',
      linkedInvoiceId: '1370539',
      linkedInvoiceDocId: '5506802',
      linkedInvoiceDocumentId: 'INV1370539',
      customerInvoiceSubtotalExGst: 1345.51, // stale
      billSubtotalExGst: 2691.02,
      billTotalIncGst: 2691.02,
    },
  ];
  const staleBillReport = computeFinancialReport(staleBillInv, staleBillBills, stateMap, {
    month: '2026-10',
  });
  assert.equal(staleBillReport.invoicesLedger[0].subtotalExGst, 2691.02);
  assert.equal(staleBillReport.invoicesLedger[0].gstAmount, 0);
  assert.equal(staleBillReport.invoicesLedger[0].commissionExGst, 2691.02);
  assert.equal(staleBillReport.invoicesLedger[0].retainedExGst, 0);
  assert.equal(staleBillReport.invoicesLedger[0].lineItems[0].unitRateExGst, 1345.51);
  assert.equal(staleBillReport.invoicesLedger[0].lineItems[0].lineTotalExGst, 2691.02);
  assert.equal(staleBillReport.invoicesLedger[0].lineItems[0].commissionTotalExGst, 2691.02);
  passed++;

  // 43. Test Catalog Partner Commission Model when NO Bill or Bill Credit is present
  const catalogForCommissionTest = [
    {
      id: '36',
      netsuiteItemId: '36',
      code: 'Special Service',
      netsuiteItemName: 'Special Service',
      partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
    },
    {
      id: '9577',
      netsuiteItemId: '9577',
      code: 'Shipping Surcharge',
      netsuiteItemName: 'Shipping Surcharge',
      partnerCommissionModel: 'No Franchisee Commission',
    },
    {
      id: '9578',
      netsuiteItemId: '9578',
      code: 'Fixed Hand to Hand Deliveries',
      netsuiteItemName: 'Fixed Hand to Hand Deliveries',
      partnerCommissionModel: 'Percentage of Sales - Item Defined',
      partnerCommissionRate: 85,
    },
  ];

  const noBillCatalogInv: RawInvoiceData[] = [
    {
      id: 'INV-NOBILL-1',
      invoiceDate: '2026-10-15',
      franchiseeId: 'FRAN-1',
      franchiseeName: 'Test Fran',
      customerId: 'CUST-1',
      customerName: 'Test Customer',
      subtotalExGst: 300,
      gstTotal: 30,
      invoiceTotal: 330,
      items: [
        { itemId: '36', itemName: 'Special Service', qty: 1, rate: 100, totalAmount: 100 }, // 70% = 70
        { itemId: '9577', itemName: 'Shipping Surcharge', qty: 1, rate: 100, totalAmount: 100 }, // 0% = 0
        { itemId: '9578', itemName: 'Fixed Hand to Hand Deliveries', qty: 1, rate: 100, totalAmount: 100 }, // 85% = 85
      ],
    },
  ];
  const noBillCatalogReport = computeFinancialReport(noBillCatalogInv, [], stateMap, {
    month: '2026-10',
    servicesCatalog: catalogForCommissionTest,
  });
  assert.equal(noBillCatalogReport.kpis.totalCommissionExGst, 155);
  assert.equal(noBillCatalogReport.invoicesLedger[0].commissionExGst, 155);
  assert.equal(noBillCatalogReport.invoicesLedger[0].retainedExGst, 145);

  const noBillCreditMemos: RawCreditMemoData[] = [
    {
      id: 'CM-NOBILL-1',
      creditMemoNumber: 'CM-NOBILL-1',
      creditMonth: '2026-10',
      creditDate: '2026-10-20',
      franchiseeId: 'FRAN-1',
      franchiseeName: 'Test Fran',
      linkedCompanyId: 'CUST-1',
      amountExGst: 200,
      gstAmount: 20,
      amountIncGst: 220,
      lines: [
        { itemName: 'Special Service', quantity: 1, itemRate: 100, amountExGst: 100 }, // 70
        { itemName: 'Shipping Surcharge', quantity: 1, itemRate: 100, amountExGst: 100 }, // 0
      ],
    },
  ];
  const noBillPnl = buildPnLLedger(noBillCatalogInv, [], noBillCreditMemos, stateMap, {
    month: '2026-10',
    servicesCatalog: catalogForCommissionTest,
  });
  assert.equal(noBillPnl.totals.creditMemosCommissionExGst, 70);
  assert.equal(noBillPnl.totals.creditMemosRetainedExGst, 130);
  passed++;

  console.log(`✓ All ${passed} financial reporting helper and aggregation tests passed!`);
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
