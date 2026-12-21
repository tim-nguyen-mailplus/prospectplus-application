import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { syncLocalMileCompanyFranchisee } from '@/services/localmile-franchisee-sync';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const authResult = await requireAdminOrSuperAdmin(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    const body = await request.json();
    const companyId = String(body.companyId || body.leadId || body.id || '').trim();
    const franchiseeId = body.franchiseeId ? String(body.franchiseeId).trim() : undefined;
    const franchiseeName = body.franchiseeName ? String(body.franchiseeName).trim() : undefined;

    if (!companyId) {
      return NextResponse.json(
        { success: false, message: 'companyId or leadId is required.' },
        { status: 400 }
      );
    }

    const result = await syncLocalMileCompanyFranchisee({
      companyId,
      franchiseeId,
      franchiseeName,
      performedByEmail: authResult.user.email || undefined,
    });

    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }

    if (result.synced) {
      const db = adminApp.firestore();
      const nowIso = new Date().toISOString();
      const compRef = db.collection('companies').doc(companyId);
      const leadRef = db.collection('leads').doc(companyId);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

      const targetRef = compSnap.exists ? compRef : leadSnap.exists ? leadRef : null;
      if (targetRef) {
        await targetRef
          .collection('activity')
          .add({
            type: 'LocalMile Sync',
            notes: `LocalMile-Plus franchisee synced to "${result.franchiseeName}" (${result.franchiseeId}) by ${authResult.user.email || 'Admin'}.`,
            author: authResult.user.email || 'Admin',
            date: nowIso,
            createdAt: nowIso,
          })
          .catch(() => null);
      }

      await db
        .collection('audit_logs')
        .add({
          action: 'SYNC_LOCALMILE_FRANCHISEE',
          companyId,
          franchiseeId: result.franchiseeId || null,
          franchiseeName: result.franchiseeName || null,
          performedByUid: authResult.user.uid,
          performedByEmail: authResult.user.email || null,
          createdAt: nowIso,
        })
        .catch(() => null);
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[POST /api/localmile/sync-franchisee] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to sync franchisee to LocalMile.' },
      { status: 500 }
    );
  }
}
