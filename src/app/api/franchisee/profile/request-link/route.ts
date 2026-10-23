import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { generateFranchiseeProfileToken } from '@/lib/franchisee-token';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  try {
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    const { email } = body || {};
    const cleanEmail = (email || '').toString().trim().toLowerCase();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return NextResponse.json(
        { success: false, message: 'A valid email address is required.' },
        { status: 400 }
      );
    }

    // Determine Base URL
    const hostHeader = request.headers.get('host') || '';
    const protocol = hostHeader.includes('localhost') ? 'http' : 'https';
    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      (hostHeader ? `${protocol}://${hostHeader}` : 'https://prospectplus.com.au');

    // Query active franchisee users matching this email
    const usersSnap = await db.collection('users').where('email', '==', cleanEmail).limit(1).get();

    if (!usersSnap.empty) {
      const userDoc = usersSnap.docs[0];
      const uData = userDoc.data() || {};

      if (!uData.disabled) {
        const roleStr = (uData.role || uData.activeRole || '').toString().toLowerCase();
        const assigned = Array.isArray(uData.assignedRoles)
          ? uData.assignedRoles.map((r: any) => String(r).toLowerCase())
          : [];
        const isFran = roleStr === 'franchisee' || assigned.includes('franchisee');

        if (isFran) {
          const userName =
            uData.displayName ||
            `${uData.firstName || ''} ${uData.lastName || ''}`.trim() ||
            uData.email;
          const franName =
            uData.franchisee ||
            (uData.linkedFranchisees && uData.linkedFranchisees[0]?.franchiseeName) ||
            'MailPlus Franchise';
          const franId =
            uData.franchiseeId ||
            uData.franchiseeInternalId ||
            (uData.linkedFranchisees && uData.linkedFranchisees[0]?.franchiseeId) ||
            '';

          const token = generateFranchiseeProfileToken({
            uid: userDoc.id,
            email: cleanEmail,
            franchiseeId: franId,
          });

          const updateLink = `${baseUrl}/franchisee/update-details?token=${encodeURIComponent(token)}`;

          const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Confirm Your Contact Details - MailPlus</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table width="600" border="0" cellspacing="0" cellpadding="0" align="center" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Header Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6;">
              <h2 style="margin: 0 0 16px; font-size: 22px; font-weight: 700; color: #095c7b;">
                Review & Confirm Your Contact Details
              </h2>
              <p style="margin: 0 0 16px; font-size: 15px; color: #4a5568;">
                Hello <strong>${userName}</strong> (${franName}),
              </p>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; line-height: 1.6;">
                You requested a secure link to confirm your contact details for your MailPlus franchise account. Please click the button below to verify your identity and update your mobile number and personal backup email.
              </p>

              <!-- CTA Button -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${updateLink}" target="_blank" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25);">
                      Review & Confirm Details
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
                    This link is personalized to your franchise profile and will remain valid for 14 days.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: bold; padding-top: 6px;">
                    &#9656;
                  </td>
                  <td style="font-size: 13px; color: #4a5568; line-height: 1.5; padding-top: 6px;">
                    You do not need to sign in with a password. A 6-digit SMS verification code will be sent to your mobile phone to verify ownership.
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
                <p style="margin: 4px 0 0 0; font-weight: 700; color: #2d3748;">MailPlus IT Support Team</p>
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
                If you did not request this link, please contact your State Franchise Manager or MailPlus IT.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
          `;

          await sendPhysicalEmail({
            to: cleanEmail,
            subject: 'Review & Confirm Your Contact Details - MailPlus',
            html: emailHtml,
            customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
          });
        }
      }
    }

    // Always return success to protect against user enumeration
    return NextResponse.json({
      success: true,
      message: 'If an active franchisee account is registered under this email, a verification link has been sent to your inbox.',
    });
  } catch (error: any) {
    console.error('[Request Link API Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error.' },
      { status: 500 }
    );
  }
}
