import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFranchiseeProfileToken } from '@/lib/franchisee-token';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { sendSms } from '@/services/sms-service';
import { 
  isValidAustralianMobile, 
  normalizeAustralianMobile, 
  formatAustralianMobileInternational,
  maskMobileNumberWithLastDigits,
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

    const { token, uid, mobileNumber } = body || {};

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
      // Check auth header if provided without token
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

    // Validate mobile number
    const cleanMobileInput = (mobileNumber || '').toString().trim();
    if (!cleanMobileInput) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid Australian mobile number.' },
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
    const intlPhone = formatAustralianMobileInternational(canonicalMobile);

    if (!intlPhone) {
      return NextResponse.json(
        { success: false, message: 'Failed to format phone number for SMS delivery.' },
        { status: 400 }
      );
    }

    // Rate limit: 30 seconds
    const verificationRef = db.collection('_franchisee_mobile_verifications').doc(targetUid);
    const existingVerif = await verificationRef.get();
    if (existingVerif.exists) {
      const data = existingVerif.data() || {};
      const lastSent = data.createdAt ? data.createdAt.toMillis() : 0;
      if (Date.now() - lastSent < 30000) {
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

    // Generate 6-digit OTP code & 10-minute expiry
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000;

    const smsMessage = `Your MailPlus verification code is: ${otpCode}. Valid for 10 minutes. Do not share this code.`;
    const smsResult = await sendSms(intlPhone, smsMessage, 'admin');

    if (!smsResult.success) {
      console.error('[Send Mobile OTP Error]:', smsResult.message);
      return NextResponse.json(
        {
          success: false,
          code: 'SMS_DELIVERY_FAILED',
          message: smsResult.message || 'Failed to dispatch SMS verification code. Please check your mobile number.',
        },
        { status: 500 }
      );
    }

    // Store in Firestore
    await verificationRef.set({
      uid: targetUid,
      mobileNumber: canonicalMobile,
      code: otpCode,
      expiresAt,
      verified: false,
      attempts: 0,
      createdAt: new Date(),
    });

    const displayMobile = formatAustralianMobileDisplay(canonicalMobile);
    const masked = maskMobileNumberWithLastDigits(canonicalMobile, 4);

    return NextResponse.json({
      success: true,
      message: `A 6-digit verification code has been sent to ${masked || displayMobile}.`,
      expiresAt,
    });
  } catch (error: any) {
    console.error('[Send Mobile OTP Route Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
