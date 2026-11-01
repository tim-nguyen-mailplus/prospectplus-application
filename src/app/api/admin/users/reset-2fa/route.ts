import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { requireSuperAdmin } from '@/lib/api-auth';

export async function POST(request: Request) {
  try {
    // 1. Authenticate caller and enforce Super Admin authorization via Bearer ID token
    const authResult = await requireSuperAdmin(request);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const { user: caller } = authResult;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON body.' },
        { status: 400 }
      );
    }

    const { uid, disable2FA = false } = body || {};

    if (!uid || typeof uid !== 'string') {
      return NextResponse.json(
        { success: false, message: 'Target user ID (uid) is required.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();

    // 2. Delete active OTP challenges
    const challengeRef = db.collection('_two_factor_challenges').doc(uid);
    await challengeRef.delete();

    // 3. Update user doc (clear verification timestamp, method, TOTP secret & confirmation)
    const userRef = db.collection('users').doc(uid);
    const updatePayload: Record<string, any> = {
      twoFactorVerifiedAt: null,
      twoFactorMethod: null,
      totpSecret: null,
      totpConfirmed: false,
    };
    if (disable2FA) {
      updatePayload.requires2FA = false;
    }

    await userRef.set(updatePayload, { merge: true });

    // 4. Record audit log
    try {
      await db.collection('audit_logs').add({
        action: disable2FA ? '2FA_RESET_AND_DISABLED' : '2FA_RESET',
        targetUid: uid,
        performedByUid: caller.uid,
        performedByEmail: caller.email || null,
        timestamp: new Date().toISOString(),
        success: true,
      });
    } catch (auditErr) {
      console.warn('[Reset 2FA API] Failed to write audit log:', auditErr);
    }

    return NextResponse.json({
      success: true,
      message: disable2FA 
        ? 'Two-Factor Authentication has been reset and disabled for this user.'
        : 'Two-Factor Authentication credentials, active sessions, and TOTP keys have been reset for this user.',
    });
  } catch (error: any) {
    console.error('[Reset 2FA Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to reset 2FA.' },
      { status: 500 }
    );
  }
}
