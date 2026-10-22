import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import * as admin from 'firebase-admin';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

export async function POST(request: Request) {
  try {
    // 1. Authenticate caller and enforce Admin/Super Admin authorization via Bearer ID token
    const authResult = await requireAdminOrSuperAdmin(request);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const { user: caller } = authResult;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    const { uid, franchiseeId } = body || {};

    if (!uid || typeof uid !== 'string') {
      return NextResponse.json(
        { success: false, message: 'Target user ID (uid) is required.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();
    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: `User document ${uid} not found.` },
        { status: 404 }
      );
    }

    const userData = userSnap.data() || {};
    const linkedFranchiseeIds: string[] = userData.linkedFranchiseeIds || [];
    const primaryFranchiseeId = userData.franchiseeId || userData.franchiseeInternalId;

    // Collect franchisee IDs to unlink
    let targetFranchiseeIds: string[] = [];
    if (franchiseeId) {
      targetFranchiseeIds = [String(franchiseeId)];
    } else {
      // Find all franchisees associated with this user
      targetFranchiseeIds = Array.from(
        new Set([...linkedFranchiseeIds, ...(primaryFranchiseeId ? [String(primaryFranchiseeId)] : [])])
      );

      // Query franchisees collection where linkedUserIds array-contains uid or currentOwnerUserId == uid
      const franSnap = await db.collection('franchisees').get();
      franSnap.forEach((doc) => {
        const d = doc.data();
        const lUsers: string[] = d.linkedUserIds || [];
        if (lUsers.includes(uid) || d.currentOwnerUserId === uid) {
          targetFranchiseeIds.push(doc.id);
        }
      });
      targetFranchiseeIds = Array.from(new Set(targetFranchiseeIds));
    }

    // 1. Remove user UID from franchisee collection records
    for (const fId of targetFranchiseeIds) {
      const fRef = db.collection('franchisees').doc(fId);
      const fDoc = await fRef.get();
      if (fDoc.exists) {
        const fData = fDoc.data() || {};
        const fUpdate: Record<string, any> = {
          linkedUserIds: admin.firestore.FieldValue.arrayRemove(uid),
          updatedAt: new Date().toISOString(),
        };

        if (fData.currentOwnerUserId === uid) {
          fUpdate.currentOwnerUserId = admin.firestore.FieldValue.delete();
        }

        await fRef.update(fUpdate);
      }
    }

    // 2. Remove franchisee link fields from user document
    const nowStr = new Date().toISOString();
    const userUpdate: Record<string, any> = {
      updatedAt: nowStr,
    };

    if (!franchiseeId || franchiseeId === primaryFranchiseeId) {
      userUpdate.franchisee = admin.firestore.FieldValue.delete();
      userUpdate.franchiseeId = admin.firestore.FieldValue.delete();
      userUpdate.franchiseeInternalId = admin.firestore.FieldValue.delete();
      userUpdate.linkedFranchisees = admin.firestore.FieldValue.delete();
      userUpdate.activeFranchiseeId = admin.firestore.FieldValue.delete();
      userUpdate.franchiseeRole = admin.firestore.FieldValue.delete();
    }

    if (franchiseeId) {
      userUpdate.linkedFranchiseeIds = admin.firestore.FieldValue.arrayRemove(String(franchiseeId));
    } else {
      userUpdate.linkedFranchiseeIds = admin.firestore.FieldValue.delete();
    }

    // Archive unlinked IDs into historicalFranchiseeIds
    if (targetFranchiseeIds.length > 0) {
      const existingHistory: string[] = userData.historicalFranchiseeIds || [];
      const updatedHistory = Array.from(new Set([...existingHistory, ...targetFranchiseeIds]));
      userUpdate.historicalFranchiseeIds = updatedHistory;
    }

    await userRef.update(userUpdate);

    // 3. Write audit log
    try {
      await db.collection('audit_logs').add({
        action: 'USER_UNLINKED_FRANCHISEE',
        targetUid: uid,
        unlinkedFranchiseeIds: targetFranchiseeIds,
        performedByUid: caller.uid,
        performedByEmail: caller.email || null,
        timestamp: nowStr,
        success: true,
      });
    } catch (auditErr) {
      console.warn('[Unlink Franchisee API] Failed to write audit log:', auditErr);
    }

    return NextResponse.json({
      success: true,
      message: `User ${uid} successfully unlinked from franchisee collection(s).`,
      unlinkedFranchiseeIds: targetFranchiseeIds,
    });
  } catch (error: any) {
    console.error('[Unlink Franchisee API] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
