import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getAustralianTimezoneFromAddress,
  getAustralianTzAbbreviation,
  formatWallClockInTimezone,
  isValidAustralianTimezone,
} from './australian-timezones';

test('getAustralianTimezoneFromAddress maps Australian states correctly', () => {
  assert.equal(getAustralianTimezoneFromAddress({ state: 'NSW' }).zone, 'Australia/Sydney');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'QLD' }).zone, 'Australia/Brisbane');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'VIC' }).zone, 'Australia/Melbourne');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'SA' }).zone, 'Australia/Adelaide');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'NT' }).zone, 'Australia/Darwin');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'WA' }).zone, 'Australia/Perth');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'TAS' }).zone, 'Australia/Hobart');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'ACT' }).zone, 'Australia/Canberra');
});

test('getAustralianTimezoneFromAddress resolves website leads with postcode only (no state)', () => {
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Sydney', zip: '2000' }).zone, 'Australia/Sydney');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Brisbane', zip: '4000' }).zone, 'Australia/Brisbane');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Melbourne', zip: '3000' }).zone, 'Australia/Melbourne');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Adelaide', zip: '5000' }).zone, 'Australia/Adelaide');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Perth', zip: '6000' }).zone, 'Australia/Perth');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Hobart', zip: '7000' }).zone, 'Australia/Hobart');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Darwin', zip: '0800' }).zone, 'Australia/Darwin');
  assert.equal(getAustralianTimezoneFromAddress({ city: 'Canberra', zip: '2601' }).zone, 'Australia/Canberra');
});

test('getAustralianTimezoneFromAddress handles Broken Hill (2880) and Lord Howe Island (2898)', () => {
  assert.equal(getAustralianTimezoneFromAddress({ state: 'NSW', zip: '2880' }).zone, 'Australia/Adelaide');
  assert.equal(getAustralianTimezoneFromAddress({ state: 'NSW', zip: '2898' }).zone, 'Australia/Lord_Howe');
});

test('getAustralianTzAbbreviation distinguishes DST vs non-DST between QLD and NSW', () => {
  // 2026-11-18T00:00:00Z -> 10:00 AM QLD (AEST) and 11:00 AM NSW (AEDT)
  const summerUtc = new Date('2026-11-18T00:00:00.000Z');
  assert.equal(getAustralianTzAbbreviation(summerUtc, 'Australia/Brisbane'), 'AEST');
  assert.equal(getAustralianTzAbbreviation(summerUtc, 'Australia/Sydney'), 'AEDT');
  assert.equal(getAustralianTzAbbreviation(summerUtc, 'Australia/Adelaide'), 'ACDT');
  assert.equal(getAustralianTzAbbreviation(summerUtc, 'Australia/Darwin'), 'ACST');
  assert.equal(getAustralianTzAbbreviation(summerUtc, 'Australia/Perth'), 'AWST');

  // 2026-07-15T00:00:00Z -> Winter (no DST anywhere)
  const winterUtc = new Date('2026-07-15T00:00:00.000Z');
  assert.equal(getAustralianTzAbbreviation(winterUtc, 'Australia/Brisbane'), 'AEST');
  assert.equal(getAustralianTzAbbreviation(winterUtc, 'Australia/Sydney'), 'AEST');
  assert.equal(getAustralianTzAbbreviation(winterUtc, 'Australia/Adelaide'), 'ACST');
});

test('formatWallClockInTimezone formats exact wall-clock time for Microsoft Graph', () => {
  const summerUtc = new Date('2026-11-18T00:00:00.000Z');
  assert.equal(formatWallClockInTimezone(summerUtc, 'Australia/Brisbane'), '2026-11-18T10:00:00');
  assert.equal(formatWallClockInTimezone(summerUtc, 'Australia/Sydney'), '2026-11-18T11:00:00');
  assert.equal(formatWallClockInTimezone(summerUtc, 'Australia/Perth'), '2026-11-18T08:00:00');
});

test('isValidAustralianTimezone validates allowed zones', () => {
  assert.equal(isValidAustralianTimezone('Australia/Brisbane'), true);
  assert.equal(isValidAustralianTimezone('Australia/Sydney'), true);
  assert.equal(isValidAustralianTimezone('America/New_York'), false);
  assert.equal(isValidAustralianTimezone(''), false);
});
