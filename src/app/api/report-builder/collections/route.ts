import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getAccessibleCollectionsForUser } from '@/lib/report-builder-registry';
import { getUserEffectiveAccessContext } from '@/lib/report-builder-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);
    const collections = getAccessibleCollectionsForUser({
      uid: ctx.uid,
      roles: ctx.roles,
      userOverride: ctx.userOverride,
      roleAccessMatrix: ctx.roleAccessMatrix,
    });

    return NextResponse.json({
      success: true,
      collections,
      isFranchiseeScoped: ctx.isFranchisee,
      franchiseeName: ctx.franchiseeName,
    });
  } catch (err: any) {
    console.error('[GET /api/report-builder/collections] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load accessible collections' },
      { status: 500 }
    );
  }
}
