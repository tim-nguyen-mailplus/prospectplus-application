import {
  AUSTRALIAN_STATES,
  WEEKDAY_LABELS,
  WEIGHT_BAND_LABELS,
  type AustralianStateCode,
  type CustomerWrappedStats,
  type DestinationShareItem,
  type MapHotspotDot,
  type ParcelGranularity,
  type StateShareItem,
  type StateWeightShareItem,
  type WeekdayLabel,
  type WeekdayShareItem,
  type WeightBandLabel,
  type WeightBandShareItem,
} from './parcel-statistics-types';

export interface RawParcelInput {
  customerKey: string;
  customerName: string;
  industry?: string;
  franchiseeName?: string;
  originState?: string;
  destinationSuburb?: string;
  destinationState?: string;
  destinationPostcode?: string;
  eventDateIso: string;
  weightKg: number | null;
}

export interface ResolvedPeriodRange {
  start: Date;
  end: Date;
  startDateIso: string;
  endDateIso: string;
  periodLabel: string;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Coordinates on the 600x556 Australia SVG for state centroids and major postcodes/cities.
 */
const STATE_CENTROIDS: Record<AustralianStateCode, { x: number; y: number }> = {
  WA: { x: 129, y: 262 },
  NT: { x: 304, y: 165 },
  SA: { x: 324, y: 318 },
  QLD: { x: 458, y: 213 },
  NSW: { x: 486, y: 362 },
  VIC: { x: 471, y: 451 },
  TAS: { x: 495, y: 524 },
  ACT: { x: 525, y: 413 },
};

const METRO_ANCHORS: Array<{ prefix: string; x: number; y: number }> = [
  // NSW / Sydney / Newcastle / Wollongong
  { prefix: '20', x: 558, y: 387 },
  { prefix: '21', x: 554, y: 387 },
  { prefix: '22', x: 562, y: 375 },
  { prefix: '23', x: 565, y: 371 },
  { prefix: '24', x: 576, y: 346 },
  { prefix: '25', x: 547, y: 403 },
  { prefix: '26', x: 511, y: 403 },
  { prefix: '27', x: 536, y: 387 },
  { prefix: '28', x: 493, y: 375 },
  // ACT
  { prefix: '29', x: 525, y: 413 },
  // VIC / Melbourne / Geelong / Regional
  { prefix: '30', x: 468, y: 451 },
  { prefix: '31', x: 471, y: 455 },
  { prefix: '32', x: 460, y: 455 },
  { prefix: '33', x: 446, y: 447 },
  { prefix: '34', x: 450, y: 435 },
  { prefix: '35', x: 442, y: 423 },
  { prefix: '36', x: 478, y: 431 },
  { prefix: '37', x: 482, y: 451 },
  { prefix: '38', x: 496, y: 455 },
  { prefix: '39', x: 482, y: 463 },
  // QLD / Brisbane / Gold Coast / Sunshine Coast / North QLD
  { prefix: '40', x: 583, y: 286 },
  { prefix: '41', x: 583, y: 290 },
  { prefix: '42', x: 586, y: 298 },
  { prefix: '43', x: 568, y: 286 },
  { prefix: '44', x: 518, y: 270 },
  { prefix: '45', x: 583, y: 274 },
  { prefix: '46', x: 572, y: 249 },
  { prefix: '47', x: 547, y: 217 },
  { prefix: '48', x: 493, y: 153 },
  // SA / Adelaide
  { prefix: '50', x: 374, y: 407 },
  { prefix: '51', x: 378, y: 407 },
  { prefix: '52', x: 381, y: 411 },
  { prefix: '53', x: 388, y: 399 },
  { prefix: '54', x: 367, y: 383 },
  { prefix: '55', x: 355, y: 391 },
  { prefix: '56', x: 325, y: 379 },
  { prefix: '57', x: 338, y: 350 },
  // WA / Perth / Albany / Regional
  { prefix: '60', x: 47, y: 354 },
  { prefix: '61', x: 47, y: 358 },
  { prefix: '62', x: 47, y: 379 },
  { prefix: '63', x: 76, y: 407 },
  { prefix: '64', x: 104, y: 375 },
  { prefix: '65', x: 40, y: 318 },
  { prefix: '66', x: 65, y: 290 },
  { prefix: '67', x: 76, y: 205 },
  // TAS / Hobart / Launceston
  { prefix: '70', x: 500, y: 532 },
  { prefix: '71', x: 504, y: 528 },
  { prefix: '72', x: 496, y: 508 },
  { prefix: '73', x: 478, y: 504 },
  // NT / Darwin / Alice Springs
  { prefix: '08', x: 263, y: 44 },
  { prefix: '09', x: 266, y: 44 },
];

export function formatDateYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Resolves start/end Dates and human-readable label for weekly, monthly, quarterly, yearly, or custom ranges.
 */
export function resolvePeriodRange(
  granularity: ParcelGranularity,
  periodKey?: string | null,
  customStart?: string | null,
  customEnd?: string | null,
  now: Date = new Date()
): ResolvedPeriodRange {
  if (granularity === 'custom' && customStart && customEnd) {
    const start = new Date(`${customStart}T00:00:00.000Z`);
    const end = new Date(`${customEnd}T23:59:59.999Z`);
    if (!isNaN(start.getTime()) && !isNaN(end.getTime()) && start <= end) {
      return {
        start,
        end,
        startDateIso: start.toISOString(),
        endDateIso: end.toISOString(),
        periodLabel: `${customStart} to ${customEnd}`,
      };
    }
  }

  if (granularity === 'yearly') {
    const parsedYear = periodKey && /^\d{4}$/.test(periodKey) ? Number(periodKey) : now.getFullYear();
    const start = new Date(Date.UTC(parsedYear, 0, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(parsedYear, 11, 31, 23, 59, 59, 999));
    return {
      start,
      end,
      startDateIso: start.toISOString(),
      endDateIso: end.toISOString(),
      periodLabel: `Year ${parsedYear}`,
    };
  }

  if (granularity === 'quarterly') {
    let year = now.getFullYear();
    let quarter = Math.floor(now.getMonth() / 3) + 1;
    const match = periodKey?.match(/^(\d{4})-Q([1-4])$/i);
    if (match) {
      year = Number(match[1]);
      quarter = Number(match[2]);
    }
    const startMonth = (quarter - 1) * 3;
    const start = new Date(Date.UTC(year, startMonth, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(year, startMonth + 3, 0, 23, 59, 59, 999));
    return {
      start,
      end,
      startDateIso: start.toISOString(),
      endDateIso: end.toISOString(),
      periodLabel: `Q${quarter} ${year}`,
    };
  }

  if (granularity === 'weekly') {
    // periodKey expected as YYYY-MM-DD (Monday of week) or defaults to current week (Mon-Sun)
    let baseDate = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    if (periodKey && /^\d{4}-\d{2}-\d{2}$/.test(periodKey)) {
      const parsed = new Date(`${periodKey}T00:00:00.000Z`);
      if (!isNaN(parsed.getTime())) baseDate = parsed;
    }
    const dayOfWeek = baseDate.getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const start = new Date(baseDate);
    start.setUTCDate(baseDate.getUTCDate() + diffToMon);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    end.setUTCHours(23, 59, 59, 999);
    return {
      start,
      end,
      startDateIso: start.toISOString(),
      endDateIso: end.toISOString(),
      periodLabel: `Week of ${formatDateYmd(start)}`,
    };
  }

  // Default: monthly (YYYY-MM)
  let year = now.getFullYear();
  let monthIdx = now.getMonth();
  const monthMatch = periodKey?.match(/^(\d{4})-(\d{2})$/);
  if (monthMatch) {
    year = Number(monthMatch[1]);
    monthIdx = Math.max(0, Math.min(11, Number(monthMatch[2]) - 1));
  }
  const start = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIdx + 1, 0, 23, 59, 59, 999));
  return {
    start,
    end,
    startDateIso: start.toISOString(),
    endDateIso: end.toISOString(),
    periodLabel: `${MONTH_NAMES[monthIdx]} ${year}`,
  };
}

/**
 * Normalizes an Australian state string or infers it from a 4-digit postcode.
 */
export function normalizeAustralianState(
  rawState?: string | null,
  postcode?: string | null
): AustralianStateCode | null {
  const s = (rawState || '').trim().toUpperCase();
  if (s === 'NSW' || s === 'NEW SOUTH WALES') return 'NSW';
  if (s === 'VIC' || s === 'VICTORIA') return 'VIC';
  if (s === 'QLD' || s === 'QUEENSLAND') return 'QLD';
  if (s === 'WA' || s === 'WESTERN AUSTRALIA') return 'WA';
  if (s === 'SA' || s === 'SOUTH AUSTRALIA') return 'SA';
  if (s === 'TAS' || s === 'TASMANIA') return 'TAS';
  if (s === 'ACT' || s === 'AUSTRALIAN CAPITAL TERRITORY') return 'ACT';
  if (s === 'NT' || s === 'NORTHERN TERRITORY') return 'NT';

  const pc = (postcode || '').trim();
  if (/^\d{4}$/.test(pc)) {
    const num = Number(pc);
    if ((num >= 2600 && num <= 2618) || (num >= 2900 && num <= 2920)) return 'ACT';
    if (num >= 2000 && num <= 2999) return 'NSW';
    if (num >= 3000 && num <= 3999) return 'VIC';
    if (num >= 4000 && num <= 4999) return 'QLD';
    if (num >= 5000 && num <= 5999) return 'SA';
    if (num >= 6000 && num <= 6999) return 'WA';
    if (num >= 7000 && num <= 7999) return 'TAS';
    if (num >= 800 && num <= 999) return 'NT';
  }

  return null;
}

export function classifyWeightBand(weightKg: number | null): WeightBandLabel {
  const w = weightKg !== null && !isNaN(weightKg) && weightKg > 0 ? weightKg : 1;
  if (w <= 0.5) return '≤500g';
  if (w <= 1.0) return '1kg';
  if (w <= 3.0) return '3kg';
  if (w <= 5.0) return '5kg';
  if (w <= 10.0) return '10kg';
  return '20kg+';
}

export function getEstimatedBandWeight(weightKg: number | null): number {
  if (weightKg !== null && !isNaN(weightKg) && weightKg > 0) return weightKg;
  return 1.0;
}

function getHotspotCoords(
  state: AustralianStateCode,
  postcode?: string | null
): { x: number; y: number } {
  const pc = (postcode || '').trim();
  if (pc.length >= 2) {
    const prefix = pc.slice(0, 2);
    const match = METRO_ANCHORS.find((a) => a.prefix === prefix);
    if (match) return { x: match.x, y: match.y };
  }
  return STATE_CENTROIDS[state];
}

function buildWrappedCard(
  id: string,
  rank: number,
  name: string,
  subtitle: string,
  parcels: RawParcelInput[],
  networkTotalParcels: number,
  granularity: ParcelGranularity,
  franchisee?: string
): CustomerWrappedStats {
  const total = parcels.length;
  const shareOfNetworkPct = networkTotalParcels > 0 ? (total / networkTotalParcels) * 100 : 0;

  const stateCounts = new Map<AustralianStateCode, number>();
  const stateKg = new Map<AustralianStateCode, number>();
  const destCounts = new Map<string, { suburb: string; state: string; postcode?: string; count: number }>();
  const uniqueSuburbs = new Set<string>();
  const weekdayCounts = new Map<WeekdayLabel, number>();
  const weightBandCounts = new Map<WeightBandLabel, number>();
  const subPeriodCounts = new Map<string, number>();
  const hotspotBuckets = new Map<string, { x: number; y: number; count: number; label: string; state: AustralianStateCode }>();

  let interstateCount = 0;
  let interstateKnownCount = 0;
  let totalKg = 0;

  for (const p of parcels) {
    const destState = normalizeAustralianState(p.destinationState, p.destinationPostcode);
    const origState = normalizeAustralianState(p.originState, null);
    const band = classifyWeightBand(p.weightKg);
    const kgVal = getEstimatedBandWeight(p.weightKg);
    totalKg += kgVal;

    weightBandCounts.set(band, (weightBandCounts.get(band) || 0) + 1);

    if (destState) {
      stateCounts.set(destState, (stateCounts.get(destState) || 0) + 1);
      stateKg.set(destState, (stateKg.get(destState) || 0) + kgVal);

      if (origState) {
        interstateKnownCount++;
        if (origState !== destState) {
          interstateCount++;
        }
      }

      const coords = getHotspotCoords(destState, p.destinationPostcode);
      const bucketKey = `${coords.x},${coords.y}`;
      const existingHotspot = hotspotBuckets.get(bucketKey);
      const spotLabel = p.destinationSuburb
        ? `${p.destinationSuburb}, ${destState}`
        : destState;
      if (existingHotspot) {
        existingHotspot.count += 1;
      } else {
        hotspotBuckets.set(bucketKey, {
          x: coords.x,
          y: coords.y,
          count: 1,
          label: spotLabel,
          state: destState,
        });
      }
    }

    const suburbRaw = (p.destinationSuburb || '').trim();
    if (suburbRaw) {
      const stateSuffix = destState || (p.destinationState || '').trim().toUpperCase() || 'AU';
      const destKey = `${suburbRaw.toLowerCase()}|${stateSuffix}`;
      uniqueSuburbs.add(destKey);
      const cur = destCounts.get(destKey);
      if (cur) {
        cur.count += 1;
      } else {
        destCounts.set(destKey, {
          suburb: suburbRaw,
          state: stateSuffix,
          postcode: p.destinationPostcode,
          count: 1,
        });
      }
    }

    const dt = new Date(p.eventDateIso);
    if (!isNaN(dt.getTime())) {
      const jsDay = dt.getDay(); // 0=Sun..6=Sat
      const monIdx = jsDay === 0 ? 6 : jsDay - 1;
      const dayLabel = WEEKDAY_LABELS[monIdx];
      weekdayCounts.set(dayLabel, (weekdayCounts.get(dayLabel) || 0) + 1);

      const subKey =
        granularity === 'yearly' || granularity === 'quarterly'
          ? `${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`
          : formatDateYmd(dt);
      subPeriodCounts.set(subKey, (subPeriodCounts.get(subKey) || 0) + 1);
    }
  }

  const stateShares: StateShareItem[] = AUSTRALIAN_STATES.map((st) => {
    const count = stateCounts.get(st) || 0;
    return {
      state: st,
      count,
      pct: total > 0 ? (count / total) * 100 : 0,
    };
  }).sort((a, b) => b.count - a.count);

  const topStateItem = stateShares[0]?.count > 0 ? stateShares[0] : null;

  const topDestinations: DestinationShareItem[] = Array.from(destCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((d) => ({
      label: `${d.suburb}, ${d.state}`,
      suburb: d.suburb,
      state: d.state,
      postcode: d.postcode,
      count: d.count,
      pct: total > 0 ? (d.count / total) * 100 : 0,
    }));

  let peakDayIdx = 0;
  let maxDayCount = -1;
  WEEKDAY_LABELS.forEach((d, idx) => {
    const c = weekdayCounts.get(d) || 0;
    if (c > maxDayCount) {
      maxDayCount = c;
      peakDayIdx = idx;
    }
  });

  const weekdayDistribution: WeekdayShareItem[] = WEEKDAY_LABELS.map((d, idx) => {
    const c = weekdayCounts.get(d) || 0;
    return {
      day: d,
      fullDay: FULL_WEEKDAYS[idx],
      count: c,
      pct: total > 0 ? (c / total) * 100 : 0,
      isPeak: maxDayCount > 0 && idx === peakDayIdx,
    };
  });

  let peakBand: WeightBandLabel = '1kg';
  let maxBandCount = -1;
  WEIGHT_BAND_LABELS.forEach((b) => {
    const c = weightBandCounts.get(b) || 0;
    if (c > maxBandCount) {
      maxBandCount = c;
      peakBand = b;
    }
  });

  const weightBandDistribution: WeightBandShareItem[] = WEIGHT_BAND_LABELS.map((b) => {
    const c = weightBandCounts.get(b) || 0;
    return {
      band: b,
      count: c,
      pct: total > 0 ? (c / total) * 100 : 0,
      isPeak: maxBandCount > 0 && b === peakBand,
    };
  });

  const kgByState: StateWeightShareItem[] = AUSTRALIAN_STATES.map((st) => {
    const kg = stateKg.get(st) || 0;
    return {
      state: st,
      kg: Math.round(kg * 10) / 10,
      pct: totalKg > 0 ? (kg / totalKg) * 100 : 0,
    };
  })
    .filter((item) => item.kg > 0)
    .sort((a, b) => b.kg - a.kg);

  const heaviestState = kgByState[0]?.state || null;

  let busiestKey = '';
  let busiestCount = 0;
  subPeriodCounts.forEach((c, k) => {
    if (c > busiestCount) {
      busiestCount = c;
      busiestKey = k;
    }
  });
  const busiestPct = total > 0 ? Math.round((busiestCount / total) * 100) : 0;
  const busiestPeriodNote = busiestKey
    ? `Busiest ${granularity === 'yearly' || granularity === 'quarterly' ? 'month' : 'day'}: ${busiestKey} (${busiestPct}% of period).`
    : 'Share of parcels by lodgement day.';

  const maxHotspotCount = Math.max(1, ...Array.from(hotspotBuckets.values()).map((h) => h.count));
  const hotspots: MapHotspotDot[] = Array.from(hotspotBuckets.values())
    .sort((a, b) => a.count - b.count)
    .slice(-45)
    .map((h) => ({
      x: h.x,
      y: h.y,
      r: 2.8 + (h.count / maxHotspotCount) * 12.5,
      label: h.label,
      count: h.count,
      state: h.state,
    }));

  return {
    id,
    rank,
    name,
    subtitle,
    franchisee,
    totalParcels: total,
    shareOfNetworkPct,
    interstatePct: interstateKnownCount > 0 ? (interstateCount / interstateKnownCount) * 100 : 0,
    uniqueSuburbsCount: uniqueSuburbs.size,
    topState: topStateItem?.state || null,
    topStatePct: topStateItem?.pct || 0,
    peakDay: FULL_WEEKDAYS[peakDayIdx],
    peakDayPct: total > 0 && maxDayCount > 0 ? (maxDayCount / total) * 100 : 0,
    mostCommonWeightBand: peakBand,
    busiestPeriodNote,
    avgKgPerParcel: total > 0 ? Math.round((totalKg / total) * 10) / 10 : 0,
    heaviestState,
    stateShares,
    hotspots,
    topDestinations,
    weekdayDistribution,
    weightBandDistribution,
    kgByState,
  };
}

/**
 * Aggregates raw parcel records into a Top N Combined summary card + ranked #1..#N customer cards.
 */
export function aggregateParcelStatistics(
  parcels: RawParcelInput[],
  topN: number,
  granularity: ParcelGranularity
): {
  summaryAll: CustomerWrappedStats | null;
  customers: CustomerWrappedStats[];
  topSharePct: number;
} {
  if (parcels.length === 0) {
    return { summaryAll: null, customers: [], topSharePct: 0 };
  }

  const byCustomer = new Map<string, RawParcelInput[]>();
  for (const p of parcels) {
    const key = p.customerKey || p.customerName.toLowerCase();
    const list = byCustomer.get(key);
    if (list) list.push(p);
    else byCustomer.set(key, [p]);
  }

  const sortedCustomers = Array.from(byCustomer.entries())
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, topN);

  const topParcels = sortedCustomers.flatMap(([, list]) => list);
  const topSharePct = parcels.length > 0 ? (topParcels.length / parcels.length) * 100 : 0;

  const summaryAll = buildWrappedCard(
    'c0',
    0,
    `Top ${sortedCustomers.length} combined`,
    `${Math.round(topSharePct)}% of all MailPlus parcels in the period (${topParcels.length.toLocaleString()} parcels)`,
    topParcels,
    parcels.length,
    granularity
  );

  const customers: CustomerWrappedStats[] = sortedCustomers.map(([key, list], idx) => {
    const sample = list[0];
    const subtitleParts = [
      sample.industry || 'Customer',
      sample.franchiseeName ? `${sample.franchiseeName}` : null,
      `${list.length.toLocaleString()} parcels`,
    ].filter(Boolean);
    return buildWrappedCard(
      `c${idx + 1}`,
      idx + 1,
      sample.customerName,
      subtitleParts.join(' · '),
      list,
      parcels.length,
      granularity,
      sample.franchiseeName
    );
  });

  return { summaryAll, customers, topSharePct };
}
