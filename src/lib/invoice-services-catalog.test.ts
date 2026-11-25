import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isFuelSurchargeExemptLineItem,
  calculateFuelSurchargeBaseSubtotal,
  calculateFuelSurchargeAmount,
} from './invoice-services-catalog';

test('isFuelSurchargeExemptLineItem identifies COGS (No GST) and COGS (GST) case-insensitively', () => {
  assert.equal(isFuelSurchargeExemptLineItem({ itemName: 'COGS (No GST)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ itemName: 'COGS (no GST)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ service: 'cogs (no gst)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ itemCode: 'COGS(No GST)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ itemName: 'COGS (GST)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ service: 'cogs (gst)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ itemCode: 'COGS(GST)' }), true);
  assert.equal(isFuelSurchargeExemptLineItem({ itemName: 'Pick up and Delivery from PO' }), false);
  assert.equal(isFuelSurchargeExemptLineItem({ itemName: 'Account Administration Fee' }), false);
  assert.equal(isFuelSurchargeExemptLineItem(null), false);
});

test('calculateFuelSurchargeBaseSubtotal excludes COGS (No GST) and COGS (GST) line items while keeping other services and admin fee', () => {
  const lines = [
    { itemName: 'Pick up and Delivery from PO', amount: 100 },
    { itemName: 'COGS (No GST)', amount: 250 },
    { itemName: 'COGS (GST)', amount: 120 },
    { itemName: 'Adhoc Courier Extra', amount: 50 },
  ];

  assert.equal(calculateFuelSurchargeBaseSubtotal(lines, 0), 150);
  assert.equal(calculateFuelSurchargeBaseSubtotal(lines, 9), 159);
});

test('calculateFuelSurchargeAmount returns 0 when invoice only has COGS items and no admin fee', () => {
  const lines = [
    { itemName: 'COGS (No GST)', amount: 500 },
    { itemName: 'COGS (GST)', amount: 200 },
  ];
  const base = calculateFuelSurchargeBaseSubtotal(lines, 0);
  assert.equal(base, 0);
  assert.equal(calculateFuelSurchargeAmount(base, 28.6, true), 0);
});

test('calculateFuelSurchargeAmount applies rate only to non-COGS lines and admin fee', () => {
  const lines = [
    { itemName: 'Pick up and Delivery from PO', amount: 200 },
    { itemName: 'COGS (No GST)', amount: 300 },
  ];
  const base = calculateFuelSurchargeBaseSubtotal(lines, 10);
  assert.equal(base, 210);
  assert.equal(calculateFuelSurchargeAmount(base, 20, true), 42);
  assert.equal(calculateFuelSurchargeAmount(base, 20, false), 0);
});
