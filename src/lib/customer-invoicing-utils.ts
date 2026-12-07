import type { Invoice, Lead } from '@/lib/types';

export type InvoicingSortColumn =
  | 'companyId'
  | 'companyName'
  | 'franchisee'
  | 'status'
  | 'invoiceCreated'
  | 'lastInvoice';

export type InvoicingSortDirection = 'asc' | 'desc';

/**
 * Resolves the raw creation date value from an invoice record,
 * preferring explicit creation timestamps (`createdAt` / `dateCreated`)
 * and falling back to `invoiceDate` / `tranDate`.
 */
export function getInvoiceCreationDateRaw(inv: Invoice | null | undefined): unknown {
  if (!inv) return null;
  return inv.createdAt || (inv as any).dateCreated || inv.invoiceDate || (inv as any).tranDate || null;
}

/**
 * Parses flexible date representations (Date, Firestore Timestamp, YYYY-MM-DD,
 * DD/MM/YYYY, or ISO string) into a local epoch timestamp in milliseconds.
 * Returns 0 when missing or unparseable.
 */
export function parseFlexibleDateTimestamp(raw: unknown): number {
  if (!raw) return 0;
  if (raw instanceof Date) return isNaN(raw.getTime()) ? 0 : raw.getTime();
  if (typeof raw === 'object' && raw !== null) {
    if (typeof (raw as any).toDate === 'function') {
      try {
        const dt = (raw as any).toDate();
        return dt instanceof Date && !isNaN(dt.getTime()) ? dt.getTime() : 0;
      } catch {
        return 0;
      }
    }
    const secs = (raw as any).seconds ?? (raw as any)._seconds;
    if (secs !== undefined && secs !== null) {
      const n = Number(secs);
      return isNaN(n) ? 0 : n * 1000;
    }
  }

  const s = String(raw).trim();
  if (!s) return 0;

  // Date-only ISO string (YYYY-MM-DD): interpret as local calendar midnight
  const isoDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (isoDateOnly) {
    const y = parseInt(isoDateOnly[1], 10);
    const m = parseInt(isoDateOnly[2], 10) - 1;
    const d = parseInt(isoDateOnly[3], 10);
    const dt = new Date(y, m, d);
    return isNaN(dt.getTime()) ? 0 : dt.getTime();
  }

  // DD/MM/YYYY or DD/MM/YY
  const slashDate = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (slashDate) {
    const d = parseInt(slashDate[1], 10);
    const m = parseInt(slashDate[2], 10) - 1;
    const y = slashDate[3].length === 2 ? 2000 + parseInt(slashDate[3], 10) : parseInt(slashDate[3], 10);
    const dt = new Date(y, m, d);
    return isNaN(dt.getTime()) ? 0 : dt.getTime();
  }

  const parsed = Date.parse(s);
  return isNaN(parsed) ? 0 : parsed;
}

function parseYmdBounds(ymd: string, endOfDay: boolean): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  const dt = endOfDay
    ? new Date(year, month, day, 23, 59, 59, 999)
    : new Date(year, month, day, 0, 0, 0, 0);
  return isNaN(dt.getTime()) ? null : dt.getTime();
}

/**
 * Checks whether an invoice matches a user-entered Invoice ID search query
 * (e.g. "INV1380471") across common document/internal ID fields.
 */
export function matchesInvoiceIdQuery(
  inv: Invoice | null | undefined,
  query: string
): boolean {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (!inv) return false;

  const candidates = [
    inv.invoiceDocumentID,
    inv.documentId,
    (inv as any).invoiceNum,
    inv.id,
    inv.invoiceInternalID,
  ];

  return candidates.some((val) => {
    if (val === null || val === undefined) return false;
    return String(val).toLowerCase().includes(q);
  });
}

/**
 * Checks whether an invoice's creation date falls within the inclusive
 * [fromYmd, toYmd] local calendar date range.
 */
export function matchesInvoiceCreatedDateRange(
  inv: Invoice | null | undefined,
  fromYmd: string,
  toYmd: string
): boolean {
  const fromMs = parseYmdBounds(fromYmd, false);
  const toMs = parseYmdBounds(toYmd, true);
  if (fromMs === null && toMs === null) return true;
  if (!inv) return false;

  const ts = parseFlexibleDateTimestamp(getInvoiceCreationDateRaw(inv));
  if (ts <= 0) return false;
  if (fromMs !== null && ts < fromMs) return false;
  if (toMs !== null && ts > toMs) return false;
  return true;
}

export interface SortCustomerInvoicingParams {
  companies: Lead[];
  sortColumn: InvoicingSortColumn | null;
  sortDirection: InvoicingSortDirection;
  monthInvoicesMap: Record<string, Invoice | null>;
  lastInvoicesMap: Record<string, Invoice | null>;
  reconciliationByCompanyId: Record<string, { action?: string } | undefined>;
  resolveFranchiseeName: (company: Lead) => string;
}

