import type { CustomerTerritoryTransfer, Lead, UserProfile } from '@/lib/types';

export interface CustomerTerritoryWindow {
  franchiseeId: string;
  franchiseeName: string;
  startYmd: string | null;
  endYmd: string | null;
  isCurrent: boolean;
  transfer?: CustomerTerritoryTransfer;
}

export interface CustomerBillingWindowResolution {
  role: 'current' | 'outgoing' | 'none';
  isSplitMonth: boolean;
  periodStartYmd: string;
  periodEndYmd: string;
  periodStartDmy: string;
  periodEndDmy: string;
  targetFranchiseeId: string;
  targetFranchiseeName: string;
  counterpartyFranchiseeName?: string;
  transfer?: CustomerTerritoryTransfer;
}

export function ymdToDmy(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!match) return ymd;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function getPreviousYmd(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!match) return ymd;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

export function getBillingMonthBounds(
  billingMonth: string
): { startYmd: string; endYmd: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(String(billingMonth || '').trim());
  if (!match) return null;
  const yr = Number(match[1]);
  const mo = Number(match[2]);
  if (!yr || mo < 1 || mo > 12) return null;
  const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
  return {
    startYmd: `${match[1]}-${match[2]}-01`,
    endYmd: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function getTodaySydneyYmd(): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function extractViewerFranchiseeIdentity(
  userProfile?: Partial<UserProfile> | null
): { ids: Set<string>; names: Set<string> } {
  const ids = new Set<string>();
  const names = new Set<string>();
  if (!userProfile) return { ids, names };

  const addId = (v: unknown) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (s) ids.add(s);
  };
  const addName = (v: unknown) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (s) names.add(s);
  };

  addId(userProfile.franchiseeId);
  addId(userProfile.franchiseeInternalId);
  addId((userProfile as any).activeFranchiseeId);
  addName(userProfile.franchisee);

  if (Array.isArray(userProfile.linkedFranchiseeIds)) {
    for (const id of userProfile.linkedFranchiseeIds) addId(id);
  }
  if (Array.isArray(userProfile.linkedFranchisees)) {
    for (const lf of userProfile.linkedFranchisees) {
      addId(lf?.franchiseeId);
      addName(lf?.franchiseeName);
    }
  }
  if (Array.isArray(userProfile.historicalFranchiseeIds)) {
    for (const id of userProfile.historicalFranchiseeIds) addId(id);
  }

  return { ids, names };
}

export function matchesFranchiseeIdentity(
  franchiseeId: unknown,
  franchiseeName: unknown,
  targetIds: Set<string>,
  targetNames: Set<string>
): boolean {
  const idNorm = String(franchiseeId ?? '').trim().toLowerCase();
  const nameNorm = String(franchiseeName ?? '').trim().toLowerCase();
  if (idNorm && targetIds.has(idNorm)) return true;
  if (nameNorm && targetNames.has(nameNorm)) return true;
  return false;
}

/**
 * Builds chronological territory ownership windows on a single customer (`companies/{id}`).
 * Returns [] if the customer has no `territoryHistory`.
 */
export function buildCustomerTerritoryWindows(
  company: Partial<Lead> & Record<string, any>
): CustomerTerritoryWindow[] {
  const history: CustomerTerritoryTransfer[] = Array.isArray(company?.territoryHistory)
    ? [...company.territoryHistory]
        .filter((t) => t && t.effectiveDate)
        .sort((a, b) => String(a.effectiveDate).localeCompare(String(b.effectiveDate)))
    : [];

  if (history.length === 0) return [];

  const windows: CustomerTerritoryWindow[] = [];
  for (let i = 0; i < history.length; i++) {
    const t = history[i];
    const prevEffective = i > 0 ? history[i - 1].effectiveDate : null;
    const lastDay = t.oldFranchiseeLastDay || getPreviousYmd(t.effectiveDate);
    windows.push({
      franchiseeId: String(t.fromFranchiseeId || '').trim(),
      franchiseeName: String(t.fromFranchiseeName || '').trim(),
      startYmd: prevEffective,
      endYmd: lastDay,
      isCurrent: false,
      transfer: t,
    });
  }

  const latest = history[history.length - 1];
  const currentId = String(
    company.franchisee_id ||
      company.franchiseeId ||
      company.franchiseeInternalId ||
      latest.toFranchiseeId ||
      ''
  ).trim();
  const currentName = String(
    company.franchisee || company.franchiseeName || latest.toFranchiseeName || ''
  ).trim();
  const currentStart = String(
    company.currentTerritoryStartDate || latest.effectiveDate || ''
  ).trim();

  windows.push({
    franchiseeId: currentId,
    franchiseeName: currentName,
    startYmd: currentStart || null,
    endYmd: null,
    isCurrent: true,
    transfer: latest,
  });

  return windows;
}

