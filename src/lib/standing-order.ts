/**
 * Standing Order Form (SOF / R9B) Service Eligibility
 * 
 * The Standing Order Form (SCF / SOF R9B) is generated for Australia Post
 * PO Box pickup services (AMPO and AMPO package bundles) as well as
 * AM Street (AMStreet / Pickup and Delivery of Street Addressed Mail) services.
 */

export interface SofEligibleService {
  code: string;
  name: string;
  netsuiteItemId: string;
  netsuiteItemName: string;
}

export const SOF_ELIGIBLE_SERVICES: readonly SofEligibleService[] = [
  { code: 'AMPO', name: 'AMPO', netsuiteItemId: '24', netsuiteItemName: 'Pick up and Delivery from PO' },
  { code: 'AMPO 10', name: 'AMPO 10', netsuiteItemId: '8912', netsuiteItemName: 'Pick up and Delivery from PO 10' },
  { code: 'AMPO 2', name: 'AMPO 2', netsuiteItemId: '60', netsuiteItemName: 'Pick up and Delivery from PO 2' },
  { code: 'AMPO 3', name: 'AMPO 3', netsuiteItemId: '61', netsuiteItemName: 'Pick up and Delivery from PO 3' },
  { code: 'AMPO 4', name: 'AMPO 4', netsuiteItemId: '72', netsuiteItemName: 'Pick up and Delivery from PO 4' },
  { code: 'AMPO 5', name: 'AMPO 5', netsuiteItemId: '8907', netsuiteItemName: 'Pick up and Delivery from PO 5' },
  { code: 'AMPO 6', name: 'AMPO 6', netsuiteItemId: '8908', netsuiteItemName: 'Pick up and Delivery from PO 6' },
  { code: 'AMPO 7', name: 'AMPO 7', netsuiteItemId: '8909', netsuiteItemName: 'Pick up and Delivery from PO 7' },
  { code: 'AMPO 8', name: 'AMPO 8', netsuiteItemId: '8910', netsuiteItemName: 'Pick up and Delivery from PO 8' },
  { code: 'AMPO 9', name: 'AMPO 9', netsuiteItemId: '8911', netsuiteItemName: 'Pick up and Delivery from PO 9' },
  { code: 'AMStreet', name: 'AMStreet', netsuiteItemId: '138', netsuiteItemName: 'Pickup and Delivery of Street Addressed Mail' },
  { code: 'AM Street', name: 'AM Street', netsuiteItemId: '138', netsuiteItemName: 'Pickup and Delivery of Street Addressed Mail' },
  { code: 'Package: AMPO & H2H', name: 'Package: AMPO & H2H', netsuiteItemId: '79', netsuiteItemName: 'Package: Pickup from PO & Hand to Hand Delivery' },
  { code: 'Package: AMPO & PMPO', name: 'Package: AMPO & PMPO', netsuiteItemId: '76', netsuiteItemName: 'Package: Pickup from PO & Lodge Outgoing Mail' },
  { code: 'Package: AMPO & PMPO 2', name: 'Package: AMPO & PMPO 2', netsuiteItemId: '10793', netsuiteItemName: 'Package: Pickup from PO & Lodge Outgoing Mail 2' },
  { code: 'Package: AMPO & PMPO 3', name: 'Package: AMPO & PMPO 3', netsuiteItemId: '10794', netsuiteItemName: 'Package: Pickup from PO & Lodge Outgoing Mail 3' },
  { code: 'Package: AMPO 2 PO Box', name: 'Package: AMPO 2 PO Box', netsuiteItemId: '78', netsuiteItemName: 'Package: Pickup & Delivery from 2 PO' },
  { code: 'Package: AMPO, PMPO & EB', name: 'Package: AMPO, PMPO & EB', netsuiteItemId: '77', netsuiteItemName: 'Package: Pickup from PO, Lodge Outgoing Mail & Express Bank' },
  { code: 'Package: AMST & AMPO', name: 'Package: AMST & AMPO', netsuiteItemId: '9223', netsuiteItemName: 'Package: Pick Up and Delivery of Street & PO' },
] as const;

export const SOF_ELIGIBLE_ITEM_IDS = new Set<string>([
  ...SOF_ELIGIBLE_SERVICES.map(s => s.netsuiteItemId),
  '501', // Catalog alias for AMPO
]);

export const SOF_ELIGIBLE_CODES = new Set<string>(
  SOF_ELIGIBLE_SERVICES.map(s => s.code.toLowerCase())
);

