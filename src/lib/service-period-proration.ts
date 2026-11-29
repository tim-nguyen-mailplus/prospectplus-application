import type { Lead, ServiceSelection } from '@/lib/types';
import {
  areSameServiceItem,
  deduplicateCompanyServices,
  resolveCanonicalServiceIdentity,
  type ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import { normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import { isLostCustomerOrLead, isSignedOrWonCompany } from '@/lib/lead-permissions';
import { isDashbackCustomer, isNpPrefixedCustomer } from '@/lib/special-customer-utils';

export interface ServiceHistorySnapshot {
  services?: ServiceSelection[];
  effectiveDate?: string | null;
  replacedAt?: string | null;
  replacedBy?: string | null;
  reason?: string | null;
  scfId?: string | null;
}

export interface ScheduledServiceChangeInput {
  services?: ServiceSelection[];
  effectiveDate?: string | null;
}

export interface ResolveServiceSegmentsInput {
  periodStart: string;
  periodEnd: string;
  currentServices?: ServiceSelection[];
  serviceHistory?: ServiceHistorySnapshot[];
  scheduledServiceChange?: ScheduledServiceChangeInput | null;
  catalog?: ServiceCatalogItem[];
  cancellationDate?: string | null;
}

export type ServiceSegmentTag =
  | 'previous_rate'
  | 'new_rate'
  | 'added'
  | 'cancelled'
  | 'modified';

export interface ResolvedServiceSegment {
  service: ServiceSelection;
  canonicalKey: string;
  segmentStartDate: string; // DD/MM/YYYY
  segmentEndDate: string; // DD/MM/YYYY
  segmentStartYmd: string; // YYYY-MM-DD
  segmentEndYmd: string; // YYYY-MM-DD
  isHistoricalSegment: boolean;
  isProratedSplit: boolean;
  isFutureScheduled?: boolean;
  segmentTag?: ServiceSegmentTag;
  itemDetailsLabel: string;
}

const MIN_YMD = '0000-01-01';
const MAX_YMD = '9999-12-31';

/**
 * Normalizes a date value (DD/MM/YYYY, YYYY-MM-DD, ISO string, or Firestore Timestamp)
 * into a YYYY-MM-DD calendar string in Australia/Sydney.
 */
export function normalizeDateToYmd(val: unknown): string | null {
  if (!val) return null;

  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      try {
        const d = (obj.toDate as () => Date)();
        if (!Number.isNaN(d.getTime())) {
          return d.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
        }
      } catch {
        return null;
      }
    }
    const secs =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
          ? obj._seconds
          : null;
    if (secs !== null) {
      const d = new Date(secs * 1000);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
      }
    }
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return val.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
    }
    return null;
  }

  const str = String(val).trim();
  if (!str) return null;

  // DD/MM/YYYY or D/M/YYYY
  const dmy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }

  // Exact YYYY-MM-DD prefix (treat as calendar date without timezone shifting)
  const ymdExact = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdExact) {
    return `${ymdExact[1]}-${ymdExact[2]}-${ymdExact[3]}`;
  }

  // ISO datetime string -> convert to Australia/Sydney calendar date
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  }

  return null;
}

export function ymdToDmy(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const dt = new Date(
    Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10) + deltaDays)
  );
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

function isFuelSurchargeService(s: ServiceSelection): boolean {
  const name = String(s?.name || (s as any)?.code || (s as any)?.service || '')
    .trim()
    .toLowerCase();
  return name.includes('fuel surcharge') || name === 'fuel_surcharge';
}

function getNormalizedFreqKey(freq: ServiceSelection['frequency']): string {
  const norm = normalizeFrequencyDays(freq);
  if (norm === 'Adhoc') return 'Adhoc';
  if (Array.isArray(norm)) return norm.join(',');
  return String(freq || '').trim();
}

function getServiceCanonicalKey(
  s: ServiceSelection,
  catalog: ServiceCatalogItem[]
): string {
  const identity = resolveCanonicalServiceIdentity(s, catalog);
  const key = (identity.itemId || identity.code || identity.netsuiteItemName || s.name || '')
    .trim()
    .toLowerCase();
  return key || String(s.name || '').trim().toLowerCase();
}

