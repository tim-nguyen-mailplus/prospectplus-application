import { collection, getDocs, doc, query, where, addDoc, updateDoc } from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import type { TaggedAddress, Address } from '@/lib/types';

/**
 * Checks if a service is a banking service (EB, EB2, EB3, CB2, CB3, CB 3, CB, or code/name containing EB/CB)
 */
export function isBankingService(service: any): boolean {
  if (!service) return false;
  const rawStr = (typeof service === 'string' ? service : (service.code || service.name || service.label || '')).toString().trim();
  if (!rawStr) return false;

  const lower = rawStr.toLowerCase();

  // Explicit match set
  const explicitCodes = new Set(['eb', 'eb2', 'eb3', 'cb', 'cb2', 'cb3', 'cb 3', 'express banking', 'cash banking', 'express bank', 'cash bank']);
  if (explicitCodes.has(lower)) return true;

  // Regex check for EB or CB
  return /\b(eb|cb)\b/i.test(rawStr) || /eb/i.test(rawStr) || /cb/i.test(rawStr);
}

/**
 * Checks if any service in an array of selected services is a banking service
 */
export function isBankingServiceSelected(selectedServices: any[]): boolean {
  if (!selectedServices || !Array.isArray(selectedServices)) return false;
  return selectedServices.some(svc => isBankingService(svc));
}

/**
 * Checks if a service is an H2H service (service code/name contains H2H)
 */
export function isH2hService(service: any): boolean {
  if (!service) return false;
  const rawStr = (typeof service === 'string' ? service : (service.code || service.name || service.label || '')).toString().trim();
  if (!rawStr) return false;
  return /h2h/i.test(rawStr);
}

/**
 * Checks if any service in an array of selected services is an H2H service
 */
export function isH2hServiceSelected(selectedServices: any[]): boolean {
  if (!selectedServices || !Array.isArray(selectedServices)) return false;
  return selectedServices.some(svc => isH2hService(svc));
}

/**
 * Haversine formula for distance in kilometers
 */
export function calculateDistanceInKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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
  return R * c;
}

export interface BankLocationOption {
  id: string;
  name: string;
  address1?: string;
  address2?: string;
  suburb?: string;
  city?: string;
  state?: string;
  postCode?: string;
  postcode?: string;
  phone?: string;
  lat?: number;
  latitude?: number;
  lng?: number;
  longitude?: number;
  distanceKm: number | null;
  displayLabel: string;
  raw: any;
}

/**
 * Normalizes state names and abbreviations to standard uppercase shorthand (e.g., 'NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT')
 */
export function normalizeState(stateStr?: string | null): string {
  if (!stateStr) return '';
  const s = stateStr.toString().trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return '';
  if (s === 'nsw' || s === 'newsouthwales') return 'NSW';
  if (s === 'vic' || s === 'victoria') return 'VIC';
  if (s === 'qld' || s === 'queensland') return 'QLD';
  if (s === 'sa' || s === 'southaustralia') return 'SA';
  if (s === 'wa' || s === 'westernaustralia') return 'WA';
  if (s === 'tas' || s === 'tasmania') return 'TAS';
  if (s === 'act' || s === 'australiancapitalterritory') return 'ACT';
  if (s === 'nt' || s === 'northernterritory') return 'NT';
  return stateStr.toString().trim().toUpperCase();
}

/**
 * Retrieves and sorts partner locations of locationType "Bank" in the same state as the lead/company
 */
