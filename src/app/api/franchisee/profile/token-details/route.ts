import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { verifyFranchiseeProfileToken } from '@/lib/franchisee-token';
import { formatAustralianMobileDisplay } from '@/lib/phone-utils';

const db = getFirestore(adminApp);

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');

    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Missing verification token.' },
        { status: 400 }
      );
    }

    const payload = verifyFranchiseeProfileToken(token);
    if (!payload) {
      return NextResponse.json(
        {
          success: false,
          code: 'TOKEN_EXPIRED_OR_INVALID',
          message: 'This contact update link is invalid or has expired. Please contact an administrator or request a new link.',
        },
        { status: 401 }
      );
    }

    const { uid } = payload;
    const userDocSnap = await db.collection('users').doc(uid).get();

    if (!userDocSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Franchisee user profile not found.' },
        { status: 404 }
      );
    }

    const userData = userDocSnap.data() || {};
    const rawMobile = userData.mobileNumber || userData.phoneNumber || '';
    const formattedMobile = formatAustralianMobileDisplay(rawMobile);

    const franchiseeName =
      userData.franchisee ||
      (userData.linkedFranchisees && userData.linkedFranchisees[0]?.franchiseeName) ||
      'MailPlus Franchise';

    const franchiseeId =
      userData.franchiseeId ||
      userData.franchiseeInternalId ||
      (userData.linkedFranchisees && userData.linkedFranchisees[0]?.franchiseeId) ||
      '';

    return NextResponse.json({
      success: true,
      user: {
        uid,
        name: userData.displayName || `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.email,
        email: userData.email,
        mobileNumber: formattedMobile,
        rawMobile,
        personalEmail: userData.personalEmail || '',
        twoFactorMethod: userData.twoFactorMethod || 'sms',
        franchisee: franchiseeName,
        franchiseeId,
        franchiseeRole: userData.franchiseeRole || 'Owner',
      },
    });
  } catch (error: any) {
    console.error('[Token Details API Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
