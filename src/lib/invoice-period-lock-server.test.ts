import test from 'node:test';
import assert from 'node:assert/strict';
import { getSydneyDateInfo } from './invoice-period-lock-server';
import {
  isHistoricalLockedBillingMonth,
  isHistoricalLockedInvoice,
} from './customer-invoicing-utils';

test('getSydneyDateInfo computes previousYearMonth accurately across year boundary', () => {
  const dec10 = new Date('2026-12-10T02:00:00Z'); // Dec 10 in Sydney
  const info = getSydneyDateInfo(dec10);
  assert.equal(info.currentYearMonth, '2026-12');
  assert.equal(info.previousYearMonth, '2026-11');
  assert.equal(info.day, 10);

  const jan5 = new Date('2027-01-05T02:00:00Z');
  const janInfo = getSydneyDateInfo(jan5);
  assert.equal(janInfo.currentYearMonth, '2027-01');
  assert.equal(janInfo.previousYearMonth, '2026-12');
});

test('isHistoricalLockedBillingMonth respects dynamic lockedUpToMonth and unlockedOverrides', () => {
  assert.equal(isHistoricalLockedBillingMonth('2026-11', '2026-11'), true);
  assert.equal(isHistoricalLockedBillingMonth('2026-12', '2026-11'), false);
  assert.equal(isHistoricalLockedBillingMonth('2026-11', '2026-11', ['2026-11']), false);
});

test('isHistoricalLockedInvoice locks invoices flagged with isPeriodLocked unless overridden', () => {
  const novInv = { invoiceDate: '2026-11-30', isPeriodLocked: true };
  assert.equal(isHistoricalLockedInvoice(novInv), true);
  assert.equal(isHistoricalLockedInvoice(novInv, null, '2026-11', ['2026-11']), false);
});
