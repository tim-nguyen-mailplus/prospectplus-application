import { sendPhysicalEmail } from '@/lib/email-dispatcher';

export interface RtaStatusRequestEmailParams {
  companyId: string;
  companyName: string;
  nsId: string;
  accountNumber?: string;
  requestedAction: 'deactivate' | 'activate';
  reason: string;
  requestedByName: string;
  requestedByEmail?: string;
  baseUrl?: string;
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendRtaStatusRequestEmail(params: RtaStatusRequestEmailParams) {
  const {
    companyId,
    companyName,
    nsId,
    accountNumber,
    requestedAction,
    reason,
    requestedByName,
    requestedByEmail,
    baseUrl = 'https://prospectplus.com.au',
  } = params;

  const isDeactivate = requestedAction === 'deactivate';
  const actionTitle = isDeactivate
    ? 'RTA (ShipMate) Deactivation Request'
    : 'RTA (ShipMate) Reactivation Request';
  const actionBadgeBg = isDeactivate ? '#fef2f2' : '#ecfdf5';
  const actionBadgeBorder = isDeactivate ? '#fecaca' : '#a7f3d0';
  const actionBadgeText = isDeactivate ? '#b91c1c' : '#047857';
  const actionLabel = isDeactivate ? 'Deactivate Customer in RTA (ShipMate)' : 'Reactivate Customer in RTA (ShipMate)';

  const profileUrl = `${baseUrl.replace(/\/$/, '')}/companies/${encodeURIComponent(companyId)}`;
  const timestampAest = new Date().toLocaleString('en-AU', {
    timeZone: 'Australia/Sydney',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subject = `[RTA ${isDeactivate ? 'Deactivation' : 'Reactivation'} Request] ${companyName} (ns_id: ${nsId})`;

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center" style="padding: 0 12px;">
        <table role="presentation" align="center" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 28px 28px 24px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                ${escapeHtml(actionTitle)}
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #475569; line-height: 1.5;">
                A staff member has requested an RTA (ShipMate) customer status update from ProspectPlus.
              </p>

              <!-- Action Pill -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom: 20px;">
                <tr>
                  <td style="background-color: ${actionBadgeBg}; border: 1px solid ${actionBadgeBorder}; border-radius: 8px; padding: 12px 16px;">
                    <span style="font-size: 13px; font-weight: 700; color: ${actionBadgeText};">
                      Requested Action: ${escapeHtml(actionLabel)}
                    </span>
                  </td>
                </tr>
              </table>

              <!-- Details Table -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border: 1px solid #e2e8f0; border-radius: 8px; border-collapse: collapse; margin-bottom: 20px;">
                <tr>
                  <td width="160" style="padding: 10px 14px; font-size: 13px; font-weight: 600; color: #475569; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
                    Company Name
                  </td>
                  <td style="padding: 10px 14px; font-size: 13px; font-weight: 700; color: #0f172a; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(companyName)}
                  </td>
                </tr>
                <tr>
                  <td width="160" style="padding: 10px 14px; font-size: 13px; font-weight: 600; color: #475569; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
                    NetSuite ID (ns_id)
                  </td>
                  <td style="padding: 10px 14px; font-size: 13px; font-family: monospace; color: #0f172a; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(nsId)}
                  </td>
                </tr>
                ${
                  accountNumber
                    ? `<tr>
                  <td width="160" style="padding: 10px 14px; font-size: 13px; font-weight: 600; color: #475569; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
                    Account Number
                  </td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(accountNumber)}
                  </td>
                </tr>`
                    : ''
                }
                <tr>
                  <td width="160" style="padding: 10px 14px; font-size: 13px; font-weight: 600; color: #475569; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
                    Requested By
                  </td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(requestedByName)}${requestedByEmail ? ` (${escapeHtml(requestedByEmail)})` : ''}
                  </td>
                </tr>
                <tr>
                  <td width="160" style="padding: 10px 14px; font-size: 13px; font-weight: 600; color: #475569; background-color: #f8fafc;">
                    Requested At
                  </td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #0f172a;">
                    ${escapeHtml(timestampAest)} (AEST/AEDT)
                  </td>
                </tr>
              </table>

              <!-- Reason Box -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom: 24px;">
                <tr>
                  <td style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-left: 4px solid #095c7b; border-radius: 6px; padding: 14px 16px;">
                    <p style="margin: 0 0 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #095c7b;">
                      Reason for Request
                    </p>
                    <p style="margin: 0; font-size: 14px; color: #1e293b; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(reason)}</p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="center" style="border-radius: 8px; background-color: #095c7b;">
                    <a href="${escapeHtml(profileUrl)}" target="_blank" style="display: inline-block; padding: 11px 20px; font-size: 13px; font-weight: 700; color: #ffffff; text-decoration: none; border-radius: 8px;">
                      View Company Profile in ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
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
                Internal system notification generated by ProspectPlus.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  return await sendPhysicalEmail({
    to: 'mailplusit@mailplus.com.au',
    cc: requestedByEmail || undefined,
    subject,
    html,
    leadId: companyId,
    trackingCategory: 'system',
    skipTracking: true,
    customFrom: 'ProspectPlus System <mailplusit@mailplus.com.au>',
  });
}
