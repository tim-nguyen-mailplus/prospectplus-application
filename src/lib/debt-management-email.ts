import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { DebtInvoice } from './debt-management-types';

export interface OverdueInvoicesEmailParams {
  companyName: string;
  accountNumber?: string;
  contactName?: string;
  recipientEmails: string[];
  ccEmails?: string[];
  subject: string;
  customMessage?: string;
  invoices: DebtInvoice[];
  totalOverdueBalance: number;
  collectorName?: string;
  collectorEmail?: string;
  maapBankAcctNo?: string;
}

/**
 * Builds a table-based HTML email for overdue invoices statement
 * strictly following MailPlus email rules (table layouts, inline CSS, navy header, brand footer).
 */
export function buildOverdueInvoicesEmailHtml(params: OverdueInvoicesEmailParams): string {
  const {
    companyName,
    accountNumber,
    contactName,
    customMessage,
    invoices,
    totalOverdueBalance,
    collectorName = 'MailPlus Credit Management',
    collectorEmail = 'accounts@mailplus.com.au',
    maapBankAcctNo,
  } = params;

  const invoiceRowsHtml = invoices
    .map(
      (inv, idx) => `
      <tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f9fafb'}; border-bottom: 1px solid #e5e7eb;">
        <td style="padding: 10px 12px; font-size: 13px; font-weight: 700; color: #111827; font-family: monospace;">
          ${inv.invoiceDocumentID}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; color: #4b5563;">
          ${inv.invoiceDate || 'N/A'}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; color: #dc2626; font-weight: 600;">
          ${inv.dueDate || 'Past Due'}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; color: #991b1b; text-align: center;">
          <span style="background-color: #fee2e2; color: #991b1b; padding: 2px 8px; border-radius: 9999px; font-weight: 700;">
            ${inv.daysOverdue} days
          </span>
        </td>
        <td style="padding: 10px 12px; font-size: 13px; font-weight: 700; color: #111827; text-align: right; font-family: monospace;">
          $${inv.invoiceTotal.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </td>
      </tr>
    `
    )
    .join('');

  const greeting = contactName ? `Hi ${contactName},` : `Hi Accounts Team,`;

  const customNotesSection = customMessage
    ? `
      <div style="margin: 0 0 20px; padding: 14px 16px; background-color: #eff6ff; border-left: 4px solid #095c7b; border-radius: 4px; font-size: 13px; color: #1e3a8a; line-height: 1.6; white-space: pre-wrap;">
        ${customMessage}
      </div>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${params.subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif; -webkit-font-smoothing: antialiased;">
  <!-- Outer Table Wrapper -->
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 25px 0;">
    <tr>
      <td align="center">
        <!-- Inner Box Table (600px max) -->
        <table align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Header Sub-banner -->
          <tr>
            <td style="background-color: #074760; padding: 12px 24px; text-align: center; color: #ffffff; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase;">
              Statement of Overdue Invoices
            </td>
          </tr>

          <!-- Main Email Content -->
          <tr>
            <td style="padding: 30px 28px; color: #374151; font-size: 14px; line-height: 1.6;">
              <p style="margin: 0 0 16px; font-size: 15px; font-weight: 700; color: #111827;">
                ${greeting}
              </p>

              <p style="margin: 0 0 16px; color: #4b5563; font-size: 14px; line-height: 1.6;">
                Please find below the overdue invoice statement for <strong>${companyName}</strong>${
    accountNumber ? ` (Account: <strong>${accountNumber}</strong>)` : ''
  }. According to our records, the following invoice${invoices.length > 1 ? 's remain' : ' remains'} overdue for payment:
              </p>

              ${customNotesSection}

              <!-- Overdue Invoices Table -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0 10px; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
                <thead>
                  <tr style="background-color: #f3f4f6; border-bottom: 2px solid #e5e7eb;">
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: left;">Invoice #</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: left;">Date</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: left;">Due Date</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: center;">Aging</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: right;">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  ${invoiceRowsHtml}
                </tbody>
                <tfoot>
                  <tr style="background-color: #f0fdf4; border-top: 2px solid #bbf7d0;">
                    <td colspan="4" style="padding: 12px; font-size: 13px; font-weight: 700; color: #166534; text-align: right;">
                      Total Outstanding Balance:
                    </td>
                    <td style="padding: 12px; font-size: 15px; font-weight: 800; color: #15803d; text-align: right; font-family: monospace;">
                      $${totalOverdueBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                  </tr>
                </tfoot>
              </table>

              <!-- Payment & Remittance Information Box -->
              <div style="margin: 24px 0; padding: 18px 20px; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px;">
                <h4 style="margin: 0 0 10px; font-size: 13px; font-weight: 700; color: #095c7b; text-transform: uppercase; letter-spacing: 0.5px;">
                  Direct Deposit / EFT Remittance Details
                </h4>
                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size: 13px; color: #334155; line-height: 1.6;">
                  <tr>
                    <td style="width: 140px; padding: 3px 0; color: #64748b;">Bank:</td>
                    <td style="padding: 3px 0; font-weight: 600;">National Australia Bank (NAB)</td>
                  </tr>
                  <tr>
                    <td style="padding: 3px 0; color: #64748b;">Account Name:</td>
                    <td style="padding: 3px 0; font-weight: 600;">MailPlus Australia Pty Ltd</td>
                  </tr>
                  <tr>
                    <td style="padding: 3px 0; color: #64748b;">BSB:</td>
                    <td style="padding: 3px 0; font-weight: 700; font-family: monospace;">082-057</td>
                  </tr>
                  <tr>
                    <td style="padding: 3px 0; color: #64748b;">Account Number:</td>
                    <td style="padding: 3px 0; font-weight: 700; font-family: monospace;">
                      ${maapBankAcctNo || '18-472-9014'}
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 3px 0; color: #64748b;">Payment Reference:</td>
                    <td style="padding: 3px 0; font-weight: 700; color: #095c7b; font-family: monospace;">
                      ${accountNumber || companyName}
                    </td>
                  </tr>
                </table>
              </div>

              <p style="margin: 16px 0; color: #4b5563; font-size: 13px; line-height: 1.6;">
                Please email your remittance advice once payment is initiated to
                <a href="mailto:accounts@mailplus.com.au" style="color: #095c7b; font-weight: 600; text-decoration: underline;">accounts@mailplus.com.au</a>.
              </p>

              <p style="margin: 20px 0 0; color: #4b5563; font-size: 13px; line-height: 1.5;">
                If you have already processed payment, thank you and please disregard this reminder.<br />
                For any account queries, feel free to reply directly to this email or call our team.
              </p>

              <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; font-size: 13px; color: #4b5563;">
                <strong>${collectorName}</strong><br />
                <span style="color: #6b7280;">MailPlus Credit Management &amp; Customer Support</span><br />
                <a href="mailto:${collectorEmail}" style="color: #095c7b; text-decoration: none;">${collectorEmail}</a>
              </div>
            </td>
          </tr>

          <!-- Standard Brand Footer (Mandatory Rule) -->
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
                If you have questions regarding this statement, please contact&nbsp;
                <a href="mailto:accounts@mailplus.com.au" style="color: #095c7b; text-decoration: underline;">accounts@mailplus.com.au</a>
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

/**
 * Dispatches the overdue invoices email to the specified customer recipients.
 */
export async function sendOverdueInvoicesEmail(params: OverdueInvoicesEmailParams) {
  const html = buildOverdueInvoicesEmailHtml(params);

  const cleanRecipients = params.recipientEmails
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));

  if (cleanRecipients.length === 0) {
    throw new Error('At least one valid recipient email address is required.');
  }

  const cleanCc = (params.ccEmails || [])
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));

  return await sendPhysicalEmail({
    to: cleanRecipients.join(', '),
    cc: cleanCc.length > 0 ? cleanCc.join(', ') : undefined,
    subject: params.subject,
    html,
    customFrom: params.collectorEmail ? `${params.collectorName || 'MailPlus Credit Management'} <${params.collectorEmail}>` : undefined,
    trackingCategory: 'debt_management_statement',
  });
}

