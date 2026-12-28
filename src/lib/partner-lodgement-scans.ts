export type PartnerCourier = string;

export interface PartnerScanItem {
  id?: number;
  scan_type?: string;
  courier?: string;
  updated_at?: string;
  depot_id?: string;
  delivery_speed?: string;
  product_type?: string;
  delivery_zone?: string;
  receiver_name?: string;
  receiver_suburb?: string;
  state?: string;
  post_code?: string;
  address1?: string;
  address2?: string;
  email?: string;
  phone?: string;
  customer_ns_id?: string;
  operator_ns_id?: string;
  connote_number?: string;
  futile_reason?: string;
}

export interface PartnerPackageInput {
  code: string;
  connote_number?: string;
  connote_numbers?: string[];
  manifested_at?: string | null;
  weight?: string;
  sync_date?: string;
  scans?: PartnerScanItem[];
  real_time_status?: {
    status?: string;
    updated_at?: string;
    first_external_scan_at?: string | null;
    delivered?: boolean;
    estimated_delivery_date?: string | null;
    last_location?: string | null;
    manual?: boolean;
    manual_note?: string | null;
    marked_by?: string | null;
  } | null;
  ghost_parcel?: {
    is_ghost?: boolean;
    marked_at?: string;
    marked_by?: string | null;
    note?: string | null;
  } | null;
  operator_ns_id?: string;
  customer_ns_id?: string;
  franchisee_name?: string;
  customer_name?: string;
}

export interface PartnerLocationEntry {
  id: string;
  name: string;
}

export interface PartnerLodgementClassification {
  isPartnerLodged: boolean;
  hasMatchedPartnerLocation: boolean;
  isTgeOrStarTrack: boolean;
  isFutile: boolean;
  courier: PartnerCourier | null;
  partnerLocationId: string;
  partnerLocationName: string;
  lodgementDate: string | null;
  lodgementScan: PartnerScanItem | null;
  latestScan: PartnerScanItem | null;
  hasExternalScan: boolean;
}

/**
 * Normalizes a raw courier string into a clean display label.
 */
export function normalizePartnerCourier(courier?: string | null): PartnerCourier | null {
  if (!courier) return null;
  const trimmed = courier.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().replace(/[_-]+/g, ' ');
  if (normalized.includes('startrack') || normalized.includes('star track')) {
    return 'StarTrack';
  }
  if (
    normalized === 'tge' ||
    normalized.includes('tge') ||
    normalized.includes('team global express') ||
    normalized.includes('toll')
  ) {
    return 'TGE';
  }
  if (normalized.includes('australia post') || normalized.includes('aus post') || normalized === 'auspost') {
    return 'Australia Post';
  }
  return trimmed;
}

/**
 * Returns true if the package has been marked as a Ghost parcel.
 */
export function isGhostParcel(pkg: PartnerPackageInput): boolean {
  return Boolean(pkg.ghost_parcel?.is_ghost);
}

/**
 * Returns true if the package has a confirmed real-time external carrier scan event,
 * a manual scan event, or has been marked as a Ghost parcel.
 * Missing status, 'Unknown', or 'Shipping information approved...' (when not Ghost) indicate no external scan yet.
 */
export function hasExternalCarrierScan(pkg: PartnerPackageInput): boolean {
  if (isGhostParcel(pkg)) return true;
  const rawStatus = pkg.real_time_status?.status?.trim();
  if (!rawStatus) return false;
  const statusLower = rawStatus.toLowerCase();
  if (statusLower === 'unknown') return false;
  if (statusLower.includes('shipping information approved')) return false;
  return true;
}

/**
 * Classifies whether a package was lodged at a partner location for TGE or StarTrack,
 * and whether it has received any real-time external carrier scan event.
 */
