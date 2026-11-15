import assert from 'node:assert/strict';
import {
  autoDetectCreditMemoColumnMappings,
  normalizeAndGroupCreditMemoRows,
  generateSampleCreditMemoCsv,
} from './credit-memo-import-utils';

const headers = [
  'Internal ID',
  'Credit Memo Internal ID',
  'Credit Memo Document ID',
  'Date',
  'Invoice Internal ID',
  'Invoice Document ID',
  'Customer Internal ID',
  'Company Name',
  'Amount',
  'Item',
  'Item Rate',
  'Quantity',
  'Tax Item',
];

const mapping = autoDetectCreditMemoColumnMappings(headers);
assert.equal(mapping.creditMemoInternalId, 'Credit Memo Internal ID');
assert.equal(mapping.creditMemoNumber, 'Credit Memo Document ID');
assert.equal(mapping.invoiceInternalId, 'Invoice Internal ID');
assert.equal(mapping.invoiceDocumentNumber, 'Invoice Document ID');
assert.equal(mapping.amount, 'Amount');

const sampleRows = [
  {
    'Internal ID': '5348729',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Date: '13/4/2026',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Customer Internal ID': '1666483',
    'Company Name': 'Nicholas Associates Architects Pty Ltd - Alexandria',
    Amount: '-86.00',
    Item: 'Pick up and Delivery from PO',
    'Item Rate': '21.50',
    Quantity: '-4',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348729',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Date: '13/4/2026',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Customer Internal ID': '1666483',
    'Company Name': 'Nicholas Associates Architects Pty Ltd - Alexandria',
    Amount: '-9.00',
    Item: 'Account Admin Fee',
    'Item Rate': '9.00',
    Quantity: '-1',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348729',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Date: '13/4/2026',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Customer Internal ID': '1666483',
    'Company Name': 'Nicholas Associates Architects Pty Ltd - Alexandria',
    Amount: '-13.77',
    Item: 'Fuel Surcharge',
    'Item Rate': '13.77',
    Quantity: '-1',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348729',
    'Credit Memo Internal ID': '5348729',
    'Credit Memo Document ID': 'CM20104',
    Date: '13/4/2026',
    'Invoice Internal ID': '5319242',
    'Invoice Document ID': 'INV1321256',
    'Customer Internal ID': '',
    'Company Name': '',
    Amount: '-10.88',
    Item: 'GST',
    'Item Rate': '10.00',
    Quantity: '-1',
    'Tax Item': 'GST',
  },
];

const { groups, skipped } = normalizeAndGroupCreditMemoRows(sampleRows, mapping);
assert.equal(skipped.length, 0);
assert.equal(groups.length, 1);

const cm = groups[0];
assert.equal(cm.deterministicId, 'CM-5348729-5319242');
assert.equal(cm.creditDate, '2026-04-13');
assert.equal(cm.creditMonth, '2026-04');
assert.equal(cm.cleanInvoiceId, '1321256');
assert.equal(cm.customerInternalId, '1666483');
assert.equal(cm.companyName, 'Nicholas Associates Architects Pty Ltd - Alexandria');
assert.equal(cm.amountExGst, 108.77);
assert.equal(cm.gstAmount, 10.88);
assert.equal(cm.amountIncGst, 119.65);
assert.equal(cm.lines.length, 3);
assert.equal(cm.lines[0].quantity, 4);
assert.equal(cm.lines[0].itemRate, 21.5);

const csvText = generateSampleCreditMemoCsv();
assert.ok(csvText.includes('CM20104'));
assert.ok(csvText.includes('Pick up and Delivery from PO'));

console.log('✅ credit-memo-import-utils.test.ts passed!');
