import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { canUserAccessCollection } from '@/lib/report-builder-registry';
import {
  getUserEffectiveAccessContext,
  listAccessibleSavedReports,
  validateAudienceCollectionAccess,
} from '@/lib/report-builder-server';
import type { SavedReportDefinition } from '@/lib/report-builder-types';

export const dynamic = 'force-dynamic';
const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const ctx = await getUserEffectiveAccessContext(user.uid, user.userProfile);
    const reports = await listAccessibleSavedReports(ctx);
    return NextResponse.json({ success: true, reports });
  } catch (err: any) {
    console.error('[GET /api/report-builder/reports] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to list saved reports' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as Partial<SavedReportDefinition>;
    const title = String(body.title || '').trim();
    const collectionKey = String(body.collectionKey || '').trim();

    if (!title || !collectionKey) {
      return NextResponse.json(
        { success: false, error: 'title and collectionKey are required' },
        { status: 400 }
      );
    }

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
        { success: false, error: 'Forbidden: you do not have access to this collection' },
        { status: 403 }
      );
    }

    const audience = body.audience || { visibility: 'private', roles: [], userIds: [] };
    const audienceCheck = await validateAudienceCollectionAccess(collectionKey, audience);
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

    const nowIso = new Date().toISOString();
    const newReport: Omit<SavedReportDefinition, 'id'> = {
      title,
      description: body.description ? String(body.description) : '',
      collectionKey,
      criteria: body.criteria || { id: 'root', kind: 'group', logic: 'AND', items: [] },
      columns: Array.isArray(body.columns) ? body.columns : [],
      highlighting: Array.isArray(body.highlighting) ? body.highlighting : [],
      availableFilters: Array.isArray(body.availableFilters) ? body.availableFilters : [],
      audience,
      schedule: body.schedule || {
        enabled: false,
        frequency: 'weekly',
        dayOfWeek: 1,
        timeAest: '08:00',
        recipientUserIds: [],
        recipientEmails: [],
        format: 'html_and_csv',
      },
      ownerUid: ctx.uid,
      ownerName: ctx.displayName,
      ownerEmail: ctx.email,
      createdAt: nowIso,
      updatedAt: nowIso,
      lastRunAt: null,
      lastRunCount: null,
    };

    const ref = await db.collection('saved_reports').add(newReport);
    return NextResponse.json({ success: true, id: ref.id, report: { ...newReport, id: ref.id } });
  } catch (err: any) {
    console.error('[POST /api/report-builder/reports] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save report' },
      { status: 500 }
    );
  }
}