export const SOF_ELIGIBLE_NETSUITE_NAMES = new Set<string>(
  SOF_ELIGIBLE_SERVICES.map(s => s.netsuiteItemName.toLowerCase())
);

function matchesAmStreetText(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  if (!lower) return false;
  const compact = lower.replace(/[\s_-]+/g, '');
  return (
    compact.includes('amstreet') ||
    lower.includes('am street') ||
    /\bamst\b/.test(lower) ||
    lower.includes('pickup and delivery of street') ||
    lower.includes('pick up and delivery of street') ||
    lower.includes('street addressed mail')
  );
}

function matchesSofEligibleText(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  const lower = s.toLowerCase();

  // Check direct ID, code, or NetSuite item name match
  if (
    SOF_ELIGIBLE_ITEM_IDS.has(s) ||
    SOF_ELIGIBLE_CODES.has(lower) ||
    SOF_ELIGIBLE_NETSUITE_NAMES.has(lower)
  ) {
    return true;
  }

  // Check AM Street / AMStreet / AMST patterns
  if (matchesAmStreetText(lower)) {
    return true;
  }

  // Explicitly reject standalone non-AMPO / non-AMStreet services
  if (
    lower.startsWith('pmpo') ||
    lower.includes('mail processing') ||
    lower.includes('redirection') ||
    lower === 'package: pmpo & eb'
  ) {
    return false;
  }

  // Must contain 'ampo' or match known PO pickup item descriptions
  return (
    lower.includes('ampo') ||
    lower.includes('pick up and delivery from po') ||
    lower.includes('pickup from po') ||
    lower.includes('pickup & delivery from 2 po')
  );
}

/**
 * Checks whether an individual service is an AM Street service (e.g. AMStreet, AM Street, Package: AMST & AMPO).
 */
