import { sendPhysicalEmail } from '@/lib/email-dispatcher';

const IT_EMAIL = 'mailplusit@mailplus.com.au';

export interface CompanyIdentityChangeAttachment {
  id?: string;
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt?: string;
  uploadedBy?: string;
}

export interface CompanyIdentityChangeEmailParams {
  requestId: string;
  companyId: string;
  entityId?: string;
  internalId?: string;
  franchiseeName?: string;
  currentCompanyName: string;
  requestedCompanyName?: string;
  currentAbn?: string;
  requestedAbn?: string;
  reason: string;
  attachments?: CompanyIdentityChangeAttachment[];
  requestedByName: string;
  requestedByEmail?: string;
  requestedByRole?: string;
  baseUrl?: string;
}

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Sends a branded notification email to MailPlus IT (mailplusit@mailplus.com.au),
 * CC'ing the requesting user, with requested Company Name / ABN changes and
 * attached/linked supporting proof documents.
 */
export async function sendCompanyIdentityChangeItEmail(
  params: CompanyIdentityChangeEmailParams
): Promise<{ success: boolean; simulated?: boolean; error?: string }> {
  const {
    requestId,
    companyId,
    entityId,
    internalId,
    franchiseeName,
    currentCompanyName,
    requestedCompanyName,
    currentAbn,
    requestedAbn,
    reason,
    attachments = [],
    requestedByName,
    requestedByEmail,
    requestedByRole,
    baseUrl = 'https://prospect.mailplus.com.au',
  } = params;

  const cleanRequesterEmail = (requestedByEmail || '').trim();
  const cc =
    cleanRequesterEmail && cleanRequesterEmail.toLowerCase() !== IT_EMAIL
      ? cleanRequesterEmail
      : undefined;

  const cleanBaseUrl = baseUrl.replace(/\/+$/, '');
  const companyUrl = `${cleanBaseUrl}/companies/${encodeURIComponent(companyId)}`;
  const unsubscribeUrl = `${cleanBaseUrl}/unsubscribe`;

  const changeTargets: string[] = [];
  if (requestedCompanyName) changeTargets.push('Company Name');
  if (requestedAbn) changeTargets.push('ABN');
  const changeLabel = changeTargets.join(' & ') || 'Company Identity';

  const subject = `Signed Customer ${changeLabel} Change Request: ${currentCompanyName || companyId} (by ${requestedByName})`;

  const safeCurrentName = escapeHtml(currentCompanyName || 'N/A');
  const safeRequestedName = requestedCompanyName ? escapeHtml(requestedCompanyName) : '';
  const safeCurrentAbn = escapeHtml(currentAbn || 'Not set');
  const safeRequestedAbn = requestedAbn ? escapeHtml(requestedAbn) : '';
  const safeEntityId = escapeHtml(entityId || '');
  const safeInternalId = escapeHtml(internalId || '');
  const safeFranchisee = escapeHtml(franchiseeName || 'N/A');
  const safeRequesterName = escapeHtml(requestedByName || 'ProspectPlus User');
  const safeRequesterEmail = escapeHtml(cleanRequesterEmail || 'N/A');
  const safeRequesterRole = escapeHtml(requestedByRole || '');
  const safeReason = escapeHtml(reason).replace(/\n/g, '<br />');
  const safeRequestId = escapeHtml(requestId);

  const proofRowsHtml = attachments
    .map((att, index) => {
      const safeName = escapeHtml(att.name || `Proof ${index + 1}`);
      const sizeStr = formatBytes(att.size);
      const isHttpUrl = /^https?:\/\//i.test(att.url || '');
      return `
        <tr>
          <td width="28" style="padding: 6px 0; font-size: 13px; color: #095c7b; vertical-align: top; font-weight: 700;">
            ${index + 1}.
          </td>
          <td style="padding: 6px 0; font-size: 13px; color: #1e293b; vertical-align: top;">
            ${
              isHttpUrl
                ? `<a href="${escapeHtml(att.url)}" target="_blank" style="color: #095c7b; font-weight: 600; text-decoration: underline;">${safeName}</a>`
                : `<strong style="font-weight: 600; color: #0f172a;">${safeName}</strong> <span style="color: #64748b; font-size: 12px;">(Attached to this email)</span>`
            }
            ${sizeStr ? `<span style="color: #64748b; font-size: 12px;"> &bull; ${escapeHtml(sizeStr)}</span>` : ''}
          </td>
        </tr>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Signed Customer ${escapeHtml(changeLabel)} Change Request</title>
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
            <td class="email-padding" style="padding: 32px 28px; color: #1e293b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #095c7b;">
                Signed Customer Identity Change Request
              </p>
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                ${escapeHtml(changeLabel)} Update Required
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.6;">
                Hi MailPlus IT Team,<br /><br />
                <strong>${safeRequesterName}</strong>${safeRequesterRole ? ` (${safeRequesterRole})` : ''} has requested a <strong>${escapeHtml(changeLabel)}</strong> update for signed customer <strong>${safeCurrentName}</strong>. Editing Company Name and ABN on signed customers is restricted to Admins &amp; SuperAdmins.
              </p>

              <!-- Current vs Requested Comparison -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #d97706; border-radius: 6px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <p style="margin: 0 0 10px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #92400e;">
                      Requested Changes
                    </p>
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      ${
                        safeRequestedName
                          ? `
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; width: 155px; vertical-align: top;">Current Company Name</td>
                        <td style="padding: 5px 0; font-size: 13px; color: #334155;">${safeCurrentName}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #92400e; font-weight: 700; vertical-align: top;">New Company Name</td>
                        <td style="padding: 5px 0; font-size: 14px; font-weight: 700; color: #0f172a;">${safeRequestedName}</td>
                      </tr>`
                          : ''
                      }
                      ${
                        safeRequestedAbn
                          ? `
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; width: 155px; vertical-align: top;">Current ABN</td>
                        <td style="padding: 5px 0; font-size: 13px; font-family: monospace; color: #334155;">${safeCurrentAbn}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #92400e; font-weight: 700; vertical-align: top;">New ABN</td>
                        <td style="padding: 5px 0; font-size: 14px; font-family: monospace; font-weight: 700; color: #0f172a;">${safeRequestedAbn}</td>
                      </tr>`
                          : ''
                      }
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Customer & Requester Metadata -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; width: 155px; vertical-align: top;">ProspectPlus ID</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${escapeHtml(companyId)}</td>
                      </tr>
                      ${
                        safeEntityId
                          ? `
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; vertical-align: top;">Customer ID</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeEntityId}</td>
                      </tr>`
                          : ''
                      }
                      ${
                        safeInternalId
                          ? `
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; vertical-align: top;">NetSuite Internal ID</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeInternalId}</td>
                      </tr>`
                          : ''
                      }
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; vertical-align: top;">Franchisee</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeFranchisee}</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; vertical-align: top;">Requested By</td>
                        <td style="padding: 4px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeRequesterName} (${safeRequesterEmail})</td>
                      </tr>
                      <tr>
                        <td style="padding: 4px 0; font-size: 13px; color: #64748b; vertical-align: top;">Request Ref</td>
                        <td style="padding: 4px 0; font-size: 12px; font-family: monospace; color: #475569;">${safeRequestId}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Reason -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border: 1px solid #cbd5e1; border-left: 4px solid #095c7b; border-radius: 6px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #095c7b;">
                      Reason / Notes
                    </p>
                    <p style="margin: 0; font-size: 14px; color: #1e293b; line-height: 1.6;">
                      ${safeReason}
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Supporting Proof Attachments -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 22px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #095c7b;">
                      Supporting Proof Documents (${attachments.length})
                    </p>
                    ${
                      attachments.length > 0
                        ? `<table width="100%" border="0" cellpadding="0" cellspacing="0">${proofRowsHtml}</table>`
                        : `<p style="margin: 0; font-size: 13px; color: #64748b;">No proof documents were attached to this request.</p>`
                    }
                  </td>
                </tr>
              </table>

              <table border="0" cellpadding="0" cellspacing="0" style="margin: 20px 0 12px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${companyUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      Open Company Profile in ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 24px 0 6px; font-size: 14px; color: #334155;">Kind regards,</p>
              <p style="margin: 0; font-size: 14px; color: #0f172a;"><strong style="font-weight: 700;">ProspectPlus System</strong></p>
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
                <a href="${unsubscribeUrl}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const emailAttachments = attachments
    .filter((att) => att?.name && att?.url)
    .map((att) => ({
      name: att.name,
      url: att.url,
    }));

  return sendPhysicalEmail({
    to: IT_EMAIL,
    cc,
    subject,
    html,
    leadId: companyId,
    prospectPlusId: companyId,
    attachments: emailAttachments.length > 0 ? emailAttachments : undefined,
    trackingCategory: 'system',
    skipTracking: true,
    customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
  });
}
