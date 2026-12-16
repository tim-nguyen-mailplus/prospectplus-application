import { describe, expect, it, vi } from 'vitest';
import { normalizeToE164AU } from '@/lib/phone-utils';

vi.mock('@/lib/firebase-admin', () => ({ adminApp: {} }));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({}),
}));

import { matchIntentWithinWindow } from '@/services/telephony/eight-by-eight-sync';

describe('normalizeToE164AU', () => {
  it('normalizes Australian mobile numbers to +614...', () => {
    expect(normalizeToE164AU('0412 345 678')).toBe('+61412345678');
    expect(normalizeToE164AU('+61 412 345 678')).toBe('+61412345678');
    expect(normalizeToE164AU('61412345678')).toBe('+61412345678');
  });

  it('normalizes Australian landline numbers to +61[2378]...', () => {
    expect(normalizeToE164AU('(02) 9123 4567')).toBe('+61291234567');
    expect(normalizeToE164AU('03 8000 1234')).toBe('+61380001234');
  });

  it('returns empty string for blank input', () => {
    expect(normalizeToE164AU('')).toBe('');
    expect(normalizeToE164AU(null)).toBe('');
  });
});

describe('matchIntentWithinWindow', () => {
  it('matches an intent with matching E.164 phone within +/-90s', () => {
    const intents = [
      { id: 'intent-old', customerPhone: '+61412345678', clickedAt: '2026-12-17T08:00:00.000Z' },
      { id: 'intent-hit', customerPhone: '+61412345678', clickedAt: '2026-12-17T08:10:00.000Z' },
    ];
    const matched = matchIntentWithinWindow(intents, '0412 345 678', '2026-12-17T08:10:45.000Z');
    expect(matched).toBe('intent-hit');
  });

  it('does not match an intent outside the 90s window', () => {
    const intents = [
      { id: 'intent-stale', customerPhone: '+61412345678', clickedAt: '2026-12-17T08:00:00.000Z' },
    ];
    const matched = matchIntentWithinWindow(intents, '+61412345678', '2026-12-17T08:05:00.000Z');
    expect(matched).toBeNull();
  });
});
