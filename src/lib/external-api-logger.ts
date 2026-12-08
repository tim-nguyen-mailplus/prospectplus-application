import { NextRequest } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

const SENSITIVE_KEY_PATTERN = /^(api[-_]?key|authorization|token|secret|password)$/i;
const MAX_STRING_LENGTH = 20_000;
const MAX_ARRAY_LENGTH = 500;
const MAX_DEPTH = 10;

/**
 * Recursively sanitizes a value for safe Firestore storage and Cloud Logging:
 * - Drops `undefined` properties (which Firestore rejects)
 * - Redacts sensitive keys (api_key, authorization, token, secret, password)
 * - Caps recursion depth, string length, and array length to stay under Firestore's 1MB doc limit
 */
export function sanitizeForApiLog(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH
      ? `${value.slice(0, MAX_STRING_LENGTH)}...[truncated ${value.length - MAX_STRING_LENGTH} chars]`
      : value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (depth >= MAX_DEPTH) {
    return '[Max Depth]';
  }
  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_LENGTH);
    return sliced.map((item) => sanitizeForApiLog(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val === undefined) continue;
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeForApiLog(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

/**
 * Extracts and sanitizes URL query parameters from a NextRequest.
 */
function extractSanitizedQuery(req: NextRequest): Record<string, string> {
  const query: Record<string, string> = {};
  try {
    const { searchParams } = new URL(req.url);
    searchParams.forEach((val, key) => {
      query[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : val;
    });
  } catch {
    // ignore malformed URL
  }
  return query;
}

export interface LogExternalApiRequestParams {
  req: NextRequest;
  route: string;
  companyId?: string | null;
  body?: unknown;
  statusCode: number;
  outcome?: string;
}

/**
 * Persists an external API request (method, endpoint, query params, sanitized JSON body,
 * statusCode, and outcome) to Firestore (`external_api_logs`) and emits a structured
 * `console.info` entry for Cloud Logging. Never throws.
 */
export async function logExternalApiRequest(
  params: LogExternalApiRequestParams
): Promise<void> {
  try {
    const { req, route, companyId = null, body = null, statusCode, outcome } = params;
    let pathname = route;
    try {
      pathname = new URL(req.url).pathname;
    } catch {
      // fallback to route
    }

    const createdAtIso = new Date().toISOString();
    const sanitizedQuery = extractSanitizedQuery(req);
    const sanitizedBody = body !== undefined && body !== null ? sanitizeForApiLog(body) : null;

    const logEntry = {
      method: req.method,
      endpoint: pathname,
      route,
      companyId: companyId ? String(companyId).trim() : null,
      query: sanitizedQuery,
      body: sanitizedBody,
      statusCode,
      outcome: outcome || null,
      userAgent: req.headers.get('user-agent') || null,
      createdAtIso,
    };

    console.info('[External API Request]', JSON.stringify(logEntry));

    await db.collection('external_api_logs').add({
      ...logEntry,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    console.warn('[External API Logger] Failed to persist request log:', err);
  }
}
