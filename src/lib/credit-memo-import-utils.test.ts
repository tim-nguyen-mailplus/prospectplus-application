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

// Explicit $0.00 tax rows (e.g. GSTfr or rounded $0.00 GST) should not be reported as skipped and should suppress 10% fallback
const zeroTaxRows = [
  {
    'Internal ID': '5348731',
    'Credit Memo Internal ID': '5348731',
    'Credit Memo Document ID': 'CM20105',
    Date: '14/4/2026',
    'Invoice Internal ID': '5319243',
    'Invoice Document ID': 'INV1321257',
    'Customer Internal ID': '1666484',
    'Company Name': 'Test Co Pty Ltd',
    Amount: '-50.00',
    Item: 'GST-Free Service',
    'Item Rate': '50.00',
    Quantity: '-1',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5348731',
    'Credit Memo Internal ID': '5348731',
    'Credit Memo Document ID': 'CM20105',
    Date: '14/4/2026',
    'Invoice Internal ID': '5319243',
    'Invoice Document ID': 'INV1321257',
    'Customer Internal ID': '',
    'Company Name': '',
    Amount: '0.00',
    Item: 'GSTfr',
    'Item Rate': '0.00',
    Quantity: '-1',
    'Tax Item': 'GSTfr',
  },
];
const zeroTaxResult = normalizeAndGroupCreditMemoRows(zeroTaxRows, mapping);
assert.equal(zeroTaxResult.skipped.length, 0);
assert.equal(zeroTaxResult.groups.length, 1);
assert.equal(zeroTaxResult.groups[0].amountExGst, 50);
assert.equal(zeroTaxResult.groups[0].gstAmount, 0);
assert.equal(zeroTaxResult.groups[0].amountIncGst, 50);

// $0.00 service rows (e.g. Quantity = 0) should also be preserved without skipping
const zeroServiceRows = [
  {
    'Internal ID': '5527526',
    'Credit Memo Internal ID': '5527526',
    'Credit Memo Document ID': 'CM20939',
    Date: '5/11/2026',
    'Invoice Internal ID': '5523541',
    'Invoice Document ID': 'INV1375772',
    'Customer Internal ID': '4184',
    'Company Name': 'World Animal Protection Limited',
    Amount: '.00',
    Item: 'Registered Mail Collected',
    'Item Rate': '3.00',
    Quantity: '0',
    'Tax Item': 'GST',
  },
];
const zeroServiceResult = normalizeAndGroupCreditMemoRows(zeroServiceRows, mapping);
assert.equal(zeroServiceResult.skipped.length, 0);
assert.equal(zeroServiceResult.groups.length, 1);
assert.equal(zeroServiceResult.groups[0].lines.length, 1);
assert.equal(zeroServiceResult.groups[0].lines[0].quantity, 0);
assert.equal(zeroServiceResult.groups[0].amountIncGst, 0);

// Credit Memo with offsetting/re-bill line (CM20873): NetSuite CSV exports credit lines as negative and offsets as positive
const offsettingRows = [
  {
    'Internal ID': '5526940',
    'Credit Memo Internal ID': '5526940',
    'Credit Memo Document ID': 'CM20873',
    Date: '28/10/2026',
    'Invoice Internal ID': '5500143',
    'Invoice Document ID': 'INV1369877',
    'Customer Internal ID': '1876079',
    'Company Name': 'SC - Amart Darwin',
    Amount: '20',
    Item: 'Counter Banking',
    'Item Rate': '20',
    Quantity: '1',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5526940',
    'Credit Memo Internal ID': '5526940',
    'Credit Memo Document ID': 'CM20873',
    Date: '28/10/2026',
    'Invoice Internal ID': '5500143',
    'Invoice Document ID': 'INV1369877',
    'Customer Internal ID': '1876079',
    'Company Name': 'SC - Amart Darwin',
    Amount: '-54',
    Item: 'Counter Banking : Petty Cash',
    'Item Rate': '18',
    Quantity: '-3',
    'Tax Item': 'GST',
  },
  {
    'Internal ID': '5526940',
    'Credit Memo Internal ID': '5526940',
    'Credit Memo Document ID': 'CM20873',
    Date: '28/10/2026',
    'Invoice Internal ID': '5500143',
    'Invoice Document ID': 'INV1369877',
    'Customer Internal ID': '',
    'Company Name': '',
    Amount: '-3.4',
    Item: 'GST',
    'Item Rate': '10',
    Quantity: '-1',
    'Tax Item': 'GST',
  },
];
const offsettingResult = normalizeAndGroupCreditMemoRows(offsettingRows, mapping);
assert.equal(offsettingResult.skipped.length, 0);
assert.equal(offsettingResult.groups.length, 1);
assert.equal(offsettingResult.groups[0].amountExGst, 34);
assert.equal(offsettingResult.groups[0].gstAmount, 3.4);
assert.equal(offsettingResult.groups[0].amountIncGst, 37.4);
assert.equal(offsettingResult.groups[0].lines.length, 2);
assert.equal(offsettingResult.groups[0].lines[0].quantity, -1);
assert.equal(offsettingResult.groups[0].lines[0].amountExGst, -20);
assert.equal(offsettingResult.groups[0].lines[0].gstAmount, -2);
assert.equal(offsettingResult.groups[0].lines[0].amountIncGst, -22);
assert.equal(offsettingResult.groups[0].lines[1].quantity, 3);
assert.equal(offsettingResult.groups[0].lines[1].amountExGst, 54);
assert.equal(offsettingResult.groups[0].lines[1].gstAmount, 5.4);
assert.equal(offsettingResult.groups[0].lines[1].amountIncGst, 59.4);

console.log('✅ credit-memo-import-utils.test.ts passed!');
