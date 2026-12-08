import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import {
  canUserViewSavedReport,
  getUserEffectiveAccessContext,
  runSavedReportOnServer,
} from '@/lib/report-builder-server';
import type { RuntimeFilterValue, SavedReportDefinition } from '@/lib/report-builder-types';

export const dynamic = 'force-dynamic';
const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const reportId = body?.reportId ? String(body.reportId) : null;
    const runtimeFilters: RuntimeFilterValue[] = Array.isArray(body?.runtimeFilters)
      ? body.runtimeFilters
      : [];

    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);
    let definition: SavedReportDefinition | null = body?.definition || null;

    if (reportId && !definition) {
      const snap = await db.collection('saved_reports').doc(reportId).get();
      if (!snap.exists) {
        return NextResponse.json({ success: false, error: 'Report not found' }, { status: 404 });
      }
      definition = { ...(snap.data() as SavedReportDefinition), id: snap.id };
      if (!canUserViewSavedReport(definition, ctx)) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: you do not have access to this report' },
          { status: 403 }
        );
      }
    }

    if (!definition || !definition.collectionKey) {
      return NextResponse.json(
        { success: false, error: 'Either reportId or definition with collectionKey is required' },
        { status: 400 }
      );
    }

    const result = await runSavedReportOnServer({
      definition,
      ctx,
      runtimeFilters,
    });

    if (reportId) {
      db.collection('saved_reports')
        .doc(reportId)
        .update({
          lastRunAt: new Date().toISOString(),
          lastRunCount: result.totalMatched,
        })
        .catch(() => {});
    }

    return NextResponse.json({ success: true, result });
  } catch (err: any) {
    const status = String(err?.message || '').startsWith('Forbidden') ? 403 : 500;
    console.error('[POST /api/report-builder/run] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to run report' },
      { status }
    );
  }
}
