import { AccountsEnquiry, WeeklyEnquiryReportMetrics } from './accounts-enquiry-types';
import { ENQUIRY_TYPE_LABELS, getStatusMetadata } from './accounts-enquiry-helper';

const MAILPLUS_LOGO_URL =
  'https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD';

function wrapInMailPlusEmailShell(bodyContentHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; }
      .email-padding { padding: 20px 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table role="presentation" class="email-container" align="center" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="${MAILPLUS_LOGO_URL}" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td class="email-padding" style="padding: 32px 30px; color: #1e293b; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              ${bodyContentHtml}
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
                Questions? Contact our Accounts team at <a href="mailto:accounts@mailplus.com.au" style="color: #095c7b; text-decoration: underline;">accounts@mailplus.com.au</a>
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

export interface EnquiryEmailParams {
  companyName: string;
  contactName?: string;
  currentRate?: number;
  offeredRate?: number;
  invoiceNumber?: string;
  customMessage?: string;
  senderName?: string;
  acceptUrl?: string;
  declineUrl?: string;
  acceptButtonLabel?: string;
  declineButtonLabel?: string;
}

export function buildStandardExplanationEmailHtml(params: EnquiryEmailParams): string {
  const greetingName = params.contactName?.trim() || 'there';
  const currentRate = params.currentRate ?? 32.8;

  const body = `
    <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Your Fuel Surcharge &amp; Invoicing Enquiry
    </h2>
    <p style="margin: 0 0 14px;">Hi ${greetingName},</p>
    <p style="margin: 0 0 14px;">
      Thank you for reaching out to the MailPlus Accounts team regarding ${params.companyName}${params.invoiceNumber ? ` (Invoice <strong>${params.invoiceNumber}</strong>)` : ''}.
    </p>
    ${params.customMessage ? `<p style="margin: 0 0 14px;">${params.customMessage}</p>` : ''}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 18px 0;">
      <tr>
        <td style="padding: 16px 18px; font-size: 14px; color: #334155;">
          <p style="margin: 0 0 8px; font-weight: 700; color: #0f172a;">How the MailPlus Fuel Surcharge Works</p>
          <p style="margin: 0 0 8px;">
            Our monthly fuel surcharge (currently <strong>${currentRate}%</strong>) reflects movements in national diesel and transport operating costs, ensuring your daily pickup and delivery service remains reliable without frequent changes to your base service rates.
          </p>
          <p style="margin: 0;">
            You can view the current and historical monthly rates anytime at
            <a href="https://mailplus.com.au/surcharges" style="color: #095c7b; text-decoration: underline;">mailplus.com.au/surcharges</a>.
          </p>
        </td>
      </tr>
    </table>
    <p style="margin: 0 0 14px;">
      If you have any further questions about your invoice, please reply directly to this email or call our Accounts team.
    </p>
    <p style="margin: 0;">
      Kind regards,<br />
      <strong>${params.senderName || 'MailPlus Accounts Team'}</strong>
    </p>
  `;

  return wrapInMailPlusEmailShell(body);
}

export function buildOffer228EmailHtml(params: EnquiryEmailParams): string {
  const greetingName = params.contactName?.trim() || 'there';
  const currentRate = params.currentRate ?? 32.8;
  const offeredRate = params.offeredRate ?? 22.8;
  const acceptLabel = params.acceptButtonLabel?.trim() || `Accept ${offeredRate}% Rate`;
  const declineLabel = params.declineButtonLabel?.trim() || 'Decline Offer';

  const actionButtonsHtml =
    params.acceptUrl || params.declineUrl
      ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin: 22px 0;">
      <tr>
        <td align="center">
          ${
            params.acceptUrl
              ? `<a href="${params.acceptUrl}" target="_blank" data-btn-label="${acceptLabel.replace(/"/g, '&quot;')}" style="display: inline-block; background-color: #15803d; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 700; padding: 12px 24px; border-radius: 6px; margin: 4px 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${acceptLabel}</a>`
              : ''
          }
          ${
            params.declineUrl
              ? `<a href="${params.declineUrl}" target="_blank" data-btn-label="${declineLabel.replace(/"/g, '&quot;')}" style="display: inline-block; background-color: #ffffff; color: #be123c; border: 1px solid #fda4af; text-decoration: none; font-size: 14px; font-weight: 600; padding: 11px 22px; border-radius: 6px; margin: 4px 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${declineLabel}</a>`
              : ''
          }
        </td>
      </tr>
    </table>`
      : '';

  const body = `
    <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Special Fuel Surcharge Rate Offer — ${offeredRate}%
    </h2>
    <p style="margin: 0 0 14px;">Hi ${greetingName},</p>
    <p style="margin: 0 0 14px;">
      Following our recent conversation regarding ${params.companyName}, we value your business and would like to offer a one-time reduction on your fuel surcharge rate.
    </p>
    ${params.customMessage ? `<p style="margin: 0 0 14px;">${params.customMessage}</p>` : ''}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; margin: 18px 0;">
      <tr>
        <td style="padding: 18px; font-size: 14px; color: #166534;">
          <p style="margin: 0 0 6px; font-size: 15px; font-weight: 700;">
            Your Offered Rate: ${offeredRate}% <span style="font-weight: 400; color: #15803d;">(reduced from ${currentRate}%)</span>
          </p>
          <p style="margin: 0;">
            Click below to accept or decline this offer, or simply <strong>reply &ldquo;YES&rdquo;</strong> to this email to accept.
          </p>
        </td>
      </tr>
    </table>
    ${actionButtonsHtml}
    <p style="margin: 0 0 14px; font-size: 13px; color: #475569;">
      Please note this is a one-time written offer for your account. Once confirmed, our Accounts team will update your rate and send you confirmation.
    </p>
    <p style="margin: 0;">
      Kind regards,<br />
      <strong>${params.senderName || 'MailPlus Accounts Team'}</strong>
    </p>
  `;

  return wrapInMailPlusEmailShell(body);
}

export function buildOfferAcceptedConfirmationEmailHtml(params: EnquiryEmailParams): string {
  const greetingName = params.contactName?.trim() || 'there';
  const offeredRate = params.offeredRate ?? 22.8;

  const body = `
    <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #15803d; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Fuel Surcharge Rate Updated to ${offeredRate}%
    </h2>
    <p style="margin: 0 0 14px;">Hi ${greetingName},</p>
    <p style="margin: 0 0 14px;">
      Thank you for confirming your acceptance. We have now updated the fuel surcharge rate for <strong>${params.companyName}</strong> to <strong>${offeredRate}%</strong>.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; margin: 18px 0;">
      <tr>
        <td style="padding: 16px 18px; font-size: 14px; color: #166534;">
          <strong>Confirmed Rate:</strong> ${offeredRate}%<br />
          <strong>Status:</strong> Applied to your account
        </td>
      </tr>
    </table>
    <p style="margin: 0 0 14px;">
      Thank you for continuing to partner with MailPlus. Please let us know if we can assist with anything else.
    </p>
    <p style="margin: 0;">
      Kind regards,<br />
      <strong>${params.senderName || 'MailPlus Accounts Team'}</strong>
    </p>
  `;

  return wrapInMailPlusEmailShell(body);
}

export function buildStaffRateUpdatedEmailHtml(enquiry: AccountsEnquiry, updatedBy: string): string {
  const body = `
    <h2 style="margin: 0 0 16px; font-size: 19px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Fuel Surcharge Rate Updated — ${enquiry.companyName}
    </h2>
    <p style="margin: 0 0 14px;">
      Please note that <strong>${enquiry.companyName}</strong> accepted the <strong>${enquiry.offeredFuelSurchargeRate}%</strong> fuel surcharge offer and their rate has been updated in ProspectPlus.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; margin: 16px 0; font-size: 13px;">
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700; width: 160px;">Customer</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0;">${enquiry.companyName} ${enquiry.netsuiteId ? `(NS: ${enquiry.netsuiteId})` : ''}</td>
      </tr>
      <tr>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700;">Franchisee</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0;">${enquiry.franchisee || 'Unassigned'}</td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700;">Previous Rate</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0;">${enquiry.currentFuelSurchargeRate}%</td>
      </tr>
      <tr>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700;">New Applied Rate</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; color: #15803d; font-weight: 700;">${enquiry.offeredFuelSurchargeRate}%</td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700;">Updated By</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0;">${updatedBy}</td>
      </tr>
    </table>
  `;

  return wrapInMailPlusEmailShell(body);
}

export function buildWeeklyEnquiriesReportEmailHtml(
  metrics: WeeklyEnquiryReportMetrics,
  periodLabel: string
): string {
  const concededRows =
    metrics.conceded.accounts.length === 0
      ? `<tr><td colspan="4" style="padding: 10px; text-align: center; color: #64748b; border: 1px solid #e2e8f0;">No concessions recorded this period.</td></tr>`
      : metrics.conceded.accounts
          .map(
            (acc) => `
          <tr>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0;">${acc.companyName}</td>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0;">${acc.franchisee}</td>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0;">${acc.previousRate}% &rarr; ${acc.appliedRate}%</td>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0; text-align: right;">$${acc.estimatedMonthlyConcession.toFixed(2)}/mo</td>
          </tr>`
          )
          .join('');

  const atRiskRows =
    metrics.atRisk.accounts.length === 0
      ? `<tr><td colspan="4" style="padding: 10px; text-align: center; color: #64748b; border: 1px solid #e2e8f0;">No accounts currently at risk.</td></tr>`
      : metrics.atRisk.accounts
          .map((acc) => {
            const meta = getStatusMetadata(acc.status);
            return `
          <tr>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0;">${acc.companyName}</td>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0;">${acc.owner}</td>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0;">${meta.label}</td>
            <td style="padding: 8px 10px; border: 1px solid #e2e8f0; text-align: right;">$${acc.monthlySpend.toFixed(2)}/mo</td>
          </tr>`;
          })
          .join('');

  const body = `
    <h2 style="margin: 0 0 6px; font-size: 20px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Weekly Accounts Enquiries Report
    </h2>
    <p style="margin: 0 0 18px; font-size: 13px; color: #64748b;">Period: ${periodLabel}</p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; margin-bottom: 20px; font-size: 13px;">
      <tr style="background-color: #f8fafc;">
        <td style="padding: 12px; border: 1px solid #e2e8f0;"><strong>Enquiries Received</strong><br /><span style="font-size: 18px; font-weight: 700; color: #0f172a;">${metrics.totalReceived}</span> (${metrics.byChannel.phone} Phone / ${metrics.byChannel.email} Email)</td>
        <td style="padding: 12px; border: 1px solid #e2e8f0;"><strong>Resolved at Full Rate</strong><br /><span style="font-size: 18px; font-weight: 700; color: #15803d;">${metrics.resolvedAtFullRate.count}</span> ($${metrics.resolvedAtFullRate.monthlyRevenueRetained.toFixed(2)}/mo retained)</td>
      </tr>
      <tr>
        <td style="padding: 12px; border: 1px solid #e2e8f0;"><strong>What We Have Conceded</strong><br /><span style="font-size: 18px; font-weight: 700; color: #b45309;">$${metrics.conceded.estimatedMonthlyConcession.toFixed(2)}/mo</span> (${metrics.conceded.count} accounts)</td>
        <td style="padding: 12px; border: 1px solid #e2e8f0;"><strong>What Is At Risk</strong><br /><span style="font-size: 18px; font-weight: 700; color: #be123c;">$${metrics.atRisk.totalMonthlySpendAtRisk.toFixed(2)}/mo</span> (${metrics.atRisk.count} accounts)</td>
      </tr>
    </table>

    <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #0f172a;">Conceded Accounts (22.8% Applied)</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; margin-bottom: 20px; font-size: 12px;">
      <thead>
        <tr style="background-color: #f1f5f9;">
          <th align="left" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Customer</th>
          <th align="left" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Franchisee</th>
          <th align="left" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Rate Change</th>
          <th align="right" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Est. Concession</th>
        </tr>
      </thead>
      <tbody>${concededRows}</tbody>
    </table>

    <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #be123c;">Accounts At Risk (Sarah &amp; Franchisee Queue)</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; font-size: 12px;">
      <thead>
        <tr style="background-color: #fff1f2;">
          <th align="left" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Customer</th>
          <th align="left" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Owner</th>
          <th align="left" style="padding: 8px 10px; border: 1px solid #e2e8f0;">Status</th>
          <th align="right" style="padding: 8px 10px; border: 1px solid #e2e8f0;">MRR At Risk</th>
        </tr>
      </thead>
      <tbody>${atRiskRows}</tbody>
    </table>
  `;

  return wrapInMailPlusEmailShell(body);
}

export function getDefaultEmailSubject(
  template: 'standard_explanation' | 'offer_22_8' | 'offer_accepted_confirmation',
  companyName: string,
  offeredRate = 22.8
): string {
  switch (template) {
    case 'standard_explanation':
      return `MailPlus Fuel Surcharge & Invoicing Enquiry — ${companyName}`;
    case 'offer_22_8':
      return `MailPlus Special Fuel Surcharge Offer (${offeredRate}%) — ${companyName}`;
    case 'offer_accepted_confirmation':
      return `Confirmed: Fuel Surcharge Updated to ${offeredRate}% — ${companyName}`;
  }
}

export function formatEnquiryTypeLabel(type: AccountsEnquiry['enquiryType']): string {
  return ENQUIRY_TYPE_LABELS[type] || 'Invoicing Enquiry';
}

export function buildFranchiseeChaseEmailHtml(params: {
  franchiseeName: string;
  companyName: string;
  contactName?: string;
  offeredRate: number;
  bodyText: string;
  senderName: string;
}): string {
  const escapedBody = params.bodyText
    .split('\n')
    .map((line) => line.trim())
    .map((line) => (line ? `<p style="margin: 0 0 12px;">${line}</p>` : ''))
    .join('');

  const body = `
    <h2 style="margin: 0 0 16px; font-size: 19px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Customer Follow-Up Required &mdash; ${params.companyName}
    </h2>
    ${escapedBody}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 16px 0;">
      <tr>
        <td style="padding: 14px 16px; font-size: 13px; color: #334155;">
          <strong>Customer:</strong> ${params.companyName}<br />
          <strong>Contact:</strong> ${params.contactName || 'N/A'}<br />
          <strong>Franchisee:</strong> ${params.franchiseeName}<br />
          <strong>Offered Fuel Surcharge Rate:</strong> ${params.offeredRate}%
        </td>
      </tr>
    </table>
    <p style="margin: 0;">
      Kind regards,<br />
      <strong>${params.senderName}</strong>
    </p>
  `;

  return wrapInMailPlusEmailShell(body);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildCustomEnquiryEmailHtml(params: {
  bodyText: string;
  senderName?: string;
}): string {
  const paragraphs = params.bodyText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #1e293b;">${escapeHtml(
          p
        ).replace(/\n/g, '<br />')}</p>`
    )
    .join('');

  const body = `
    ${paragraphs || '<p style="margin: 0 0 14px;">Thank you for contacting MailPlus Accounts.</p>'}
    ${
      params.senderName
        ? `<p style="margin: 18px 0 0; font-size: 15px; line-height: 1.6; color: #1e293b;">Kind regards,<br /><strong>${escapeHtml(params.senderName)}</strong></p>`
        : ''
    }
  `;

  return wrapInMailPlusEmailShell(body);
}

