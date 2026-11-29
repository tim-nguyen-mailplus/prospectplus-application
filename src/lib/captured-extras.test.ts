import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveBillingMonthSydney,
  resolveCapturedExtraPricing,
  groupCapturedExtrasForInvoice,
} from './captured-extras';
import type { CapturedExtra } from './types';

test('resolveCapturedExtraPricing enforces catalog fixed rate even when mobile app passes a different rate', () => {
  const result = resolveCapturedExtraPricing({
    itemId: '10912',
    qty: 2,
    rate: 12.0,
  });

  assert.equal(result.itemId, '10912');
  assert.equal(result.itemName, 'Extra Satchel / Heavy Bag');
  assert.equal(result.isFixedRate, true);
  assert.equal(result.rate, 5.0);
  assert.equal(result.amount, 10.0);
  assert.equal(result.rateOverriddenToFixed, true);
  assert.equal(result.passedRate, 12.0);
});

test('resolveCapturedExtraPricing uses catalog fixed rate when rate is omitted', () => {
  const result = resolveCapturedExtraPricing({
    itemName: 'Key Service Fee',
    qty: 1,
  });

  assert.equal(result.itemId, '10913');
  assert.equal(result.isFixedRate, true);
  assert.equal(result.rate, 25.0);
  assert.equal(result.amount, 25.0);
  assert.equal(result.rateOverriddenToFixed, false);
});

test('resolveCapturedExtraPricing uses passed rate for variable-rate extras', () => {
  const result = resolveCapturedExtraPricing({
    itemId: '10914',
    qty: 3,
    rate: 22.5,
  });

  assert.equal(result.itemId, '10914');
  assert.equal(result.isFixedRate, false);
  assert.equal(result.rate, 22.5);
  assert.equal(result.amount, 67.5);
  assert.equal(result.rateOverriddenToFixed, false);
});

test('deriveBillingMonthSydney derives YYYY-MM from serviceDate or override', () => {
  const fromServiceDate = deriveBillingMonthSydney('2026-11-28');
  assert.equal(fromServiceDate.serviceDate, '2026-11-28');
  assert.equal(fromServiceDate.billingMonth, '2026-11');

  const withOverride = deriveBillingMonthSydney('2026-11-28', '2026-12');
  assert.equal(withOverride.billingMonth, '2026-12');
});

test('groupCapturedExtrasForInvoice aggregates pending captures by item and enforced rate', () => {
  const captures: CapturedExtra[] = [
    {
      id: 'cap-1',
      companyId: 'comp-1',
      collectionName: 'companies',
      companyName: 'Acme',
      franchisee: 'Sydney CBD',
      billingMonth: '2026-11',
      serviceDate: '2026-11-05',
      itemId: '10912',
      itemCode: '10912',
      itemName: 'Extra Satchel / Heavy Bag',
      itemType: 'extra',
      isFixedRate: true,
      qty: 2,
      rate: 99, // even if stored stale, grouping re-enforces $5 fixed rate
      amount: 198,
      gstApplicable: 'Yes',
      notes: 'Rear dock',
      capturedBy: { operatorName: 'Sam' },
      status: 'pending',
      createdAt: '2026-11-05T00:00:00.000Z',
      updatedAt: '2026-11-05T00:00:00.000Z',
    },
    {
      id: 'cap-2',
      companyId: 'comp-1',
      collectionName: 'companies',
      companyName: 'Acme',
      franchisee: 'Sydney CBD',
      billingMonth: '2026-11',
      serviceDate: '2026-11-12',
      itemId: '10912',
      itemCode: '10912',
      itemName: 'Extra Satchel / Heavy Bag',
      itemType: 'extra',
      isFixedRate: true,
      qty: 1,
      rate: 5,
      amount: 5,
      gstApplicable: 'Yes',
      notes: 'Front desk',
      capturedBy: { operatorName: 'Alex' },
      status: 'pending',
      createdAt: '2026-11-12T00:00:00.000Z',
      updatedAt: '2026-11-12T00:00:00.000Z',
    },
    {
      id: 'cap-3',
      companyId: 'comp-1',
      collectionName: 'companies',
      companyName: 'Acme',
      franchisee: 'Sydney CBD',
      billingMonth: '2026-11',
      serviceDate: '2026-11-15',
      itemId: '10914',
      itemCode: '10914',
      itemName: 'Adhoc Courier Extra',
      itemType: 'extra',
      isFixedRate: false,
      qty: 1,
      rate: 30,
      amount: 30,
      gstApplicable: 'Yes',
      status: 'invoiced', // should be ignored
      createdAt: '2026-11-15T00:00:00.000Z',
      updatedAt: '2026-11-15T00:00:00.000Z',
    },
  ];

  const grouped = groupCapturedExtrasForInvoice(captures);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].itemId, '10912');
  assert.equal(grouped[0].qty, 3);
  assert.equal(grouped[0].rate, 5);
  assert.equal(grouped[0].amount, 15);
  assert.equal(grouped[0].isFixedRate, true);
  assert.deepEqual(grouped[0].capturedExtraIds, ['cap-1', 'cap-2']);
});