export function getNearbyBanks(lead: any, partnerLocations: any[]): BankLocationOption[] {
  // Extract site address & coordinates from lead fields
  const leadLatNum = lead?.latitude != null ? Number(lead.latitude) : (lead?.lat != null ? Number(lead.lat) : (lead?.address?.lat != null ? Number(lead.address.lat) : null));
  const leadLngNum = lead?.longitude != null ? Number(lead.longitude) : (lead?.lng != null ? Number(lead.lng) : (lead?.address?.lng != null ? Number(lead.address.lng) : null));

  const leadZip = (lead?.zip || lead?.postcode || lead?.postCode || lead?.address?.zip || lead?.address?.postcode || '').toString().trim();
  const leadCity = (lead?.city || lead?.suburb || lead?.address?.city || lead?.address?.suburb || '').toString().trim().toLowerCase();

  // Extract lead/company state from lead.state (or fallback to address.state)
  const rawLeadState = (lead?.state || lead?.address?.state || '').toString().trim();
  const leadState = normalizeState(rawLeadState);

  // Extract saved bank location identifiers from lead (do NOT fall back to postal/AMPO partner locations)
  const savedLocId = String(lead?.bankLocationId || lead?.bankLocation?.id || lead?.bankLocation?.internalId || '').trim();
  const savedLocName = String(lead?.bankLocationName || lead?.bankLocation?.name || '').trim().toLowerCase();

  const bankLocs: BankLocationOption[] = [];
  const addedIds = new Set<string>();

  partnerLocations.forEach((loc) => {
    const locDocId = String(loc.id || '').trim();
    const locInternalId = String(loc.internalId || '').trim();
    const locName = String(loc.name || loc.locationName || '').trim().toLowerCase();
    const locType = (loc.locationType || loc.type || '').toString().trim().toLowerCase();

    // Check if this location matches the lead's saved location
    const isSavedLocation = Boolean(
      (savedLocId && (locDocId === savedLocId || locInternalId === savedLocId)) ||
      (savedLocName && locName && (locName === savedLocName || locName.includes(savedLocName) || savedLocName.includes(locName)))
    );

    // Accept if it is a Bank, AusPost, LPO, or Post Office location, or if it is the saved location for this lead
    const isBankOrAusPost = locType === 'bank' || locType === 'auspost' || locType === 'lpo' || locType === 'post office' || locType === 'postshop' || !locType;

    if (isSavedLocation || isBankOrAusPost) {
      const locState = normalizeState(loc.state || loc.address?.state);

      // Filter by state unless it is the explicitly saved location for this lead
      if (leadState && !isSavedLocation) {
        if (locState && locState !== leadState) {
          return;
        }
      }

      const locLat = parseFloat(loc.lat || loc.latitude);
      const locLng = parseFloat(loc.lng || loc.longitude);
      const hasCoords = leadLatNum !== null && leadLngNum !== null && !isNaN(leadLatNum) && !isNaN(leadLngNum) && !isNaN(locLat) && !isNaN(locLng);
      const distanceKm = hasCoords ? calculateDistanceInKm(leadLatNum, leadLngNum, locLat, locLng) : null;

      const locPostcode = (loc.postCode || loc.postcode || '').toString().trim();
      const locSuburb = (loc.suburb || loc.city || '').toString().trim();

      let label = loc.name || 'Bank Location';
      const addrStr = [loc.address1, locSuburb, loc.state, locPostcode].filter(Boolean).join(', ');
      if (addrStr) label += ` - ${addrStr}`;

      if (distanceKm !== null) {
        label += ` (${distanceKm.toFixed(1)} km away)`;
      } else if (leadZip && locPostcode === leadZip) {
        label += ` (Postcode Match)`;
      } else if (leadCity && locSuburb.toLowerCase() === leadCity) {
        label += ` (Suburb Match)`;
      }

      const optionId = locDocId || locInternalId;
      if (!addedIds.has(optionId)) {
        addedIds.add(optionId);
        bankLocs.push({
          id: optionId,
          name: loc.name || 'Bank Location',
          address1: loc.address1,
          address2: loc.address2,
          suburb: loc.suburb,
          city: loc.city || loc.suburb,
          state: loc.state,
          postCode: loc.postCode || loc.postcode,
          postcode: loc.postCode || loc.postcode,
          phone: loc.phone,
          lat: isNaN(locLat) ? undefined : locLat,
          latitude: isNaN(locLat) ? undefined : locLat,
          lng: isNaN(locLng) ? undefined : locLng,
          longitude: isNaN(locLng) ? undefined : locLng,
          distanceKm,
          displayLabel: label,
          raw: loc,
        });
      }
    }
  });

  // Sort: saved location first, then closest distance, postcode match, suburb match, then name
  bankLocs.sort((a, b) => {
    const aDocId = String(a.raw.id || '').trim();
    const aIntId = String(a.raw.internalId || '').trim();
    const aName = String(a.name || '').trim().toLowerCase();
    const bDocId = String(b.raw.id || '').trim();
    const bIntId = String(b.raw.internalId || '').trim();
    const bName = String(b.name || '').trim().toLowerCase();

    const isASaved = Boolean(savedLocId && (aDocId === savedLocId || aIntId === savedLocId)) || Boolean(savedLocName && aName && (aName === savedLocName || aName.includes(savedLocName) || savedLocName.includes(aName)));
    const isBSaved = Boolean(savedLocId && (bDocId === savedLocId || bIntId === savedLocId)) || Boolean(savedLocName && bName && (bName === savedLocName || bName.includes(savedLocName) || savedLocName.includes(bName)));
    if (isASaved && !isBSaved) return -1;
    if (isBSaved && !isASaved) return 1;

    if (a.distanceKm !== null && b.distanceKm !== null) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.distanceKm !== null) return -1;
    if (b.distanceKm !== null) return 1;

    const postcodeA = a.postCode || '';
    const postcodeB = b.postCode || '';
    if (leadZip && postcodeA === leadZip && postcodeB !== leadZip) return -1;
    if (leadZip && postcodeB === leadZip && postcodeA !== leadZip) return 1;

    const suburbA = (a.suburb || '').toLowerCase();
    const suburbB = (b.suburb || '').toLowerCase();
    if (leadCity && suburbA === leadCity && suburbB !== leadCity) return -1;
    if (leadCity && suburbB === leadCity && suburbA !== leadCity) return 1;

    return a.name.localeCompare(b.name);
  });

  return bankLocs;
}

