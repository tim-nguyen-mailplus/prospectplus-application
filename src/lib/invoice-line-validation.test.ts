import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBillableLineItemsTotal,
  validateCogsLineItemMemos,
  validateInvoiceLineItemsTotal,
} from './invoice-line-validation';

test('calculateBillableLineItemsTotal excludes fuel surcharge and admin fee items', () => {
  const summary = calculateBillableLineItemsTotal([
    { itemCode: 'AMPO', itemName: 'AMPO', qty: 10, rate: 5, amount: '50.00' },
    { itemId: 'fuel_surcharge', itemName: 'Fuel Surcharge', amount: '14.30' },
    { itemId: '10909', itemName: 'Account Administration Fee', amount: '9.00' },
  ]);

  assert.equal(summary.billableLineCount, 1);
  assert.equal(summary.billableLinesTotal, 50);
  assert.equal(summary.hasNonZeroBillableTotal, true);
});

test('validateInvoiceLineItemsTotal rejects when billable line items total is 0 even if fuel surcharge and admin fee are present', () => {
  const result = validateInvoiceLineItemsTotal([
    { itemCode: 'AMPO', itemName: 'AMPO', qty: 0, rate: 5, amount: '0.00' },
    { itemCode: 'PMPO', itemName: 'PMPO', qty: 4, rate: 0, amount: '0.00' },
    { itemId: '10909', itemName: 'Account Administration Fee', amount: '9.00' },
    { itemId: 'fuel_surcharge', itemName: 'Fuel Surcharge', amount: '2.57' },
  ]);

  assert.equal(result.valid, false);
  assert.equal(result.billableLineCount, 2);
  assert.equal(result.billableLinesTotal, 0);
  assert.match(result.error || '', /\$0\.00/);
});

test('validateInvoiceLineItemsTotal rejects empty or fee-only lines', () => {
  const result = validateInvoiceLineItemsTotal([
    { itemId: 'fuel_surcharge', itemName: 'Fuel Surcharge', amount: '5.00' },
  ]);

  assert.equal(result.valid, false);
  assert.equal(result.billableLineCount, 0);
});

test('validateInvoiceLineItemsTotal accepts positive billable line items total', () => {
  const result = validateInvoiceLineItemsTotal([
    { itemCode: 'AMPO', itemName: 'AMPO', qty: 0, rate: 5, amount: '0.00' },
    { itemCode: 'SATCHEL', itemName: 'Satchel', qty: 2, rate: 12.5, amount: '25.00' },
  ]);

  assert.equal(result.valid, true);
  assert.equal(result.billableLineCount, 2);
  assert.equal(result.billableLinesTotal, 25);
});

test('validateInvoiceLineItemsTotal rejects zero-total lines in update mode', () => {
  const result = validateInvoiceLineItemsTotal(
    [
      { itemCode: 'AMPO', itemName: 'AMPO', qty: 0, rate: 5, amount: '0.00' },
      { itemId: '10909', itemName: 'Account Administration Fee', amount: '9.00' },
    ],
    { mode: 'update' }
  );

  assert.equal(result.valid, false);
  assert.equal(result.billableLinesTotal, 0);
  assert.match(result.error || '', /before updating an invoice/);
});

test('validateCogsLineItemMemos rejects COGS (GST) and COGS (No GST) lines without a memo', () => {
  const result = validateCogsLineItemMemos([
    { id: '1', itemName: 'AMPO', amount: '50.00', itemDetails: '' },
    { id: '2', itemName: 'COGS (GST)', amount: '100.00', itemDetails: '   ' },
    { id: '3', itemName: 'COGS (No GST)', amount: '200.00' },
  ]);

  assert.equal(result.valid, false);
  assert.equal(result.missingMemoLines.length, 2);
  assert.deepEqual(
    result.missingMemoLines.map((l) => l.itemName),
    ['COGS (GST)', 'COGS (No GST)']
  );
  assert.match(result.error || '', /COGS \(GST\) and COGS \(No GST\)/);
});

test('validateCogsLineItemMemos accepts COGS lines when non-empty memos are provided', () => {
  const result = validateCogsLineItemMemos([
    { id: '1', itemName: 'COGS (GST)', amount: '100.00', itemDetails: 'Courier on-charge' },
    { id: '2', itemName: 'COGS (no GST)', amount: '200.00', itemDetails: 'Australia Post pass-through' },
    { id: '3', itemName: 'AMPO', amount: '50.00', itemDetails: '' },
  ]);

  assert.equal(result.valid, true);
  assert.equal(result.missingMemoLines.length, 0);
});
