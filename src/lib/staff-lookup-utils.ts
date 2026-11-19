export interface StaffUserCandidate {
  displayName?: string | null;
  name?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  disabled?: boolean | null;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validates whether a string is a syntactically valid email address.
 */
export function isValidEmailAddress(email?: string | null): boolean {
  if (!email) return false;
  return EMAIL_REGEX.test(email.trim());
}

/**
 * Checks whether a staff name or email matches an active ProspectPlus user.
 */
export function matchPPlusStaffUser(
  users: StaffUserCandidate[],
  query: string
): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery.length < 2) return false;

  for (const user of users) {
    if (user.disabled === true) continue;

    const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
    const candidates = [
      user.email,
      user.displayName,
      user.name,
      fullName,
    ];

    for (const candidate of candidates) {
      if (candidate && candidate.trim().toLowerCase() === normalizedQuery) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Builds a deduplicated comma-separated CC list combining base CC recipients
 * with any optional additional CC email(s), excluding the primary `To` address.
 */
export function buildCSRequestCcList(
  baseCc: string,
  additionalCc?: string | string[] | null,
  toAddress?: string
): string {
  const seen = new Set<string>();
  const toNormalized = toAddress?.trim().toLowerCase() || '';
  const result: string[] = [];

  const addEmail = (raw: string) => {
    const trimmed = raw.trim();
    if (!isValidEmailAddress(trimmed)) return;
    const lower = trimmed.toLowerCase();
    if (toNormalized && lower === toNormalized) return;
    if (seen.has(lower)) return;
    seen.add(lower);
    result.push(trimmed);
  };

  for (const part of baseCc.split(',')) {
    addEmail(part);
  }

  if (typeof additionalCc === 'string') {
    for (const part of additionalCc.split(',')) {
      addEmail(part);
    }
  } else if (Array.isArray(additionalCc)) {
    for (const part of additionalCc) {
      if (typeof part === 'string') {
        addEmail(part);
      }
    }
  }

  return result.join(', ');
}
