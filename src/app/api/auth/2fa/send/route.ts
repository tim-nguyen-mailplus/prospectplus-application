import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendSms } from '@/services/sms-service';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { generateSecret, generateURI } from 'otplib';
import QRCode from 'qrcode';
import { 
  extractLastDigits, 
  maskMobileNumberWithLastDigits, 
  formatAustralianMobileInternational 
} from '@/lib/phone-utils';

const db = getFirestore(adminApp);
const SECURITY_SETTINGS_DOC = 'system_settings/security';

function maskEmailAddress(rawEmail: string): string {
  const trimmed = rawEmail.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0) return trimmed;
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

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
    const targetEmail = (userData.email || email || '').toString().trim();
    const maskedEmail = targetEmail ? maskEmailAddress(targetEmail) : '';
    const lastDigits = extractLastDigits(mobileNumber, 4);
    const maskedMobile = maskMobileNumberWithLastDigits(mobileNumber, 4);
    const totpConfigured = Boolean(userData.totpConfirmed && userData.totpSecret);

    // Check if the Franchisee user has already selected and verified their 2FA method after the 1st login
    // Note: 'email' 2FA is admin-assigned only and bypasses first-time method selection.
    const savedMethod: 'sms' | 'totp' | 'email' | null =
      userData.twoFactorMethod === 'totp' || userData.twoFactorMethod === 'sms' || userData.twoFactorMethod === 'email'
        ? userData.twoFactorMethod
        : null;
    const isAdminAssignedEmail = savedMethod === 'email';
    const hasCompletedFirstTime2FA = Boolean(
      isAdminAssignedEmail ||
      (
        savedMethod &&
        (
          Boolean(userData.twoFactorVerifiedAt) ||
          (savedMethod === 'totp' && totpConfigured)
        ) &&
        (savedMethod === 'totp' || Boolean(mobileNumber))
      )
    );

    // Lightweight status check (used by onAuthStateChanged on page loads — must not dispatch SMS/email)
    if (action === 'check_status') {
      return NextResponse.json({
        success: true,
        requires2FA: true,
        isFranchisee,
        hasSavedMethod: isFranchisee ? hasCompletedFirstTime2FA : true,
        hasMobile: Boolean(mobileNumber),
        lastDigits,
        maskedMobile,
        maskedEmail,
        totpConfirmed: totpConfigured,
        method: isFranchisee
          ? (hasCompletedFirstTime2FA ? savedMethod : 'select_method')
          : (userData.twoFactorMethod || 'totp'),
        preferredMethod: savedMethod || (mobileNumber ? 'sms' : 'totp'),
      });
    }

    // Email 2FA can only be assigned by Admins/SuperAdmins — franchisees cannot self-select it
    if (requestedMethod === 'email' && !isAdminAssignedEmail) {
      return NextResponse.json(
        {
          success: false,
          code: 'EMAIL_2FA_ADMIN_ONLY',
          message: 'Email 2FA can only be assigned by an administrator.',
        },
        { status: 403 }
      );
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
    const effectiveMethod = isAdminAssignedEmail
      ? 'email'
      : isFranchisee
        ? (requestedMethod || savedMethod || (mobileNumber ? 'sms' : 'totp'))
        : (userData.twoFactorMethod || 'totp');

    // 3B. Handle Email 2FA (Admin/SuperAdmin-assigned to Franchisees)
    if (effectiveMethod === 'email') {
      if (!targetEmail) {
        return NextResponse.json(
          {
            success: false,
            code: 'NO_EMAIL_ADDRESS',
            isFranchisee,
            message: 'Two-factor authentication via email is required, but no email address is registered.',
          },
          { status: 400 }
        );
      }

      const challengeRef = db.collection('_two_factor_challenges').doc(uid);
      const existingChallenge = await challengeRef.get();
      if (existingChallenge.exists) {
        const challengeData = existingChallenge.data() || {};
        const lastSent = challengeData.createdAt ? challengeData.createdAt.toMillis() : 0;
        if (Date.now() - lastSent < 30000) {
          if (action === 'init_challenge' && challengeData.code && challengeData.method === 'email' && challengeData.expiresAt > Date.now()) {
            return NextResponse.json({
              success: true,
              requires2FA: true,
              isFranchisee,
              hasSavedMethod: true,
              method: 'email',
              maskedEmail,
              expiresAt: challengeData.expiresAt,
              message: 'Verification code sent to your email.',
            });
          }
          const waitSec = Math.ceil((30000 - (Date.now() - lastSent)) / 1000);
          return NextResponse.json(
            {
              success: false,
              message: `Please wait ${waitSec} seconds before requesting another email code.`,
            },
            { status: 429 }
          );
        }
      }

      const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
      const expiresAt = Date.now() + 5 * 60 * 1000;
      const recipientName = `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.displayName || targetEmail;

      const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your Prospect+ Verification Code</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table width="600" border="0" cellspacing="0" cellpadding="0" align="center" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6;">
              <h2 style="margin: 0 0 16px; font-size: 22px; font-weight: 700; color: #095c7b;">
                Two-Factor Verification Code
              </h2>
              <p style="margin: 0 0 16px; font-size: 15px; color: #4a5568;">
                Hello <strong>${recipientName}</strong>,
              </p>
              <p style="margin: 0 0 24px; font-size: 14px; color: #4a5568; line-height: 1.6;">
                Use the 6-digit verification code below to complete your sign-in to MailPlus Prospect+:
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 24px;">
                <tr>
                  <td align="center" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 20px;">
                    <span style="font-family: monospace; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #095c7b;">${otpCode}</span>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 16px; font-size: 13px; color: #4a5568;">
                This code is valid for <strong>5 minutes</strong>. Do not share this code with anyone.
              </p>
              <p style="margin: 0; font-size: 12px; color: #718096;">
                If you did not attempt to sign in, please contact MailPlus IT Support immediately at mailplusit@mailplus.com.au.
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const emailResult = await sendPhysicalEmail({
        to: targetEmail,
        subject: 'Your Prospect+ 2FA Verification Code',
        html: emailHtml,
        customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
        skipTracking: true,
        saveToSentItems: false,
      });

      if (!emailResult.success) {
        console.error('[2FA Send Email Error]:', emailResult.error);
        return NextResponse.json(
          {
            success: false,
            code: 'EMAIL_DELIVERY_FAILED',
            message: emailResult.error || 'Failed to deliver email verification code.',
          },
          { status: 500 }
        );
      }

      await challengeRef.set({
        uid,
        code: otpCode,
        method: 'email',
        email: maskedEmail,
        expiresAt,
        attempts: 0,
        createdAt: new Date(),
      });

      return NextResponse.json({
        success: true,
        requires2FA: true,
        isFranchisee,
        hasSavedMethod: true,
        method: 'email',
        maskedEmail,
        expiresAt,
        message: 'Verification code sent to your email.',
      });
    }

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