/**
 * Saves or updates a tagged address (e.g. 'EB/CB Bank' or 'H2H Address') for a lead or company in subcollection `{colName}/{leadId}/addresses`
 */
export async function saveOrUpdateTaggedAddress(
  leadId: string,
  addressData: Partial<Address> & { tag: 'EB/CB Bank' | 'H2H Address'; [key: string]: any },
  isCompany: boolean = false
): Promise<string> {
  if (!leadId) return '';
  const colName = isCompany ? 'companies' : 'leads';
  const addressesRef = collection(firestore, colName, leadId, 'addresses');
  const q = query(addressesRef, where('tag', '==', addressData.tag));
  const existingSnap = await getDocs(q);

  const payload = {
    tag: addressData.tag,
    attention: addressData.attention || '',
    address1: addressData.address1 || '',
    street: addressData.street || addressData.address1 || '',
    city: addressData.city || addressData.suburb || '',
    suburb: addressData.suburb || addressData.city || '',
    state: addressData.state || '',
    zip: addressData.zip || addressData.postCode || addressData.postcode || '',
    postCode: addressData.zip || addressData.postCode || addressData.postcode || '',
    country: addressData.country || 'Australia',
    lat: addressData.lat ?? addressData.latitude ?? null,
    lng: addressData.lng ?? addressData.longitude ?? null,
    updatedAt: new Date().toISOString()
  };

  if (!existingSnap.empty) {
    const existingDocRef = doc(firestore, colName, leadId, 'addresses', existingSnap.docs[0].id);
    await updateDoc(existingDocRef, payload);
    return existingSnap.docs[0].id;
  } else {
    const newDoc = await addDoc(addressesRef, {
      ...payload,
      createdAt: new Date().toISOString()
    });
    return newDoc.id;
  }
}
