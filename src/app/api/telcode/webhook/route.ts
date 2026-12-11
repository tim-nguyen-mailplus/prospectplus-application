import { NextRequest, NextResponse } from 'next/server';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { syncTelcodeWebhookPayload } from '@/services/telephony/telcode-sync';

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for') || '';
  if (xff) {
    return xff.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip')?.trim() || '';
}

export async function handleTelcodeWebhook(req: NextRequest, pathSecret?: string) {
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

  let payload: Record<string, any>;
  try {
    payload = await req.json();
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
