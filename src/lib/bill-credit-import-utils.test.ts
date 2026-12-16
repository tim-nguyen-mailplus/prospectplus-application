import assert from 'node:assert/strict';
import {
  autoDetectBillCreditColumnMappings,
  normalizeAndGroupBillCreditRows,
  parseBillCreditMemo,
  generateSampleBillCreditCsv,
} from './bill-credit-import-utils';

// Test Memo parsing (both negative and positive qty)
const negMemo = parseBillCreditMemo('-4 x Pick up and Delivery from PO @ $21.50');
assert.equal(negMemo.isTaxRow, false);
assert.equal(negMemo.quantity, 4);
assert.equal(negMemo.itemName, 'Pick up and Delivery from PO');
assert.equal(negMemo.customerUnitRateExGst, 21.5);
assert.equal(negMemo.customerLineCreditExGst, 86.0);

const posMemo = parseBillCreditMemo('4 x Pick up and Delivery from PO @ $21.00');
assert.equal(posMemo.quantity, 4);
assert.equal(posMemo.itemName, 'Pick up and Delivery from PO');
assert.equal(posMemo.customerUnitRateExGst, 21.0);
assert.equal(posMemo.customerLineCreditExGst, 84.0);

const taxMemo = parseBillCreditMemo('Tax');
assert.equal(taxMemo.isTaxRow, true);

const headers = [
  'Internal ID',
  'Bill Credit Internal ID',
  'Bill Credit Document ID',
  'Date',
  'Invoice Internal ID',
  'Invoice Document ID',
  'Credit Memo Internal ID',
  'Credit Memo Document ID',
  'Linked Franchisee Internal ID',
  'Memo',
  'Amount',
  'Tax Item',
];

const mapping = autoDetectBillCreditColumnMappings(headers);
assert.equal(mapping.billCreditInternalId, 'Bill Credit Internal ID');
assert.equal(mapping.creditDate, 'Date');
assert.equal(mapping.linkedCreditMemoInternalId, 'Credit Memo Internal ID');
assert.equal(mapping.linkedCreditMemoNumber, 'Credit Memo Document ID');
assert.equal(mapping.linkedFranchiseeInternalId, 'Linked Franchisee Internal ID');
assert.equal(mapping.memo, 'Memo');

const aliasMapping = autoDetectBillCreditColumnMappings(['Transaction Date', 'Memo']);
assert.equal(aliasMapping.creditDate, 'Transaction Date');

const sampleRows = [
  {
    'Internal ID': '5348730',
    'Bill Credit Internal ID': '5348730',
    'Bill Credit Document ID': '5348730',
    Date: '15/11/2026',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    'Linked Franchisee Internal ID': '2086652',
    Memo: '-4 x Pick up and Delivery from PO @ $21.50',
    Amount: '-60.20',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348730',
    'Bill Credit Internal ID': '5348730',
    'Bill Credit Document ID': '5348730',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Memo: '-1 x Account Admin Fee @ $9.00',
    Amount: '-6.30',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348730',
    'Bill Credit Internal ID': '5348730',
    'Bill Credit Document ID': '5348730',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Memo: '-1 x Fuel Surcharge @ $13.77',
    Amount: '-9.64',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348730',
    'Bill Credit Internal ID': '5348730',
    'Bill Credit Document ID': 'INV1321256',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Memo: 'Tax',
    Amount: '-7.61',
    'Tax Item': 'GST',
  },
];

const { groups, skipped } = normalizeAndGroupBillCreditRows(sampleRows, mapping);
assert.equal(skipped.length, 0);
assert.equal(groups.length, 1);

const bc = groups[0];
assert.equal(bc.deterministicId, 'BC-5348730-1321256');
assert.equal(bc.creditDate, '2026-11-15');
assert.equal(bc.creditMonth, '2026-11');
assert.equal(bc.linkedCreditMemoInternalId, '5348729');
assert.equal(bc.linkedCreditMemoNumber, 'CM20104');
assert.equal(bc.linkedFranchiseeInternalId, '2086652');
assert.equal(bc.amountExGst, 76.14);
assert.equal(bc.gstAmount, 7.61);
assert.equal(bc.amountIncGst, 83.75);
assert.equal(bc.lines.length, 3);
assert.equal(bc.lines[0].effectiveCommissionPercent, 70);

const csvText = generateSampleBillCreditCsv();
assert.ok(csvText.includes('Date'));
assert.ok(csvText.includes('CM20104'));
assert.ok(csvText.includes('Linked Franchisee Internal ID'));
assert.ok(csvText.includes('Pick up and Delivery from PO'));

// Explicit $0.00 tax rows should not be reported as skipped and should suppress 10% fallback
const zeroTaxBcRows = [
  {
    'Internal ID': '5348732',
    'Bill Credit Internal ID': '5348732',
    'Bill Credit Document ID': '5348732',
    Date: '16/11/2026',
    'Invoice Internal ID': '5319243',
    'Invoice Document ID': 'INV1321257',
    'Credit Memo Internal ID': '5348731',
    'Credit Memo Document ID': 'CM20105',
    Memo: '-1 x GST-Free Service @ $50.00',
    Amount: '-35.00',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348732',
    'Bill Credit Internal ID': '5348732',
    'Bill Credit Document ID': '5348732',
    Date: '16/11/2026',
    'Invoice Internal ID': '5319243',
    'Invoice Document ID': 'INV1321257',
    'Credit Memo Internal ID': '5348731',
    'Credit Memo Document ID': 'CM20105',
    Memo: 'Tax',
    Amount: '0.00',
    'Tax Item': 'GSTfr',
  },
];
const zeroTaxBcResult = normalizeAndGroupBillCreditRows(zeroTaxBcRows, mapping);
assert.equal(zeroTaxBcResult.skipped.length, 0);
assert.equal(zeroTaxBcResult.groups.length, 1);
assert.equal(zeroTaxBcResult.groups[0].amountExGst, 35);
assert.equal(zeroTaxBcResult.groups[0].gstAmount, 0);
assert.equal(zeroTaxBcResult.groups[0].amountIncGst, 35);

// $0.00 service rows should also be preserved without skipping
const zeroServiceBcRows = [
  {
    'Internal ID': '5134657',
    'Bill Credit Internal ID': '5134657',
    'Bill Credit Document ID': '5134657',
    Date: '24/7/2025',
    'Invoice Internal ID': '5129941',
    'Invoice Document ID': 'INV1268053',
    'Credit Memo Internal ID': '5134656',
    'Credit Memo Document ID': 'CM19214',
    Memo: '-1 x Credit Card Surcharge @ $2.55',
    Amount: '.00',
    'Tax Item': 'GSTfr',
  },
];
const zeroServiceBcResult = normalizeAndGroupBillCreditRows(zeroServiceBcRows, mapping);
assert.equal(zeroServiceBcResult.skipped.length, 0);
assert.equal(zeroServiceBcResult.groups.length, 1);
assert.equal(zeroServiceBcResult.groups[0].lines.length, 1);
assert.equal(zeroServiceBcResult.groups[0].lines[0].billLineCreditExGst, 0);
assert.equal(zeroServiceBcResult.groups[0].amountIncGst, 0);

console.log('✅ bill-credit-import-utils.test.ts passed!');
