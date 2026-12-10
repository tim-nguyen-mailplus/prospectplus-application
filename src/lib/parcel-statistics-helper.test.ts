import { describe, it, expect } from 'vitest';
import {
  aggregateParcelStatistics,
  classifyWeightBand,
  normalizeAustralianState,
  resolvePeriodRange,
  type RawParcelInput,
} from './parcel-statistics-helper';

describe('parcel-statistics-helper', () => {
  it('resolves monthly period range by default', () => {
    const fixedNow = new Date('2026-12-10T09:00:00.000Z');
    const res = resolvePeriodRange('monthly', undefined, undefined, undefined, fixedNow);
    expect(res.periodLabel).toBe('Dec 2026');
    expect(res.startDateIso).toBe('2026-12-01T00:00:00.000Z');
    expect(res.endDateIso).toBe('2026-12-31T23:59:59.999Z');
  });

  it('resolves weekly, quarterly, yearly, and custom ranges', () => {
    const fixedNow = new Date('2026-12-10T09:00:00.000Z'); // Thursday
    const weekly = resolvePeriodRange('weekly', undefined, undefined, undefined, fixedNow);
    expect(weekly.periodLabel).toBe('Week of 2026-12-07');

    const quarterly = resolvePeriodRange('quarterly', '2026-Q2', undefined, undefined, fixedNow);
    expect(quarterly.periodLabel).toBe('Q2 2026');
    expect(quarterly.startDateIso).toBe('2026-04-01T00:00:00.000Z');
    expect(quarterly.endDateIso).toBe('2026-06-30T23:59:59.999Z');

    const yearly = resolvePeriodRange('yearly', '2025', undefined, undefined, fixedNow);
    expect(yearly.periodLabel).toBe('Year 2025');
    expect(yearly.startDateIso).toBe('2025-01-01T00:00:00.000Z');
    expect(yearly.endDateIso).toBe('2025-12-31T23:59:59.999Z');

    const custom = resolvePeriodRange('custom', undefined, '2026-01-05', '2026-01-20', fixedNow);
    expect(custom.periodLabel).toBe('2026-01-05 to 2026-01-20');
  });

  it('normalizes state names and infers state from Australian postcodes', () => {
    expect(normalizeAustralianState('Queensland', null)).toBe('QLD');
    expect(normalizeAustralianState(null, '3000')).toBe('VIC');
    expect(normalizeAustralianState(null, '2601')).toBe('ACT');
    expect(normalizeAustralianState(null, '6000')).toBe('WA');
    expect(normalizeAustralianState(null, '0800')).toBe('NT');
  });

  it('buckets parcel weights into expected bands', () => {
    expect(classifyWeightBand(0.4)).toBe('≤500g');
    expect(classifyWeightBand(1)).toBe('1kg');
    expect(classifyWeightBand(2.5)).toBe('3kg');
    expect(classifyWeightBand(5)).toBe('5kg');
    expect(classifyWeightBand(9.5)).toBe('10kg');
    expect(classifyWeightBand(22)).toBe('20kg+');
  });

  it('aggregates Top N combined and individual customer wrapped stats', () => {
    const sampleParcels: RawParcelInput[] = [
      {
        customerKey: 'c1',
        customerName: 'Trax Distribution',
        industry: 'Other Services',
        franchiseeName: 'Melbourne CBD',
        originState: 'VIC',
        destinationSuburb: 'Brisbane',
        destinationState: 'QLD',
        destinationPostcode: '4000',
        eventDateIso: '2026-12-07T10:00:00.000Z', // Monday
        weightKg: 5,
      },
      {
        customerKey: 'c1',
        customerName: 'Trax Distribution',
        industry: 'Other Services',
        franchiseeName: 'Melbourne CBD',
        originState: 'VIC',
        destinationSuburb: 'Sydney',
        destinationState: 'NSW',
        destinationPostcode: '2000',
        eventDateIso: '2026-12-07T12:00:00.000Z', // Monday
        weightKg: 5,
      },
      {
        customerKey: 'c2',
        customerName: 'Goldelucks',
        industry: 'Food & Beverage',
        franchiseeName: 'Croydon',
        originState: 'VIC',
        destinationSuburb: 'Melbourne',
        destinationState: 'VIC',
        destinationPostcode: '3000',
        eventDateIso: '2026-12-08T10:00:00.000Z', // Tuesday
        weightKg: 1,
      },
    ];

    const { summaryAll, customers, topSharePct } = aggregateParcelStatistics(
      sampleParcels,
      20,
      'monthly'
    );

    expect(topSharePct).toBe(100);
    expect(summaryAll?.totalParcels).toBe(3);
    expect(summaryAll?.interstatePct).toBeCloseTo(66.67, 1);
    expect(customers).toHaveLength(2);
    expect(customers[0].name).toBe('Trax Distribution');
    expect(customers[0].rank).toBe(1);
    expect(customers[0].mostCommonWeightBand).toBe('5kg');
    expect(customers[0].interstatePct).toBe(100);
    expect(customers[0].peakDay).toBe('Monday');
  });
});