export function isAmStreetService(service: any): boolean {
  if (!service) return false;

  if (typeof service === 'string') {
    const s = service.trim();
    if (!s) return false;
    if (s === '138' || s === '9223') return true;
    return matchesAmStreetText(s);
  }

  const candidateFields = [
    service.code,
    service.itemCode,
    service.name,
    service.service,
    service.serviceName,
    service.itemName,
    service.netsuiteItemName,
    service.displayName,
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  if (candidateFields.some(f => matchesAmStreetText(f))) {
    return true;
  }

  const nsId = String(service.netsuiteItemId || service.itemId || '').trim();
  if (nsId === '138' || nsId === '9223') {
    return true;
  }

  if (candidateFields.length === 0) {
    const fallbackId = String(service.id || '').trim();
    if (fallbackId === '138' || fallbackId === '9223') return true;
  }

  return false;
}

/**
 * Checks whether an individual service is eligible for Standing Order Form creation
 * (includes both AMPO services/packages and AM Street services).
 */
export function isSofEligibleService(service: any): boolean {
  if (!service) return false;

  // If service is a string (e.g. service code, name, or itemId)
  if (typeof service === 'string') {
    return matchesSofEligibleText(service);
  }

  // If service is an object (ServiceLineItem, LeadService, ServiceSelection, etc.)
  const candidateFields = [
    service.code,
    service.itemCode,
    service.name,
    service.service,
    service.serviceName,
    service.itemName,
    service.netsuiteItemName,
    service.displayName,
  ]
    .map(v => String(v || '').trim())
    .filter(Boolean);

  if (candidateFields.some(f => matchesSofEligibleText(f))) {
    return true;
  }

  const nsItemId = String(service.netsuiteItemId || service.itemId || '').trim();
  if (nsItemId && SOF_ELIGIBLE_ITEM_IDS.has(nsItemId)) {
    return true;
  }

  if (candidateFields.length === 0) {
    const rawId = String(service.id || '').trim();
    if (rawId && SOF_ELIGIBLE_ITEM_IDS.has(rawId)) {
      return true;
    }
  }

  return false;
}

/**
 * Checks whether a lead, company, or SCF record belongs to the LPO Network / LPO conversion flow.
 * LPO records never require or use an Australia Post Standing Order Form (SOF / R9B).
 */
export function isLpoEntity(data: any): boolean {
  if (!data) return false;
  const bucket = String(data.bucket || '').trim().toLowerCase();
  const source = String(data.source || '').trim().toLowerCase();
  const leadSource = String(data.leadSource || '').trim().toLowerCase();
  const campaign = String(data.campaign || data.campaignName || '').trim().toLowerCase();
  const accountType = String(data.accountType || '').trim().toLowerCase();

  return Boolean(
    data.isLpoLead === true ||
    data.lpoLeadId ||
    data.linkedLpoLeadId ||
    bucket === 'lpo_network' ||
    bucket === 'lpo network' ||
    bucket === 'lpo_plus' ||
    source === 'lpo lead conversion' ||
    leadSource === 'lpo expressions of interest' ||
    campaign === 'lpo network onboarding' ||
    accountType === 'lpo'
  );
}

/**
 * Checks whether a lead or company entity has at least one SOF-eligible service (AMPO or AM Street).
 * Note: Returns false for LPO leads/companies because SOF is not applicable to LPOs.
 * Supports:
 * - Direct services array (data.services or data.selectedServices)
 * - Scheduled / staged future service change (data.scheduledServiceChange?.services)
 * - Associated SCF records (data.scfs or data.scfLinks)
 */
export function checkHasAmpo(data: any): boolean {
  if (!data || isLpoEntity(data)) return false;

  const directServices = Array.isArray(data.services) 
    ? data.services 
    : Array.isArray(data.selectedServices) 
      ? data.selectedServices 
      : [];

  if (directServices.some((s: any) => isSofEligibleService(s))) {
    return true;
  }

  // Check scheduledServiceChange (future service commencement staged upon SCF acceptance)
  if (data.scheduledServiceChange && Array.isArray(data.scheduledServiceChange.services)) {
    if (data.scheduledServiceChange.services.some((s: any) => isSofEligibleService(s))) {
      return true;
    }
  }

  // Check embedded scfs array or scfLinks array if present on object
  const scfs = Array.isArray(data.scfs) ? data.scfs : Array.isArray(data.scfLinks) ? data.scfLinks : [];
  for (const scf of scfs) {
    if (scf && scf.status !== 'Cancelled' && Array.isArray(scf.services)) {
      if (scf.services.some((s: any) => isSofEligibleService(s))) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Checks whether a lead or company entity has an AM Street service.
 */
export function checkHasAmStreet(data: any): boolean {
  if (!data || isLpoEntity(data)) return false;

  const directServices = Array.isArray(data.services)
    ? data.services
    : Array.isArray(data.selectedServices)
      ? data.selectedServices
      : [];

  if (directServices.some((s: any) => isAmStreetService(s))) {
    return true;
  }

  if (data.scheduledServiceChange && Array.isArray(data.scheduledServiceChange.services)) {
    if (data.scheduledServiceChange.services.some((s: any) => isAmStreetService(s))) {
      return true;
    }
  }

  const scfs = Array.isArray(data.scfs) ? data.scfs : Array.isArray(data.scfLinks) ? data.scfLinks : [];
  for (const scf of scfs) {
    if (scf && scf.status !== 'Cancelled' && Array.isArray(scf.services)) {
      if (scf.services.some((s: any) => isAmStreetService(s))) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Validates whether a lead or company record has a postal address populated.
 */
export function checkHasPostalAddress(data: any): boolean {
  if (!data) return false;
  if (data.postalAddress) {
    const p = data.postalAddress;
    if (p.street || p.address1 || p.city || p.zip) return true;
  }
  return !!(data.postalAddress1 || data.boxNumber || data.postalStreet);
}

/**
 * Validates whether a lead or company record has a street / premises address populated.
 */
export function checkHasStreetAddress(data: any): boolean {
  if (!data) return false;
  if (data.address) {
    const a = data.address;
    if (a.street || a.address1 || a.city || a.zip) return true;
  }
  if (data.addressDetails) {
    const ad = data.addressDetails;
    if (ad.street || ad.suburb || ad.postcode) return true;
  }
  return !!(data.street || data.address1 || data.city || data.zip || data.postcode);
}

/**
 * Validates whether a lead or company has the required address for SOF generation:
 * - Postal/PO Box address for AMPO services, OR
 * - Street/Premises address (or Postal address) when AM Street is present.
 */
export function checkHasSofAddress(data: any): boolean {
  if (!data) return false;
  if (checkHasPostalAddress(data)) return true;
  if (checkHasAmStreet(data) && checkHasStreetAddress(data)) return true;
  return false;
}

/**
 * Checks if a lead has both an SOF-eligible service (AMPO or AM Street) and a valid address for SOF.
 */
export function isLeadSofEligible(data: any): boolean {
  return checkHasAmpo(data) && checkHasSofAddress(data);
}
