import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { generateFranchiseeProfileToken } from '@/lib/franchisee-token';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

const db = getFirestore(adminApp);

export async function GET(request: Request) {
  const authResult = await requireAdminOrSuperAdmin(request);
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const usersSnap = await db.collection('users').get();
    let totalFranchisees = 0;
    let withMobile = 0;
    let missingMobile = 0;
    const sampleRecipients: Array<{ name: string; email: string; franchiseeName: string }> = [];

    usersSnap.forEach((docSnap) => {
      const u = docSnap.data() || {};
      if (u.disabled) return;

      const roleStr = (u.role || u.activeRole || '').toString().toLowerCase();
      const assigned = Array.isArray(u.assignedRoles)
        ? u.assignedRoles.map((r: any) => String(r).toLowerCase())
        : [];
      const isFran = roleStr === 'franchisee' || assigned.includes('franchisee');

      if (!isFran) return;

      totalFranchisees++;
      const mob = (u.mobileNumber || u.phoneNumber || '').toString().trim();
      if (mob) {
        withMobile++;
      } else {
        missingMobile++;
      }

      if (sampleRecipients.length < 5 && u.email) {
        sampleRecipients.push({
          name: u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
          email: u.email.trim(),
          franchiseeName: u.franchisee || 'MailPlus Franchise',
        });
      }
    });

    return NextResponse.json({
      success: true,
      stats: {
        totalFranchisees,
        withMobile,
        missingMobile,
      },
      sampleRecipients,
    });
  } catch (error: any) {
    console.error('[Franchisee Stats GET Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch franchisee stats' },
      { status: 500 }
    );
  }
}

