export interface WelcomeEmailOptions {
  recipientName: string;
  email: string;
  password?: string;
  signInLink?: string;
  isPasswordReset?: boolean;
}

export function generateWelcomeEmailHtml({
  recipientName,
  email,
  password,
  signInLink = 'https://prospectplus.com.au/signin',
  isPasswordReset = false,
}: WelcomeEmailOptions): string {
  const cleanEmail = email.trim().toLowerCase();
  const displayPassword = password || '••••••••';
  const name = recipientName.trim() || 'User';

  const emailSubject = isPasswordReset
    ? 'Your Prospect+ Password Has Been Reset'
    : 'Your Prospect+ Account is Ready';

  const emailHeading = isPasswordReset
    ? 'Password Reset Notice'
    : 'Welcome to ProspectPlus';

  const emailIntroText = isPasswordReset
    ? 'Your Prospect+ password has been reset. Here are your updated login details:'
    : 'Your account has been created for you in <strong>ProspectPlus</strong>. You can now log in and get started.';

  const credentialsBoxTitle = isPasswordReset
    ? 'UPDATED LOGIN CREDENTIALS'
    : 'YOUR LOGIN CREDENTIALS';

  const passwordLabel = isPasswordReset ? 'New Password:' : 'Password:';

  const emailFooterNotice = isPasswordReset
    ? 'For security reasons, we recommend updating your password after logging in to your account. If you have any questions or require assistance, please reach out to the MailPlus IT support team.'
    : 'If you have any questions or require assistance, please reach out to the MailPlus IT support team.';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${emailSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table width="600" border="0" cellspacing="0" cellpadding="0" align="center" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Header Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 36px 32px; color: #333f48; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h1 style="margin: 0 0 20px 0; color: #095c7b; font-size: 24px; font-weight: 700; line-height: 1.3;">
                ${emailHeading}
              </h1>
              <p style="margin: 0 0 16px 0; color: #333f48; font-size: 16px; line-height: 1.6;">
                Hello <strong>${name}</strong>,
              </p>
              <p style="margin: 0 0 20px 0; color: #333f48; font-size: 16px; line-height: 1.6;">
                ${emailIntroText}
              </p>

              <!-- Credentials Box -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f6f7; border: 1px solid #d9dee2; border-radius: 8px; margin: 0 0 24px;">
                <tr>
                  <td style="padding: 20px 24px;">
                    <p style="margin: 0 0 14px 0; color: #095c7b; font-size: 13px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase;">
                      ${credentialsBoxTitle}
                    </p>
                    <p style="margin: 0 0 10px 0; color: #333f48; font-size: 16px; line-height: 1.5;">
                      <strong style="font-weight: 700; color: #333f48;">Email:</strong>&nbsp;&nbsp;<span style="font-family: Courier, 'Courier New', monospace; color: #16394a; word-break: break-all;">${cleanEmail}</span>
                    </p>
                    <p style="margin: 0; color: #333f48; font-size: 16px; line-height: 1.5;">
                      <strong style="font-weight: 700; color: #333f48;">${passwordLabel}</strong>&nbsp;&nbsp;<span style="font-family: Courier, 'Courier New', monospace; color: #16394a;">${displayPassword}</span>
                    </p>
                  </td>
                </tr>
              </table>

              <!-- CTA Button -->
              <table border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 24px 0;">
                <tr>
                  <td align="left" style="background-color: #095c7b; border-radius: 6px;">
                    <a href="${signInLink}" target="_blank" style="display: inline-block; padding: 14px 30px; background-color: #095c7b; color: #ffffff; font-size: 16px; font-weight: 700; text-decoration: none; font-family: 'Inter', system-ui, -apple-system, sans-serif; border-radius: 6px;">
                      Sign In to ProspectPlus
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 24px 0; color: #333f48; font-size: 16px; line-height: 1.6;">
                ${emailFooterNotice}
              </p>

              <div style="border-top: 1px solid #edf2f7; padding-top: 20px; margin-top: 24px; font-size: 16px; color: #333f48; line-height: 1.5;">
                <p style="margin: 0 0 4px 0;">Kind regards,</p>
                <p style="margin: 0; font-weight: 700; color: #16394a;">MailPlus IT Support Team</p>
                <p style="margin: 2px 0 0 0;"><a href="mailto:mailplusit@mailplus.com.au" style="color: #095c7b; text-decoration: underline;">mailplusit@mailplus.com.au</a></p>
              </div>
            </td>
          </tr>

          <!-- Standard Footer -->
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
}