interface TimelineWindow {
  startYmd: string;
  endYmd: string;
  services: ServiceSelection[];
  isFinalActiveWindow: boolean;
  isFutureScheduled: boolean;
}

interface RawSlice {
  service: ServiceSelection;
  canonicalKey: string;
  startYmd: string;
  endYmd: string;
  isFinalActiveWindow: boolean;
  isFutureScheduled: boolean;
}

/**
 * Reconstructs effective-dated service billing segments within [periodStart, periodEnd]
 * from currentServices, serviceHistory, and any scheduledServiceChange.
 *
 * Handles:
 * - Mid-month rate changes (produces Old Rate segment + New Rate segment)
 * - Mid-month frequency changes
 * - Mid-month service additions (prorated from effective startDate)
 * - Mid-month service deletions/cancellations (prorated up to day before removal)
 * - Multiple changes within the same billing month
 * - Subsequent months (old rates and cancelled services automatically excluded)
 */
export function resolveServiceBillingSegments(
  input: ResolveServiceSegmentsInput
): ResolvedServiceSegment[] {
  const periodStartYmd = normalizeDateToYmd(input.periodStart);
  const periodEndYmd = normalizeDateToYmd(input.periodEnd);

  if (!periodStartYmd || !periodEndYmd || periodStartYmd > periodEndYmd) {
    return [];
  }

  const catalog = input.catalog || [];
  const currentServices = Array.isArray(input.currentServices) ? input.currentServices : [];
  const cancellationYmd = input.cancellationDate
    ? normalizeDateToYmd(input.cancellationDate)
    : null;

  if (cancellationYmd && cancellationYmd < periodStartYmd) {
    return [];
  }

  const effectivePeriodEndYmd =
    cancellationYmd && cancellationYmd < periodEndYmd ? cancellationYmd : periodEndYmd;
  const isCancelledBeforePeriodEnd = Boolean(
    cancellationYmd && cancellationYmd < periodEndYmd
  );

  // 1. Collect valid history transitions sorted chronologically (oldest -> newest)
  const historyTransitions = (Array.isArray(input.serviceHistory) ? input.serviceHistory : [])
    .filter((h) => h && Array.isArray(h.services))
    .map((h, idx) => {
      const transitionYmd =
        normalizeDateToYmd(h.effectiveDate) || normalizeDateToYmd(h.replacedAt);
      const replacedAtMs = h.replacedAt ? Date.parse(String(h.replacedAt)) || 0 : 0;
      return {
        idx,
        transitionYmd,
        replacedAtMs,
        services: h.services || [],
      };
    })
    .filter((h): h is { idx: number; transitionYmd: string; replacedAtMs: number; services: ServiceSelection[] } =>
      Boolean(h.transitionYmd)
    )
    .sort((a, b) => {
      if (a.transitionYmd !== b.transitionYmd) {
        return a.transitionYmd.localeCompare(b.transitionYmd);
      }
      if (a.replacedAtMs !== b.replacedAtMs) {
        return a.replacedAtMs - b.replacedAtMs;
      }
      // If both happened on the exact same date without timestamps, preserve reverse-chronological input order reversed
      return b.idx - a.idx;
    });

  // 2. Build contiguous timeline windows from history -> currentServices -> scheduledServiceChange
  const windows: TimelineWindow[] = [];
  let cursorStart = MIN_YMD;

  for (const h of historyTransitions) {
    const windowEnd = addDaysYmd(h.transitionYmd, -1);
    if (cursorStart <= windowEnd) {
      windows.push({
        startYmd: cursorStart,
        endYmd: windowEnd,
        services: h.services,
        isFinalActiveWindow: false,
        isFutureScheduled: false,
      });
    }
    if (h.transitionYmd > cursorStart) {
      cursorStart = h.transitionYmd;
    }
  }

  const sched = input.scheduledServiceChange;
  const schedYmd = sched?.effectiveDate ? normalizeDateToYmd(sched.effectiveDate) : null;
  const hasFutureScheduled =
    Boolean(schedYmd) &&
    Array.isArray(sched?.services) &&
    sched!.services!.length > 0 &&
    schedYmd! >= cursorStart;

  if (hasFutureScheduled && schedYmd) {
    const preSchedEnd = addDaysYmd(schedYmd, -1);
    if (cursorStart <= preSchedEnd) {
      windows.push({
        startYmd: cursorStart,
        endYmd: preSchedEnd,
        services: currentServices,
        isFinalActiveWindow: false,
        isFutureScheduled: false,
      });
    }
    windows.push({
      startYmd: schedYmd,
      endYmd: MAX_YMD,
      services: sched!.services!,
      isFinalActiveWindow: true,
      isFutureScheduled: true,
    });
  } else {
    windows.push({
      startYmd: cursorStart,
      endYmd: MAX_YMD,
      services: currentServices,
      isFinalActiveWindow: true,
      isFutureScheduled: false,
    });
  }

  // 3. Intersect windows with [periodStartYmd, effectivePeriodEndYmd] and extract per-service slices
  const slicesByService = new Map<string, RawSlice[]>();
  const serviceOrder: string[] = [];

  for (const win of windows) {
    const overlapStart = win.startYmd > periodStartYmd ? win.startYmd : periodStartYmd;
    const overlapEnd =
      win.endYmd < effectivePeriodEndYmd ? win.endYmd : effectivePeriodEndYmd;

    if (overlapStart > overlapEnd) continue;

    const dedupedWinServices = deduplicateCompanyServices(win.services, catalog).filter(
      (s) => !isFuelSurchargeService(s)
    );

    for (const svc of dedupedWinServices) {
      const svcStartYmd = svc.startDate ? normalizeDateToYmd(svc.startDate) : null;
      const svcEndYmd = svc.endDate ? normalizeDateToYmd(svc.endDate) : null;

      const clippedStart =
        svcStartYmd && svcStartYmd > overlapStart ? svcStartYmd : overlapStart;
      const clippedEnd =
        svcEndYmd && svcEndYmd < overlapEnd ? svcEndYmd : overlapEnd;

      if (clippedStart > clippedEnd) continue;

      const canonicalKey = getServiceCanonicalKey(svc, catalog);
      if (!slicesByService.has(canonicalKey)) {
        slicesByService.set(canonicalKey, []);
        serviceOrder.push(canonicalKey);
      }

      slicesByService.get(canonicalKey)!.push({
        service: svc,
        canonicalKey,
        startYmd: clippedStart,
        endYmd: clippedEnd,
        isFinalActiveWindow: win.isFinalActiveWindow,
        isFutureScheduled: win.isFutureScheduled,
      });
    }
  }

  // Determine which canonical keys are present in currentServices (for historical flag accuracy)
  const activeCurrentKeys = new Set(
    deduplicateCompanyServices(currentServices, catalog)
      .filter((s) => !isFuelSurchargeService(s))
      .map((s) => getServiceCanonicalKey(s, catalog))
  );

  // 4. Merge adjacent identical slices per service and emit ResolvedServiceSegment[]
  const results: ResolvedServiceSegment[] = [];

  for (const key of serviceOrder) {
    const rawSlices = slicesByService.get(key) || [];
    rawSlices.sort((a, b) => a.startYmd.localeCompare(b.startYmd));

    const merged: RawSlice[] = [];
    for (const slice of rawSlices) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        addDaysYmd(prev.endYmd, 1) === slice.startYmd &&
        Number(prev.service.rate || 0) === Number(slice.service.rate || 0) &&
        getNormalizedFreqKey(prev.service.frequency) ===
          getNormalizedFreqKey(slice.service.frequency)
      ) {
        prev.endYmd = slice.endYmd;
        prev.isFinalActiveWindow = slice.isFinalActiveWindow;
        prev.isFutureScheduled = prev.isFutureScheduled || slice.isFutureScheduled;
        prev.service = slice.service;
      } else {
        merged.push({ ...slice });
      }
    }

    const totalSegments = merged.length;
    const isInCurrentServices = activeCurrentKeys.has(key);

    merged.forEach((seg, idx) => {
      const dmyStart = ymdToDmy(seg.startYmd);
      const dmyEnd = ymdToDmy(seg.endYmd);
      const isProratedSplit =
        seg.startYmd > periodStartYmd || seg.endYmd < periodEndYmd;

      const hasNextSegment = idx < totalSegments - 1;
      const hasPrevSegment = idx > 0;
      const endedBeforePeriodEnd = seg.endYmd < periodEndYmd;
      const startedAfterPeriodStart = seg.startYmd > periodStartYmd;

      let segmentTag: ServiceSegmentTag | undefined;
      let itemDetailsLabel = '';

      if (hasNextSegment) {
        const nextSeg = merged[idx + 1];
        const rateChanged =
          Number(seg.service.rate || 0) !== Number(nextSeg.service.rate || 0);
        segmentTag = rateChanged ? 'previous_rate' : 'modified';
        itemDetailsLabel = `${dmyStart} - ${dmyEnd} (${
          rateChanged ? 'Previous Rate' : 'Previous Schedule'
        })`;
      } else if (isCancelledBeforePeriodEnd && cancellationYmd && seg.endYmd === cancellationYmd) {
        segmentTag = 'cancelled';
        if (hasPrevSegment) {
          const prevSeg = merged[idx - 1];
          const rateChanged =
            Number(seg.service.rate || 0) !== Number(prevSeg.service.rate || 0);
          itemDetailsLabel = `${dmyStart} - ${dmyEnd} (${
            rateChanged ? 'New Rate' : 'Updated Schedule'
          } · Last Day ${dmyEnd})`;
        } else {
          itemDetailsLabel = `${dmyStart} - ${dmyEnd} (Cancelled · Last Day ${dmyEnd})`;
        }
      } else if (hasPrevSegment) {
        const prevSeg = merged[idx - 1];
        const rateChanged =
          Number(seg.service.rate || 0) !== Number(prevSeg.service.rate || 0);
        segmentTag = rateChanged ? 'new_rate' : 'modified';
        itemDetailsLabel = `${dmyStart} - ${dmyEnd} (${
          rateChanged ? 'New Rate' : 'Updated Schedule'
        })`;
      } else if (endedBeforePeriodEnd && !isInCurrentServices) {
        segmentTag = 'cancelled';
        itemDetailsLabel = `${dmyStart} - ${dmyEnd} (Ended ${dmyEnd})`;
      } else if (endedBeforePeriodEnd && isInCurrentServices) {
        segmentTag = 'cancelled';
        itemDetailsLabel = `${dmyStart} - ${dmyEnd} (Ended ${dmyEnd})`;
      } else if (startedAfterPeriodStart) {
        segmentTag = 'added';
        itemDetailsLabel = `${dmyStart} - ${dmyEnd} (Started ${dmyStart})`;
      }

      const isHistoricalSegment =
        hasNextSegment ||
        (isCancelledBeforePeriodEnd && cancellationYmd === seg.endYmd) ||
        (endedBeforePeriodEnd && !seg.isFutureScheduled);

      results.push({
        service: seg.service,
        canonicalKey: seg.canonicalKey,
        segmentStartDate: dmyStart,
        segmentEndDate: dmyEnd,
        segmentStartYmd: seg.startYmd,
        segmentEndYmd: seg.endYmd,
        isHistoricalSegment,
        isProratedSplit,
        isFutureScheduled: seg.isFutureScheduled,
        segmentTag,
        itemDetailsLabel,
      });
    });
  }

  return results;
}

