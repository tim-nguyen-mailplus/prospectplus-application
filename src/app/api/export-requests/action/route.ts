import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import type { ExportApprovalScope, ExportRequest, UserProfile } from '@/lib/types';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSuperAdminProfile(userProfile?: Partial<UserProfile> | null, uid?: string): boolean {
  if (uid && SUPER_ADMIN_UIDS.includes(uid)) return true;
  if (!userProfile) return false;
  if (Boolean((userProfile as any).superAdmin) || Boolean((userProfile as any).isSuperAdmin)) {
    return true;
  }
  const activeRole = String(userProfile.activeRole || '').toLowerCase().trim();
  return ['superadmin', 'super admin', 'super_admin', 'super user'].includes(activeRole);
}

function isAdminOrSuperAdminProfile(userProfile?: Partial<UserProfile> | null, uid?: string): boolean {
  if (uid && SUPER_ADMIN_UIDS.includes(uid)) return true;
  if (!userProfile) return false;
  const roleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();
  if (
    ['admin', 'superadmin', 'super admin', 'super_admin', 'super user'].includes(roleLower)
  ) {
    return true;
  }
  const assigned = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];
  return assigned.some((r) =>
    ['admin', 'superadmin', 'super admin', 'super_admin', 'super user'].includes(r)
  );
}

