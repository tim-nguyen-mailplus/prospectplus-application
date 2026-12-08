import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

export interface CsFuelSurchargeItEmailParams {
  leadId: string;
  companyName: string;
  newFuelSurchargeRate: number;
  effectiveDate?: string;
  saveStrategy?: string;
  requestType?: 'cancellation' | 'change_of_service';
  confirmedByName?: string;
  confirmedByEmail?: string;
  notes?: string;
  baseUrl?: string;
}

function escapeHtml(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sends an email to MailPlus IT (mailplusit@mailplus.com.au), CC'ing the user who
 * confirmed the new fuel surcharge rate, with a direct link to the company profile in ProspectPlus.
 */
export async function sendCsFuelSurchargeItEmail(params: CsFuelSurchargeItEmailParams) {
  try {
    const {
      leadId,
      companyName,
      newFuelSurchargeRate,
      effectiveDate,
      saveStrategy,
      requestType,
      confirmedByName,
      confirmedByEmail,
      notes,
      baseUrl: rawBaseUrl,
    } = params;

    if (!leadId) {
      return { success: false, reason: 'leadId is required' };
    }

    const baseUrl = (rawBaseUrl || 'https://prospect.mailplus.com.au').replace(/\/$/, '');
    const companyProfileUrl = `${baseUrl}/companies/${encodeURIComponent(leadId)}`;
    const unsubscribeLink = `${baseUrl}/unsubscribe`;

    const to = 'mailplusit@mailplus.com.au';
    const cc = confirmedByEmail && confirmedByEmail.trim().toLowerCase() !== to
      ? confirmedByEmail.trim()
      : undefined;

    const rateDisplay = `${Number(newFuelSurchargeRate).toFixed(2).replace(/\.00$/, '')}%`;
    const safeCompany = escapeHtml(companyName || 'Customer');
    const safeConfirmedBy = escapeHtml(confirmedByName || confirmedByEmail || 'Customer Success');
    const safeConfirmedEmail = escapeHtml(confirmedByEmail || '');
    const safeEffectiveDate = escapeHtml(effectiveDate || 'Immediate');
    const isServiceChange = requestType === 'change_of_service';
    const safeStrategy = escapeHtml(
      saveStrategy || (isServiceChange ? 'Service Change Request' : 'Customer Saved')
    );
    const introBody = isServiceChange
      ? `<strong>${safeCompany}</strong> has had a Service Change Request processed with a new service fuel surcharge rate. The rate has been updated in ProspectPlus &amp; NetSuite; please confirm/verify the fuel surcharge rate on their company profile in ProspectPlus.`
      : `<strong>${safeCompany}</strong> has been saved during the CS Request process by agreeing on a new service fuel surcharge rate. The rate has been updated in ProspectPlus &amp; NetSuite; please confirm/verify the fuel surcharge rate on their company profile in ProspectPlus.`;
    const strategyRowLabel = isServiceChange ? 'Service Change' : 'Retention Strategy';
    const safeNotes = notes ? escapeHtml(notes).replace(/\n/g, '<br />') : '';

    const subject = `Action Required: Update Fuel Surcharge Rate (${rateDisplay}) – ${companyName || 'Customer'}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Update Fuel Surcharge Rate</title>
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
          <!-- Navy Blue Banner with MailPlus Logo -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img
                src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD"
                alt="MailPlus Logo"
                width="135"
                style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;"
              />
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td class="email-padding" style="padding: 32px 28px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <p style="margin: 0 0 12px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #095c7b;">
                CS Retention &bull; Fuel Surcharge Update
              </p>
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                Update Fuel Surcharge Rate in ProspectPlus
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.6;">
                Hi MailPlus IT Team,<br /><br />
                ${introBody}
              </p>

              <!-- Summary Card -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; width: 170px; vertical-align: top;">Company</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 700; color: #0f172a;">${safeCompany}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">New Fuel Surcharge Rate</td>
                        <td style="padding: 6px 0; font-size: 15px; font-weight: 700; color: #095c7b;">${escapeHtml(rateDisplay)}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Effective Date</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeEffectiveDate}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">${strategyRowLabel}</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeStrategy}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Confirmed By</td>
                        <td style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeConfirmedBy}${safeConfirmedEmail ? ` (${safeConfirmedEmail})` : ''}</td>
                      </tr>
                      ${safeNotes ? `
                      <tr>
                        <td style="padding: 6px 0; font-size: 13px; color: #64748b; vertical-align: top;">Notes</td>
                        <td style="padding: 6px 0; font-size: 13px; color: #334155; line-height: 1.5;">${safeNotes}</td>
                      </tr>` : ''}
                    </table>
                  </td>
                </tr>
              </table>

              <!-- CTA Button to Company Profile -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 12px;">
                <tr>
                  <td align="center" style="padding: 6px 0;">
                    <a
                      href="${companyProfileUrl}"
                      target="_blank"
                      style="display: inline-block; background-color: #095c7b; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 26px; border-radius: 8px; font-family: 'Inter', system-ui, -apple-system, sans-serif;"
                    >
                      Open Company Profile in ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 12px 0 0; font-size: 11px; color: #94a3b8; text-align: center; word-break: break-all;">
                Direct link: <a href="${companyProfileUrl}" style="color: #095c7b; text-decoration: underline;">${companyProfileUrl}</a>
              </p>
            </td>
          </tr>

          <!-- Standardized Legal & Brand Footer -->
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

    const customFrom = confirmedByEmail
      ? `${confirmedByName || 'Customer Success'} <${confirmedByEmail}>`
      : undefined;

    const sendRes = await sendPhysicalEmail({
      to,
      cc,
      customFrom,
      subject,
      html,
      leadId,
      skipTracking: true,
    });

    if (sendRes.success) {
      const nowIso = new Date().toISOString();
      const emailLogRecord = {
        subject,
        bodyHtml: html,
        sentAt: nowIso,
        sender: confirmedByEmail || 'system@mailplus.com.au',
        recipient: to,
        status: sendRes.simulated ? 'simulated' : 'sent',
      };
      const activityPayload = {
        type: 'Email',
        date: nowIso,
        notes: `Fuel surcharge update request (${rateDisplay}) emailed to ${to}${cc ? ` [CC: ${cc}]` : ''}.`,
        author: confirmedByName || 'Customer Success System',
      };

      const compRef = adminDb.collection('companies').doc(leadId);
      const leadRef = adminDb.collection('leads').doc(leadId);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

      await Promise.all([
        compSnap.exists ? compRef.collection('emails').add(emailLogRecord) : Promise.resolve(),
        compSnap.exists ? compRef.collection('activity').add(activityPayload) : Promise.resolve(),
        leadSnap.exists ? leadRef.collection('emails').add(emailLogRecord) : Promise.resolve(),
        leadSnap.exists ? leadRef.collection('activity').add(activityPayload) : Promise.resolve(),
      ]);
    }

    return {
      success: sendRes.success,
      simulated: sendRes.simulated,
      recipient: to,
      cc,
    };
  } catch (err: any) {
    console.error('[CS Fuel Surcharge IT Email Error]:', err);
    return { success: false, reason: err.message || 'Internal error dispatching IT email' };
  }
}
