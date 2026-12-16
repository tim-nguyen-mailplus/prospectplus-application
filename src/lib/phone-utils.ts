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

export const MAILPLUS_HEAD_OFFICE_PHONE = '1300656595';

export const MAILPLUS_HEAD_OFFICE_PHONE_ERROR =
  'Phone number cannot be 1300 656 595 (MailPlus Head Office). Please enter the lead/company\'s own contact number.';

/**
 * Returns true if the given phone number is the MailPlus Head Office number (1300 656 595),
 * accounting for formatting, spaces, dashes, or +61 / 0061 prefixes.
 */
export function isMailPlusHeadOfficePhone(phone: string | null | undefined): boolean {
  if (!phone) return false;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return false;
  if (digits === MAILPLUS_HEAD_OFFICE_PHONE) return true;
  if (digits.startsWith('61') && digits.slice(2) === MAILPLUS_HEAD_OFFICE_PHONE) return true;
  if (digits.startsWith('0061') && digits.slice(4) === MAILPLUS_HEAD_OFFICE_PHONE) return true;
  return false;
}

/**
 * Validates lead/company phone numbers for Quote/Resell (Service Phone) and
 * Signup (both Service Phone and Accounts Phone), returning an error message if
 * any required phone is set to the MailPlus Head Office number (1300656595).
 */
export function getQuoteOrSignupPhoneValidationError(
  lead: { customerPhone?: string | null; accountsPhone?: string | null } | null | undefined,
  mode: string
): string | null {
  if (!lead) return null;
  const normalizedMode = mode.trim().toLowerCase();
  const isQuoteMode = normalizedMode === 'quote' || normalizedMode === 'resell';
  const isSignupMode = normalizedMode === 'signup';

  if (!isQuoteMode && !isSignupMode) return null;

  const invalidServicePhone = isMailPlusHeadOfficePhone(lead.customerPhone);
  const invalidAccountsPhone = isSignupMode && isMailPlusHeadOfficePhone(lead.accountsPhone);

  if (invalidServicePhone && invalidAccountsPhone) {
    return 'Service Phone and Accounts Phone cannot be 1300 656 595 (MailPlus Head Office). Please update the lead/company\'s contact details before signing up.';
  }
  if (invalidServicePhone) {
    return isSignupMode
      ? 'Service Phone cannot be 1300 656 595 (MailPlus Head Office). Please update the lead/company\'s Service Phone before signing up.'
      : 'Service Phone cannot be 1300 656 595 (MailPlus Head Office). Please update the lead/company\'s Service Phone before sending a quote.';
  }
  if (invalidAccountsPhone) {
    return 'Accounts Phone cannot be 1300 656 595 (MailPlus Head Office). Please update the lead/company\'s Accounts Phone before signing up.';
  }

  return null;
}

/**
 * Normalizes any Australian phone number (mobile, landline, or 13/1300/1800)
 * across +61, 61, 0061, +610, spaces, dashes, and parentheses into canonical
 * domestic digits (e.g. '0491570156', '0285305672', '1300656595').
 */
export function normalizeAustralianPhone(input: string | null | undefined): string {
  if (!input) return '';
  let digits = String(input).replace(/\D/g, '');
  if (!digits) return '';

  // Handle 00610... or 0061...
  if (digits.startsWith('00610') && digits.length >= 13) {
    digits = '0' + digits.slice(5);
  } else if (digits.startsWith('0061') && digits.length >= 12) {
    const rest = digits.slice(4);
    digits = rest.startsWith('13') || rest.startsWith('18') ? rest : `0${rest}`;
  } else if (digits.startsWith('610') && digits.length === 12) {
    // Accidental +6104... / +6102...
    digits = '0' + digits.slice(3);
  } else if (digits.startsWith('61') && digits.length === 11) {
    // Standard +614... / +612... / 614...
    digits = '0' + digits.slice(2);
  } else if (digits.startsWith('61') && (digits.slice(2).startsWith('1300') || digits.slice(2).startsWith('1800'))) {
    digits = digits.slice(2);
  } else if (digits.length === 9 && !digits.startsWith('0')) {
    // 9-digit subscriber number without leading 0 (e.g. '491570156')
    digits = '0' + digits;
  }

  return digits;
}

