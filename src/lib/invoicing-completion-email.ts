import { sendPhysicalEmail } from '@/lib/email-dispatcher';

export interface UninvoicedCustomerReconciliation {
  companyId: string;
  companyName: string;
  entityId?: string;
  netsuiteId?: string;
  prospectPlusId?: string;
  action: 'no_services' | 'cancel' | 'accounts_assistance' | 'sales_followup';
  notes?: string;
  issueReason?: string;
  isMissingCustomer?: boolean;
  salesRepAssigned?: string;
  cancellationReason?: string;
  cancellationDate?: string;
  csRequestId?: string;
}

export interface InvoicingCompletionEmailData {
  franchiseeName: string;
  franchiseeId?: string;
  billingMonth: string; // e.g. "2026-10"
  billingMonthLabel: string; // e.g. "October 2026"
  submittedByName: string;
  submittedByEmail?: string;
  totalSignedCustomers: number;
  invoicedCustomersCount: number;
  totalInvoicedAmount: number;
  noServicesCustomers: UninvoicedCustomerReconciliation[];
  cancelledCustomers: UninvoicedCustomerReconciliation[];
  accountsAssistanceCustomers?: UninvoicedCustomerReconciliation[];
  salesFollowupCustomers?: UninvoicedCustomerReconciliation[];
  baseUrl?: string;
}

