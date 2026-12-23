import { Lead, SpecialCustomerType, SpecialBillingRole } from './types';
import { resolveCustomerPartnerChannel } from './financial-reporting-helper';

export type { SpecialCustomerType, SpecialBillingRole };

export const SPECIAL_CUSTOMER_TYPES: SpecialCustomerType[] = ['Secure Cash', 'NeoPost'];

export const SPECIAL_BILLING_ROLES: SpecialBillingRole[] = ['Parent Company', 'End Customer'];

/**
 * Returns the standard prefix for a given Special Customer type.
 */
export function getSpecialCustomerPrefix(type?: SpecialCustomerType | string | null): string {
  if (!type) return '';
  const normalized = String(type).trim().toLowerCase();
  if (normalized === 'secure cash' || normalized === 'securecash' || normalized === 'sc') {
    return 'SC - ';
  }
  if (normalized === 'neopost' || normalized === 'neo post' || normalized === 'np') {
    return 'NeoPost - ';
  }
  return `${type} - `;
}

/**
 * Strips common partner prefixes (e.g. "SC - ", "NeoPost - ", "[SC] ") to get the pure business name.
 */
export function cleanSpecialCustomerName(name?: string | null): string {
  if (!name) return '';
  let cleaned = name.trim();
  cleaned = cleaned.replace(/^\[?(?:sc|secure\s*cash|neopost|neo\s*post|np)\]?\s*[-:–—/]\s*/i, '');
  cleaned = cleaned.replace(/^\[?(?:sc|secure\s*cash|neopost|neo\s*post|np)\]?\s+/i, '');
  return cleaned.trim();
}

/**
 * Formats the business name based on its billing role.
 * - Parent Company: adds prefix (e.g. "SC - Acme Dental")
 * - End Customer: returns the clean name (e.g. "Acme Dental")
 */
export function formatSpecialCustomerName(
  rawName: string,
  type: SpecialCustomerType,
  role: SpecialBillingRole
): string {
  const cleanName = cleanSpecialCustomerName(rawName);
  if (role === 'Parent Company') {
    const prefix = getSpecialCustomerPrefix(type);
    return `${prefix}${cleanName}`;
  }
  return cleanName;
}

/**
 * Detects if a lead or company is a special customer either through explicit fields or legacy prefixes.
 */
export function isSpecialCustomer(leadOrCompany?: Partial<Lead> | any): boolean {
  if (!leadOrCompany) return false;
  if (leadOrCompany.specialCustomerType) return true;

  const aType = String(leadOrCompany.accountType || '').toLowerCase().trim();
  if (aType === 'secure cash' || aType === 'neopost' || aType === 'securecash') return true;

  const name = String(leadOrCompany.companyName || leadOrCompany.name || '').trim();
  if (/^\[?(?:sc|secure\s*cash|neopost|neo\s*post|np)\]?\s*[-:–—]/i.test(name)) return true;

  return false;
}

/**
 * Resolves the special customer type and billing role, falling back to heuristics if explicit fields are missing.
 */
export function resolveSpecialCustomerInfo(leadOrCompany?: Partial<Lead> | any): {
  isSpecial: boolean;
  type?: SpecialCustomerType;
  role?: SpecialBillingRole;
  cleanName: string;
  hasPrefix: boolean;
} {
  const rawName = String(leadOrCompany?.companyName || leadOrCompany?.name || '').trim();
  const cleanName = cleanSpecialCustomerName(rawName);
  const hasPrefix = Boolean(rawName && rawName.toLowerCase() !== cleanName.toLowerCase());

  if (leadOrCompany?.specialCustomerType) {
    return {
      isSpecial: true,
      type: leadOrCompany.specialCustomerType,
      role: leadOrCompany.specialBillingRole || (hasPrefix ? 'Parent Company' : 'End Customer'),
      cleanName,
      hasPrefix,
    };
  }

  // Heuristic fallbacks
  const aType = String(leadOrCompany?.accountType || '').toLowerCase().trim();
  const bucket = String(leadOrCompany?.bucket || leadOrCompany?.leadBucket || '').toLowerCase().trim();
  const source = String(
    leadOrCompany?.source || leadOrCompany?.leadSource || leadOrCompany?.customerSource || ''
  )
    .toLowerCase()
    .trim();
  const campaign = String(leadOrCompany?.campaign || leadOrCompany?.campaignName || '')
    .toLowerCase()
    .trim();
  const linkedName = String(leadOrCompany?.linkedSpecialAccountName || '').trim();

  let resolvedType: SpecialCustomerType | undefined;
  let forceEndCustomer = false;
  if (
    aType === 'secure cash' ||
    aType === 'securecash' ||
    bucket === 'secure_cash' ||
    source.includes('secure cash') ||
    campaign.includes('secure cash') ||
    /^\[?(?:sc|secure\s*cash)\]?\s*[-:–—]/i.test(rawName)
  ) {
    resolvedType = 'Secure Cash';
  } else if (
    aType === 'neopost' ||
    bucket === 'neopost' ||
    source.includes('neopost') ||
    campaign.includes('neopost') ||
    /^\[?(?:neopost|neo\s*post|np)\]?\s*[-:–—]/i.test(rawName)
  ) {
    resolvedType = 'NeoPost';
  } else if (!hasPrefix && /^\[?(?:sc|secure\s*cash)\]?\s*[-:–—]/i.test(linkedName)) {
    resolvedType = 'Secure Cash';
    forceEndCustomer = true;
  } else if (!hasPrefix && /^\[?(?:neopost|neo\s*post|np)\]?\s*[-:–—]/i.test(linkedName)) {
    resolvedType = 'NeoPost';
    forceEndCustomer = true;
  }

  if (resolvedType) {
    return {
      isSpecial: true,
      type: resolvedType,
      role: forceEndCustomer ? 'End Customer' : hasPrefix ? 'Parent Company' : 'End Customer',
      cleanName,
      hasPrefix,
    };
  }

  return {
    isSpecial: false,
    cleanName: rawName,
    hasPrefix: false,
  };
}

