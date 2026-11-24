import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import type { ExportRequest } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { requestId, requesterUid } = body || {};

    if (!requestId || !requesterUid) {
      return NextResponse.json(
        { success: false, error: 'requestId and requesterUid are required.' },
        { status: 400 }
      );
    }

    const reqRef = db.collection('exportRequests').doc(String(requestId));
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(reqRef);
      if (!snap.exists) {
        return { ok: false, status: 404, error: 'Export request not found.' };
      }

      const data = snap.data() as ExportRequest;
      if (data.requesterUid !== String(requesterUid)) {
        return { ok: false, status: 403, error: 'This approval does not belong to your account.' };
      }

      if (data.status !== 'approved' || data.usedAt) {
        return {
          ok: false,
          status: 409,
          error: 'This export approval has already been used or is no longer active.',
        };
      }

      if (data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now()) {
        tx.update(reqRef, { status: 'expired', updatedAt: new Date().toISOString() });
        return { ok: false, status: 410, error: 'This export approval has expired.' };
      }

      const nowIso = new Date().toISOString();
      tx.update(reqRef, {
        status: 'consumed',
        usedAt: nowIso,
        updatedAt: nowIso,
      });

      return { ok: true };
    });

    if (!outcome.ok) {
      return NextResponse.json(
        { success: false, error: outcome.error },
        { status: outcome.status || 400 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Error consuming export request:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to consume export grant.' },
      { status: 500 }
    );
  }
}
