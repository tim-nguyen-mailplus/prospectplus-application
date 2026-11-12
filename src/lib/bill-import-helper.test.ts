import assert from 'node:assert/strict';
import {
  autoDetectBillColumnMappings,
  parseFinancialNumber,
  formatBillDate,
  cleanInvoiceNumber,
  parseBillMemo,
  groupCsvRowsIntoBills,
  generateSampleBillCSV
} from './bill-import-helper';

function runTests() {
  let passed = 0;

  // 1. Column Auto-Detection with User's NetSuite Screenshot Headers
  const netsuiteHeaders = [
    'Internal ID',
    'Invoice Internal ID',
    'Invoice Number',
    'Customer Internal ID',
    'Customer Name',
    'Linked Franchisee',
    'Invoice Date',
    'Bill Internal ID',
    'Bill Status',
    'Account',
    'Amount (Gross)',
    'Tax Item',
    'Memo',
    'Bill Amount (inc GST)'
  ];

  const mappings = autoDetectBillColumnMappings(netsuiteHeaders);
  assert.equal(mappings.billDocumentNumber, 'Internal ID');
  assert.equal(mappings.invoiceDocumentNumber, 'Invoice Number');
  assert.equal(mappings.franchiseeName, 'Linked Franchisee');
  assert.equal(mappings.billDate, 'Invoice Date');
  assert.equal(mappings.amount, 'Amount (Gross)');
  assert.equal(mappings.memo, 'Memo');
  assert.equal(mappings.account, 'Account');
  assert.equal(mappings.taxItem, 'Tax Item');
  assert.equal(mappings.customerInternalId, 'Customer Internal ID');
  assert.equal(mappings.companyName, 'Customer Name');
  assert.equal(mappings.billStatus, 'Bill Status');
  passed++;

  // 2. Invoice Number Cleaning
  assert.equal(cleanInvoiceNumber('Invoice #INV1330942'), 'INV1330942');
  assert.equal(cleanInvoiceNumber('Invoice #5514435'), '5514435');
  assert.equal(cleanInvoiceNumber('INV1330942'), 'INV1330942');
  assert.equal(cleanInvoiceNumber('Invoice 5514435'), '5514435');
  passed++;

  // 3. Memo Parsing
  // Service line with rate
  const memo1 = parseBillMemo('4 x Pick up and Delivery from PO @ $21.00', 58.8);
  assert.equal(memo1.isTaxLine, false);
  assert.equal(memo1.qty, 4);
  assert.equal(memo1.serviceName, 'Pick up and Delivery from PO');
  assert.equal(memo1.customerUnitRate, 21.0);
  assert.equal(memo1.customerLineTotalExGst, 84.0);

  // Registered Post
  const memo2 = parseBillMemo('1 x Registered Post @ $2.10', 2.1);
  assert.equal(memo2.isTaxLine, false);
  assert.equal(memo2.qty, 1);
  assert.equal(memo2.serviceName, 'Registered Post');
  assert.equal(memo2.customerUnitRate, 2.1);
  assert.equal(memo2.customerLineTotalExGst, 2.1);

  // Tax Line
  const memoTax = parseBillMemo('Tax', 8.92, '20140 GST Payable');
  assert.equal(memoTax.isTaxLine, true);
  passed++;

  // 4. Financial Number Parsing
  assert.equal(parseFinancialNumber(100.5), 100.5);
  assert.equal(parseFinancialNumber('$1,234.50'), 1234.5);
  assert.equal(parseFinancialNumber('(50.00)'), -50);
  assert.equal(parseFinancialNumber('-$25.75'), -25.75);
  assert.equal(parseFinancialNumber(''), 0);
  assert.equal(parseFinancialNumber(null), 0);
  passed++;

  // 5. Date formatting (Australian DD/MM/YYYY to YYYY-MM-DD)
  assert.equal(formatBillDate('31/10/2026'), '2026-10-31');
  assert.equal(formatBillDate('05/10/2025'), '2025-10-05');
  passed++;

  // 6. Full NetSuite Screenshot Multi-Line Bill Grouping
  const sampleNetSuiteRows = [
    {
      'Internal ID': '5514436',
      'Invoice Internal ID': '5514435',
      'Invoice Number': 'Invoice #INV1330942',
      'Customer Internal ID': '597',
      'Customer Name': '1300 Rubbish',
      'Linked Franchisee': 'Bondi Junction',
      'Invoice Date': '31/10/2026',
      'Bill Internal ID': '5514436',
      'Bill Status': 'Open',
      Account: '31110 COGS : Subcontractors',
      'Amount (Gross)': '58.80',
      'Tax Item': 'GST',
      Memo: '4 x Pick up and Delivery from PO @ $21.00'
    },
    {
      'Internal ID': '5514436',
      'Invoice Internal ID': '5514435',
      'Invoice Number': 'Invoice #INV1330942',
      'Customer Internal ID': '597',
      'Customer Name': '1300 Rubbish',
      'Linked Franchisee': 'Bondi Junction',
      'Invoice Date': '31/10/2026',
      'Bill Internal ID': '5514436',
      'Bill Status': 'Open',
      Account: '31110 COGS : Subcontractors',
      'Amount (Gross)': '2.10',
      'Tax Item': 'GST',
      Memo: '1 x Registered Post @ $2.10'
    },
    {
      'Internal ID': '5514436',
      'Invoice Internal ID': '5514435',
      'Invoice Number': 'Invoice #INV1330942',
      'Customer Internal ID': '597',
      'Customer Name': '1300 Rubbish',
      'Linked Franchisee': 'Bondi Junction',
      'Invoice Date': '31/10/2026',
      'Bill Internal ID': '5514436',
      'Bill Status': 'Open',
      Account: '31110 COGS : Subcontractors',
      'Amount (Gross)': '6.30',
      'Tax Item': 'GST',
      Memo: '1 x Account Administration Fee @ $9.00'
    },
    {
      'Internal ID': '5514436',
      'Invoice Internal ID': '5514435',
      'Invoice Number': 'Invoice #INV1330942',
      'Customer Internal ID': '597',
      'Customer Name': '1300 Rubbish',
      'Linked Franchisee': 'Bondi Junction',
      'Invoice Date': '31/10/2026',
      'Bill Internal ID': '5514436',
      'Bill Status': 'Open',
      Account: '31110 COGS : Subcontractors',
      'Amount (Gross)': '22.04',
      'Tax Item': 'GST',
      Memo: '1 x Fuel Surcharge @ $31.49'
    },
    {
      'Internal ID': '5514436',
      'Invoice Internal ID': '5514435',
      'Invoice Number': 'Invoice #INV1330942',
      'Customer Internal ID': '597',
      'Customer Name': '1300 Rubbish',
      'Linked Franchisee': 'Bondi Junction',
      'Invoice Date': '31/10/2026',
      'Bill Internal ID': '5514436',
      'Bill Status': 'Open',
      Account: '20140 GST Payable',
      'Amount (Gross)': '8.92',
      'Tax Item': 'GST',
      Memo: 'Tax'
    }
  ];

  const grouped = groupCsvRowsIntoBills(sampleNetSuiteRows, mappings);
  assert.equal(grouped.length, 1);
  const bill = grouped[0];

  assert.equal(bill.billDocumentNumber, '5514436');
  assert.equal(bill.invoiceDocumentNumber, 'INV1330942');
  assert.equal(bill.customerInternalId, '597');
  assert.equal(bill.companyName, '1300 Rubbish');
  assert.equal(bill.franchiseeName, 'Bondi Junction');
  assert.equal(bill.billDate, '2026-10-31');

  // Verify financial totals
  assert.equal(bill.subtotalExGst, 89.24); // 58.80 + 2.10 + 6.30 + 22.04
  assert.equal(bill.gstTotal, 8.92); // exact tax line from row 5
  assert.equal(bill.totalIncGst, 98.16); // 89.24 + 8.92

  // Verify service line items (Tax line was NOT added as a service item)
  assert.equal(bill.lineItems.length, 4);

  // Line 1: Pick up and Delivery from PO
  const line1 = bill.lineItems[0];
  assert.equal(line1.itemName, 'Pick up and Delivery from PO');
  assert.equal(line1.qty, 4);
  assert.equal(line1.customerUnitRate, 21.0);
  assert.equal(line1.customerLineTotalExGst, 84.0);
  assert.equal(line1.rate, 14.7); // 58.80 / 4
  assert.equal(line1.amount, 58.8);
  assert.equal(line1.franchisorRetainedExGst, 25.2); // 84.00 - 58.80
  assert.equal(line1.commissionPercentageEffective, 70.0); // 58.80 / 84.00

  // Line 2: Registered Post
  const line2 = bill.lineItems[1];
  assert.equal(line2.itemName, 'Registered Post');
  assert.equal(line2.qty, 1);
  assert.equal(line2.customerUnitRate, 2.1);
  assert.equal(line2.amount, 2.1);

  // Line 3: Account Admin Fee
  const line3 = bill.lineItems[2];
  assert.equal(line3.itemName, 'Account Administration Fee');
  assert.equal(line3.qty, 1);
  assert.equal(line3.customerUnitRate, 9.0);
  assert.equal(line3.amount, 6.3);
  assert.equal(line3.franchisorRetainedExGst, 2.7); // 9.00 - 6.30
  assert.equal(line3.commissionPercentageEffective, 70.0);

  // Line 4: Fuel Surcharge
  const line4 = bill.lineItems[3];
  assert.equal(line4.itemName, 'Fuel Surcharge');
  assert.equal(line4.qty, 1);
  assert.equal(line4.customerUnitRate, 31.49);
  assert.equal(line4.amount, 22.04);
  assert.equal(line4.franchisorRetainedExGst, 9.45); // 31.49 - 22.04
  assert.equal(line4.commissionPercentageEffective, 69.99); // (22.04 / 31.49) * 100
  passed++;

  // 7. Sample CSV Generation
  const sampleCsv = generateSampleBillCSV();
  assert.ok(sampleCsv.includes('Amount (Gross)'));
  assert.ok(sampleCsv.includes('Memo'));
  assert.ok(sampleCsv.includes('4 x Pick up and Delivery from PO @ $21.00'));
  passed++;

  console.log(`✅ All ${passed} bill-import-helper tests passed!`);
}

runTests();