/**
 * Returns true if a company name begins with "NP -" (NeoPost).
 */
export function isNpPrefixedCustomer(leadOrCompany?: Partial<Lead> | any): boolean {
  if (!leadOrCompany) return false;
  const rawName = String(leadOrCompany.companyName || leadOrCompany.name || '').trim();
  return /^np\s*-/i.test(rawName);
}

/**
 * Returns true if a company or invoice belongs to the Dashback partner channel.
 * Dashback service invoices are auto-generated in NetSuite and cannot be created or edited by franchisees.
 */
export function isDashbackCustomer(
  leadOrCompany?: Partial<Lead> | any,
  invoiceData?: any
): boolean {
  if (!leadOrCompany && !invoiceData) return false;
  return resolveCustomerPartnerChannel(leadOrCompany || {}, invoiceData || {}) === 'Dashback';
}

export function normalizeSpecialAccountRef(value: unknown): string {
  if (value === null || value === undefined) return '';
  const trimmed = String(value).trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'null' || lower === 'undefined') return '';
  return trimmed;
}

export function hasValidSpecialAccountRef(value: unknown): boolean {
  return normalizeSpecialAccountRef(value).length > 0;
}

/**
 * Returns true if a company is a linked End Customer for a given Special Customer type
 * based on its own special customer markers or its `linkedSpecialAccountId` pointing to
 * a Parent Company (or `NP -` prefixed account for NeoPost) in `lookupById`.
 */
function isLinkedSpecialEndCustomer(
  leadOrCompany: Partial<Lead> | any | undefined,
  targetType: SpecialCustomerType,
  lookupById?: Map<string, Partial<Lead> | any> | Record<string, Partial<Lead> | any>
): boolean {
  if (!leadOrCompany || !lookupById) return false;
  const specInfo = resolveSpecialCustomerInfo(leadOrCompany);
  if (specInfo.isSpecial && specInfo.type === targetType) {
    return !(
      leadOrCompany.specialBillingRole === 'Parent Company' ||
      specInfo.role === 'Parent Company'
    );
  }
  const linkedId = normalizeSpecialAccountRef(leadOrCompany.linkedSpecialAccountId);
  if (!linkedId) return false;

  const linkedRecord =
    lookupById instanceof Map ? lookupById.get(linkedId) : lookupById[linkedId];
  if (!linkedRecord) return false;

  if (targetType === 'NeoPost' && isNpPrefixedCustomer(linkedRecord)) {
    return true;
  }

  const linkedInfo = resolveSpecialCustomerInfo(linkedRecord);
  return Boolean(
    linkedInfo.isSpecial &&
      linkedInfo.type === targetType &&
      (linkedRecord.specialBillingRole === 'Parent Company' ||
        linkedInfo.role === 'Parent Company')
  );
}

/**
 * Returns true if a company is a Secure Cash End Customer based on its `linkedSpecialAccountId`
 * pointing to a Secure Cash Parent Company in the provided lookup map/record.
 */
export function isLinkedSecureCashEndCustomer(
  leadOrCompany?: Partial<Lead> | any,
  lookupById?: Map<string, Partial<Lead> | any> | Record<string, Partial<Lead> | any>
): boolean {
  return isLinkedSpecialEndCustomer(leadOrCompany, 'Secure Cash', lookupById);
}

