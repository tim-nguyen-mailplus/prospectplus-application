import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getRoleTier, requireUser } from '@/lib/api-auth';
import { getLocalMilePlusDb } from '@/lib/localmile-db';
import {
  buildSuburbZoneMap,
  DEFAULT_NATIONAL_ZONE_PRICING_CONFIG,
  isCustomerEligibleForZonePricingSync,
  normalizeSuburbKey,
} from '@/lib/localmile-zone-pricing';
import type { SuburbZoneEntry, ZonePricingConfig } from '@/lib/types';

export const dynamic = 'force-dynamic';

function canSyncZonePricing(user: { role?: string; tier?: string }): boolean {
  const tier = user.tier || getRoleTier(user.role);
  return tier === 'tier1_super_admin' || tier === 'tier2_admin' || tier === 'tier6_finance';
}

async function syncSingleFranchiseeToLocalMile(
  adminDb: FirebaseFirestore.Firestore,
  lmDb: FirebaseFirestore.Firestore,
  franSnap: FirebaseFirestore.DocumentSnapshot,
  nationalConfig: ZonePricingConfig
) {
  const fData = franSnap.data() || {};
  const franchiseeId = String(fData.internalId || franSnap.id).trim();
  const franchiseeName = String(fData.name || franchiseeId).trim();

  if (fData.zonePricingStatus !== 'approved') {
    return {
      franchiseeId,
      syncedMaster: false,
      eligibleCustomersSynced: 0,
      skippedCustomers: 0,
      reason: 'not_approved',
    };
  }

  const tier = fData.zonePricingTier || 'national_standard';
  const activeConfig: ZonePricingConfig =
    tier === 'custom' && fData.zonePricingConfig ? fData.zonePricingConfig : nationalConfig;
  const entries: SuburbZoneEntry[] = Array.isArray(fData.suburbZoneEntries) ? fData.suburbZoneEntries : [];
  const suburbZoneMap = buildSuburbZoneMap(entries);
  const nowIso = new Date().toISOString();

  // 1. Write Franchisee Master Map (Option A) to localmile-plus
  await lmDb
    .collection('franchisee_zone_pricing')
    .doc(franchiseeId)
    .set(
      {
        franchiseeId,
        franchiseeName,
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

  // 2. Find ProspectPlus companies & leads assigned to this franchisee
  const [compByIdSnap, compByNameSnap, leadByIdSnap] = await Promise.all([
    adminDb.collection('companies').where('franchisee_id', '==', franchiseeId).get().catch(() => null),
    adminDb.collection('companies').where('franchisee', '==', franchiseeName).get().catch(() => null),
    adminDb.collection('leads').where('franchisee_id', '==', franchiseeId).get().catch(() => null),
  ]);

  const candidateDocs = new Map<string, Record<string, any>>();
  for (const snap of [compByIdSnap, compByNameSnap, leadByIdSnap]) {
    for (const d of snap?.docs || []) {
      if (!candidateDocs.has(d.id)) {
        candidateDocs.set(d.id, d.data() || {});
      }
    }
  }

  let eligibleCustomersSynced = 0;
  let skippedCustomers = 0;

  const docEntries = Array.from(candidateDocs.entries());
  const chunkSize = 400;

  for (let i = 0; i < docEntries.length; i += chunkSize) {
    const chunk = docEntries.slice(i, i + chunkSize);
    const batch = lmDb.batch();
    let batchWrites = 0;

    for (const [companyId, companyData] of chunk) {
      const eligibility = isCustomerEligibleForZonePricingSync(companyData, {
        ...fData,
        zonePricingConfig: activeConfig,
      });

      const lmCompRef = lmDb.collection('companies').doc(companyId);
      const lmCompSnap = await lmCompRef.get().catch(() => null);
      if (!lmCompSnap || !lmCompSnap.exists) {
        skippedCustomers++;
        continue;
      }

      if (!eligibility.eligible) {
        skippedCustomers++;
        continue;
      }

      const pickupSuburb = String(
        companyData.address?.city || companyData.city || companyData.suburb || ''
      )
        .trim()
        .toUpperCase();
      const pickupPostcode = String(
        companyData.address?.zip || companyData.zip || companyData.postcode || ''
      ).trim();
      const pickupKey = normalizeSuburbKey(pickupSuburb, pickupPostcode);
      const matchedPickup = suburbZoneMap[pickupKey];

      batch.set(
        lmCompRef,
        {
          localMileZonePricing: {
            enabled: true,
            franchiseeId,
            tierId: tier,
            pricingVersion: activeConfig.version || 1,
            pickupSuburb,
            pickupPostcode,
            pickupZone: matchedPickup?.zone ?? null,
            syncedAt: nowIso,
          },
          updatedAt: nowIso,
        },
        { merge: true }
      );
      batchWrites++;
      eligibleCustomersSynced++;
    }

    if (batchWrites > 0) {
      await batch.commit();
    }
  }

  return {
    franchiseeId,
    syncedMaster: true,
    eligibleCustomersSynced,
    skippedCustomers,
  };
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    if (!canSyncZonePricing(authResult.user)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Only Admins, SuperAdmins, or Finance Managers can trigger LocalMile sync.' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const publishAll = Boolean(body.publishAll);
    const franchiseeId = String(body.franchiseeId || '').trim();

    if (!publishAll && !franchiseeId) {
      return NextResponse.json(
        { success: false, message: 'Provide either franchiseeId or publishAll: true.' },
        { status: 400 }
      );
    }

    const adminDb = adminApp.firestore();
    const lmDb = getLocalMilePlusDb();
    const nationalSnap = await adminDb.doc('app_settings/localmile_zone_pricing').get();
    const nationalConfig: ZonePricingConfig =
      nationalSnap.exists && nationalSnap.data()?.config
        ? (nationalSnap.data()!.config as ZonePricingConfig)
        : DEFAULT_NATIONAL_ZONE_PRICING_CONFIG;

    const results: any[] = [];
    const nowIso = new Date().toISOString();

    if (publishAll) {
      const franSnaps = await adminDb
        .collection('franchisees')
        .where('zonePricingStatus', '==', 'approved')
        .get();

      for (const franSnap of franSnaps.docs) {
        const fData = franSnap.data() || {};
        const tier = fData.zonePricingTier || 'national_standard';
        if (tier === 'national_standard') {
          await franSnap.ref.update({
            zonePricingConfig: nationalConfig,
            zonePricingUpdatedAt: nowIso,
            zonePricingUpdatedBy: authResult.user.email || authResult.user.uid,
          });
          const refreshed = await franSnap.ref.get();
          results.push(await syncSingleFranchiseeToLocalMile(adminDb, lmDb, refreshed, nationalConfig));
        }
      }

      await adminDb.doc('app_settings/localmile_zone_pricing').set(
        {
          pendingSync: false,
          lastPublishedAt: nowIso,
          lastPublishedByEmail: authResult.user.email || authResult.user.uid,
        },
        { merge: true }
      );
    } else {
      let franSnap = await adminDb.collection('franchisees').doc(franchiseeId).get().catch(() => null);
      if (!franSnap || !franSnap.exists) {
        const q = await adminDb.collection('franchisees').where('internalId', '==', franchiseeId).limit(1).get();
        if (!q.empty) franSnap = q.docs[0];
      }

      if (!franSnap || !franSnap.exists) {
        return NextResponse.json({ success: false, message: 'Franchisee not found.' }, { status: 404 });
      }

      results.push(await syncSingleFranchiseeToLocalMile(adminDb, lmDb, franSnap, nationalConfig));
    }

    const totalCustomersSynced = results.reduce((sum, r) => sum + (r.eligibleCustomersSynced || 0), 0);
    const totalSkipped = results.reduce((sum, r) => sum + (r.skippedCustomers || 0), 0);

    return NextResponse.json({
      success: true,
      publishAll,
      franchiseesProcessed: results.length,
      totalCustomersSynced,
      totalSkipped,
      results,
      message: `Synced ${results.length} franchisee(s) and ${totalCustomersSynced} eligible H2H customer(s) to LocalMile.`,
    });
  } catch (error: any) {
    console.error('[POST /api/localmile/sync-zone-pricing] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to sync zone pricing to LocalMile.' },
      { status: 500 }
    );
  }
}
