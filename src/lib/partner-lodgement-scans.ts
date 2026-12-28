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
    delivered?: boolean;
    estimated_delivery_date?: string | null;
    last_location?: string | null;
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
 * Returns true if the package has a confirmed real-time external carrier scan event.
 * Missing status, 'Unknown', or 'Shipping information approved...' indicate no external scan yet.
 */
export function hasExternalCarrierScan(pkg: PartnerPackageInput): boolean {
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
