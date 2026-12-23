import { adminApp } from '@/lib/firebase-admin';
import { getLocalMilePlusDb } from '@/lib/localmile-db';
import {
  buildSuburbZoneMap,
  DEFAULT_NATIONAL_ZONE_PRICING_CONFIG,
  isCustomerEligibleForZonePricingSync,
  normalizeSuburbKey,
} from '@/lib/localmile-zone-pricing';
import type { SuburbZoneEntry, ZonePricingConfig } from '@/lib/types';

export interface SyncLocalMileFranchiseeParams {
  companyId: string;
  franchiseeId?: string;
  franchiseeName?: string;
  performedByEmail?: string;
}

export interface SyncLocalMileFranchiseeResult {
  success: boolean;
  synced: boolean;
  companyId: string;
  franchiseeId?: string;
  franchiseeName?: string;
  reason?: string;
  message: string;
}

function formatTerritorySuburbs(fData: Record<string, any>): string[] {
  const rawList = Array.isArray(fData.territoryJson)
    ? fData.territoryJson
    : Array.isArray(fData.suburbs)
      ? fData.suburbs
      : [];

  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of rawList) {
    let formatted = '';
    if (typeof item === 'string') {
      formatted = item.trim();
    } else if (item && typeof item === 'object') {
      const suburb = String(item.suburbs || item.suburb || item.name || '').trim().toUpperCase();
      const state = String(item.state || '').trim().toUpperCase();
      const postcode = String(item.post_code || item.postcode || item.zip || '').trim();
      if (suburb && postcode) {
        formatted = state ? `${suburb}, ${state} ${postcode}` : `${suburb} ${postcode}`;
      } else if (suburb) {
        formatted = suburb;
      }
    }

    if (formatted && !seen.has(formatted.toUpperCase())) {
      seen.add(formatted.toUpperCase());
      result.push(formatted);
    }
  }

  return result;
}

function extractLodgementPointFields(fData: Record<string, any>): Record<string, any> {
  const rawPoints = fData.starTrackLodgementPoints;
  if (!rawPoints) return {};

  try {
    const parsed = typeof rawPoints === 'string' ? JSON.parse(rawPoints) : rawPoints;
    const pointsList = Array.isArray(parsed?.data)
      ? parsed.data
      : Array.isArray(parsed)
        ? parsed
        : [];
    if (pointsList.length === 0) return {};

    const primary = pointsList[0];
    const apFields: Record<string, any> = {};
    if (primary.ncl_name) apFields.apName = String(primary.ncl_name);
    if (primary.ncl_address) apFields.apStreet = String(primary.ncl_address);
    if (primary.ncl_suburb) apFields.apSuburb = String(primary.ncl_suburb);
    if (primary.ncl_state) apFields.apState = String(primary.ncl_state);
    if (primary.ncl_postcode) apFields.apPostcode = String(primary.ncl_postcode);
    if (primary.ncl_lat) apFields.apLatitude = String(primary.ncl_lat);
    if (primary.ncl_lng) apFields.apLongitude = String(primary.ncl_lng);
    return apFields;
  } catch {
    return {};
  }
}

async function resolveFranchiseeDoc(
  adminDb: FirebaseFirestore.Firestore,
  franchiseeId?: string,
  franchiseeName?: string
): Promise<FirebaseFirestore.DocumentSnapshot | null> {
  const cleanId = String(franchiseeId || '').trim();
  const cleanName = String(franchiseeName || '').trim();

  if (cleanId) {
    const byDocId = await adminDb.collection('franchisees').doc(cleanId).get().catch(() => null);
    if (byDocId && byDocId.exists) return byDocId;

    const byInternalStr = await adminDb
      .collection('franchisees')
      .where('internalId', '==', cleanId)
      .limit(1)
      .get()
      .catch(() => null);
    if (byInternalStr && !byInternalStr.empty) return byInternalStr.docs[0];

    if (!isNaN(Number(cleanId))) {
      const byInternalNum = await adminDb
        .collection('franchisees')
        .where('internalId', '==', Number(cleanId))
        .limit(1)
        .get()
        .catch(() => null);
      if (byInternalNum && !byInternalNum.empty) return byInternalNum.docs[0];
    }
  }

  if (cleanName && cleanName.toLowerCase() !== 'unassigned') {
    const byName = await adminDb
      .collection('franchisees')
      .where('name', '==', cleanName)
      .limit(1)
      .get()
      .catch(() => null);
    if (byName && !byName.empty) return byName.docs[0];
  }

  return null;
}

/**
 * Syncs a company/lead's franchisee assignment and metadata to the `localmile-plus` Firestore `companies/{companyId}` doc.
 * No-ops safely if the company does not exist in `localmile-plus`.
 */
