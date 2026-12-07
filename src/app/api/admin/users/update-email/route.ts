import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

export async function POST(request: Request) {
  try {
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

    const uid = String(body?.uid || '').trim();
    const newEmail = String(body?.newEmail || '').trim().toLowerCase();

    if (!uid || !newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      return NextResponse.json(
        { success: false, message: 'A valid uid and newEmail are required.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();
    const auth = adminApp.auth();

    const userRef = db.collection('users').doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: `User document ${uid} not found.` },
        { status: 404 }
      );
    }

    const oldEmail = String(userSnap.data()?.email || '').trim().toLowerCase();
    if (oldEmail === newEmail) {
      return NextResponse.json({
        success: true,
        message: 'Login email is already set to this address.',
        email: newEmail,
      });
    }

    // Ensure newEmail isn't already taken by another Auth account
    try {
      const existing = await auth.getUserByEmail(newEmail);
      if (existing && existing.uid !== uid) {
        return NextResponse.json(
          {
            success: false,
            message: `Email ${newEmail} is already assigned to another user (${existing.uid}).`,
          },
          { status: 409 }
        );
      }
    } catch (err: any) {
      if (err?.code !== 'auth/user-not-found') {
        throw err;
      }
    }

    await auth.updateUser(uid, { email: newEmail });

    const nowStr = new Date().toISOString();
    await userRef.update({
      email: newEmail,
      updatedAt: nowStr,
    });

    // Keep linkedUserEmail in sync on any franchisee currently owned by this user
    const franSnap = await db
      .collection('franchisees')
      .where('currentOwnerUserId', '==', uid)
      .get()
      .catch(() => null);
    if (franSnap && !franSnap.empty) {
      await Promise.all(
        franSnap.docs.map((doc) =>
          doc.ref.update({
            linkedUserEmail: newEmail,
            updatedAt: nowStr,
          })
        )
      );
    }

    await db
      .collection('audit_logs')
      .add({
        action: 'USER_EMAIL_UPDATED',
        targetUid: uid,
        oldEmail: oldEmail || null,
        newEmail,
        performedByUid: caller.uid,
        performedByEmail: caller.email || null,
        timestamp: nowStr,
        success: true,
      })
      .catch(() => null);

    return NextResponse.json({
      success: true,
      message: `Login email updated to ${newEmail}.`,
      email: newEmail,
    });
  } catch (error: any) {
    console.error('[API /admin/users/update-email] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update login email.' },
      { status: 500 }
    );
  }
}
