import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFranchiseeProfileToken } from '@/lib/franchisee-token';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { 
  normalizeAustralianMobile, 
  isValidAustralianMobile, 
  formatAustralianMobileDisplay 
} from '@/lib/phone-utils';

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

    const { token, uid: bodyUid, mobileNumber, personalEmail, twoFactorMethod } = body || {};

    let targetUid = '';
    let payloadFranchiseeId: string | undefined = undefined;

    if (token) {
      const payload = verifyFranchiseeProfileToken(token);
      if (!payload) {
        return NextResponse.json(
          {
            success: false,
            code: 'TOKEN_EXPIRED_OR_INVALID',
            message: 'This update link has expired or is invalid. Please request a new link.',
          },
          { status: 401 }
        );
      }
      targetUid = payload.uid;
      payloadFranchiseeId = payload.franchiseeId;
    } else if (bodyUid) {
      const authHeader = request.headers.get('authorization') || '';
      if (authHeader.startsWith('Bearer ')) {
        const idToken = authHeader.replace('Bearer ', '').trim();
        try {
          const decoded = await adminApp.auth().verifyIdToken(idToken);
          if (bodyUid && decoded.uid !== bodyUid) {
            const callerDoc = await db.collection('users').doc(decoded.uid).get();
            const callerData = callerDoc.exists ? callerDoc.data() || {} : {};
            const isAdmin =
              SUPER_ADMIN_UIDS.includes(decoded.uid) ||
              ['admin', 'superadmin'].includes(String(callerData.role || callerData.activeRole || '').toLowerCase());
            targetUid = isAdmin ? String(bodyUid) : decoded.uid;
          } else {
            targetUid = decoded.uid;
          }
        } catch {
          return NextResponse.json({ success: false, message: 'Unauthorized session.' }, { status: 401 });
        }
      } else {
        targetUid = bodyUid;
      }
    } else {
      return NextResponse.json(
        { success: false, message: 'Missing verification token.' },
        { status: 400 }
      );
    }

    const userDocRef = db.collection('users').doc(targetUid);
    const userDoc = await userDocRef.get();

    if (!userDoc.exists) {
      return NextResponse.json(
        { success: false, message: 'Franchisee user profile not found.' },
        { status: 404 }
      );
    }

    const userData = userDoc.data() || {};

    // 1. Validate & Normalize Mobile Number
    const cleanMobileInput = (mobileNumber || '').toString().trim();
    if (!cleanMobileInput) {
      return NextResponse.json(
        { success: false, message: 'A valid Australian mobile number is required.' },
        { status: 400 }
      );
    }

    if (!isValidAustralianMobile(cleanMobileInput)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Invalid Australian mobile number. Please enter a valid number starting with 04, +61, or 61 (e.g. 0412 345 678).',
        },
        { status: 400 }
      );
    }

    const canonicalMobile = normalizeAustralianMobile(cleanMobileInput);

    // 2. Enforce Mobile Verification via OTP
    const verifRef = db.collection('_franchisee_mobile_verifications').doc(targetUid);
    const verifDoc = await verifRef.get();
    const verifData = verifDoc.data() || {};

    const isMobileVerified = 
      verifDoc.exists &&
      verifData.verified === true &&
      verifData.mobileNumber === canonicalMobile &&
      verifData.verifiedAt;

    if (!isMobileVerified) {
      return NextResponse.json(
        {
          success: false,
          code: 'MOBILE_NOT_VERIFIED',
          message: 'Please verify your mobile number with the one-time passcode (OTP) before saving.',
        },
        { status: 400 }
      );
    }

    // 3. Validate Personal Email (if provided)
    const cleanPersonalEmail = (personalEmail || '').toString().trim().toLowerCase();
    if (cleanPersonalEmail) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanPersonalEmail)) {
        return NextResponse.json(
          { success: false, message: 'Please enter a valid personal email address.' },
          { status: 400 }
        );
      }

      if (cleanPersonalEmail.endsWith('@mailplus.com.au')) {
        return NextResponse.json(
          {
            success: false,
            message: 'Your personal email must be an external backup email (e.g. Gmail, Outlook), not your MailPlus work address.',
          },
          { status: 400 }
        );
      }
    }

    // 3. Check security settings and update Firestore `users/{uid}`
    let franchisee2FAEnabled = false;
    try {
      const secSnap = await db.doc('system_settings/security').get();
      if (secSnap.exists) {
        franchisee2FAEnabled = Boolean(secSnap.data()?.franchisee2FAEnabled);
      }
    } catch (secErr) {
      console.warn('[Update Profile By Token] Error checking security settings:', secErr);
    }

    const nowIso = new Date().toISOString();
    const userUpdates: Record<string, any> = {
      mobileNumber: canonicalMobile,
      phoneNumber: canonicalMobile,
      personalEmail: cleanPersonalEmail,
      // Preserve admin-assigned 'email' 2FA so franchisees cannot override it via contact details update
      twoFactorMethod: userData.twoFactorMethod === 'email' ? 'email' : (twoFactorMethod === 'totp' ? 'totp' : 'sms'),
      requires2FA: franchisee2FAEnabled || Boolean(userData.requires2FA),
      contactDetailsConfirmed: true,
      contactDetailsConfirmedAt: nowIso,
      mobileVerified: true,
      mobileVerifiedAt: nowIso,
      updatedAt: nowIso,
    };

    await userDocRef.set(userUpdates, { merge: true });

    // 4. Synchronize with `franchisees/{franchiseeId}` if linked
    const targetFranchiseeId =
      userData.franchiseeId ||
      userData.franchiseeInternalId ||
      (userData.linkedFranchisees && userData.linkedFranchisees[0]?.franchiseeId) ||
      payloadFranchiseeId;

    if (targetFranchiseeId) {
      try {
        const franRef = db.collection('franchisees').doc(String(targetFranchiseeId));
        const franSnap = await franRef.get();

        if (franSnap.exists) {
          const franData = franSnap.data() || {};
          const existingLinkedUsers: any[] = franData.linkedUsers || [];

          // Update user item inside linkedUsers array
          const updatedLinkedUsers = existingLinkedUsers.map((u: any) => {
            if (u.userId === targetUid || u.email === userData.email) {
              return {
                ...u,
                mobile: canonicalMobile,
                personalEmail: cleanPersonalEmail,
              };
            }
            return u;
          });

          const franUpdatePayload: Record<string, any> = {
            linkedUsers: updatedLinkedUsers,
            updatedAt: new Date().toISOString(),
          };

          // If this user is the primary owner / main contact, also sync top-level fields
          if (
            franData.currentOwnerUserId === targetUid ||
            userData.franchiseeRole === 'owner' ||
            franData.linkedUserEmail === userData.email
          ) {
            franUpdatePayload.mobile = canonicalMobile;
            if (cleanPersonalEmail) {
              franUpdatePayload.personalEmail = cleanPersonalEmail;
            }
          }

          await franRef.update(franUpdatePayload);
        }
      } catch (syncErr) {
        console.warn('[Profile Update] Warning syncing franchisee entity:', syncErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Your contact details and 2FA settings have been updated successfully.',
      formattedMobile: formatAustralianMobileDisplay(canonicalMobile),
    });
  } catch (error: any) {
    console.error('[Update By Token API Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