export async function syncLocalMileCompanyFranchisee(
  params: SyncLocalMileFranchiseeParams
): Promise<SyncLocalMileFranchiseeResult> {
  const companyId = String(params.companyId || '').trim();
  if (!companyId) {
    return {
      success: false,
      synced: false,
      companyId: '',
      reason: 'missing_company_id',
      message: 'Company ID is required.',
    };
  }

  const lmDb = getLocalMilePlusDb();
  const lmCompRef = lmDb.collection('companies').doc(companyId);
  const lmCompSnap = await lmCompRef.get();

  if (!lmCompSnap.exists) {
    return {
      success: true,
      synced: false,
      companyId,
      reason: 'not_found_in_localmile',
      message: `Company ${companyId} does not exist in LocalMile-Plus; no sync required.`,
    };
  }

  const adminDb = adminApp.firestore();

  let targetFranchiseeId = String(params.franchiseeId || '').trim();
  let targetFranchiseeName = String(params.franchiseeName || '').trim();
  let ppData: Record<string, any> = {};

  const [ppCompSnap, ppLeadSnap] = await Promise.all([
    adminDb.collection('companies').doc(companyId).get(),
    adminDb.collection('leads').doc(companyId).get(),
  ]);
  ppData = (ppCompSnap.exists ? ppCompSnap.data() : ppLeadSnap.data()) || {};

  if (!targetFranchiseeId) {
    targetFranchiseeId = String(
      ppData.franchisee_id || ppData.franchiseeId || ppData.franchiseeInternalId || ''
    ).trim();
  }
  if (!targetFranchiseeName) {
    targetFranchiseeName = String(ppData.franchisee || ppData.franchiseeName || '').trim();
  }

  const franSnap = await resolveFranchiseeDoc(adminDb, targetFranchiseeId, targetFranchiseeName);
  if (!franSnap || !franSnap.exists) {
    return {
      success: false,
      synced: false,
      companyId,
      reason: 'franchisee_not_found',
      message: `Could not resolve franchisee (${targetFranchiseeId || targetFranchiseeName || 'unknown'}) in ProspectPlus.`,
    };
  }

  const fData = franSnap.data() || {};
  const resolvedId = String(fData.internalId || franSnap.id || targetFranchiseeId).trim();
  const resolvedName = String(fData.name || targetFranchiseeName || resolvedId).trim();
  const territorySuburbs = formatTerritorySuburbs(fData);
  const apFields = extractLodgementPointFields(fData);
  const nowIso = new Date().toISOString();

  const lmUpdates: Record<string, any> = {
    franchisee: resolvedId,
    franchiseeName: resolvedName,
    franchiseeEmail: String(fData.email || ''),
    franchiseeMobile: String(fData.mobile || ''),
    franchiseeContact: String(fData.mainContact || fData.contactName || resolvedName),
    ...(territorySuburbs.length > 0 ? { franchiseeTerritoryJSON: territorySuburbs } : {}),
    ...apFields,
    updatedAt: nowIso,
  };

  // Sync H2H Zone Pricing ONLY if customer has LocalMile access, H2H services, and franchisee has approved tier
  const eligibility = isCustomerEligibleForZonePricingSync(ppData, fData);
  if (eligibility.eligible) {
    const tier = fData.zonePricingTier || 'national_standard';
    const nationalSnap = await adminDb.doc('app_settings/localmile_zone_pricing').get().catch(() => null);
    const nationalConfig: ZonePricingConfig =
      nationalSnap?.exists && nationalSnap.data()?.config
        ? (nationalSnap.data()!.config as ZonePricingConfig)
        : DEFAULT_NATIONAL_ZONE_PRICING_CONFIG;
    const activeConfig: ZonePricingConfig =
      tier === 'custom' && fData.zonePricingConfig ? fData.zonePricingConfig : nationalConfig;
    const entries: SuburbZoneEntry[] = Array.isArray(fData.suburbZoneEntries) ? fData.suburbZoneEntries : [];
    const suburbZoneMap = buildSuburbZoneMap(entries);

    await lmDb
      .collection('franchisee_zone_pricing')
      .doc(resolvedId)
      .set(
        {
          franchiseeId: resolvedId,
          franchiseeName: resolvedName,
          tierId: tier,
          pricingVersion: activeConfig.version || 1,
          config: activeConfig,
          cbdHub: fData.zonePricingCbdHub || null,
          suburbZoneMap,
          suburbCount: entries.length,
          syncedAt: nowIso,
        },
        { merge: true }
      );

    const pickupSuburb = String(ppData.address?.city || ppData.city || ppData.suburb || '')
      .trim()
      .toUpperCase();
    const pickupPostcode = String(ppData.address?.zip || ppData.zip || ppData.postcode || '').trim();
    const matchedPickup = suburbZoneMap[normalizeSuburbKey(pickupSuburb, pickupPostcode)];

    lmUpdates.localMileZonePricing = {
      enabled: true,
      franchiseeId: resolvedId,
      tierId: tier,
      pricingVersion: activeConfig.version || 1,
      pickupSuburb,
      pickupPostcode,
      pickupZone: matchedPickup?.zone ?? null,
      syncedAt: nowIso,
    };
  }

  await lmCompRef.set(lmUpdates, { merge: true });

  return {
    success: true,
    synced: true,
    companyId,
    franchiseeId: resolvedId,
    franchiseeName: resolvedName,
    message: `Synced LocalMile-Plus company ${companyId} to franchisee ${resolvedName} (${resolvedId}).`,
  };
}
