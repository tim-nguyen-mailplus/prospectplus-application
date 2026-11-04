import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFranchiseeProfileToken } from '@/lib/franchisee-token';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { normalizeAustralianMobile } from '@/lib/phone-utils';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  try {
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const { token, uid, mobileNumber, code } = body || {};

    let targetUid: string = '';

    if (token) {
      const payload = verifyFranchiseeProfileToken(token);
      if (!payload) {
        return NextResponse.json(
          {
            success: false,
            code: 'TOKEN_EXPIRED_OR_INVALID',
            message: 'This contact update link has expired or is invalid. Please request a new link.',
          },
          { status: 401 }
        );
      }
      targetUid = payload.uid;
    } else if (uid) {
      const authHeader = request.headers.get('authorization') || '';
      if (authHeader.startsWith('Bearer ')) {
        const idToken = authHeader.replace('Bearer ', '').trim();
        try {
          const decoded = await adminApp.auth().verifyIdToken(idToken);
          if (uid && decoded.uid !== uid) {
            const callerDoc = await db.collection('users').doc(decoded.uid).get();
            const callerData = callerDoc.exists ? callerDoc.data() || {} : {};
            const isAdmin =
              SUPER_ADMIN_UIDS.includes(decoded.uid) ||
              ['admin', 'superadmin'].includes(String(callerData.role || callerData.activeRole || '').toLowerCase());
            targetUid = isAdmin ? String(uid) : decoded.uid;
          } else {
            targetUid = decoded.uid;
          }
        } catch {
          return NextResponse.json({ success: false, message: 'Unauthorized session.' }, { status: 401 });
        }
      } else {
        return NextResponse.json({ success: false, message: 'Verification token is required.' }, { status: 401 });
      }
    } else {
      return NextResponse.json({ success: false, message: 'Verification token is required.' }, { status: 400 });
    }

    const cleanCode = (code || '').toString().trim();
    if (!cleanCode || cleanCode.length !== 6) {
      return NextResponse.json(
        { success: false, message: 'Please enter the 6-digit verification code.' },
        { status: 400 }
      );
    }

    const canonicalMobile = normalizeAustralianMobile(mobileNumber || '');

    const verifRef = db.collection('_franchisee_mobile_verifications').doc(targetUid);
    const verifDoc = await verifRef.get();

    if (!verifDoc.exists) {
      return NextResponse.json(
        {
          success: false,
          code: 'NO_CHALLENGE_FOUND',
          message: 'No active verification code found. Please click "Send Verification Code" first.',
        },
        { status: 400 }
      );
    }

    const verifData = verifDoc.data() || {};

    // Expiry check
    if (Date.now() > (verifData.expiresAt || 0)) {
      return NextResponse.json(
        {
          success: false,
          code: 'CODE_EXPIRED',
          message: 'The verification code has expired. Please request a new one.',
        },
        { status: 400 }
      );
    }

    // Attempts check
    const currentAttempts = (verifData.attempts || 0) + 1;
    if (currentAttempts > 5) {
      await verifRef.delete().catch(() => { });
      return NextResponse.json(
        {
          success: false,
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Too many incorrect attempts. Please request a new code.',
        },
        { status: 429 }
      );
    }

    // Verify phone match
    if (verifData.mobileNumber !== canonicalMobile) {
      return NextResponse.json(
        {
          success: false,
          message: 'The mobile number has changed. Please request a new verification code for this number.',
        },
        { status: 400 }
      );
    }

    // Verify code match
    if (verifData.code !== cleanCode) {
      await verifRef.update({ attempts: currentAttempts });
      const remaining = 5 - currentAttempts;
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_CODE',
          message: `Invalid verification code. ${remaining > 0 ? `${remaining} attempts remaining.` : ''}`,
        },
        { status: 400 }
      );
    }

    // Mark verified
    await verifRef.update({
      verified: true,
      verifiedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      message: 'Mobile number verified successfully!',
    });
  } catch (error: any) {
    console.error('[Verify Mobile OTP Route Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
