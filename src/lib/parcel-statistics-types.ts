export type ParcelGranularity = 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom';

export type AustralianStateCode = 'NSW' | 'VIC' | 'QLD' | 'WA' | 'SA' | 'TAS' | 'ACT' | 'NT';

export const AUSTRALIAN_STATES: AustralianStateCode[] = [
  'QLD',
  'NSW',
  'VIC',
  'WA',
  'SA',
  'TAS',
  'ACT',
  'NT',
];

export const WEIGHT_BAND_LABELS = ['≤500g', '1kg', '3kg', '5kg', '10kg', '20kg+'] as const;
export type WeightBandLabel = (typeof WEIGHT_BAND_LABELS)[number];

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type WeekdayLabel = (typeof WEEKDAY_LABELS)[number];

export interface StateShareItem {
  state: AustralianStateCode;
  count: number;
  pct: number;
}

export interface DestinationShareItem {
  label: string; // e.g. "Albany, WA"
  suburb: string;
  state: string;
  postcode?: string;
  count: number;
  pct: number;
}

export interface WeekdayShareItem {
  day: WeekdayLabel;
  fullDay: string;
  count: number;
  pct: number;
  isPeak: boolean;
}

export interface WeightBandShareItem {
  band: WeightBandLabel;
  count: number;
  pct: number;
  isPeak: boolean;
}

export interface StateWeightShareItem {
  state: AustralianStateCode;
  kg: number;
  pct: number;
}

export interface MapHotspotDot {
  x: number;
  y: number;
  r: number;
  label: string;
  count: number;
  state: AustralianStateCode;
}

export interface CustomerWrappedStats {
  id: string; // 'all' or customer id / normalized key
  rank: number; // 0 for 'all', 1..N for customers
  name: string;
  subtitle: string; // e.g. "45% of all MailPlus parcels in the period" or "Industry · Franchisee"
  franchisee?: string;
  totalParcels: number;
  shareOfNetworkPct: number;
  interstatePct: number;
  uniqueSuburbsCount: number;
  topState: AustralianStateCode | null;
  topStatePct: number;
  peakDay: string;
  peakDayPct: number;
  mostCommonWeightBand: WeightBandLabel;
  busiestPeriodNote: string;
  avgKgPerParcel: number;
  heaviestState: AustralianStateCode | null;
  stateShares: StateShareItem[];
  hotspots: MapHotspotDot[];
  topDestinations: DestinationShareItem[];
  weekdayDistribution: WeekdayShareItem[];
  weightBandDistribution: WeightBandShareItem[];
  kgByState: StateWeightShareItem[];
}

export interface ParcelStatisticsResponse {
  summaryAll: CustomerWrappedStats | null;
  customers: CustomerWrappedStats[];
  meta: {
    granularity: ParcelGranularity;
    periodLabel: string;
    startDateIso: string;
    endDateIso: string;
    totalParcels: number;
    topN: number;
    topSharePct: number;
    franchisees: string[];
    generatedAt: string;
  };
}
