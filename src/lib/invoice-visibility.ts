import { isFranchiseeRole } from '@/lib/lead-permissions';
import {
  buildCustomerTerritoryWindows,
  extractViewerFranchiseeIdentity,
  matchesFranchiseeIdentity,
} from '@/lib/customer-territory-transfer';
import type { Franchisee, Invoice, Lead, UserProfile } from '@/lib/types';

export interface OwnershipDateWindow {
  startYmd: string | null;
  endYmd: string | null;
}

export interface OwnershipVisibilityResult {
  restricted: boolean;
  windows: OwnershipDateWindow[];
}

export interface FranchiseeOwnershipRecord {
  id?: string;
  internalId?: string;
  name?: string;
  currentOwnerUserId?: string;
  currentOwnerStartDate?: string;
  ownershipHistory?: Franchisee['ownershipHistory'];
}

/**
 * Normalizes an invoice date or ownership boundary date into YYYY-MM-DD.
 * Supports YYYY-MM-DD, DD/MM/YYYY, D/M/YYYY, and ISO timestamps (converted
 * to Australia/Sydney calendar date so midnight UTC boundaries never shift).
 */
export function normalizeToYmd(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  // Firestore Timestamp-like object
  if (typeof value === 'object' && value !== null && typeof (value as any).toDate === 'function') {
    const d: Date = (value as any).toDate();
    if (!isNaN(d.getTime())) {
      return formatSydneyYmd(d);
    }
    return null;
  }

  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : formatSydneyYmd(value);
  }

  const raw = String(value).trim();
  if (!raw) return null;

  // Exact YYYY-MM-DD prefix (date-only string)
  const ymdOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdOnly) {
    return `${ymdOnly[1]}-${ymdOnly[2]}-${ymdOnly[3]}`;
  }

  // DD/MM/YYYY or D/M/YYYY (Australian NetSuite / UI format)
  const dmyMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s.*)?$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3].length === 2 ? `20${dmyMatch[3]}` : dmyMatch[3];
    if (/^\d{4}$/.test(year) && Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31) {
      return `${year}-${month}-${day}`;
    }
  }

  // ISO timestamp with time component (e.g. 2026-12-07T06:43:04.000Z)
  if (/^\d{4}-\d{2}-\d{2}[T\s]/.test(raw)) {
    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) {
      return formatSydneyYmd(parsed);
    }
    return raw.slice(0, 10);
  }

  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    return formatSydneyYmd(parsed);
  }

  return null;
}

function formatSydneyYmd(date: Date): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Australia/Sydney',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Head Office / Admin / Finance / non-franchisee roles always have unrestricted
 * visibility across all invoices regardless of ownership history.
 */
export function isUnrestrictedInvoiceViewer(
  userProfile: Partial<UserProfile> | null | undefined
): boolean {
  if (!userProfile) return false;
  return !isFranchiseeRole(userProfile);
}

