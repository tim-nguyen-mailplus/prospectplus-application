import test from 'node:test';
import assert from 'node:assert/strict';
import { computeInvoiceDiff } from './invoice-activity-server';

test('computeInvoiceDiff detects scalar field changes and formats currency', () => {
  const before = {
    invoiceStatus: 'Open',
    invoiceTotal: '150.00',
    customerPo: 'PO-100',
    terms: 'Net 15 Days',
    syncedWithNetSuite: false,
  };
  const after = {
    invoiceStatus: 'Paid',
    invoiceTotal: '217.80',
    customerPo: 'PO-101',
    terms: 'Net 15 Days',
    syncedWithNetSuite: true,
  };

  const diffs = computeInvoiceDiff(before, after);
  assert.equal(diffs.length, 4);
  assert.deepEqual(
    diffs.map((d) => ({ label: d.label, oldValue: d.oldValue, newValue: d.newValue })),
    [
      { label: 'Status', oldValue: 'Open', newValue: 'Paid' },
      { label: 'Invoice Total', oldValue: '$150.00', newValue: '$217.80' },
      { label: 'Customer PO', oldValue: 'PO-100', newValue: 'PO-101' },
      { label: 'NetSuite Synced', oldValue: 'No', newValue: 'Yes' },
    ]
  );
});

test('computeInvoiceDiff detects line item additions, updates, and removals', () => {
  const before = {
    items: [
      { itemId: '101', service: 'Courier Run', qty: 10, rate: 15 },
      { itemId: '102', service: 'Satchel Pickup', qty: 2, rate: 12 },
    ],
  };
  const after = {
    items: [
      { itemId: '101', service: 'Courier Run', qty: 12, rate: 16.5 },
      { itemId: '103', service: 'Express Parcel', qty: 1, rate: 25 },
    ],
  };

  const diffs = computeInvoiceDiff(before, after);
  assert.equal(diffs.length, 3);
  assert.ok(diffs.some((d) => d.label === 'Line Updated: Courier Run'));
  assert.ok(diffs.some((d) => d.label === 'Line Added: Express Parcel'));
  assert.ok(diffs.some((d) => d.label === 'Line Removed: Satchel Pickup'));
});

test('computeInvoiceDiff returns empty array for identical snapshots', () => {
  const snap = {
    invoiceStatus: 'Open',
    invoiceTotal: '100.00',
    items: [{ itemId: '101', service: 'Courier Run', qty: 1, rate: 100 }],
  };
  const diffs = computeInvoiceDiff(snap, { ...snap });
  assert.equal(diffs.length, 0);
});
