import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getRoleTier, requireUser } from '@/lib/api-auth';
import { DEFAULT_NATIONAL_ZONE_PRICING_CONFIG } from '@/lib/localmile-zone-pricing';
import type { SuburbZoneEntry, ZonePricingConfig } from '@/lib/types';

export const dynamic = 'force-dynamic';

async function resolveFranchiseeDoc(db: FirebaseFirestore.Firestore, internalId: string) {
  const clean = String(internalId || '').trim();
  const byDoc = await db.collection('franchisees').doc(clean).get().catch(() => null);
  if (byDoc && byDoc.exists) return byDoc;

  const byStr = await db.collection('franchisees').where('internalId', '==', clean).limit(1).get().catch(() => null);
  if (byStr && !byStr.empty) return byStr.docs[0];

  if (!isNaN(Number(clean))) {
    const byNum = await db
      .collection('franchisees')
      .where('internalId', '==', Number(clean))
      .limit(1)
      .get()
      .catch(() => null);
    if (byNum && !byNum.empty) return byNum.docs[0];
  }
  return null;
}

function isAdminOrSuperAdmin(user: { role?: string; tier?: string }): boolean {
  const tier = user.tier || getRoleTier(user.role);
  return tier === 'tier1_super_admin' || tier === 'tier2_admin';
}

function canEditCustomRates(user: { role?: string; tier?: string }): boolean {
  const tier = user.tier || getRoleTier(user.role);
  return tier === 'tier1_super_admin' || tier === 'tier2_admin' || tier === 'tier6_finance';
}

