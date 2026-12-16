import { NextResponse } from 'next/server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { sendCancellationNotificationEmail } from '@/lib/cancellation-email';
import { sendFranchiseeCancellationOutcomeEmail } from '@/lib/cancellation-franchisee-email';
import { sendLeadSignupItNotificationEmail } from '@/lib/signup-it-email';
import { sendCsFuelSurchargeItEmail } from '@/lib/cs-fuel-surcharge-it-email';
import { sendResellBillingItEmail } from '@/lib/resell-it-email';
import { sendCompanyProfileServiceChangeItEmail } from '@/lib/company-service-change-email';
import { requireUser } from '@/lib/api-auth';

export async function POST(request: Request) {
  const authResult = await requireUser(request, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await request.json();
    const { type, payload } = body;

    const origin = request.headers.get('origin') || request.headers.get('referer') || 'https://prospect.mailplus.com.au';
    const baseUrl = origin.replace(/\/$/, '');

    if (type === 'lead_signed_up_it_notification') {
      const res = await sendLeadSignupItNotificationEmail({
        ...(payload || {}),
        baseUrl,
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'cs_fuel_surcharge_update_it') {
      const res = await sendCsFuelSurchargeItEmail({
        ...(payload || {}),
        baseUrl,
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'resell_billing_update_it') {
      const res = await sendResellBillingItEmail({
        ...(payload || {}),
        baseUrl,
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'company_profile_service_change') {
      const res = await sendCompanyProfileServiceChangeItEmail({
        ...(payload || {}),
        baseUrl,
      });
      return NextResponse.json({ ...res });
    }

    if (
      type === 'franchisee_cancellation_outcome' ||
      type === 'cancellation_outcome_franchisee' ||
      type === 'service_change_outcome' ||
      type === 'cs_request_outcome'
    ) {
      const res = await sendFranchiseeCancellationOutcomeEmail({
        ...(payload || {}),
        baseUrl,
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'cancellation_request') {
      const res = await sendCancellationNotificationEmail({
        ...(payload || {}),
        baseUrl,
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'lead_assignment_request') {
      const { leadId, companyName, currentAssignee, requesterName, requesterEmail, requestNotes } = payload || {};
      const recipients = ['luke.forbes@mailplus.com.au', 'aleyna.harnett@mailplus.com.au'].join(',');
      const leadDirectUrl = `${baseUrl}/leads?id=${leadId || ''}`;
      const subject = `Lead Assignment Request: ${companyName || 'Lead'} (Requested by ${requesterName || 'AM'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lead Assignment Request</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px;">
                Hi Luke &amp; Aleyna,
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748;">
                Account Manager <strong>${requesterName || 'Unknown AM'}</strong> has submitted a request to be assigned lead <strong>${companyName || 'N/A'}</strong>.
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568;">
                    <p style="margin: 0 0 8px;"><strong>Lead Name:</strong> ${companyName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Currently Assigned To:</strong> ${currentAssignee || 'Unassigned'}</p>
                    <p style="margin: 0 0 8px;"><strong>Requested By:</strong> ${requesterName || 'Unknown'} (${requesterEmail || 'N/A'})</p>
                    <p style="margin: 0;"><strong>Request Notes:</strong> ${requestNotes || 'No notes provided'}</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${leadDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View &amp; Reassign Lead
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748;">Kind regards,</p>
              <p style="margin: 0; font-size: 15px; color: #2d3748;"><strong style="font-weight: 700;">ProspectPlus System</strong></p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; line-height: 1.5;">
              <p style="margin: 0 0 6px;"><strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
              <p style="margin: 0 0 15px;">Powered by MailPlus Australia</p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0;">&copy; 2026 MailPlus. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: recipients,
        subject,
        html,
        leadId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'address_change_request') {
      const { companyId, companyName, currentAddress, requestedAddress, requesterName, requesterEmail, notes } = payload || {};
      const recipients = 'mailplusit@mailplus.com.au';
      const customerDirectUrl = `${baseUrl}/signed-customers?companyId=${companyId || ''}`;
      const subject = `Address Change Request: ${companyName || 'Signed Customer'} (Submitted by ${requesterName || 'User'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Address Change Request</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px;">
                Hi MailPlus IT Team,
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748;">
                An address change request has been submitted for signed customer <strong>${companyName || 'N/A'}</strong>.
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568;">
                    <p style="margin: 0 0 8px;"><strong>Customer Name:</strong> ${companyName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Current Address:</strong> ${currentAddress || 'N/A'}</p>
                    <p style="margin: 0 0 8px; color: #095c7b;"><strong>Requested New Address:</strong> ${requestedAddress || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Requested By:</strong> ${requesterName || 'Unknown'} (${requesterEmail || 'N/A'})</p>
                    <p style="margin: 0;"><strong>Additional Notes:</strong> ${notes || 'None'}</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${customerDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View Signed Customer
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748;">Kind regards,</p>
              <p style="margin: 0; font-size: 15px; color: #2d3748;"><strong style="font-weight: 700;">ProspectPlus System</strong></p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; line-height: 1.5;">
              <p style="margin: 0 0 6px;"><strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
              <p style="margin: 0 0 15px;">Powered by MailPlus Australia</p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0;">&copy; 2026 MailPlus. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: recipients,
        subject,
        html,
        leadId: companyId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'franchisee_company_profile_change_request') {
      const {
        companyId,
        companyName,
        prospectPlusId,
        entityId,
        franchiseeName,
        currentAddress,
        sections,
        companyDetailsChanges,
        requestedSiteAddress,
        editContactChanges,
        newContact,
        changeDetails,
        requesterName,
        requesterEmail,
      } = payload || {};

      const hasStructuredContent =
        Boolean(companyDetailsChanges && String(companyDetailsChanges).trim()) ||
        Boolean(requestedSiteAddress && String(requestedSiteAddress).trim()) ||
        Boolean(editContactChanges && String(editContactChanges).trim()) ||
        Boolean(newContact && newContact.name) ||
        Boolean(changeDetails && String(changeDetails).trim());

      if (!companyId || !hasStructuredContent) {
        return NextResponse.json(
          { success: false, message: 'Company ID and change details are required.' },
          { status: 400 }
        );
      }

      const escapeHtml = (value: unknown): string => {
        if (value === null || value === undefined) return '';
        return String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      };

      const to = 'mailplusit@mailplus.com.au';
      const trimmedRequesterEmail = String(requesterEmail || '').trim();
      const cc =
        trimmedRequesterEmail && trimmedRequesterEmail.toLowerCase() !== to
          ? trimmedRequesterEmail
          : undefined;

      const companyUrl = `${baseUrl}/companies/${encodeURIComponent(String(companyId))}`;
      const unsubscribeLink = `${baseUrl}/unsubscribe`;
      const safeCompanyName = escapeHtml(companyName || 'Company');
      const safeProspectId = escapeHtml(prospectPlusId || '');
      const safeEntityId = escapeHtml(entityId || '');
      const safeFranchisee = escapeHtml(franchiseeName || 'N/A');
      const safeCurrentAddress = escapeHtml(currentAddress || 'N/A');
      const safeRequesterName = escapeHtml(requesterName || trimmedRequesterEmail || 'Franchisee');
      const safeRequesterEmail = escapeHtml(trimmedRequesterEmail || 'N/A');
      const safeCompanyDetails = companyDetailsChanges ? escapeHtml(String(companyDetailsChanges).trim()).replace(/\n/g, '<br />') : '';
      const safeRequestedSite = requestedSiteAddress ? escapeHtml(String(requestedSiteAddress).trim()) : '';
      const safeEditContacts = editContactChanges ? escapeHtml(String(editContactChanges).trim()).replace(/\n/g, '<br />') : '';
      const safeDetails = changeDetails ? escapeHtml(String(changeDetails).trim()).replace(/\n/g, '<br />') : '';
      const sectionList = Array.isArray(sections)
        ? sections.map((s) => escapeHtml(s)).filter(Boolean)
        : [];
      const newContactFlags = [
        newContact?.isPrimary ? 'Primary Contact' : '',
        newContact?.isAccountsPayable ? 'Accounts Payable' : '',
      ].filter(Boolean);

      const subject = `Company Profile Update Request: ${companyName || 'Company'} (Submitted by ${requesterName || 'Franchisee'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Company Profile Update Request</title>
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
              <p style="margin: 0 0 10px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #095c7b;">
                Franchisee Request &bull; Company Profile Update
              </p>
              <h2 style="margin: 0 0 16px; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                Company Profile Update Request
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #334155; line-height: 1.6;">
                Hi MailPlus IT Team,<br /><br />
                A franchisee has requested updates to the company profile for <strong>${safeCompanyName}</strong>. Details of the requested changes are below:
              </p>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 16px 18px;">
                    <table width="100%" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; width: 160px; vertical-align: top;">Company Name</td>
                        <td style="padding: 5px 0; font-size: 13px; font-weight: 700; color: #0f172a;">${safeCompanyName}</td>
                      </tr>
                      ${safeProspectId ? `
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; vertical-align: top;">Prospect+ ID</td>
                        <td style="padding: 5px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeProspectId}</td>
                      </tr>` : ''}
                      ${safeEntityId ? `
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; vertical-align: top;">Customer ID</td>
                        <td style="padding: 5px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeEntityId}</td>
                      </tr>` : ''}
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; vertical-align: top;">Franchisee</td>
                        <td style="padding: 5px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeFranchisee}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; vertical-align: top;">Current Site Address</td>
                        <td style="padding: 5px 0; font-size: 13px; color: #334155;">${safeCurrentAddress}</td>
                      </tr>
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; vertical-align: top;">Requested By</td>
                        <td style="padding: 5px 0; font-size: 13px; font-weight: 600; color: #0f172a;">${safeRequesterName} (${safeRequesterEmail})</td>
                      </tr>
                      ${sectionList.length > 0 ? `
                      <tr>
                        <td style="padding: 5px 0; font-size: 13px; color: #64748b; vertical-align: top;">Areas to Update</td>
                        <td style="padding: 5px 0; font-size: 13px; font-weight: 600; color: #095c7b;">${sectionList.join(', ')}</td>
                      </tr>` : ''}
                    </table>
                  </td>
                </tr>
              </table>

              ${safeCompanyDetails ? `
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border: 1px solid #cbd5e1; border-left: 4px solid #095c7b; border-radius: 6px; margin-bottom: 14px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #095c7b;">
                      Company Details Changes
                    </p>
                    <p style="margin: 0; font-size: 14px; color: #1e293b; line-height: 1.6;">
                      ${safeCompanyDetails}
                    </p>
                  </td>
                </tr>
              </table>` : ''}

              ${safeRequestedSite ? `
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #d97706; border-radius: 6px; margin-bottom: 14px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #92400e;">
                      Requested New Site Address
                    </p>
                    <p style="margin: 0; font-size: 14px; font-weight: 600; color: #0f172a; line-height: 1.6;">
                      ${safeRequestedSite}
                    </p>
                  </td>
                </tr>
              </table>` : ''}

              ${safeEditContacts ? `
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border: 1px solid #cbd5e1; border-left: 4px solid #095c7b; border-radius: 6px; margin-bottom: 14px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #095c7b;">
                      Edit Existing Contact Details
                    </p>
                    <p style="margin: 0; font-size: 14px; color: #1e293b; line-height: 1.6;">
                      ${safeEditContacts}
                    </p>
                  </td>
                </tr>
              </table>` : ''}

              ${newContact?.name ? `
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ecfdf5; border: 1px solid #a7f3d0; border-left: 4px solid #059669; border-radius: 6px; margin-bottom: 14px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #065f46;">
                      Add New Contact
                    </p>
                    <p style="margin: 0 0 4px; font-size: 13px; color: #1e293b;"><strong>Name:</strong> ${escapeHtml(newContact.name)}</p>
                    ${newContact.title ? `<p style="margin: 0 0 4px; font-size: 13px; color: #1e293b;"><strong>Role / Title:</strong> ${escapeHtml(newContact.title)}</p>` : ''}
                    ${newContact.email ? `<p style="margin: 0 0 4px; font-size: 13px; color: #1e293b;"><strong>Email:</strong> ${escapeHtml(newContact.email)}</p>` : ''}
                    ${newContact.phone ? `<p style="margin: 0 0 4px; font-size: 13px; color: #1e293b;"><strong>Phone:</strong> ${escapeHtml(newContact.phone)}</p>` : ''}
                    ${newContactFlags.length > 0 ? `<p style="margin: 0; font-size: 13px; color: #065f46;"><strong>Flags:</strong> ${escapeHtml(newContactFlags.join(', '))}</p>` : ''}
                  </td>
                </tr>
              </table>` : ''}

              ${safeDetails ? `
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border: 1px solid #cbd5e1; border-left: 4px solid #64748b; border-radius: 6px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 14px 16px;">
                    <p style="margin: 0 0 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #475569;">
                      Additional Notes / Other Updates
                    </p>
                    <p style="margin: 0; font-size: 14px; color: #1e293b; line-height: 1.6;">
                      ${safeDetails}
                    </p>
                  </td>
                </tr>
              </table>` : ''}

              <table border="0" cellpadding="0" cellspacing="0" style="margin: 24px 0 12px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${companyUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View Company Profile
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

      const res = await sendPhysicalEmail({
        to,
        cc,
        subject,
        html,
        leadId: String(companyId),
        prospectPlusId: prospectPlusId ? String(prospectPlusId) : undefined,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'upsell_notification') {
      const { companyId, companyName, accountManagerName, accountManagerEmail, requesterName, requesterEmail, upsellNotes } = payload || {};
      if (!accountManagerEmail) {
        return NextResponse.json({ success: false, message: 'Account Manager email is required.' }, { status: 400 });
      }

      const customerDirectUrl = `${baseUrl}/signed-customers?companyId=${companyId || ''}`;
      const subject = `Upsell Opportunity Captured: ${companyName || 'Customer'} (Captured by ${requesterName || 'User'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Customer Upsell Notification</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px;">
                Hi ${accountManagerName || 'Account Manager'},
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748;">
                An upsell opportunity has been captured for your assigned customer <strong>${companyName || 'N/A'}</strong>.
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568;">
                    <p style="margin: 0 0 8px;"><strong>Customer Name:</strong> ${companyName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Captured By:</strong> ${requesterName || 'Unknown'} (${requesterEmail || 'N/A'})</p>
                    <p style="margin: 0;"><strong>Upsell Notes / Details:</strong> ${upsellNotes || 'None'}</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${customerDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View Signed Customer
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748;">Kind regards,</p>
              <p style="margin: 0; font-size: 15px; color: #2d3748;"><strong style="font-weight: 700;">ProspectPlus System</strong></p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; line-height: 1.5;">
              <p style="margin: 0 0 6px;"><strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.</p>
              <p style="margin: 0 0 15px;">Powered by MailPlus Australia</p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0;">&copy; 2026 MailPlus. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: accountManagerEmail,
        subject,
        html,
        leadId: companyId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'lead_address_check') {
      const { leadId, companyName, oldAddress, newAddress, requesterName, requesterEmail, matchedFranchisees } = payload || {};
      const recipients = ['aleyna.harnett@mailplus.com.au', 'ankith.ravindran@mailplus.com.au'].join(',');
      const leadDirectUrl = `${baseUrl}/leads?id=${leadId || ''}`;
      const subject = `Address Check Needed: ${companyName || 'Lead'} (Captured by ${requesterName || 'User'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Address Check Needed</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
  <style>
    body, html { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
    @media screen and (max-width: 600px) {
      .email-container { width: 100% !important; max-width: 100% !important; border-radius: 8px !important; }
      .content-cell { padding: 30px 20px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Aleyna &amp; Ankith,
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                A new site address was updated for lead <strong>${companyName || 'Lead'}</strong>, and multiple franchisees can service this location. Please confirm which franchisee should be assigned to this lead.
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <p style="margin: 0 0 8px;"><strong>Lead / Company Name:</strong> ${companyName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Old Address:</strong> ${oldAddress || 'N/A'}</p>
                    <p style="margin: 0 0 8px; color: #095c7b;"><strong>New Address:</strong> ${newAddress || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Captured By:</strong> ${requesterName || 'User'} (${requesterEmail || 'N/A'})</p>
                    <p style="margin: 0;"><strong>Matching Franchisees:</strong> ${matchedFranchisees || 'Multiple'}</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${leadDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View &amp; Confirm Lead Address
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong style="font-weight: 700; color: #2d3748;">ProspectPlus System</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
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
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: recipients,
        subject,
        html,
        leadId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'franchisee_priority_lead_notification') {
      const { leadId, companyName, franchiseeName, amEmail, amName, droppedOffBrochures, hadConversationWithContact, addressString } = payload || {};
      const recipients = amEmail ? `${amEmail},luke.forbes@mailplus.com.au` : 'luke.forbes@mailplus.com.au';
      const leadDirectUrl = `${baseUrl}/leads?id=${leadId || ''}`;
      const subject = `🔥 Priority Franchisee Lead: ${companyName || 'Lead'} (Entered by ${franchiseeName || 'Franchisee'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Priority Lead Notification</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
  <style>
    body, html { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
    @media screen and (max-width: 600px) {
      .email-container { width: 100% !important; max-width: 100% !important; border-radius: 8px !important; }
      .content-cell { padding: 30px 20px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi ${amName || 'Account Manager'},
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Franchisee <strong>${franchiseeName || 'Franchisee'}</strong> has entered a <strong>Priority Lead</strong> into your Account Manager bucket.
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <p style="margin: 0 0 8px;"><strong>Company Name:</strong> ${companyName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Address:</strong> ${addressString || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Entered By (Franchisee):</strong> ${franchiseeName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Dropped Off Brochures:</strong> ${droppedOffBrochures ? 'Yes ✅' : 'No'}</p>
                    <p style="margin: 0;"><strong>Had Conversation with Contact:</strong> ${hadConversationWithContact ? 'Yes ✅' : 'No'}</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${leadDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View Lead Profile Page
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong style="font-weight: 700; color: #2d3748;">ProspectPlus System</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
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
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: recipients,
        subject,
        html,
        leadId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'franchisee_outside_territory_lead') {
      const { leadId, companyName, franchiseeName, addressString, city, state, zip } = payload || {};
      const recipients = 'mailplusit@mailplus.com.au,fiona.harrison@mailplus.com.au';
      const leadDirectUrl = `${baseUrl}/leads?id=${leadId || ''}`;
      const subject = `⚠️ Lead Entered Outside Territory: ${companyName || 'Lead'} (${franchiseeName || 'Franchisee'})`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Outside Territory Lead</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
  <style>
    body, html { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
    @media screen and (max-width: 600px) {
      .email-container { width: 100% !important; max-width: 100% !important; border-radius: 8px !important; }
      .content-cell { padding: 30px 20px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi MailPlus IT &amp; Fiona,
              </div>
              <p style="margin: 0 0 16px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Franchisee <strong>${franchiseeName || 'Franchisee'}</strong> has entered a lead located in a suburb/postcode outside their registered territory. The franchisee confirmed they can service this lead.
              </p>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #fff5f5; border: 1px solid #fed7d7; border-radius: 8px; margin: 20px 0; padding: 16px;">
                <tr>
                  <td style="font-size: 14px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                    <p style="margin: 0 0 8px;"><strong>Company Name:</strong> ${companyName || 'N/A'}</p>
                    <p style="margin: 0 0 8px;"><strong>Address:</strong> ${addressString || `${city || ''}, ${state || ''} ${zip || ''}`}</p>
                    <p style="margin: 0 0 8px;"><strong>Suburb / Postcode:</strong> ${city || ''} ${zip || ''}</p>
                    <p style="margin: 0;"><strong>Assigned Franchisee:</strong> ${franchiseeName || 'N/A'}</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${leadDirectUrl}" target="_blank" style="font-size: 15px; font-family: 'Inter', sans-serif; color: #ffffff; text-decoration: none; border-radius: 6px; padding: 12px 24px; display: inline-block; font-weight: 600;">
                      View Lead Details
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 24px 0 6px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Kind regards,
              </p>
              <p style="margin: 0; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong style="font-weight: 700; color: #2d3748;">ProspectPlus System</strong>
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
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
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: recipients,
        subject,
        html,
        leadId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'ticket_lit_notification') {
      const {
        ticketId,
        ticketNumber,
        trackingIdentifier,
        customerCompany,
        customerAccountNumber,
        enquirerName,
        enquirerEmail,
        enquirerPhone,
        receiverName,
        receiverAddress,
        notes,
        freightSafeEligible,
        updatedBy
      } = payload || {};

      const recipients = 'mailplusit@mailplus.com.au';
      const cc = 'kaley.drummond@mailplus.com.au';
      const ticketUrl = `${baseUrl}/admin/tickets/${ticketId || ''}`;
      const displayId = ticketNumber || ticketId || 'N/A';
      const subject = `🔴 Ticket Marked as Lost in Transit (LIT) — ${displayId}`;

      const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Ticket Marked as Lost in Transit</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&amp;display=swap" rel="stylesheet" />
  <style>
    body, html { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
    @media screen and (max-width: 600px) {
      .email-container { width: 100% !important; max-width: 100% !important; border-radius: 8px !important; }
      .content-cell { padding: 30px 20px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          <tr>
            <td class="content-cell" style="padding: 40px 30px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <div class="greeting" style="font-size: 20px; color: #b91c1c; font-weight: 700; margin-bottom: 12px; letter-spacing: -0.5px;">
                🔴 Ticket Marked as Lost in Transit (LIT)
              </div>
              <p style="margin: 0 0 16px; font-size: 14px; color: #4a5568;">
                Ticket <strong>${displayId}</strong> has been marked as <strong>Lost in Transit (LIT)</strong>${updatedBy ? ` by <strong>${updatedBy}</strong>` : ''}.
              </p>
              
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 20px 0; border-collapse: collapse;">
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td width="160" style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Ticket Number:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; font-family: monospace; font-weight: bold;">${displayId}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Consignment / Ref:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; font-family: monospace;">${trackingIdentifier || 'N/A'}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Customer:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c;">${customerCompany || 'N/A'} ${customerAccountNumber ? `(${customerAccountNumber})` : ''}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Enquirer:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c;">${enquirerName || 'N/A'}${enquirerEmail ? ` (${enquirerEmail})` : ''}${enquirerPhone ? ` - ${enquirerPhone}` : ''}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Receiver:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c;">${receiverName || 'N/A'}<br />${receiverAddress || ''}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">FreightSafe Eligible:</td>
                  <td style="padding: 10px 14px; font-size: 13px; font-weight: bold; color: ${freightSafeEligible ? '#166534' : '#991b1b'};">${freightSafeEligible === true ? 'Yes' : (freightSafeEligible === false ? 'No' : 'Unspecified')}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Notes / Reason:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; white-space: pre-wrap;">${notes || 'No closure notes provided.'}</td>
                </tr>
              </table>

              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 8px; background-color: #095c7b;">
                    <a href="${ticketUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 8px; padding: 12px 24px; border: 1px solid #095c7b; display: inline-block; font-weight: 600;">
                      View Ticket in ProspectPlus &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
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
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

      const res = await sendPhysicalEmail({
        to: recipients,
        cc,
        subject,
        html,
        ticketId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    if (type === 'email_aleyna_request') {
      const {
        leadId,
        companyName,
        leadUrl: providedLeadUrl,
        requestType = 'general',
        currentAddress,
        requestedAddress,
        editSections,
        leadDetailsChanges,
        contactChanges,
        message,
        requesterName,
        requesterEmail,
        franchiseeName,
        isCompanyProfile,
      } = payload || body.data || {};

      const escapeHtml = (value: unknown): string => {
        if (value === null || value === undefined) return '';
        return String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      };

      const leadPath = isCompanyProfile ? `/companies/${leadId}` : `/leads/${leadId}`;
      const leadUrl = providedLeadUrl || `${baseUrl}${leadPath}`;

      const requestTypeLabels: Record<string, string> = {
        general: 'General Enquiry / Lead Support',
        edit_lead: 'Lead Edit Request',
        edit_site: 'Site Address Edit Request',
        delete_lead: 'Lead Deletion Request',
      };
      const label = requestTypeLabels[requestType] || 'Lead Enquiry / Action Request';

      const subjectPrefix =
        requestType === 'delete_lead'
          ? '[Delete Lead Request]'
          : requestType === 'edit_lead'
          ? '[Lead Edit Request]'
          : requestType === 'edit_site'
          ? '[Edit Site Address Request]'
          : '[Lead Enquiry]';

      const subject = `${subjectPrefix} ${companyName || 'Lead'} - from ${requesterName || 'User'}`;

      const badgeBg =
        requestType === 'delete_lead'
          ? '#fef2f2'
          : requestType === 'edit_site' || requestType === 'edit_lead'
          ? '#fffbeb'
          : '#f0f9ff';
      const badgeColor =
        requestType === 'delete_lead'
          ? '#991b1b'
          : requestType === 'edit_site' || requestType === 'edit_lead'
          ? '#92400e'
          : '#095c7b';
      const badgeBorder =
        requestType === 'delete_lead'
          ? '#fecaca'
          : requestType === 'edit_site' || requestType === 'edit_lead'
          ? '#fde68a'
          : '#bae6fd';

      const safeEditSections = Array.isArray(editSections)
        ? editSections.map((s) => escapeHtml(s)).filter(Boolean)
        : [];
      const safeLeadDetailsChanges = leadDetailsChanges ? escapeHtml(leadDetailsChanges) : '';
      const safeContactChanges = contactChanges ? escapeHtml(contactChanges) : '';
      const safeRequestedAddress = requestedAddress ? escapeHtml(requestedAddress) : '';
      const safeCurrentAddress = currentAddress ? escapeHtml(currentAddress) : '';
      const safeMessage = message ? escapeHtml(message) : '';
      const safeCompanyName = escapeHtml(companyName || 'Lead');
      const safeRequesterName = escapeHtml(requesterName || 'Unknown');
      const safeRequesterEmail = escapeHtml(requesterEmail || '');
      const safeFranchiseeName = escapeHtml(franchiseeName || '');

      const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 32px 30px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #2d3748; font-size: 15px; line-height: 1.6;">
              <table border="0" cellpadding="0" cellspacing="0" style="margin-bottom: 16px;">
                <tr>
                  <td style="background-color: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeBorder}; border-radius: 6px; padding: 4px 10px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
                    ${label}
                  </td>
                </tr>
              </table>

              <h2 style="margin: 0 0 16px; color: #095c7b; font-size: 20px; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi Aleyna,
              </h2>
              <p style="margin: 0 0 20px; font-size: 15px; color: #2d3748;">
                <strong>${safeRequesterName}</strong>${safeRequesterEmail ? ` (${safeRequesterEmail})` : ''} has submitted a <strong>${label.toLowerCase()}</strong> for <strong>${safeCompanyName}</strong> in ProspectPlus.
              </p>

              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px;">
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td width="160" style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Request Type:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; font-weight: 600;">${label}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Lead / Company:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; font-weight: 600;">${safeCompanyName}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Lead ID:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; font-family: monospace;">${escapeHtml(leadId || 'N/A')}</td>
                </tr>
                ${safeFranchiseeName ? `
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Franchisee:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c;">${safeFranchiseeName}</td>
                </tr>` : ''}
                ${safeEditSections.length > 0 ? `
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #095c7b; vertical-align: top;">Areas to Update:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #095c7b; font-weight: 700;">${safeEditSections.join(', ')}</td>
                </tr>` : ''}
                ${safeLeadDetailsChanges ? `
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #095c7b; vertical-align: top;">Lead Details Changes:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; white-space: pre-wrap;">${safeLeadDetailsChanges}</td>
                </tr>` : ''}
                ${safeCurrentAddress ? `
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Current Site Address:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c;">${safeCurrentAddress}</td>
                </tr>` : ''}
                ${(requestType === 'edit_site' || requestType === 'edit_lead') && safeRequestedAddress ? `
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #095c7b; vertical-align: top;">Requested New Address:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #095c7b; font-weight: 700;">${safeRequestedAddress}</td>
                </tr>` : ''}
                ${safeContactChanges ? `
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #095c7b; vertical-align: top;">Contact Changes:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; white-space: pre-wrap;">${safeContactChanges}</td>
                </tr>` : ''}
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Requested By:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c;">${safeRequesterName}${safeRequesterEmail ? ` (${safeRequesterEmail})` : ''}</td>
                </tr>
                <tr style="border-bottom: 1px solid #edf2f7;">
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Lead Link:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #095c7b; word-break: break-all;">
                    <a href="${leadUrl}" target="_blank" style="color: #095c7b; text-decoration: underline;">${leadUrl}</a>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; font-weight: bold; font-size: 13px; color: #718096; vertical-align: top;">Additional Notes:</td>
                  <td style="padding: 10px 14px; font-size: 13px; color: #1a202c; white-space: pre-wrap;">${safeMessage || 'No additional notes provided.'}</td>
                </tr>
              </table>

              <table border="0" cellpadding="0" cellspacing="0" style="margin: 28px 0 20px;">
                <tr>
                  <td align="center" style="border-radius: 8px; background-color: #095c7b;">
                    <a href="${leadUrl}" target="_blank" style="font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #ffffff; text-decoration: none; border-radius: 8px; padding: 12px 24px; border: 1px solid #095c7b; display: inline-block; font-weight: 600;">
                      Open Lead in ProspectPlus &rarr;
                    </a>
                  </td>
                </tr>
              </table>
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

      const res = await sendPhysicalEmail({
        to: 'aleyna.harnett@mailplus.com.au',
        cc: requesterEmail || undefined,
        subject,
        html,
        leadId,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
      });
      return NextResponse.json({ ...res });
    }

    return NextResponse.json({ success: false, message: 'Invalid notification type.' }, { status: 400 });
  } catch (error: any) {
    console.error('Error sending notification email:', error);
    return NextResponse.json({ success: false, message: error.message || 'Failed to send email.' }, { status: 500 });
  }
}
