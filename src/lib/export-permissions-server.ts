import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { canExportForDomain, type ExportDomain } from '@/lib/lead-permissions';
import type { ExportRequest, UserProfile } from '@/lib/types';

const db = getFirestore(adminApp);

/**
 * Verifies server-side export permission for a domain.
 * Allows direct export if `canExportForDomain` passes, OR if a valid,
 * unconsumed, unexpired `exportRequestId` approved by the user's manager is provided.
 */
export async function verifyAndConsumeServerExport(params: {
  domain: ExportDomain;
  uid?: string | null;
  exportRequestId?: string | null;
}): Promise<{ allowed: boolean; error?: string; status?: number }> {
  const uid = String(params.uid || '').trim();
  if (!uid) {
    return {
      allowed: false,
      status: 403,
      error: 'User authentication is required to export data.',
    };
  }

  const userSnap = await db.collection('users').doc(uid).get().catch(() => null);
  const userProfile: Partial<UserProfile> | null =
    userSnap && userSnap.exists ? ({ uid, ...userSnap.data() } as Partial<UserProfile>) : null;

  if (canExportForDomain(params.domain, userProfile, false, uid)) {
    return { allowed: true };
  }

  const exportRequestId = String(params.exportRequestId || '').trim();
  if (!exportRequestId) {
    return {
      allowed: false,
      status: 403,
      error: 'Direct export is restricted for your role. Please request an export from your manager.',
    };
  }

  const reqRef = db.collection('exportRequests').doc(exportRequestId);
  const outcome = await db.runTransaction(async (tx) => {
    const snap = await tx.get(reqRef);
    if (!snap.exists) {
      return { allowed: false, status: 403, error: 'Approved export request not found.' };
    }
    const data = snap.data() as ExportRequest;
    if (data.requesterUid !== uid || data.domain !== params.domain) {
      return { allowed: false, status: 403, error: 'Export approval does not match this user or report.' };
    }
    if (data.status !== 'approved' || data.usedAt) {
      return { allowed: false, status: 403, error: 'This export approval has already been used or declined.' };
    }
    if (data.expiresAt && new Date(data.expiresAt).getTime() <= Date.now()) {
      tx.update(reqRef, { status: 'expired', updatedAt: new Date().toISOString() });
      return { allowed: false, status: 403, error: 'This export approval has expired.' };
    }
    const nowIso = new Date().toISOString();
    tx.update(reqRef, { status: 'consumed', usedAt: nowIso, updatedAt: nowIso });
    return { allowed: true };
  });

  return outcome;
}
