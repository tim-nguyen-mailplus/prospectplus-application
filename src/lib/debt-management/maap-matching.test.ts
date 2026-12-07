import assert from 'node:assert/strict';
import {
  buildMaapLookupIndex,
  matchAccountToMaapPayments,
  normalizeMaapExcelDate,
  parseMaapExcelRows,
  parseMaapProposedCustomer,
} from './maap-matching';

function runMaapMatchingTests() {
  // 1. Excel serial date conversion (46358 -> 2026-12-02)
  assert.equal(normalizeMaapExcelDate(46358), '2026-12-02');
  assert.equal(normalizeMaapExcelDate('2026-12-07'), '2026-12-07');
  assert.equal(normalizeMaapExcelDate('07/12/2026'), '2026-12-07');
  assert.equal(normalizeMaapExcelDate(null), null);

  // 2. Parse MAAP Proposed Customer
  const parsedWithId = parseMaapProposedCustomer('49781 Redpath Australia Pty Ltd - Brisbane');
  assert.equal(parsedWithId.accountNumber, '49781');
  assert.equal(parsedWithId.customerName, 'Redpath Australia Pty Ltd - Brisbane');

  const parsedNoId = parseMaapProposedCustomer('Acme Logistics Pty Ltd');
  assert.equal(parsedNoId.accountNumber, null);
  assert.equal(parsedNoId.customerName, 'Acme Logistics Pty Ltd');

  // 3. Parse Excel rows & skip Overall Total summary row
  const parsed = parseMaapExcelRows([
    {
      Period: 'Dec 2026',
      Date: 46358,
      'Document Number': '1018116',
      'Payment Type': 'EFT',
      'Internal ID': 5554944,
      Type: 'Payment',
      Amount: 559.48,
      'MAAP Proposed Customer': '49781 Redpath Australia Pty Ltd - Brisbane',
      'MAAP Client Account': '100159195',
    },
    {
      Period: 'Dec 2026',
      Date: 46358,
      'Document Number': '1018117',
      'Payment Type': 'EFT',
      'Internal ID': 5554945,
      Type: 'Payment',
      Amount: 11.35,
      'MAAP Proposed Customer': "71208784 It's All Downhill Pty Ltd T/as Snow Central",
      'MAAP Client Account': '800105811',
    },
    {
      Period: 'Overall Total',
      Date: null,
      'Document Number': null,
      'Internal ID': 2147483647,
      Amount: 253383.25,
      'MAAP Proposed Customer': null,
      'MAAP Client Account': null,
    },
  ]);

  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.skippedRows, 1);
  assert.equal(parsed.totalAmount, 570.83);

  const index = buildMaapLookupIndex(parsed.records);

  // 4. Match by MAAP Client Account (maapBankAcctNo)
  const maapOnlyMatch = matchAccountToMaapPayments(
    {
      maapBankAcctNo: '100159195',
      accountNumber: 'OTHER-NO',
      companyName: 'Different Name',
    },
    index
  );
  assert.ok(maapOnlyMatch);
  assert.equal(maapOnlyMatch.matchBasis, 'maap_number');
  assert.equal(maapOnlyMatch.totalAmount, 559.48);

  // 5. Match by Proposed Customer (accountNumber or companyName)
  const customerMatch = matchAccountToMaapPayments(
    {
      maapBankAcctNo: '',
      accountNumber: '71208784',
      companyName: "It's All Downhill Pty Ltd T/as Snow Central",
    },
    index
  );
  assert.ok(customerMatch);
  assert.equal(customerMatch.matchBasis, 'proposed_customer');
  assert.equal(customerMatch.totalAmount, 11.35);

  // 6. Match by both
  const bothMatch = matchAccountToMaapPayments(
    {
      maapBankAcctNo: '100159195',
      accountNumber: '49781',
      companyName: 'Redpath Australia Pty Ltd - Brisbane',
    },
    index
  );
  assert.ok(bothMatch);
  assert.equal(bothMatch.matchBasis, 'both');

  // 7. Non-matching account returns null
  const noMatch = matchAccountToMaapPayments(
    {
      maapBankAcctNo: '999999999',
      accountNumber: '99999',
      companyName: 'Unrelated Company Pty Ltd',
    },
    index
  );
  assert.equal(noMatch, null);

  console.log('All MAAP matching tests passed!');
}

runMaapMatchingTests();
