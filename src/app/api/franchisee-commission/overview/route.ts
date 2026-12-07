import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getCommissionOverview } from '@/lib/commission-server';
import { resolveImpersonatedUid } from '@/lib/api-auth';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const month = (searchParams.get('month') || 'latest').trim();
    const franchiseeId = (searchParams.get('franchiseeId') || 'all').trim();
    const status = (searchParams.get('status') || 'all').trim();
    const includeBills = searchParams.get('includeBills') === 'true';
    const forceRefresh =
      searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

    let viewerProfile: Partial<UserProfile> | null = null;
    const authHeader = req.headers.get('Authorization');
    const activeRoleHeader = req.headers.get('X-Active-Role');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await adminApp.auth().verifyIdToken(authHeader.slice(7).trim());
        const uid = await resolveImpersonatedUid(req, decoded.uid);
        const userSnap = await db.collection('users').doc(uid).get();
        if (userSnap.exists) {
          const uData = userSnap.data() || {};
          viewerProfile = {
            uid,
            ...uData,
            ...(activeRoleHeader ? { activeRole: activeRoleHeader as any } : {}),
          } as Partial<UserProfile>;
        }
      } catch (authErr) {
        console.warn('[GET /api/franchisee-commission/overview] Auth parse warning:', authErr);
      }
    }

    const result = await getCommissionOverview(db, {
      month,
      franchiseeId,
      status,
      includeBills,
      forceRefresh,
      viewerProfile,
    });

    return NextResponse.json(
      {
        ...result,
        commissionSummary: result.currentSummary,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err: any) {
    console.error('[GET /api/franchisee-commission/overview] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to load franchisee commission overview',
      },
      { status: 500 }
    );
  }
}

