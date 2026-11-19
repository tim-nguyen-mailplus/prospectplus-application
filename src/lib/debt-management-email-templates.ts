import { DebtInvoice, DebtStatementItem, DebtStatementItemType } from './debt-management-types';

export type DebtEmailTemplateId =
  | 'standard'
  | 'urgent'
  | 'remittance_followup'
  | 'dispute_resolved'
  | 'custom';

export interface DebtEmailTemplate {
  id: DebtEmailTemplateId;
  label: string;
  description: string;
  buildSubject: (ctx: { companyName: string; accountNumber?: string }) => string;
  buildBody: (ctx: {
    companyName: string;
    accountNumber?: string;
    totalBalance: number;
    itemCount: number;
  }) => string;
}

export const DEBT_EMAIL_TEMPLATES: DebtEmailTemplate[] = [
  {
    id: 'standard',
    label: 'Standard Overdue Statement',
    description: 'Polite statement reminder with EFT remittance details.',
    buildSubject: ({ companyName, accountNumber }) =>
      `Overdue Invoices Statement - ${companyName}${accountNumber ? ` (${accountNumber})` : ''}`,
    buildBody: () =>
      `Please find attached the statement and details for your overdue invoice(s) with MailPlus Australia.\n\nCould you please arrange payment for the outstanding balance or reply with remittance advice once EFT is scheduled?\n\nIf you have any questions or require updated copies, please let us know.`,
  },
  {
    id: 'urgent',
    label: 'Urgent / Final Reminder',
    description: 'Firm overdue notice requesting payment within 48 hours.',
    buildSubject: ({ companyName, accountNumber }) =>
      `URGENT: Overdue Account Statement - ${companyName}${accountNumber ? ` (${accountNumber})` : ''}`,
    buildBody: ({ totalBalance }) =>
      `Our records indicate that your MailPlus account currently has an overdue balance of $${totalBalance.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.\n\nTo avoid any disruption to your courier/mail services, please arrange immediate payment within 48 hours and reply to this email with your EFT remittance advice.\n\nIf payment has already been made, please forward your remittance confirmation so we can update your account.`,
  },
  {
    id: 'remittance_followup',
    label: 'Remittance / Payment Follow-Up',
    description: 'Follow-up requesting remittance advice or payment date.',
    buildSubject: ({ companyName, accountNumber }) =>
      `Remittance Follow-Up & Account Statement - ${companyName}${accountNumber ? ` (${accountNumber})` : ''}`,
    buildBody: () =>
      `Thank you for speaking with our team regarding your account. As discussed, please find below your updated MailPlus statement.\n\nCould you please reply with your EFT remittance advice or confirm the scheduled payment date so we can update our records?`,
  },
  {
    id: 'dispute_resolved',
    label: 'Updated Statement (Post-Adjustment / Credit)',
    description: 'Statement sent after applying credits, payments, or fee adjustments.',
    buildSubject: ({ companyName, accountNumber }) =>
      `Updated Account Statement - ${companyName}${accountNumber ? ` (${accountNumber})` : ''}`,
    buildBody: () =>
      `Please find below your updated MailPlus account statement reflecting recent credits, payments, or adjustments applied to your account.\n\nKindly arrange settlement of the remaining balance at your earliest convenience and send through your remittance advice.`,
  },
  {
    id: 'custom',
    label: 'Custom Message',
    description: 'Write your own custom subject and message.',
    buildSubject: ({ companyName, accountNumber }) =>
      `Account Statement - ${companyName}${accountNumber ? ` (${accountNumber})` : ''}`,
    buildBody: () => '',
  },
];

