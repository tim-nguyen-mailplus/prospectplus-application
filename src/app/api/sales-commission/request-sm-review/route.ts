import { NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLE_SET = new Set([
  'admin',
  'superadmin',
  'super user',
  'sales manager',
  'finance manager',
  'finanace manager',
]);

function normalizeRole(role: unknown): string {
  return String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
}

function isAuthorized(profile: UserProfile | null): boolean {
  if (!profile) return false;
  if (Boolean((profile as any).isSuperAdmin) || Boolean((profile as any).superAdmin)) {
    return true;
  }
  const candidates = [
    profile.activeRole,
    profile.role,
    ...(Array.isArray(profile.assignedRoles) ? profile.assignedRoles : []),
  ];
  return candidates.some((r) => ALLOWED_ROLE_SET.has(normalizeRole(r)));
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatAud(value: number): string {
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value || 0);
}

interface ReviewEmailItem {
  companyId: string;
  companyName: string;
  signedUpAccountManager: string;
  serviceStartDate: string;
  mrr: number;
}

function buildSmReviewEmailHtml(params: {
  requesterName: string;
  note: string;
  items: ReviewEmailItem[];
  reviewUrl: string;
}): string {
  const { requesterName, note, items, reviewUrl } = params;
  const rowsHtml = items
    .slice(0, 25)
    .map(
      (item) => `
      <tr>
        <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">
          ${escapeHtml(item.companyName)}
        </td>
        <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
          ${escapeHtml(item.signedUpAccountManager || 'Unassigned')}
        </td>
        <td style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif; white-space: nowrap;">
          ${escapeHtml(item.serviceStartDate ? item.serviceStartDate.slice(0, 10) : '—')}
        </td>
        <td align="right" style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700; white-space: nowrap;">
          ${escapeHtml(formatAud(item.mrr))}
        </td>
      </tr>`
    )
    .join('');

  const overflowNote =
    items.length > 25
      ? `<p style="margin: 10px 0 0; font-size: 12px; color: #64748b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Showing 25 of ${items.length} accounts. View all accounts in ProspectPlus.</p>`
      : '';

  const noteBlock = note
    ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 16px 0; background-color: #f8fafc; border-left: 4px solid #095c7b; border-radius: 6px;">
        <tr>
          <td style="padding: 12px 16px; font-size: 13px; color: #334155; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
            <strong style="color: #095c7b;">Note from ${escapeHtml(requesterName)}:</strong><br />
            ${escapeHtml(note)}
          </td>
        </tr>
      </table>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sales Commission Review Requested</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 24px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #1e293b;">
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #0f172a; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Sales Commission Approval Requested
              </h2>
              <p style="margin: 0 0 16px; font-size: 14px; color: #475569; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong>${escapeHtml(requesterName)}</strong> has sent <strong>${items.length}</strong> ${items.length === 1 ? 'signup account' : 'signup accounts'} for Sales Manager review and commission confirmation.
              </p>
              ${noteBlock}
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 16px 0; border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse;">
                <thead>
                  <tr style="background-color: #f8fafc;">
                    <th align="left" style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Company</th>
                    <th align="left" style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Commission Owner</th>
                    <th align="left" style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Start Date</th>
                    <th align="right" style="padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">MRR</th>
                  </tr>
                </thead>
                <tbody>
                  ${rowsHtml}
                </tbody>
              </table>
              ${overflowNote}
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 24px 0 8px;">
                <tr>
                  <td align="center">
                    <a href="${escapeHtml(reviewUrl)}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      Review &amp; Approve in ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>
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
                &copy; 2026 MailPlus. All rights reserved. <br />
                Internal commission review notification from ProspectPlus.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function POST(request: Request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let profile: UserProfile | null = null;
  try {
    const db = getFirestore(adminApp);
    const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
    const userDoc = await db.collection('users').doc(decoded.uid).get();
    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 403 });
    }
    const activeRoleHeader = request.headers.get('X-Active-Role');
    const rawData = userDoc.data() as any;
    profile = {
      uid: decoded.uid,
      ...rawData,
      ...(activeRoleHeader ? { activeRole: activeRoleHeader } : {}),
    };
    if (!isAuthorized(profile)) {
      return NextResponse.json(
        { error: 'Access restricted to Admins, Superadmins, Sales Managers, and Finance Managers.' },
        { status: 403 }
      );
    }
  } catch (err) {
    console.warn('Token verification failed in /api/sales-commission/request-sm-review:', err);
    return NextResponse.json({ error: 'Invalid or expired session token' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const companyIds: string[] = Array.isArray(body?.companyIds)
      ? body.companyIds.map((id: any) => String(id || '').trim()).filter(Boolean)
      : body?.companyId
        ? [String(body.companyId).trim()].filter(Boolean)
        : [];
    const salesManagerUid =
      typeof body?.salesManagerUid === 'string' && body.salesManagerUid.trim() !== 'all'
        ? body.salesManagerUid.trim()
        : '';
    const note = typeof body?.note === 'string' ? body.note.trim() : '';

    if (companyIds.length === 0) {
      return NextResponse.json(
        { error: 'companyId or companyIds[] is required.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const usersSnap = await db
      .collection('users')
      .select('displayName', 'firstName', 'lastName', 'email', 'role', 'activeRole', 'assignedRoles', 'disabled')
      .get();

    const activeSalesManagers: Array<{ uid: string; name: string; email: string }> = [];
    for (const uDoc of usersSnap.docs) {
      const u = uDoc.data() as any;
      if (u.disabled === true) continue;
      const roles = [
        u.role,
        u.activeRole,
        ...(Array.isArray(u.assignedRoles) ? u.assignedRoles : []),
      ].map(normalizeRole);
      if (!roles.includes('sales manager')) continue;
      const name =
        String(u.displayName || '').trim() ||
        [u.firstName, u.lastName].filter(Boolean).join(' ').trim() ||
        String(u.email || '').trim() ||
        uDoc.id;
      activeSalesManagers.push({
        uid: uDoc.id,
        name,
        email: String(u.email || '').trim().toLowerCase(),
      });
    }

    const targets = salesManagerUid
      ? activeSalesManagers.filter((sm) => sm.uid === salesManagerUid)
      : activeSalesManagers;

    if (targets.length === 0) {
      return NextResponse.json(
        { error: 'No active Sales Manager found to receive this review request.' },
        { status: 404 }
      );
    }

    const requesterName =
      profile?.displayName ||
      [profile?.firstName, profile?.lastName].filter(Boolean).join(' ').trim() ||
      profile?.email ||
      profile?.uid ||
      'Unknown';
    const nowIso = new Date().toISOString();
    const targetNameLabel =
      targets.length === 1 ? targets[0].name : 'All Sales Managers';

    const updatePayload: Record<string, any> = {
      smReviewRequestedAt: nowIso,
      smReviewRequestedBy: requesterName,
      smReviewRequestedByUid: profile?.uid || null,
      smReviewRequestedNote: note || null,
      smReviewTargetUid: targets.length === 1 ? targets[0].uid : null,
      smReviewTargetName: targetNameLabel,
    };

    const writes: Promise<any>[] = [];
    const emailItems: ReviewEmailItem[] = [];

    for (const id of companyIds) {
      const compRef = db.collection('companies').doc(id);
      const leadRef = db.collection('leads').doc(id);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);
      if (!compSnap.exists && !leadSnap.exists) continue;

      if (compSnap.exists) writes.push(compRef.update(updatePayload));
      if (leadSnap.exists) writes.push(leadRef.update(updatePayload));

      const data = compSnap.data() || leadSnap.data() || {};
      emailItems.push({
        companyId: id,
        companyName: String(data.companyName || data.name || id).trim(),
        signedUpAccountManager: String(
          data.signedUpAccountManager || data.accountManagerAssigned || data.salesRepAssigned || 'Unassigned'
        ).trim(),
        serviceStartDate: String(data.serviceStartDate || data.startDate || '').trim(),
        mrr: Number(data.mrr ?? data.monthlyValue ?? 0) || 0,
      });
    }

    if (emailItems.length === 0) {
      return NextResponse.json({ error: 'No matching company records found.' }, { status: 404 });
    }

    await Promise.all(writes);

    const previewNames = emailItems
      .slice(0, 3)
      .map((i) => i.companyName)
      .join(', ');
    const overflowText = emailItems.length > 3 ? ` +${emailItems.length - 3} more` : '';
    const notifTitle = `Sales Commission Review Requested (${emailItems.length} ${emailItems.length === 1 ? 'account' : 'accounts'})`;
    const notifMessage = `${requesterName} requested SM approval for ${previewNames}${overflowText}.${note ? ` Note: "${note}"` : ''}`;

    await Promise.all(
      targets.map((sm) =>
        db
          .collection('users')
          .doc(sm.uid)
          .collection('notifications')
          .add({
            title: notifTitle,
            message: notifMessage,
            type: 'sales_commission_sm_review',
            createdAt: nowIso,
            isRead: false,
            link: '/sales-commission?smStatuses=review_requested',
          })
          .catch((err) => console.warn('Could not write SM review notification:', err))
      )
    );

    const recipientEmails = Array.from(
      new Set(targets.map((t) => t.email).filter((e) => e && e.includes('@')))
    );
    let emailSent = false;
    let emailError: string | undefined;

    if (recipientEmails.length > 0) {
      const origin =
        request.headers.get('origin') ||
        process.env.NEXT_PUBLIC_APP_URL ||
        'https://prospect.mailplus.com.au';
      const reviewUrl = `${origin.replace(/\/$/, '')}/sales-commission?smStatuses=review_requested`;
      const html = buildSmReviewEmailHtml({
        requesterName,
        note,
        items: emailItems,
        reviewUrl,
      });
      const emailRes = await sendPhysicalEmail({
        to: recipientEmails[0],
        cc: recipientEmails.slice(1).join(', ') || undefined,
        subject: notifTitle,
        html,
        skipTracking: true,
      });
      emailSent = Boolean(emailRes?.success);
      if (!emailSent) {
        emailError = emailRes?.error;
      }
    }

    return NextResponse.json({
      success: true,
      count: emailItems.length,
      notifiedCount: targets.length,
      targetName: targetNameLabel,
      emailSent,
      ...(emailError ? { emailError } : {}),
    });
  } catch (error) {
    console.error('Error in POST /api/sales-commission/request-sm-review:', error);
    return NextResponse.json(
      { error: 'Failed to send sales commission review request.' },
      { status: 500 }
    );
  }
}
