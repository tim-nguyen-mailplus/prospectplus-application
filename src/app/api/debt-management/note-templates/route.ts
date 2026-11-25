import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { canAccessDebtManagement, canManageDebtAllocations } from '@/lib/lead-permissions';
import {
  DEFAULT_DEBT_NOTE_TEMPLATES,
  DebtNoteTemplate,
  DebtNoteTemplateColor,
  isValidNoteTemplateColor,
} from '@/lib/debt-management/note-templates';
import type { DebtCallOutcome } from '@/lib/debt-management-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const COLLECTION = 'debt_call_note_templates';

async function resolveCallerAuth(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
  const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
  const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();
  const callerName = (req.headers.get('x-user-name') || '').trim();

  let uData: any = null;
  if (callerUid) {
    const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
    uData = userDoc && userDoc.exists ? userDoc.data() : null;
  }

  const resolvedProfile = uData || {
    role: callerRole as any,
    activeRole: callerRole,
    email: callerEmail,
    uid: callerUid,
  };
  const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);
  const resolvedName =
    (uData ? `${uData.firstName || ''} ${uData.lastName || ''}`.trim() || uData.displayName : '') ||
    callerName ||
    callerEmail ||
    'Staff';

  return {
    callerUid,
    callerEmail,
    resolvedName,
    resolvedProfile,
    isSuperAdmin,
  };
}

async function ensureSeededTemplates(): Promise<DebtNoteTemplate[]> {
  const snap = await db.collection(COLLECTION).orderBy('sortOrder', 'asc').get();
  if (!snap.empty) {
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<DebtNoteTemplate, 'id'>),
    }));
  }

  const nowIso = new Date().toISOString();
  const batch = db.batch();
  for (const tpl of DEFAULT_DEBT_NOTE_TEMPLATES) {
    const ref = db.collection(COLLECTION).doc(tpl.id);
    batch.set(ref, {
      ...tpl,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: 'System Seed',
    });
  }
  await batch.commit();
  return DEFAULT_DEBT_NOTE_TEMPLATES.map((tpl) => ({
    ...tpl,
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: 'System Seed',
  }));
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const includeInactive = searchParams.get('includeInactive') === '1';
    const { callerUid, resolvedProfile, isSuperAdmin } = await resolveCallerAuth(req);

    if (!canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Unauthorized access to Debt Management templates.' },
        { status: 403 }
      );
    }

    const canManage = canManageDebtAllocations(resolvedProfile, isSuperAdmin, callerUid);
    const allTemplates = await ensureSeededTemplates();
    const templates =
      includeInactive && canManage
        ? allTemplates
        : allTemplates.filter((t) => t.isActive !== false);

    templates.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

    return NextResponse.json({
      success: true,
      templates,
      canManage,
    });
  } catch (error: any) {
    console.error('[GET /api/debt-management/note-templates] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load note templates.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { callerUid, resolvedName, resolvedProfile, isSuperAdmin } = await resolveCallerAuth(req);
    if (!canManageDebtAllocations(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Forbidden: Only Admins, Superadmins, and Finance Managers can add call note tags.',
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const label = String(body.label || '').trim();
    const outcome = String(body.outcome || '').trim() as DebtCallOutcome;
    const text = String(body.text || '').trim();
    const color: DebtNoteTemplateColor = isValidNoteTemplateColor(body.color) ? body.color : 'sky';

    if (!label || !outcome || !text) {
      return NextResponse.json(
        { success: false, message: 'Label, outcome, and pre-fill note text are required.' },
        { status: 400 }
      );
    }

    const existing = await ensureSeededTemplates();
    const maxOrder = existing.reduce((max, t) => Math.max(max, Number(t.sortOrder) || 0), 0);
    const nowIso = new Date().toISOString();

    const docRef = db.collection(COLLECTION).doc();
    const newTemplate: DebtNoteTemplate = {
      id: docRef.id,
      label,
      outcome,
      text,
      color,
      isActive: true,
      sortOrder: maxOrder + 1,
      createdAt: nowIso,
      updatedAt: nowIso,
      updatedBy: resolvedName,
    };

    await docRef.set(newTemplate);

    return NextResponse.json({
      success: true,
      template: newTemplate,
      message: `Tag "${label}" created.`,
    });
  } catch (error: any) {
    console.error('[POST /api/debt-management/note-templates] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to create note template.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { callerUid, resolvedName, resolvedProfile, isSuperAdmin } = await resolveCallerAuth(req);
    if (!canManageDebtAllocations(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Forbidden: Only Admins, Superadmins, and Finance Managers can edit or inactivate call note tags.',
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json(
        { success: false, message: 'Missing tag id.' },
        { status: 400 }
      );
    }

    const docRef = db.collection(COLLECTION).doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { success: false, message: 'Tag not found.' },
        { status: 404 }
      );
    }

    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString(),
      updatedBy: resolvedName,
    };

    if (typeof body.label === 'string' && body.label.trim()) {
      updates.label = body.label.trim();
    }
    if (typeof body.outcome === 'string' && body.outcome.trim()) {
      updates.outcome = body.outcome.trim();
    }
    if (typeof body.text === 'string' && body.text.trim()) {
      updates.text = body.text.trim();
    }
    if (isValidNoteTemplateColor(body.color)) {
      updates.color = body.color;
    }
    if (typeof body.isActive === 'boolean') {
      updates.isActive = body.isActive;
    }
    if (typeof body.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
      updates.sortOrder = body.sortOrder;
    }

    await docRef.set(updates, { merge: true });
    const updatedSnap = await docRef.get();

    return NextResponse.json({
      success: true,
      template: { id: updatedSnap.id, ...(updatedSnap.data() as Omit<DebtNoteTemplate, 'id'>) },
      message: 'Tag updated.',
    });
  } catch (error: any) {
    console.error('[PATCH /api/debt-management/note-templates] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update note template.' },
      { status: 500 }
    );
  }
}