function getPrimaryCompanyId(company: Lead): string {
  return String(
    company.entityId ||
      company.prospectPlusId ||
      company.internalId ||
      company.internalid ||
      company.id ||
      ''
  );
}

function getStatusSortLabel(
  company: Lead,
  monthInvoice: Invoice | null | undefined,
  reconciledAction?: string
): string {
  if (monthInvoice) return 'Invoiced';
  if (
    (company as any).cancellationRequested === true ||
    company.customerStatus === 'Cancellation Requested' ||
    reconciledAction === 'cancel'
  ) {
    return 'Cancellation Requested';
  }
  if (reconciledAction === 'accounts_assistance') return 'Assistance from Accounts';
  if (reconciledAction === 'sales_followup') return 'Follow-up from Sales';
  if (reconciledAction === 'no_services') return 'No Services';
  return 'Needs Invoicing';
}

function compareNullableTimestamps(aTs: number, bTs: number, dir: number): number {
  const aMissing = aTs <= 0;
  const bMissing = bTs <= 0;
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  return (aTs - bTs) * dir;
}

/**
 * Sorts customer invoicing rows by any supported table column.
 * Rows without a date are always placed after rows with dates when sorting date columns.
 */
export function sortCustomerInvoicingCompanies({
  companies,
  sortColumn,
  sortDirection,
  monthInvoicesMap,
  lastInvoicesMap,
  reconciliationByCompanyId,
  resolveFranchiseeName,
}: SortCustomerInvoicingParams): Lead[] {
  if (!sortColumn) return companies;

  const dir = sortDirection === 'asc' ? 1 : -1;
  const copy = [...companies];

  copy.sort((a, b) => {
    let cmp = 0;

    switch (sortColumn) {
      case 'companyId':
        cmp =
          getPrimaryCompanyId(a).localeCompare(getPrimaryCompanyId(b), undefined, {
            numeric: true,
            sensitivity: 'base',
          }) * dir;
        break;

      case 'companyName':
        cmp =
          String(a.companyName || '').localeCompare(String(b.companyName || ''), undefined, {
            sensitivity: 'base',
          }) * dir;
        break;

      case 'franchisee':
        cmp =
          resolveFranchiseeName(a).localeCompare(resolveFranchiseeName(b), undefined, {
            numeric: true,
            sensitivity: 'base',
          }) * dir;
        break;

      case 'status': {
        const labelA = getStatusSortLabel(
          a,
          monthInvoicesMap[a.id],
          reconciliationByCompanyId[a.id]?.action
        );
        const labelB = getStatusSortLabel(
          b,
          monthInvoicesMap[b.id],
          reconciliationByCompanyId[b.id]?.action
        );
        cmp = labelA.localeCompare(labelB, undefined, { sensitivity: 'base' }) * dir;
        break;
      }

      case 'invoiceCreated': {
        const tsA = parseFlexibleDateTimestamp(getInvoiceCreationDateRaw(monthInvoicesMap[a.id]));
        const tsB = parseFlexibleDateTimestamp(getInvoiceCreationDateRaw(monthInvoicesMap[b.id]));
        cmp = compareNullableTimestamps(tsA, tsB, dir);
        break;
      }

      case 'lastInvoice': {
        const invA = lastInvoicesMap[a.id];
        const invB = lastInvoicesMap[b.id];
        const rawA = invA?.invoiceDate || (invA as any)?.tranDate || invA?.createdAt;
        const rawB = invB?.invoiceDate || (invB as any)?.tranDate || invB?.createdAt;
        const tsA = parseFlexibleDateTimestamp(rawA);
        const tsB = parseFlexibleDateTimestamp(rawB);
        cmp = compareNullableTimestamps(tsA, tsB, dir);
        break;
      }
    }

    if (cmp !== 0) return cmp;
    return String(a.companyName || '').localeCompare(String(b.companyName || ''), undefined, {
      sensitivity: 'base',
    });
  });

  return copy;
}

/**
 * Invoices from October 2026 and earlier (`YYYY-MM <= '2026-10'`) are
 * permanently locked historical periods and cannot be edited by any user.
 */
export const HISTORICAL_INVOICE_LOCK_MAX_MONTH = '2026-10';

/**
 * Extracts a `YYYY-MM` year-month string from flexible date inputs
 * (YYYY-MM, YYYY-MM-DD, DD/MM/YYYY, Date, Firestore Timestamp, or ISO string).
 * Returns empty string when missing or unparseable.
 */
