import type { Lead, Franchisee, SuburbMapping } from '@/lib/types';

/**
 * Haversine formula for calculating distance in kilometers between two lat/lng coordinates.
 */
export function calculateDistanceInKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (
    typeof lat1 !== 'number' ||
    typeof lon1 !== 'number' ||
    typeof lat2 !== 'number' ||
    typeof lon2 !== 'number' ||
    isNaN(lat1) ||
    isNaN(lon1) ||
    isNaN(lat2) ||
    isNaN(lon2)
  ) {
    return 0;
  }

  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

/**
 * State capital / geographical center reference coordinates
 */
export const STATE_CENTERS: Record<string, { lat: number; lng: number }> = {
  NSW: { lat: -33.8688, lng: 151.2093 },
  VIC: { lat: -37.8136, lng: 144.9631 },
  QLD: { lat: -27.4698, lng: 153.0251 },
  WA:  { lat: -31.9505, lng: 115.8605 },
  SA:  { lat: -34.9285, lng: 138.6007 },
  TAS: { lat: -42.8821, lng: 147.3272 },
  ACT: { lat: -35.2809, lng: 149.1300 },
  NT:  { lat: -12.4634, lng: 130.8456 },
};

import AUSTRALIAN_LOCATIONS from './data/australian-locations.json';

const POSTCODE_MAP = (AUSTRALIAN_LOCATIONS as any).postcodes as Record<string, [number, number]>;
const SUBURB_MAP = (AUSTRALIAN_LOCATIONS as any).suburbs as Record<string, [number, number]>;

/**
 * Resolves accurate geographical coordinates for an Australian suburb, postcode & state
 * using the comprehensive Australian postcodes/suburbs dataset.
 */
export function getPostcodeCoordinates(
  postcode?: string | number,
  state?: string,
  suburb?: string
): { lat: number; lng: number } {
  const normSub = (suburb || '').trim().toUpperCase();
  const normState = (state || '').trim().toUpperCase();
  const normPostcode = String(postcode || '').trim();

  // 1. Try suburb + state exact match (highest precision)
  if (normSub && normState) {
    const key = `${normSub}|${normState}`;
    if (SUBURB_MAP[key]) {
      return { lat: SUBURB_MAP[key][0], lng: SUBURB_MAP[key][1] };
    }
  }

  // 2. Try postcode exact match
  if (normPostcode && POSTCODE_MAP[normPostcode]) {
    return { lat: POSTCODE_MAP[normPostcode][0], lng: POSTCODE_MAP[normPostcode][1] };
  }

  // 3. Try suburb name only across all states
  if (normSub) {
    for (const st of ['WA', 'NSW', 'VIC', 'QLD', 'SA', 'TAS', 'ACT', 'NT']) {
      const key = `${normSub}|${st}`;
      if (SUBURB_MAP[key]) {
        return { lat: SUBURB_MAP[key][0], lng: SUBURB_MAP[key][1] };
      }
    }
  }

  // 4. Fallback to state capital coordinates
  if (normState && STATE_CENTERS[normState]) {
    return { ...STATE_CENTERS[normState] };
  }

  // 5. Default to center of Australia
  return { lat: -25.2744, lng: 133.7751 };
}

/**
 * Checks if a lead belongs to the MailPlus Pty Ltd holding pen / fallback.
 */
