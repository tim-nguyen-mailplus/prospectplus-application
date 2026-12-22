import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMonthlyValue } from './mrr';
import { calculateServiceWorkingDays, isFortnightlyFrequency } from './australian-state-holidays';

test('calculateMonthlyValue treats rateType === "monthly" as flat monthly rate regardless of daily frequency', () => {
  const mrr = calculateMonthlyValue(
    {
      customerStatus: 'Won',
      services: [
        {
          name: 'Pick up and Delivery from PO',
          frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          rate: 500,
          rateType: 'monthly',
        },
      ],
    },
    true
  );
  assert.equal(mrr, 500);
});

test('calculateMonthlyValue preserves per_service daily calculation when rateType is omitted or per_service', () => {
  const mrrDefault = calculateMonthlyValue(
    {
      customerStatus: 'Won',
      services: [
        {
          name: 'Pick up and Delivery from PO',
          frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
          rate: 20,
        },
      ],
    },
    true
  );
  assert.equal(mrrDefault, Math.round(20 * 5 * 4.33 * 100) / 100);
});

test('calculateMonthlyValue handles Fortnightly and Fortnightly (Wed) correctly', () => {
  const mrrPlain = calculateMonthlyValue(
    {
      customerStatus: 'Won',
      services: [{ name: 'Mail Pickup', frequency: 'Fortnightly', rate: 50 }],
    },
    true
  );
  assert.equal(mrrPlain, Math.round(50 * 0.5 * 4.33 * 100) / 100);

  const mrrWithDay = calculateMonthlyValue(
    {
      customerStatus: 'Won',
      services: [{ name: 'Mail Pickup', frequency: 'Fortnightly (Wed)', rate: 50 }],
    },
    true
  );
  assert.equal(mrrWithDay, Math.round(50 * 0.5 * 4.33 * 100) / 100);
});

test('calculateServiceWorkingDays handles Fortnightly and Fortnightly (Wed)', () => {
  assert.equal(isFortnightlyFrequency('Fortnightly'), true);
  assert.equal(isFortnightlyFrequency('Fortnightly (Wed)'), true);
  assert.equal(isFortnightlyFrequency(['Mon', 'Wed', 'Fri']), false);

  const plainMonth = calculateServiceWorkingDays('01/11/2026', '30/11/2026', 'Fortnightly', 'NSW');
  assert.equal(plainMonth.billableDaysCount, 2);

  const plainHalf = calculateServiceWorkingDays('01/11/2026', '14/11/2026', 'Fortnightly', 'NSW');
  assert.equal(plainHalf.billableDaysCount, 1);

  // Nov 2026 has 4 Wednesdays (4, 11, 18, 25) -> every 2nd = 2
  const wedMonth = calculateServiceWorkingDays('01/11/2026', '30/11/2026', 'Fortnightly (Wed)', 'NSW');
  assert.equal(wedMonth.billableDaysCount, 2);
});

test('calculateMonthlyValue multiplies Adhoc services by 4.33', () => {
  const mrrString = calculateMonthlyValue(
    {
      customerStatus: 'Won',
      services: [{ name: 'MP Parcel Pickup', frequency: 'Adhoc', rate: 12 }],
    },
    true
  );
  assert.equal(mrrString, Math.round(12 * 4.33 * 100) / 100);

  const mrrArray = calculateMonthlyValue(
    {
      customerStatus: 'Won',
      services: [{ name: 'PMPO', frequency: ['Adhoc'], rate: 15 }],
    },
    true
  );
  assert.equal(mrrArray, Math.round(15 * 4.33 * 100) / 100);
});
