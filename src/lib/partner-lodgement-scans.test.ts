import { describe, expect, it } from 'vitest';
import {
  calculateAverageSweepTime,
  calculateDailyPartnerSweeps,
  classifyPartnerLodgementPackage,
  hasExternalCarrierScan,
  normalizePartnerCourier,
  type PartnerLocationEntry,
} from './partner-lodgement-scans';

const PARTNER_LOCATIONS: Record<string, PartnerLocationEntry> = {
  '29293': { id: 'loc-1', name: 'Kennards - Maribyrnong' },
  '10412': { id: 'loc-2', name: 'Kennards - Moore Park' },
};

describe('normalizePartnerCourier', () => {
  it('recognizes StarTrack and TGE variants', () => {
    expect(normalizePartnerCourier('Star Track')).toBe('StarTrack');
    expect(normalizePartnerCourier('star_track')).toBe('StarTrack');
    expect(normalizePartnerCourier('StarTrack')).toBe('StarTrack');
    expect(normalizePartnerCourier('TGE')).toBe('TGE');
    expect(normalizePartnerCourier('Toll IPEC')).toBe('TGE');
    expect(normalizePartnerCourier('Team Global Express')).toBe('TGE');
    expect(normalizePartnerCourier('Australia Post')).toBe('Australia Post');
    expect(normalizePartnerCourier(undefined)).toBeNull();
  });
});

describe('hasExternalCarrierScan', () => {
  it('returns false when real_time_status is missing, Unknown, or Shipping information approved', () => {
    expect(hasExternalCarrierScan({ code: 'ABC1' })).toBe(false);
    expect(
      hasExternalCarrierScan({
        code: 'ABC2',
        real_time_status: { status: 'Unknown', updated_at: '2026-12-28T10:00:00Z' },
      })
    ).toBe(false);
    expect(
      hasExternalCarrierScan({
        code: 'ABC3',
        real_time_status: {
          status: 'Shipping information approved by Australia Post',
          updated_at: '2026-12-28T10:00:00Z',
        },
      })
    ).toBe(false);
  });

  it('returns true when external carrier scan status is present', () => {
    expect(
      hasExternalCarrierScan({
        code: 'ABC4',
        real_time_status: { status: 'In transit', updated_at: '2026-12-28T12:00:00Z' },
      })
    ).toBe(true);
    expect(
      hasExternalCarrierScan({
        code: 'ABC5',
        real_time_status: { status: 'Delivered', delivered: true, updated_at: '2026-12-28T15:00:00Z' },
      })
    ).toBe(true);
    expect(
      hasExternalCarrierScan({
        code: 'ABC6',
        real_time_status: { status: 'Unknown', updated_at: '2026-12-28T10:00:00Z' },
        ghost_parcel: { is_ghost: true, marked_at: '2026-12-29T08:40:00Z' },
      })
    ).toBe(true);
    expect(
      hasExternalCarrierScan({
        code: 'ABC7',
        real_time_status: { status: 'Picked up', manual: true, updated_at: '2026-12-29T08:40:00Z' },
      })
    ).toBe(true);
  });
});

describe('classifyPartnerLodgementPackage', () => {
  it('matches StarTrack package lodged at a partner location with missing external scan', () => {
    const result = classifyPartnerLodgementPackage(
      {
        code: '2QQZ50331621FPP00001',
        real_time_status: { status: 'Unknown', updated_at: '2026-12-28T19:02:02Z' },
        scans: [
          {
            id: 1,
            scan_type: 'Futile',
            courier: 'Star Track',
            depot_id: '29293',
            updated_at: '2026-12-28T07:07:01Z',
          },
        ],
      },
      PARTNER_LOCATIONS
    );

    expect(result.isPartnerLodged).toBe(true);
    expect(result.isTgeOrStarTrack).toBe(true);
    expect(result.isFutile).toBe(true);
    expect(result.courier).toBe('StarTrack');
    expect(result.partnerLocationId).toBe('29293');
    expect(result.partnerLocationName).toBe('Kennards - Maribyrnong');
    expect(result.hasExternalScan).toBe(false);
  });

  it('prefers explicit Lodgement scan at a partner location when multiple scans exist', () => {
    const result = classifyPartnerLodgementPackage(
      {
        code: 'TGE123456',
        real_time_status: { status: 'Picked up', updated_at: '2026-12-28T14:00:00Z' },
        scans: [
          {
            id: 2,
            scan_type: 'Transit',
            courier: 'TGE',
            depot_id: '99999',
            updated_at: '2026-12-28T12:00:00Z',
          },
          {
            id: 1,
            scan_type: 'Lodgement',
            courier: 'TGE',
            depot_id: '10412',
            updated_at: '2026-12-28T08:00:00Z',
          },
        ],
      },
      PARTNER_LOCATIONS
    );

    expect(result.isPartnerLodged).toBe(true);
    expect(result.courier).toBe('TGE');
    expect(result.partnerLocationName).toBe('Kennards - Moore Park');
    expect(result.hasExternalScan).toBe(true);
  });

  it('includes packages with a depot_id even when not in partner_locations, and excludes packages with no depot_id', () => {
    const unmapped = classifyPartnerLodgementPackage(
      {
        code: 'UNMAPPED1',
        scans: [
          {
            id: 1,
            scan_type: 'Lodgement',
            courier: 'Star Track',
            depot_id: '88888',
            updated_at: '2026-12-28T08:00:00Z',
          },
        ],
      },
      PARTNER_LOCATIONS
    );

    expect(unmapped.isPartnerLodged).toBe(true);
    expect(unmapped.hasMatchedPartnerLocation).toBe(false);
    expect(unmapped.partnerLocationName).toBe('Unmapped Depot (88888)');

    const noDepot = classifyPartnerLodgementPackage(
      {
        code: 'NODEPOT1',
        scans: [
          {
            id: 1,
            scan_type: 'Pickup',
            courier: 'Star Track',
            updated_at: '2026-12-28T08:00:00Z',
          },
        ],
      },
      PARTNER_LOCATIONS
    );

    expect(noDepot.isPartnerLodged).toBe(false);
  });
});

