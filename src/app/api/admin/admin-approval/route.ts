import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireSuperAdmin } from '@/lib/api-auth';

const db = getFirestore(adminApp);
const ORIGINAL_ADMIN_UID = 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

function safeTokenEqual(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Legacy GET links are no longer permitted to mutate state (prevents unauthenticated
 * access and email-scanner prefetching). Redirect to Admin Settings for authenticated review.
 */
export async function GET() {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
  return NextResponse.redirect(
    `${baseUrl}/admin/settings?approvalError=${encodeURIComponent('Please review and action pending admin requests directly in Admin Settings.')}`
  );
}

export async function POST(request: Request) {
  try {
    const authResult = await requireSuperAdmin(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    if (authResult.user.uid !== ORIGINAL_ADMIN_UID) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Only the Original Admin can action admin approval requests.' },
        { status: 403 }
      );
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ success: false, message: 'Invalid JSON request payload.' }, { status: 400 });
    }

    const { requestId, action, token } = body || {};
    if (!requestId || !action || !token) {
      return NextResponse.json(
        { success: false, message: 'Missing required parameters (requestId, action, token).' },
        { status: 400 }
      );
    }

    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ success: false, message: 'Invalid approval action.' }, { status: 400 });
    }

    const reqRef = db.collection('adminApprovalRequests').doc(String(requestId));
    const reqSnap = await reqRef.get();

    if (!reqSnap.exists) {
      return NextResponse.json({ success: false, message: 'Approval request not found.' }, { status: 404 });
    }

    const reqData = reqSnap.data()!;
    if (reqData.status !== 'pending') {
      return NextResponse.json(
        { success: false, message: `This request has already been ${reqData.status}.` },
        { status: 409 }
      );
    }

    if (!reqData.approvalToken || !safeTokenEqual(String(reqData.approvalToken), String(token))) {
      return NextResponse.json({ success: false, message: 'Invalid approval token.' }, { status: 403 });
    }

    if (typeof reqData.expiresAt === 'number' && Date.now() > reqData.expiresAt) {
      return NextResponse.json({ success: false, message: 'This approval link has expired.' }, { status: 410 });
    }

    const now = new Date().toISOString();

    if (action === 'approve') {
      await reqRef.update({
        status: 'approved',
        updatedAt: now,
        actionedByUid: authResult.user.uid,
        actionedByName: 'Ankith Ravindran (Original Admin)',
        approvalToken: FieldValue.delete(),
      });

      const userRef = db.collection('users').doc(reqData.userId);
      const userSnap = await userRef.get();

      if (userSnap.exists) {
        const userData = userSnap.data()!;
        const currentAssignedRoles: string[] = userData.assignedRoles || (userData.role ? [userData.role] : []);
        const updatedRoles = Array.from(new Set([...currentAssignedRoles, 'admin']));

        await userRef.update({
          assignedRoles: updatedRoles,
          defaultRole: 'admin',
          role: 'admin',
          adminApprovalStatus: 'approved',
          pendingAdminRequestId: null,
        });
      }

      await db.collection('audit_logs').add({
        action: 'ADMIN_APPROVAL_GRANTED',
        requestId: String(requestId),
        targetUserId: reqData.userId,
        targetUserEmail: reqData.userEmail || null,
        performedByUid: authResult.user.uid,
        createdAt: now,
      });

      return NextResponse.json({
        success: true,
        message: `Admin access granted for ${reqData.userEmail || reqData.userName}.`,
      });
    } else {
      await reqRef.update({
        status: 'rejected',
        updatedAt: now,
        actionedByUid: authResult.user.uid,
        actionedByName: 'Ankith Ravindran (Original Admin)',
        approvalToken: FieldValue.delete(),
      });

      await db.collection('users').doc(reqData.userId).update({
        adminApprovalStatus: 'rejected',
        pendingAdminRequestId: null,
      });

      await db.collection('audit_logs').add({
        action: 'ADMIN_APPROVAL_REJECTED',
        requestId: String(requestId),
        targetUserId: reqData.userId,
        targetUserEmail: reqData.userEmail || null,
        performedByUid: authResult.user.uid,
        createdAt: now,
      });

      return NextResponse.json({
        success: true,
        message: `Admin access request rejected for ${reqData.userEmail || reqData.userName}.`,
      });
    }
  } catch (error: any) {
    console.error('Error processing admin approval:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Server error processing admin approval.' },
      { status: 500 }
    );
  }
}
