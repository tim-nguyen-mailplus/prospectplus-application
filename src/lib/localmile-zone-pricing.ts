import type {
  LocalMileServiceLevel,
  SuburbZoneEntry,
  ZoneAssignment,
  ZoneNumber,
  ZonePricingConfig,
} from '@/lib/types';

export const SERVICE_MULTIPLIERS: Record<LocalMileServiceLevel, number> = {
  MPND: 1,
  MPEX: 1.6,
  MPLA: 2.7,
};

export const NATIONAL_ZONE_LADDER: Record<ZoneNumber, { zone: ZoneNumber; name: string; distanceBand: string; nextDayBase: number }> = {
  1: { zone: 1, name: 'CBD', distanceBand: '0 to 5 km', nextDayBase: 16.0 },
  2: { zone: 2, name: 'Inner', distanceBand: '5 to 10 km', nextDayBase: 21.0 },
  3: { zone: 3, name: 'Middle', distanceBand: '10 to 15 km', nextDayBase: 31.0 },
  4: { zone: 4, name: 'Outer', distanceBand: '15 to 20 km', nextDayBase: 36.0 },
  5: { zone: 5, name: 'Fringe', distanceBand: '20 to 30 km', nextDayBase: 44.0 },
  6: { zone: 6, name: 'Edge', distanceBand: '30 to 40 km', nextDayBase: 51.0 },
};

export const DEFAULT_NATIONAL_ZONE_PRICING_CONFIG: ZonePricingConfig = {
  version: 1,
  zones: NATIONAL_ZONE_LADDER,
  multipliers: { ...SERVICE_MULTIPLIERS },
  fuelSurchargePct: 14.5,
  includedWeightKg: 16,
  extraWeightStepKg: 16,
  extraWeightRate: 3.5,
  currency: 'AUD',
  gstExcluded: true,
};