/**
 * Compares two phone numbers after Australian normalization.
 * Matches '+61491570156', '0491570156', '491570156', '0491 570 156', etc.
 */
export function phonesMatch(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const na = normalizeAustralianPhone(a);
  const nb = normalizeAustralianPhone(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 9 && nb.length >= 9) {
    return na.slice(-9) === nb.slice(-9);
  }
  return false;
}

/**
 * Generates common Australian formatting variations for Firestore exact-match queries.
 */
export function getAustralianPhoneVariations(phoneNumber: string): string[] {
  const rawDigits = String(phoneNumber || '').replace(/\D/g, '');
  const variations = new Set<string>();
  if (!rawDigits) return [];

  variations.add(rawDigits);
  variations.add(`+${rawDigits}`);

  const local = normalizeAustralianPhone(phoneNumber);
  if (local) {
    variations.add(local);
    if (local.length === 10 && local.startsWith('0')) {
      const withoutZero = local.substring(1);
      variations.add(withoutZero);
      variations.add(`61${withoutZero}`);
      variations.add(`+61${withoutZero}`);
      variations.add(`+61 ${withoutZero}`);

      if (local.startsWith('04')) {
        variations.add(`${local.substring(0, 4)} ${local.substring(4, 7)} ${local.substring(7)}`);
        variations.add(`${local.substring(0, 4)}-${local.substring(4, 7)}-${local.substring(7)}`);
        variations.add(`+61 ${withoutZero.substring(0, 3)} ${withoutZero.substring(3, 6)} ${withoutZero.substring(6)}`);
        variations.add(`61 ${withoutZero.substring(0, 3)} ${withoutZero.substring(3, 6)} ${withoutZero.substring(6)}`);
      } else {
        variations.add(`${local.substring(0, 2)} ${local.substring(2, 6)} ${local.substring(6)}`);
        variations.add(`${local.substring(0, 2)}-${local.substring(2, 6)}-${local.substring(6)}`);
        variations.add(`(${local.substring(0, 2)}) ${local.substring(2, 6)} ${local.substring(6)}`);
        variations.add(`(${local.substring(0, 2)})${local.substring(2)}`);
        variations.add(`+61 ${withoutZero.substring(0, 1)} ${withoutZero.substring(1, 5)} ${withoutZero.substring(5)}`);
        variations.add(`61 ${withoutZero.substring(0, 1)} ${withoutZero.substring(1, 5)} ${withoutZero.substring(5)}`);
      }
    } else if ((local.startsWith('1300') || local.startsWith('1800')) && local.length === 10) {
      variations.add(`${local.substring(0, 4)} ${local.substring(4, 7)} ${local.substring(7)}`);
      variations.add(`${local.substring(0, 4)}-${local.substring(4, 7)}-${local.substring(7)}`);
    }
  }

  const trimmed = String(phoneNumber).trim();
  if (trimmed) variations.add(trimmed);
  return Array.from(variations);
}

/**
 * Normalizes an Australian phone number (mobile or landline) to E.164 format (+61...).
 * Falls back to `+<digits>` for non-AU international numbers or stripped digits if short.
 */
export function normalizeToE164AU(rawPhone: string | null | undefined): string {
  const input = String(rawPhone || '').trim();
  if (!input) return '';

  const local = normalizeAustralianPhone(input);
  if (local) {
    if (local.length === 10 && local.startsWith('0')) {
      return `+61${local.slice(1)}`;
    }
    return `+61${local}`;
  }

  const digits = input.replace(/\D/g, '');
  if (!digits) return '';
  if (input.startsWith('+')) return `+${digits}`;
  if (digits.startsWith('61') && digits.length >= 11) return `+${digits}`;
  if (digits.startsWith('0') && digits.length === 10) return `+61${digits.slice(1)}`;
  return `+${digits}`;
}
