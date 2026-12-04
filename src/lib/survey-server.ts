import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser, resolveImpersonatedUid, AuthUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { SurveyTargetAudience } from '@/lib/survey-types';

const surveyServerDb = getFirestore(adminApp);

const ALLOWED_MARKETING_ROLES = new Set([
  'admin',
  'superadmin',
  'super user',
  'marketing manager',
  'marketing specialist',
  'dashback',
]);

export function canManageSurveys(user: AuthUser): boolean {
  if (SUPER_ADMIN_UIDS.includes(user.uid)) return true;
  if (user.uid === 'ncyhwLtOG1W7TZ43PkYCcObeCAf2') return true;
  const candidates = [
    user.activeRole,
    user.role,
    ...(Array.isArray(user.assignedRoles) ? user.assignedRoles : []),
  ];
  return candidates.some((r) => {
    const norm = String(r || '').toLowerCase().replace(/_/g, ' ').trim();
    return ALLOWED_MARKETING_ROLES.has(norm);
  });
}

export async function requireSurveyManager(
  request: NextRequest
): Promise<AuthUser | NextResponse> {
  const authResult = await requireUser(request);
  if (authResult instanceof NextResponse) {
    return authResult;
  }
  if (!authResult.user) {
    return NextResponse.json(
      { success: false, message: 'Authentication required.' },
      { status: 401 }
    );
  }
  if (!canManageSurveys(authResult.user)) {
    return NextResponse.json(
      { success: false, message: 'Only Marketing Managers, Marketing Specialists, and Admins can manage surveys.' },
      { status: 403 }
    );
  }
  return authResult.user;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildSurveyInvitationEmailHtml(params: {
  recipientName: string;
  companyName?: string;
  surveyTitle: string;
  surveyDescription?: string;
  introMessage: string;
  ctaLabel: string;
  surveyUrl: string;
  unsubscribeUrl: string;
  trackingPixelUrl?: string;
}): string {
  const {
    recipientName,
    companyName,
    surveyTitle,
    surveyDescription,
    introMessage,
    ctaLabel,
    surveyUrl,
    unsubscribeUrl,
    trackingPixelUrl,
  } = params;

  const firstName = (recipientName || '').trim().split(/\s+/)[0] || 'there';
  const renderedIntro = escapeHtml(introMessage)
    .replace(/\{\{first_name\}\}/gi, escapeHtml(firstName))
    .replace(/\{\{name\}\}/gi, escapeHtml(recipientName || 'there'))
    .replace(/\{\{company_name\}\}/gi, escapeHtml(companyName || 'your business'))
    .replace(/\n/g, '<br />');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(surveyTitle)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6; font-size: 15px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 12px; font-size: 22px; font-weight: 700; color: #1A3D33; line-height: 1.3;">
                ${escapeHtml(surveyTitle)}
              </h2>
              ${
                surveyDescription
                  ? `<p style="margin: 0 0 20px; font-size: 14px; color: #64748b;">${escapeHtml(surveyDescription)}</p>`
                  : ''
              }
              <p style="margin: 0 0 24px; font-size: 15px; color: #2d3748;">
                ${renderedIntro}
              </p>
              <table border="0" cellspacing="0" cellpadding="0" style="margin: 28px 0;">
                <tr>
                  <td align="center" style="border-radius: 8px; background-color: #095c7b;">
                    <a href="${escapeHtml(surveyUrl)}" target="_blank" style="display: inline-block; padding: 14px 28px; font-size: 15px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      ${escapeHtml(ctaLabel || 'Take the Survey')}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 20px 0 0; font-size: 12px; color: #718096;">
                If the button above doesn&rsquo;t work, copy and paste this link into your browser:<br />
                <a href="${escapeHtml(surveyUrl)}" style="color: #095c7b; word-break: break-all;">${escapeHtml(surveyUrl)}</a>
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
                &copy; 2026 MailPlus. All rights reserved. <br />
                If you no longer wish to receive marketing communications, you can&nbsp;
                <a href="${escapeHtml(unsubscribeUrl)}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
  ${trackingPixelUrl ? `<img src="${escapeHtml(trackingPixelUrl)}" alt="" width="1" height="1" style="display:block;width:1px;height:1px;border:0;" />` : ''}
</body>
</html>`;
}

export function normalizeAccountStatusForSurvey(d: Record<string, any>, isCompanyDoc = false): string {
  const raw = String(d?.customerStatus || d?.status || d?.netsuiteLeadStatus || '').trim();
  const lower = raw.toLowerCase();
  if (
    lower === 'won' ||
    lower === 'signed' ||
    lower === 'signed customer' ||
    lower === 'customer' ||
    lower === 'cancellation requested' ||
    lower === 'service change requested' ||
    lower === 'cancellation pending' ||
    lower.startsWith('customer-signed') ||
    lower.startsWith('customer - signed')
  ) {
    return 'Signed';
  }
  if (
    lower === 'lost customer' ||
    lower === 'cancelled' ||
    lower.startsWith('customer-lost') ||
    lower.startsWith('customer - lost') ||
    lower.startsWith('customer-cancelled')
  ) {
    return 'Lost Customer';
  }
  if (isCompanyDoc && !raw) {
    return 'Signed';
  }
  return raw;
}

export function extractPrimaryRecipientEmail(
  docData: Record<string, any>,
  audience: 'customers' | 'leads' | 'franchisees'
): { email: string; name: string; companyName?: string } | null {
  if (audience === 'franchisees') {
    const email = String(docData?.email || docData?.contactEmail || '').trim().toLowerCase();
    if (!email || !email.includes('@')) return null;
    const name = String(docData?.mainContact || docData?.name || 'Franchisee').trim();
    const companyName = String(docData?.name || 'MailPlus Franchise').trim();
    return { email, name, companyName };
  }

  // Leads or companies: check contacts array first, then top-level fields
  const contacts = Array.isArray(docData?.contacts) ? docData.contacts : [];
  const primaryContact =
    contacts.find((c: any) => c?.email && String(c.email).includes('@') && c?.isPrimary) ||
    contacts.find((c: any) => c?.email && String(c.email).includes('@'));

  const email = String(
    primaryContact?.email ||
      docData?.customerEmail ||
      docData?.email ||
      docData?.contactEmail ||
      ''
  )
    .trim()
    .toLowerCase();

  if (!email || !email.includes('@')) return null;

  const contactName = String(
    primaryContact?.name ||
      `${primaryContact?.firstName || ''} ${primaryContact?.lastName || ''}`.trim() ||
      docData?.contactName ||
      docData?.customerName ||
      docData?.companyName ||
      docData?.company ||
      docData?.name ||
      'Valued Contact'
  ).trim();

  const companyName = String(
    docData?.companyName || docData?.company || docData?.name || docData?.customerName || ''
  ).trim();

  return { email, name: contactName, companyName: companyName || undefined };
}

export function extractPrimaryRecipientPhone(
  docData: Record<string, any>,
  audience: 'customers' | 'leads' | 'franchisees'
): string | undefined {
  if (audience === 'franchisees') {
    const p = String(docData?.mobile || docData?.phone || docData?.mobileNumber || '').trim();
    return p || undefined;
  }
  const contacts = Array.isArray(docData?.contacts) ? docData.contacts : [];
  const primaryContact =
    contacts.find((c: any) => (c?.mobile || c?.phone) && c?.isPrimary) ||
    contacts.find((c: any) => c?.mobile || c?.phone);
  const p = String(
    primaryContact?.mobile ||
      primaryContact?.phone ||
      docData?.mobile ||
      docData?.phone ||
      docData?.customerPhone ||
      ''
  ).trim();
  return p || undefined;
}

export function buildDetractorAlertEmailHtml(params: {
  surveyTitle: string;
  recipientName: string;
  recipientEmail?: string;
  companyName?: string;
  franchiseeName?: string;
  alerts: string[];
  adminUrl: string;
}): string {
  const { surveyTitle, recipientName, recipientEmail, companyName, franchiseeName, alerts, adminUrl } = params;
  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:20px;background-color:#f4f7f8;font-family:'Inter',system-ui,sans-serif;">
  <table align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;">
    <tr>
      <td style="background:#b91c1c;color:#ffffff;padding:20px 24px;font-size:18px;font-weight:700;">
        Low Score / Detractor Alert — ${escapeHtml(surveyTitle)}
      </td>
    </tr>
    <tr>
      <td style="padding:24px;color:#1e293b;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px;">A respondent submitted a low rating or detractor score:</p>
        <p style="margin:0 0 6px;"><strong>Respondent:</strong> ${escapeHtml(recipientName)} ${recipientEmail ? `(${escapeHtml(recipientEmail)})` : ''}</p>
        ${companyName ? `<p style="margin:0 0 6px;"><strong>Company:</strong> ${escapeHtml(companyName)}</p>` : ''}
        ${franchiseeName ? `<p style="margin:0 0 12px;"><strong>Franchisee:</strong> ${escapeHtml(franchiseeName)}</p>` : ''}
        <ul style="margin:12px 0;padding-left:20px;color:#991b1b;">
          ${alerts.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
        </ul>
        <p style="margin:20px 0 0;">
          <a href="${escapeHtml(adminUrl)}" style="display:inline-block;padding:10px 20px;background:#095c7b;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">View Survey Results</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function resolveSurveyBaseUrl(requestUrl: string): string {
  const urlObj = new URL(requestUrl);
  let baseUrl = `${urlObj.protocol}//${urlObj.host}`;
  if (baseUrl.includes('0.0.0.0') || baseUrl.includes('127.0.0.1')) {
    baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
  }
  return baseUrl.replace(/\/+$/, '');
}

export function mapAudienceToRecipientType(
  audience: SurveyTargetAudience
): 'customer' | 'lead' | 'franchisee' {
  if (audience === 'customers') return 'customer';
  if (audience === 'franchisees') return 'franchisee';
  return 'lead';
}

export interface SurveyAuthenticatedUser {
  uid: string;
  email?: string;
  name: string;
  role: string;
  franchiseeId?: string;
  franchiseeName?: string;
}

/**
 * Verifies a Bearer ID token if present on a survey request, resolving the
 * user's profile and linked franchisee metadata without rejecting unauthenticated callers.
 */
export async function resolveOptionalSurveyAuthUser(
  request: NextRequest
): Promise<SurveyAuthenticatedUser | null> {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const effectiveUid = await resolveImpersonatedUid(request, decoded.uid);
    const userDoc = await surveyServerDb.collection('users').doc(effectiveUid).get();
    const userData = userDoc.exists ? userDoc.data() || {} : {};

    const name =
      String(
        userData.displayName ||
          `${userData.firstName || ''} ${userData.lastName || ''}`.trim() ||
          decoded.name ||
          userData.email ||
          decoded.email ||
          'Franchisee User'
      ).trim();

    const email = String(userData.email || decoded.email || '')
      .trim()
      .toLowerCase() || undefined;

    const franchiseeId =
      String(
        userData.franchiseeId ||
          (Array.isArray(userData.linkedFranchisees) ? userData.linkedFranchisees[0] : '') ||
          ''
      ).trim() || undefined;

    let franchiseeName = String(userData.franchiseeName || '').trim() || undefined;
    if (franchiseeId && !franchiseeName) {
      const franDoc = await surveyServerDb.collection('franchisees').doc(franchiseeId).get();
      if (franDoc.exists) {
        const franData = franDoc.data() || {};
        franchiseeName = String(franData.name || '').trim() || undefined;
      }
    }

    return {
      uid: effectiveUid,
      email,
      name,
      role: String(userData.activeRole || userData.role || 'Franchisee'),
      franchiseeId,
      franchiseeName,
    };
  } catch {
    return null;
  }
}