/**
 * Returns true if a company is a NeoPost (NP) End Customer (MailPlus account) based on its
 * `linkedSpecialAccountId` pointing to an NP / NeoPost Parent Company in the provided lookup map/record.
 */
export function isLinkedNeoPostEndCustomer(
  leadOrCompany?: Partial<Lead> | any,
  lookupById?: Map<string, Partial<Lead> | any> | Record<string, Partial<Lead> | any>
): boolean {
  return isLinkedSpecialEndCustomer(leadOrCompany, 'NeoPost', lookupById);
}

/**
 * Returns true if a company should appear in the Customer Invoicing list.
 * Excludes companies whose name begins with "NP -" as well as their linked NeoPost MailPlus accounts,
 * and for Secure Cash only includes Parent Company accounts.
 */
export function isEligibleForCustomerInvoicingList(
  leadOrCompany?: Partial<Lead> | any,
  lookupById?: Map<string, Partial<Lead> | any> | Record<string, Partial<Lead> | any>
): boolean {
  if (!leadOrCompany) return false;
  if (isNpPrefixedCustomer(leadOrCompany)) {
    return false;
  }
  const specInfo = resolveSpecialCustomerInfo(leadOrCompany);
  if (specInfo.isSpecial && specInfo.type === 'Secure Cash') {
    return (
      leadOrCompany.specialBillingRole === 'Parent Company' ||
      specInfo.role === 'Parent Company'
    );
  }
  if (specInfo.isSpecial && specInfo.type === 'NeoPost') {
    return false;
  }
  if (
    isLinkedSecureCashEndCustomer(leadOrCompany, lookupById) ||
    isLinkedNeoPostEndCustomer(leadOrCompany, lookupById)
  ) {
    return false;
  }
  return true;
}

/**
 * Returns true if a company is eligible for Customer Invoicing OR is an "NP -" customer
 * (so we can still fetch and display invoices already created for NP - customers).
 */
export function isEligibleOrNpCustomerForInvoicing(
  leadOrCompany?: Partial<Lead> | any,
  lookupById?: Map<string, Partial<Lead> | any> | Record<string, Partial<Lead> | any>
): boolean {
  if (!leadOrCompany) return false;
  if (isNpPrefixedCustomer(leadOrCompany)) return true;
  return isEligibleForCustomerInvoicingList(leadOrCompany, lookupById);
}

export type PartnerProgramBucket = 'secure_cash' | 'neopost' | 'iron_mountain' | 'dashback';

export const PARTNER_PROGRAM_BUCKETS: PartnerProgramBucket[] = [
  'secure_cash',
  'neopost',
  'iron_mountain',
  'dashback',
];

/**
 * Resolves the canonical Partner Program bucket for a lead or company,
 * covering Secure Cash, NeoPost, Iron Mountain, and Dashback.
 */
export function resolvePartnerProgramBucket(
  leadOrCompany?: Partial<Lead> | any
): PartnerProgramBucket | null {
  if (!leadOrCompany) return null;

  const bucket = String(leadOrCompany.bucket || leadOrCompany.leadBucket || '')
    .toLowerCase()
    .trim();
  if (bucket === 'secure_cash' || bucket === 'securecash') return 'secure_cash';
  if (bucket === 'neopost') return 'neopost';
  if (bucket === 'iron_mountain' || bucket === 'ironmountain') return 'iron_mountain';
  if (bucket === 'dashback') return 'dashback';

  const specInfo = resolveSpecialCustomerInfo(leadOrCompany);
  if (specInfo.isSpecial) {
    if (specInfo.type === 'Secure Cash') return 'secure_cash';
    if (specInfo.type === 'NeoPost') return 'neopost';
  }

  const channel = resolveCustomerPartnerChannel(leadOrCompany, {});
  if (channel === 'Secure Cash') return 'secure_cash';
  if (channel === 'NeoPost') return 'neopost';
  if (channel === 'Iron Mountain') return 'iron_mountain';
  if (channel === 'Dashback') return 'dashback';

  return null;
}

/**
 * Returns true if the lead or company belongs to a Partner Program
 * (either as the Main/Parent account or as a linked End-Customer account).
 */
export function isPartnerProgramAccount(leadOrCompany?: Partial<Lead> | any): boolean {
  if (!leadOrCompany) return false;
  if (resolvePartnerProgramBucket(leadOrCompany) !== null) return true;
  if (isSpecialCustomer(leadOrCompany)) return true;
  if (
    hasValidSpecialAccountRef(leadOrCompany.linkedSpecialAccountId) ||
    hasValidSpecialAccountRef(leadOrCompany.specialCustomerGroupId)
  ) {
    return true;
  }
  return false;
}
