import type { Address } from '@/lib/types';

export interface AustralianTimezoneInfo {
  zone: string;
  label: string;
  state: string;
}

export const AUSTRALIAN_TIMEZONES: Array<{ value: string; label: string; shortLabel: string }> = [
  { value: 'Australia/Sydney', label: 'Sydney / NSW, VIC, TAS, ACT (AEST/AEDT)', shortLabel: 'Sydney / NSW' },
  { value: 'Australia/Brisbane', label: 'Brisbane / QLD (AEST - No DST)', shortLabel: 'Brisbane / QLD' },
  { value: 'Australia/Adelaide', label: 'Adelaide / SA (ACST/ACDT)', shortLabel: 'Adelaide / SA' },
  { value: 'Australia/Darwin', label: 'Darwin / NT (ACST - No DST)', shortLabel: 'Darwin / NT' },
  { value: 'Australia/Perth', label: 'Perth / WA (AWST - No DST)', shortLabel: 'Perth / WA' },
];

export const VALID_AUSTRALIAN_TIMEZONES = new Set<string>([
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Canberra',
  'Australia/Hobart',
  'Australia/Brisbane',
  'Australia/Adelaide',
  'Australia/Darwin',
  'Australia/Perth',
  'Australia/Lord_Howe',
]);

export const IANA_TO_MS_GRAPH: Record<string, string> = {
  'Australia/Sydney': 'AUS Eastern Standard Time',
  'Australia/Melbourne': 'AUS Eastern Standard Time',
  'Australia/Canberra': 'AUS Eastern Standard Time',
  'Australia/Brisbane': 'E. Australia Standard Time',
  'Australia/Adelaide': 'Cen. Australia Standard Time',
  'Australia/Darwin': 'AUS Central Standard Time',
  'Australia/Perth': 'W. Australia Standard Time',
  'Australia/Hobart': 'Tasmania Standard Time',
  'Australia/Lord_Howe': 'Lord Howe Standard Time',
};

export function isValidAustralianTimezone(tz?: string | null): tz is string {
  return Boolean(tz && VALID_AUSTRALIAN_TIMEZONES.has(tz));
}

function getTimezoneFromPostcode(rawZip?: string | null): AustralianTimezoneInfo | null {
  if (!rawZip) return null;
  const match = rawZip.trim().match(/\b(\d{4})\b/);
  if (!match) return null;
  const code = parseInt(match[1], 10);

  // Special Australian postcode exceptions
  if (code === 2880) return { zone: 'Australia/Adelaide', label: 'Broken Hill, NSW', state: 'NSW' };
  if (code === 2898) return { zone: 'Australia/Lord_Howe', label: 'Lord Howe Island, NSW', state: 'NSW' };

  if ((code >= 800 && code <= 999)) return { zone: 'Australia/Darwin', label: 'Darwin, NT', state: 'NT' };
  if ((code >= 200 && code <= 299) || (code >= 2600 && code <= 2618) || (code >= 2900 && code <= 2920)) {
    return { zone: 'Australia/Canberra', label: 'Canberra, ACT', state: 'ACT' };
  }
  if ((code >= 1000 && code <= 2599) || (code >= 2619 && code <= 2899) || (code >= 2921 && code <= 2999)) {
    return { zone: 'Australia/Sydney', label: 'Sydney, NSW', state: 'NSW' };
  }
  if ((code >= 3000 && code <= 3999) || (code >= 8000 && code <= 8999)) {
    return { zone: 'Australia/Melbourne', label: 'Melbourne, VIC', state: 'VIC' };
  }
  if ((code >= 4000 && code <= 4999) || (code >= 9000 && code <= 9999)) {
    return { zone: 'Australia/Brisbane', label: 'Brisbane, QLD', state: 'QLD' };
  }
  if (code >= 5000 && code <= 5999) {
    return { zone: 'Australia/Adelaide', label: 'Adelaide, SA', state: 'SA' };
  }
  if (code >= 6000 && code <= 6999) {
    return { zone: 'Australia/Perth', label: 'Perth, WA', state: 'WA' };
  }
  if (code >= 7000 && code <= 7999) {
    return { zone: 'Australia/Hobart', label: 'Hobart, TAS', state: 'TAS' };
  }
  return null;
}

/**
 * Resolves an Australian IANA timezone from a structured Address or raw address string + optional state.
 * Priority: postcode exceptions (Broken Hill / Lord Howe) -> explicit state -> postcode range -> address text -> Sydney default.
 */
