import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { isSuperAdminRoleOrUid } from '@/lib/report-builder-registry';
import {
  canUserViewSavedReport,
  getUserEffectiveAccessContext,
  validateAudienceCollectionAccess,
} from '@/lib/report-builder-server';
import type { SavedReportDefinition } from '@/lib/report-builder-types';

export const dynamic = 'force-dynamic';
const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { reportId } = await context.params;
    const snap = await db.collection('saved_reports').doc(reportId).get();
    if (!snap.exists) {
      return NextResponse.json({ success: false, error: 'Report not found' }, { status: 404 });
    }

    const report: SavedReportDefinition = {
      ...(snap.data() as SavedReportDefinition),
      id: snap.id,
    };
    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);

    if (!canUserViewSavedReport(report, ctx)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: you do not have access to this report or its collection' },
        { status: 403 }
      );
    }

    const canEdit =
      report.ownerUid === ctx.uid || isSuperAdminRoleOrUid(ctx.uid, ctx.roles);

    return NextResponse.json({ success: true, report, canEdit });
  } catch (err: any) {
    console.error('[GET /api/report-builder/reports/[reportId]] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load report' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { reportId } = await context.params;
    const docRef = db.collection('saved_reports').doc(reportId);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json({ success: false, error: 'Report not found' }, { status: 404 });
    }

    const existing = snap.data() as SavedReportDefinition;
    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);
    const canEdit =
      existing.ownerUid === ctx.uid || isSuperAdminRoleOrUid(ctx.uid, ctx.roles);

    if (!canEdit) {
      return NextResponse.json(
        { success: false, error: 'Only the report owner or an admin can update this report' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Partial<SavedReportDefinition>;
    const targetCollectionKey = body.collectionKey || existing.collectionKey;

    if (body.audience) {
      const audienceCheck = await validateAudienceCollectionAccess(
        targetCollectionKey,
        body.audience
      );
      if (!audienceCheck.valid) {
        return NextResponse.json(
          {
            success: false,
            error: 'Some selected roles or users do not have access to this collection',
            invalidRoles: audienceCheck.invalidRoles,
            invalidUsers: audienceCheck.invalidUsers,
          },
          { status: 400 }
        );
      }
    }

    const updates: Partial<SavedReportDefinition> = {
      ...(body.title !== undefined ? { title: String(body.title).trim() } : {}),
      ...(body.description !== undefined ? { description: String(body.description) } : {}),
      ...(body.collectionKey !== undefined ? { collectionKey: body.collectionKey } : {}),
      ...(body.criteria !== undefined ? { criteria: body.criteria } : {}),
      ...(body.columns !== undefined ? { columns: body.columns } : {}),
      ...(body.highlighting !== undefined ? { highlighting: body.highlighting } : {}),
      ...(body.availableFilters !== undefined ? { availableFilters: body.availableFilters } : {}),
      ...(body.audience !== undefined ? { audience: body.audience } : {}),
      ...(body.schedule !== undefined ? { schedule: body.schedule } : {}),
      updatedAt: new Date().toISOString(),
    };

    await docRef.update(updates);
    const updatedSnap = await docRef.get();
    return NextResponse.json({
      success: true,
      report: { ...(updatedSnap.data() as SavedReportDefinition), id: updatedSnap.id },
    });
  } catch (err: any) {
    console.error('[PATCH /api/report-builder/reports/[reportId]] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update report' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ reportId: string }> }
) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { reportId } = await context.params;
    const docRef = db.collection('saved_reports').doc(reportId);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json({ success: false, error: 'Report not found' }, { status: 404 });
    }

    const existing = snap.data() as SavedReportDefinition;
    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);
    const canDelete =
      existing.ownerUid === ctx.uid || isSuperAdminRoleOrUid(ctx.uid, ctx.roles);

    if (!canDelete) {
      return NextResponse.json(
        { success: false, error: 'Only the report owner or an admin can delete this report' },
        { status: 403 }
      );
    }

    await docRef.delete();
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error('[DELETE /api/report-builder/reports/[reportId]] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete report' },
      { status: 500 }
    );
  }
}