function wrapFranchiseeEmailBody(innerContent: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>MailPlus Notification</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="container" align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6; font-size: 14px;">
              ${innerContent}
            </td>
          </tr>

          <!-- Standard Brand Footer -->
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
                If you have questions regarding this notice, please contact your State Franchise Manager or MailPlus IT.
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
  const authResult = await requireAdminOrSuperAdmin(request);
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    let body: any = {};
    try {
      body = await request.json();
    } catch {}

    const { targetUid, all = true, subject: customSubject, html: customHtml, templateName } = body || {};

    // Determine Base URL
    const hostHeader = request.headers.get('host') || '';
    const protocol = hostHeader.includes('localhost') ? 'http' : 'https';
    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      (hostHeader ? `${protocol}://${hostHeader}` : 'https://prospectplus.com.au');

    // Fetch target franchisee users
    const usersSnap = await db.collection('users').get();
    const franchiseeUsers: Array<{
      uid: string;
      email: string;
      name: string;
      mobile?: string;
      franchiseeId?: string;
      franchiseeName?: string;
    }> = [];

    usersSnap.forEach((docSnap) => {
      const u = docSnap.data() || {};
      if (u.disabled) return;

      const roleStr = (u.role || u.activeRole || '').toString().toLowerCase();
      const assigned = Array.isArray(u.assignedRoles)
        ? u.assignedRoles.map((r: any) => String(r).toLowerCase())
        : [];
      const isFran = roleStr === 'franchisee' || assigned.includes('franchisee');

      if (!isFran) return;

      if (targetUid && docSnap.id !== targetUid) return;

      if (u.email) {
        franchiseeUsers.push({
          uid: docSnap.id,
          email: u.email.trim(),
          name: u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
          mobile: (u.mobileNumber || u.phoneNumber || '').toString().trim(),
          franchiseeId: u.franchiseeId || u.franchiseeInternalId || '',
          franchiseeName: u.franchisee || 'MailPlus Franchise',
        });
      }
    });

    if (franchiseeUsers.length === 0) {
      return NextResponse.json(
        { success: false, message: 'No matching active franchisee users found.' },
        { status: 404 }
      );
    }

    let sentCount = 0;
    let failedCount = 0;

    // Ensure campaign container exists so it appears in Real-Time Analytics
    try {
      const campRef = db.collection('marketing_campaigns').doc('franchisee-contact-verification');
      await campRef.set({
        name: 'Franchisee 2FA & Contact Verification',
        subjectLine: 'Action Required: Confirm Your Contact & 2FA Details | MailPlus',
        targetAudience: 'franchisees',
        status: 'active',
        updatedAt: new Date().toISOString()
      }, { merge: true });
    } catch (e) {
      console.warn('[Broadcast Update Link] Could not ensure campaign doc:', e);
    }

    for (const fUser of franchiseeUsers) {
      try {
        const token = generateFranchiseeProfileToken({
          uid: fUser.uid,
          email: fUser.email,
          franchiseeId: fUser.franchiseeId,
        });

        const updateLink = `${baseUrl}/franchisee/update-details?token=${encodeURIComponent(token)}`;

        let emailHtml = '';

        if (customHtml && typeof customHtml === 'string' && customHtml.trim().length > 0) {
          // Replace dynamic placeholders in custom template
          let processedHtml = customHtml
            .replace(/\{\{\s*(?:franchisee_contact_update_link|Franchisee\.ContactUpdateLink|contact_update_link|contact_update_url|update_link)\s*\}\}/gi, updateLink)
            .replace(/\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi, fUser.franchiseeName || 'MailPlus Franchise')
            .replace(/\{\{\s*(?:Franchisee\.MainContact|Contact\.Name|first_name|name)\s*\}\}/gi, fUser.name)
            .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, fUser.email)
            .replace(/\{\{\s*Franchisee\.Mobile\s*\}\}/gi, fUser.mobile || '')
            .replace(/\{\{\s*unsubscribe_link\s*\}\}/gi, `${baseUrl}/unsubscribe?email=${encodeURIComponent(fUser.email)}`);

          const isAlreadyWrapped =
            processedHtml.trim().toLowerCase().startsWith('<!doctype') ||
            processedHtml.trim().toLowerCase().startsWith('<html');

          emailHtml = isAlreadyWrapped ? processedHtml : wrapFranchiseeEmailBody(processedHtml);
        } else {
          // Default built-in branded email layout conforming strictly to .agents/AGENTS.md
          emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Confirm Your MailPlus Contact & Two-Factor Authentication Details</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="container" align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6;">
              <h2 style="margin: 0 0 16px; font-size: 22px; font-weight: 700; color: #095c7b;">
                Confirm Your Contact & Two-Factor Authentication Details
              </h2>
              <p style="margin: 0 0 16px; font-size: 15px; color: #4a5568;">
                Hello <strong>${fUser.name}</strong>,
              </p>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; line-height: 1.6;">
                As part of our commitment to platform security and safeguarding your franchise business in <strong>Prospect+</strong>, Two-Factor Authentication (2FA) is being introduced for all franchisee logins.
              </p>
              <p style="margin: 0 0 24px; font-size: 14px; color: #4a5568; line-height: 1.6;">
                Please click the button below to confirm or update your <strong>registered mobile number</strong> (used for SMS verification codes) and your <strong>personal backup email</strong>:
              </p>

              <!-- CTA Button -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${updateLink}" target="_blank" data-btn-label="Review & Confirm Your Details" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25);">
                      Review & Confirm Your Details
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Outlook-Safe Instruction Grid -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0 24px; background-color: #f8fafc; border-radius: 8px; padding: 16px; border: 1px solid #e2e8f0;">
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold;">
                    &#9656;
                  </td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5;">
                    Your link is prefilled with your active account details for <strong>${fUser.franchiseeName}</strong>.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px;">
                    &#9656;
                  </td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px;">
                    When signing in, you will be able to choose between <strong>SMS codes</strong> or <strong>Google Authenticator</strong>.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 8px;">
                    &#9656;
                  </td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 8px;">
                    This link is unique to your login account and will remain active for 14 days.
                  </td>
                </tr>
              </table>

              <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin: 0 0 24px;">
                <p style="margin: 0 0 6px; font-size: 11px; font-weight: 700; color: #718096; text-transform: uppercase; letter-spacing: 0.05em;">
                  Direct Link
                </p>
                <p style="margin: 0; font-size: 11px; color: #095c7b; word-break: break-all; font-family: monospace; line-height: 1.4;">
                  <a href="${updateLink}" style="color: #095c7b; text-decoration: underline;">${updateLink}</a>
                </p>
              </div>

              <div style="border-top: 1px solid #edf2f7; padding-top: 20px; margin-top: 24px; font-size: 13px; color: #718096;">
                <p style="margin: 0;">Kind regards,</p>
                <p style="margin: 4px 0 0 0; font-weight: 700; color: #2d3748;">MailPlus National Operations & IT</p>
                <p style="margin: 2px 0 0 0; color: #718096;">mailplusit@mailplus.com.au</p>
              </div>
            </td>
          </tr>

          <!-- Standard Brand Footer -->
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
                If you have questions regarding this notice, please contact your State Franchise Manager or MailPlus IT.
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

        let emailSubject = customSubject || 'Action Required: Confirm Your Contact & 2FA Details | MailPlus';
        emailSubject = emailSubject
          .replace(/\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi, fUser.franchiseeName || 'MailPlus Franchise')
          .replace(/\{\{\s*(?:Franchisee\.MainContact|Contact\.Name|first_name|name)\s*\}\}/gi, fUser.name)
          .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, fUser.email);

        await sendPhysicalEmail({
          to: fUser.email,
          subject: emailSubject,
          html: emailHtml,
          customFrom: 'MailPlus Support <mailplusit@mailplus.com.au>',
          campaignId: 'franchisee-contact-verification',
          campaignName: 'Franchisee 2FA & Contact Verification',
          leadId: fUser.uid || undefined,
          trackingCategory: 'system'
        });

        sentCount++;
      } catch (sendErr) {
        console.error(`[Broadcast Update Link Error for ${fUser.email}]:`, sendErr);
        failedCount++;
      }
    }

    return NextResponse.json({
      success: true,
      message: `Successfully dispatched contact update links to ${sentCount} franchisee user${sentCount === 1 ? '' : 's'}.${failedCount > 0 ? ` (${failedCount} failed)` : ''}`,
      totalTargeted: franchiseeUsers.length,
      sentCount,
      failedCount,
    });
  } catch (error: any) {
    console.error('[Send Contact Update Links Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