function matchesHistoryEntryForUser(
  entry: NonNullable<Franchisee['ownershipHistory']>[number],
  uid: string,
  emailLower: string
): boolean {
  const entryUid = String(entry.userId || '').trim();
  if (entryUid && entryUid !== 'unknown') {
    if (uid && entryUid === uid) return true;
    // If the history entry belongs to a different known UID, do not match via sharedEmail.
    if (uid && entryUid !== uid) {
      const personal = String(entry.personalEmail || '').trim().toLowerCase();
      return Boolean(emailLower && personal && personal === emailLower);
    }
  }
  if (emailLower) {
    const personal = String(entry.personalEmail || '').trim().toLowerCase();
    if (personal && personal === emailLower) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the date windows during which `userProfile` is allowed to view
 * invoices for a given `franchisee` record.
 *
 * Rules:
 * 1. Non-franchisee (Head Office / Admin / Finance) -> unrestricted.
 * 2. Franchisee with no ownershipHistory and no currentOwnerStartDate -> unrestricted
 *    (preserves normal behavior for territories that never changed hands).
 * 3. Current owner with a matching open-ended ownershipHistory entry (or inferred
 *    startDate from prior owner's endDate / currentOwnerStartDate) ->
 *    invoices dated >= startDate.
 * 4. Former owner (via ownershipHistory match or historicalFranchiseeIds) ->
 *    invoices dated <= endDate (and >= startDate if recorded).
 */
export function getOwnershipVisibilityForFranchisee(
  userProfile: Partial<UserProfile> | null | undefined,
  franchisee: FranchiseeOwnershipRecord | null | undefined
): OwnershipVisibilityResult {
  if (!userProfile) {
    return { restricted: true, windows: [] };
  }
  if (isUnrestrictedInvoiceViewer(userProfile)) {
    return { restricted: false, windows: [] };
  }
  if (!franchisee) {
    return { restricted: false, windows: [] };
  }

  const history = Array.isArray(franchisee.ownershipHistory)
    ? franchisee.ownershipHistory
    : [];
  const explicitCurrentStart = normalizeToYmd(franchisee.currentOwnerStartDate);

  if (history.length === 0 && !explicitCurrentStart) {
    return { restricted: false, windows: [] };
  }

  const uid = String(userProfile.uid || '').trim();
  const emailLower = String(userProfile.email || '').trim().toLowerCase();
  const currentOwnerUid = String(franchisee.currentOwnerUserId || '').trim();
  const isCurrentOwner = Boolean(uid && currentOwnerUid && uid === currentOwnerUid);

  const windows: OwnershipDateWindow[] = [];

  for (const entry of history) {
    if (matchesHistoryEntryForUser(entry, uid, emailLower)) {
      const startYmd = normalizeToYmd(entry.startDate);
      const endYmd = normalizeToYmd(entry.endDate);
      if (startYmd || endYmd) {
        windows.push({ startYmd, endYmd });
      }
    }
  }

  // If this user is the current owner and doesn't already have an open-ended
  // (endYmd === null) window in ownershipHistory, derive their start date from
  // currentOwnerStartDate or the latest endDate of prior owners.
  const hasOpenWindow = windows.some((w) => w.endYmd === null);
  if (isCurrentOwner && !hasOpenWindow) {
    let derivedStart = explicitCurrentStart;
    if (!derivedStart && history.length > 0) {
      const priorEndDates = history
        .map((h) => normalizeToYmd(h.endDate))
        .filter((d): d is string => Boolean(d))
        .sort();
      if (priorEndDates.length > 0) {
        derivedStart = priorEndDates[priorEndDates.length - 1];
      }
    }
    if (derivedStart) {
      windows.push({ startYmd: derivedStart, endYmd: null });
    } else {
      // Current owner with no recorded handover date -> unrestricted
      return { restricted: false, windows: [] };
    }
  }

  // Former owner linked via historicalFranchiseeIds whose uid/email didn't match
  // an ownershipHistory record directly (e.g. legacy 'unknown' userId):
  // cap visibility at the latest recorded endDate so post-takeover invoices never leak.
  if (windows.length === 0 && !isCurrentOwner && history.length > 0) {
    const franchiseeIds = new Set(
      [franchisee.id, franchisee.internalId]
        .filter(Boolean)
        .map((v) => String(v).trim().toLowerCase())
    );
    const historicalIds = Array.isArray(userProfile.historicalFranchiseeIds)
      ? userProfile.historicalFranchiseeIds.map((v) => String(v).trim().toLowerCase())
      : [];
    const isHistoricalHolder = historicalIds.some((id) => franchiseeIds.has(id));
    if (isHistoricalHolder) {
      const endDates = history
        .map((h) => normalizeToYmd(h.endDate))
        .filter((d): d is string => Boolean(d))
        .sort();
      if (endDates.length > 0) {
        windows.push({ startYmd: null, endYmd: endDates[endDates.length - 1] });
      }
    }
  }

  return { restricted: true, windows };
}

export function extractFinancialRecordDate(record: Record<string, any>): string | null {
  return normalizeToYmd(
    record.invoiceDate ||
      record.creditMemoDate ||
      record.creditDate ||
      record.paymentDate ||
      record.billDate ||
      record.tranDate ||
      record.date ||
      record.createdAt
  );
}

export function isInvoiceVisibleForWindows(
  invoice: Partial<Invoice> & Record<string, any>,
  visibility: OwnershipVisibilityResult
): boolean {
  if (!visibility.restricted) return true;
  if (visibility.windows.length === 0) return false;

  const invYmd = extractFinancialRecordDate(invoice);
  if (!invYmd) return false;

  return visibility.windows.some((w) => {
    if (w.startYmd && invYmd < w.startYmd) return false;
    if (w.endYmd && invYmd > w.endYmd) return false;
    return true;
  });
}

function findMatchingFranchisee(
  franchisees: FranchiseeOwnershipRecord[],
  franchiseeId?: string | number | null,
  franchiseeName?: string | null
): FranchiseeOwnershipRecord | undefined {
  const idNorm = franchiseeId !== undefined && franchiseeId !== null ? String(franchiseeId).trim().toLowerCase() : '';
  const nameNorm = franchiseeName ? String(franchiseeName).trim().toLowerCase() : '';

  if (idNorm) {
    const byId = franchisees.find(
      (f) =>
        (f.id && String(f.id).trim().toLowerCase() === idNorm) ||
        (f.internalId && String(f.internalId).trim().toLowerCase() === idNorm)
    );
    if (byId) return byId;
  }

  if (nameNorm) {
    const byName = franchisees.find(
      (f) => f.name && String(f.name).trim().toLowerCase() === nameNorm
    );
    if (byName) return byName;
  }

  return undefined;
}

/**
 * Filters a list of invoices for a viewer based on franchisee ownershipHistory.
 */
export function filterInvoicesByOwnershipPeriod<T extends Record<string, any>>(
  invoices: T[],
  userProfile: Partial<UserProfile> | null | undefined,
  franchisees: FranchiseeOwnershipRecord[],
  companyOrLead?: Partial<Lead> & Record<string, any>
): T[] {
  if (!Array.isArray(invoices) || invoices.length === 0) return invoices;
  if (isUnrestrictedInvoiceViewer(userProfile)) return invoices;
  if (!Array.isArray(franchisees) || franchisees.length === 0) return invoices;

  const companyFranId =
    companyOrLead?.franchisee_id ||
    companyOrLead?.franchiseeId ||
    companyOrLead?.franchiseeInternalId;
  const companyFranName =
    companyOrLead?.franchisee || companyOrLead?.franchiseeName;

  const companyFranchisee = companyOrLead
    ? findMatchingFranchisee(franchisees, companyFranId, companyFranName)
    : undefined;

  const customerTerritoryWindows = companyOrLead
    ? buildCustomerTerritoryWindows(companyOrLead)
    : [];
  const viewerIdentity = extractViewerFranchiseeIdentity(userProfile);
  const viewerCustomerWindows =
    customerTerritoryWindows.length > 0
      ? customerTerritoryWindows.filter((w) =>
          matchesFranchiseeIdentity(
            w.franchiseeId,
            w.franchiseeName,
            viewerIdentity.ids,
            viewerIdentity.names
          )
        )
      : [];

  const isVisibleForCustomerTerritory = (record: Record<string, any>): boolean => {
    if (customerTerritoryWindows.length === 0) return true;
    if (viewerCustomerWindows.length === 0) return false;

    const recFranId = record.franchiseeId || record.franchisee_id;
    const recFranName = record.franchiseeName || record.franchisee;
    if (recFranId || recFranName) {
      return viewerCustomerWindows.some((w) =>
        matchesFranchiseeIdentity(
          recFranId,
          recFranName,
          new Set(w.franchiseeId ? [w.franchiseeId.toLowerCase()] : []),
          new Set(w.franchiseeName ? [w.franchiseeName.toLowerCase()] : [])
        )
      );
    }

    const recYmd = extractFinancialRecordDate(record);
    if (!recYmd) return false;
    return viewerCustomerWindows.some((w) => {
      if (w.startYmd && recYmd < w.startYmd) return false;
      if (w.endYmd && recYmd > w.endYmd) return false;
      return true;
    });
  };

  const visibilityCache = new Map<string, OwnershipVisibilityResult>();
  const getVisibility = (fran: FranchiseeOwnershipRecord | undefined): OwnershipVisibilityResult => {
    if (!fran) return { restricted: false, windows: [] };
    const key = String(fran.internalId || fran.id || fran.name || '');
    const cached = visibilityCache.get(key);
    if (cached) return cached;
    const res = getOwnershipVisibilityForFranchisee(userProfile, fran);
    visibilityCache.set(key, res);
    return res;
  };

  return invoices
    .filter((inv) => {
      if (!isVisibleForCustomerTerritory(inv)) return false;
      const invFran =
        companyFranchisee ||
        findMatchingFranchisee(
          franchisees,
          inv.franchiseeId || inv.franchisee_id,
          inv.franchiseeName || inv.franchisee
        );
      const visibility = getVisibility(invFran);
      return isInvoiceVisibleForWindows(inv, visibility);
    })
    .map((inv) => {
      const invFran =
        companyFranchisee ||
        findMatchingFranchisee(
          franchisees,
          inv.franchiseeId || inv.franchisee_id,
          inv.franchiseeName || inv.franchisee
        );
      const visibility = getVisibility(invFran);
      const hasCustomerRestriction = customerTerritoryWindows.length > 0;
      if (!visibility.restricted && !hasCustomerRestriction) return inv;

      const hasCreditMemos = Array.isArray((inv as any).creditMemos);
      const hasPayments = Array.isArray((inv as any).payments);
      if (!hasCreditMemos && !hasPayments) return inv;

      const filteredCreditMemos = hasCreditMemos
        ? (inv as any).creditMemos.filter(
            (cm: any) =>
              isVisibleForCustomerTerritory(cm || {}) &&
              isInvoiceVisibleForWindows(cm || {}, visibility)
          )
        : undefined;
      const filteredPayments = hasPayments
        ? (inv as any).payments.filter(
            (pm: any) =>
              isVisibleForCustomerTerritory(pm || {}) &&
              isInvoiceVisibleForWindows(pm || {}, visibility)
          )
        : undefined;

      return {
        ...inv,
        ...(hasCreditMemos ? { creditMemos: filteredCreditMemos } : {}),
        ...(hasPayments ? { payments: filteredPayments } : {}),
      };
    });
}

export interface BillOwnershipAttributionResult {
  franchiseeId: string;
  franchiseeName: string;
  ownerUserId?: string;
  isHistoricalOwner: boolean;
}

/**
 * Resolves the correct franchiseeId, franchiseeName, and ownerUserId for an
 * imported or auto-generated franchisee bill, ensuring historical invoices
 * (or bills tagged "Old <Franchisee>") are attributed to the former owner
 * even after the customer company has been moved to the new owner.
 */
export function resolveBillOwnershipAttribution(params: {
  franchisees: FranchiseeOwnershipRecord[];
  billFranchiseeName?: string;
  billFranchiseeId?: string;
  invoiceData?: Record<string, any>;
  companyData?: Record<string, any>;
  invoiceOrBillDate?: unknown;
  existingBillFranchiseeId?: string;
}): BillOwnershipAttributionResult {
  const {
    franchisees,
    billFranchiseeName = '',
    billFranchiseeId = '',
    invoiceData = {},
    companyData = {},
    invoiceOrBillDate,
    existingBillFranchiseeId = '',
  } = params;

  const cleanBillName = String(billFranchiseeName || '').trim();
  const cleanBillId = String(billFranchiseeId || '').trim();
  const invName = String(invoiceData.franchisee || invoiceData.franchiseeName || '').trim();
  const invId = String(
    invoiceData.franchiseeId || invoiceData.franchisee_id || invoiceData.franchiseeInternalId || ''
  ).trim();
  const compName = String(companyData.franchisee || companyData.franchiseeName || '').trim();
  const compId = String(
    companyData.franchisee_id || companyData.franchiseeId || companyData.franchiseeInternalId || ''
  ).trim();

  const isExplicitOldName = /^old\s+/i.test(cleanBillName);
  const baseBillName = isExplicitOldName ? cleanBillName.replace(/^old\s+/i, '').trim() : cleanBillName;
  const differsFromCompany = Boolean(
    cleanBillName &&
      compName &&
      baseBillName.toLowerCase() !== compName.toLowerCase()
  );
  const skipCompanyFallback = isExplicitOldName || differsFromCompany;

  const franchiseeName =
    cleanBillName || invName || (!skipCompanyFallback ? compName : '') || compName || '';

  const matchedFran =
    findMatchingFranchisee(
      franchisees,
      cleanBillId || invId || (!skipCompanyFallback ? compId : ''),
      baseBillName || invName || (!skipCompanyFallback ? compName : '')
    ) ||
    findMatchingFranchisee(franchisees, compId, compName);

  const recordYmd = normalizeToYmd(
    invoiceOrBillDate ?? invoiceData.invoiceDate ?? invoiceData.tranDate
  );

  let matchedHistoryEntry:
    | NonNullable<Franchisee['ownershipHistory']>[number]
    | undefined;
  let isHistoricalOwner = false;

  if (matchedFran && Array.isArray(matchedFran.ownershipHistory) && matchedFran.ownershipHistory.length > 0) {
    const closedEntries = matchedFran.ownershipHistory.filter((h) => Boolean(normalizeToYmd(h.endDate)));

    if (recordYmd) {
      // If explicit "Old ..." or date matches a closed (former owner) period, prefer the former owner
      const matchingClosed = closedEntries.find((h) => {
        const s = normalizeToYmd(h.startDate);
        const e = normalizeToYmd(h.endDate);
        return (!s || recordYmd >= s) && (!e || recordYmd <= e);
      });
      if (matchingClosed) {
        matchedHistoryEntry = matchingClosed;
        isHistoricalOwner = true;
      } else if (!isExplicitOldName) {
        const matchingOpen = matchedFran.ownershipHistory.find((h) => {
          if (normalizeToYmd(h.endDate)) return false;
          const s = normalizeToYmd(h.startDate);
          return !s || recordYmd >= s;
        });
        if (matchingOpen) {
          matchedHistoryEntry = matchingOpen;
        }
      }
    }

    if (!matchedHistoryEntry && isExplicitOldName && closedEntries.length > 0) {
      matchedHistoryEntry = closedEntries[closedEntries.length - 1];
      isHistoricalOwner = true;
    }
  }

  let resolvedFranchiseeId =
    cleanBillId ||
    invId ||
    (!skipCompanyFallback ? compId : '') ||
    existingBillFranchiseeId ||
    '';

  if (!resolvedFranchiseeId && matchedFran) {
    resolvedFranchiseeId = String(matchedFran.internalId || matchedFran.id || '');
  }
  if (!resolvedFranchiseeId) {
    resolvedFranchiseeId = franchiseeName;
  }

  const ownerUserId =
    matchedHistoryEntry?.userId && matchedHistoryEntry.userId !== 'unknown'
      ? String(matchedHistoryEntry.userId)
      : !isHistoricalOwner && matchedFran?.currentOwnerUserId
        ? String(matchedFran.currentOwnerUserId)
        : undefined;

  return {
    franchiseeId: String(resolvedFranchiseeId || franchiseeName || ''),
    franchiseeName: String(franchiseeName || resolvedFranchiseeId || ''),
    ...(ownerUserId ? { ownerUserId } : {}),
    isHistoricalOwner,
  };
}
