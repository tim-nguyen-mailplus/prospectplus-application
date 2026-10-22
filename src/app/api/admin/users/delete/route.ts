import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { requireSuperAdmin } from '@/lib/api-auth';

export async function POST(request: Request) {
  try {
    // 1. Authenticate caller and enforce Super Admin authorization via cryptographically verified Bearer ID token
    const authResult = await requireSuperAdmin(request);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const { user: caller } = authResult;

    // 2. Parse request payload
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON body.' },
        { status: 400 }
      );
    }

    const { uid } = body || {};

    if (!uid || typeof uid !== 'string') {
      return NextResponse.json(
        { success: false, message: 'Target user ID (uid) is required.' },
        { status: 400 }
      );
    }

    // 3. Prevent self-deletion
    if (uid === caller.uid) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: You cannot delete your own account.' },
        { status: 400 }
      );
    }

    // 4. Prevent deleting another Super Admin account
    if (SUPER_ADMIN_UIDS.includes(uid)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Super Admin accounts cannot be deleted.' },
        { status: 403 }
      );
    }

    const auth = adminApp.auth();
    const db = adminApp.firestore();

    // 5. Delete user from Firebase Authentication
    try {
      await auth.deleteUser(uid);
    } catch (authError: any) {
      console.warn(`[Delete User API] Auth deletion warning for ${uid}:`, authError.message);
    }

    // 6. Delete subcollections under users/{uid}
    const userRef = db.collection('users').doc(uid);
    const subcollections = await userRef.listCollections();
    for (const subcol of subcollections) {
      const snap = await subcol.get();
      if (!snap.empty) {
        const batch = db.batch();
        snap.docs.forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
    }

    // 7. Delete user document from Firestore 'users' collection
    await userRef.delete();

    // 8. Cleanup pending admin approval requests associated with target user
    const pendingReqsSnap = await db
      .collection('adminApprovalRequests')
      .where('userId', '==', uid)
      .get();
    if (!pendingReqsSnap.empty) {
      const batch = db.batch();
      pendingReqsSnap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }

    const targetReqsSnap = await db
      .collection('adminApprovalRequests')
      .where('targetUserId', '==', uid)
      .get();
    if (!targetReqsSnap.empty) {
      const batch = db.batch();
      targetReqsSnap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }

    // 9. Write audit log
    try {
      await db.collection('audit_logs').add({
        action: 'USER_DELETED',
        targetUid: uid,
        performedByUid: caller.uid,
        performedByEmail: caller.email || null,
        timestamp: new Date().toISOString(),
        success: true,
      });
    } catch (auditErr) {
      console.warn('[Delete User API] Failed to write audit log:', auditErr);
    }

    return NextResponse.json({
      success: true,
      message: `User ${uid} successfully deleted from Authentication and Firestore.`,
    });
  } catch (error: any) {
    console.error('[Delete User API] Error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
