import { NextRequest, NextResponse } from 'next/server';
import { format, subDays } from 'date-fns';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { canAccessDebtReporting } from '@/lib/lead-permissions';
import { loadDebtReportingData } from '@/lib/debt-reporting-server';
import { DebtReportingFilters } from '@/lib/debt-reporting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
    const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();

    let uData: any = null;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      uData = userDoc && userDoc.exists ? userDoc.data() : null;
    }

    const resolvedProfile = uData || {
      role: callerRole as any,
      activeRole: callerRole,
      email: callerEmail,
      uid: callerUid,
    };
    const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);

    if (!canAccessDebtReporting(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Forbidden: Only Admins, SuperAdmins, and Finance Managers can access Debt & Collections Reporting.',
        },
        { status: 403 }
      );
    }

    const today = new Date();
    const defaultEnd = format(today, 'yyyy-MM-dd');
    const defaultStart = format(subDays(today, 29), 'yyyy-MM-dd');

    const startDate = (searchParams.get('startDate') || defaultStart).slice(0, 10);
    const endDate = (searchParams.get('endDate') || defaultEnd).slice(0, 10);
    const rawWindow = Number(searchParams.get('attributionWindowDays') || '14');
    const attributionWindowDays: 7 | 14 | 30 =
      rawWindow === 7 ? 7 : rawWindow === 30 ? 30 : 14;
    const collectorUid = (searchParams.get('collectorUid') || 'all').trim();
    const franchiseeId = (searchParams.get('franchiseeId') || 'all').trim();
    const forceRefresh = searchParams.get('refresh') === '1';

    const filters: DebtReportingFilters = {
      startDate,
      endDate,
      attributionWindowDays,
      collectorUid,
      franchiseeId,
    };

    const report = await loadDebtReportingData(db, filters, forceRefresh);
    return NextResponse.json(report);
  } catch (error: any) {
    console.error('[GET /api/debt-reporting] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to generate debt collections report.' },
      { status: 500 }
    );
  }
}
