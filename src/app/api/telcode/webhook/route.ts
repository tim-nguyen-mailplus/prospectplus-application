import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { syncTelcodeWebhookPayload } from '@/services/telephony/telcode-sync';

function verifyStandardWebhookSignature(
  rawBody: string,
  headers: Headers,
  signingSecret: string
): boolean {
  const msgId = headers.get('webhook-id') || '';
  const timestamp = headers.get('webhook-timestamp') || '';
  const sigHeader = headers.get('webhook-signature') || '';
  if (!msgId || !timestamp || !sigHeader) return false;

  const base64Secret = signingSecret.startsWith('whsec_')
    ? signingSecret.slice(6)
    : signingSecret;
  const keyBytes = Buffer.from(base64Secret, 'base64');
  const expected = crypto
    .createHmac('sha256', keyBytes)
    .update(`${msgId}.${timestamp}.${rawBody}`)
    .digest('base64');

  const signatures = sigHeader
    .split(/\s+/)
    .map((part) => (part.startsWith('v1,') ? part.slice(3) : ''))
    .filter(Boolean);

  return signatures.some((sig) => {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
}

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for') || '';
  if (xff) {
    return xff.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip')?.trim() || '';
}

const TELCODE_DISABLED = true;

export async function handleTelcodeWebhook(req: NextRequest, pathSecret?: string) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const settings = await getTelephonySettingsServer();
  const validSecrets = [
    settings.telcode?.webhookSecret,
    process.env.TELCODE_WEBHOOK_SECRET,
    process.env.WEBHOOK_SECRET,
  ]
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean);

  const token = (
    pathSecret ||
    req.nextUrl.searchParams.get('token') ||
    req.headers.get('x-webhook-token') ||
    ''
  ).trim();

  if (validSecrets.length === 0 || !token || !validSecrets.includes(token)) {
    console.warn('[Telcode Webhook] Unauthorized request', {
      hasToken: Boolean(token),
      tokenLength: token.length,
      validSecretCount: validSecrets.length,
    });
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  // Optional IP allowlist enforcement if configured
  const allowedIps = settings.telcode?.allowedIps || [];
  if (allowedIps.length > 0) {
    const clientIp = getClientIp(req);
    if (!clientIp || !allowedIps.includes(clientIp)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }
  }

  const rawBody = await req.text();

  // Verify Standard Webhooks HMAC signature when TELCODE_SIGNING_SECRET is configured
  const signingSecret = (process.env.TELCODE_SIGNING_SECRET || '').trim();
  if (signingSecret && req.headers.get('webhook-signature')) {
    if (!verifyStandardWebhookSignature(rawBody, req.headers, signingSecret)) {
      console.warn('[Telcode Webhook] Invalid webhook-signature header');
      return NextResponse.json({ success: false, error: 'Invalid signature' }, { status: 401 });
    }
  }

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON payload' }, { status: 400 });
  }

  try {
    const headerSnapshot: Record<string, string> = {};
    for (const key of [
      'webhook-id',
      'webhook-timestamp',
      'webhook-signature',
      'svix-id',
      'svix-timestamp',
      'svix-signature',
      'x-webhook-signature',
      'x-signature',
      'user-agent',
    ]) {
      const val = req.headers.get(key);
      if (val) headerSnapshot[key] = val;
    }
    console.log('[Telcode Webhook] Incoming:', JSON.stringify({ headers: headerSnapshot, payload }));

    const isTest =
      payload?.type === 'webhook.test' ||
      payload?.test === true ||
      payload?.test === 'true' ||
      payload?.data?.test === true ||
      payload?.data?.test === 'true';
    const result = await syncTelcodeWebhookPayload(
      payload,
      isTest ? { headers: headerSnapshot } : undefined
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error: any) {
    console.error('[Telcode Webhook] Processing error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleTelcodeWebhook(req);
}
