import { NextRequest, NextResponse } from 'next/server';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { logExternalApiRequest } from '@/lib/external-api-logger';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { lookupCallerByPhoneServer } from '@/services/telephony/caller-lookup';

export const dynamic = 'force-dynamic';

const ROUTE_PATH = '/api/eight-by-eight/caller-lookup';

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
    settings.eightByEight?.webhookSecret,
    process.env.EIGHT_BY_EIGHT_WEBHOOK_SECRET,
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

  const allowedIps = settings.eightByEight?.allowedIps || [];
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

function buildCrmUrl(recordType: string | null, recordId: string | null): string | null {
  if (!recordId || !recordType) return null;
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');
  if (recordType === 'company') return `${baseUrl}/companies/${recordId}`;
  if (recordType === 'lead') return `${baseUrl}/leads/${recordId}`;
  if (recordType === 'franchisee') return `${baseUrl}/franchisees/${recordId}`;
  if (recordType === 'operator') return `${baseUrl}/operators`;
  if (recordType === 'cs_request') return `${baseUrl}/customer-success?requestId=${recordId}`;
  return null;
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
    const crmUrl = buildCrmUrl(result.recordType, result.recordId);
    const outcome = result.timedOut
      ? `timed_out [${result.latencyMs}ms]`
      : result.found
        ? `matched: ${result.contactName || 'Unknown'} @ ${result.businessName || 'Unknown'} (${result.matchSource}) [${result.latencyMs}ms]`
        : `not_found [${result.latencyMs}ms]`;

    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      body: requestBody ?? { phone },
      statusCode: 200,
      outcome,
    });

    const wantRedirect = req.nextUrl.searchParams.get('redirect') === '1' || req.nextUrl.searchParams.get('redirect') === 'true';
    if (wantRedirect) {
      const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');
      const targetUrl = crmUrl || `${baseUrl}/account-lookup?search=${encodeURIComponent(phone)}`;
      return NextResponse.redirect(targetUrl, 302);
    }

    return NextResponse.json({
      success: true,
      found: result.found,
      contactName: result.contactName,
      businessName: result.businessName,
      customerName: result.customerName,
      recordType: result.recordType,
      recordId: result.recordId,
      prospectPlusId: result.prospectPlusId,
      contactTitle: result.contactTitle,
      crmUrl,
      matchSource: result.matchSource,
      latencyMs: result.latencyMs,
    });
  } catch (error: any) {
    console.error('[8x8 Caller Lookup] Unexpected error:', error);
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      body: requestBody ?? { phone },
      statusCode: 500,
      outcome: `error: ${error?.message || 'unknown'}`,
    });
    return NextResponse.json(
      { success: false, error: error?.message || 'Caller lookup failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      statusCode: auth.status,
      outcome: `rejected_${auth.status}`,
    });
    const wantRedirect = req.nextUrl.searchParams.get('redirect') === '1' || req.nextUrl.searchParams.get('redirect') === 'true';
    if (wantRedirect) {
      const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');
      const targetUrl = crmUrl || `${baseUrl}/account-lookup?search=${encodeURIComponent(phone)}`;
      return NextResponse.redirect(targetUrl, 302);
    }

    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const phone = extractPhoneFromQuery(req);
  return handleLookup(req, phone, { phone });
}

export async function POST(req: NextRequest) {
  const auth = await authorizeRequest(req);
  if (!auth.authorized) {
    void logExternalApiRequest({
      req,
      route: ROUTE_PATH,
      statusCode: auth.status,
      outcome: `rejected_${auth.status}`,
    });
    const wantRedirect = req.nextUrl.searchParams.get('redirect') === '1' || req.nextUrl.searchParams.get('redirect') === 'true';
    if (wantRedirect) {
      const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au').replace(/\/$/, '');
      const targetUrl = crmUrl || `${baseUrl}/account-lookup?search=${encodeURIComponent(phone)}`;
      return NextResponse.redirect(targetUrl, 302);
    }

    return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const rawBody = await req.json().catch(() => ({}));
  const phone = extractPhoneFromBody(rawBody) || extractPhoneFromQuery(req);
  return handleLookup(req, phone, rawBody);
}
