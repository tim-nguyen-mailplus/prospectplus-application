import assert from 'node:assert/strict';
import {
  autoDetectPaymentColumnMappings,
  buildDeterministicPaymentId,
  cleanInvoiceDocNumber,
  generateSamplePaymentCsv,
  normalizePaymentCsvRows,
  normalizePaymentDate,
  parsePaymentCurrency,
} from './payment-import-utils';

async function runTests() {
  let passed = 0;

  // 1. Date normalization
  assert.equal(normalizePaymentDate('12/11/2026'), '2026-11-12');
  assert.equal(normalizePaymentDate('5/1/2026'), '2026-01-05');
  assert.equal(normalizePaymentDate('2026-11-12T04:00:00Z'), '2026-11-12');
  passed++;

  // 2. Currency parsing
  assert.equal(parsePaymentCurrency('$1,234.56'), 1234.56);
  assert.equal(parsePaymentCurrency('(45.00)'), -45);
  assert.equal(parsePaymentCurrency(427.31), 427.31);
  passed++;

  // 3. Clean invoice number
  assert.equal(cleanInvoiceDocNumber('INV1374472'), '1374472');
  assert.equal(cleanInvoiceDocNumber('#5524495'), '5524495');
  passed++;

  // 4. Auto-detect all 11 standard columns
  const headers = [
    'Internal ID',
    'Payment Internal ID',
    'Payment Number',
    'Payment Date',
    'Payment Method',
    'Amount Paid',
    'Customer Internal ID',
    'Company Name',
    'Franchisee',
    'Invoice Internal ID',
    'Document Number',
  ];
  const mappings = autoDetectPaymentColumnMappings(headers);
  assert.equal(mappings['Internal ID'], 'internalId');
  assert.equal(mappings['Payment Internal ID'], 'paymentInternalId');
  assert.equal(mappings['Payment Number'], 'paymentNumber');
  assert.equal(mappings['Payment Date'], 'paymentDate');
  assert.equal(mappings['Payment Method'], 'paymentMethod');
  assert.equal(mappings['Amount Paid'], 'amountPaid');
  assert.equal(mappings['Customer Internal ID'], 'customerInternalId');
  assert.equal(mappings['Company Name'], 'companyName');
  assert.equal(mappings['Franchisee'], 'franchiseeName');
  assert.equal(mappings['Invoice Internal ID'], 'invoiceInternalId');
  assert.equal(mappings['Document Number'], 'invoiceDocumentNumber');
  passed++;

  // 5. Normalize rows + deterministic ID + skipped rows
  const { payments, skippedRows } = normalizePaymentCsvRows(
    [
      {
        'Internal ID': '990101',
        'Payment Internal ID': '880451',
        'Payment Number': 'PYMT10452',
        'Payment Date': '12/11/2026',
        'Payment Method': 'EFT',
        'Amount Paid': '$427.31',
        'Customer Internal ID': '1840945',
        'Company Name': 'AlkaWay - Mullimbimby',
        Franchisee: 'Byron Bay',
        'Invoice Internal ID': '771234',
        'Document Number': 'INV1374472',
      },
      {
        'Internal ID': '990102',
        'Payment Internal ID': '880452',
        'Payment Number': 'PYMT10453',
        'Payment Date': '12/11/2026',
        'Payment Method': 'EFT',
        'Amount Paid': '0',
        'Customer Internal ID': '1840945',
        'Company Name': 'AlkaWay - Mullimbimby',
        Franchisee: 'Byron Bay',
        'Invoice Internal ID': '771235',
        'Document Number': 'INV1374473',
      },
    ],
    mappings
  );

  assert.equal(payments.length, 1);
  assert.equal(skippedRows.length, 1);
  assert.equal(payments[0].paymentNumber, 'PYMT10452');
  assert.equal(payments[0].paymentDate, '2026-11-12');
  assert.equal(payments[0].paymentMonth, '2026-11');
  assert.equal(payments[0].amountPaid, 427.31);
  assert.equal(payments[0].cleanInvoiceId, '1374472');
  assert.equal(
    payments[0].deterministicPaymentId,
    buildDeterministicPaymentId('880451', '990101', '771234', '1374472')
  );
  passed++;

  // 6. Sample CSV contains all 11 headers
  const sample = generateSamplePaymentCsv();
  assert.ok(sample.startsWith(headers.join(',')));
  passed++;

  console.log(`✓ All ${passed} Payment Import Utils tests passed successfully!`);
}

runTests().catch((err) => {
  console.error('Payment import test failed:', err);
  process.exit(1);
});
