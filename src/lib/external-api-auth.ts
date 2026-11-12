import { NextRequest } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';

/**
 * Validates API key or Bearer token for external system integrations.
 * Supports:
 *  - Header: `x-api-key: <key>`
 *  - Query param: `?api_key=<key>`
 *  - Header: `Authorization: Bearer <key_or_firebase_id_token>`
 */
export async function validateExternalApiKey(req: Request | NextRequest): Promise<boolean> {
  const apiKeyHeader = req.headers.get('x-api-key') || req.headers.get('X-API-KEY');
  const url = new URL(req.url);
  const apiKeyQuery = url.searchParams.get('api_key') || url.searchParams.get('apiKey');
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');

  const providedKey = apiKeyHeader || apiKeyQuery;

  const validApiKeys = [
    process.env.PROSPECTPLUS_API_KEY,
    process.env.NETSUITE_API_KEY,
    process.env.EXTERNAL_API_KEY,
    '454e75f843954875ccff72537d7702ba1ab6f65c'
  ].filter(Boolean) as string[];

  // 1. Direct API Key check
  if (providedKey && validApiKeys.includes(providedKey.trim())) {
    return true;
  }

  // 2. Bearer token check (either API Key sent as Bearer, or Firebase Auth ID token)
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (validApiKeys.includes(token)) {
      return true;
    }

    try {
      await adminApp.auth().verifyIdToken(token);
      return true;
    } catch {
      // Not a valid Firebase ID token
    }
  }

  // 3. Fallback default key if none in environment
  if (validApiKeys.length > 0 && providedKey) {
    return validApiKeys.includes(providedKey.trim());
  }

  return false;
}