/**
 * Attempts to match a public survey respondent's email against signed customers
 * (`companies`) or prospects (`leads`) so public submissions still link to CRM records.
 */
export async function matchCustomerOrLeadByEmail(email: string): Promise<{
  recipientType: 'customer' | 'lead';
  entityId: string;
  companyName?: string;
  franchiseeName?: string;
  contactName?: string;
} | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) return null;

  const emailFields = ['customerEmail', 'email', 'contactEmail'];
  for (const field of emailFields) {
    const compSnap = await surveyServerDb
      .collection('companies')
      .where(field, '==', normalized)
      .limit(1)
      .get();
    if (!compSnap.empty) {
      const doc = compSnap.docs[0];
      const data = doc.data() || {};
      return {
        recipientType: 'customer',
        entityId: doc.id,
        companyName: String(data.companyName || data.company || data.name || '').trim() || undefined,
        franchiseeName: String(data.franchiseeName || data.franchisee || '').trim() || undefined,
        contactName: String(data.contactName || data.customerName || '').trim() || undefined,
      };
    }
  }

  for (const field of emailFields) {
    const leadSnap = await surveyServerDb
      .collection('leads')
      .where(field, '==', normalized)
      .limit(1)
      .get();
    if (!leadSnap.empty) {
      const doc = leadSnap.docs[0];
      const data = doc.data() || {};
      return {
        recipientType: 'lead',
        entityId: doc.id,
        companyName: String(data.companyName || data.company || data.name || '').trim() || undefined,
        franchiseeName: String(data.franchiseeName || data.franchisee || '').trim() || undefined,
        contactName: String(data.contactName || data.customerName || '').trim() || undefined,
      };
    }
  }

  return null;
}
