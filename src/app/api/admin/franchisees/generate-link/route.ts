import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { generateFranchiseeProfileToken } from '@/lib/franchisee-token';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  try {
    const authResult = await requireAdminOrSuperAdmin(request);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }

    const body = await request.json().catch(() => ({}));
    const { uid } = body || {};

    if (!uid) {
      return NextResponse.json({ success: false, message: 'User ID is required' }, { status: 400 });
    }

    const userDoc = await db.collection('users').doc(uid).get();
    if (!userDoc.exists) {
      return NextResponse.json({ success: false, message: 'User profile not found' }, { status: 404 });
    }

    const u = userDoc.data() || {};
    const token = generateFranchiseeProfileToken({
      uid,
      email: u.email || '',
      franchiseeId: u.franchiseeId || u.franchiseeInternalId || '',
    });

    const hostHeader = request.headers.get('host') || '';
    const protocol = hostHeader.includes('localhost') ? 'http' : 'https';
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || (hostHeader ? `${protocol}://${hostHeader}` : 'https://prospectplus.com.au');
    const link = `${baseUrl}/franchisee/update-details?token=${encodeURIComponent(token)}`;

    return NextResponse.json({
      success: true,
      link,
      email: u.email,
    });
  } catch (error: any) {
    console.error('[Admin Generate Franchisee Link Error]:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal server error' }, { status: 500 });
  }
}
