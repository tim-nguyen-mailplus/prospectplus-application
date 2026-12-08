import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * GET /api/admin/external-api-logs
 * Query params:
 *  - companyId: filter logs by company ID (optional)
 *  - method: filter by HTTP method, e.g. PATCH, POST, PUT (optional)
 *  - limit: max records to return (default 50, max 200)
 */
export async function GET(req: NextRequest) {
  const auth = await requireAdminOrSuperAdmin(req);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get('companyId')?.trim();
    const method = searchParams.get('method')?.trim().toUpperCase();
    const limitNum = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 200);

    let query: FirebaseFirestore.Query = db.collection('external_api_logs');

    if (companyId) {
      // Avoid composite index requirement by sorting in memory when filtering by companyId
      query = query.where('companyId', '==', companyId).limit(200);
    } else {
      query = query.orderBy('createdAtIso', 'desc').limit(limitNum);
    }

    const snap = await query.get();
    let logs = snap.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        method: data.method ?? null,
        endpoint: data.endpoint ?? null,
        route: data.route ?? null,
        companyId: data.companyId ?? null,
        query: data.query ?? {},
        body: data.body ?? null,
        statusCode: data.statusCode ?? null,
        outcome: data.outcome ?? null,
        userAgent: data.userAgent ?? null,
        createdAtIso: data.createdAtIso ?? null,
      };
    });

    if (method) {
      logs = logs.filter((l) => String(l.method || '').toUpperCase() === method);
    }

    logs.sort((a, b) => String(b.createdAtIso || '').localeCompare(String(a.createdAtIso || '')));
    logs = logs.slice(0, limitNum);

    return NextResponse.json({
      success: true,
      count: logs.length,
      logs,
    });
  } catch (error: any) {
    console.error('[API /api/admin/external-api-logs GET] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to fetch external API logs.' },
      { status: 500 }
    );
  }
}
