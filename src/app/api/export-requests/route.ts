import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import type { ExportRequest, UserProfile } from '@/lib/types';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const FALLBACK_SUPERADMIN_EMAIL = 'ankith.ravindran@mailplus.com.au';
const FALLBACK_SUPERADMIN_NAME = 'Ankith Ravindran';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
    roleLower === 'admin' ||
    roleLower === 'superadmin' ||
    roleLower === 'super admin' ||
    roleLower === 'super_admin' ||
    roleLower === 'super user'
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

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const uid = (searchParams.get('uid') || '').trim();
    const mode = (searchParams.get('mode') || 'mine').trim();
    const domain = (searchParams.get('domain') || '').trim();

    if (!uid) {
      return NextResponse.json({ success: false, error: 'uid is required.' }, { status: 400 });
    }

    const col = db.collection('exportRequests');
    let snapshot;

    if (mode === 'inbox') {
      const userSnap = await db.collection('users').doc(uid).get().catch(() => null);
      const userProfile = userSnap?.exists ? ({ uid, ...userSnap.data() } as Partial<UserProfile>) : null;
      const isAdmin = isAdminOrSuperAdminProfile(userProfile, uid);
      if (isAdmin) {
        snapshot = await col.orderBy('createdAt', 'desc').limit(200).get();
      } else {
        snapshot = await col.where('managerId', '==', uid).limit(200).get();
      }
    } else {
      snapshot = await col.where('requesterUid', '==', uid).limit(200).get();
    }

    const nowMs = Date.now();
    let requests: ExportRequest[] = snapshot.docs.map((docSnap) => {
      const data = docSnap.data() as ExportRequest;
      // Strip approvalToken from client payloads
      const { approvalToken: _token, ...safe } = data;
      // Mark visually expired if past expiresAt while approved
      if (safe.status === 'approved' && safe.expiresAt && new Date(safe.expiresAt).getTime() <= nowMs) {
        safe.status = 'expired';
      }
      return { ...safe, id: docSnap.id };
    });

    if (domain) {
      requests = requests.filter((r) => r.domain === domain);
    }

    requests.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    return NextResponse.json({ success: true, requests });
  } catch (error: any) {
    console.error('Error fetching export requests:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load export requests.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      requesterUid,
      domain,
      pageName,
      pagePath,
      exportType,
      filtersSummary = '',
      notes = '',
    } = body || {};

    if (!requesterUid || !domain || !pageName || !exportType) {
      return NextResponse.json(
        { success: false, error: 'Missing required export request fields.' },
        { status: 400 }
      );
    }

    const requesterSnap = await db.collection('users').doc(String(requesterUid)).get();
    if (!requesterSnap.exists) {
      return NextResponse.json({ success: false, error: 'User profile not found.' }, { status: 404 });
    }

    const requesterData = requesterSnap.data() as Partial<UserProfile>;
    let managerId = String(requesterData.managerId || '').trim();
    let managerEmail = '';
    let managerName = '';

    if (managerId) {
      const managerSnap = await db.collection('users').doc(managerId).get();
      if (managerSnap.exists) {
        const managerData = managerSnap.data() as Partial<UserProfile>;
        managerEmail = String(managerData.email || '').trim();
        managerName = String(
          managerData.displayName || managerData.name || requesterData.managerName || managerEmail || 'Manager'
        ).trim();
      }
    }

    if (!managerId || !managerEmail) {
      const fallbackSnap = await db
        .collection('users')
        .where('email', '==', FALLBACK_SUPERADMIN_EMAIL)
        .limit(1)
        .get()
        .catch(() => null);
      const fallbackDoc = fallbackSnap && !fallbackSnap.empty ? fallbackSnap.docs[0] : null;
      const fallbackData = fallbackDoc ? (fallbackDoc.data() as Partial<UserProfile>) : null;

      managerId = fallbackDoc?.id || SUPER_ADMIN_UIDS[0] || 'superadmin';
      managerEmail = FALLBACK_SUPERADMIN_EMAIL;
      managerName = String(
        fallbackData?.displayName || fallbackData?.name || FALLBACK_SUPERADMIN_NAME
      ).trim();
    }

    const requesterName = String(
      requesterData.displayName || requesterData.name || requesterData.email || 'Team Member'
    ).trim();
    const requesterEmail = String(requesterData.email || '').trim();
    const requesterRole = String(
      requesterData.activeRole || requesterData.defaultRole || requesterData.role || 'User'
    ).trim();

    const docRef = db.collection('exportRequests').doc();
    const requestId = docRef.id;
    const approvalToken = crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();

    const record: ExportRequest = {
      id: requestId,
      requesterUid: String(requesterUid),
      requesterName,
      requesterEmail,
      requesterRole,
      managerId,
      managerName,
      managerEmail,
      domain: String(domain),
      pageName: String(pageName),
      pagePath: String(pagePath || '/'),
      exportType: String(exportType),
      filtersSummary: String(filtersSummary || '').trim(),
      notes: String(notes || '').trim(),
      status: 'pending',
      approvalToken,
      createdAt: now,
      updatedAt: now,
    };

    await docRef.set(record);

    const origin =
      req.headers.get('origin') ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospectplus.com.au';
    const baseUrl = origin.replace(/\/$/, '');
    const approveOnceUrl = `${baseUrl}/api/export-requests/action?action=approve&scope=one_time&requestId=${encodeURIComponent(requestId)}&token=${encodeURIComponent(approvalToken)}`;
    const approvePermanentUrl = `${baseUrl}/api/export-requests/action?action=approve&scope=permanent&requestId=${encodeURIComponent(requestId)}&token=${encodeURIComponent(approvalToken)}`;
    const rejectUrl = `${baseUrl}/api/export-requests/action?action=reject&requestId=${encodeURIComponent(requestId)}&token=${encodeURIComponent(approvalToken)}`;
    const queueUrl = `${baseUrl}/export-requests`;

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
              Export Approval Requested
            </h2>
            <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568;">
              Hi ${escapeHtml(managerName)},<br /><br />
              <strong>${escapeHtml(requesterName)}</strong> (${escapeHtml(requesterRole)}) has requested a one-time data export and needs your approval.
            </p>
            <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafb; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px;">
              <tr>
                <td style="padding: 16px 18px; font-size: 13px; color: #334155;">
                  <p style="margin: 0 0 8px;"><strong>Page / Report:</strong> ${escapeHtml(String(pageName))}</p>
                  <p style="margin: 0 0 8px;"><strong>Export Type:</strong> ${escapeHtml(String(exportType))}</p>
                  <p style="margin: 0 0 8px;"><strong>Requester Email:</strong> ${escapeHtml(requesterEmail)}</p>
                  ${filtersSummary ? `<p style="margin: 0 0 8px;"><strong>Applied Filters:</strong> ${escapeHtml(String(filtersSummary))}</p>` : ''}
                  ${notes ? `<p style="margin: 0;"><strong>Notes:</strong> ${escapeHtml(String(notes))}</p>` : ''}
                </td>
              </tr>
            </table>
            <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 20px;">
              <tr>
                <td align="center" style="padding: 6px 0;">
                  <a href="${approveOnceUrl}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 20px; border-radius: 8px; margin: 4px;">
                    Approve Once (24h)
                  </a>
                  <a href="${approvePermanentUrl}" style="display: inline-block; background-color: #047857; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 20px; border-radius: 8px; margin: 4px;">
                    Grant Ongoing Access
                  </a>
                  <a href="${rejectUrl}" style="display: inline-block; background-color: #ffffff; color: #dc2626; border: 1px solid #fca5a5; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 18px; border-radius: 8px; margin: 4px;">
                    Decline Request
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin: 0; font-size: 12px; color: #64748b; text-align: center;">
              <strong>Approve Once</strong> grants <strong>${escapeHtml(requesterName)}</strong> a single-use export valid for 24 hours.
              <strong>Grant Ongoing Access</strong> allows them to export reports in this area without needing future approvals.
              You can also manage all requests in the <a href="${queueUrl}" style="color: #095c7b; text-decoration: underline;">Export Requests Inbox</a>.
            </p>
          </td>
        </tr>
        <tr>
          <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
            <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
            </p>
            <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              Powered by MailPlus Australia
            </p>
            <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              &copy; 2026 MailPlus. All rights reserved.
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

    await sendPhysicalEmail({
      to: managerEmail,
      subject: `Export Approval Request: ${pageName} — ${exportType} (${requesterName})`,
      html,
      trackingCategory: 'system',
      skipTracking: true,
    });

    return NextResponse.json({
      success: true,
      requestId,
      managerName,
      managerEmail,
    });
  } catch (error: any) {
    console.error('Error creating export request:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to submit export request.' },
      { status: 500 }
    );
  }
}
