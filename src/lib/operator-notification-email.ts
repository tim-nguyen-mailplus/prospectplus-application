import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { Operator } from '@/lib/types';

export const DISPATCHER_NOTIFICATION_EMAIL = 'dispatcher@mailplus.com.au';
export const OPERATOR_NOTIFICATION_SENDER = 'MailPlus Operations <operations@mailplus.com.au>';

function escapeHtml(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface OperatorInactivatedEmailParams {
  operator: Operator;
  franchiseeName: string;
  franchiseeId: string;
  franchiseeEmail?: string;
  submittedByName?: string;
  submittedByEmail?: string;
  reason?: string;
  effectiveDate?: string;
  notes?: string;
}

export interface OperatorAddedEmailParams {
  operator: Operator;
  franchiseeName: string;
  franchiseeId: string;
  franchiseeEmail?: string;
  submittedByName?: string;
  submittedByEmail?: string;
}

/**
 * Dispatches an automated notification email to dispatcher@mailplus.com.au
 * when a franchisee marks an operator as Inactive.
 */
export async function sendOperatorInactivatedEmail(
  params: OperatorInactivatedEmailParams
): Promise<{ success: boolean; error?: string }> {
  try {
    const {
      operator,
      franchiseeName,
      franchiseeId,
      franchiseeEmail,
      submittedByName,
      submittedByEmail,
      reason,
      effectiveDate,
      notes,
    } = params;

    const opFullName = `${operator.title ? `${operator.title} ` : ''}${operator.givenNames || ''} ${operator.surname || ''}`.trim() || operator.internalId;
    const nowSydney = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date());

    const subject = `[Operator Inactive] ${opFullName} (${operator.internalId}) — Territory: ${franchiseeName} (${franchiseeId})`;

    const html = `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 25px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- BRAND BANNER -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- NOTICE HEADER BAR -->
          <tr>
            <td style="background-color: #fff1f2; border-bottom: 2px solid #fecdd3; padding: 18px 24px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-size: 13px; font-weight: 700; color: #9f1239; text-transform: uppercase; letter-spacing: 0.5px;">
                    OPERATOR STATUS CHANGE: INACTIVE
                  </td>
                  <td align="right" style="font-size: 12px; font-weight: 600; color: #be123c;">
                    ${escapeHtml(nowSydney)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- MAIN CONTENT BODY -->
          <tr>
            <td style="padding: 28px 28px 20px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 800; color: #0f172a;">
                Operator Marked Inactive
              </h2>
              <p style="margin: 0 0 20px; color: #475569; font-size: 13px; line-height: 1.5;">
                Franchisee <strong>${escapeHtml(franchiseeName)} (${escapeHtml(franchiseeId)})</strong> has updated the roster status for operator <strong>${escapeHtml(opFullName)}</strong> to <span style="display: inline-block; background-color: #f1f5f9; color: #475569; font-weight: 700; padding: 2px 8px; border-radius: 4px; border: 1px solid #cbd5e1;">INACTIVE</span>.
              </p>

              <!-- OPERATOR DETAILS TABLE -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 24px; border-collapse: separate; border-spacing: 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; background-color: #ffffff;">
                <tr style="background-color: #f8fafc;">
                  <td colspan="2" style="padding: 10px 16px; font-size: 12px; font-weight: 700; color: #095c7b; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #e2e8f0;">
                    Operator Details
                  </td>
                </tr>
                <tr>
                  <td width="38%" style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Full Name</td>
                  <td width="62%" style="padding: 10px 16px; font-size: 13px; font-weight: 700; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(opFullName)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Operator Internal ID</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; font-family: monospace; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(operator.internalId)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Mobile Phone</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #f1f5f9;">
                    ${operator.contactPhone ? `<a href="tel:${escapeHtml(operator.contactPhone)}" style="color: #095c7b; text-decoration: none; font-weight: 600;">${escapeHtml(operator.contactPhone)}</a>` : '<span style="color: #94a3b8;">Not provided</span>'}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Contact Email</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #f1f5f9;">
                    ${operator.contactEmail ? `<a href="mailto:${escapeHtml(operator.contactEmail)}" style="color: #095c7b; text-decoration: none;">${escapeHtml(operator.contactEmail)}</a>` : '<span style="color: #94a3b8;">Not provided</span>'}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Employment Type</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(operator.employment || 'N/A')}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">New Status</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 700; color: #be123c; border-bottom: 1px solid #f1f5f9;">Inactive</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Territory Assignment</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(franchiseeName)} (${escapeHtml(franchiseeId)})</td>
                </tr>
                ${effectiveDate ? `
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Effective Date</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(effectiveDate)}</td>
                </tr>` : ''}
                ${reason ? `
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Inactivation Reason</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 700; color: #9f1239; border-bottom: 1px solid #f1f5f9;">${escapeHtml(reason)}</td>
                </tr>` : ''}
                ${notes ? `
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b;">Franchisee Notes</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #334155; line-height: 1.4;">${escapeHtml(notes)}</td>
                </tr>` : ''}
              </table>

              <!-- SUBMITTED BY INFO BOX -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border-radius: 8px; border: 1px solid #e2e8f0; padding: 14px 16px; margin-bottom: 20px;">
                <tr>
                  <td style="font-size: 12px; color: #64748b;">
                    <strong>Action Submitted By:</strong> ${escapeHtml(submittedByName || 'Franchisee User')} ${submittedByEmail ? `(&lt;${escapeHtml(submittedByEmail)}&gt;)` : ''}<br />
                    <strong>Timestamp:</strong> ${escapeHtml(nowSydney)}
                  </td>
                </tr>
              </table>

              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                <em>Please verify that run scheduling, scanner logins, and depot lodgement access for this operator are updated accordingly.</em>
              </p>
            </td>
          </tr>

          <!-- BRAND FOOTER -->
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

    const result = await sendPhysicalEmail({
      to: DISPATCHER_NOTIFICATION_EMAIL,
      cc: franchiseeEmail ? franchiseeEmail : undefined,
      subject,
      html,
      customFrom: OPERATOR_NOTIFICATION_SENDER,
      trackingCategory: 'operator_management',
    });

    return { success: true };
  } catch (error: any) {
    console.error('[sendOperatorInactivatedEmail] Failed to send email:', error);
    return { success: false, error: error?.message || 'Failed to dispatch email' };
  }
}

/**
 * Dispatches an automated notification email to dispatcher@mailplus.com.au
 * when a franchisee adds a new operator to their territory roster.
 */
export async function sendOperatorAddedEmail(
  params: OperatorAddedEmailParams
): Promise<{ success: boolean; error?: string }> {
  try {
    const {
      operator,
      franchiseeName,
      franchiseeId,
      franchiseeEmail,
      submittedByName,
      submittedByEmail,
    } = params;

    const opFullName = `${operator.title ? `${operator.title} ` : ''}${operator.givenNames || ''} ${operator.surname || ''}`.trim() || operator.internalId;
    const nowSydney = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Sydney',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date());

    const subject = `[New Operator Added] ${opFullName} (${operator.internalId}) — Territory: ${franchiseeName} (${franchiseeId})`;

    const html = `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 25px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- BRAND BANNER -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- NOTICE HEADER BAR -->
          <tr>
            <td style="background-color: #ecfdf5; border-bottom: 2px solid #a7f3d0; padding: 18px 24px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-size: 13px; font-weight: 700; color: #065f46; text-transform: uppercase; letter-spacing: 0.5px;">
                    NEW OPERATOR REGISTERED
                  </td>
                  <td align="right" style="font-size: 12px; font-weight: 600; color: #047857;">
                    ${escapeHtml(nowSydney)}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- MAIN CONTENT BODY -->
          <tr>
            <td style="padding: 28px 28px 20px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <h2 style="margin: 0 0 8px; font-size: 20px; font-weight: 800; color: #0f172a;">
                New Territory Operator Added
              </h2>
              <p style="margin: 0 0 20px; color: #475569; font-size: 13px; line-height: 1.5;">
                Franchisee <strong>${escapeHtml(franchiseeName)} (${escapeHtml(franchiseeId)})</strong> has added a new van operator/driver to their territory roster in ProspectPlus.
              </p>

              <!-- OPERATOR DETAILS TABLE -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 24px; border-collapse: separate; border-spacing: 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; background-color: #ffffff;">
                <tr style="background-color: #f8fafc;">
                  <td colspan="2" style="padding: 10px 16px; font-size: 12px; font-weight: 700; color: #095c7b; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 1px solid #e2e8f0;">
                    New Operator Information
                  </td>
                </tr>
                <tr>
                  <td width="38%" style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Full Name</td>
                  <td width="62%" style="padding: 10px 16px; font-size: 13px; font-weight: 700; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(opFullName)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Internal ID</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 700; font-family: monospace; color: #095c7b; border-bottom: 1px solid #f1f5f9;">${escapeHtml(operator.internalId)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Mobile Phone</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #f1f5f9;">
                    ${operator.contactPhone ? `<a href="tel:${escapeHtml(operator.contactPhone)}" style="color: #095c7b; text-decoration: none; font-weight: 600;">${escapeHtml(operator.contactPhone)}</a>` : '<span style="color: #94a3b8;">Not provided</span>'}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Contact Email</td>
                  <td style="padding: 10px 16px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #f1f5f9;">
                    ${operator.contactEmail ? `<a href="mailto:${escapeHtml(operator.contactEmail)}" style="color: #095c7b; text-decoration: none;">${escapeHtml(operator.contactEmail)}</a>` : '<span style="color: #94a3b8;">Not provided</span>'}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Employment Type</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #0f172a; border-bottom: 1px solid #f1f5f9;">${escapeHtml(operator.employment || 'N/A')}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b; border-bottom: 1px solid #f1f5f9;">Initial Status</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 700; color: #047857; border-bottom: 1px solid #f1f5f9;">Active</td>
                </tr>
                <tr>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #64748b;">Territory Assignment</td>
                  <td style="padding: 10px 16px; font-size: 13px; font-weight: 600; color: #0f172a;">${escapeHtml(franchiseeName)} (${escapeHtml(franchiseeId)})</td>
                </tr>
              </table>

              <!-- SUBMITTED BY INFO BOX -->
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border-radius: 8px; border: 1px solid #e2e8f0; padding: 14px 16px; margin-bottom: 20px;">
                <tr>
                  <td style="font-size: 12px; color: #64748b;">
                    <strong>Created By:</strong> ${escapeHtml(submittedByName || 'Franchisee User')} ${submittedByEmail ? `(&lt;${escapeHtml(submittedByEmail)}&gt;)` : ''}<br />
                    <strong>Timestamp:</strong> ${escapeHtml(nowSydney)}
                  </td>
                </tr>
              </table>

              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                <em>Please verify scanner credentials, run sheet access, and depot lodgement authorizations for this operator as required.</em>
              </p>
            </td>
          </tr>

          <!-- BRAND FOOTER -->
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

    const result = await sendPhysicalEmail({
      to: DISPATCHER_NOTIFICATION_EMAIL,
      cc: franchiseeEmail ? franchiseeEmail : undefined,
      subject,
      html,
      customFrom: OPERATOR_NOTIFICATION_SENDER,
      trackingCategory: 'operator_management',
    });

    return { success: true };
  } catch (error: any) {
    console.error('[sendOperatorAddedEmail] Failed to send email:', error);
    return { success: false, error: error?.message || 'Failed to dispatch email' };
  }
}

