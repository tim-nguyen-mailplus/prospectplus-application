import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendSms } from '@/services/sms-service';
import { generateSecret, generateURI } from 'otplib';
import QRCode from 'qrcode';
import { 
  extractLastDigits, 
  maskMobileNumberWithLastDigits, 
  formatAustralianMobileInternational 
} from '@/lib/phone-utils';

const db = getFirestore(adminApp);
const SECURITY_SETTINGS_DOC = 'system_settings/security';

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

    const { uid, email, method: requestedMethod, action } = body || {};

    if (!uid) {
      return NextResponse.json(
        { success: false, message: 'Missing user identifier.' },
        { status: 400 }
      );
    }

    // 1. Fetch user doc
    const userDocRef = db.collection('users').doc(uid);
    const userDoc = await userDocRef.get();

    if (!userDoc.exists) {
      return NextResponse.json(
        { success: false, message: 'User profile not found.' },
        { status: 404 }
      );
    }

    const userData = userDoc.data() || {};

    // 2. Identify if user is a Franchisee
    const roleLower = (userData.role || userData.activeRole || userData.defaultRole || '').toString().toLowerCase().trim();
    const assignedLower = Array.isArray(userData.assignedRoles)
      ? userData.assignedRoles.map((r: any) => String(r).toLowerCase().trim())
      : [];
    const isFranchisee = roleLower === 'franchisee' || assignedLower.includes('franchisee');

    // 3. Check system security settings for Franchisee 2FA toggle
    let franchisee2FAEnabled = false;
    try {
      const secSnap = await db.doc(SECURITY_SETTINGS_DOC).get();
      if (secSnap.exists) {
        franchisee2FAEnabled = Boolean(secSnap.data()?.franchisee2FAEnabled);
      }
    } catch (secErr) {
      console.warn('[2FA Send] Error checking security settings:', secErr);
    }

    // Determine whether 2FA is required for this user:
    // 1. Franchisee when global franchisee2FAEnabled is ON, OR
    // 2. Any individual user (including individual Franchisee) explicitly set with requires2FA = true
    const userExplicitlyRequires2FA = Boolean(userData.requires2FA);
    const requires2FA = (isFranchisee && franchisee2FAEnabled) || userExplicitlyRequires2FA;

    if (!requires2FA) {
      return NextResponse.json({
        success: true,
        requires2FA: false,
        isFranchisee,
        message: isFranchisee
          ? 'Franchisee 2FA is not currently enabled for this user.'
          : '2FA is not required for this user account.',
      });
    }

    // User requires 2FA!
    const mobileNumber = (userData.mobileNumber || userData.phoneNumber || '').toString().trim();
    const lastDigits = extractLastDigits(mobileNumber, 4);
    const maskedMobile = maskMobileNumberWithLastDigits(mobileNumber, 4);
    const totpConfigured = Boolean(userData.totpConfirmed && userData.totpSecret);

    // Check if the Franchisee user has already selected and verified their 2FA method after the 1st login
    const savedMethod: 'sms' | 'totp' | null =
      userData.twoFactorMethod === 'totp' || userData.twoFactorMethod === 'sms'
        ? userData.twoFactorMethod
        : null;
    const hasCompletedFirstTime2FA = Boolean(
      savedMethod &&
      (
        Boolean(userData.twoFactorVerifiedAt) ||
        (savedMethod === 'totp' && totpConfigured)
      ) &&
      (savedMethod === 'totp' || Boolean(mobileNumber))
    );

    // Lightweight status check (used by onAuthStateChanged on page loads — must not dispatch SMS)
    if (action === 'check_status') {
      return NextResponse.json({
        success: true,
        requires2FA: true,
        isFranchisee,
        hasSavedMethod: isFranchisee ? hasCompletedFirstTime2FA : true,
        hasMobile: Boolean(mobileNumber),
        lastDigits,
        maskedMobile,
        totpConfirmed: totpConfigured,
        method: isFranchisee
          ? (hasCompletedFirstTime2FA ? savedMethod : 'select_method')
          : (userData.twoFactorMethod || 'totp'),
        preferredMethod: savedMethod || (mobileNumber ? 'sms' : 'totp'),
      });
    }

    // ONLY Franchisee users logging in for the 1st time (before a method is verified/saved) get to choose their 2FA method
    if (isFranchisee && !requestedMethod && !hasCompletedFirstTime2FA) {
      return NextResponse.json({
        success: true,
        requires2FA: true,
        isFranchisee: true,
        hasSavedMethod: false,
        method: 'select_method',
        hasMobile: Boolean(mobileNumber),
        lastDigits,
        maskedMobile,
        totpConfirmed: totpConfigured,
        preferredMethod: savedMethod || (mobileNumber ? 'sms' : 'totp'),
        message: 'Franchisee 2FA method selection required.',
      });
    }

    // For non-Franchisees, or Franchisees who have already selected & saved their 2FA method:
    const effectiveMethod = isFranchisee
      ? (requestedMethod || savedMethod || (mobileNumber ? 'sms' : 'totp'))
      : (userData.twoFactorMethod || 'totp');

    // 4. Handle TOTP (Google Authenticator)
    if (effectiveMethod === 'totp') {
      if (totpConfigured) {
        return NextResponse.json({
          success: true,
          requires2FA: true,
          method: 'totp',
          isFranchisee,
          hasSavedMethod: isFranchisee ? hasCompletedFirstTime2FA : true,
          totpConfirmed: true,
          message: 'Please enter the 6-digit code from Google Authenticator.',
        });
      }

      // First time setup needed for this TOTP user
      const userEmail = email || userData.email || 'user@mailplus.com.au';
      const secret = generateSecret();
      const otpAuthUrl = generateURI({ secret, label: userEmail, issuer: 'ProspectPlus' });
      const qrDataUrl = await QRCode.toDataURL(otpAuthUrl, { margin: 2, width: 240 });

      // Save pending secret in challenge doc
      await db.collection('_two_factor_challenges').doc(uid).set(
        {
          uid,
          pendingTotpSecret: secret,
          updatedAt: new Date(),
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        requires2FA: true,
        method: 'totp_setup_needed',
        isFranchisee,
        hasSavedMethod: isFranchisee ? hasCompletedFirstTime2FA : true,
        secret,
        qrDataUrl,
        message: 'Scan the QR code in Google Authenticator to complete setup.',
      });
    }

    // 5. Handle SMS 2FA
    if (!mobileNumber) {
      return NextResponse.json(
        {
          success: false,
          code: 'NO_MOBILE_NUMBER',
          isFranchisee,
          message: 'Two-factor authentication via SMS is required, but no mobile number is registered. Please contact an administrator.',
        },
        { status: 400 }
      );
    }

    // For 1st-time franchisee users selecting SMS, require Step 1A mobile confirmation before sending SMS
    if (isFranchisee && !hasCompletedFirstTime2FA && action !== 'force_send') {
      return NextResponse.json({
        success: true,
        requires2FA: true,
        method: 'sms_confirm_needed',
        isFranchisee: true,
        hasSavedMethod: false,
        lastDigits,
        maskedMobile,
        message: `Please confirm your mobile number ending in ...${lastDigits}`,
      });
    }

    // Standard / direct send flow (for non-franchisee, or franchisee with saved SMS method, or after confirmation)
    // Rate-limit check (30 seconds)
    const challengeRef = db.collection('_two_factor_challenges').doc(uid);
    const existingChallenge = await challengeRef.get();
    if (existingChallenge.exists) {
      const challengeData = existingChallenge.data() || {};
      const lastSent = challengeData.createdAt ? challengeData.createdAt.toMillis() : 0;
      if (Date.now() - lastSent < 30000) {
        // If this is an automatic login init_challenge and a valid code was just sent, reuse it cleanly
        if (action === 'init_challenge' && challengeData.code && challengeData.expiresAt > Date.now()) {
          return NextResponse.json({
            success: true,
            requires2FA: true,
            isFranchisee,
            hasSavedMethod: isFranchisee ? hasCompletedFirstTime2FA : true,
            method: 'sms',
            maskedMobile,
            lastDigits,
            expiresAt: challengeData.expiresAt,
            message: 'Verification code sent.',
          });
        }
        const waitSec = Math.ceil((30000 - (Date.now() - lastSent)) / 1000);
        return NextResponse.json(
          {
            success: false,
            message: `Please wait ${waitSec} seconds before requesting another SMS code.`,
          },
          { status: 429 }
        );
      }
    }

    // Generate secure 6-digit OTP code
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000;

    const formattedIntlPhone = formatAustralianMobileInternational(mobileNumber);
    if (!formattedIntlPhone) {
      return NextResponse.json(
        { success: false, message: 'Invalid Australian mobile number on file.' },
        { status: 400 }
      );
    }

    // Send SMS via MailPlus SMS API
    const smsMessage = `Your ProspectPlus verification code is: ${otpCode}. Valid for 5 minutes. Do not share this code.`;
    const smsResult = await sendSms(formattedIntlPhone, smsMessage, 'admin');

    if (!smsResult.success) {
      console.error('[2FA Send SMS Error]:', smsResult.message);
      return NextResponse.json(
        {
          success: false,
          code: 'SMS_DELIVERY_FAILED',
          message: smsResult.message || 'Failed to deliver SMS verification code.',
        },
        { status: 500 }
      );
    }

    // Store challenge in Firestore
    await challengeRef.set({
      uid,
      code: otpCode,
      mobileNumber: maskedMobile,
      expiresAt,
      attempts: 0,
      createdAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      requires2FA: true,
      isFranchisee,
      hasSavedMethod: isFranchisee ? hasCompletedFirstTime2FA : true,
      method: 'sms',
      maskedMobile,
      lastDigits,
      expiresAt,
      message: 'Verification code sent.',
    });
  } catch (error: any) {
    console.error('[2FA Send Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