export function buildItTeamRateUpdateEmailHtml(params: {
  enquiry: AccountsEnquiry;
  newRate: number;
  confirmedBy: string;
  companyProfileUrl?: string;
}): string {
  const { enquiry, newRate, confirmedBy, companyProfileUrl } = params;
  const safeCompany = escapeHtml(enquiry.companyName);
  const safeFranchisee = escapeHtml(enquiry.franchisee || 'Unassigned');
  const safeConfirmedBy = escapeHtml(confirmedBy);
  const nsBadge = enquiry.netsuiteId ? ` (NS: ${escapeHtml(enquiry.netsuiteId)})` : '';

  const buttonHtml = companyProfileUrl
    ? `
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin: 22px 0 8px;">
        <tr>
          <td align="center" bgcolor="#095c7b" style="border-radius: 8px; background-color: #095c7b;">
            <a href="${escapeHtml(companyProfileUrl)}" target="_blank" style="display: inline-block; padding: 12px 22px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-size: 14px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 8px;">
              Open Company Profile in P+
            </a>
          </td>
        </tr>
      </table>
    `
    : '';

  const body = `
    <h2 style="margin: 0 0 14px; font-size: 19px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
      Action Required: Update Fuel Surcharge Rate in P+ &mdash; ${safeCompany}
    </h2>
    <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #1e293b;">
      Hi IT Team,
    </p>
    <p style="margin: 0 0 14px; font-size: 15px; line-height: 1.6; color: #1e293b;">
      A new fuel surcharge rate of <strong>${newRate}%</strong> has been confirmed for <strong>${safeCompany}</strong>. Please update the new rate on the company profile in ProspectPlus (P+).
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse: collapse; margin: 16px 0; font-size: 13px;">
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700; width: 160px; color: #334155;">Customer</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; color: #0f172a;">${safeCompany}${nsBadge}</td>
      </tr>
      <tr>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700; color: #334155;">Franchisee</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; color: #0f172a;">${safeFranchisee}</td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700; color: #334155;">Previous Rate</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; color: #0f172a;">${enquiry.currentFuelSurchargeRate}%</td>
      </tr>
      <tr>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700; color: #334155;">New Confirmed Rate</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; color: #15803d; font-weight: 700;">${newRate}%</td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; font-weight: 700; color: #334155;">Confirmed By</td>
        <td style="padding: 10px 12px; border: 1px solid #e2e8f0; color: #0f172a;">${safeConfirmedBy}</td>
      </tr>
    </table>
    ${buttonHtml}
  `;

  return wrapInMailPlusEmailShell(body);
}