/**
 * Resolves whether a franchisee should see a customer in Customer Invoicing for `billingMonth`
 * and what exact [periodStart, periodEnd] window applies to them (supporting mid-month splits).
 */
export function resolveCustomerBillingWindowForFranchisee(
  company: Partial<Lead> & Record<string, any>,
  viewerIds: Set<string>,
  viewerNames: Set<string>,
  billingMonth: string
): CustomerBillingWindowResolution | null {
  const bounds = getBillingMonthBounds(billingMonth);
  if (!bounds) return null;

  const windows = buildCustomerTerritoryWindows(company);
  if (windows.length === 0) {
    const compId = String(
      company.franchisee_id || company.franchiseeId || company.franchiseeInternalId || ''
    ).trim();
    const compName = String(company.franchisee || company.franchiseeName || '').trim();
    if (!matchesFranchiseeIdentity(compId, compName, viewerIds, viewerNames)) {
      return null;
    }
    return {
      role: 'current',
      isSplitMonth: false,
      periodStartYmd: bounds.startYmd,
      periodEndYmd: bounds.endYmd,
      periodStartDmy: ymdToDmy(bounds.startYmd),
      periodEndDmy: ymdToDmy(bounds.endYmd),
      targetFranchiseeId: compId,
      targetFranchiseeName: compName,
    };
  }

  // Find windows for this viewer that overlap [bounds.startYmd, bounds.endYmd]
  const matching = windows.filter((w) => {
    if (!matchesFranchiseeIdentity(w.franchiseeId, w.franchiseeName, viewerIds, viewerNames)) {
      return false;
    }
    if (w.startYmd && w.startYmd > bounds.endYmd) return false;
    if (w.endYmd && w.endYmd < bounds.startYmd) return false;
    return true;
  });

  if (matching.length === 0) return null;

  // Prefer current window if somehow both matched (e.g. transferred back in same month)
  const chosen = matching.find((w) => w.isCurrent) || matching[matching.length - 1];
  const segStart =
    chosen.startYmd && chosen.startYmd > bounds.startYmd ? chosen.startYmd : bounds.startYmd;
  const segEnd =
    chosen.endYmd && chosen.endYmd < bounds.endYmd ? chosen.endYmd : bounds.endYmd;

  if (segStart > segEnd) return null;

  const isSplitMonth = segStart > bounds.startYmd || segEnd < bounds.endYmd;
  const counterparty = chosen.isCurrent
    ? chosen.transfer?.fromFranchiseeName
    : chosen.transfer?.toFranchiseeName;

  return {
    role: chosen.isCurrent ? 'current' : 'outgoing',
    isSplitMonth,
    periodStartYmd: segStart,
    periodEndYmd: segEnd,
    periodStartDmy: ymdToDmy(segStart),
    periodEndDmy: ymdToDmy(segEnd),
    targetFranchiseeId: chosen.franchiseeId,
    targetFranchiseeName: chosen.franchiseeName,
    counterpartyFranchiseeName: counterparty,
    transfer: chosen.transfer,
  };
}

/**
 * Checks if an outgoing franchisee had active days on `company` in `billingMonth`
 * (or within a lookback window when `billingMonth` is omitted).
 */
export function hasOutgoingTerritoryOverlapInMonth(
  company: Partial<Lead> & Record<string, any>,
  viewerIds: Set<string>,
  viewerNames: Set<string>,
  billingMonth?: string | null,
  lookbackStartYmd?: string | null
): boolean {
  const windows = buildCustomerTerritoryWindows(company);
  if (windows.length === 0) return false;

  const bounds = billingMonth ? getBillingMonthBounds(billingMonth) : null;

  return windows.some((w) => {
    if (w.isCurrent) return false;
    if (!matchesFranchiseeIdentity(w.franchiseeId, w.franchiseeName, viewerIds, viewerNames)) {
      return false;
    }
    if (bounds) {
      if (w.startYmd && w.startYmd > bounds.endYmd) return false;
      if (w.endYmd && w.endYmd < bounds.startYmd) return false;
      return true;
    }
    if (lookbackStartYmd && w.endYmd && w.endYmd < lookbackStartYmd) {
      return false;
    }
    return true;
  });
}
