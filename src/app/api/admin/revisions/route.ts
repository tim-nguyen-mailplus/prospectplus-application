import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * GET /api/admin/revisions?companyId=1544593&collection=companies&limit=50
 * Lists pre-write document revisions for a company or lead.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAdminOrSuperAdmin(req);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const { searchParams } = new URL(req.url);
    const docId = (searchParams.get('docId') || searchParams.get('companyId') || '').trim();
    const rawCollection = (searchParams.get('collection') || 'companies').trim();
    const collection = rawCollection === 'leads' ? 'leads' : 'companies';
    const limitNum = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10) || 50, 1), 200);

    if (!docId) {
      return NextResponse.json(
        { success: false, message: 'docId (or companyId) query parameter is required.' },
        { status: 400 }
      );
    }

    const snap = await db
      .collection(collection)
      .doc(docId)
      .collection('revisions')
      .orderBy('createdAtIso', 'desc')
      .limit(limitNum)
      .get();

    const revisions = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        collection: data.collection ?? collection,
        docId: data.docId ?? docId,
        route: data.route ?? null,
        method: data.method ?? null,
        source: data.source ?? null,
        actor: data.actor ?? null,
        changedKeys: Array.isArray(data.changedKeys) ? data.changedKeys : [],
        changedFields: data.changedFields ?? {},
        createdAtIso: data.createdAtIso ?? null,
        revertedAt: data.revertedAt ?? null,
        revertedBy: data.revertedBy ?? null,
        revertRevisionId: data.revertRevisionId ?? null,
      };
    });

    return NextResponse.json({
      success: true,
      collection,
      docId,
      revisions,
    });
  } catch (error: any) {
    console.error('[GET /api/admin/revisions] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
