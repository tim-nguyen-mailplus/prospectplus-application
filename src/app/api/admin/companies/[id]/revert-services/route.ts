import { NextRequest, NextResponse } from 'next/server';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import {
  listServiceSnapshotsServer,
  revertCompanyServiceSnapshotServer,
} from '@/lib/service-snapshot-server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/companies/[id]/revert-services
 * Lists recent service_snapshots for a company/lead (newest first).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminOrSuperAdmin(req);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const { id } = await params;
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      return NextResponse.json({ success: false, message: 'Missing company ID.' }, { status: 400 });
    }

    const { searchParams } = new URL(req.url);
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '25', 10) || 25, 1), 100);
    const result = await listServiceSnapshotsServer(cleanId, limit);

    if (!result.collection) {
      return NextResponse.json({ success: false, message: `Company "${cleanId}" not found.` }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      companyId: cleanId,
      collection: result.collection,
      count: result.snapshots.length,
      snapshots: result.snapshots,
    });
  } catch (error: any) {
    console.error('[GET /api/admin/companies/[id]/revert-services] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/companies/[id]/revert-services
 * Body: { snapshotId?: string, beforeTimestamp?: string, dryRun?: boolean }
 * Reverts a company's live services & MRR back to a recorded snapshot's `before` state.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminOrSuperAdmin(req);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const { id } = await params;
    const cleanId = String(id || '').trim();
    if (!cleanId) {
      return NextResponse.json({ success: false, message: 'Missing company ID.' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const snapshotId = typeof body?.snapshotId === 'string' ? body.snapshotId.trim() : undefined;
    const beforeTimestamp =
      typeof body?.beforeTimestamp === 'string' ? body.beforeTimestamp.trim() : undefined;
    const dryRun = Boolean(body?.dryRun);

    const revertedBy =
      auth.user?.email || auth.user?.uid || 'Admin';
    const revertedByUid = auth.user?.uid || 'admin';

    const result = await revertCompanyServiceSnapshotServer({
      companyId: cleanId,
      snapshotId,
      beforeTimestamp,
      revertedBy,
      revertedByUid,
      dryRun,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error: any) {
    const msg = error?.message || 'Internal Server Error';
    const status = msg.includes('not found') ? 404 : msg.includes('Invalid') ? 400 : 500;
    console.error('[POST /api/admin/companies/[id]/revert-services] error:', error);
    return NextResponse.json({ success: false, message: msg }, { status });
  }
}
