import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { calculateMonthlyValue } from '@/lib/mrr';
import type { ServiceSelection } from '@/lib/types';

export interface CompanyProfileServiceChangeEmailParams {
  leadId: string;
  companyName: string;
  previousServices?: ServiceSelection[];
  updatedServices: ServiceSelection[];
  effectiveDate?: string;
  isFutureDated?: boolean;
  changedByName?: string;
  changedByEmail?: string;
  baseUrl?: string;
}

const IT_EMAIL = 'mailplusit@mailplus.com.au';

function escapeHtml(value: any): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatFrequency(freq: any): string {
  if (Array.isArray(freq)) {
    return freq.length > 0 ? freq.join(', ') : 'Adhoc';
  }
  return freq ? String(freq) : 'Adhoc';
}

function formatRate(rate: any, rateType?: string): string {
  const num = Number(rate);
  const formatted = Number.isFinite(num) ? `$${num.toFixed(2)}` : '$0.00';
  return rateType === 'monthly' ? `${formatted} / mo` : `${formatted} / service`;
}

function normalizeNameKey(s: Partial<ServiceSelection>): string {
  return String(s.name || (s as any).service || s.id || '')
    .trim()
    .toLowerCase();
}

/**
 * Sends an email to MailPlus IT (mailplusit@mailplus.com.au), CC'ing the user
 * who made the change, whenever services or rates are updated directly on a
 * Company / Lead profile page.
 */
