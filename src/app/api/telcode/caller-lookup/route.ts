import { NextRequest, NextResponse } from 'next/server';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { lookupCallerByPhoneServer } from '@/services/telephony/caller-lookup';

export const dynamic = 'force-dynamic';

const PHONE_PARAM_KEYS = [
  'phone',
  'caller_number',
  'caller',
  'from',
  'number',
  'phoneNumber',
] as const;

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for') || '';
  if (xff) {
    return xff.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip')?.trim() || '';
}

async function authorizeRequest(
  req: NextRequest
): Promise<{ authorized: true } | { authorized: false; status: 401 | 403; error: string }> {
  if (await validateExternalApiKey(req)) {
    return { authorized: true };
  }

  const settings = await getTelephonySettingsServer();
  const validSecrets = [
    settings.telcode?.webhookSecret,
    process.env.TELCODE_WEBHOOK_SECRET,
    process.env.WEBHOOK_SECRET,
  ]
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean);

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  const token = (
    req.headers.get('x-webhook-token') ||
    req.nextUrl.searchParams.get('token') ||
    bearerToken ||
    ''
  ).trim();

  if (validSecrets.length === 0 || !token || !validSecrets.includes(token)) {
    return { authorized: false, status: 401, error: 'Unauthorized' };
  }

  const allowedIps = settings.telcode?.allowedIps || [];
  if (allowedIps.length > 0) {
    const clientIp = getClientIp(req);
    if (!clientIp || !allowedIps.includes(clientIp)) {
      return { authorized: false, status: 403, error: 'Forbidden' };
    }
  }

  return { authorized: true };
}

function extractPhoneFromQuery(req: NextRequest): string {
  for (const key of PHONE_PARAM_KEYS) {
    const val = req.nextUrl.searchParams.get(key);
    if (val && val.trim()) return val.trim();
  }
  return '';
}

function extractPhoneFromBody(body: Record<string, any> | null | undefined): string {
  if (!body || typeof body !== 'object') return '';
  for (const key of PHONE_PARAM_KEYS) {
    const val = body[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  if (body.data && typeof body.data === 'object') {
    for (const key of PHONE_PARAM_KEYS) {
      const val = body.data[key];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
  }
  return '';
}

async function handleLookup(phone: string) {
  const digits = phone.replace(/\D/g, '');
  if (!phone || digits.length < 6) {
    return NextResponse.json(
      {
        success: false,
        error: 'A valid caller phone number (at least 6 digits) is required.',
      },
      { status: 400 }
    );
  }

  try {
    const result = await lookupCallerByPhoneServer(phone);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Telcode Caller Lookup] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Internal Server Error',
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const phone = extractPhoneFromQuery(req);
  return handleLookup(phone);
}

export async function POST(req: NextRequest) {
  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  let body: Record<string, any> = {};
  try {
    const raw = await req.text();
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON payload' },
      { status: 400 }
    );
  }

  const phone = extractPhoneFromBody(body) || extractPhoneFromQuery(req);
  return handleLookup(phone);
}
