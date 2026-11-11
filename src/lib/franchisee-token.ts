import crypto from 'crypto';

// Secret key derivation (32 bytes)
const SECRET =
  process.env.EXTERNAL_API_KEY ||
  process.env.MAILPLUS_GENERAL_API_KEY ||
  process.env.NEXTAUTH_SECRET ||
  'FranchiseeContactSecKey2026!!!';

const ENCRYPTION_KEY = crypto.createHash('sha256').update(SECRET).digest(); // 32 bytes
const IV_LENGTH = 16;
const TOKEN_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 days validity

export interface FranchiseeTokenPayload {
  uid: string;
  email: string;
  franchiseeId?: string;
  timestamp: number;
}

/**
 * Encrypts a user payload into a secure URL-safe base64 token.
 */
export function generateFranchiseeProfileToken(payload: {
  uid?: string;
  email?: string;
  franchiseeId?: string;
}): string {
  try {
    const rawEmail = (payload.email || '').trim().toLowerCase();
    const effectiveEmail =
      rawEmail ||
      (payload.franchiseeId
        ? `franchisee-${payload.franchiseeId}@portal.mailplus.com.au`
        : `franchisee-${payload.uid || 'guest'}@portal.mailplus.com.au`);

    const fullPayload: FranchiseeTokenPayload = {
      uid: payload.uid || payload.franchiseeId || 'franchisee_guest',
      email: effectiveEmail,
      franchiseeId: payload.franchiseeId ? String(payload.franchiseeId) : undefined,
      timestamp: Date.now(),
    };

    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv('aes-256-cbc', ENCRYPTION_KEY, iv);
    let encrypted = cipher.update(JSON.stringify(fullPayload), 'utf8', 'hex');
    encrypted += cipher.final('hex');

    // Combine IV:Ciphertext and base64url encode
    const token = iv.toString('hex') + ':' + encrypted;
    return Buffer.from(token, 'utf8')
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  } catch (error) {
    console.error('[Franchisee Token] Error generating token:', error);
    throw new Error('Failed to generate secure token');
  }
}

/**
 * Decrypts and verifies a token. Returns the payload or null if invalid or expired.
 */
export function verifyFranchiseeProfileToken(
  token: string,
  maxAgeMs = TOKEN_MAX_AGE_MS
): FranchiseeTokenPayload | null {
  if (!token) return null;
  try {
    let base64 = token.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    const rawToken = Buffer.from(base64, 'base64').toString('utf8');
    const parts = rawToken.split(':');
    if (parts.length !== 2) return null;

    const iv = Buffer.from(parts[0], 'hex');
    const encryptedText = Buffer.from(parts[1], 'hex');

    const decipher = crypto.createDecipheriv('aes-256-cbc', ENCRYPTION_KEY, iv);
    let decrypted = decipher.update(encryptedText);
    decrypted = Buffer.concat([decrypted, decipher.final()]);

    const parsed: FranchiseeTokenPayload = JSON.parse(decrypted.toString('utf8'));

    // Check expiration
    if (Date.now() - parsed.timestamp > maxAgeMs) {
      console.warn('[Franchisee Token] Token expired:', parsed.email);
      return null;
    }

    if (!parsed.uid && !parsed.franchiseeId && !parsed.email) {
      return null;
    }

    if (!parsed.email && parsed.franchiseeId) {
      parsed.email = `franchisee-${parsed.franchiseeId}@portal.mailplus.com.au`;
    }
    if (!parsed.uid && parsed.franchiseeId) {
      parsed.uid = parsed.franchiseeId;
    }

    return parsed;
  } catch (error) {
    console.warn('[Franchisee Token] Token verification failed:', error);
    return null;
  }
}
