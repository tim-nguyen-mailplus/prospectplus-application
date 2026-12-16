import { sendPhysicalEmail } from '@/lib/email-dispatcher';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    'https://prospectplus.com.au'
  ).replace(/\/$/, '');
}

function wrapMailPlusEmailHtml(bodyRowsHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          ${bodyRowsHtml}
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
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

export async function sendInvoicePdfDecisionEmail(params: {
  toEmail: string;
  requesterName: string;
  companyId: string;
  companyName: string;
  invoiceNumber: string;
  decision: 'approved_once' | 'approved_always' | 'rejected';
  reviewerName: string;
  reviewNote?: string | null;
}): Promise<{ success: boolean; simulated?: boolean; error?: string }> {
  const {
    toEmail,
    requesterName,
    companyId,
    companyName,
    invoiceNumber,
    decision,
    reviewerName,
    reviewNote,
  } = params;

  if (!toEmail) {
    return { success: false, error: 'Missing requester email.' };
  }

  const baseUrl = getBaseUrl();
  const targetUrl = `${baseUrl}/leads/${encodeURIComponent(companyId)}`;

  const isApproved = decision === 'approved_once' || decision === 'approved_always';
  const badgeBg = isApproved ? '#ecfdf5' : '#fef2f2';
  const badgeBorder = isApproved ? '#a7f3d0' : '#fecaca';
  const badgeColor = isApproved ? '#065f46' : '#991b1b';
  const badgeLabel =
    decision === 'approved_always'
      ? 'Approved (Always Allow)'
      : decision === 'approved_once'
      ? 'Approved (One-Off)'
      : 'Request Rejected';

  const heading = isApproved
    ? 'Invoice PDF Download Approved'
    : 'Invoice PDF Download Request Rejected';

  const summaryHtml =
    decision === 'approved_always'
      ? `<strong>${escapeHtml(reviewerName)}</strong> has granted you <strong>permanent (Always-Allow)</strong> access to download and print customer invoice PDFs. You can now download any invoice PDF without requesting approval again.`
      : decision === 'approved_once'
      ? `<strong>${escapeHtml(reviewerName)}</strong> has approved your <strong>one-off</strong> request to download or print invoice <strong>${escapeHtml(invoiceNumber)}</strong> for <strong>${escapeHtml(companyName)}</strong>.`
      : `<strong>${escapeHtml(reviewerName)}</strong> has declined your request to download invoice <strong>${escapeHtml(invoiceNumber)}</strong> for <strong>${escapeHtml(companyName)}</strong>.`;

  const noteRowHtml = reviewNote
    ? `<tr>
        <td style="padding: 12px 14px; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px; color: #334155;">
          <strong style="color: #0f172a;">Manager Note:</strong> ${escapeHtml(reviewNote)}
        </td>
      </tr>
      <tr><td style="height: 16px;"></td></tr>`
    : '';

  const bodyHtml = `
    <tr>
      <td style="padding: 32px 28px 24px;">
        <table width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td style="padding-bottom: 14px;">
              <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: ${badgeBg}; border: 1px solid ${badgeBorder}; color: ${badgeColor}; font-size: 12px; font-weight: 700;">
                ${badgeLabel}
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 12px;">
              <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #0f172a;">
                ${heading}
              </h2>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 18px; font-size: 14px; line-height: 1.6; color: #334155;">
              Hi ${escapeHtml(requesterName || 'there')},<br /><br />
              ${summaryHtml}
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 18px;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">
                    <strong style="color: #0f172a;">Customer:</strong> ${escapeHtml(companyName)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #475569;">
                    <strong style="color: #0f172a;">Invoice:</strong> ${escapeHtml(invoiceNumber)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${noteRowHtml}
          <tr>
            <td align="left" style="padding-top: 4px;">
              <a href="${targetUrl}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 8px;">
                ${isApproved ? 'Open Customer & Download PDF' : 'View Customer Record'}
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;

  const subjectPrefix = isApproved ? 'Approved' : 'Rejected';
  return sendPhysicalEmail({
    to: toEmail,
    subject: `${subjectPrefix}: Invoice PDF Download Request (${invoiceNumber})`,
    html: wrapMailPlusEmailHtml(bodyHtml),
    skipTracking: true,
    customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
  });
}

export async function sendInvoicePdfManagerAlertEmail(params: {
  toEmail: string;
  managerName: string;
  requesterName: string;
  requesterRole: string;
  companyName: string;
  invoiceNumber: string;
  reason?: string;
}): Promise<{ success: boolean; simulated?: boolean; error?: string }> {
  const {
    toEmail,
    managerName,
    requesterName,
    requesterRole,
    companyName,
    invoiceNumber,
    reason,
  } = params;

  if (!toEmail) {
    return { success: false, error: 'Missing manager email.' };
  }

  const approvalsUrl = `${getBaseUrl()}/approvals?tab=invoice-pdf`;

  const bodyHtml = `
    <tr>
      <td style="padding: 32px 28px 24px;">
        <table width="100%" border="0" cellspacing="0" cellpadding="0">
          <tr>
            <td style="padding-bottom: 14px;">
              <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: #fffbeb; border: 1px solid #fde68a; color: #92400e; font-size: 12px; font-weight: 700;">
                Action Required
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 12px;">
              <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #0f172a;">
                Invoice PDF Download Request
              </h2>
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 18px; font-size: 14px; line-height: 1.6; color: #334155;">
              Hi ${escapeHtml(managerName || 'Manager')},<br /><br />
              <strong>${escapeHtml(requesterName)}</strong> (${escapeHtml(requesterRole)}) has requested permission to download or print a customer invoice PDF.
            </td>
          </tr>
          <tr>
            <td style="padding-bottom: 20px;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">
                    <strong style="color: #0f172a;">Customer:</strong> ${escapeHtml(companyName)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #475569;${reason ? ' border-bottom: 1px solid #e2e8f0;' : ''}">
                    <strong style="color: #0f172a;">Invoice:</strong> ${escapeHtml(invoiceNumber)}
                  </td>
                </tr>
                ${
                  reason
                    ? `<tr>
                        <td style="padding: 12px 16px; font-size: 13px; color: #475569;">
                          <strong style="color: #0f172a;">Reason:</strong> ${escapeHtml(reason)}
                        </td>
                      </tr>`
                    : ''
                }
              </table>
            </td>
          </tr>
          <tr>
            <td align="left">
              <a href="${approvalsUrl}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 8px;">
                Review in Approvals Center
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;

  return sendPhysicalEmail({
    to: toEmail,
    subject: `Approval Needed: Invoice PDF Request from ${requesterName} (${invoiceNumber})`,
    html: wrapMailPlusEmailHtml(bodyHtml),
    skipTracking: true,
    customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
  });
}
