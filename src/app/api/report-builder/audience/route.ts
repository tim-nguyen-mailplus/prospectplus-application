import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { canUserAccessCollection } from '@/lib/report-builder-registry';
import {
  getAudienceOptionsForCollection,
  getUserEffectiveAccessContext,
} from '@/lib/report-builder-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const collectionKey = req.nextUrl.searchParams.get('collectionKey') || '';
  if (!collectionKey) {
    return NextResponse.json(
      { success: false, error: 'collectionKey query parameter is required' },
      { status: 400 }
    );
  }

  try {
    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);
    if (
      !canUserAccessCollection({
        uid: ctx.uid,
        roles: ctx.roles,
        userOverride: ctx.userOverride,
        roleAccessMatrix: ctx.roleAccessMatrix,
        collectionKey,
      })
    ) {
      return NextResponse.json(
        { success: false, error: 'You do not have access to this collection' },
        { status: 403 }
      );
    }

    const { roles, users } = await getAudienceOptionsForCollection(collectionKey);
    return NextResponse.json({ success: true, roles, users });
  } catch (err: any) {
    console.error('[GET /api/report-builder/audience] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load audience options' },
      { status: 500 }
    );
  }
}
