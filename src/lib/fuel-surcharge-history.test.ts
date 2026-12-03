import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deriveFuelSurchargeMode,
  extractMonthKeyFromDate,
  formatMonthKeyToLabel,
  parseMonthLabelToKey,
  resolveCustomerFuelSurchargeTimeline,
  type CustomerFuelSurchargeHistoryEntry,
  type FuelSurchargeRateRecord,
} from './fuel-surcharge-history';

test('parseMonthLabelToKey and formatMonthKeyToLabel', () => {
  assert.equal(parseMonthLabelToKey('October 2026'), '2026-10');
  assert.equal(parseMonthLabelToKey('Sep 2026'), '2026-09');
  assert.equal(parseMonthLabelToKey('2026-08-15'), '2026-08');
  assert.equal(formatMonthKeyToLabel('2026-10'), 'October 2026');
  assert.equal(formatMonthKeyToLabel('2026-01'), 'January 2026');
});

test('extractMonthKeyFromDate handles ISO and AU dates', () => {
  assert.equal(extractMonthKeyFromDate('2026-11-18T12:00:00Z'), '2026-11');
  assert.equal(extractMonthKeyFromDate('15/09/2026'), '2026-09');
  assert.equal(extractMonthKeyFromDate(''), null);
});

test('deriveFuelSurchargeMode classifies standard, custom, and exempt', () => {
  assert.deepEqual(deriveFuelSurchargeMode('Yes', ''), {
    mode: 'mailplus_standard',
    customRate: null,
  });
  assert.deepEqual(deriveFuelSurchargeMode(undefined, null), {
    mode: 'mailplus_standard',
    customRate: null,
  });
  assert.deepEqual(deriveFuelSurchargeMode('Yes', '19.5%'), {
    mode: 'custom',
    customRate: 19.5,
  });
  assert.deepEqual(deriveFuelSurchargeMode('No', '25'), {
    mode: 'exempt',
    customRate: 0,
  });
  assert.deepEqual(deriveFuelSurchargeMode('Yes', 0), {
    mode: 'exempt',
    customRate: 0,
  });
  assert.deepEqual(deriveFuelSurchargeMode('Yes', 28.6, false), {
    mode: 'mailplus_standard',
    customRate: null,
  });
  assert.deepEqual(deriveFuelSurchargeMode('Yes', 28.6, true), {
    mode: 'custom',
    customRate: 28.6,
  });
});

test('resolveCustomerFuelSurchargeTimeline resolves website rates and mode transitions', () => {
  const surchargeRates: Record<string, FuelSurchargeRateRecord> = {
    '2026-08': {
      monthKey: '2026-08',
      monthLabel: 'August 2026',
      rate: 27.4,
      sourceUrl: 'https://mailplus.com.au/surcharges',
      source: 'website_scrape',
      fetchedAt: '2026-08-01T00:00:00Z',
      updatedAt: '2026-08-01T00:00:00Z',
    },
    '2026-09': {
      monthKey: '2026-09',
      monthLabel: 'September 2026',
      rate: 28.6,
      sourceUrl: 'https://mailplus.com.au/surcharges',
      source: 'website_scrape',
      fetchedAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
    '2026-10': {
      monthKey: '2026-10',
      monthLabel: 'October 2026',
      rate: 32.8,
      sourceUrl: 'https://mailplus.com.au/surcharges',
      source: 'website_scrape',
      fetchedAt: '2026-10-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
    },
  };

  const historyEntries: CustomerFuelSurchargeHistoryEntry[] = [
    {
      id: 'h1',
      companyId: 'comp-1',
      effectiveFrom: '2026-08-01',
      monthKey: '2026-08',
      mode: 'mailplus_standard',
      customRate: null,
      source: 'company_initial',
      updatedAt: '2026-08-01T00:00:00Z',
    },
    {
      id: 'h2',
      companyId: 'comp-1',
      effectiveFrom: '2026-09-10',
      monthKey: '2026-09',
      mode: 'custom',
      customRate: 20.0,
      source: 'accounts_enquiry',
      reason: 'Retention concession',
      updatedAt: '2026-09-10T00:00:00Z',
    },
    {
      id: 'h3',
      companyId: 'comp-1',
      effectiveFrom: '2026-10-01',
      monthKey: '2026-10',
      mode: 'mailplus_standard',
      customRate: null,
      source: 'profile_edit',
      updatedAt: '2026-10-01T00:00:00Z',
    },
  ];

  const timeline = resolveCustomerFuelSurchargeTimeline({
    historyEntries,
    surchargeRates,
    currentMonthKey: '2026-10',
  });

  assert.equal(timeline.length, 3);
  // Newest first
  assert.deepEqual(
    timeline.map(r => ({
      monthKey: r.monthKey,
      mode: r.mode,
      rate: r.rate,
      rateSource: r.rateSource,
    })),
    [
      {
        monthKey: '2026-10',
        mode: 'mailplus_standard',
        rate: 32.8,
        rateSource: 'mailplus_website',
      },
      {
        monthKey: '2026-09',
        mode: 'custom',
        rate: 20.0,
        rateSource: 'custom_override',
      },
      {
        monthKey: '2026-08',
        mode: 'mailplus_standard',
        rate: 27.4,
        rateSource: 'mailplus_website',
      },
    ]
  );
});
