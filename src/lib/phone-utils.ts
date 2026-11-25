/**
 * Australian Mobile Phone Utilities
 * 
 * Handles normalization, comparison, formatting, and masking for Australian mobile numbers.
 * Supports domestic format (04XXXXXXXX), international without plus (614XXXXXXXX), 
 * and international with plus (+614XXXXXXXX), including spaces, hyphens, and parentheses.
 */

/**
 * Normalizes an Australian mobile number to standard 10-digit domestic format (e.g., '0412345678').
 * Returns null if the string cannot be normalized into a valid 9-digit Australian mobile subscriber number.
 */
export function normalizeAustralianMobile(input: string | null | undefined): string | null {
  if (!input) return null;

  // Strip all non-numeric characters
  let digits = input.replace(/\D/g, '');

  // Handle accidental double prefix like +6104... (length 12)
  if (digits.startsWith('6104') && digits.length === 12) {
    digits = '614' + digits.slice(4);
  }

  // Handle 00614... (length 13 or 12)
  if (digits.startsWith('00614') && digits.length >= 13) {
    digits = '614' + digits.slice(5);
  }

  // If starts with 614 (11 digits): replace '61' with '0' -> '04XXXXXXXX'
  if (digits.startsWith('614') && digits.length === 11) {
    return '0' + digits.slice(2);
  }

  // If already starts with 04 (10 digits)
  if (digits.startsWith('04') && digits.length === 10) {
    return digits;
  }

  // If 9 digits starting with 4 (subscriber number without trunk prefix '0')
  if (digits.startsWith('4') && digits.length === 9) {
    return '0' + digits;
  }

  return null;
}

/**
 * Checks whether an input string represents a valid Australian mobile number.
 */
export function isValidAustralianMobile(input: string | null | undefined): boolean {
  return normalizeAustralianMobile(input) !== null;
}

/**
 * Compares two Australian mobile numbers across any representation (+61, 61, 04, spaces, dashes).
 * Returns true if both normalize to the exact same Australian mobile number.
 */
export function compareAustralianMobiles(
  phone1: string | null | undefined, 
  phone2: string | null | undefined
): boolean {
  const norm1 = normalizeAustralianMobile(phone1);
  const norm2 = normalizeAustralianMobile(phone2);
  return Boolean(norm1 && norm2 && norm1 === norm2);
}

/**
 * Formats a mobile number to canonical international format (+614XXXXXXXX)
 * which is required for external SMS providers (e.g. MailPlus Driver SMS API).
 */
export function formatAustralianMobileInternational(input: string | null | undefined): string | null {
  const norm = normalizeAustralianMobile(input);
  if (!norm) return null;
  // norm is '04XXXXXXXX' -> convert to '+614XXXXXXXX'
  return '+61' + norm.slice(1);
}

/**
 * Formats a normalized mobile for domestic display (e.g. '0412 345 678').
 */
export function formatAustralianMobileDisplay(input: string | null | undefined): string {
  const norm = normalizeAustralianMobile(input);
  if (!norm) return input || '';
  return `${norm.slice(0, 4)} ${norm.slice(4, 7)} ${norm.slice(7)}`;
}

/**
 * Extracts the last N digits of a mobile number for hints (defaults to 4 digits).
 */
export function extractLastDigits(input: string | null | undefined, numDigits = 4): string {
  if (!input) return '';
  const digits = input.replace(/\D/g, '');
  if (digits.length <= numDigits) return digits;
  return digits.slice(-numDigits);
}

/**
 * Creates a masked string showing only the last digits (e.g., '•••• ••• 678' or '•••• ••• •678').
 */
export function maskMobileNumberWithLastDigits(input: string | null | undefined, numDigits = 4): string {
  const lastDigits = extractLastDigits(input, numDigits);
  if (!lastDigits) return '•••• ••• ••••';
  if (numDigits === 3) {
    return `•••• ••• ${lastDigits}`;
  }
  return `•••• ••• •${lastDigits.slice(-3)}`;
}

/**
 * Normalizes an Australian phone number (full or partial) for search matching.
 * Converts international prefixes (+61, 61, 0061, +610) to domestic leading '0'
 * and strips all non-digit characters.
 */
export function normalizePhoneForSearch(input: string | null | undefined): string {
  if (!input) return '';
  const digits = input.replace(/\D/g, '');
  if (!digits) return '';

  // Handle accidental +610... (e.g. +610412...)
  if (digits.startsWith('610') && digits.length > 3) {
    return '0' + digits.slice(3);
  }
  // Handle 00610...
  if (digits.startsWith('00610') && digits.length > 5) {
    return '0' + digits.slice(5);
  }
  // Handle 0061...
  if (digits.startsWith('0061') && digits.length > 4) {
    return '0' + digits.slice(4);
  }
  // Handle +61... or 61...
  if (digits.startsWith('61') && digits.length > 2) {
    return '0' + digits.slice(2);
  }

  return digits;
}

/**
 * Checks whether a stored phone number matches a search query, supporting
 * partial matches and normalization across +61, 61, 04, spaces, and dashes.
 */
export function matchesPhoneSearch(
  phone: string | null | undefined,
  query: string | null | undefined
): boolean {
  if (!phone || !query) return false;
  const trimmedQuery = query.trim();
  if (!trimmedQuery || /[a-zA-Z]/.test(trimmedQuery)) return false;

  const queryDigits = trimmedQuery.replace(/\D/g, '');
  if (!queryDigits) return false;

  const phoneDigits = phone.replace(/\D/g, '');
  if (!phoneDigits) return false;

  if (phoneDigits.includes(queryDigits)) return true;

  const normPhone = normalizePhoneForSearch(phone);
  const normQuery = normalizePhoneForSearch(trimmedQuery);
  return Boolean(normPhone && normQuery && normPhone.includes(normQuery));
}
