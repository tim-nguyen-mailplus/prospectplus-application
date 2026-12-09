import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFirebaseCaller } from '@/lib/api-auth';
import { sendSms } from '@/services/sms-service';
import { 
  compareAustralianMobiles, 
  formatAustralianMobileInternational, 
  maskMobileNumberWithLastDigits
} from '@/lib/phone-utils';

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

    const { mobileNumber } = body || {};

    if (!mobileNumber) {
      return NextResponse.json(
        { success: false, message: 'Missing mobile number.' },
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
    const storedMobile = (userData.mobileNumber || userData.phoneNumber || '').toString().trim();

    if (!storedMobile) {
      return NextResponse.json(
        {
          success: false,
          code: 'NO_MOBILE_NUMBER',
          message: 'No mobile number is registered for your account. Please use Google Authenticator or contact an administrator.',
        },
        { status: 400 }
      );
    }

    // 2. Compare user entered mobile with stored mobile across all 3 scenarios (+61, 61, 04)
    const isMatch = compareAustralianMobiles(mobileNumber, storedMobile);

    if (!isMatch) {
      return NextResponse.json(
        {
          success: false,
          code: 'MOBILE_MISMATCH',
          message: 'The mobile number entered does not match the registered mobile on file. Please try again or select Google Authenticator.',
        },
        { status: 400 }
      );
    }

    // 3. Rate-limit check (30 seconds)
    const challengeRef = db.collection('_two_factor_challenges').doc(uid);
    const existingChallenge = await challengeRef.get();
    if (existingChallenge.exists) {
      const challengeData = existingChallenge.data() || {};
      const lastSent = challengeData.createdAt ? challengeData.createdAt.toMillis() : 0;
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

    // 4. Generate 6-digit OTP code & 5-minute expiry
    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000;

    const formattedIntlPhone = formatAustralianMobileInternational(storedMobile);
    if (!formattedIntlPhone) {
      return NextResponse.json(
        { success: false, message: 'Invalid phone format stored in database.' },
        { status: 400 }
      );
    }

    const maskedMobile = maskMobileNumberWithLastDigits(storedMobile, 4);

    // 5. Send SMS via MailPlus SMS service
    const smsMessage = `Your ProspectPlus verification code is: ${otpCode}. Valid for 5 minutes. Do not share this code.`;
    const smsResult = await sendSms(formattedIntlPhone, smsMessage, 'admin');

    if (!smsResult.success) {
      console.error('[2FA Confirm & Send SMS Error]:', smsResult.message);
      return NextResponse.json(
        {
          success: false,
          code: 'SMS_DELIVERY_FAILED',
          message: smsResult.message || 'Failed to deliver SMS verification code.',
        },
        { status: 500 }
      );
    }

    // 6. Store challenge in Firestore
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
      maskedMobile,
      expiresAt,
      message: `Verification code sent to ${maskedMobile}.`,
    });
  } catch (error: any) {
    console.error('[2FA Confirm & Send Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