/**
 * Helper to check if two services match canonically (re-exported for convenience).
 */
export function isSameCanonicalService(
  a: ServiceSelection,
  b: ServiceSelection,
  catalog: ServiceCatalogItem[] = []
): boolean {
  return areSameServiceItem(a, b, catalog);
}

/**
 * Resolves a customer's effective last day of service (YYYY-MM-DD in Australia/Sydney)
 * from cancellation metadata on the company/lead document.
 */
export function resolveCompanyCancellationYmd(
  company?: Partial<Lead> | Record<string, any> | null
): string | null {
  if (!company) return null;
  const raw = company as Record<string, any>;

  const explicitCandidates = [
    raw.trueServiceCancellationDate,
    raw.scheduledCancellation?.cancellationDate,
    raw.cancellationDate,
    raw.cancellationdate,
    raw.serviceCancelledOnDate,
  ];

  for (const candidate of explicitCandidates) {
    const ymd = normalizeDateToYmd(candidate);
    if (ymd) return ymd;
  }

  if (isLostCustomerOrLead(company as Partial<Lead>)) {
    const processedYmd = normalizeDateToYmd(raw.cancellationProcessedAt);
    if (processedYmd) return processedYmd;
  }

  return null;
}

/**
 * Determines whether a company should appear in the Customer Invoicing list
 * for a given billing month (`YYYY-MM`).
 *
 * - Active (`Signed` / `Won`) customers are always eligible.
 * - Cancelled (`Lost` / `Lost Customer`) customers are eligible for `billingMonth`
 *   if they were an active customer (not a cold outbound `Lost` prospect) and their
 *   last day of service falls on or after the 1st of `billingMonth`.
 */
