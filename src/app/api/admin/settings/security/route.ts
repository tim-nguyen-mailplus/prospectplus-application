import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireAdminOrSuperAdmin, requireSuperAdmin } from '@/lib/api-auth';

const db = getFirestore(adminApp);
const SECURITY_SETTINGS_DOC = 'system_settings/security';

export async function GET(request: Request) {
  try {
    const authResult = await requireAdminOrSuperAdmin(request);
    if (authResult.errorResponse) return authResult.errorResponse;
    const docSnap = await db.doc(SECURITY_SETTINGS_DOC).get();
    const data = docSnap.exists ? docSnap.data() || {} : {};

    // Compute live stats for Franchisees
    const usersSnap = await db.collection('users').get();
    let totalFranchisees = 0;
    let withMobile = 0;
    let missingMobile = 0;
    let confirmed = 0;
    let pendingConfirmation = 0;
    let missingInfo = 0;

    usersSnap.forEach((d) => {
      const u = d.data() || {};
      const roleStr = (u.role || u.activeRole || '').toString().toLowerCase();
      const assigned = Array.isArray(u.assignedRoles)
        ? u.assignedRoles.map((r: any) => String(r).toLowerCase())
        : [];
      const isFran = roleStr === 'franchisee' || assigned.includes('franchisee');

      if (isFran && !u.disabled) {
        totalFranchisees++;
        const mob = (u.mobileNumber || u.phoneNumber || '').toString().trim();
        const personalEmail = (u.personalEmail || '').toString().trim();
        const isConfirmed = Boolean(u.contactDetailsConfirmed || u.mobileVerified);

        if (mob) {
          withMobile++;
        } else {
          missingMobile++;
        }

        if (isConfirmed) {
          confirmed++;
        } else if (mob && personalEmail) {
          pendingConfirmation++;
        } else {
          missingInfo++;
        }
      }
    });

    return NextResponse.json({
      success: true,
      franchisee2FAEnabled: Boolean(data.franchisee2FAEnabled),
      updatedAt: data.updatedAt || null,
      updatedBy: data.updatedBy || null,
      updatedByEmail: data.updatedByEmail || null,
      stats: {
        totalFranchisees,
        withMobile,
        missingMobile,
        confirmed,
        pendingConfirmation,
        missingInfo,
      },
    });
  } catch (error: any) {
    console.error('[Security Settings GET Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch security settings' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const authResult = await requireSuperAdmin(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload' },
        { status: 400 }
      );
    }

    const { franchisee2FAEnabled } = body || {};

    if (typeof franchisee2FAEnabled !== 'boolean') {
      return NextResponse.json(
        { success: false, message: 'franchisee2FAEnabled boolean parameter is required' },
        { status: 400 }
      );
    }

    const callerName =
      `${authResult.user.userProfile?.firstName || ''} ${authResult.user.userProfile?.lastName || ''}`.trim() ||
      authResult.user.userProfile?.displayName ||
      authResult.user.email ||
      'Super Admin';

    const payload = {
      franchisee2FAEnabled,
      updatedAt: new Date().toISOString(),
      updatedBy: callerName,
      updatedByUid: authResult.user.uid,
      updatedByEmail: authResult.user.email || 'admin@mailplus.com.au',
    };

    await db.doc(SECURITY_SETTINGS_DOC).set(payload, { merge: true });

    // Synchronize requires2FA flag across active franchisee accounts in Firestore
    try {
      const usersSnap = await db.collection('users').get();
      const batch = db.batch();
      let batchCount = 0;
      usersSnap.forEach((d) => {
        const u = d.data() || {};
        const roleStr = (u.role || u.activeRole || u.defaultRole || '').toString().toLowerCase();
        const assigned = Array.isArray(u.assignedRoles)
          ? u.assignedRoles.map((r: any) => String(r).toLowerCase())
          : [];
        const isFran = roleStr === 'franchisee' || assigned.includes('franchisee');
        if (isFran && !u.disabled) {
          if (franchisee2FAEnabled && u.requires2FA !== true) {
            batch.update(d.ref, { requires2FA: true, updatedAt: new Date().toISOString() });
            batchCount++;
          }
        }
      });
      if (batchCount > 0) {
        await batch.commit();
      }
    } catch (syncErr) {
      console.warn('[Security Settings POST] Failed to sync requires2FA across franchisees:', syncErr);
    }

    return NextResponse.json({
      success: true,
      message: `Franchisee 2FA requirement successfully ${franchisee2FAEnabled ? 'ACTIVATED' : 'DEACTIVATED'}.`,
      settings: payload,
    });
  } catch (error: any) {
    console.error('[Security Settings POST Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to update security settings' },
      { status: 500 }
    );
  }
}
