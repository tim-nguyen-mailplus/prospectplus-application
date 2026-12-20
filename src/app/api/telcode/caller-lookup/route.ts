import { NextRequest, NextResponse } from 'next/server';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { logExternalApiRequest } from '@/lib/external-api-logger';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { lookupCallerByPhoneServer } from '@/services/telephony/caller-lookup';

export const dynamic = 'force-dynamic';

const ROUTE_PATH = '/api/telcode/caller-lookup';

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

async function handleLookup(req: NextRequest, phone: string, requestBody: unknown = null) {
  const digits = phone.replace(/\D/g, '');
  if (!phone || digits.length < 6) {
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      body: requestBody,
      statusCode: 400,
      outcome: 'invalid_or_missing_phone',
    });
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
    const outcome = result.timedOut
      ? `timed_out [${result.latencyMs}ms]`
      : result.found
        ? `matched: ${result.contactName || 'Unknown'} @ ${result.businessName || 'Unknown'} (${result.matchSource}) [${result.latencyMs}ms]`
        : `not_found [${result.latencyMs}ms]`;

    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      companyId: result.recordType === 'company' ? result.recordId : null,
      body: {
        request: requestBody ?? { phone },
        response: result,
      },
      statusCode: 200,
      outcome,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Telcode Caller Lookup] Error:', error);
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      body: requestBody ?? { phone },
      statusCode: 500,
      outcome: `error: ${error?.message || 'Internal Server Error'}`,
    });
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Internal Server Error',
      },
      { status: 500 }
    );
  }
}

const TELCODE_DISABLED = true;

export async function GET(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      statusCode: auth.status,
      outcome: auth.status === 403 ? 'forbidden_ip' : 'unauthorized',
    });
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const phone = extractPhoneFromQuery(req);
  return handleLookup(req, phone, null);
}

export async function POST(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      statusCode: auth.status,
      outcome: auth.status === 403 ? 'forbidden_ip' : 'unauthorized',
    });
    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  let body: Record<string, any> = {};
  try {
    const raw = await req.text();
    body = raw ? JSON.parse(raw) : {};
  } catch {
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      statusCode: 400,
      outcome: 'invalid_json',
    });
    return NextResponse.json(
      { success: false, error: 'Invalid JSON payload' },
      { status: 400 }
    );
  }

  const phone = extractPhoneFromBody(body) || extractPhoneFromQuery(req);
  return handleLookup(req, phone, body);
}
