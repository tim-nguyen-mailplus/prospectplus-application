export type FuelSurchargeMode = 'mailplus_standard' | 'custom' | 'exempt';

export interface FuelSurchargeRateRecord {
  monthKey: string; // YYYY-MM, e.g. '2026-10'
  monthLabel: string; // e.g. 'October 2026'
  rate: number;
  sourceUrl: string;
  source: 'website_scrape' | 'fallback' | 'manual';
  fetchedAt: string;
  updatedAt: string;
}

export interface CustomerFuelSurchargeHistoryEntry {
  id: string;
  companyId: string;
  effectiveFrom: string; // ISO date or YYYY-MM-DD
  monthKey: string; // YYYY-MM
  mode: FuelSurchargeMode;
  customRate: number | null;
  resolvedRate?: number | null;
  source:
    | 'profile_edit'
    | 'accounts_enquiry'
    | 'cs_request'
    | 'debt_concession'
    | 'invoice_backfill'
    | 'company_initial'
    | 'manual_entry';
  reason?: string;
  invoiceId?: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface ResolvedMonthlyFuelSurcharge {
  monthKey: string;
  monthLabel: string;
  mode: FuelSurchargeMode;
  rate: number | null;
  rateSource:
    | 'mailplus_website'
    | 'custom_override'
    | 'exempt'
    | 'invoice_snapshot'
    | 'unavailable';
  historyEntryId?: string;
  updatedBy?: string;
  reason?: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const MONTH_NAME_TO_INDEX: Record<string, number> = MONTH_NAMES.reduce(
  (acc, name, idx) => {
    acc[name.toLowerCase()] = idx + 1;
    acc[name.slice(0, 3).toLowerCase()] = idx + 1;
    return acc;
  },
  {} as Record<string, number>
);

/**
 * Converts a label like "October 2026" or "Oct 2026" into "2026-10".
 */
export function parseMonthLabelToKey(label?: string | null): string | null {
  if (!label) return null;
  const trimmed = label.trim();

  // Already YYYY-MM or YYYY-MM-DD
  const isoMatch = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}`;
  }

  // "October 2026" or "Oct 2026"
  const textMatch = /^([A-Za-z]+)\s+(\d{4})$/.exec(trimmed);
  if (textMatch) {
    const monthNum = MONTH_NAME_TO_INDEX[textMatch[1].toLowerCase()];
    if (monthNum) {
      return `${textMatch[2]}-${String(monthNum).padStart(2, '0')}`;
    }
  }

  // Fallback Date parse
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }

  return null;
}

/**
 * Formats "2026-10" -> "October 2026".
 */
export function formatMonthKeyToLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return monthKey;
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

/**
 * Extracts YYYY-MM from any date string (ISO, YYYY-MM-DD, DD/MM/YYYY, etc.).
 */
export function extractMonthKeyFromDate(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const trimmed = String(dateStr).trim();
  if (!trimmed) return null;

  const isoMatch = /^(\d{4})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}`;
  }

  // DD/MM/YYYY
  const auMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (auMatch) {
    return `${auMatch[3]}-${auMatch[2].padStart(2, '0')}`;
  }

  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }

  return null;
}

/**
 * Returns true only when a customer is explicitly configured with a fixed fuel surcharge.
 * Missing/undefined `fixedFuelSurcharge` defaults to following the monthly website rate.
 */
export function isCompanyFixedFuelSurcharge(
  fixedFuelSurcharge?: boolean | null,
  serviceFuelSurcharge?: string | null
): boolean {
  const statusStr = String(serviceFuelSurcharge ?? '').trim().toLowerCase();
  if (statusStr === 'no') return false;
  return fixedFuelSurcharge === true;
}

/**
 * Derives the customer's FuelSurchargeMode and customRate from company fields.
 */
export function deriveFuelSurchargeMode(
  serviceFuelSurcharge?: string | null,
  serviceFuelSurchargeValue?: string | number | null,
  fixedFuelSurcharge?: boolean | null
): { mode: FuelSurchargeMode; customRate: number | null } {
  const statusStr = String(serviceFuelSurcharge ?? '').trim().toLowerCase();
  if (statusStr === 'no') {
    return { mode: 'exempt', customRate: 0 };
  }

  // Only treat as fixed/custom when fixedFuelSurcharge is explicitly true;
  // missing or false follows the monthly MailPlus website rate.
  if (fixedFuelSurcharge !== true) {
    return { mode: 'mailplus_standard', customRate: null };
  }

  if (
    serviceFuelSurchargeValue !== undefined &&
    serviceFuelSurchargeValue !== null &&
    String(serviceFuelSurchargeValue).trim() !== ''
  ) {
    const cleaned = String(serviceFuelSurchargeValue).replace('%', '').trim();
    const num = parseFloat(cleaned);
    if (!isNaN(num)) {
      if (num === 0) {
        return { mode: 'exempt', customRate: 0 };
      }
      return { mode: 'custom', customRate: Number(num.toFixed(2)) };
    }
  }

  return { mode: 'mailplus_standard', customRate: null };
}

/**
 * Generates an inclusive list of YYYY-MM keys from startMonthKey to endMonthKey.
 */
