import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

interface OwnershipHistoryPayloadEntry {
  userId: string;
  ownerName?: string;
  sharedEmail?: string;
  personalEmail?: string;
  startDate?: string;
  endDate?: string;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ internalId: string }> }
) {
  try {
    const authResult = await requireAdminOrSuperAdmin(request);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const { user: caller } = authResult;

    const { internalId } = await context.params;
    const franId = String(internalId || '').trim();
    if (!franId) {
      return NextResponse.json(
        { success: false, message: 'Franchisee internalId is required.' },
        { status: 400 }
      );
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    const rawHistory: OwnershipHistoryPayloadEntry[] = Array.isArray(body?.ownershipHistory)
      ? body.ownershipHistory
      : [];
    const currentOwnerStartDate = body?.currentOwnerStartDate
      ? String(body.currentOwnerStartDate).trim()
      : '';

    const sanitizedHistory = rawHistory.map((entry) => {
      const clean: Record<string, string> = {
        userId: String(entry?.userId || 'unknown').trim() || 'unknown',
      };
      if (entry?.ownerName) clean.ownerName = String(entry.ownerName).trim();
      if (entry?.sharedEmail) clean.sharedEmail = String(entry.sharedEmail).trim().toLowerCase();
      if (entry?.personalEmail) clean.personalEmail = String(entry.personalEmail).trim().toLowerCase();
      if (entry?.startDate) clean.startDate = String(entry.startDate).trim();
      if (entry?.endDate) clean.endDate = String(entry.endDate).trim();
      return clean;
    });

    const db = adminApp.firestore();
    const franRef = db.collection('franchisees').doc(franId);
    const franSnap = await franRef.get();
    if (!franSnap.exists) {
      return NextResponse.json(
        { success: false, message: `Franchisee ${franId} not found.` },
        { status: 404 }
      );
    }

    const nowStr = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      ownershipHistory: sanitizedHistory,
      updatedAt: nowStr,
    };
    if (currentOwnerStartDate) {
      updatePayload.currentOwnerStartDate = currentOwnerStartDate;
    }

    await franRef.update(updatePayload);

    await db
      .collection('audit_logs')
      .add({
        action: 'FRANCHISEE_OWNERSHIP_HISTORY_UPDATED',
        franchiseeId: franId,
        ownershipHistoryCount: sanitizedHistory.length,
        currentOwnerStartDate: currentOwnerStartDate || null,
        performedByUid: caller.uid,
        performedByEmail: caller.email || null,
        timestamp: nowStr,
        success: true,
      })
      .catch(() => null);

    return NextResponse.json({
      success: true,
      message: 'Ownership history updated.',
      ownershipHistory: sanitizedHistory,
      currentOwnerStartDate: currentOwnerStartDate || null,
    });
  } catch (error: any) {
    console.error('[API /franchisees/[internalId]/ownership-history] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update ownership history.' },
      { status: 500 }
    );
  }
}
