import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { canAccessLocationsImport } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const LOGS_COLLECTION = 'partner_location_import_logs';
const LOCATIONS_COLLECTION = 'partner_locations';

interface RevertOperation {
  internalId: string;
  action: 'create' | 'update';
  previousData: Record<string, string | number | null> | null;
}

export async function POST(req: NextRequest) {
  const authResult = await requireUser(req);
  if (authResult.errorResponse || !authResult.user) {
    return authResult.errorResponse!;
  }

  const { user } = authResult;
  const isSuperAdmin =
    SUPER_ADMIN_UIDS.includes(user.uid) ||
    user.role === 'superadmin' ||
    user.activeRole === 'superadmin';
  if (!canAccessLocationsImport(user.userProfile, isSuperAdmin, user.uid)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => null);
    const batchId = String(body?.batchId || '').trim();

    if (!batchId) {
      return NextResponse.json(
        { success: false, message: 'batchId is required.' },
        { status: 400 }
      );
    }

    const logRef = db.collection(LOGS_COLLECTION).doc(batchId);
    const logSnap = await logRef.get();

    if (!logSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Import batch not found.' },
        { status: 404 }
      );
    }

    const logData = logSnap.data() || {};
    if (logData.status === 'reverted') {
      return NextResponse.json(
        { success: false, message: 'This import batch has already been reverted.' },
        { status: 400 }
      );
    }

    const chunksSnap = await logRef.collection('chunks').orderBy('index', 'asc').get();
    const operations: RevertOperation[] = [];
    chunksSnap.forEach((doc) => {
      const data = doc.data();
      if (Array.isArray(data?.operations)) {
        operations.push(...data.operations);
      }
    });

    let deletedCreatedCount = 0;
    let restoredUpdatedCount = 0;

    const WRITE_CHUNK = 400;
    for (let i = 0; i < operations.length; i += WRITE_CHUNK) {
      const chunk = operations.slice(i, i + WRITE_CHUNK);
      const batch = db.batch();

      for (const op of chunk) {
        const ref = db.collection(LOCATIONS_COLLECTION).doc(op.internalId);
        if (op.action === 'create') {
          batch.delete(ref);
          deletedCreatedCount++;
        } else if (op.action === 'update' && op.previousData) {
          const restorePayload: Record<string, any> = {};
          for (const [key, val] of Object.entries(op.previousData)) {
            restorePayload[key] = val === null ? FieldValue.delete() : val;
          }
          batch.set(ref, restorePayload, { merge: true });
          restoredUpdatedCount++;
        }
      }

      await batch.commit();
    }

    const nowIso = new Date().toISOString();
    await logRef.update({
      status: 'reverted',
      revertedAt: nowIso,
      revertedBy: user.userProfile?.displayName || user.email || user.uid,
      revertedByEmail: user.email || null,
      revertedByUid: user.uid,
    });

    return NextResponse.json({
      success: true,
      batchId,
      revertedCount: deletedCreatedCount + restoredUpdatedCount,
      deletedCreatedCount,
      restoredUpdatedCount,
    });
  } catch (error: any) {
    console.error('[API /admin/partner-locations/import/revert POST] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Revert failed.' },
      { status: 500 }
    );
  }
}