export function isMailPlusCorporateLead(lead: Lead | any): boolean {
  if (!lead) return false;

  const fId = String(
    lead.franchisee_id ||
    lead.franchiseeInternalId ||
    lead.franchiseeId ||
    ''
  ).trim();

  if (fId === '435') return true;

  const fName = String(lead.franchisee || '').trim().toLowerCase();
  if (!fName) return false;

  if (
    fName === 'mailplus pty ltd' ||
    fName === 'mailplus pty. ltd.' ||
    fName === 'mailplus pty. ltd' ||
    fName === 'mailplus pty limited' ||
    fName === 'mailplus pty. limited' ||
    fName === 'mailplus corporate' ||
    fName === 'mailplus pty ltd (435)' ||
    fName === 'mailplus (corporate)' ||
    fName === 'mailplus' ||
    fName.includes('mailplus pty')
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether a territory list matches a given suburb, state, and postcode.
 */
export function matchesTerritory(
  territoryList: SuburbMapping[] | any[] | undefined,
  city?: string,
  state?: string,
  zip?: string
): boolean {
  if (!Array.isArray(territoryList) || territoryList.length === 0) return false;

  const leadCity = (city || '').toLowerCase().trim();
  const leadState = (state || '').toLowerCase().trim();
  const leadZip = (zip || '').toLowerCase().trim();

  if (!leadCity && !leadZip) return false;

  return territoryList.some((t: any) => {
    if (!t) return false;
    const subStr = String(t.suburbs || t.suburb || '').toLowerCase().trim();
    const targetState = String(t.state || '').toLowerCase().trim();
    const targetZip = String(t.post_code || t.postcode || '').toLowerCase().trim();

    const subMatch = Boolean(
      leadCity && (
        subStr === leadCity ||
        subStr.includes(leadCity) ||
        subStr.split(',').map((s: string) => s.trim()).includes(leadCity)
      )
    );

    const zipMatch = Boolean(leadZip && targetZip && targetZip === leadZip);
    const stateMatch = !leadState || !targetState || targetState === leadState;

    if (leadZip && leadCity) {
      return zipMatch && subMatch && stateMatch;
    }
    if (leadZip) {
      return zipMatch && stateMatch;
    }
    return Boolean(subMatch && stateMatch);
  });
}

export type TerritoryMatchType = 
  | 'multiple_zees' 
  | 'single_zee' 
  | 'out_of_territory' 
  | 'missing_address';

export interface TerritoryAuditResult {
  leadId: string;
  lead: Lead;
  companyName: string;
  suburb: string;
  state: string;
  postcode: string;
  street: string;
  hasAddress: boolean;
  coordinates: { lat: number; lng: number };
  matchedFranchisees: { id: string; internalId: string; name: string }[];
  matchType: TerritoryMatchType;
  distanceOutsideKm: number; // 0.0 if inside territory
  nearestFranchisee: { id: string; internalId: string; name: string } | null;
  nearestSuburb: { suburb: string; postcode: string; state: string; lat?: number; lng?: number } | null;
  distanceTier: 'inside' | 'near_border' | 'adjacent' | 'out_of_territory' | 'remote' | 'unknown';
}

/**
 * Evaluates territory coverage for a lead against all active franchisees,
 * detecting single match, multiple matching zees, or out of territory distance in km.
 */
export function evaluateLeadTerritory(
  lead: Lead,
  activeFranchisees: Franchisee[]
): TerritoryAuditResult {
  const suburb = (lead.address?.city || lead.city || '').trim();
  const state = (lead.address?.state || lead.state || '').trim().toUpperCase();
  const postcode = (lead.address?.zip || (lead.address as any)?.postcode || lead.zip || '').trim();
  const street = (lead.address?.street || lead.address?.address1 || lead.street || '').trim();

  const hasAddress = Boolean(suburb || postcode);

  // 1. Resolve lead coordinates
  let leadLat = typeof lead.latitude === 'number' ? lead.latitude : parseFloat(String(lead.latitude || ''));
  let leadLng = typeof lead.longitude === 'number' ? lead.longitude : parseFloat(String(lead.longitude || ''));

  const hasValidCoords = !isNaN(leadLat) && !isNaN(leadLng) && (leadLat !== 0 || leadLng !== 0);

  const coordinates = hasValidCoords
    ? { lat: leadLat, lng: leadLng }
    : getPostcodeCoordinates(postcode, state, suburb);

  if (!hasAddress) {
    return {
      leadId: lead.id,
      lead,
      companyName: lead.companyName || 'Unknown Lead',
      suburb: '',
      state: state || '',
      postcode: '',
      street,
      hasAddress: false,
      coordinates,
      matchedFranchisees: [],
      matchType: 'missing_address',
      distanceOutsideKm: 0,
      nearestFranchisee: null,
      nearestSuburb: null,
      distanceTier: 'unknown',
    };
  }

  // 2. Filter active franchisees that match the address
  const matched: { id: string; internalId: string; name: string }[] = [];

  for (const f of activeFranchisees) {
    // Strictly evaluate against franchisee territoryJson field
    const isDirectMatch = matchesTerritory(f.territoryJson, suburb, state, postcode);

    if (isDirectMatch) {
      matched.push({
        id: f.id || f.internalId,
        internalId: f.internalId,
        name: f.name || f.mainContact || f.internalId,
      });
    }
  }

  if (matched.length > 1) {
    return {
      leadId: lead.id,
      lead,
      companyName: lead.companyName || 'Unknown Lead',
      suburb,
      state,
      postcode,
      street,
      hasAddress: true,
      coordinates,
      matchedFranchisees: matched,
      matchType: 'multiple_zees',
      distanceOutsideKm: 0,
      nearestFranchisee: matched[0],
      nearestSuburb: { suburb, postcode, state },
      distanceTier: 'inside',
    };
  }

  if (matched.length === 1) {
    return {
      leadId: lead.id,
      lead,
      companyName: lead.companyName || 'Unknown Lead',
      suburb,
      state,
      postcode,
      street,
      hasAddress: true,
      coordinates,
      matchedFranchisees: matched,
      matchType: 'single_zee',
      distanceOutsideKm: 0,
      nearestFranchisee: matched[0],
      nearestSuburb: { suburb, postcode, state },
      distanceTier: 'inside',
    };
  }

  // 3. Completely Out of Territory - Calculate distance to nearest franchisee territory point
  let minDistance = Infinity;
  let closestFranchisee: { id: string; internalId: string; name: string } | null = null;
  let closestSuburb: { suburb: string; postcode: string; state: string; lat?: number; lng?: number } | null = null;

  for (const f of activeFranchisees) {
    // Strictly evaluate distance against franchisee territoryJson field
    const territories = (Array.isArray(f.territoryJson) ? f.territoryJson : []) as SuburbMapping[];
    if (territories.length === 0) continue;

    for (const t of territories) {
      if (!t) continue;
      const tSub = (t.suburbs || (t as any).suburb || '').trim();
      const tPost = String(t.post_code || (t as any).postcode || '').trim();
      const tState = (t.state || (f as any).state || '').trim();

      if (!tSub && !tPost) continue;

      let tLat = t.lat;
      let tLng = t.lng;

      if (tLat === undefined || tLng === undefined || isNaN(tLat) || isNaN(tLng) || (tLat === 0 && tLng === 0)) {
        const approx = getPostcodeCoordinates(tPost, tState, tSub);
        tLat = approx.lat;
        tLng = approx.lng;
      }

      const dist = calculateDistanceInKm(coordinates.lat, coordinates.lng, tLat, tLng);

      if (dist < minDistance) {
        minDistance = dist;
        closestFranchisee = {
          id: f.id || f.internalId,
          internalId: f.internalId,
          name: f.name || f.mainContact || f.internalId,
        };
        closestSuburb = {
          suburb: tSub || tPost,
          postcode: tPost,
          state: tState,
          lat: tLat,
          lng: tLng,
        };
      }
    }
  }

  const finalDistance = minDistance === Infinity ? 0 : minDistance;

  let distanceTier: TerritoryAuditResult['distanceTier'] = 'out_of_territory';
  if (finalDistance <= 5) distanceTier = 'near_border';
  else if (finalDistance <= 15) distanceTier = 'adjacent';
  else if (finalDistance <= 50) distanceTier = 'out_of_territory';
  else distanceTier = 'remote';

  return {
    leadId: lead.id,
    lead,
    companyName: lead.companyName || 'Unknown Lead',
    suburb,
    state,
    postcode,
    street,
    hasAddress: true,
    coordinates,
    matchedFranchisees: [],
    matchType: 'out_of_territory',
    distanceOutsideKm: finalDistance,
    nearestFranchisee: closestFranchisee,
    nearestSuburb: closestSuburb,
    distanceTier,
  };
}

/**
 * Generates CSV string for bulk export of territory audit results.
 */
export function exportTerritoryAuditToCSV(results: TerritoryAuditResult[]): string {
  const headers = [
    'Prospect+ ID',
    'Company Name',
    'Street Address',
    'Suburb',
    'State',
    'Postcode',
    'Current Franchisee',
    'Current Status',
    'Current Bucket',
    'Account Manager',
    'Dialer Assigned',
    'Territory Classification',
    'Matched Zees Count',
    'Matched Franchisees',
    'Distance Outside Territory (km)',
    'Distance Tier',
    'Nearest Franchisee Name',
    'Nearest Franchisee ID',
    'Nearest Covered Suburb',
    'Nearest Postcode',
  ];

  const escapeCSV = (value: any): string => {
    if (value === null || value === undefined) return '""';
    const str = String(value).replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = results.map(r => {
    const classification = 
      r.matchType === 'multiple_zees' ? 'Multiple Franchisees' :
      r.matchType === 'single_zee' ? 'Single Zee Match' :
      r.matchType === 'out_of_territory' ? 'Out of Territory' : 'Missing Address';

    const matchedNames = r.matchedFranchisees.map(f => `${f.name} (${f.internalId})`).join('; ');

    return [
      escapeCSV(r.leadId),
      escapeCSV(r.companyName),
      escapeCSV(r.street),
      escapeCSV(r.suburb),
      escapeCSV(r.state),
      escapeCSV(r.postcode),
      escapeCSV(r.lead.franchisee || 'MailPlus Pty Ltd'),
      escapeCSV(r.lead.status || ''),
      escapeCSV(r.lead.bucket || ''),
      escapeCSV(r.lead.accountManagerAssigned || 'Unassigned'),
      escapeCSV(r.lead.dialerAssigned || 'Unassigned'),
      escapeCSV(classification),
      escapeCSV(r.matchedFranchisees.length),
      escapeCSV(matchedNames),
      escapeCSV(r.matchType === 'out_of_territory' ? r.distanceOutsideKm : 0),
      escapeCSV(r.distanceTier),
      escapeCSV(r.nearestFranchisee?.name || ''),
      escapeCSV(r.nearestFranchisee?.internalId || ''),
      escapeCSV(r.nearestSuburb?.suburb || ''),
      escapeCSV(r.nearestSuburb?.postcode || ''),
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}
