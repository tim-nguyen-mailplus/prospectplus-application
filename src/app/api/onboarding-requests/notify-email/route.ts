import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  const authResult = await requireUser(request, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await request.json();
    const {
      companyName,
      contactName,
      contactEmail,
      contactPhone,
      priority,
      preferredTimeframe,
      requestedByName,
      assignedToUid,
      assignedToName,
      notes,
      isLpoPlus,
    } = body;

    if (!companyName) {
      return NextResponse.json({ success: false, message: 'Missing companyName parameter.' }, { status: 400 });
    }

    const onboardingPageUrl = 'https://prospectplus.com.au/customer-success/onboarding';

    // Fetch assigned user's email from Firestore (default to Liam)
    let recipientEmail = 'liam.bathman@mailplus.com.au';
    if (assignedToUid) {
      try {
        const userDoc = await db.collection('users').doc(assignedToUid).get();
        if (userDoc.exists && userDoc.data()?.email) {
          recipientEmail = userDoc.data()?.email;
        }
      } catch (err) {
        console.error('[Onboarding Email API] Error fetching user doc:', err);
      }
    }

    const ccEmail = 'alexandra.bathman@mailplus.com.au';
    const subject = isLpoPlus 
      ? `[New Onboarding Request - LPO.Plus] - ${companyName}`
      : `[New Onboarding Request] - ${companyName}`;

    const priorityBadgeColor = priority === 'Urgent' ? '#e53e3e' : '#319795';

    // HTML Email Template based on pp_email_base_template.html and AGENTS.md formatting rules
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    body, html {
      margin: 0;
      padding: 0;
      width: 100% !important;
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    img {
      border: 0;
      outline: none;
      text-decoration: none;
      -ms-interpolation-mode: bicubic;
    }
    @media screen and (max-width: 600px) {
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
        border-radius: 8px !important;
      }
      .content-cell {
        padding: 30px 20px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f4f7f8; padding: 20px 0; width: 100%;">
    <tr>
      <td align="center">
        <!-- Inner container table -->
        <table class="email-container" align="center" border="0" cellpadding="0" cellspacing="0" width="600" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 24px rgba(9, 92, 123, 0.06);">
          
          <!-- 1. Body Text & Content Row -->
          <tr>
            <td class="content-cell" style="padding: 45px 35px; color: #2d3748; font-size: 15px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              
              <!-- Greeting -->
              <div class="greeting" style="font-size: 20px; color: #095c7b; font-weight: 700; margin-bottom: 16px; letter-spacing: -0.5px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Hi ${assignedToName || 'Liam'},
              </div>

              ${isLpoPlus ? `
              <div style="background-color: #095c7b; color: #ffffff; padding: 10px 16px; border-radius: 8px; font-weight: 700; font-size: 14px; margin-bottom: 20px; display: inline-block; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                ★ Onboarding for LPO.Plus
              </div>
              <p style="margin: 0 0 20px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                A new <strong>LPO.Plus</strong> customer onboarding request has been submitted for <strong style="color: #095c7b;">${companyName}</strong> and assigned to you.
              </p>
              ` : `
              <p style="margin: 0 0 20px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                A new customer onboarding request has been submitted for <strong style="color: #095c7b;">${companyName}</strong> and assigned to you.
              </p>
              `}
              
              <!-- Request Details Box Table -->
              <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 24px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <tr>
                  <td style="padding: 20px;">
                    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 14px; color: #2d3748;">
                      <tr>
                        <td width="140" style="padding: 6px 0; font-weight: 700; color: #4a5568;">Company Name:</td>
                        <td style="padding: 6px 0; font-weight: 600; color: #095c7b;">${companyName}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568;">Contact Name:</td>
                        <td style="padding: 6px 0;">${contactName || 'N/A'}</td>
                      </tr>
                      ${contactEmail ? `
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568;">Contact Email:</td>
                        <td style="padding: 6px 0;"><a href="mailto:${contactEmail}" style="color: #095c7b; text-decoration: underline;">${contactEmail}</a></td>
                      </tr>
                      ` : ''}
                      ${contactPhone ? `
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568;">Contact Phone:</td>
                        <td style="padding: 6px 0;">${contactPhone}</td>
                      </tr>
                      ` : ''}
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568;">Priority:</td>
                        <td style="padding: 6px 0;">
                          <span style="display: inline-block; background-color: ${priorityBadgeColor}; color: #ffffff; font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 12px;">
                            ${priority || 'Standard'}
                          </span>
                        </td>
                      </tr>
                      ${preferredTimeframe ? `
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568;">Preferred Time:</td>
                        <td style="padding: 6px 0;">${preferredTimeframe}</td>
                      </tr>
                      ` : ''}
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568;">Requested By:</td>
                        <td style="padding: 6px 0;">${requestedByName || 'Team Member'}</td>
                      </tr>
                      ${notes ? `
                      <tr>
                        <td style="padding: 6px 0; font-weight: 700; color: #4a5568; vertical-align: top;">Special Notes:</td>
                        <td style="padding: 6px 0; color: #4a5568; font-style: italic;">${notes}</td>
                      </tr>
                      ` : ''}
                    </table>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 20px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Please click the button below to view this request and organise the onboarding appointment:
              </p>

              <!-- Call to Action Button Table -->
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 25px 0 30px 0;">
                <tr>
                  <td align="center" style="background-color: #095c7b; border-radius: 8px; padding: 14px 28px; text-align: center;">
                    <a href="${onboardingPageUrl}" target="_blank" style="color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif; display: inline-block;">
                      Organise Onboarding Appointment &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              
              <p style="margin: 0 0 6px; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                Kind regards,
              </p>
              
              <p style="margin: 0; font-size: 15px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.6;">
                <strong style="font-weight: 700; color: #2d3748;">MailPlus ProspectPlus System</strong>
              </p>

            </td>
          </tr>

          <!-- 2. Relocated Navy Banner containing MailPlus Brand Logo Image -->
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

          <!-- 3. Legal and Brand Footer -->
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

    // Send email using MailPlus email dispatcher
    const dispatchResult = await sendPhysicalEmail({
      to: recipientEmail,
      cc: ccEmail,
      subject,
      html,
      customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
    });

    return NextResponse.json({
      success: true,
      simulated: dispatchResult.simulated,
      recipient: recipientEmail,
      cc: ccEmail,
    });
  } catch (error: any) {
    console.error('[Onboarding Email API] Error sending onboarding email notification:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to send onboarding email notification' },
      { status: 500 }
    );
  }
}
