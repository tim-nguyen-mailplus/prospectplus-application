import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFirebaseCaller } from '@/lib/api-auth';
import { verifySync } from 'otplib';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  try {
    const caller = await verifyFirebaseCaller(request);
    if (caller.errorResponse) return caller.errorResponse;
    const uid = caller.uid;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const { code } = body || {};

    if (!code) {
      return NextResponse.json(
        { success: false, message: 'Missing verification code.' },
        { status: 400 }
      );
    }

    // 1. Read pending TOTP secret exclusively from server-side challenge doc
    const challengeRef = db.collection('_two_factor_challenges').doc(uid);
    const challengeDoc = await challengeRef.get();
    const challengeData = challengeDoc.exists ? (challengeDoc.data() || {}) : {};
    const pendingSecret = challengeData.pendingTotpSecret;

    if (!pendingSecret) {
      return NextResponse.json(
        { success: false, message: 'Authenticator setup session not found or expired. Please generate a new QR code.' },
        { status: 400 }
      );
    }

    const attempts = (challengeData.totpAttempts || 0) + 1;
    if (attempts > 5) {
      await challengeRef.delete();
      return NextResponse.json(
        {
          success: false,
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Too many incorrect authenticator attempts. Please generate a new QR code.',
        },
        { status: 429 }
      );
    }

    // 2. Verify code against the server-stored pending secret
    let isValid = false;
    try {
      const verification = verifySync({ token: code.toString().trim(), secret: pendingSecret });
      isValid = !!verification.valid;
    } catch {
      isValid = false;
    }

    if (!isValid) {
      await challengeRef.set({ totpAttempts: attempts }, { merge: true });
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_TOTP_CODE',
          message: 'Invalid 6-digit code. Please ensure your device clock is synchronized and try again.',
        },
        { status: 400 }
      );
    }

    // 3. Persist confirmed secret to user doc
    const userRef = db.collection('users').doc(uid);
    await userRef.set(
      {
        requires2FA: true,
        twoFactorMethod: 'totp',
        totpSecret: pendingSecret,
        totpConfirmed: true,
        twoFactorVerifiedAt: new Date(),
      },
      { merge: true }
    );

    // 4. Clear pending challenge
    await challengeRef.delete();

    return NextResponse.json({
      success: true,
      message: 'Google Authenticator 2FA has been successfully configured and verified.',
    });
  } catch (error: any) {
    console.error('[TOTP Confirm Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to confirm authenticator setup.' },
      { status: 500 }
    );
  }
}
