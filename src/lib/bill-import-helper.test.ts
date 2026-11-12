import assert from 'node:assert/strict';
import {
  autoDetectBillColumnMappings,
  parseFinancialNumber,
  formatBillDate,
  groupCsvRowsIntoBills,
  generateSampleBillCSV,
  STANDARD_BILL_FIELDS
} from './bill-import-helper';

function runTests() {
  let passed = 0;

  // 1. Column Auto-Detection
  const sampleHeaders = [
    'Bill Document Number',
    'Bill Internal ID',
    'Invoice Document Number',
    'Invoice Internal ID',
    'Customer Internal ID',
    'Company Name',
    'Franchisee Name',
    'Bill Date',
    'Due Date',
    'Bill Status',
    'Item',
    'Item Rate',
    'Quantity',
    'Amount (Ex GST)',
    'GST Amount',
    'Total Amount (Inc GST)'
  ];

  const mappings = autoDetectBillColumnMappings(sampleHeaders);
  assert.equal(mappings.billDocumentNumber, 'Bill Document Number');
  assert.equal(mappings.invoiceDocumentNumber, 'Invoice Document Number');
  assert.equal(mappings.franchiseeName, 'Franchisee Name');
  assert.equal(mappings.billDate, 'Bill Date');
  assert.equal(mappings.amount, 'Amount (Ex GST)');
  assert.equal(mappings.customerInternalId, 'Customer Internal ID');
  assert.equal(mappings.companyName, 'Company Name');
  assert.equal(mappings.gstAmount, 'GST Amount');
  assert.equal(mappings.totalAmount, 'Total Amount (Inc GST)');
  passed++;

  // 2. Financial Number Parsing
  assert.equal(parseFinancialNumber(100.5), 100.5);
  assert.equal(parseFinancialNumber('$1,234.50'), 1234.5);
  assert.equal(parseFinancialNumber('(50.00)'), -50);
  assert.equal(parseFinancialNumber('-$25.75'), -25.75);
  assert.equal(parseFinancialNumber(''), 0);
  assert.equal(parseFinancialNumber(null), 0);
  passed++;

  // 3. Date formatting (Australian DD/MM/YYYY to YYYY-MM-DD)
  assert.equal(formatBillDate('31/01/2026'), '2026-01-31');
  assert.equal(formatBillDate('05/10/2025'), '2025-10-05');
  assert.equal(formatBillDate('2026-02-15'), '2026-02-15');
  passed++;

  // 4. Grouping single row bills
  const singleRows = [
    {
      'Bill Document Number': 'BILL101',
      'Invoice Document Number': 'INV201',
      'Franchisee Name': 'South Bank',
      'Bill Date': '31/01/2026',
      'Amount (Ex GST)': '100.00'
    }
  ];

  const groupedSingle = groupCsvRowsIntoBills(singleRows, mappings);
  assert.equal(groupedSingle.length, 1);
  assert.equal(groupedSingle[0].billDocumentNumber, 'BILL101');
  assert.equal(groupedSingle[0].invoiceDocumentNumber, 'INV201');
  assert.equal(groupedSingle[0].subtotalExGst, 100);
  assert.equal(groupedSingle[0].gstTotal, 10);
  assert.equal(groupedSingle[0].totalIncGst, 110);
  assert.equal(groupedSingle[0].lineItems.length, 1);
  passed++;

  // 5. Grouping multi-line bills
  const multiRows = [
    {
      'Bill Document Number': 'BILL102',
      'Invoice Document Number': 'INV202',
      'Franchisee Name': 'North Sydney',
      'Bill Date': '31/01/2026',
      Item: 'Parcel Delivery',
      'Amount (Ex GST)': '50.00',
      'GST Amount': '5.00'
    },
    {
      'Bill Document Number': 'BILL102',
      'Invoice Document Number': 'INV202',
      'Franchisee Name': 'North Sydney',
      'Bill Date': '31/01/2026',
      Item: 'Fuel Surcharge',
      'Amount (Ex GST)': '25.00',
      'GST Amount': '2.50'
    }
  ];

  const groupedMulti = groupCsvRowsIntoBills(multiRows, mappings);
  assert.equal(groupedMulti.length, 1);
  assert.equal(groupedMulti[0].billDocumentNumber, 'BILL102');
  assert.equal(groupedMulti[0].subtotalExGst, 75);
  assert.equal(groupedMulti[0].gstTotal, 7.5);
  assert.equal(groupedMulti[0].totalIncGst, 82.5);
  assert.equal(groupedMulti[0].lineItems.length, 2);
  passed++;

  // 6. Sample CSV Generation
  const sampleCsv = generateSampleBillCSV();
  assert.ok(sampleCsv.includes('Bill Document Number'));
  assert.ok(sampleCsv.includes('Invoice Document Number'));
  assert.ok(sampleCsv.includes('BILL109283'));
  assert.ok(sampleCsv.includes('INV1330942'));
  passed++;

  console.log(`✅ All ${passed} bill-import-helper tests passed!`);
}

runTests();