export function isEligibleCustomerForBillingMonth(
  company: Partial<Lead> | Record<string, any> | null | undefined,
  billingMonth?: string | null
): boolean {
  if (!company) return false;
  if (isSignedOrWonCompany(company as Partial<Lead>)) return true;

  if (!billingMonth || !/^\d{4}-\d{2}$/.test(billingMonth.trim())) {
    return false;
  }

  if (!isLostCustomerOrLead(company as Partial<Lead>)) {
    return false;
  }

  const raw = company as Record<string, any>;
  const statusStr = String(raw.status || '').toLowerCase().trim();
  const customerStatusStr = String(raw.customerStatus || '').toLowerCase().trim();
  const hasServices = Array.isArray(raw.services) && raw.services.length > 0;
  const hasServiceHistory =
    Array.isArray(raw.serviceHistory) && raw.serviceHistory.length > 0;
  const isExplicitLostCustomer =
    customerStatusStr === 'lost customer' ||
    statusStr === 'lost customer' ||
    customerStatusStr === 'customer lost' ||
    statusStr === 'customer lost';
  const hasCancellationProcessing = Boolean(
    raw.trueServiceCancellationDate ||
      raw.cancellationProcessedAt ||
      raw.serviceCancelledOnDate
  );

  // Exclude cold outbound prospects (e.g. Unqualified / Email Brush Off / Lost without ever signing)
  if (!hasServices && !hasServiceHistory && !isExplicitLostCustomer && !hasCancellationProcessing) {
    return false;
  }

  const cancellationYmd = resolveCompanyCancellationYmd(company);
  if (!cancellationYmd) return false;

  const monthStartYmd = `${billingMonth.trim()}-01`;
  return cancellationYmd >= monthStartYmd;
}

