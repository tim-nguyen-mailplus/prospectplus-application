import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { logEmailServer } from '@/services/firebase-server';

function keysMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const validKeys = [
    process.env.NETSUITE_API_KEY?.trim(),
    process.env.PROSPECTPLUS_API_KEY?.trim(),
  ].filter(Boolean) as string[];

  const providedKey = (
    request.headers.get('x-api-key') ||
    request.headers.get('X-API-Key') ||
    ''
  ).trim();

  const isAuthorized =
    providedKey.length > 0 &&
    validKeys.some((expected) => keysMatch(providedKey, expected));

  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    const body = await request.json();
    const { from, to, cc, subject, html, metadata } = body;

    if (!to || !subject || !html) {
      return NextResponse.json(
        { success: false, message: 'Missing required parameters: to, subject, html.' },
        { status: 400 }
      );
    }

    // Send the email using the central dispatcher
    const sendResult = await sendPhysicalEmail({
      to,
      cc,
      subject,
      html,
      customFrom: from,
    });

    if (!sendResult.success) {
      return NextResponse.json(
        { success: false, message: sendResult.error || 'Failed to send email.' },
        { status: 500 }
      );
    }

    // Log the email against the company profile if customerId is provided
    if (metadata && metadata.customerId) {
      const nowStr = new Date().toISOString();
      const status = sendResult.simulated ? 'simulated' : 'delivered';
      const customerIdStr = String(metadata.customerId).trim();

      if (customerIdStr) {
        await logEmailServer(
          customerIdStr,
          {
            subject,
            bodyHtml: html,
            sentAt: nowStr,
            sender: from || 'default',
            recipient: to,
            status,
          },
          'leads'
        );
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Email sent successfully.',
      simulated: sendResult.simulated,
      metadata,
    });
  } catch (error: any) {
    console.error('Error in NetSuite send-email API:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Server error processing request.' },
      { status: 500 }
    );
  }
}