export function generateMonthRange(startMonthKey: string, endMonthKey: string): string[] {
  const startMatch = /^(\d{4})-(\d{2})$/.exec(startMonthKey);
  const endMatch = /^(\d{4})-(\d{2})$/.exec(endMonthKey);
  if (!startMatch || !endMatch) return [];

  let year = parseInt(startMatch[1], 10);
  let month = parseInt(startMatch[2], 10);
  const endYear = parseInt(endMatch[1], 10);
  const endMonth = parseInt(endMatch[2], 10);

  if (year > endYear || (year === endYear && month > endMonth)) {
    return [];
  }

  const result: string[] = [];
  let safety = 0;
  while ((year < endYear || (year === endYear && month <= endMonth)) && safety < 240) {
    result.push(`${year}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    safety += 1;
  }
  return result;
}

/**
 * Resolves a customer's month-by-month fuel surcharge timeline by combining:
 * 1. The customer's `fuelSurchargeHistory` mode/override entries
 * 2. The global `surcharge_rates` archive from mailplus.com.au/surcharges
 */
export function resolveCustomerFuelSurchargeTimeline(params: {
  historyEntries: CustomerFuelSurchargeHistoryEntry[];
  surchargeRates: Record<string, FuelSurchargeRateRecord>;
  fallbackCurrentMode?: { mode: FuelSurchargeMode; customRate: number | null };
  currentMonthKey?: string;
}): ResolvedMonthlyFuelSurcharge[] {
  const { historyEntries, surchargeRates, fallbackCurrentMode } = params;

  const now = new Date();
  const currentMonthKey =
    params.currentMonthKey ||
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  // Sort history entries chronologically ascending (by monthKey, then effectiveFrom, then updatedAt)
  const sortedEntries = [...historyEntries].sort((a, b) => {
    const mCmp = (a.monthKey || '').localeCompare(b.monthKey || '');
    if (mCmp !== 0) return mCmp;
    const eCmp = (a.effectiveFrom || '').localeCompare(b.effectiveFrom || '');
    if (eCmp !== 0) return eCmp;
    return (a.updatedAt || '').localeCompare(b.updatedAt || '');
  });

  // Collect all relevant monthKeys from surchargeRates and historyEntries
  const allMonthKeys = new Set<string>([
    ...Object.keys(surchargeRates),
    ...sortedEntries.map(e => e.monthKey).filter(Boolean),
    currentMonthKey,
  ]);

  const sortedAllKeys = Array.from(allMonthKeys).filter(Boolean).sort();
  if (sortedAllKeys.length === 0) return [];

  const earliestEntryMonth = sortedEntries[0]?.monthKey;
  const earliestRateMonth = Object.keys(surchargeRates).sort()[0];
  const startKey = earliestEntryMonth || earliestRateMonth || currentMonthKey;
  const endKey = sortedAllKeys[sortedAllKeys.length - 1] > currentMonthKey
    ? sortedAllKeys[sortedAllKeys.length - 1]
    : currentMonthKey;

  const monthRange = generateMonthRange(startKey, endKey);
  const monthsToResolve = monthRange.length > 0 ? monthRange : sortedAllKeys;

  const timeline: ResolvedMonthlyFuelSurcharge[] = [];

  for (const monthKey of monthsToResolve) {
    // Find the latest history entry whose monthKey <= this monthKey
    let activeEntry: CustomerFuelSurchargeHistoryEntry | undefined;
    for (const entry of sortedEntries) {
      if ((entry.monthKey || '') <= monthKey) {
        activeEntry = entry;
      } else {
        break;
      }
    }

    // If no entry existed yet for this month, skip unless we have no entries at all and fallbackCurrentMode is provided
    if (!activeEntry) {
      if (sortedEntries.length === 0 && fallbackCurrentMode) {
        activeEntry = {
          id: 'fallback-current',
          companyId: '',
          effectiveFrom: monthKey,
          monthKey,
          mode: fallbackCurrentMode.mode,
          customRate: fallbackCurrentMode.customRate,
          source: 'company_initial',
          updatedAt: '',
        };
      } else {
        continue;
      }
    }

    const mode = activeEntry.mode;
    const websiteRecord = surchargeRates[monthKey];

    let rate: number | null = null;
    let rateSource: ResolvedMonthlyFuelSurcharge['rateSource'] = 'unavailable';

    if (mode === 'exempt') {
      rate = 0;
      rateSource = 'exempt';
    } else if (mode === 'custom') {
      rate = activeEntry.customRate ?? activeEntry.resolvedRate ?? null;
      rateSource = rate !== null ? 'custom_override' : 'unavailable';
    } else {
      // mailplus_standard
      if (websiteRecord && typeof websiteRecord.rate === 'number') {
        rate = websiteRecord.rate;
        rateSource = 'mailplus_website';
      } else if (
        activeEntry.monthKey === monthKey &&
        typeof activeEntry.resolvedRate === 'number'
      ) {
        rate = activeEntry.resolvedRate;
        rateSource = 'invoice_snapshot';
      } else {
        rate = null;
        rateSource = 'unavailable';
      }
    }

    timeline.push({
      monthKey,
      monthLabel: formatMonthKeyToLabel(monthKey),
      mode,
      rate,
      rateSource,
      historyEntryId: activeEntry.id !== 'fallback-current' ? activeEntry.id : undefined,
      updatedBy: activeEntry.updatedBy,
      reason: activeEntry.reason,
    });
  }

  // Return newest first for display
  return timeline.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}
