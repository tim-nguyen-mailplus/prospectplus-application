import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { resolveCustomerPartnerChannel } from '@/lib/financial-reporting-helper';
import { resolveSpecialCustomerInfo } from '@/lib/special-customer-utils';

const IT_EMAIL = 'mailplusit@mailplus.com.au';

function escapeHtml(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function POST(req: NextRequest) {
  try {
    const authResult = await requireUser(req);
    if (authResult.errorResponse) return authResult.errorResponse;
    const { user } = authResult;

    const body = await req.json();
    const leadId = String(body.leadId || '').trim();
    const collectionName: 'companies' | 'leads' =
      body.collectionName === 'leads' ? 'leads' : 'companies';
    const notes = String(body.notes || '').trim();
    const requestedServices = String(body.requestedServices || '').trim();
    const contactName = String(body.contactName || '').trim();
    const contactEmail = String(body.contactEmail || '').trim();

    if (!leadId) {
      return NextResponse.json(
        { success: false, error: 'leadId is required.' },
        { status: 400 }
      );
    }

    if (!notes) {
      return NextResponse.json(
        { success: false, error: 'Please provide quote details or notes for MailPlus IT.' },
        { status: 400 }
      );
    }

    const compRef = adminDb.collection('companies').doc(leadId);
    const leadRef = adminDb.collection('leads').doc(leadId);
    const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

    const primarySnap =
      collectionName === 'companies'
        ? compSnap.exists
          ? compSnap
          : leadSnap
        : leadSnap.exists
          ? leadSnap
          : compSnap;

    if (!primarySnap.exists) {
      return NextResponse.json(
        { success: false, error: 'Company or lead record not found.' },
        { status: 404 }
      );
    }

    const record = primarySnap.data() || {};
    const companyName = String(record.companyName || record.name || 'Customer').trim();
    const partnerProgram = resolveCustomerPartnerChannel(record, {});
    const specialInfo = resolveSpecialCustomerInfo(record);
    const billingRole =
      record.specialBillingRole || specialInfo.role || 'Partner Account';
    const linkedCounterpartName = String(record.linkedSpecialAccountName || '').trim();
    const linkedCounterpartId = String(record.linkedSpecialAccountId || '').trim();

    const requestorName = String(
      user.userProfile?.displayName ||
      user.decodedToken?.name ||
      user.email ||
      'Account Manager'
    ).trim();
    const requestorEmail = String(user.email || '').trim();

    const origin =
      req.headers.get('origin') ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospect.mailplus.com.au';
    const baseUrl = origin.replace(/\/$/, '');
    const recordRoute = compSnap.exists ? 'companies' : 'leads';
    const profileUrl = `${baseUrl}/${recordRoute}/${encodeURIComponent(leadId)}`;
    const unsubscribeLink = `${baseUrl}/unsubscribe`;

    const subject = `Partner Quote Request (${partnerProgram}) – ${companyName}`;
    const cc =
      requestorEmail && requestorEmail.toLowerCase() !== IT_EMAIL
        ? requestorEmail
        : undefined;

    const safeCompany = escapeHtml(companyName);
    const safeProgram = escapeHtml(partnerProgram);
    const safeRole = escapeHtml(billingRole);
    const safeRequestor = escapeHtml(requestorName);
    const safeRequestorEmail = escapeHtml(requestorEmail);
    const safeServices = escapeHtml(requestedServices);
    const safeContactName = escapeHtml(contactName);
    const safeContactEmail = escapeHtml(contactEmail);
    const safeNotes = escapeHtml(notes).replace(/\n/g, '<br />');
    const safeCounterpart = escapeHtml(
      linkedCounterpartName
        ? `${linkedCounterpartName}${linkedCounterpartId ? ` (${linkedCounterpartId})` : ''}`
        : ''
    );

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; }
      .email-padding { padding: 20px 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td class="email-padding" style="padding: 28px 32px; color: #1e293b; font-size: 14px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #095c7b;">Partner Program Quote Request</h2>
              <p style="margin: 0 0 18px; color: #334155;">
                Hi MailPlus IT Team,<br /><br />
                <strong>${safeRequestor}</strong> has requested a quote for Partner Program account <strong>${safeCompany}</strong>. Because Partner Program accounts are managed by Head Office, Account Managers cannot send quotes directly.
              </p>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 16px 20px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td width="160" style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Company</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeCompany} (${escapeHtml(leadId)})</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Partner Program</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #095c7b;">${safeProgram}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Billing Role</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeRole}</td>
                      </tr>
                      ${safeCounterpart ? `
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Linked Account</td>
                        <td style="padding: 6px 0; font-size: 13px; color: #0f172a;">${safeCounterpart}</td>
                      </tr>` : ''}
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Requested By</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeRequestor}${safeRequestorEmail ? ` (${safeRequestorEmail})` : ''}</td>
                      </tr>
                      ${safeContactName || safeContactEmail ? `
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Customer Contact</td>
                        <td style="padding: 6px 0; font-size: 13px; color: #0f172a;">${safeContactName}${safeContactEmail ? ` &lt;${safeContactEmail}&gt;` : ''}</td>
                      </tr>` : ''}
                      ${safeServices ? `
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Services / Rates</td>
                        <td style="padding: 6px 0; font-size: 13px; color: #0f172a;">${safeServices}</td>
                      </tr>` : ''}
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Request Notes</td>
                        <td style="padding: 6px 0; font-size: 13px; color: #334155; line-height: 1.5;">${safeNotes}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 12px;">
                <tr>
                  <td align="center" style="padding: 6px 0;">
                    <a href="${profileUrl}" target="_blank" style="display: inline-block; background-color: #095c7b; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 26px; border-radius: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                      Open Profile in ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 12px 0 0; font-size: 11px; color: #94a3b8; text-align: center; word-break: break-all;">
                Direct link: <a href="${profileUrl}" style="color: #095c7b; text-decoration: underline;">${profileUrl}</a>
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
                <a href="${unsubscribeLink}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const sendRes = await sendPhysicalEmail({
      to: IT_EMAIL,
      cc,
      customFrom: requestorEmail
        ? `${requestorName} via ProspectPlus <mailplusit@mailplus.com.au>`
        : 'ProspectPlus System <mailplusit@mailplus.com.au>',
      subject,
      html,
      leadId,
      skipTracking: true,
    });

    if (!sendRes.success) {
      return NextResponse.json(
        { success: false, error: sendRes.error || 'Failed to send email to MailPlus IT.' },
        { status: 500 }
      );
    }

    const nowIso = new Date().toISOString();
    const activityPayload = {
      type: 'Email',
      date: nowIso,
      notes: `Partner Quote Request (${partnerProgram} - ${billingRole}) sent to MailPlus IT (${IT_EMAIL})${cc ? ` [CC: ${cc}]` : ''}. Services: ${requestedServices || 'N/A'}. Notes: ${notes}`,
      author: requestorName,
    };
    const emailLogRecord = {
      subject,
      bodyHtml: html,
      sentAt: nowIso,
      sender: requestorEmail || 'system@mailplus.com.au',
      recipient: IT_EMAIL,
      status: sendRes.simulated ? 'simulated' : 'sent',
    };

    await Promise.all([
      compSnap.exists ? compRef.collection('activity').add(activityPayload) : Promise.resolve(),
      compSnap.exists ? compRef.collection('emails').add(emailLogRecord) : Promise.resolve(),
      leadSnap.exists ? leadRef.collection('activity').add(activityPayload) : Promise.resolve(),
      leadSnap.exists ? leadRef.collection('emails').add(emailLogRecord) : Promise.resolve(),
    ]);

    return NextResponse.json({
      success: true,
      simulated: sendRes.simulated,
      recipient: IT_EMAIL,
      cc,
    });
  } catch (err: any) {
    console.error('[Request Partner Quote IT Error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to submit partner quote request.' },
      { status: 500 }
    );
  }
}
