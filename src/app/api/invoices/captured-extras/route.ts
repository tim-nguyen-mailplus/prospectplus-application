import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { queryCapturedExtras } from '@/lib/captured-extras-server';
import type { CapturedExtraStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * Internal endpoint for month-end invoicing UI:
 * - `?companyId=...&billingMonth=YYYY-MM&status=pending` -> returns `{ extras }` for one customer
 * - `?billingMonth=YYYY-MM&status=pending` (no companyId) -> returns `{ extras, summaryByCompanyId }`
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get('companyId') || undefined;
    const franchisee = searchParams.get('franchisee') || undefined;
    const billingMonth = searchParams.get('billingMonth') || undefined;
    const statusParam = (searchParams.get('status') || 'pending') as CapturedExtraStatus | 'all';

    const extras = await queryCapturedExtras(db, {
      companyId,
      franchisee,
      billingMonth,
      status: statusParam,
    });

    if (!companyId) {
      const summaryByCompanyId: Record<
        string,
        { count: number; totalQty: number; totalAmount: number }
      > = {};
      for (const ext of extras) {
        const key = ext.companyId;
        if (!key) continue;
        if (!summaryByCompanyId[key]) {
          summaryByCompanyId[key] = { count: 0, totalQty: 0, totalAmount: 0 };
        }
        summaryByCompanyId[key].count += 1;
        summaryByCompanyId[key].totalQty = Number(
          (summaryByCompanyId[key].totalQty + (ext.qty || 1)).toFixed(4)
        );
        summaryByCompanyId[key].totalAmount = Number(
          (summaryByCompanyId[key].totalAmount + (ext.amount || 0)).toFixed(2)
        );
      }

      return NextResponse.json({
        success: true,
        count: extras.length,
        extras,
        summaryByCompanyId,
      });
    }

    return NextResponse.json({
      success: true,
      count: extras.length,
      extras,
    });
  } catch (error: any) {
    console.error('[API /api/invoices/captured-extras GET] error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