export interface OverdueInvoicesEmailParams {
  companyName: string;
  accountNumber?: string;
  contactName?: string;
  recipientEmails: string[];
  ccEmails?: string[];
  subject: string;
  customMessage?: string;
  invoices: DebtInvoice[];
  statementItems?: DebtStatementItem[];
  totalOverdueBalance: number;
  collectorName?: string;
  collectorEmail?: string;
  maapBankAcctNo?: string;
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTypeBadgeHtml(type: DebtStatementItemType, daysOverdue?: number): string {
  if (type === 'credit') {
    return `<span style="background-color: #dcfce7; color: #166534; padding: 2px 8px; border-radius: 9999px; font-weight: 700; font-size: 11px;">Credit</span>`;
  }
  if (type === 'payment') {
    return `<span style="background-color: #dbeafe; color: #1e40af; padding: 2px 8px; border-radius: 9999px; font-weight: 700; font-size: 11px;">Payment</span>`;
  }
  if (type === 'adjustment') {
    return `<span style="background-color: #fef3c7; color: #92400e; padding: 2px 8px; border-radius: 9999px; font-weight: 700; font-size: 11px;">Adjustment</span>`;
  }
  if (daysOverdue && daysOverdue > 0) {
    return `<span style="background-color: #fee2e2; color: #991b1b; padding: 2px 8px; border-radius: 9999px; font-weight: 700; font-size: 11px;">${daysOverdue}d overdue</span>`;
  }
  return `<span style="background-color: #f1f5f9; color: #334155; padding: 2px 8px; border-radius: 9999px; font-weight: 700; font-size: 11px;">Invoice</span>`;
}

function formatSignedCurrency(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-$${abs}` : `$${abs}`;
}

/**
 * Builds a table-based HTML email for overdue invoices / account statement
 * strictly following MailPlus email rules (table layouts, inline CSS, navy header, brand footer).
 */
export function buildOverdueInvoicesEmailHtml(params: OverdueInvoicesEmailParams): string {
  const {
    companyName,
    accountNumber,
    contactName,
    customMessage,
    invoices,
    statementItems,
    totalOverdueBalance,
    collectorName = 'MailPlus Credit Management',
    collectorEmail = 'accounts@mailplus.com.au',
    maapBankAcctNo,
  } = params;

  const effectiveItems: DebtStatementItem[] =
    statementItems && statementItems.length > 0
      ? statementItems
      : invoices.map((inv) => ({
          id: inv.id,
          type: 'invoice' as const,
          reference: inv.invoiceDocumentID,
          date: inv.invoiceDate || 'N/A',
          dueDate: inv.dueDate || 'Past Due',
          daysOverdue: inv.daysOverdue,
          amount: Number(inv.invoiceTotal || 0),
        }));

  const statementRowsHtml = effectiveItems
    .map((item, idx) => {
      const isDeduction = item.amount < 0;
      const detailText =
        item.type === 'invoice'
          ? item.dueDate || 'Past Due'
          : item.description || (item.type === 'credit' ? 'Credit Note' : item.type === 'payment' ? 'Payment Received' : 'Account Adjustment');

      return `
      <tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f9fafb'}; border-bottom: 1px solid #e5e7eb;">
        <td style="padding: 10px 12px; font-size: 13px; font-weight: 700; color: #111827; font-family: monospace;">
          ${escapeHtml(item.reference)}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; color: #4b5563;">
          ${escapeHtml(item.date || 'N/A')}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; color: ${item.type === 'invoice' ? '#dc2626' : '#4b5563'}; font-weight: ${item.type === 'invoice' ? '600' : '400'};">
          ${escapeHtml(detailText)}
        </td>
        <td style="padding: 10px 12px; font-size: 12px; text-align: center;">
          ${getTypeBadgeHtml(item.type, item.daysOverdue)}
        </td>
        <td style="padding: 10px 12px; font-size: 13px; font-weight: 700; color: ${isDeduction ? '#15803d' : '#111827'}; text-align: right; font-family: monospace;">
          ${formatSignedCurrency(item.amount)}
        </td>
      </tr>
    `;
    })
    .join('');

  const greeting = contactName ? `Hi ${escapeHtml(contactName)},` : `Hi Accounts Team,`;

  const customNotesSection = customMessage
    ? `
      <div style="margin: 0 0 20px; padding: 14px 16px; background-color: #eff6ff; border-left: 4px solid #095c7b; border-radius: 4px; font-size: 13px; color: #1e3a8a; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(customMessage)}</div>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.subject)}</title>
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
              Account Statement
            </td>
          </tr>

          <!-- Main Email Content -->
          <tr>
            <td style="padding: 30px 28px; color: #374151; font-size: 14px; line-height: 1.6;">
              <p style="margin: 0 0 16px; font-size: 15px; font-weight: 700; color: #111827;">
                ${greeting}
              </p>

              <p style="margin: 0 0 16px; color: #4b5563; font-size: 14px; line-height: 1.6;">
                Please find below the account statement for <strong>${escapeHtml(companyName)}</strong>${
                  accountNumber ? ` (Account: <strong>${escapeHtml(accountNumber)}</strong>)` : ''
                }. Details of the items on your statement are listed below:
              </p>

              ${customNotesSection}

              <!-- Statement Table -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 20px 0 10px; border-collapse: collapse; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden;">
                <thead>
                  <tr style="background-color: #f3f4f6; border-bottom: 2px solid #e5e7eb;">
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: left;">Ref #</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: left;">Date</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: left;">Due / Details</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: center;">Type / Aging</th>
                    <th style="padding: 10px 12px; font-size: 11px; text-transform: uppercase; font-weight: 700; color: #4b5563; text-align: right;">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  ${statementRowsHtml}
                </tbody>
                <tfoot>
                  <tr style="background-color: #f0fdf4; border-top: 2px solid #bbf7d0;">
                    <td colspan="4" style="padding: 12px; font-size: 13px; font-weight: 700; color: #166534; text-align: right;">
                      Total Statement Balance:
                    </td>
                    <td style="padding: 12px; font-size: 15px; font-weight: 800; color: #15803d; text-align: right; font-family: monospace;">
                      ${formatSignedCurrency(totalOverdueBalance)}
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
                      ${escapeHtml(maapBankAcctNo || '18-472-9014')}
                    </td>
                  </tr>
                  <tr>
                    <td style="padding: 3px 0; color: #64748b;">Payment Reference:</td>
                    <td style="padding: 3px 0; font-weight: 700; color: #095c7b; font-family: monospace;">
                      ${escapeHtml(accountNumber || companyName)}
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
                <strong>${escapeHtml(collectorName)}</strong><br />
                <span style="color: #6b7280;">MailPlus Credit Management &amp; Customer Support</span><br />
                <a href="mailto:${escapeHtml(collectorEmail)}" style="color: #095c7b; text-decoration: none;">${escapeHtml(collectorEmail)}</a>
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
