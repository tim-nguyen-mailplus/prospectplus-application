import { ServiceSelection } from '@/lib/types';

export interface FranchiseeOutcomeEmailTemplateParams {
  outcome: 'Saved' | 'Cancelled' | 'Service Change';
  leadId: string;
  companyName: string;
  address?: string;
  greetingName?: string;
  franchiseeName?: string;
  saveStrategy?: string;
  savedDate?: string;
  services?: ServiceSelection[];
  saveNotes?: string;
  effectiveDate?: string;
  isFutureDated?: boolean;
  serviceChangeNotes?: string;
  cancellationTheme?: string;
  cancellationWhy?: string;
  cancellationReason?: string;
  cancellationDate?: string;
  trueServiceCancellationDate?: string;
  cancellationNotes?: string;
  processedBy?: string;
  baseUrl?: string;
}

export function buildFranchiseeOutcomeEmailContent(
  params: FranchiseeOutcomeEmailTemplateParams
): { subject: string; html: string } {
  const {
    outcome,
    leadId,
    companyName = 'Customer',
    address = 'Address on file',
    greetingName = 'Valued Team',
    franchiseeName = 'Assigned Territory',
    saveStrategy,
    savedDate,
    services,
    saveNotes,
    effectiveDate,
    isFutureDated,
    serviceChangeNotes,
    cancellationTheme,
    cancellationWhy,
    cancellationReason,
    cancellationDate,
    trueServiceCancellationDate,
    cancellationNotes,
    processedBy = 'Customer Success Team',
    baseUrl = 'https://prospect.mailplus.com.au',
  } = params;

  const cleanBaseUrl = baseUrl.replace(/\/$/, '');
  const companyDirectUrl = `${cleanBaseUrl}/companies/${leadId}`;
  const unsubscribeLink = `${cleanBaseUrl}/unsubscribe`;

  const isSaved = outcome === 'Saved';
  const isServiceChange = outcome === 'Service Change';
  const isScheduledServiceChange = isServiceChange && Boolean(isFutureDated);

  let subject = '';
  if (isSaved) {
    subject = `Customer Retained: ${companyName} - Save Outcome Confirmed`;
  } else if (isScheduledServiceChange) {
    subject = `Service Change Scheduled: ${companyName} - Effective ${effectiveDate || 'Future Date'}`;
  } else if (isServiceChange) {
    subject = `Service Change Completed: ${companyName} - Schedule Updated`;
  } else {
    subject = `Customer Cancellation: ${companyName} - Service Termination Notice`;
  }

  let servicesRowsHtml = '';
  if (services && services.length > 0) {
    servicesRowsHtml = services
      .map((s) => {
        const freq = Array.isArray(s.frequency)
          ? s.frequency.length > 0
            ? s.frequency.join(', ')
            : 'Adhoc'
          : s.frequency || 'Adhoc';
        const rate = s.rate !== undefined ? `$${Number(s.rate).toFixed(2)}` : '0.00';
        return `
          <tr>
            <td width="32" valign="top" style="padding: 4px 0; font-size: 14px; line-height: 1.5;">✓</td>
            <td valign="top" style="padding: 4px 0; font-size: 14px; line-height: 1.5; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <strong>${s.name}</strong> &mdash; ${freq} @ <span style="color: #095c7b; font-weight: 700;">${rate}</span> / trip
            </td>
          </tr>
        `;
      })
      .join('');
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <!-- Outer Wrapper Table -->
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <!-- Inner Box Table (600px Max) -->
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          
          <!-- Content Row -->
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi ${greetingName},
              </div>
              
              ${isSaved ? `
                <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                  We are pleased to inform you that customer <strong>${companyName}</strong> in your territory has been <span style="color: #10b981; font-weight: 700;">successfully saved</span> from cancellation and will continue receiving MailPlus services.
                </p>
              ` : isScheduledServiceChange ? `
                <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                  Please be advised that a future-dated service change for customer <strong>${companyName}</strong> in your territory has been <span style="color: #095c7b; font-weight: 700;">scheduled for ${effectiveDate || 'a future date'}</span>.
                </p>
              ` : isServiceChange ? `
                <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                  Please be advised that the service change request for customer <strong>${companyName}</strong> in your territory has been <span style="color: #095c7b; font-weight: 700;">processed and applied</span>.
                </p>
              ` : `
                <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                  Please be advised that customer <strong>${companyName}</strong> in your territory has <span style="color: #e11d48; font-weight: 700;">cancelled their services</span> with MailPlus.
                </p>
              `}
              
              <!-- Structured Details Box -->
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                    <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Company Name:</strong> ${companyName}</p>
                    <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Address:</strong> ${address}</p>
                    <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Franchise Territory:</strong> ${franchiseeName}</p>
                    <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Outcome:</strong> <span style="color: ${isSaved ? '#059669' : isServiceChange ? '#095c7b' : '#e11d48'}; font-weight: 700;">${isSaved ? 'Customer Retained (Saved)' : isScheduledServiceChange ? `Service Change Scheduled (Effective ${effectiveDate || 'Future Date'})` : isServiceChange ? 'Service Change Completed' : 'Service Cancelled'}</span></p>

                    <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0;" />

                    ${isSaved ? `
                      <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Saved / Effective Date:</strong> ${savedDate || new Date().toISOString().split('T')[0]}</p>
                      <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Retention Strategy:</strong> ${saveStrategy || 'Keep Existing Services & Pricing'}</p>
                      ${saveNotes ? `<p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Save Notes / Agreement:</strong> ${saveNotes}</p>` : ''}
                      
                      ${servicesRowsHtml ? `
                        <p style="margin: 12px 0 6px;"><strong style="color: #095c7b;">Active Service Schedule:</strong></p>
                        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 8px;">
                          ${servicesRowsHtml}
                        </table>
                      ` : ''}
                    ` : isServiceChange ? `
                      <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Effective Date:</strong> ${effectiveDate || savedDate || new Date().toISOString().split('T')[0]}</p>
                      ${serviceChangeNotes ? `<p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Resolution Notes:</strong> ${serviceChangeNotes}</p>` : ''}
                      
                      ${servicesRowsHtml ? `
                        <p style="margin: 12px 0 6px;"><strong style="color: #095c7b;">${isScheduledServiceChange ? `Scheduled Service Schedule (Effective ${effectiveDate || 'Future Date'}):` : 'Updated Active Service Schedule:'}</strong></p>
                        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 8px;">
                          ${servicesRowsHtml}
                        </table>
                      ` : ''}
                    ` : `
                      <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Final Service / True Stop Date:</strong> <span style="font-weight: 700; color: #e11d48;">${trueServiceCancellationDate || cancellationDate || 'Effective Immediately'}</span></p>
                      ${cancellationTheme ? `<p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Theme:</strong> ${cancellationTheme}</p>` : ''}
                      ${cancellationWhy ? `<p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Category:</strong> ${cancellationWhy}</p>` : ''}
                      <p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Reason:</strong> ${cancellationReason || 'Other'}</p>
                      ${cancellationNotes ? `<p style="margin: 0 0 8px;"><strong style="color: #095c7b;">Exit Notes / Feedback:</strong> ${cancellationNotes}</p>` : ''}
                    `}

                    <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0;" />
                    <p style="margin: 0;"><strong style="color: #095c7b;">Processed By:</strong> ${processedBy}</p>
                  </td>
                </tr>
              </table>

              <!-- Operational Instructions -->
              ${isSaved ? `
                <p style="margin: 16px 0; font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                  <strong>Action for Franchisee:</strong> Please continue providing scheduled pickup and delivery services for ${companyName} as normal.
                </p>
              ` : isServiceChange ? `
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; margin: 16px 0; padding: 14px;">
                  <tr>
                    <td style="font-size: 13px; color: #166534; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                      <strong>Action for Franchisee:</strong>
                      <p style="margin: 4px 0 0; color: #166534;">
                        ${isScheduledServiceChange
                          ? `Current services remain active until <strong>${effectiveDate || 'the scheduled effective date'}</strong>. Please prepare to update your daily run sheets and customer schedule from that date.`
                          : 'Please update your daily run sheets and customer schedule to reflect the updated active services above.'}
                      </p>
                    </td>
                  </tr>
                </table>
              ` : `
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; margin: 16px 0; padding: 14px;">
                  <tr>
                    <td style="font-size: 13px; color: #9f1239; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                      <strong>Action for Franchisee:</strong>
                      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 6px;">
                        <tr>
                          <td width="24" valign="top">•</td>
                          <td valign="top" style="color: #9f1239;">Continue servicing this customer up to and including the Final Service Date (<strong>${trueServiceCancellationDate || cancellationDate || 'today'}</strong>).</td>
                        </tr>
                        <tr>
                          <td width="24" valign="top">•</td>
                          <td valign="top" style="color: #9f1239;">Collect any MailPlus equipment, satchels, or stands on your final service run.</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              `}

              <!-- CTA Button Table -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${companyDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 26px; display: inline-block; font-weight: 600; background-color: #095c7b;">
                      View Customer in ProspectPlus &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Kind regards,
              </p>
              
              <p style="margin: 0; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong style="font-weight: 700; color: #2d3748;">ProspectPlus Customer Success Team</strong>
              </p>

            </td>
          </tr>

          <!-- Navy Blue Banner with MailPlus Logo -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img
                src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD"
                alt="MailPlus Logo"
                width="135"
                style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;"
              />
            </td>
          </tr>

          <!-- Standardized Legal & Brand Footer -->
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

  return { subject, html };
}
