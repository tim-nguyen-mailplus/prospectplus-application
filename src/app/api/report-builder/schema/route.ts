import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import {
  discoverCollectionSchemaForUser,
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
    const schema = await discoverCollectionSchemaForUser({ collectionKey, ctx });
    return NextResponse.json({ success: true, schema });
  } catch (err: any) {
    const status = String(err?.message || '').startsWith('Forbidden') ? 403 : 500;
    console.error('[GET /api/report-builder/schema] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to discover collection schema' },
      { status }
    );
  }
}