export function normalizeSuburbKey(suburb: string, postcode: string): string {
  const cleanSuburb = String(suburb || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const cleanPostcode = String(postcode || '').trim();
  return `${cleanSuburb}|${cleanPostcode}`;
}

export function roundToCent(amount: number): number {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function suggestZoneFromDistanceKm(distanceKm: number): ZoneAssignment {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return 1;
  if (distanceKm <= 5) return 1;
  if (distanceKm <= 10) return 2;
  if (distanceKm <= 15) return 3;
  if (distanceKm <= 20) return 4;
  if (distanceKm <= 30) return 5;
  if (distanceKm <= 40) return 6;
  return 'quote';
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // Multiply straight-line distance by 1.25 road factor as a realistic road distance estimate
  return roundToCent(R * c * 1.25);
}

export function buildSuburbZoneMap(entries: SuburbZoneEntry[]): Record<string, SuburbZoneEntry> {
  const map: Record<string, SuburbZoneEntry> = {};
  for (const entry of entries || []) {
    const key = normalizeSuburbKey(entry.suburb, entry.postcode);
    if (!key || key === '|') continue;
    map[key] = {
      ...entry,
      suburb: String(entry.suburb || '').trim().toUpperCase(),
      postcode: String(entry.postcode || '').trim(),
      state: String(entry.state || '').trim().toUpperCase(),
    };
  }
  return map;
}

export interface CalculateZonePriceInput {
  pickupSuburb: string;
  pickupPostcode: string;
  deliverySuburb: string;
  deliveryPostcode: string;
  serviceLevel: LocalMileServiceLevel;
  weightKg: number;
  config: ZonePricingConfig;
  suburbMap: Record<string, Pick<SuburbZoneEntry, 'suburb' | 'postcode' | 'zone' | 'serviced'>>;
}

export interface CalculateZonePriceResult {
  status: 'priced' | 'blocked_unmapped' | 'blocked_unserviced' | 'quote_required';
  reason?: string;
  pickupKey: string;
  deliveryKey: string;
  pickupZone?: ZoneAssignment;
  deliveryZone?: ZoneAssignment;
  appliedZone?: ZoneNumber;
  baseServicePrice?: number;
  extraWeightUnits?: number;
  weightSurcharge?: number;
  fuelSurcharge?: number;
  totalExGst?: number;
}

export function calculateLocalMileZonePrice(input: CalculateZonePriceInput): CalculateZonePriceResult {
  const pickupKey = normalizeSuburbKey(input.pickupSuburb, input.pickupPostcode);
  const deliveryKey = normalizeSuburbKey(input.deliverySuburb, input.deliveryPostcode);

  const pickupEntry = input.suburbMap[pickupKey];
  const deliveryEntry = input.suburbMap[deliveryKey];

  if (!deliveryEntry) {
    return {
      status: 'blocked_unmapped',
      reason: `Delivery suburb "${input.deliverySuburb} ${input.deliveryPostcode}" is not mapped in the franchisee's H2H zone list.`,
      pickupKey,
      deliveryKey,
    };
  }

  if (!deliveryEntry.serviced) {
    return {
      status: 'blocked_unserviced',
      reason: `Delivery suburb "${input.deliverySuburb} ${input.deliveryPostcode}" is marked as unserviced.`,
      pickupKey,
      deliveryKey,
      deliveryZone: deliveryEntry.zone,
    };
  }

  if (!pickupEntry) {
    return {
      status: 'blocked_unmapped',
      reason: `Pickup suburb "${input.pickupSuburb} ${input.pickupPostcode}" is not mapped in the franchisee's H2H zone list.`,
      pickupKey,
      deliveryKey,
      deliveryZone: deliveryEntry.zone,
    };
  }

  if (!pickupEntry.serviced) {
    return {
      status: 'blocked_unserviced',
      reason: `Pickup suburb "${input.pickupSuburb} ${input.pickupPostcode}" is marked as unserviced.`,
      pickupKey,
      deliveryKey,
      pickupZone: pickupEntry.zone,
      deliveryZone: deliveryEntry.zone,
    };
  }

  if (pickupEntry.zone === 'quote' || deliveryEntry.zone === 'quote') {
    return {
      status: 'quote_required',
      reason: 'Beyond 40 km zone map — quote required before booking.',
      pickupKey,
      deliveryKey,
      pickupZone: pickupEntry.zone,
      deliveryZone: deliveryEntry.zone,
    };
  }

  // Suburb-to-suburb rule: when neither end is CBD (Zone 1), charge the higher of the two zones.
  const appliedZone = Math.max(pickupEntry.zone, deliveryEntry.zone) as ZoneNumber;
  const zoneDef = input.config.zones[appliedZone];
  const multiplier = input.config.multipliers[input.serviceLevel] ?? SERVICE_MULTIPLIERS[input.serviceLevel];

  const baseServicePrice = roundToCent(zoneDef.nextDayBase * multiplier);

  const safeWeight = Math.max(0, Number(input.weightKg) || 0);
  const extraKg = Math.max(0, safeWeight - input.config.includedWeightKg);
  const extraWeightUnits = extraKg > 0 ? Math.ceil(extraKg / input.config.extraWeightStepKg) : 0;
  const weightSurcharge = roundToCent(extraWeightUnits * input.config.extraWeightRate);

  const subtotalBeforeFuel = roundToCent(baseServicePrice + weightSurcharge);
  const fuelSurcharge = roundToCent(subtotalBeforeFuel * (input.config.fuelSurchargePct / 100));
  const totalExGst = roundToCent(subtotalBeforeFuel + fuelSurcharge);

  return {
    status: 'priced',
    pickupKey,
    deliveryKey,
    pickupZone: pickupEntry.zone,
    deliveryZone: deliveryEntry.zone,
    appliedZone,
    baseServicePrice,
    extraWeightUnits,
    weightSurcharge,
    fuelSurcharge,
    totalExGst,
  };
}

/**
 * Checks whether a customer/company document in ProspectPlus has H2H services configured.
 */
export function hasH2hServiceConfigured(companyData: Record<string, any> | null | undefined): boolean {
  if (!companyData) return false;
  const services = companyData.services;
  if (!Array.isArray(services) || services.length === 0) return false;

  return services.some((s: any) => {
    const name = String(s?.name || s?.service || s?.type || '').toLowerCase();
    const rateCard = String(s?.rateCard || s?.category || '').toLowerCase();
    return (
      name.includes('h2h') ||
      name.includes('here to here') ||
      name.includes('mailplus express') ||
      name.includes('next day') ||
      name.includes('same day') ||
      name.includes('platinum') ||
      name.includes('mpnd') ||
      name.includes('mpex') ||
      name.includes('mpla') ||
      rateCard.includes('h2h')
    );
  });
}

/**
 * Checks whether a customer is eligible for LocalMile H2H zone pricing sync:
 * 1) Has LocalMile access
 * 2) Has H2H service(s) configured
 * 3) Belongs to a franchisee with an approved H2H zone pricing setup
 */
export function isCustomerEligibleForZonePricingSync(
  companyData: Record<string, any> | null | undefined,
  franchiseeData: Record<string, any> | null | undefined
): { eligible: boolean; reason?: string } {
  const hasAccess =
    String(companyData?.localMileAccess || '').toLowerCase() === 'yes' ||
    Boolean(companyData?.localMileActivated);
  if (!hasAccess) {
    return { eligible: false, reason: 'Customer does not have LocalMile access enabled.' };
  }

  if (!hasH2hServiceConfigured(companyData)) {
    return { eligible: false, reason: 'Customer does not have H2H services configured.' };
  }

  if (!franchiseeData || franchiseeData.zonePricingStatus !== 'approved' || !franchiseeData.zonePricingConfig) {
    return { eligible: false, reason: 'Assigned franchisee does not have an approved H2H zone pricing tier.' };
  }

  return { eligible: true };
}
