import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  canDownloadInvoicePdfWithoutApproval,
  isInvoicePdfManager,
} from '@/lib/lead-permissions';
import {
  sendInvoicePdfDecisionEmail,
  sendInvoicePdfManagerAlertEmail,
} from '@/lib/invoice-pdf-email';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const COLLECTION = 'invoicePdfRequests';

function getDisplayRole(profile: Partial<UserProfile> | null | undefined): string {
  return String(
    profile?.activeRole || profile?.defaultRole || profile?.role || 'User'
  ).trim();
}

function isAdminOrSuperAdminProfile(
  profile?: Partial<UserProfile> | null,
  uid?: string
): boolean {
  if (uid && SUPER_ADMIN_UIDS.includes(uid)) return true;
  if (!profile) return false;
  if (
    Boolean((profile as any).superAdmin) ||
    Boolean((profile as any).isSuperAdmin)
  ) {
    return true;
  }
  const adminRoles = ['admin', 'superadmin', 'super admin', 'super_admin', 'super user'];
  const activeRole = String(profile.activeRole || '').toLowerCase().trim();
  if (activeRole) return adminRoles.includes(activeRole);
  const primaryRole = String(profile.defaultRole || profile.role || '')
    .toLowerCase()
    .trim();
  if (primaryRole && adminRoles.includes(primaryRole)) return true;
  const assigned = Array.isArray(profile.assignedRoles)
    ? profile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];
  return assigned.some((r) => adminRoles.includes(r));
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const mode = String(searchParams.get('mode') || 'check').trim();
    const requestorUid = String(searchParams.get('requestorUid') || '').trim();

    if (!requestorUid) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Missing requestorUid.' },
        { status: 401 }
      );
    }

    const userSnap = await db.collection('users').doc(requestorUid).get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: User not found.' },
        { status: 403 }
      );
    }

    const userProfile = {
      uid: userSnap.id,
      ...(userSnap.data() || {}),
    } as UserProfile;

    if (mode === 'list') {
      if (!isInvoicePdfManager(userProfile)) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: Only managers can view PDF approval requests.' },
          { status: 403 }
        );
      }

      const isAdmin = isAdminOrSuperAdminProfile(userProfile, requestorUid);

      const [reqSnap, alwaysUsersSnap, directReportsSnap] = await Promise.all([
        db.collection(COLLECTION).get(),
        db
          .collection('users')
          .where('invoicePdfDownloadAlwaysAllowed', '==', true)
          .get(),
        isAdmin
          ? Promise.resolve(null)
          : db.collection('users').where('managerId', '==', requestorUid).get(),
      ]);

      const directReportUids = new Set<string>(
        directReportsSnap ? directReportsSnap.docs.map((d) => d.id) : []
      );

      const requests = reqSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() || {}) }))
        .filter((r: any) => {
          if (isAdmin) return true;
          return (
            String(r.managerId || '') === requestorUid ||
            directReportUids.has(String(r.userId || ''))
          );
        })
        .sort((a: any, b: any) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
        );

      const alwaysAllowedUsers = alwaysUsersSnap.docs
        .filter((d) => isAdmin || directReportUids.has(d.id))
        .map((d) => {
          const u = d.data() || {};
          return {
            uid: d.id,
            displayName: u.displayName || u.name || u.email || d.id,
            email: u.email || '',
            role: getDisplayRole(u),
            grantedAt: u.invoicePdfDownloadGrantedAt || null,
            grantedByName: u.invoicePdfDownloadGrantedByName || null,
          };
        });

      return NextResponse.json({
        success: true,
        requests,
        alwaysAllowedUsers,
      });
    }

    // Default mode: check permission for a specific invoice
    const companyId = String(searchParams.get('companyId') || '').trim();
    const invoiceId = String(searchParams.get('invoiceId') || '').trim();

    if (canDownloadInvoicePdfWithoutApproval(userProfile)) {
      return NextResponse.json({
        success: true,
        allowed: true,
        grantType: userProfile.invoicePdfDownloadAlwaysAllowed ? 'always' : 'role',
        pendingRequest: null,
        latestRequest: null,
      });
    }

    const userReqsSnap = await db
      .collection(COLLECTION)
      .where('userId', '==', requestorUid)
      .get();

    const matchingReqs: Array<Record<string, any>> = userReqsSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() || {}) }) as Record<string, any>)
      .filter((r: any) => {
        const invMatch = !invoiceId || String(r.invoiceId || '') === invoiceId;
        const compMatch = !companyId || String(r.companyId || '') === companyId;
        return invMatch && compMatch;
      })
      .sort((a: any, b: any) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );

    const approvedOnce = matchingReqs.find(
      (r: any) => r.status === 'approved_once' || r.status === 'approved_always'
    );
    const pendingRequest = matchingReqs.find((r: any) => r.status === 'pending') || null;
    const latestRequest = matchingReqs[0] || null;

    if (approvedOnce) {
      return NextResponse.json({
        success: true,
        allowed: true,
        grantType: approvedOnce.status === 'approved_always' ? 'always' : 'one_off',
        pendingRequest,
        latestRequest: approvedOnce,
      });
    }

    return NextResponse.json({
      success: true,
      allowed: false,
      grantType: 'none',
      pendingRequest,
      latestRequest,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/pdf-permission] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to check PDF permission.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const requestorUid = String(body?.requestorUid || '').trim();
    const companyId = String(body?.companyId || '').trim();
    const companyName = String(body?.companyName || '').trim();
    const invoiceId = String(body?.invoiceId || '').trim();
    const invoiceNumber = String(body?.invoiceNumber || invoiceId).trim();
    const reason = String(body?.reason || '').trim();

    if (!requestorUid || !companyId || !invoiceId) {
      return NextResponse.json(
        {
          success: false,
          message: 'Missing required fields: requestorUid, companyId, invoiceId.',
        },
        { status: 400 }
      );
    }

    const userSnap = await db.collection('users').doc(requestorUid).get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: User not found.' },
        { status: 403 }
      );
    }

    const userProfile = {
      uid: userSnap.id,
      ...(userSnap.data() || {}),
    } as UserProfile;

    if (canDownloadInvoicePdfWithoutApproval(userProfile)) {
      return NextResponse.json({
        success: true,
        alreadyAllowed: true,
        message: 'You already have permission to download invoice PDFs.',
      });
    }

    const existingSnap = await db
      .collection(COLLECTION)
      .where('userId', '==', requestorUid)
      .get();

    const existingMatching = existingSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() || {}) }))
      .find(
        (r: any) =>
          String(r.companyId || '') === companyId &&
          String(r.invoiceId || '') === invoiceId &&
          (r.status === 'pending' || r.status === 'approved_once')
      );

    if (existingMatching) {
      return NextResponse.json({
        success: true,
        request: existingMatching,
        alreadyPending: (existingMatching as any).status === 'pending',
        alreadyAllowed: (existingMatching as any).status === 'approved_once',
      });
    }

    const now = new Date().toISOString();
    const requesterName =
      userProfile.displayName ||
      (userProfile as any).name ||
      userProfile.email ||
      requestorUid;
    const requesterRole = getDisplayRole(userProfile);

    // Resolve requester's assigned manager (team scoping)
    let managerId = String((userProfile as any).managerId || '').trim() || null;
    let managerName: string | null = null;
    let managerEmail: string | null = null;
    if (managerId) {
      const mgrSnap = await db.collection('users').doc(managerId).get().catch(() => null);
      if (mgrSnap?.exists) {
        const mgr = mgrSnap.data() || {};
        managerName = mgr.displayName || mgr.name || mgr.email || managerId;
        managerEmail = mgr.email || null;
      } else {
        managerId = null;
      }
    }

    const docRef = db.collection(COLLECTION).doc();
    const newRequest = {
      id: docRef.id,
      userId: requestorUid,
      userName: requesterName,
      userEmail: userProfile.email || '',
      userRole: requesterRole,
      managerId,
      managerName,
      managerEmail,
      companyId,
      companyName: companyName || companyId,
      invoiceId,
      invoiceNumber,
      reason,
      status: 'pending',
      grantType: null,
      createdAt: now,
      updatedAt: now,
    };

    await docRef.set(newRequest);

    // Notify the assigned manager (or fallback to Super Admins if no managerId is set)
    const notifyTasks: Promise<unknown>[] = [];
    if (managerId) {
      notifyTasks.push(
        db
          .collection('users')
          .doc(managerId)
          .collection('notifications')
          .add({
            title: 'Invoice PDF Approval Needed',
            message: `${requesterName} requested PDF download access for ${companyName || companyId} (${invoiceNumber}).`,
            type: 'approval_pending',
            link: '/approvals?tab=invoice-pdf',
            isRead: false,
            createdAt: now,
          })
      );
      if (managerEmail) {
        notifyTasks.push(
          sendInvoicePdfManagerAlertEmail({
            toEmail: managerEmail,
            managerName: managerName || 'Manager',
            requesterName,
            requesterRole,
            companyName: companyName || companyId,
            invoiceNumber,
            reason,
          })
        );
      }
    } else {
      for (const adminUid of SUPER_ADMIN_UIDS) {
        notifyTasks.push(
          db
            .collection('users')
            .doc(adminUid)
            .collection('notifications')
            .add({
              title: 'Invoice PDF Approval Needed',
              message: `${requesterName} requested PDF download access for ${companyName || companyId} (${invoiceNumber}).`,
              type: 'approval_pending',
              link: '/approvals?tab=invoice-pdf',
              isRead: false,
              createdAt: now,
            })
        );
      }
    }
    await Promise.allSettled(notifyTasks);

    return NextResponse.json({
      success: true,
      request: newRequest,
    });
  } catch (error: any) {
    console.error('[POST /api/invoices/pdf-permission] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to submit PDF permission request.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const requestorUid = String(body?.requestorUid || '').trim();
    const requestId = String(body?.requestId || '').trim();
    const targetUserId = String(body?.targetUserId || '').trim();
    const action = String(body?.action || '').trim();
    const note = String(body?.note || '').trim();

    if (!requestorUid || !action) {
      return NextResponse.json(
        { success: false, message: 'Missing required fields: requestorUid, action.' },
        { status: 400 }
      );
    }

    const managerSnap = await db.collection('users').doc(requestorUid).get();
    if (!managerSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Manager not found.' },
        { status: 403 }
      );
    }

    const managerProfile = {
      uid: managerSnap.id,
      ...(managerSnap.data() || {}),
    } as UserProfile;

    if (!isInvoicePdfManager(managerProfile)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Only managers can approve or reject requests.' },
        { status: 403 }
      );
    }

    const now = new Date().toISOString();
    const isAdmin = isAdminOrSuperAdminProfile(managerProfile, requestorUid);
    const managerName =
      managerProfile.displayName ||
      (managerProfile as any).name ||
      managerProfile.email ||
      requestorUid;

    if (action === 'revoke_always') {
      if (!targetUserId) {
        return NextResponse.json(
          { success: false, message: 'Missing targetUserId for revoke_always.' },
          { status: 400 }
        );
      }

      if (!isAdmin) {
        const targetSnap = await db.collection('users').doc(targetUserId).get();
        const targetManagerId = String(targetSnap.data()?.managerId || '').trim();
        if (targetManagerId !== requestorUid) {
          return NextResponse.json(
            { success: false, message: 'Forbidden: You can only revoke permissions for your own team members.' },
            { status: 403 }
          );
        }
      }

      await db.collection('users').doc(targetUserId).update({
        invoicePdfDownloadAlwaysAllowed: false,
        invoicePdfDownloadRevokedAt: now,
        invoicePdfDownloadRevokedByName: managerName,
        invoicePdfDownloadRevokedByUid: requestorUid,
      });

      return NextResponse.json({
        success: true,
        message: 'Always-allow invoice PDF permission revoked.',
      });
    }

    if (!requestId) {
      return NextResponse.json(
        { success: false, message: 'Missing requestId.' },
        { status: 400 }
      );
    }

    const reqRef = db.collection(COLLECTION).doc(requestId);
    const reqSnap = await reqRef.get();
    if (!reqSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Request not found.' },
        { status: 404 }
      );
    }

    const reqData = reqSnap.data() || {};

    if (!isAdmin) {
      let reqManagerId = String(reqData.managerId || '').trim();
      if (!reqManagerId && reqData.userId) {
        const requesterSnap = await db.collection('users').doc(String(reqData.userId)).get();
        reqManagerId = String(requesterSnap.data()?.managerId || '').trim();
      }
      if (reqManagerId !== requestorUid) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: You can only action requests from your own team members.' },
          { status: 403 }
        );
      }
    }

    if (action === 'approve_once') {
      await reqRef.update({
        status: 'approved_once',
        grantType: 'once',
        reviewedByUid: requestorUid,
        reviewedByName: managerName,
        reviewedAt: now,
        reviewNote: note || null,
        updatedAt: now,
      });
    } else if (action === 'approve_always') {
      await reqRef.update({
        status: 'approved_always',
        grantType: 'always',
        reviewedByUid: requestorUid,
        reviewedByName: managerName,
        reviewedAt: now,
        reviewNote: note || null,
        updatedAt: now,
      });

      if (reqData.userId) {
        await db.collection('users').doc(String(reqData.userId)).update({
          invoicePdfDownloadAlwaysAllowed: true,
          invoicePdfDownloadGrantedAt: now,
          invoicePdfDownloadGrantedByName: managerName,
          invoicePdfDownloadGrantedByUid: requestorUid,
        });
      }
    } else if (action === 'reject') {
      await reqRef.update({
        status: 'rejected',
        grantType: null,
        reviewedByUid: requestorUid,
        reviewedByName: managerName,
        reviewedAt: now,
        reviewNote: note || null,
        updatedAt: now,
      });
    } else {
      return NextResponse.json(
        { success: false, message: `Unsupported action: ${action}` },
        { status: 400 }
      );
    }

    const decisionStatus: 'approved_once' | 'approved_always' | 'rejected' =
      action === 'approve_once'
        ? 'approved_once'
        : action === 'approve_always'
        ? 'approved_always'
        : 'rejected';

    // Notify requester via email and in-app notification (non-blocking)
    const notifyRequesterTasks: Promise<unknown>[] = [];
    if (reqData.userEmail) {
      notifyRequesterTasks.push(
        sendInvoicePdfDecisionEmail({
          toEmail: String(reqData.userEmail),
          requesterName: String(reqData.userName || 'Team Member'),
          companyId: String(reqData.companyId || ''),
          companyName: String(reqData.companyName || reqData.companyId || 'Customer'),
          invoiceNumber: String(reqData.invoiceNumber || reqData.invoiceId || 'Invoice'),
          decision: decisionStatus,
          reviewerName: managerName,
          reviewNote: note || null,
        })
      );
    }
    if (reqData.userId) {
      const decisionLabel =
        decisionStatus === 'approved_always'
          ? 'Approved (Always Allow)'
          : decisionStatus === 'approved_once'
          ? 'Approved (One-Off)'
          : 'Rejected';
      notifyRequesterTasks.push(
        db
          .collection('users')
          .doc(String(reqData.userId))
          .collection('notifications')
          .add({
            title: `Invoice PDF ${decisionLabel}`,
            message: `${managerName} ${decisionStatus === 'rejected' ? 'declined' : 'approved'} your PDF download request for ${reqData.companyName || reqData.companyId} (${reqData.invoiceNumber || reqData.invoiceId}).`,
            type: 'invoice_pdf_decision',
            link: reqData.companyId ? `/leads/${encodeURIComponent(String(reqData.companyId))}` : undefined,
            isRead: false,
            createdAt: now,
          })
      );
    }
    await Promise.allSettled(notifyRequesterTasks);

    const updatedSnap = await reqRef.get();
    return NextResponse.json({
      success: true,
      request: { id: updatedSnap.id, ...(updatedSnap.data() || {}) },
    });
  } catch (error: any) {
    console.error('[PATCH /api/invoices/pdf-permission] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update PDF permission request.' },
      { status: 500 }
    );
  }
}