export interface CustomerQueueItem {
  id: string;
  companyName: string;
  entityId?: string;
  isInvoiced?: boolean;
  isEligible?: boolean;
  isCancelled?: boolean;
  cancellationYmd?: string | null;
  isDashback?: boolean;
  isNpCustomer?: boolean;
}

/**
 * Builds a queue item for the sequential invoicing workbench, capturing
 * cancellation and billing-month eligibility so ineligible/cancelled accounts
 * can be surfaced clearly and skipped by Next Uninvoiced.
 */
export function buildCustomerQueueItem(
  company: Partial<Lead> & { id: string },
  isInvoiced: boolean,
  billingMonth?: string | null
): CustomerQueueItem {
  const raw = company as Record<string, any>;
  const cancellationYmd = resolveCompanyCancellationYmd(company);
  const isCancelled = isLostCustomerOrLead(company as Partial<Lead>);
  const isEligible =
    isSignedOrWonCompany(company as Partial<Lead>) ||
    isEligibleCustomerForBillingMonth(
      company,
      billingMonth || (cancellationYmd ? cancellationYmd.slice(0, 7) : undefined)
    );

  return {
    id: company.id,
    companyName: company.companyName || 'Unknown Customer',
    entityId: String(
      raw.entityId || raw.prospectPlusId || raw.internalId || raw.internalid || company.id
    ),
    isInvoiced,
    isEligible,
    isCancelled,
    cancellationYmd,
    isDashback: isDashbackCustomer(company),
    isNpCustomer: isNpPrefixedCustomer(company),
  };
}
