import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';

// In-memory sliding window rate-limiter
interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const ipBuckets = new Map<string, RateLimitBucket>();
const emailBuckets = new Map<string, RateLimitBucket>();

const WINDOW_MS = 15 * 60 * 1000; // 15-minute window
const MAX_REQUESTS_PER_IP = 5;
const MAX_REQUESTS_PER_EMAIL = 3;

function checkRateLimit(key: string, map: Map<string, RateLimitBucket>, max: number): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  let bucket = map.get(key);

  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    map.set(key, bucket);
  }

  if (bucket.count >= max) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  bucket.count++;
  return { allowed: true };
}

// Periodic cleanup
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of ipBuckets.entries()) {
    if (now > bucket.resetAt) ipBuckets.delete(key);
  }
  for (const [key, bucket] of emailBuckets.entries()) {
    if (now > bucket.resetAt) emailBuckets.delete(key);
  }
}, 60 * 1000);

export async function POST(request: Request) {
  try {
    // 1. Extract IP for rate limiting
    const forwardedFor = request.headers.get('x-forwarded-for') || '';
    const clientIp = forwardedFor.split(',')[0].trim() || request.headers.get('x-real-ip') || 'unknown';

    const ipLimit = checkRateLimit(clientIp, ipBuckets, MAX_REQUESTS_PER_IP);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too Many Requests',
          message: `Too many password reset attempts from this IP. Please wait ${ipLimit.retryAfterSec}s before retrying.`,
        },
        { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSec) } }
      );
    }

    // 2. Parse request payload
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const { email } = body || {};

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return NextResponse.json(
        { success: false, message: 'A valid email address is required.' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();

    // 3. Email-based rate limiting (prevents inbox flooding)
    const emailLimit = checkRateLimit(cleanEmail, emailBuckets, MAX_REQUESTS_PER_EMAIL);
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too Many Requests',
          message: `Too many reset requests for this email address. Please check your inbox or wait ${emailLimit.retryAfterSec}s.`,
        },
        { status: 429, headers: { 'Retry-After': String(emailLimit.retryAfterSec) } }
      );
    }

    // Standardized generic success response (OWASP anti-enumeration guideline)
    const genericSuccessResponse = {
      success: true,
      message: 'If an account exists with this email address, a password reset link has been sent.',
    };

    const auth = adminApp.auth();
    const db = adminApp.firestore();

    // 4. Verify account existence and generate reset link silently
    let authUser;
    try {
      authUser = await auth.getUserByEmail(cleanEmail);
    } catch (err: any) {
      // User not found in Firebase Auth: return 200 with generic message to prevent account enumeration
      console.log(`[Forgot Password API] Account not found for ${cleanEmail}. Suppressing disclosure.`);
      return NextResponse.json(genericSuccessResponse);
    }

    // Check if account is disabled
    if (authUser.disabled) {
      console.warn(`[Forgot Password API] Disabled account requested reset: ${cleanEmail}`);
      return NextResponse.json(genericSuccessResponse);
    }

    // Determine Base URL (prospectplus.com.au in production, or NEXT_PUBLIC_APP_URL / request origin)
    const hostHeader = request.headers.get('host') || '';
    const protocol = hostHeader.includes('localhost') ? 'http' : 'https';
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || (hostHeader ? `${protocol}://${hostHeader}` : 'https://prospectplus.com.au');

    // Generate secure password reset link using Firebase Admin SDK
    const actionCodeSettings = {
      url: `${baseUrl}/signin`,
      handleCodeInApp: true,
    };
    const rawLink = await auth.generatePasswordResetLink(cleanEmail, actionCodeSettings);

    // Format clean custom landing link on prospectplus.com.au to use custom branded UI
    let resetLink = rawLink;
    try {
      const urlObj = new URL(rawLink);
      const oobCode = urlObj.searchParams.get('oobCode');
      const apiKey = urlObj.searchParams.get('apiKey') || '';
      if (oobCode) {
        resetLink = `${baseUrl}/reset-password?oobCode=${encodeURIComponent(oobCode)}${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}`;
      }
    } catch (urlErr) {
      console.warn('[Forgot Password API] Error parsing raw link:', urlErr);
    }

    // Fetch display name from Firestore if available
    let recipientName = authUser.displayName || cleanEmail;
    try {
      const userDoc = await db.collection('users').doc(authUser.uid).get();
      if (userDoc.exists) {
        const uData = userDoc.data();
        const fullName = `${uData?.firstName || ''} ${uData?.lastName || ''}`.trim();
        if (fullName) recipientName = fullName;
      }
    } catch (dbErr) {
      console.warn('[Forgot Password API] Warning fetching user profile:', dbErr);
    }

    // 5. Build MailPlus branded HTML email following table-based layout rules
    const emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Reset Your Prospect+ Password</title>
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
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6;">
              <h2 style="margin: 0 0 16px; font-size: 22px; font-weight: 700; color: #095c7b;">
                Reset Your Password
              </h2>
              <p style="margin: 0 0 16px; font-size: 15px; color: #4a5568;">
                Hello <strong>${recipientName}</strong>,
              </p>
              <p style="margin: 0 0 24px; font-size: 14px; color: #4a5568; line-height: 1.6;">
                We received a request to reset the password for your Prospect+ CRM account. Click the button below to choose a new password:
              </p>

              <!-- CTA Button -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0 0 28px;">
                <tr>
                  <td align="center">
                    <a href="${resetLink}" target="_blank" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 15px; font-weight: 700; padding: 14px 32px; border-radius: 6px; box-shadow: 0 4px 6px -1px rgba(9, 92, 123, 0.25);">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>

              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 0 0 24px;">
                <p style="margin: 0 0 8px; font-size: 12px; font-weight: 700; color: #718096; text-transform: uppercase; letter-spacing: 0.05em;">
                  Direct Link
                </p>
                <p style="margin: 0; font-size: 12px; color: #095c7b; word-break: break-all; font-family: monospace;">
                  <a href="${resetLink}" style="color: #095c7b; text-decoration: underline;">${resetLink}</a>
                </p>
              </div>

              <p style="margin: 0 0 16px; font-size: 13px; color: #718096; line-height: 1.5;">
                This password reset link is valid for 1 hour. If you did not request a password reset, you can safely ignore this email—your account remains secure.
              </p>

              <div style="border-top: 1px solid #edf2f7; padding-top: 20px; margin-top: 24px; font-size: 13px; color: #718096;">
                <p style="margin: 0;">Kind regards,</p>
                <p style="margin: 4px 0 0 0; font-weight: 700; color: #2d3748;">MailPlus IT Support Team</p>
                <p style="margin: 2px 0 0 0; color: #718096;">mailplusit@mailplus.com.au</p>
              </div>
            </td>
          </tr>

          <!-- Standard Brand & Legal Footer -->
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
</html>
    `;

    // 6. Dispatch email with customFrom = 'mailplusit@mailplus.com.au'
    const sendResult = await sendPhysicalEmail({
      to: cleanEmail,
      subject: 'Reset Your Prospect+ Password',
      html: emailHtml,
      customFrom: 'MailPlus IT Support <mailplusit@mailplus.com.au>',
    });

    if (!sendResult.success) {
      console.error(`[Forgot Password API] Email dispatch failure for ${cleanEmail}:`, sendResult.error);
    }

    return NextResponse.json(genericSuccessResponse);
  } catch (error: any) {
    console.error('[Forgot Password API] Internal Error:', error);
    return NextResponse.json(
      { success: false, message: 'An error occurred while processing your request. Please try again later.' },
      { status: 500 }
    );
  }
}
