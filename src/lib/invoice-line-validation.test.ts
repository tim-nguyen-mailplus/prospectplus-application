import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBillableLineItemsTotal,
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