async function processDecision(params: {
  requestId: string;
  action: 'approve' | 'reject';
  approvalScope?: ExportApprovalScope;
  allowPermanentUpgrade?: boolean;
  actorUid?: string;
  actorName?: string;
  rejectionReason?: string;
  baseUrl: string;
}) {
  const {
    requestId,
    action,
    approvalScope = 'one_time',
    allowPermanentUpgrade = false,
    actorUid,
    actorName,
    rejectionReason,
    baseUrl,
  } = params;
  const reqRef = db.collection('exportRequests').doc(requestId);
  const reqSnap = await reqRef.get();

  if (!reqSnap.exists) {
    return { ok: false, httpStatus: 404, error: 'Export request not found.' };
  }

  const reqData = reqSnap.data() as ExportRequest;
  const isUpgradeToPermanent = Boolean(
    allowPermanentUpgrade &&
      action === 'approve' &&
      approvalScope === 'permanent' &&
      (reqData.status === 'approved' || reqData.status === 'consumed') &&
      reqData.approvalScope !== 'permanent'
  );

  if (reqData.status !== 'pending' && !isUpgradeToPermanent) {
    return {
      ok: false,
      httpStatus: 409,
      error: `This export request has already been ${reqData.status}.`,
    };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

  if (action === 'approve') {
    const isPermanent = approvalScope === 'permanent';
    const requestUpdate: Record<string, any> = {
      status: 'approved',
      approvalScope,
      approvedAt: nowIso,
      updatedAt: nowIso,
      actionedByUid: actorUid || reqData.managerId,
      actionedByName: actorName || reqData.managerName,
    };
    if (!isPermanent) {
      requestUpdate.expiresAt = expiresAtIso;
    } else if (isUpgradeToPermanent) {
      requestUpdate.expiresAt = FieldValue.delete();
    }

    await reqRef.update(requestUpdate);

    if (isPermanent && reqData.requesterUid && reqData.domain) {
      await db
        .collection('users')
        .doc(reqData.requesterUid)
        .set(
          {
            grantedExportDomains: FieldValue.arrayUnion(reqData.domain),
            updatedAt: nowIso,
          },
          { merge: true }
        );
    }

    if (reqData.requesterEmail) {
      const targetUrl = `${baseUrl}${reqData.pagePath || '/'}`;
      const scopeSummary = isPermanent
        ? `This approval grants you <strong>ongoing export access</strong> for <strong>${escapeHtml(reqData.pageName)}</strong> and related reports in this area. You can export directly at any time without requesting approval.`
        : `This approval grants <strong>1 export download</strong> and is valid for 24 hours.`;
      const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8;">
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <tr>
    <td align="center">
      <table width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
        <tr>
          <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
            <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
          </td>
        </tr>
        <tr>
          <td style="padding: 32px 28px; color: #2d3748; line-height: 1.6;">
            <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b;">
              ${isPermanent ? 'Ongoing Export Access Granted' : 'Export Request Approved'}
            </h2>
            <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568;">
              Hi ${escapeHtml(reqData.requesterName)},<br /><br />
              <strong>${escapeHtml(actorName || reqData.managerName)}</strong> has approved your export request for <strong>${escapeHtml(reqData.pageName)}</strong> (${escapeHtml(reqData.exportType)}).
            </p>
            <p style="margin: 0 0 24px; font-size: 13px; color: #475569;">
              ${scopeSummary}
            </p>
            <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 20px;">
              <tr>
                <td align="center">
                  <a href="${targetUrl}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 8px;">
                    Open Page &amp; Download Export
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
            <p style="margin: 0 0 6px; font-size: 12px;"><strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
            <p style="margin: 0 0 15px; font-size: 12px;">Powered by MailPlus Australia</p>
            <p style="margin: 0; font-size: 11px; color: #a0aec0;">&copy; 2026 MailPlus. All rights reserved.</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
      await sendPhysicalEmail({
        to: reqData.requesterEmail,
        subject: isPermanent
          ? `Ongoing Export Access Granted: ${reqData.pageName}`
          : `Export Approved: ${reqData.pageName} (${reqData.exportType})`,
        html,
        trackingCategory: 'system',
        skipTracking: true,
      }).catch((err) => console.error('Failed to email requester approval:', err));
    }

    return { ok: true, status: 'approved', approvalScope, reqData };
  }

  await reqRef.update({
    status: 'rejected',
    updatedAt: nowIso,
    actionedByUid: actorUid || reqData.managerId,
    actionedByName: actorName || reqData.managerName,
    rejectionReason: String(rejectionReason || '').trim(),
  });

  if (reqData.requesterEmail) {
    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8;">
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <tr>
    <td align="center">
      <table width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
        <tr>
          <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
            <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
          </td>
        </tr>
        <tr>
          <td style="padding: 32px 28px; color: #2d3748; line-height: 1.6;">
            <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #b91c1c;">
              Export Request Declined
            </h2>
            <p style="margin: 0 0 16px; font-size: 14px; color: #4a5568;">
              Hi ${escapeHtml(reqData.requesterName)},<br /><br />
              <strong>${escapeHtml(actorName || reqData.managerName)}</strong> declined your export request for <strong>${escapeHtml(reqData.pageName)}</strong> (${escapeHtml(reqData.exportType)}).
            </p>
            ${rejectionReason ? `<p style="margin: 0; font-size: 13px; color: #475569;"><strong>Reason:</strong> ${escapeHtml(String(rejectionReason))}</p>` : ''}
          </td>
        </tr>
        <tr>
          <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
            <p style="margin: 0 0 6px; font-size: 12px;"><strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
            <p style="margin: 0 0 15px; font-size: 12px;">Powered by MailPlus Australia</p>
            <p style="margin: 0; font-size: 11px; color: #a0aec0;">&copy; 2026 MailPlus. All rights reserved.</p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
    await sendPhysicalEmail({
      to: reqData.requesterEmail,
      subject: `Export Request Declined: ${reqData.pageName} (${reqData.exportType})`,
      html,
      trackingCategory: 'system',
      skipTracking: true,
    }).catch((err) => console.error('Failed to email requester rejection:', err));
  }

  return { ok: true, status: 'rejected', reqData };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const action = (searchParams.get('action') || '').trim();
  const approvalScope: ExportApprovalScope =
    searchParams.get('scope') === 'permanent' ? 'permanent' : 'one_time';
  const requestId = (searchParams.get('requestId') || '').trim();
  const token = (searchParams.get('token') || '').trim();
  const origin =
    req.headers.get('origin') ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://prospectplus.com.au';
  const baseUrl = origin.replace(/\/$/, '');

  if (!requestId || !token || (action !== 'approve' && action !== 'reject')) {
    return NextResponse.redirect(`${baseUrl}/export-requests?actionError=Invalid+request+parameters`);
  }

  try {
    const reqSnap = await db.collection('exportRequests').doc(requestId).get();
    if (!reqSnap.exists) {
      return NextResponse.redirect(`${baseUrl}/export-requests?actionError=Export+request+not+found`);
    }
    const reqData = reqSnap.data() as ExportRequest;
    if (!reqData.approvalToken || reqData.approvalToken !== token) {
      return NextResponse.redirect(`${baseUrl}/export-requests?actionError=Invalid+or+expired+approval+token`);
    }

    const result = await processDecision({
      requestId,
      action,
      approvalScope,
      actorUid: reqData.managerId,
      actorName: reqData.managerName,
      baseUrl,
    });

    if (!result.ok) {
      return NextResponse.redirect(
        `${baseUrl}/export-requests?actionError=${encodeURIComponent(result.error || 'Action failed')}`
      );
    }

    return NextResponse.redirect(
      `${baseUrl}/export-requests?actionResult=${encodeURIComponent(result.status || action)}&scope=${encodeURIComponent(result.approvalScope || approvalScope)}&requestId=${encodeURIComponent(requestId)}`
    );
  } catch (error: any) {
    console.error('Error handling email export decision:', error);
    return NextResponse.redirect(
      `${baseUrl}/export-requests?actionError=${encodeURIComponent(error?.message || 'Server error')}`
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { requestId, action, actorUid, rejectionReason, approvalScope: rawScope } = body || {};
    const approvalScope: ExportApprovalScope =
      rawScope === 'permanent' ? 'permanent' : 'one_time';

    if (!requestId || !actorUid || (action !== 'approve' && action !== 'reject')) {
      return NextResponse.json(
        { success: false, error: 'requestId, actorUid, and valid action are required.' },
        { status: 400 }
      );
    }

    const [reqSnap, actorSnap] = await Promise.all([
      db.collection('exportRequests').doc(String(requestId)).get(),
      db.collection('users').doc(String(actorUid)).get(),
    ]);

    if (!reqSnap.exists) {
      return NextResponse.json({ success: false, error: 'Export request not found.' }, { status: 404 });
    }

    const reqData = reqSnap.data() as ExportRequest;
    const actorData = actorSnap.exists ? ({ uid: String(actorUid), ...actorSnap.data() } as Partial<UserProfile>) : null;
    const isSuperAdmin = isSuperAdminProfile(actorData, String(actorUid));
    const isAdmin = isAdminOrSuperAdminProfile(actorData, String(actorUid));

    if (reqData.managerId !== String(actorUid) && !isAdmin) {
      return NextResponse.json(
        { success: false, error: 'Only the assigned manager or an administrator can action this request.' },
        { status: 403 }
      );
    }

    const origin =
      req.headers.get('origin') ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospectplus.com.au';
    const baseUrl = origin.replace(/\/$/, '');
    const actorName = String(
      actorData?.displayName || actorData?.name || actorData?.email || reqData.managerName || 'Manager'
    ).trim();

    const result = await processDecision({
      requestId: String(requestId),
      action,
      approvalScope,
      allowPermanentUpgrade: isSuperAdmin,
      actorUid: String(actorUid),
      actorName,
      rejectionReason,
      baseUrl,
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.error }, { status: result.httpStatus || 400 });
    }

    return NextResponse.json({
      success: true,
      status: result.status,
      approvalScope: result.approvalScope,
    });
  } catch (error: any) {
    console.error('Error actioning export request:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to action export request.' },
      { status: 500 }
    );
  }
}
