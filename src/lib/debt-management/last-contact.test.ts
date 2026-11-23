import { describe, expect, it } from 'vitest';
import {
  compareLastContacted,
  evaluateLastContact,
  inferContactMethodFromOutcome,
  matchesLastContactFilter,
} from './last-contact';

describe('last-contact helpers', () => {
  const now = new Date('2026-11-24T12:00:00.000Z');

  describe('inferContactMethodFromOutcome', () => {
    it('maps email, call, note, and other outcomes accurately', () => {
      expect(inferContactMethodFromOutcome('Sent Email / SMS')).toBe('email');
      expect(inferContactMethodFromOutcome('Spoke - Payment Promised')).toBe('call');
      expect(inferContactMethodFromOutcome('Spoke - Payment Disputed')).toBe('call');
      expect(inferContactMethodFromOutcome('Spoke - Customer Hardship')).toBe('call');
      expect(inferContactMethodFromOutcome('Left Voicemail')).toBe('call');
      expect(inferContactMethodFromOutcome('No Answer')).toBe('call');
      expect(inferContactMethodFromOutcome('General Note')).toBe('note');
      expect(inferContactMethodFromOutcome('Escalated to CS')).toBe('other');
      expect(inferContactMethodFromOutcome('Fee Concession Applied')).toBe('other');
      expect(inferContactMethodFromOutcome(null)).toBe('other');
    });
  });

  describe('evaluateLastContact', () => {
    it('returns never when lastContactedAt is null, empty, or invalid', () => {
      expect(evaluateLastContact(null, now)).toMatchObject({
        status: 'never',
        daysSinceContact: null,
        label: 'Never contacted',
      });
      expect(evaluateLastContact('', now).status).toBe('never');
      expect(evaluateLastContact('not-a-date', now).status).toBe('never');
    });

    it('returns recent for same-day and < 7 days ago', () => {
      expect(evaluateLastContact('2026-11-24T08:00:00.000Z', now)).toMatchObject({
        status: 'recent',
        daysSinceContact: 0,
        label: 'Today',
      });
      expect(evaluateLastContact('2026-11-23T10:00:00.000Z', now)).toMatchObject({
        status: 'recent',
        daysSinceContact: 1,
        label: '1d ago',
      });
      expect(evaluateLastContact('2026-11-18T12:00:00.000Z', now)).toMatchObject({
        status: 'recent',
        daysSinceContact: 6,
        label: '6d ago',
      });
    });

    it('returns aging for 7 to 13 days ago', () => {
      expect(evaluateLastContact('2026-11-17T12:00:00.000Z', now)).toMatchObject({
        status: 'aging',
        daysSinceContact: 7,
        label: '7d ago',
      });
      expect(evaluateLastContact('2026-11-11T12:00:00.000Z', now)).toMatchObject({
        status: 'aging',
        daysSinceContact: 13,
        label: '13d ago',
      });
    });

    it('returns stale for 14+ days ago', () => {
      expect(evaluateLastContact('2026-11-10T12:00:00.000Z', now)).toMatchObject({
        status: 'stale',
        daysSinceContact: 14,
        label: '14d ago',
      });
    });
  });

  describe('matchesLastContactFilter', () => {
    const recent = '2026-11-22T12:00:00.000Z'; // 2d ago
    const aging = '2026-11-15T12:00:00.000Z'; // 9d ago
    const stale = '2026-11-01T12:00:00.000Z'; // 23d ago

    it('filters all, never, 7d_plus, 14d_plus, and recent_7d correctly', () => {
      expect(matchesLastContactFilter(null, 'all', now)).toBe(true);
      expect(matchesLastContactFilter(null, 'never', now)).toBe(true);
      expect(matchesLastContactFilter(recent, 'never', now)).toBe(false);

      expect(matchesLastContactFilter(null, '7d_plus', now)).toBe(true);
      expect(matchesLastContactFilter(aging, '7d_plus', now)).toBe(true);
      expect(matchesLastContactFilter(recent, '7d_plus', now)).toBe(false);

      expect(matchesLastContactFilter(null, '14d_plus', now)).toBe(true);
      expect(matchesLastContactFilter(aging, '14d_plus', now)).toBe(false);
      expect(matchesLastContactFilter(stale, '14d_plus', now)).toBe(true);

      expect(matchesLastContactFilter(null, 'recent_7d', now)).toBe(false);
      expect(matchesLastContactFilter(recent, 'recent_7d', now)).toBe(true);
      expect(matchesLastContactFilter(aging, 'recent_7d', now)).toBe(false);
    });
  });

  describe('compareLastContacted', () => {
    it('places uncontacted accounts before dated accounts in ascending order', () => {
      expect(compareLastContacted(null, '2026-11-20T00:00:00.000Z')).toBeLessThan(0);
      expect(compareLastContacted('2026-11-20T00:00:00.000Z', null)).toBeGreaterThan(0);
      expect(compareLastContacted(null, null)).toBe(0);
      expect(
        compareLastContacted('2026-11-19T00:00:00.000Z', '2026-11-20T00:00:00.000Z')
      ).toBeLessThan(0);
    });
  });
});