export function classifyPartnerLodgementPackage(
  pkg: PartnerPackageInput,
  partnerLocationMap: Record<string, PartnerLocationEntry>
): PartnerLodgementClassification {
  const scans = Array.isArray(pkg.scans) ? pkg.scans : [];
  const sortedScans = [...scans].sort((a, b) => {
    const tA = a.updated_at ? new Date(a.updated_at).getTime() : 0;
    const tB = b.updated_at ? new Date(b.updated_at).getTime() : 0;
    return tB - tA;
  });

  const latestScan = sortedScans[0] || null;

  // Prefer an explicit Lodgement scan with a depot_id,
  // then any scan with a depot_id matching partner_locations,
  // then any scan with a non-empty depot_id (even if unmapped in partner_locations).
  const hasDepot = (s: PartnerScanItem) => Boolean(s.depot_id && String(s.depot_id).trim());
  const partnerScan =
    sortedScans.find(
      (s) =>
        hasDepot(s) &&
        Boolean(partnerLocationMap[String(s.depot_id).trim()]) &&
        (s.scan_type || '').toLowerCase().includes('lodgement')
    ) ||
    sortedScans.find(
      (s) => hasDepot(s) && (s.scan_type || '').toLowerCase().includes('lodgement')
    ) ||
    sortedScans.find((s) => hasDepot(s) && Boolean(partnerLocationMap[String(s.depot_id).trim()])) ||
    sortedScans.find((s) => hasDepot(s)) ||
    null;

  const partnerLocationId = partnerScan?.depot_id ? String(partnerScan.depot_id).trim() : '';
  const matchedLocation = partnerLocationId ? partnerLocationMap[partnerLocationId] : undefined;
  const hasMatchedPartnerLocation = Boolean(matchedLocation);
  const partnerLocationName = partnerLocationId
    ? matchedLocation?.name || `Unmapped Depot (${partnerLocationId})`
    : '';

  const courier =
    normalizePartnerCourier(partnerScan?.courier) ||
    normalizePartnerCourier(latestScan?.courier) ||
    sortedScans.map((s) => normalizePartnerCourier(s.courier)).find(Boolean) ||
    null;

  const isFutile =
    (latestScan?.scan_type || '').toLowerCase().includes('futile') ||
    (partnerScan?.scan_type || '').toLowerCase().includes('futile');

  return {
    isPartnerLodged: Boolean(partnerScan),
    hasMatchedPartnerLocation,
    isTgeOrStarTrack: courier !== null,
    isFutile,
    courier,
    partnerLocationId,
    partnerLocationName,
    lodgementDate: partnerScan?.updated_at || latestScan?.updated_at || pkg.sync_date || null,
    lodgementScan: partnerScan,
    latestScan,
    hasExternalScan: hasExternalCarrierScan(pkg),
  };
}

export interface PartnerLocationGroup<T extends { classification: PartnerLodgementClassification }> {
  partnerLocationId: string;
  partnerLocationName: string;
  hasMatchedPartnerLocation: boolean;
  totalCount: number;
  missingExternalCount: number;
  confirmedExternalCount: number;
  couriers: PartnerCourier[];
  latestLodgementDate: string | null;
  /** Items sorted with missing external carrier scans right on top, then newest lodgement first */
  items: T[];
}

/**
 * Sorts items so barcodes with NO external carrier scan appear first,
 * followed by newest lodgement date descending.
 */
export function sortItemsMissingExternalFirst<T extends { classification: PartnerLodgementClassification }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const missingA = a.classification.hasExternalScan ? 1 : 0;
    const missingB = b.classification.hasExternalScan ? 1 : 0;
    if (missingA !== missingB) return missingA - missingB;

    const tA = a.classification.lodgementDate ? new Date(a.classification.lodgementDate).getTime() : 0;
    const tB = b.classification.lodgementDate ? new Date(b.classification.lodgementDate).getTime() : 0;
    return tB - tA;
  });
}

/**
 * Groups classified partner-lodged items by partner location,
 * sorting locations with missing external scans to the top,
 * and sorting each location's items with missing external scans on top.
 */