export async function sendInvoicingCompletionEmail(data: InvoicingCompletionEmailData) {
  try {
    const {
      franchiseeName,
      franchiseeId,
      billingMonth,
      billingMonthLabel,
      submittedByName,
      submittedByEmail,
      totalSignedCustomers,
      invoicedCustomersCount,
      totalInvoicedAmount,
      noServicesCustomers = [],
      cancelledCustomers = [],
      accountsAssistanceCustomers = [],
      salesFollowupCustomers = [],
      baseUrl: rawBaseUrl,
    } = data;

    const to = 'accounts@mailplus.com.au, Vira.Nathania@mailplus.com.au';
    const ccList: string[] = [];
    if (
      submittedByEmail &&
      submittedByEmail.includes('@') &&
      !['accounts@mailplus.com.au', 'vira.nathania@mailplus.com.au'].includes(
        submittedByEmail.trim().toLowerCase()
      )
    ) {
      ccList.push(submittedByEmail.trim());
    }
    const cc = ccList.length > 0 ? ccList.join(', ') : undefined;

    const baseUrl = (rawBaseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://prospect.mailplus.com.au').replace(/\/$/, '');
    const customerInvoicingUrl = `${baseUrl}/admin/customer-invoicing?month=${encodeURIComponent(billingMonth)}`;
    const csRequestsUrl = `${baseUrl}/customer-success/requests`;

    const subject =
      accountsAssistanceCustomers.length > 0
        ? `[Assistance Requested] Monthly Customer Invoicing Completed: ${franchiseeName} — ${billingMonthLabel}`
        : `Monthly Customer Invoicing Completed: ${franchiseeName} — ${billingMonthLabel}`;

    const escapeHtml = (str?: string | null) =>
      String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    // Build table rows for "No Services for Current Month"
    const noServicesRowsHtml =
      noServicesCustomers.length > 0
        ? noServicesCustomers
            .map(
              (c, idx) => `
                <tr>
                  <td width="32" valign="top" style="padding: 8px 6px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    ${idx + 1}.
                  </td>
                  <td valign="top" style="padding: 8px 6px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong style="color: #1a202c;">${escapeHtml(c.companyName)}</strong>
                    <span style="color: #718096; font-size: 12px;"> (ID: #${escapeHtml(c.entityId || c.netsuiteId || c.prospectPlusId || c.companyId)})</span>
                    ${
                      c.notes
                        ? `<div style="font-size: 12px; color: #4a5568; margin-top: 2px;">Note: ${escapeHtml(c.notes)}</div>`
                        : ''
                    }
                  </td>
                </tr>`
            )
            .join('')
        : `
          <tr>
            <td colspan="2" style="padding: 10px 6px; font-size: 13px; color: #718096; font-style: italic; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              None — No customers were marked as having no services for ${escapeHtml(billingMonthLabel)}.
            </td>
          </tr>`;

    // Build table rows for "Assistance from Accounts"
    const accountsAssistanceRowsHtml =
      accountsAssistanceCustomers.length > 0
        ? accountsAssistanceCustomers
            .map(
              (c, idx) => `
                <tr>
                  <td width="32" valign="top" style="padding: 8px 6px; border-bottom: 1px solid #fde68a; font-size: 13px; color: #b45309; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    ${idx + 1}.
                  </td>
                  <td valign="top" style="padding: 8px 6px; border-bottom: 1px solid #fde68a; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong style="color: #1a202c;">${escapeHtml(c.companyName)}</strong>
                    ${
                      c.isMissingCustomer
                        ? `<span style="color: #b45309; font-size: 11px; font-weight: 700;"> [MISSING / NOT LISTED IN PORTAL]</span>`
                        : `<span style="color: #718096; font-size: 12px;"> (ID: #${escapeHtml(c.entityId || c.netsuiteId || c.prospectPlusId || c.companyId)})</span>`
                    }
                    <div style="font-size: 12px; color: #b45309; margin-top: 2px;">
                      <strong>Issue:</strong> ${escapeHtml(c.issueReason || 'Assistance required from Accounts (missing customer or unable to raise invoice)')}
                    </div>
                    ${
                      c.notes
                        ? `<div style="font-size: 12px; color: #4a5568; margin-top: 2px;"><strong>Details:</strong> ${escapeHtml(c.notes)}</div>`
                        : ''
                    }
                  </td>
                </tr>`
            )
            .join('')
        : `
          <tr>
            <td colspan="2" style="padding: 10px 6px; font-size: 13px; color: #718096; font-style: italic; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              None — No Accounts assistance issues reported this month.
            </td>
          </tr>`;

    // Build table rows for "Follow-up from Sales"
    const salesFollowupRowsHtml =
      salesFollowupCustomers.length > 0
        ? salesFollowupCustomers
            .map(
              (c, idx) => `
                <tr>
                  <td width="32" valign="top" style="padding: 8px 6px; border-bottom: 1px solid #e9d8fd; font-size: 13px; color: #6b46c1; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    ${idx + 1}.
                  </td>
                  <td valign="top" style="padding: 8px 6px; border-bottom: 1px solid #e9d8fd; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong style="color: #1a202c;">${escapeHtml(c.companyName)}</strong>
                    <span style="color: #718096; font-size: 12px;"> (ID: #${escapeHtml(c.entityId || c.netsuiteId || c.prospectPlusId || c.companyId)})</span>
                    <div style="font-size: 12px; color: #553c9a; margin-top: 2px;">
                      <strong>Reason:</strong> ${escapeHtml(c.issueReason || 'Service has not yet started — requires Sales follow-up')}
                      ${c.salesRepAssigned ? ` &bull; <strong>Sales Rep:</strong> ${escapeHtml(c.salesRepAssigned)}` : ''}
                    </div>
                    ${
                      c.notes
                        ? `<div style="font-size: 12px; color: #4a5568; margin-top: 2px;"><strong>Notes:</strong> ${escapeHtml(c.notes)}</div>`
                        : ''
                    }
                  </td>
                </tr>`
            )
            .join('')
        : `
          <tr>
            <td colspan="2" style="padding: 10px 6px; font-size: 13px; color: #718096; font-style: italic; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              None — No customers were flagged for Sales follow-up this month.
            </td>
          </tr>`;

    // Build table rows for "Customers Flagged for Cancellation"
    const cancelledRowsHtml =
      cancelledCustomers.length > 0
        ? cancelledCustomers
            .map(
              (c, idx) => `
                <tr>
                  <td width="32" valign="top" style="padding: 8px 6px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #e53e3e; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    ${idx + 1}.
                  </td>
                  <td valign="top" style="padding: 8px 6px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong style="color: #1a202c;">${escapeHtml(c.companyName)}</strong>
                    <span style="color: #718096; font-size: 12px;"> (ID: #${escapeHtml(c.entityId || c.netsuiteId || c.prospectPlusId || c.companyId)})</span>
                    <div style="font-size: 12px; color: #c53030; margin-top: 2px;">
                      <strong>Reason:</strong> ${escapeHtml(c.cancellationReason || 'Requested during monthly invoicing reconciliation')}
                      ${c.cancellationDate ? ` &bull; <strong>Effective Date:</strong> ${escapeHtml(c.cancellationDate)}` : ''}
                    </div>
                    ${
                      c.notes
                        ? `<div style="font-size: 12px; color: #4a5568; margin-top: 2px;">Notes: ${escapeHtml(c.notes)}</div>`
                        : ''
                    }
                  </td>
                </tr>`
            )
            .join('')
        : `
          <tr>
            <td colspan="2" style="padding: 10px 6px; font-size: 13px; color: #718096; font-style: italic; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              None — No customers were flagged for cancellation this month.
            </td>
          </tr>`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Monthly Customer Invoicing Completed</title>
  <style>
    @media screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
      }
      .content-cell {
        padding: 24px 16px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Body Content -->
          <tr>
            <td class="content-cell" style="padding: 36px 32px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Monthly Customer Invoicing Completed
              </h2>
              
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Franchisee <strong>${escapeHtml(franchiseeName)}</strong>${franchiseeId ? ` (ID: ${escapeHtml(franchiseeId)})` : ''} has completed their customer invoicing and account reconciliation for <strong>${escapeHtml(billingMonthLabel)}</strong>.
              </p>

              <!-- Summary Box -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0 0 24px; padding: 16px;">
                <tr>
                  <td style="font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.7;">
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Franchisee Territory:</strong> ${escapeHtml(franchiseeName)}${franchiseeId ? ` (#${escapeHtml(franchiseeId)})` : ''}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Billing Period:</strong> ${escapeHtml(billingMonthLabel)}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Submitted By:</strong> ${escapeHtml(submittedByName)}${submittedByEmail ? ` (${escapeHtml(submittedByEmail)})` : ''}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Total Signed Customers:</strong> ${totalSignedCustomers}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Customers Invoiced:</strong> ${invoicedCustomersCount}${totalInvoicedAmount > 0 ? ` (Total Billed: $${totalInvoicedAmount.toFixed(2)} AUD)` : ''}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">No Services for ${escapeHtml(billingMonthLabel)}:</strong> ${noServicesCustomers.length}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #b45309;">Assistance from Accounts Requested:</strong> ${accountsAssistanceCustomers.length}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #553c9a;">Follow-up from Sales Requested:</strong> ${salesFollowupCustomers.length}</p>
                    <p style="margin: 0;"><strong style="color: #c53030;">Flagged for Cancellation (CS Request Created):</strong> ${cancelledCustomers.length}</p>
                  </td>
                </tr>
              </table>

              <!-- Section 1: Customers with No Services for the Month -->
              <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                1. Customers with No Services for ${escapeHtml(billingMonthLabel)} (${noServicesCustomers.length})
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0 0 24px; padding: 8px 12px;">
                ${noServicesRowsHtml}
              </table>

              <!-- Section 2: Customers Requiring Assistance from Accounts -->
              <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #b45309; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                2. Assistance from Accounts Required — Missing Customer / Invoicing Issue (${accountsAssistanceCustomers.length})
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; margin: 0 0 24px; padding: 8px 12px;">
                ${accountsAssistanceRowsHtml}
              </table>

              <!-- Section 3: Customers Requiring Follow-up from Sales -->
              <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #553c9a; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                3. Follow-up from Sales — Service Not Yet Started (${salesFollowupCustomers.length})
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #faf5ff; border: 1px solid #e9d8fd; border-radius: 8px; margin: 0 0 24px; padding: 8px 12px;">
                ${salesFollowupRowsHtml}
              </table>

              <!-- Section 4: Customers Flagged for Cancellation -->
              <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #c53030; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                4. Customers Flagged for Cancellation — Sent to CS Requests (${cancelledCustomers.length})
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #fff5f5; border: 1px solid #fed7d7; border-radius: 8px; margin: 0 0 24px; padding: 8px 12px;">
                ${cancelledRowsHtml}
              </table>

              <!-- Action Buttons -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 16px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b; padding-right: 10px;">
                    <a href="${customerInvoicingUrl}" target="_blank" style="font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 20px; display: inline-block; font-weight: 600; background-color: #095c7b;">
                      View Customer Invoicing &rarr;
                    </a>
                  </td>
                  ${
                    cancelledCustomers.length > 0
                      ? `<td width="12"></td>
                         <td align="center" style="border-radius: 6px; background-color: #c53030;">
                           <a href="${csRequestsUrl}" target="_blank" style="font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 20px; display: inline-block; font-weight: 600; background-color: #c53030;">
                             Open CS Requests (${cancelledCustomers.length}) &rarr;
                           </a>
                         </td>`
                      : ''
                  }
                </tr>
              </table>

              <p style="margin: 20px 0 4px; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                ProspectPlus Customer Invoicing System
              </p>
            </td>
          </tr>

          <!-- Standardized Brand and Legal Footer -->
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
                <a href="${baseUrl}/unsubscribe" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return await sendPhysicalEmail({
      to,
      cc,
      subject,
      html,
      skipTracking: true,
      customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
    });
  } catch (error: any) {
    console.error('[Invoicing Completion Email Error]:', error);
    return { success: false, simulated: false, error: error?.message || 'Failed to send completion email' };
  }
}

export interface SalesFollowupInvoicingEmailData {
  toEmails: string[];
  ccEmails?: string[];
  franchiseeName: string;
  franchiseeId?: string;
  billingMonth: string;
  billingMonthLabel: string;
  submittedByName: string;
  submittedByEmail?: string;
  customers: UninvoicedCustomerReconciliation[];
  baseUrl?: string;
}

export async function sendSalesFollowupInvoicingEmail(data: SalesFollowupInvoicingEmailData) {
  try {
    const {
      toEmails = [],
      ccEmails = [],
      franchiseeName,
      franchiseeId,
      billingMonthLabel,
      submittedByName,
      submittedByEmail,
      customers = [],
      baseUrl: rawBaseUrl,
    } = data;

    if (customers.length === 0) {
      return { success: true, simulated: true };
    }

    const validTo = Array.from(
      new Set(toEmails.filter((e) => e && e.includes('@')).map((e) => e.trim()))
    );
    const primaryTo = validTo.length > 0 ? validTo.join(', ') : 'accounts@mailplus.com.au';

    const validCc = Array.from(
      new Set(
        [
          ...ccEmails,
          submittedByEmail || '',
          validTo.length > 0 ? 'accounts@mailplus.com.au' : '',
        ]
          .filter((e) => e && e.includes('@'))
          .map((e) => e.trim())
      )
    );
    const cc = validCc.length > 0 ? validCc.join(', ') : undefined;

    const baseUrl = (
      rawBaseUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospect.mailplus.com.au'
    ).replace(/\/$/, '');

    const escapeHtml = (str?: string | null) =>
      String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const subject = `Sales Follow-up Required (Service Not Started): ${franchiseeName} — ${billingMonthLabel} Invoicing`;

    const customerRowsHtml = customers
      .map((c, idx) => {
        const companyLink = `${baseUrl}/companies/${encodeURIComponent(c.companyId)}`;
        return `
          <tr>
            <td width="32" valign="top" style="padding: 10px 6px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              ${idx + 1}.
            </td>
            <td valign="top" style="padding: 10px 6px; border-bottom: 1px solid #edf2f7; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <a href="${companyLink}" target="_blank" style="color: #095c7b; font-weight: 700; text-decoration: underline;">${escapeHtml(c.companyName)}</a>
              <span style="color: #718096; font-size: 12px;"> (ID: #${escapeHtml(c.entityId || c.netsuiteId || c.prospectPlusId || c.companyId)})</span>
              <div style="font-size: 12px; color: #553c9a; margin-top: 2px;">
                <strong>Status:</strong> ${escapeHtml(c.issueReason || 'Service has not yet started — needs Sales follow-up')}
                ${c.salesRepAssigned ? ` &bull; <strong>Assigned Sales Rep:</strong> ${escapeHtml(c.salesRepAssigned)}` : ''}
              </div>
              ${
                c.notes
                  ? `<div style="font-size: 12px; color: #4a5568; margin-top: 2px;"><strong>Franchisee Note:</strong> ${escapeHtml(c.notes)}</div>`
                  : ''
              }
            </td>
          </tr>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Sales Follow-up Required — Service Not Started</title>
  <style>
    @media screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
      }
      .content-cell {
        padding: 24px 16px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Body Content -->
          <tr>
            <td class="content-cell" style="padding: 36px 32px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Sales Follow-up Required: Service Not Yet Started
              </h2>
              
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                During <strong>${escapeHtml(billingMonthLabel)}</strong> customer invoicing reconciliation, Franchisee <strong>${escapeHtml(franchiseeName)}</strong>${franchiseeId ? ` (#${escapeHtml(franchiseeId)})` : ''} flagged the following signed customer${customers.length === 1 ? '' : 's'} as requiring <strong>Follow-up from Sales</strong> because the service has not yet commenced.
              </p>

              <!-- Customers Table -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #faf5ff; border: 1px solid #e9d8fd; border-radius: 8px; margin: 0 0 24px; padding: 8px 12px;">
                ${customerRowsHtml}
              </table>

              <p style="margin: 0 0 20px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong>Submitted By:</strong> ${escapeHtml(submittedByName)}${submittedByEmail ? ` (${escapeHtml(submittedByEmail)})` : ''}<br />
                Please follow up with the customer to confirm their service commencement date and update the company record in ProspectPlus.
              </p>

              <p style="margin: 20px 0 4px; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                ProspectPlus Customer Invoicing System
              </p>
            </td>
          </tr>

          <!-- Standardized Brand and Legal Footer -->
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
                <a href="${baseUrl}/unsubscribe" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return await sendPhysicalEmail({
      to: primaryTo,
      cc,
      subject,
      html,
      skipTracking: true,
      customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
    });
  } catch (error: any) {
    console.error('[Sales Follow-up Invoicing Email Error]:', error);
    return {
      success: false,
      simulated: false,
      error: error?.message || 'Failed to send sales follow-up email',
    };
  }
}

export interface InvoicingReminderEmailData {
  toEmail: string;
  ccEmails?: string[];
  franchiseeName: string;
  franchiseeId?: string;
  billingMonth: string; // e.g. "2026-10"
  billingMonthLabel: string; // e.g. "October 2026"
  totalSignedCustomers?: number;
  invoicedCustomersCount?: number;
  uninvoicedCustomersCount?: number;
  totalInvoicedAmount?: number;
  remindedByName?: string;
  customMessage?: string;
  baseUrl?: string;
}

export async function sendInvoicingReminderEmail(data: InvoicingReminderEmailData) {
  try {
    const {
      toEmail,
      ccEmails = [],
      franchiseeName,
      franchiseeId,
      billingMonth,
      billingMonthLabel,
      totalSignedCustomers = 0,
      invoicedCustomersCount = 0,
      uninvoicedCustomersCount = Math.max(0, totalSignedCustomers - invoicedCustomersCount),
      totalInvoicedAmount = 0,
      remindedByName,
      customMessage,
      baseUrl: rawBaseUrl,
    } = data;

    const baseUrl = (
      rawBaseUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospect.mailplus.com.au'
    ).replace(/\/$/, '');

    const customerInvoicingUrl = `${baseUrl}/admin/customer-invoicing?month=${encodeURIComponent(
      billingMonth
    )}`;
    const completeNowUrl = `${baseUrl}/admin/customer-invoicing?month=${encodeURIComponent(
      billingMonth
    )}&complete=true`;

    const escapeHtml = (str?: string | null) =>
      String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const allInvoiced = totalSignedCustomers > 0 && uninvoicedCustomersCount === 0;
    const subject = allInvoiced
      ? `Action Required: Mark ${billingMonthLabel} Customer Invoicing as Completed (${franchiseeName})`
      : `Reminder: Complete ${billingMonthLabel} Customer Invoicing — ${franchiseeName}`;

    const cc = ccEmails.filter((e) => e && e.includes('@')).join(', ') || undefined;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Monthly Customer Invoicing Reminder</title>
  <style>
    @media screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
      }
      .content-cell {
        padding: 24px 16px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          
          <!-- Brand Navy Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Body Content -->
          <tr>
            <td class="content-cell" style="padding: 36px 32px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Action Required: Mark ${escapeHtml(billingMonthLabel)} Invoicing as Completed
              </h2>
              
              <p style="margin: 0 0 16px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Hi <strong>${escapeHtml(franchiseeName)}</strong>,
              </p>

              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Our records show that monthly customer invoicing for <strong>${escapeHtml(billingMonthLabel)}</strong> has not yet been marked as <strong>Completed</strong> in ProspectPlus. Clicking <strong>&ldquo;Complete Invoicing for ${escapeHtml(billingMonthLabel)}&rdquo;</strong> is a mandatory monthly step so Accounts can finalize your territory billing.
              </p>

              ${
                customMessage
                  ? `<table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; margin: 0 0 20px; padding: 14px;">
                      <tr>
                        <td style="font-size: 13px; color: #92400e; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                          <strong>Note from ${escapeHtml(remindedByName || 'MailPlus Accounts')}:</strong><br />
                          ${escapeHtml(customMessage)}
                        </td>
                      </tr>
                    </table>`
                  : ''
              }

              <!-- Live Territory Snapshot Box -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0 0 24px; padding: 16px;">
                <tr>
                  <td style="font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.7;">
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Franchisee Territory:</strong> ${escapeHtml(franchiseeName)}${franchiseeId ? ` (#${escapeHtml(franchiseeId)})` : ''}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Billing Period:</strong> ${escapeHtml(billingMonthLabel)}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Monthly Completion Status:</strong> <span style="color: #d97706; font-weight: 700;">PENDING COMPLETION</span></p>
                    ${
                      totalSignedCustomers > 0
                        ? `<p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Signed Customers Invoiced:</strong> ${invoicedCustomersCount} of ${totalSignedCustomers}${totalInvoicedAmount > 0 ? ` ($${totalInvoicedAmount.toFixed(2)} AUD)` : ''}</p>
                           <p style="margin: 0;"><strong style="color: #095c7b;">Customers Remaining / To Reconcile:</strong> ${uninvoicedCustomersCount}</p>`
                        : ''
                    }
                  </td>
                </tr>
              </table>

              <!-- Mandatory Checklist Steps (Table-Based Bullets) -->
              <p style="margin: 0 0 10px; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                How to Complete Your Monthly Invoicing:
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 0 0 24px;">
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 14px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    1.
                  </td>
                  <td valign="top" style="padding: 6px 0; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong>Submit Active Customer Invoices:</strong> Review your signed customers for ${escapeHtml(billingMonthLabel)} and submit any remaining invoices.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 14px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    2.
                  </td>
                  <td valign="top" style="padding: 6px 0; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong>Reconcile Uninvoiced Customers:</strong> Click <strong>&ldquo;Complete Invoicing for ${escapeHtml(billingMonthLabel)}&rdquo;</strong> and mark any uninvoiced customers as <em>No Services for Month</em>, <em>Assistance from Accounts</em>, <em>Follow-up from Sales</em>, or <em>Need to Cancel</em>.
                  </td>
                </tr>
                <tr>
                  <td width="32" valign="top" style="padding: 6px 0; font-size: 14px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    3.
                  </td>
                  <td valign="top" style="padding: 6px 0; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                    <strong>Confirm &amp; Notify Accounts:</strong> Submit the dialog to lock your monthly reconciliation and automatically notify <strong>accounts@mailplus.com.au</strong>.
                  </td>
                </tr>
              </table>

              <!-- Action Buttons -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 16px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${completeNowUrl}" target="_blank" style="font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 20px; display: inline-block; font-weight: 700; background-color: #095c7b;">
                      Complete ${escapeHtml(billingMonthLabel)} Invoicing Now &rarr;
                    </a>
                  </td>
                  <td width="12"></td>
                  <td align="center" style="border-radius: 6px; background-color: #f1f5f9; border: 1px solid #cbd5e1;">
                    <a href="${customerInvoicingUrl}" target="_blank" style="font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #095c7b; text-decoration: none; border-radius: 6px; padding: 11px 18px; display: inline-block; font-weight: 600;">
                      Open Invoicing Portal
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 20px 0 4px; font-size: 14px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                MailPlus Accounts &amp; ProspectPlus Team
              </p>
            </td>
          </tr>

          <!-- Standardized Brand and Legal Footer -->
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
                <a href="${baseUrl}/unsubscribe" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return await sendPhysicalEmail({
      to: toEmail,
      cc,
      subject,
      html,
      skipTracking: true,
      customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
    });
  } catch (error: any) {
    console.error('[Invoicing Reminder Email Error]:', error);
    return {
      success: false,
      simulated: false,
      error: error?.message || 'Failed to send reminder email',
    };
  }
}