export async function sendCompanyProfileServiceChangeItEmail(
  params: CompanyProfileServiceChangeEmailParams
): Promise<{ success: boolean; simulated?: boolean; skipped?: boolean; reason?: string }> {
  try {
    const {
      leadId,
      companyName,
      previousServices = [],
      updatedServices = [],
      effectiveDate,
      isFutureDated = false,
      changedByName,
      changedByEmail,
      baseUrl: rawBaseUrl,
    } = params;

    if (!leadId) {
      return { success: false, reason: 'leadId is required' };
    }

    const prevMap = new Map<string, ServiceSelection>();
    for (const s of previousServices) {
      const key = normalizeNameKey(s);
      if (key) prevMap.set(key, s);
    }

    const nextMap = new Map<string, ServiceSelection>();
    for (const s of updatedServices) {
      const key = normalizeNameKey(s);
      if (key) nextMap.set(key, s);
    }

    const changeLines: string[] = [];

    for (const [key, nextSvc] of nextMap.entries()) {
      const prevSvc = prevMap.get(key);
      if (!prevSvc) {
        changeLines.push(
          `Added <strong>${escapeHtml(nextSvc.name)}</strong> (${escapeHtml(formatFrequency(nextSvc.frequency))} @ ${escapeHtml(formatRate(nextSvc.rate, nextSvc.rateType))})`
        );
        continue;
      }

      const prevRate = Number(prevSvc.rate ?? 0);
      const nextRate = Number(nextSvc.rate ?? 0);
      const prevFreq = formatFrequency(prevSvc.frequency);
      const nextFreq = formatFrequency(nextSvc.frequency);
      const prevType = prevSvc.rateType || 'per_service';
      const nextType = nextSvc.rateType || 'per_service';

      const svcDiffs: string[] = [];
      if (Math.abs(prevRate - nextRate) > 0.005 || prevType !== nextType) {
        svcDiffs.push(
          `Rate: ${escapeHtml(formatRate(prevRate, prevType))} &rarr; <strong>${escapeHtml(formatRate(nextRate, nextType))}</strong>`
        );
      }
      if (prevFreq !== nextFreq) {
        svcDiffs.push(`Frequency: ${escapeHtml(prevFreq)} &rarr; <strong>${escapeHtml(nextFreq)}</strong>`);
      }

      if (svcDiffs.length > 0) {
        changeLines.push(
          `Updated <strong>${escapeHtml(nextSvc.name)}</strong>: ${svcDiffs.join(' | ')}`
        );
      }
    }

    for (const [key, prevSvc] of prevMap.entries()) {
      if (!nextMap.has(key)) {
        changeLines.push(
          `Removed <strong>${escapeHtml(prevSvc.name)}</strong> (was ${escapeHtml(formatFrequency(prevSvc.frequency))} @ ${escapeHtml(formatRate(prevSvc.rate, prevSvc.rateType))})`
        );
      }
    }

    if (changeLines.length === 0) {
      return { success: true, skipped: true, reason: 'No service or rate changes detected' };
    }

    const previousMrr = calculateMonthlyValue({ services: previousServices, customerStatus: 'Won' }, true);
    const newMrr = calculateMonthlyValue({ services: updatedServices, customerStatus: 'Won' }, true);

    const baseUrl = (
      rawBaseUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://prospect.mailplus.com.au'
    ).replace(/\/$/, '');
    const companyProfileUrl = `${baseUrl}/companies/${encodeURIComponent(leadId)}`;
    const unsubscribeLink = `${baseUrl}/unsubscribe`;

    const cleanAuthorEmail = String(changedByEmail || '').trim();
    const cleanAuthorName = String(changedByName || cleanAuthorEmail || 'ProspectPlus User').trim();
    const cc =
      cleanAuthorEmail && cleanAuthorEmail.toLowerCase() !== IT_EMAIL
        ? cleanAuthorEmail
        : undefined;
    const customFrom = cleanAuthorEmail
      ? `${cleanAuthorName} <${cleanAuthorEmail}>`
      : undefined;

    const safeCompany = escapeHtml(companyName || 'Customer');
    const safeAuthor = escapeHtml(cleanAuthorName);
    const safeAuthorEmail = escapeHtml(cleanAuthorEmail);
    const effectiveDisplay = escapeHtml(effectiveDate || new Date().toISOString().split('T')[0]);
    const statusLabel = isFutureDated
      ? `Scheduled for ${effectiveDisplay}`
      : `Applied Immediately (Effective ${effectiveDisplay})`;

    const subject = isFutureDated
      ? `Service Change Scheduled (Company Profile): ${companyName || 'Customer'} – Effective ${effectiveDate || 'Future Date'}`
      : `Service / Rate Updated (Company Profile): ${companyName || 'Customer'}`;

    const changesRowsHtml = changeLines
      .map(
        (line) => `
          <tr>
            <td width="24" valign="top" style="padding: 4px 0; font-size: 14px; line-height: 1.5; color: #095c7b; font-weight: 700;">&bull;</td>
            <td valign="top" style="padding: 4px 0; font-size: 14px; line-height: 1.5; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              ${line}
            </td>
          </tr>
        `
      )
      .join('');

    const updatedServicesRowsHtml =
      updatedServices.length > 0
        ? updatedServices
            .map(
              (s) => `
                <tr>
                  <td width="24" valign="top" style="padding: 3px 0; font-size: 13px; line-height: 1.5; color: #059669;">&#10003;</td>
                  <td valign="top" style="padding: 3px 0; font-size: 13px; line-height: 1.5; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <strong>${escapeHtml(s.name)}</strong> &mdash; ${escapeHtml(formatFrequency(s.frequency))} @ ${escapeHtml(formatRate(s.rate, s.rateType))}
                  </td>
                </tr>
              `
            )
            .join('')
        : `
          <tr>
            <td colspan="2" style="padding: 3px 0; font-size: 13px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              No active services configured.
            </td>
          </tr>
        `;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .email-container { width: 100% !important; }
      .content-cell { padding: 28px 20px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td class="content-cell" style="padding: 40px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 14px; font-size: 20px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Company Profile Service Update
              </h2>
              <p style="margin: 0 0 18px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi MailPlus IT Team,
              </p>
              <p style="margin: 0 0 20px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Services or rates were updated directly on the Company Profile for <strong>${safeCompany}</strong> by <strong>${safeAuthor}</strong>${safeAuthorEmail ? ` (${safeAuthorEmail})` : ''}.
              </p>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0 0 20px;">
                <tr>
                  <td style="padding: 16px 20px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Company:</strong> ${safeCompany} (ID: ${escapeHtml(leadId)})</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Status:</strong> ${statusLabel}</p>
                    <p style="margin: 0;"><strong style="color: #095c7b;">MRR Impact:</strong> $${previousMrr.toFixed(2)}/mo &rarr; <strong>$${newMrr.toFixed(2)}/mo</strong></p>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Summary of Changes
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin: 0 0 20px;">
                ${changesRowsHtml}
              </table>

              <p style="margin: 0 0 8px; font-size: 14px; font-weight: 700; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                ${isFutureDated ? `Scheduled Service Configuration (Effective ${effectiveDisplay})` : 'Updated Active Service Configuration'}
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 0 0 24px;">
                <tr>
                  <td style="padding: 14px 18px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      ${updatedServicesRowsHtml}
                    </table>
                  </td>
                </tr>
              </table>

              <table border="0" cellpadding="0" cellspacing="0" style="margin: 0 0 24px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${companyProfileUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 11px 22px; display: inline-block; font-weight: 600; background-color: #095c7b;">
                      View Company Profile &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 4px; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 14px; color: #2d3748; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                ProspectPlus System
              </p>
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

    return await sendPhysicalEmail({
      to: IT_EMAIL,
      cc,
      subject,
      html,
      leadId,
      customFrom,
    });
  } catch (error: any) {
    console.error('[sendCompanyProfileServiceChangeItEmail] Error:', error);
    return {
      success: false,
      reason: error?.message || 'Failed to send company profile service change email',
    };
  }
}