describe('calculateDailyPartnerSweeps', () => {
  it('infers sweep time from same-day external scan and flags Late Lodgement', () => {
    const items = [
      {
        pkg: {
          code: 'ON_TIME_1',
          real_time_status: {
            status: 'Delivered',
            delivered: true,
            first_external_scan_at: '2026-12-28T04:30:00.000Z', // 15:30 AEDT
            updated_at: '2026-12-29T02:00:00.000Z',
          },
          scans: [
            {
              scan_type: 'Lodgement',
              courier: 'star_track',
              depot_id: '29293',
              updated_at: '2026-12-28T01:00:00.000Z', // 12:00 AEDT
            },
          ],
        },
      },
      {
        pkg: {
          code: 'LATE_1',
          real_time_status: { status: 'Unknown' },
          scans: [
            {
              scan_type: 'Lodgement',
              courier: 'star_track',
              depot_id: '29293',
              updated_at: '2026-12-28T05:15:00.000Z', // 16:15 AEDT (+45m after 15:30 sweep)
            },
          ],
        },
      },
    ].map((x) => ({
      ...x,
      classification: classifyPartnerLodgementPackage(x.pkg, PARTNER_LOCATIONS),
    }));

    const { dailySummariesByKey, itemEvaluationsByCode } = calculateDailyPartnerSweeps(
      items,
      new Date('2026-12-29T00:00:00.000Z')
    );

    const summary = dailySummariesByKey.get('29293|2026-12-28');
    expect(summary?.sweepTimeSource).toBe('same_day_external_scan');
    expect(summary?.isMissedSweep).toBe(false);
    expect(summary?.lateLodgementCount).toBe(1);

    expect(itemEvaluationsByCode.get('ON_TIME_1')?.isLateLodgement).toBe(false);
    expect(itemEvaluationsByCode.get('LATE_1')?.isLateLodgement).toBe(true);
    expect(itemEvaluationsByCode.get('LATE_1')?.minutesAfterSweep).toBe(45);
  });

  it('flags past location-day with zero external scans as Missed Sweep', () => {
    const items = [
      {
        pkg: {
          code: 'MISSED_1',
          real_time_status: { status: 'Unknown' },
          scans: [
            {
              scan_type: 'Lodgement',
              courier: 'toll',
              depot_id: '10412',
              updated_at: '2026-12-27T02:00:00.000Z',
            },
          ],
        },
      },
    ].map((x) => ({
      ...x,
      classification: classifyPartnerLodgementPackage(x.pkg, PARTNER_LOCATIONS),
    }));

    const { dailySummariesByKey, itemEvaluationsByCode } = calculateDailyPartnerSweeps(
      items,
      new Date('2026-12-29T00:00:00.000Z')
    );

    const summary = dailySummariesByKey.get('10412|2026-12-27');
    expect(summary?.isMissedSweep).toBe(true);
    expect(summary?.sweepStatus).toBe('missed');
    expect(itemEvaluationsByCode.get('MISSED_1')?.isMissedSweepDay).toBe(true);
  });
});

describe('calculateAverageSweepTime', () => {
  it('computes mean time-of-day in Australia/Sydney across swept days', () => {
    const result = calculateAverageSweepTime([
      {
        partnerLocationId: '29293',
        partnerLocationName: 'Test',
        dayKey: '2026-12-27',
        sweepTime: '2026-12-27T04:00:00.000Z', // 15:00 AEDT
        sweepTimeSource: 'same_day_external_scan',
        sweepStatus: 'swept',
        isMissedSweep: false,
        totalLodged: 5,
        externallyScannedCount: 5,
        lateLodgementCount: 0,
      },
      {
        partnerLocationId: '29293',
        partnerLocationName: 'Test',
        dayKey: '2026-12-28',
        sweepTime: '2026-12-28T05:00:00.000Z', // 16:00 AEDT
        sweepTimeSource: 'same_day_external_scan',
        sweepStatus: 'swept',
        isMissedSweep: false,
        totalLodged: 5,
        externallyScannedCount: 5,
        lateLodgementCount: 0,
      },
    ]);

    expect(result.avgTimeLabel).toBe('03:30 pm');
    expect(result.sweptDaysCount).toBe(2);
    expect(result.earliestTimeLabel).toBe('03:00 pm');
    expect(result.latestTimeLabel).toBe('04:00 pm');
  });
});
