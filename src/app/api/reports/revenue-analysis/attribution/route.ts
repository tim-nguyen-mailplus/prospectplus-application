import { NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLE_SET = new Set([
  'admin',
  'superadmin',
  'super user',
  'sales manager',
]);

function normalizeRole(role: unknown): string {
  return String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
}

function canEditRevenueAttribution(profile: UserProfile | null): boolean {
  if (!profile) return false;
  if (
    Boolean((profile as any).isSuperAdmin) ||
    Boolean((profile as any).superAdmin)
  ) {
    return true;
  }
  const candidates = [
    profile.activeRole,
    profile.role,
    ...(Array.isArray(profile.assignedRoles) ? profile.assignedRoles : []),
  ];
  return candidates.some((r) => ALLOWED_ROLE_SET.has(normalizeRole(r)));
}

interface AttributionInputItem {
  recordId: string;
  isCompany?: boolean;
  signedUpAccountManager?: string;
}

export async function PATCH(request: Request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let profile: UserProfile | null = null;
  try {
    const db = getFirestore(adminApp);
    const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
    const userDoc = await db.collection('users').doc(decoded.uid).get();
    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 403 });
    }
    const activeRoleHeader = request.headers.get('X-Active-Role');
    const rawData = userDoc.data() as any;
    profile = {
      uid: decoded.uid,
      ...rawData,
      ...(activeRoleHeader ? { activeRole: activeRoleHeader } : {}),
    };
  } catch (err) {
    console.warn('Token verification failed in /api/reports/revenue-analysis/attribution:', err);
    return NextResponse.json({ error: 'Invalid or expired session token' }, { status: 401 });
  }

  if (!canEditRevenueAttribution(profile)) {
    return NextResponse.json(
      { error: 'Only Sales Managers and Admins can update commission attribution or AM review.' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const commissionAttribution = body?.commissionAttribution;
    const confirmAm = body?.confirmAm === true;
    const sharedAm =
      typeof body?.signedUpAccountManager === 'string'
        ? body.signedUpAccountManager.trim()
        : '';
    const isOverride = body?.isOverride === true;
    const updateProfileAm = body?.updateProfileAm === true;

    if (
      commissionAttribution !== undefined &&
      commissionAttribution !== 'am_signed' &&
      commissionAttribution !== 'head_office'
    ) {
      return NextResponse.json(
        { error: 'commissionAttribution must be "am_signed" or "head_office".' },
        { status: 400 }
      );
    }

    const items: AttributionInputItem[] = Array.isArray(body?.items)
      ? body.items
          .map((it: any) => ({
            recordId: String(it?.recordId || '').trim(),
            isCompany: Boolean(it?.isCompany),
            signedUpAccountManager:
              typeof it?.signedUpAccountManager === 'string'
                ? it.signedUpAccountManager.trim()
                : undefined,
          }))
          .filter((it: AttributionInputItem) => Boolean(it.recordId))
      : body?.recordId
        ? [
            {
              recordId: String(body.recordId).trim(),
              isCompany: Boolean(body?.isCompany),
              signedUpAccountManager: sharedAm || undefined,
            },
          ]
        : [];

    if (items.length === 0) {
      return NextResponse.json({ error: 'recordId or items[] is required.' }, { status: 400 });
    }

    const db = getFirestore(adminApp);
    const nowIso = new Date().toISOString();
    const actorName =
      profile?.displayName ||
      [profile?.firstName, profile?.lastName].filter(Boolean).join(' ').trim() ||
      profile?.email ||
      profile?.uid ||
      'Unknown';

    const updatedByRecordId: Record<string, Record<string, any>> = {};
    const writeOps: Promise<any>[] = [];

    for (const item of items) {
      const primaryCollection = item.isCompany ? 'companies' : 'leads';
      const secondaryCollection = item.isCompany ? 'leads' : 'companies';
      const primaryRef = db.collection(primaryCollection).doc(item.recordId);
      const secondaryRef = db.collection(secondaryCollection).doc(item.recordId);

      const [primarySnap, secondarySnap] = await Promise.all([
        primaryRef.get(),
        secondaryRef.get(),
      ]);

      if (!primarySnap.exists && !secondarySnap.exists) {
        continue;
      }

      const targetAm = (item.signedUpAccountManager ?? sharedAm).trim();
      const updatedFields: Record<string, any> = {};

      if (commissionAttribution === 'am_signed' || commissionAttribution === 'head_office') {
        updatedFields.commissionAttribution = commissionAttribution;
        updatedFields.commissionAttributionUpdatedBy = actorName;
        updatedFields.commissionAttributionUpdatedAt = nowIso;
      }

      if (targetAm && (isOverride || !confirmAm)) {
        updatedFields.signedUpAccountManager = targetAm;
        updatedFields.signedUpAccountManagerUpdatedBy = actorName;
        updatedFields.signedUpAccountManagerUpdatedAt = nowIso;
        updatedFields.amConfirmedBy = actorName;
        updatedFields.amConfirmedAt = nowIso;
        if (updateProfileAm) {
          updatedFields.accountManagerAssigned = targetAm;
        }
      } else if (confirmAm) {
        updatedFields.amConfirmedBy = actorName;
        updatedFields.amConfirmedAt = nowIso;
        if (targetAm && targetAm !== 'Unassigned') {
          updatedFields.signedUpAccountManager = targetAm;
          if (!primarySnap.data()?.signedUpAccountManagerUpdatedAt) {
            updatedFields.signedUpAccountManagerUpdatedBy = actorName;
            updatedFields.signedUpAccountManagerUpdatedAt = nowIso;
          }
        }
      }

      if (Object.keys(updatedFields).length === 0) {
        continue;
      }

      updatedByRecordId[item.recordId] = updatedFields;
      if (primarySnap.exists) {
        writeOps.push(primaryRef.update(updatedFields));
      }
      if (secondarySnap.exists) {
        writeOps.push(secondaryRef.update(updatedFields));
      }
    }

    if (writeOps.length === 0) {
      return NextResponse.json(
        { error: 'No matching records or valid update fields found.' },
        { status: 404 }
      );
    }

    await Promise.all(writeOps);

    const firstId = items[0].recordId;
    return NextResponse.json({
      success: true,
      count: Object.keys(updatedByRecordId).length,
      recordId: firstId,
      updatedFields: updatedByRecordId[firstId] || {},
      updatedByRecordId,
    });
  } catch (error) {
    console.error('Error in PATCH /api/reports/revenue-analysis/attribution:', error);
    return NextResponse.json(
      { error: 'Failed to update revenue attribution.' },
      { status: 500 }
    );
  }
}