export function extractYearMonthFromDateValue(raw: unknown): string {
  if (!raw) return '';

  if (typeof raw === 'string') {
    const clean = raw.trim();
    if (!clean) return '';

    if (/^\d{4}-\d{2}$/.test(clean)) {
      return clean;
    }

    const isoMatch = /^(\d{4})-(\d{2})-\d{2}/.exec(clean);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2]}`;
    }

    const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(clean);
    if (slashMatch) {
      const m = Number(slashMatch[2]);
      const y = slashMatch[3].length === 2 ? `20${slashMatch[3]}` : slashMatch[3];
      if (m >= 1 && m <= 12 && /^\d{4}$/.test(y)) {
        return `${y}-${String(m).padStart(2, '0')}`;
      }
    }
  }

  const ts = parseFlexibleDateTimestamp(raw);
  if (ts > 0) {
    const dt = new Date(ts);
    if (!isNaN(dt.getTime())) {
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    }
  }

  return '';
}

/**
 * Resolves an invoice's `YYYY-MM` billing month, preferring explicit billing/period
 * fields over invoice date and creation timestamps.
 */
export function resolveInvoiceBillingMonth(
  inv: Partial<Invoice> | Record<string, any> | null | undefined
): string {
  if (!inv) return '';
  const candidates = [
    (inv as any).billingMonth,
    (inv as any).lockedBillingMonth,
    (inv as any).periodStartDate,
    (inv as any).billingPeriodStart,
    (inv as any).startDate,
    (inv as any).periodEndDate,
    inv.invoiceDate,
    (inv as any).tranDate,
    inv.createdAt,
    (inv as any).dateCreated,
  ];
  for (const val of candidates) {
    const ym = extractYearMonthFromDateValue(val);
    if (ym) return ym;
  }
  return '';
}

/**
 * Returns true if the given `YYYY-MM` billing month is in the locked historical
 * or closed period window.
 */
export function isHistoricalLockedBillingMonth(
  billingMonth: string | null | undefined,
  lockedUpToMonthOverride?: string | null,
  unlockedOverrides?: string[] | null
): boolean {
  const clean = String(billingMonth || '').trim();
  if (!/^\d{4}-\d{2}$/.test(clean)) return false;
  if (Array.isArray(unlockedOverrides) && unlockedOverrides.includes(clean)) {
    return false;
  }
  const effectiveMax =
    lockedUpToMonthOverride && /^\d{4}-\d{2}$/.test(lockedUpToMonthOverride.trim())
      ? lockedUpToMonthOverride.trim() > HISTORICAL_INVOICE_LOCK_MAX_MONTH
        ? lockedUpToMonthOverride.trim()
        : HISTORICAL_INVOICE_LOCK_MAX_MONTH
      : HISTORICAL_INVOICE_LOCK_MAX_MONTH;
  return clean <= effectiveMax;
}

/**
 * Returns true if an invoice belongs to a locked historical/closed period
 * and therefore cannot be edited by any user.
 */
export function isHistoricalLockedInvoice(
  inv: Partial<Invoice> | Record<string, any> | null | undefined,
  fallbackBillingMonth?: string | null,
  lockedUpToMonthOverride?: string | null,
  unlockedOverrides?: string[] | null
): boolean {
  const resolved =
    resolveInvoiceBillingMonth(inv) ||
    extractYearMonthFromDateValue(fallbackBillingMonth);
  if (Array.isArray(unlockedOverrides) && resolved && unlockedOverrides.includes(resolved)) {
    return false;
  }
  if ((inv as any)?.isPeriodLocked === true) {
    return true;
  }
  return isHistoricalLockedBillingMonth(resolved, lockedUpToMonthOverride, unlockedOverrides);
}

export interface DefaultInvoiceBillingMonthResult {
  yearMonth: string;
  year: number;
  monthIndex: number;
  isFirstTwoWeeksRule: boolean;
  advancedFromLockedPeriod: boolean;
}

/**
 * Computes the default billing month (`YYYY-MM`) when creating a new invoice:
 * - During days 1-14 of a month, defaults to the previous month.
 * - From day 15 onwards, defaults to the current month.
 * - If that candidate month is locked by the period-lock policy, advances
 *   month-by-month to the first unlocked month.
 */
export function resolveDefaultInvoiceBillingMonth(options?: {
  now?: Date;
  lockedUpToMonth?: string | null;
  unlockedOverrides?: string[] | null;
}): DefaultInvoiceBillingMonthResult {
  const now = options?.now ?? new Date();
  const isFirstTwoWeeksRule = now.getDate() <= 14;
  let year = now.getFullYear();
  let monthIndex = now.getMonth() - (isFirstTwoWeeksRule ? 1 : 0);
  if (monthIndex < 0) {
    year -= 1;
    monthIndex += 12;
  }

  let advancedFromLockedPeriod = false;
  for (let step = 0; step < 24; step++) {
    const ym = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
    if (
      !isHistoricalLockedBillingMonth(
        ym,
        options?.lockedUpToMonth,
        options?.unlockedOverrides
      )
    ) {
      return {
        yearMonth: ym,
        year,
        monthIndex,
        isFirstTwoWeeksRule,
        advancedFromLockedPeriod,
      };
    }
    advancedFromLockedPeriod = true;
    monthIndex += 1;
    if (monthIndex >= 12) {
      year += 1;
      monthIndex = 0;
    }
  }

  const fallbackYm = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  return {
    yearMonth: fallbackYm,
    year,
    monthIndex,
    isFirstTwoWeeksRule,
    advancedFromLockedPeriod,
  };
}
