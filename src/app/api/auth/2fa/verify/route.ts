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

    const { code, method: reqMethod } = body || {};

    if (!code) {
      return NextResponse.json(
        { success: false, message: 'Missing verification code.' },
        { status: 400 }
      );
    }

    const cleanCode = code.toString().trim();
    const userRef = db.collection('users').doc(uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return NextResponse.json(
        { success: false, message: 'User profile not found.' },
        { status: 404 }
      );
    }

    const userData = userDoc.data() || {};
    
    // Determine effective method: explicit request method takes precedence
    const effectiveMethod = reqMethod || userData.twoFactorMethod || 'sms';

    // 1. Verification for Google Authenticator (TOTP)
    if (effectiveMethod === 'totp') {
      const challengeRef = db.collection('_two_factor_challenges').doc(uid);
      const challengeDoc = await challengeRef.get();
      const challengeData = challengeDoc.exists ? (challengeDoc.data() || {}) : {};

      const isUsingPendingSetup = !userData.totpConfirmed && Boolean(challengeData.pendingTotpSecret);
      const activeSecret = userData.totpConfirmed && userData.totpSecret
        ? userData.totpSecret
        : challengeData.pendingTotpSecret;

      if (!activeSecret) {
        return NextResponse.json(
          { success: false, message: 'Authenticator setup incomplete. Please scan the QR code first.' },
          { status: 400 }
        );
      }

      const totpAttempts = (challengeData.totpAttempts || 0) + 1;
      if (totpAttempts > 5) {
        if (isUsingPendingSetup) {
          await challengeRef.delete().catch(() => {});
        }
        return NextResponse.json(
          {
            success: false,
            code: 'TOO_MANY_ATTEMPTS',
            message: 'Too many incorrect authenticator attempts. Please try again later or re-setup your authenticator.',
          },
          { status: 429 }
        );
      }

      let isValid = false;
      try {
        const verification = verifySync({ token: cleanCode, secret: activeSecret });
        isValid = !!verification.valid;
      } catch {
        isValid = false;
      }

      if (!isValid) {
        await challengeRef.set({ uid, totpAttempts, updatedAt: new Date() }, { merge: true });
        return NextResponse.json(
          {
            success: false,
            code: 'INVALID_TOTP_CODE',
            message: 'Invalid 6-digit code. Please check your Google Authenticator app and device time.',
          },
          { status: 400 }
        );
      }

      // Valid TOTP!
      const updateData: Record<string, any> = {
        twoFactorVerifiedAt: new Date(),
        twoFactorMethod: 'totp',
        requires2FA: true,
      };
      if (isUsingPendingSetup) {
        updateData.totpSecret = activeSecret;
        updateData.totpConfirmed = true;
      }
      await userRef.set(updateData, { merge: true });

      // Clean challenge if any
      await challengeRef.delete().catch(() => {});

      return NextResponse.json({
        success: true,
        message: 'Authenticator verification successful.',
      });
    }

    // 2. Verification for SMS or Email OTP
    const isEmailMethod = effectiveMethod === 'email';
    const methodLabel = isEmailMethod ? 'email' : 'SMS';
    const challengeRef = db.collection('_two_factor_challenges').doc(uid);
    const challengeDoc = await challengeRef.get();

    if (!challengeDoc.exists) {
      return NextResponse.json(
        {
          success: false,
          code: 'CHALLENGE_NOT_FOUND',
          message: `Verification code expired or not found. Please request a new ${methodLabel} code.`,
        },
        { status: 400 }
      );
    }

    const challenge = challengeDoc.data() || {};

    // Check max attempts (limit to 5 attempts to prevent brute-forcing)
    const attempts = (challenge.attempts || 0) + 1;
    if (attempts > 5) {
      await challengeRef.delete();
      return NextResponse.json(
        {
          success: false,
          code: 'TOO_MANY_ATTEMPTS',
          message: `Too many incorrect attempts. Please request a new ${methodLabel} code.`,
        },
        { status: 429 }
      );
    }

    // Check expiration
    if (Date.now() > challenge.expiresAt) {
      await challengeRef.delete();
      return NextResponse.json(
        {
          success: false,
          code: 'CODE_EXPIRED',
          message: `Verification code has expired. Please request a new ${methodLabel} code.`,
        },
        { status: 400 }
      );
    }

    // Check code match
    if (challenge.code !== cleanCode) {
      await challengeRef.update({ attempts });
      const remaining = 5 - attempts;
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_CODE',
          message: `Incorrect ${methodLabel} code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        },
        { status: 400 }
      );
    }

    // Code is valid! Clean up challenge and record verification
    await challengeRef.delete();
    const resolvedMethod = isEmailMethod || challenge.method === 'email' ? 'email' : 'sms';
    const verifyUpdate: Record<string, any> = {
      twoFactorVerifiedAt: new Date(),
      twoFactorMethod: resolvedMethod,
      requires2FA: true,
    };
    if (resolvedMethod === 'sms') {
      verifyUpdate.mobileVerified = true;
    }
    await userRef.set(verifyUpdate, { merge: true });

    return NextResponse.json({
      success: true,
      message: resolvedMethod === 'email' ? 'Email verification successful.' : 'SMS verification successful.',
    });
  } catch (error: any) {
    console.error('[2FA Verify Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
