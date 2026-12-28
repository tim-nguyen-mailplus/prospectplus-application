import { describe, expect, it } from 'vitest';
import {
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