function canAccessFranchisee(
  user: { uid: string; email?: string; role?: string; tier?: string; franchiseeId?: string },
  fData: Record<string, any>,
  docId: string
): boolean {
  if (isAdminOrSuperAdmin(user)) return true;
  const tier = user.tier || getRoleTier(user.role);
  if (tier === 'tier6_finance') return true;

  const userFranId = String(user.franchiseeId || '').trim();
  const fInternal = String(fData.internalId || docId).trim();
  if (userFranId && (userFranId === fInternal || userFranId === docId)) return true;

  if (fData.currentOwnerUserId === user.uid) return true;
  if (Array.isArray(fData.linkedUserIds) && fData.linkedUserIds.includes(user.uid)) return true;
  if (user.email && fData.email && String(fData.email).toLowerCase() === user.email.toLowerCase()) return true;

  return false;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ internalId: string }> }
) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    const { internalId } = await context.params;
    const db = adminApp.firestore();
    const franSnap = await resolveFranchiseeDoc(db, internalId);

    if (!franSnap || !franSnap.exists) {
      return NextResponse.json({ success: false, message: 'Franchisee not found.' }, { status: 404 });
    }

    const fData = franSnap.data() || {};
    if (!canAccessFranchisee(authResult.user, fData, franSnap.id)) {
      return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 });
    }

    const nationalSnap = await db.doc('app_settings/localmile_zone_pricing').get();
    const nationalConfig: ZonePricingConfig =
      nationalSnap.exists && nationalSnap.data()?.config
        ? (nationalSnap.data()!.config as ZonePricingConfig)
        : DEFAULT_NATIONAL_ZONE_PRICING_CONFIG;

    const tier = fData.zonePricingTier || 'national_standard';
    const effectiveConfig: ZonePricingConfig =
      tier === 'custom' && fData.zonePricingConfig ? fData.zonePricingConfig : nationalConfig;

    // Pre-seed suburbZoneEntries from territoryJson if not yet configured
    let suburbZoneEntries: SuburbZoneEntry[] = Array.isArray(fData.suburbZoneEntries)
      ? fData.suburbZoneEntries
      : [];

    if (suburbZoneEntries.length === 0 && Array.isArray(fData.territoryJson)) {
      suburbZoneEntries = fData.territoryJson
        .filter((item: any) => item && (item.suburbs || item.suburb))
        .map((item: any) => ({
          suburb: String(item.suburbs || item.suburb || '').trim().toUpperCase(),
          postcode: String(item.post_code || item.postcode || '').trim(),
          state: String(item.state || '').trim().toUpperCase(),
          zone: 1 as const,
          serviced: true,
          lat: typeof item.lat === 'number' ? item.lat : undefined,
          lng: typeof item.lng === 'number' ? item.lng : undefined,
        }));
    }

    const historySnap = await franSnap.ref
      .collection('zone_pricing_history')
      .orderBy('createdAt', 'desc')
      .limit(30)
      .get()
      .catch(() => null);

    return NextResponse.json({
      success: true,
      franchisee: {
        id: franSnap.id,
        internalId: String(fData.internalId || franSnap.id),
        name: fData.name || '',
        zonePricingTier: tier,
        zonePricingStatus: fData.zonePricingStatus || 'draft',
        zonePricingConfig: effectiveConfig,
        zonePricingCbdHub: fData.zonePricingCbdHub || null,
        zonePricingUpdatedAt: fData.zonePricingUpdatedAt || null,
        zonePricingUpdatedBy: fData.zonePricingUpdatedBy || null,
        zonePricingApprovedAt: fData.zonePricingApprovedAt || null,
        zonePricingApprovedBy: fData.zonePricingApprovedBy || null,
      },
      nationalConfig,
      suburbZoneEntries,
      history: (historySnap?.docs || []).map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (error: any) {
    console.error('[GET /api/franchisees/[internalId]/zone-pricing] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load franchisee zone pricing.' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ internalId: string }> }
) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    const { internalId } = await context.params;
    const db = adminApp.firestore();
    const franSnap = await resolveFranchiseeDoc(db, internalId);

    if (!franSnap || !franSnap.exists) {
      return NextResponse.json({ success: false, message: 'Franchisee not found.' }, { status: 404 });
    }

    const fData = franSnap.data() || {};
    if (!canAccessFranchisee(authResult.user, fData, franSnap.id)) {
      return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 });
    }

    const body = await request.json();
    const entries = Array.isArray(body.suburbZoneEntries) ? (body.suburbZoneEntries as SuburbZoneEntry[]) : [];

    for (const entry of entries) {
      if (!entry.suburb || !entry.postcode) {
        return NextResponse.json(
          { success: false, message: 'Every suburb entry must include a suburb name and postcode.' },
          { status: 400 }
        );
      }
      if (
        entry.suggestedZone !== undefined &&
        entry.zone !== entry.suggestedZone &&
        !String(entry.overrideReason || '').trim()
      ) {
        return NextResponse.json(
          {
            success: false,
            message: `Override reason is required for ${entry.suburb} (${entry.postcode}) because zone ${entry.zone} differs from suggested zone ${entry.suggestedZone}.`,
          },
          { status: 400 }
        );
      }
    }

    const adminCaller = isAdminOrSuperAdmin(authResult.user);
    const rateEditor = canEditCustomRates(authResult.user);
    const submitForReview = Boolean(body.submitForReview);
    const approveImmediately = Boolean(body.approveImmediately) && adminCaller;

    const nextStatus: 'draft' | 'pending_review' | 'approved' = approveImmediately
      ? 'approved'
      : submitForReview
        ? 'pending_review'
        : 'draft';

    const requestedTier =
      rateEditor && (body.zonePricingTier === 'custom' || body.zonePricingTier === 'national_standard')
        ? body.zonePricingTier
        : fData.zonePricingTier || 'national_standard';

    const nationalSnap = await db.doc('app_settings/localmile_zone_pricing').get();
    const nationalConfig: ZonePricingConfig =
      nationalSnap.exists && nationalSnap.data()?.config
        ? (nationalSnap.data()!.config as ZonePricingConfig)
        : DEFAULT_NATIONAL_ZONE_PRICING_CONFIG;

    const resolvedConfig: ZonePricingConfig =
      requestedTier === 'custom' && rateEditor && body.zonePricingConfig
        ? body.zonePricingConfig
        : requestedTier === 'custom' && fData.zonePricingConfig
          ? fData.zonePricingConfig
          : nationalConfig;

    const nowIso = new Date().toISOString();
    const actor = authResult.user.email || authResult.user.uid;

    const updates: Record<string, any> = {
      zonePricingTier: requestedTier,
      zonePricingStatus: nextStatus,
      zonePricingConfig: resolvedConfig,
      suburbZoneEntries: entries,
      zonePricingUpdatedAt: nowIso,
      zonePricingUpdatedBy: actor,
    };

    if (body.zonePricingCbdHub) {
      updates.zonePricingCbdHub = body.zonePricingCbdHub;
    }

    if (approveImmediately) {
      updates.zonePricingApprovedAt = nowIso;
      updates.zonePricingApprovedBy = actor;
    }

    const batch = db.batch();
    batch.update(franSnap.ref, updates);
    batch.set(franSnap.ref.collection('zone_pricing_history').doc(), {
      status: nextStatus,
      tier: requestedTier,
      customRateReason: body.customRateReason ? String(body.customRateReason).trim() : null,
      configVersion: resolvedConfig.version || 1,
      suburbCount: entries.length,
      servicedCount: entries.filter((e) => e.serviced).length,
      changedByUid: authResult.user.uid,
      changedByEmail: actor,
      createdAt: nowIso,
    });
    batch.set(db.collection('audit_logs').doc(), {
      action: approveImmediately ? 'APPROVE_FRANCHISEE_ZONE_PRICING' : 'SAVE_FRANCHISEE_ZONE_PRICING',
      franchiseeId: String(fData.internalId || franSnap.id),
      status: nextStatus,
      suburbCount: entries.length,
      performedByUid: authResult.user.uid,
      performedByEmail: actor,
      createdAt: nowIso,
    });
    await batch.commit();

    return NextResponse.json({
      success: true,
      status: nextStatus,
      zonePricingTier: requestedTier,
      zonePricingConfig: resolvedConfig,
      suburbCount: entries.length,
      message: approveImmediately
        ? 'Zone pricing saved and approved.'
        : submitForReview
          ? 'Zone pricing submitted for Head Office review.'
          : 'Zone pricing draft saved.',
    });
  } catch (error: any) {
    console.error('[PUT /api/franchisees/[internalId]/zone-pricing] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to save franchisee zone pricing.' },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ internalId: string }> }
) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    if (!isAdminOrSuperAdmin(authResult.user)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Only Admins or SuperAdmins can approve franchisee zone pricing.' },
        { status: 403 }
      );
    }

    const { internalId } = await context.params;
    const db = adminApp.firestore();
    const franSnap = await resolveFranchiseeDoc(db, internalId);

    if (!franSnap || !franSnap.exists) {
      return NextResponse.json({ success: false, message: 'Franchisee not found.' }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const actor = authResult.user.email || authResult.user.uid;

    await franSnap.ref.update({
      zonePricingStatus: 'approved',
      zonePricingApprovedAt: nowIso,
      zonePricingApprovedBy: actor,
    });

    await db.collection('audit_logs').add({
      action: 'APPROVE_FRANCHISEE_ZONE_PRICING',
      franchiseeId: String(franSnap.data()?.internalId || franSnap.id),
      performedByUid: authResult.user.uid,
      performedByEmail: actor,
      createdAt: nowIso,
    });

    return NextResponse.json({
      success: true,
      status: 'approved',
      approvedAt: nowIso,
      approvedBy: actor,
      message: 'Franchisee zone pricing approved.',
    });
  } catch (error: any) {
    console.error('[POST /api/franchisees/[internalId]/zone-pricing] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to approve franchisee zone pricing.' },
      { status: 500 }
    );
  }
}