export function groupPartnerLodgementsByLocation<T extends { classification: PartnerLodgementClassification }>(
  items: T[]
): PartnerLocationGroup<T>[] {
  const map = new Map<string, {
    partnerLocationId: string;
    partnerLocationName: string;
    hasMatchedPartnerLocation: boolean;
    couriers: Set<PartnerCourier>;
    items: T[];
  }>();

  for (const item of items) {
    const locId = item.classification.partnerLocationId || 'unknown';
    const locName = item.classification.partnerLocationName || 'Unknown Location';
    let group = map.get(locId);
    if (!group) {
      group = {
        partnerLocationId: locId,
        partnerLocationName: locName,
        hasMatchedPartnerLocation: item.classification.hasMatchedPartnerLocation,
        couriers: new Set<PartnerCourier>(),
        items: [],
      };
      map.set(locId, group);
    }
    if (item.classification.courier) {
      group.couriers.add(item.classification.courier);
    }
    group.items.push(item);
  }

  const groups: PartnerLocationGroup<T>[] = Array.from(map.values()).map((g) => {
    const sortedItems = sortItemsMissingExternalFirst(g.items);
    const missingExternalCount = sortedItems.filter((i) => !i.classification.hasExternalScan).length;
    const totalCount = sortedItems.length;
    const latestLodgementDate = sortedItems.reduce<string | null>((latest, cur) => {
      const curDate = cur.classification.lodgementDate;
      if (!curDate) return latest;
      if (!latest) return curDate;
      return new Date(curDate).getTime() > new Date(latest).getTime() ? curDate : latest;
    }, null);

    return {
      partnerLocationId: g.partnerLocationId,
      partnerLocationName: g.partnerLocationName,
      hasMatchedPartnerLocation: g.hasMatchedPartnerLocation,
      totalCount,
      missingExternalCount,
      confirmedExternalCount: totalCount - missingExternalCount,
      couriers: Array.from(g.couriers).sort(),
      latestLodgementDate,
      items: sortedItems,
    };
  });

  // Sort locations: highest missing external scan count first, then highest total count, then name
  return groups.sort((a, b) => {
    if (a.missingExternalCount !== b.missingExternalCount) {
      return b.missingExternalCount - a.missingExternalCount;
    }
    if (a.totalCount !== b.totalCount) {
      return b.totalCount - a.totalCount;
    }
    return a.partnerLocationName.localeCompare(b.partnerLocationName, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

export type SweepTimeSource = 'same_day_external_scan' | 'last_collected_lodgement' | 'none';
export type SweepDayStatus = 'swept' | 'missed' | 'awaiting';

export interface DailyPartnerSweepSummary {
  partnerLocationId: string;
  partnerLocationName: string;
  dayKey: string;
  sweepTime: string | null;
  sweepTimeSource: SweepTimeSource;
  sweepStatus: SweepDayStatus;
  isMissedSweep: boolean;
  totalLodged: number;
  externallyScannedCount: number;
  lateLodgementCount: number;
}

export interface ItemSweepEvaluation {
  dayKey: string | null;
  sweepTime: string | null;
  sweepTimeSource: SweepTimeSource;
  isLateLodgement: boolean;
  minutesAfterSweep: number | null;
  isMissedSweepDay: boolean;
  sweepStatus: SweepDayStatus;
}

const sydneyDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Australia/Sydney',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const sydneyHourFormatter = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Sydney',
  hour: 'numeric',
  hour12: false,
});

/**
 * Formats an ISO/date string to YYYY-MM-DD in Australia/Sydney timezone.
 */
export function toSydneyDateKey(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return sydneyDateFormatter.format(d);
}

/**
 * Returns true if the package has a genuine external carrier scan (not manual, not ghost).
 */
function hasRealCarrierExternalScan(pkg: PartnerPackageInput): boolean {
  if (isGhostParcel(pkg)) return false;
  if (pkg.real_time_status?.manual) return false;
  const rawStatus = pkg.real_time_status?.status?.trim();
  if (!rawStatus) return false;
  const statusLower = rawStatus.toLowerCase();
  if (statusLower === 'unknown') return false;
  if (statusLower.includes('shipping information approved')) return false;
  return true;
}

/**
 * Calculates daily external carrier sweep times per (partnerLocationId, Australia/Sydney day),
 * detects Missed Sweeps (past days or after 18:00 Sydney time with 0 external scans),
 * and marks barcodes lodged after the day's calculated sweep time as Late Lodgement.
 */
export function calculateDailyPartnerSweeps<
  T extends { pkg: PartnerPackageInput; classification: PartnerLodgementClassification }
>(
  items: T[],
  referenceNow: Date = new Date()
): {
  dailySummariesByKey: Map<string, DailyPartnerSweepSummary>;
  summariesByLocation: Map<string, DailyPartnerSweepSummary[]>;
  itemEvaluationsByCode: Map<string, ItemSweepEvaluation>;
} {
  const buckets = new Map<
    string,
    {
      partnerLocationId: string;
      partnerLocationName: string;
      dayKey: string;
      items: T[];
    }
  >();

  for (const item of items) {
    const locId = item.classification.partnerLocationId || 'unknown';
    const locName = item.classification.partnerLocationName || 'Unknown Location';
    const dayKey = toSydneyDateKey(item.classification.lodgementDate);
    if (!dayKey) continue;

    const bucketKey = `${locId}|${dayKey}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {
        partnerLocationId: locId,
        partnerLocationName: locName,
        dayKey,
        items: [],
      };
      buckets.set(bucketKey, bucket);
    }
    bucket.items.push(item);
  }

  const todayKey = sydneyDateFormatter.format(referenceNow);
  const currentSydneyHour = Number(sydneyHourFormatter.format(referenceNow)) || 0;

  const dailySummariesByKey = new Map<string, DailyPartnerSweepSummary>();
  const summariesByLocation = new Map<string, DailyPartnerSweepSummary[]>();
  const itemEvaluationsByCode = new Map<string, ItemSweepEvaluation>();

  for (const [bucketKey, bucket] of buckets.entries()) {
    const sameDayScanTimes: number[] = [];
    const scannedLodgementTimes: number[] = [];
    let externallyScannedCount = 0;
    let hasUnresolvedMissing = false;

    for (const item of bucket.items) {
      const isRealExternal = hasRealCarrierExternalScan(item.pkg);
      if (isRealExternal) {
        externallyScannedCount++;
        const lodgementMs = item.classification.lodgementDate
          ? new Date(item.classification.lodgementDate).getTime()
          : NaN;
        if (!Number.isNaN(lodgementMs)) {
          scannedLodgementTimes.push(lodgementMs);
        }

        const candidateScanTs =
          item.pkg.real_time_status?.first_external_scan_at ||
          item.pkg.real_time_status?.updated_at ||
          null;
        if (candidateScanTs && toSydneyDateKey(candidateScanTs) === bucket.dayKey) {
          const scanMs = new Date(candidateScanTs).getTime();
          if (!Number.isNaN(scanMs)) {
            sameDayScanTimes.push(scanMs);
          }
        }
      } else if (!hasExternalCarrierScan(item.pkg)) {
        hasUnresolvedMissing = true;
      }
    }

    let sweepTime: string | null = null;
    let sweepTimeSource: SweepTimeSource = 'none';

    if (sameDayScanTimes.length > 0) {
      const earliestMs = Math.min(...sameDayScanTimes);
      sweepTime = new Date(earliestMs).toISOString();
      sweepTimeSource = 'same_day_external_scan';
    } else if (scannedLodgementTimes.length > 0) {
      const latestCollectedMs = Math.max(...scannedLodgementTimes);
      sweepTime = new Date(latestCollectedMs).toISOString();
      sweepTimeSource = 'last_collected_lodgement';
    }

    let sweepStatus: SweepDayStatus = 'swept';
    if (externallyScannedCount === 0 && hasUnresolvedMissing) {
      if (bucket.dayKey < todayKey || (bucket.dayKey === todayKey && currentSydneyHour >= 18)) {
        sweepStatus = 'missed';
      } else {
        sweepStatus = 'awaiting';
      }
    }

    const isMissedSweep = sweepStatus === 'missed';
    const sweepMs = sweepTime ? new Date(sweepTime).getTime() : null;
    let lateLodgementCount = 0;

    for (const item of bucket.items) {
      const lodgementMs = item.classification.lodgementDate
        ? new Date(item.classification.lodgementDate).getTime()
        : NaN;
      const isLateLodgement =
        sweepMs !== null && !Number.isNaN(lodgementMs) && lodgementMs > sweepMs;
      const minutesAfterSweep =
        isLateLodgement && sweepMs !== null
          ? Math.max(1, Math.round((lodgementMs - sweepMs) / 60000))
          : null;

      if (isLateLodgement) {
        lateLodgementCount++;
      }

      itemEvaluationsByCode.set(item.pkg.code, {
        dayKey: bucket.dayKey,
        sweepTime,
        sweepTimeSource,
        isLateLodgement,
        minutesAfterSweep,
        isMissedSweepDay: isMissedSweep,
        sweepStatus,
      });
    }

    const summary: DailyPartnerSweepSummary = {
      partnerLocationId: bucket.partnerLocationId,
      partnerLocationName: bucket.partnerLocationName,
      dayKey: bucket.dayKey,
      sweepTime,
      sweepTimeSource,
      sweepStatus,
      isMissedSweep,
      totalLodged: bucket.items.length,
      externallyScannedCount,
      lateLodgementCount,
    };

    dailySummariesByKey.set(bucketKey, summary);
    const list = summariesByLocation.get(bucket.partnerLocationId) || [];
    list.push(summary);
    summariesByLocation.set(bucket.partnerLocationId, list);
  }

  // Sort each location's daily summaries newest day first
  for (const [locId, list] of summariesByLocation.entries()) {
    summariesByLocation.set(
      locId,
      list.sort((a, b) => b.dayKey.localeCompare(a.dayKey))
    );
  }

  return {
    dailySummariesByKey,
    summariesByLocation,
    itemEvaluationsByCode,
  };
}

export interface AverageSweepTimeResult {
  avgTimeLabel: string | null;
  sweptDaysCount: number;
  earliestTimeLabel: string | null;
  latestTimeLabel: string | null;
}

function formatMinutesOfDay(totalMinutes: number): string {
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const min = clamped % 60;
  const period = h24 >= 12 ? 'pm' : 'am';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(min).padStart(2, '0')} ${period}`;
}

const sydneyTimePartsFormatter = new Intl.DateTimeFormat('en-AU', {
  timeZone: 'Australia/Sydney',
  hour: 'numeric',
  minute: 'numeric',
  hour12: false,
});

/**
 * Calculates the mean (average) sweep time-of-day in Australia/Sydney across all swept days.
 */
export function calculateAverageSweepTime(
  summaries: DailyPartnerSweepSummary[]
): AverageSweepTimeResult {
  const minutesList: number[] = [];

  for (const s of summaries) {
    if (!s.sweepTime) continue;
    const d = new Date(s.sweepTime);
    if (Number.isNaN(d.getTime())) continue;
    const parts = sydneyTimePartsFormatter.formatToParts(d);
    const h = Number(parts.find((p) => p.type === 'hour')?.value || 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    minutesList.push(h * 60 + m);
  }

  if (minutesList.length === 0) {
    return {
      avgTimeLabel: null,
      sweptDaysCount: 0,
      earliestTimeLabel: null,
      latestTimeLabel: null,
    };
  }

  const sum = minutesList.reduce((acc, v) => acc + v, 0);
  const avgMinutes = sum / minutesList.length;
  const minMinutes = Math.min(...minutesList);
  const maxMinutes = Math.max(...minutesList);

  return {
    avgTimeLabel: formatMinutesOfDay(avgMinutes),
    sweptDaysCount: minutesList.length,
    earliestTimeLabel: formatMinutesOfDay(minMinutes),
    latestTimeLabel: formatMinutesOfDay(maxMinutes),
  };
}
