import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getRoleTier, requireUser } from '@/lib/api-auth';
import { DEFAULT_NATIONAL_ZONE_PRICING_CONFIG, SERVICE_MULTIPLIERS } from '@/lib/localmile-zone-pricing';
import type { ZoneNumber, ZonePricingConfig, ZonePricingHistoryEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';

const SETTINGS_DOC_PATH = 'app_settings/localmile_zone_pricing';

function isAdminOrFinance(user: { role?: string; tier?: string }): boolean {
  const tier = user.tier || getRoleTier(user.role);
  return tier === 'tier1_super_admin' || tier === 'tier2_admin' || tier === 'tier6_finance';
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    const db = adminApp.firestore();
    const docRef = db.doc(SETTINGS_DOC_PATH);
    const snap = await docRef.get();

    let currentConfig: ZonePricingConfig = DEFAULT_NATIONAL_ZONE_PRICING_CONFIG;
    if (snap.exists && snap.data()?.config) {
      currentConfig = snap.data()!.config as ZonePricingConfig;
    } else {
      // Seed default National Standard ladder on first read
      await docRef.set({
        config: DEFAULT_NATIONAL_ZONE_PRICING_CONFIG,
        pendingSync: false,
        seededAt: new Date().toISOString(),
      });
    }

    const historySnap = await docRef
      .collection('history')
      .orderBy('version', 'desc')
      .limit(50)
      .get()
      .catch(() => null);

    const history: ZonePricingHistoryEntry[] = (historySnap?.docs || []).map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ZonePricingHistoryEntry, 'id'>),
    }));

    return NextResponse.json({
      success: true,
      config: currentConfig,
      pendingSync: Boolean(snap.data()?.pendingSync),
      lastPublishedAt: snap.data()?.lastPublishedAt || null,
      history,
      canEdit: isAdminOrFinance(authResult.user),
    });
  } catch (error: any) {
    console.error('[GET /api/admin/localmile/zone-pricing] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load national zone pricing.' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    if (!isAdminOrFinance(authResult.user)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Only Admins, SuperAdmins, or Finance Managers can update base prices.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const changeReason = String(body.changeReason || '').trim();
    if (!changeReason) {
      return NextResponse.json(
        { success: false, message: 'A changeReason is required when updating base prices.' },
        { status: 400 }
      );
    }

    const incomingZones = body.zones || {};
    const db = adminApp.firestore();
    const docRef = db.doc(SETTINGS_DOC_PATH);
    const snap = await docRef.get();

    const previousConfig: ZonePricingConfig =
      snap.exists && snap.data()?.config
        ? (snap.data()!.config as ZonePricingConfig)
        : DEFAULT_NATIONAL_ZONE_PRICING_CONFIG;

    const updatedZones = { ...previousConfig.zones };
    for (const z of [1, 2, 3, 4, 5, 6] as ZoneNumber[]) {
      const candidate = incomingZones[z] ?? incomingZones[String(z)];
      if (candidate !== undefined) {
        const nextDayBase = Number(typeof candidate === 'object' ? candidate.nextDayBase : candidate);
        if (!Number.isFinite(nextDayBase) || nextDayBase <= 0) {
          return NextResponse.json(
            { success: false, message: `Zone ${z} Next Day base price must be a positive number.` },
            { status: 400 }
          );
        }
        updatedZones[z] = {
          ...updatedZones[z],
          nextDayBase: Math.round(nextDayBase * 100) / 100,
        };
      }
    }

    const fuelSurchargePct =
      body.fuelSurchargePct !== undefined ? Number(body.fuelSurchargePct) : previousConfig.fuelSurchargePct;
    const includedWeightKg =
      body.includedWeightKg !== undefined ? Number(body.includedWeightKg) : previousConfig.includedWeightKg;
    const extraWeightStepKg =
      body.extraWeightStepKg !== undefined ? Number(body.extraWeightStepKg) : previousConfig.extraWeightStepKg;
    const extraWeightRate =
      body.extraWeightRate !== undefined ? Number(body.extraWeightRate) : previousConfig.extraWeightRate;

    if (
      !Number.isFinite(fuelSurchargePct) || fuelSurchargePct < 0 ||
      !Number.isFinite(includedWeightKg) || includedWeightKg <= 0 ||
      !Number.isFinite(extraWeightStepKg) || extraWeightStepKg <= 0 ||
      !Number.isFinite(extraWeightRate) || extraWeightRate < 0
    ) {
      return NextResponse.json(
        { success: false, message: 'Fuel surcharge and weight parameters must be valid non-negative numbers.' },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const nextVersion = (previousConfig.version || 1) + 1;
    const newConfig: ZonePricingConfig = {
      version: nextVersion,
      zones: updatedZones,
      multipliers: { ...SERVICE_MULTIPLIERS },
      fuelSurchargePct,
      includedWeightKg,
      extraWeightStepKg,
      extraWeightRate,
      currency: 'AUD',
      gstExcluded: true,
      updatedAt: nowIso,
      updatedByEmail: authResult.user.email || authResult.user.uid,
    };

    const historyEntry: Omit<ZonePricingHistoryEntry, 'id'> = {
      version: nextVersion,
      effectiveFrom: nowIso,
      changedByUid: authResult.user.uid,
      changedByEmail: authResult.user.email || authResult.user.uid,
      changeReason,
      scope: 'national_standard',
      previousConfig,
      newConfig,
    };

    const batch = db.batch();
    batch.set(
      docRef,
      {
        config: newConfig,
        pendingSync: true,
        updatedAt: nowIso,
        updatedByEmail: authResult.user.email || authResult.user.uid,
      },
      { merge: true }
    );
    batch.set(docRef.collection('history').doc(`v${nextVersion}`), historyEntry);
    batch.set(db.collection('audit_logs').doc(), {
      action: 'UPDATE_NATIONAL_LOCALMILE_ZONE_PRICING',
      version: nextVersion,
      changeReason,
      performedByUid: authResult.user.uid,
      performedByEmail: authResult.user.email || null,
      createdAt: nowIso,
    });
    await batch.commit();

    return NextResponse.json({
      success: true,
      config: newConfig,
      pendingSync: true,
      historyEntry,
      message: `Saved National Base Prices (v${nextVersion}). Click "Publish & Sync All" to propagate to LocalMile.`,
    });
  } catch (error: any) {
    console.error('[PUT /api/admin/localmile/zone-pricing] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update national zone pricing.' },
      { status: 500 }
    );
  }
}