export function getAustralianTimezoneFromAddress(
  address?: Partial<Address> | string | null,
  state?: string | null
): AustralianTimezoneInfo {
  const zipStr = typeof address === 'object' && address !== null ? address.zip : undefined;
  const stateStr = (state ?? (typeof address === 'object' && address !== null ? address.state : undefined))?.trim();

  // Check postcode exceptions first (e.g. Broken Hill 2880 in NSW uses Adelaide time)
  const postcodeMatch = getTimezoneFromPostcode(zipStr);
  if (zipStr && (zipStr.trim() === '2880' || zipStr.trim() === '2898') && postcodeMatch) {
    return postcodeMatch;
  }

  if (stateStr) {
    const stateUpper = stateStr.toUpperCase();
    if (stateUpper === 'WA' || stateUpper === 'WESTERN AUSTRALIA') return { zone: 'Australia/Perth', label: 'Perth, WA', state: 'WA' };
    if (stateUpper === 'SA' || stateUpper === 'SOUTH AUSTRALIA') return { zone: 'Australia/Adelaide', label: 'Adelaide, SA', state: 'SA' };
    if (stateUpper === 'NT' || stateUpper === 'NORTHERN TERRITORY') return { zone: 'Australia/Darwin', label: 'Darwin, NT', state: 'NT' };
    if (stateUpper === 'QLD' || stateUpper === 'QUEENSLAND') return { zone: 'Australia/Brisbane', label: 'Brisbane, QLD', state: 'QLD' };
    if (stateUpper === 'TAS' || stateUpper === 'TASMANIA') return { zone: 'Australia/Hobart', label: 'Hobart, TAS', state: 'TAS' };
    if (stateUpper === 'VIC' || stateUpper === 'VICTORIA') return { zone: 'Australia/Melbourne', label: 'Melbourne, VIC', state: 'VIC' };
    if (stateUpper === 'ACT' || stateUpper === 'AUSTRALIAN CAPITAL TERRITORY') return { zone: 'Australia/Canberra', label: 'Canberra, ACT', state: 'ACT' };
    if (stateUpper === 'NSW' || stateUpper === 'NEW SOUTH WALES') return { zone: 'Australia/Sydney', label: 'Sydney, NSW', state: 'NSW' };
  }

  if (postcodeMatch) {
    return postcodeMatch;
  }

  const rawText =
    typeof address === 'string'
      ? address
      : address
      ? [address.street, address.city, address.state, address.zip].filter(Boolean).join(' ')
      : '';

  if (rawText) {
    // Check 4-digit postcode inside raw address string
    const rawPostcodeMatch = getTimezoneFromPostcode(rawText);
    if (rawPostcodeMatch) return rawPostcodeMatch;

    const addr = rawText.toUpperCase();
    const hasWord = (word: string) => new RegExp(`\\b${word}\\b`).test(addr);

    if (hasWord('WA') || addr.includes('WESTERN AUSTRALIA') || addr.includes('PERTH')) {
      return { zone: 'Australia/Perth', label: 'Perth, WA', state: 'WA' };
    }
    if (hasWord('SA') || addr.includes('SOUTH AUSTRALIA') || addr.includes('ADELAIDE')) {
      return { zone: 'Australia/Adelaide', label: 'Adelaide, SA', state: 'SA' };
    }
    if (hasWord('NT') || addr.includes('NORTHERN TERRITORY') || addr.includes('DARWIN')) {
      return { zone: 'Australia/Darwin', label: 'Darwin, NT', state: 'NT' };
    }
    if (hasWord('QLD') || addr.includes('QUEENSLAND') || addr.includes('BRISBANE')) {
      return { zone: 'Australia/Brisbane', label: 'Brisbane, QLD', state: 'QLD' };
    }
    if (hasWord('TAS') || addr.includes('TASMANIA') || addr.includes('HOBART')) {
      return { zone: 'Australia/Hobart', label: 'Hobart, TAS', state: 'TAS' };
    }
    if (hasWord('VIC') || addr.includes('VICTORIA') || addr.includes('MELBOURNE')) {
      return { zone: 'Australia/Melbourne', label: 'Melbourne, VIC', state: 'VIC' };
    }
    if (hasWord('ACT') || addr.includes('CANBERRA')) {
      return { zone: 'Australia/Canberra', label: 'Canberra, ACT', state: 'ACT' };
    }
  }

  return { zone: 'Australia/Sydney', label: 'Sydney, NSW', state: 'NSW' };
}

/**
 * Returns a clean Australian timezone abbreviation (e.g. AEST, AEDT, ACST, ACDT, AWST)
 * even when Node ICU returns "GMT+10" / "GMT+11" for en-AU.
 */
export function getAustralianTzAbbreviation(dateInput: Date | string, timeZone: string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '';

  try {
    const parts = new Intl.DateTimeFormat('en-AU', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(d);
    const shortName = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (shortName && /^(AE|AC|AW|LH)[SD]T$/.test(shortName)) {
      return shortName;
    }

    const offsetParts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longOffset',
    }).formatToParts(d);
    const offsetStr = offsetParts.find((p) => p.type === 'timeZoneName')?.value || '';

    if (timeZone === 'Australia/Lord_Howe') {
      return offsetStr.includes('+11') ? 'LHDT' : 'LHST';
    }
    if (offsetStr.includes('+11:00') || offsetStr === 'GMT+11') return 'AEDT';
    if (offsetStr.includes('+10:30')) return 'ACDT';
    if (offsetStr.includes('+10:00') || offsetStr === 'GMT+10') return 'AEST';
    if (offsetStr.includes('+09:30') || offsetStr.includes('+9:30')) return 'ACST';
    if (offsetStr.includes('+08:00') || offsetStr === 'GMT+8') return 'AWST';

    return shortName || '';
  } catch {
    return '';
  }
}

/**
 * Formats a Date as local wall-clock ISO string without offset (`YYYY-MM-DDTHH:mm:ss`)
 * in the target IANA timezone, suitable for Microsoft Graph Event `dateTime`.
 */
export function formatWallClockInTimezone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}`;
}
