import { DebtEmailSendMode, DebtInvoice, DebtStatementItem } from './debt-management-types';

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
      `Account Statement - ${companyName}${accountNumber ? ` (${accountNumber})` : ''}`,
    buildBody: () =>
      `Please find below your account statement with MailPlus Australia.\n\nCould you please arrange payment for the amount due or reply with remittance advice once EFT is scheduled?\n\nIf you have any questions or require updated copies, please let us know.`,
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
  abn?: string;
  contactName?: string;
  recipientEmails: string[];
  ccEmails?: string[];
  subject: string;
  customMessage?: string;
  invoices: DebtInvoice[];
  statementItems?: DebtStatementItem[];
  attachments?: Array<{ name: string; url: string }>;
  totalOverdueBalance: number;
  collectorName?: string;
  collectorEmail?: string;
  maapBankAcctNo?: string;
  sendMode?: DebtEmailSendMode;
}

export interface StatementLedgerRow {
  item: DebtStatementItem;
  formattedDescription: string;
  charge: number | null;
  payment: number | null;
  runningBalance: number;
  subcustomerLabel: string;
}

export interface StatementAgingSummary {
  current: number;
  days1to30: number;
  days31to60: number;
  days61to90: number;
  over90: number;
  amountDue: number;
}

export function formatStatementNumber(val: number): string {
  return val.toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatStatementCurrency(val: number): string {
  const abs = Math.abs(val).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val < 0 ? `-$${abs}` : `$${abs}`;
}

export function computeStatementLedger(
  items: DebtStatementItem[],
  companyName: string,
  accountNumber?: string
): { rows: StatementLedgerRow[]; aging: StatementAgingSummary } {
  let running = 0;
  let current = 0;
  let days1to30 = 0;
  let days31to60 = 0;
  let days61to90 = 0;
  let over90 = 0;

  const defaultSubcustomer = [accountNumber, companyName].filter(Boolean).join(' ');

  const rows: StatementLedgerRow[] = items.map((item) => {
    const amt = Number(item.amount || 0);
    running += amt;

    let formattedDescription = item.description || '';
    if (item.type === 'balance_forward') {
      formattedDescription = item.description || 'Balance Forward';
    } else if (item.type === 'invoice') {
      const ref = item.reference.startsWith('#') ? item.reference : `#${item.reference}`;
      formattedDescription = item.description
        ? `Invoice ${ref} - ${item.description}`
        : `Invoice ${ref}`;
    } else if (item.type === 'credit') {
      formattedDescription = item.description
        ? `Credit ${item.reference} - ${item.description}`
        : `Credit #${item.reference}`;
    } else if (item.type === 'payment') {
      formattedDescription = item.description
        ? `Payment ${item.reference} - ${item.description}`
        : `Payment #${item.reference}`;
    } else if (item.type === 'adjustment') {
      formattedDescription = item.description
        ? `Adjustment ${item.reference} - ${item.description}`
        : `Adjustment #${item.reference}`;
    }

    // For Balance Forward, show directly in Balance column (like NetSuite statement),
    // otherwise Charge (>0) or Payment (<0).
    let charge: number | null = null;
    let payment: number | null = null;
    if (item.type !== 'balance_forward') {
      if (amt >= 0) {
        charge = amt;
      } else {
        payment = Math.abs(amt);
      }
    }

    // Bucket into aging columns
    const days = item.daysOverdue;
    if (item.type === 'balance_forward' || (days !== undefined && days > 90)) {
      over90 += amt;
    } else if (days !== undefined && days >= 61) {
      days61to90 += amt;
    } else if (days !== undefined && days >= 31) {
      days31to60 += amt;
    } else if (days !== undefined && days >= 1) {
      days1to30 += amt;
    } else {
      current += amt;
    }

    return {
      item,
      formattedDescription,
      charge,
      payment,
      runningBalance: running,
      subcustomerLabel: item.subcustomer || defaultSubcustomer,
    };
  });

  return {
    rows,
    aging: {
      current,
      days1to30,
      days31to60,
      days61to90,
      over90,
      amountDue: running,
    },
  };
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Builds a table-based HTML email for account statements
 * matching the MailPlus / NetSuite Statement format inside the MailPlus email wrapper.
 */
export function buildOverdueInvoicesEmailHtml(params: OverdueInvoicesEmailParams): string {
  const {
    companyName,
    accountNumber,
    abn,
    contactName,
    customMessage,
    invoices,
    statementItems,
    collectorName = 'MailPlus Credit Management',
    collectorEmail = 'accounts@mailplus.com.au',
    maapBankAcctNo,
    sendMode = 'statement',
  } = params;

  const includeStatement = sendMode === 'statement' || sendMode === 'both';
  const includeInvoicesBreakdown = sendMode === 'invoices' || sendMode === 'both';

  const headerSubBannerLabel =
    sendMode === 'invoices'
      ? 'Overdue Invoices Notice'
      : sendMode === 'both'
      ? 'Account Statement &amp; Selected Invoices'
      : 'Account Statement';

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
        taxTotal: inv.gstTotal,
        invoiceTotal: inv.invoiceTotal,
        amount: Number(inv.invoiceTotal || 0),
      }));

  const { rows, aging } = computeStatementLedger(effectiveItems, companyName, accountNumber);
  const statementDate = new Date().toLocaleDateString('en-AU');

  const selectedInvoicesTotal = invoices.reduce(
    (sum, inv) => sum + Number((inv as any).balanceDue ?? inv.invoiceTotal ?? 0),
    0
  );

  const selectedInvoicesRowsHtml = invoices
    .map((inv) => {
      const invBal = Number((inv as any).balanceDue ?? inv.invoiceTotal ?? 0);
      const gstVal = inv.gstTotal != null ? formatStatementNumber(Number(inv.gstTotal)) : '-';
      return `
      <tr style="border-bottom: 1px solid #e5e7eb; background-color: #ffffff;">
        <td style="padding: 8px 10px; font-size: 12px; font-weight: 700; color: #095c7b; border-right: 1px solid #e2e8f0;">
          ${escapeHtml(inv.invoiceDocumentID || inv.id)}
        </td>
        <td style="padding: 8px 10px; font-size: 12px; color: #374151; white-space: nowrap; border-right: 1px solid #e2e8f0;">
          ${escapeHtml(inv.invoiceDate || '-')}
        </td>
        <td style="padding: 8px 10px; font-size: 12px; color: #374151; white-space: nowrap; border-right: 1px solid #e2e8f0;">
          ${escapeHtml(inv.dueDate || '-')}
        </td>
        <td style="padding: 8px 10px; font-size: 12px; font-weight: 700; color: #b91c1c; text-align: center; border-right: 1px solid #e2e8f0;">
          ${inv.daysOverdue > 0 ? `${inv.daysOverdue}d` : 'Current'}
        </td>
        <td style="padding: 8px 10px; font-size: 12px; color: #374151; text-align: right; border-right: 1px solid #e2e8f0;">
          ${escapeHtml(gstVal)}
        </td>
        <td style="padding: 8px 10px; font-size: 12px; color: #374151; text-align: right; border-right: 1px solid #e2e8f0;">
          ${formatStatementCurrency(Number(inv.invoiceTotal || 0))}
        </td>
        <td style="padding: 8px 10px; font-size: 12px; font-weight: 700; color: #111827; text-align: right;">
          ${formatStatementCurrency(invBal)}
        </td>
      </tr>
    `;
    })
    .join('');

  const selectedInvoicesSectionHtml =
    includeInvoicesBreakdown && invoices.length > 0
      ? `
              <!-- Selected Overdue Invoices Table -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 16px 0 20px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 16px; background-color: #ffffff;">
                <tr>
                  <td>
                    <div style="font-size: 14px; font-weight: 700; color: #095c7b; margin-bottom: 10px;">
                      Selected Overdue Invoices (${invoices.length})
                    </div>
                    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; border: 1px solid #cbd5e1;">
                      <thead>
                        <tr style="background-color: #095c7b; color: #ffffff;">
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: left; border-right: 1px solid #0e7490;">Invoice #</th>
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: left; border-right: 1px solid #0e7490;">Invoice Date</th>
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: left; border-right: 1px solid #0e7490;">Due Date</th>
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: center; border-right: 1px solid #0e7490;">Overdue</th>
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: right; border-right: 1px solid #0e7490;">GST</th>
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: right; border-right: 1px solid #0e7490;">Total</th>
                          <th style="padding: 8px 10px; font-size: 11px; font-weight: 700; text-align: right;">Balance Due</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${selectedInvoicesRowsHtml}
                        <tr style="background-color: #f8fafc; border-top: 2px solid #cbd5e1;">
                          <td colspan="6" style="padding: 9px 10px; font-size: 12px; font-weight: 700; color: #111827; text-align: right; border-right: 1px solid #e2e8f0;">
                            Total Selected Invoices Due:
                          </td>
                          <td style="padding: 9px 10px; font-size: 13px; font-weight: 700; color: #095c7b; text-align: right;">
                            ${formatStatementCurrency(selectedInvoicesTotal)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              </table>
      `
      : '';

  const statementRowsHtml = rows
    .map((row) => {
      const { item, formattedDescription, charge, payment, runningBalance, subcustomerLabel } = row;
      const taxStr = item.taxTotal != null ? formatStatementNumber(item.taxTotal) : '';
      const invTotalStr =
        item.invoiceTotal != null && item.type === 'invoice'
          ? formatStatementNumber(item.invoiceTotal)
          : '';
      return `
      <tr style="border-bottom: 1px solid #e5e7eb; background-color: #ffffff;">
        <td style="padding: 6px 8px; font-size: 11px; color: #111827; white-space: nowrap; border-right: 1px solid #d1d5db;">
          ${escapeHtml(item.date || '')}
        </td>
        <td style="padding: 6px 8px; font-size: 11px; color: #111827; border-right: 1px solid #d1d5db;">
          ${escapeHtml(formattedDescription)}
        </td>
        <td style="padding: 6px 8px; font-size: 11px; color: #374151; text-align: right; border-right: 1px solid #d1d5db;">
          ${escapeHtml(taxStr)}
        </td>
        <td style="padding: 6px 8px; font-size: 11px; color: #374151; text-align: right; border-right: 1px solid #d1d5db;">
          ${escapeHtml(invTotalStr)}
        </td>
        <td style="padding: 6px 8px; font-size: 11px; color: #111827; text-align: right; border-right: 1px solid #d1d5db;">
          ${charge !== null ? formatStatementNumber(charge) : ''}
        </td>
        <td style="padding: 6px 8px; font-size: 11px; color: #15803d; text-align: right; border-right: 1px solid #d1d5db;">
          ${payment !== null ? formatStatementNumber(payment) : ''}
        </td>
        <td style="padding: 6px 8px; font-size: 11px; font-weight: 700; color: #111827; text-align: right; border-right: 1px solid #d1d5db;">
          ${formatStatementNumber(runningBalance)}
        </td>
        <td style="padding: 6px 8px; font-size: 10px; color: #374151;">
          ${escapeHtml(subcustomerLabel)}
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
        <!-- Inner Box Table (680px max for statement table clarity) -->
        <table align="center" width="680" border="0" cellspacing="0" cellpadding="0" style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Header Sub-banner -->
          <tr>
            <td style="background-color: #074760; padding: 12px 24px; text-align: center; color: #ffffff; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase;">
              ${headerSubBannerLabel}
            </td>
          </tr>

          <!-- Main Email Content -->
          <tr>
            <td style="padding: 28px 24px; color: #374151; font-size: 14px; line-height: 1.6;">
              <p style="margin: 0 0 14px; font-size: 15px; font-weight: 700; color: #111827;">
                ${greeting}
              </p>

              ${customNotesSection}

              ${includeStatement ? `
              <!-- NetSuite-Style Statement Document Block -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 16px 0 20px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 18px; background-color: #ffffff;">
                <tr>
                  <td>
                    <!-- Top Statement Header: Company Info (Left) + Statement Meta (Right) -->
                    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 16px;">
                      <tr>
                        <td valign="top" style="width: 55%; font-size: 11px; color: #111827; line-height: 1.45;">
                          <div style="font-size: 15px; font-weight: 700; color: #111827; margin-bottom: 6px;">Mail Plus Pty Ltd</div>
                          <div>GPO Box 586</div>
                          <div>Sydney NSW 2001</div>
                          <div>Ph: 1300 65 65 95</div>
                          <div>Fax: 1300 65 65 94</div>
                          <div>Email: remittance@mailplus.com.au</div>
                          <div>ABN 45 609 801 194</div>
                        </td>
                        <td valign="top" style="width: 45%;">
                          <div style="font-size: 18px; font-weight: 700; color: #111827; margin-bottom: 12px;">Statement</div>
                          <table width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size: 12px; color: #111827;">
                            <tr>
                              <td style="padding: 3px 0; font-weight: 700;">Date</td>
                              <td style="padding: 3px 0; text-align: right;">${escapeHtml(statementDate)}</td>
                            </tr>
                            <tr>
                              <td style="padding: 3px 0; font-weight: 700;">Amount Due</td>
                              <td style="padding: 3px 0; text-align: right; font-weight: 700;">${formatStatementCurrency(aging.amountDue)}</td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>

                    <!-- Bill To Block -->
                    <div style="margin: 0 0 18px 40px; font-size: 12px; color: #111827; line-height: 1.45;">
                      <div style="font-weight: 700; margin-bottom: 2px;">Bill To</div>
                      <div>${escapeHtml(companyName)}</div>
                      ${accountNumber ? `<div>Account: ${escapeHtml(accountNumber)}</div>` : ''}
                      ${abn ? `<div>ABN: ${escapeHtml(abn)}</div>` : ''}
                    </div>

                    <!-- Statement Ledger Table -->
                    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; border: 1px solid #9ca3af; margin-bottom: 14px;">
                      <thead>
                        <tr style="background-color: #9ca3af; color: #ffffff;">
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: left; border-right: 1px solid #d1d5db;">Date</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: left; border-right: 1px solid #d1d5db;">Description</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: right; border-right: 1px solid #d1d5db;">Tax total</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: right; border-right: 1px solid #d1d5db;">Invoice Total</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: right; border-right: 1px solid #d1d5db;">Charge</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: right; border-right: 1px solid #d1d5db;">Payment</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: right; border-right: 1px solid #d1d5db;">Balance</th>
                          <th style="padding: 6px 8px; font-size: 10px; font-weight: 700; text-align: left;">Subcustomer/Project</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${statementRowsHtml}
                      </tbody>
                    </table>

                    <!-- Aging Summary Table -->
                    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="border-collapse: collapse; border: 1px solid #9ca3af; margin-bottom: 14px;">
                      <thead>
                        <tr style="background-color: #9ca3af; color: #ffffff;">
                          <th style="padding: 6px 8px; font-size: 11px; font-weight: 700; text-align: left;">Current</th>
                          <th style="padding: 6px 8px; font-size: 11px; font-weight: 700; text-align: left;">1-30 Days</th>
                          <th style="padding: 6px 8px; font-size: 11px; font-weight: 700; text-align: left;">31-60 Days</th>
                          <th style="padding: 6px 8px; font-size: 11px; font-weight: 700; text-align: left;">61-90 Days</th>
                          <th style="padding: 6px 8px; font-size: 11px; font-weight: 700; text-align: left;">Over 90 Days</th>
                          <th style="padding: 6px 8px; font-size: 11px; font-weight: 700; text-align: right;">Amount Due</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr style="background-color: #ffffff;">
                          <td style="padding: 8px; font-size: 12px; color: #111827; text-align: right;">${formatStatementNumber(aging.current)}</td>
                          <td style="padding: 8px; font-size: 12px; color: #111827; text-align: right;">${formatStatementNumber(aging.days1to30)}</td>
                          <td style="padding: 8px; font-size: 12px; color: #111827; text-align: right;">${formatStatementNumber(aging.days31to60)}</td>
                          <td style="padding: 8px; font-size: 12px; color: #111827; text-align: right;">${formatStatementNumber(aging.days61to90)}</td>
                          <td style="padding: 8px; font-size: 12px; color: #111827; text-align: right;">${formatStatementNumber(aging.over90)}</td>
                          <td style="padding: 8px; font-size: 13px; font-weight: 700; color: #111827; text-align: right;">${formatStatementCurrency(aging.amountDue)}</td>
                        </tr>
                      </tbody>
                    </table>

                    <div style="font-size: 11px; color: #374151; margin-top: 8px;">End of Statement</div>
                  </td>
                </tr>
              </table>
              ` : ''}

              ${selectedInvoicesSectionHtml}

              <!-- Payment & Remittance Information Box -->
              <div style="margin: 20px 0; padding: 16px 18px; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px;">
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
                <a href="mailto:remittance@mailplus.com.au" style="color: #095c7b; font-weight: 600; text-decoration: underline;">remittance@mailplus.com.au</a>.
              </p>

              <div style="margin-top: 20px; padding-top: 14px; border-top: 1px solid #e5e7eb; font-size: 13px; color: #4b5563;">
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
