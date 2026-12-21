import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getAuth, DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { UserRole } from '@/lib/types';
import { SUPER_ADMIN_UIDS, FRANCHISEE_IMPERSONATION_ALLOWED_UIDS } from '@/lib/constants';

const db = getFirestore(adminApp);

/**
 * Resolves the effective UID when an authorized Admin or Super Admin sends `x-impersonate-uid`.
 * Super Admins (in SUPER_ADMIN_UIDS) can impersonate any user; other Admins can impersonate Franchisees.
 */
export async function resolveImpersonatedUid(
  request: Request,
  callerUid: string
): Promise<string> {
  const impersonateUid = (request.headers.get('x-impersonate-uid') || '').trim();
  if (!impersonateUid || impersonateUid === callerUid) {
    return callerUid;
  }

  try {
    if (SUPER_ADMIN_UIDS.includes(callerUid)) {
      const targetDoc = await db.collection('users').doc(impersonateUid).get();
      return targetDoc.exists ? impersonateUid : callerUid;
    }

    let isCallerAuthorizedForFranchiseeImpersonation =
      FRANCHISEE_IMPERSONATION_ALLOWED_UIDS.includes(callerUid);

    if (!isCallerAuthorizedForFranchiseeImpersonation) {
      const callerDoc = await db.collection('users').doc(callerUid).get();
      if (!callerDoc.exists) return callerUid;
      const callerData = callerDoc.data() || {};
      const checkRole = (r?: unknown) => {
        const norm = String(r || '').trim().toLowerCase();
        return norm === 'admin' || norm === 'superadmin' || norm === 'super user';
      };
      isCallerAuthorizedForFranchiseeImpersonation =
        checkRole(callerData.role) ||
        checkRole(callerData.activeRole) ||
        (Array.isArray(callerData.assignedRoles) && callerData.assignedRoles.some(checkRole));
    }

    if (!isCallerAuthorizedForFranchiseeImpersonation) return callerUid;

    const targetDoc = await db.collection('users').doc(impersonateUid).get();
    if (!targetDoc.exists) return callerUid;
    const targetData = targetDoc.data() || {};
    const targetRole = String(targetData.activeRole || targetData.role || '').trim().toLowerCase();
    if (
      targetRole === 'franchisee' ||
      targetData.franchiseeId ||
      (Array.isArray(targetData.linkedFranchisees) && targetData.linkedFranchisees.length > 0)
    ) {
      return impersonateUid;
    }
  } catch (err) {
    console.warn('[API Auth] Failed to resolve impersonated UID:', err);
  }

  return callerUid;
}

export interface AuthUser {
  uid: string;
  email?: string;
  role: string;
  activeRole?: string;
  assignedRoles: string[];
  userProfile: Record<string, any>;
  decodedToken: DecodedIdToken;
}

export type RateLimitTier =
  | 'tier1_automation'
  | 'tier2_admin'
  | 'tier3_sales_management'
  | 'tier4_sales_frontline'
  | 'tier5_franchisee'
  | 'tier6_finance'
  | 'tier7_blocked';

export interface RateLimitConfig {
  burstPerMin: number;
  dailyCap: number;
}

export interface RequireUserOptions {
  allowedRoles?: string[];
  disallowedRoles?: string[];
  actionKey?: string;
  campaignHourlyLimit?: number;
}

// In-memory sliding-window trackers
interface WindowBucket {
  count: number;
  expiresAt: number;
}

const minuteBuckets = new Map<string, WindowBucket>();
const dayBuckets = new Map<string, WindowBucket>();
const hourBuckets = new Map<string, WindowBucket>();

// Periodic cleanup of expired windows
let lastCleanup = Date.now();
function cleanupExpiredBuckets() {
  const now = Date.now();
  if (now - lastCleanup < 60000) return; // run at most once per minute
  lastCleanup = now;

  for (const [key, bucket] of minuteBuckets.entries()) {
    if (now > bucket.expiresAt) minuteBuckets.delete(key);
  }
  for (const [key, bucket] of dayBuckets.entries()) {
    if (now > bucket.expiresAt) dayBuckets.delete(key);
  }
  for (const [key, bucket] of hourBuckets.entries()) {
    if (now > bucket.expiresAt) hourBuckets.delete(key);
  }
}

/**
 * Maps any UserRole or string to its operational rate limit tier.
 */
export function getRoleTier(roleName?: string): RateLimitTier {
  if (!roleName) return 'tier7_blocked';
  const r = roleName.trim().toLowerCase();

  // Tier 7: Base / blocked role
  if (r === 'user') {
    return 'tier7_blocked';
  }

  // Tier 2: System Admin & Marketing Power Users
  if (
    r === 'super user' ||
    r === 'admin' ||
    r === 'outbound admin' ||
    r === 'data admin' ||
    r === 'marketing manager'
  ) {
    return 'tier2_admin';
  }

  // Tier 3: Sales Management & Operations
  if (
    r === 'sales manager' ||
    r === 'field sales admin' ||
    r === 'lead gen admin' ||
    r === 'operations'
  ) {
    return 'tier3_sales_management';
  }

  // Tier 4: Frontline Sales & Customer Engagement
  if (
    r === 'account managers' ||
    r === 'account manager' ||
    r === 'field sales' ||
    r === 'lead gen' ||
    r === 'dialers' ||
    r === 'dialer' ||
    r === 'customer success' ||
    r === 'customer service'
  ) {
    return 'tier4_sales_frontline';
  }

  // Tier 5: Franchisees & Territory Owners
  if (r === 'franchisee') {
    return 'tier5_franchisee';
  }

  // Tier 6: Finance & Back-Office
  if (
    r === 'finance' ||
    r === 'debt management' ||
    r === 'finance manager' ||
    r === 'finanace manager' ||
    r === 'dashback'
  ) {
    return 'tier6_finance';
  }

  return 'tier4_sales_frontline';
}

/**
 * Resolves the effective rate limits for a user considering role tiers,
 * Firestore user document overrides, and environment variables.
 */
export function resolveRateLimits(user: AuthUser): RateLimitConfig | null {
  // Check if rate limiting is globally disabled
  if (process.env.RATE_LIMIT_DISABLED === 'true') {
    return null; // Unlimited / bypass
  }

  // Check per-user override in Firestore userProfile
  if (user.userProfile.rateLimitExempt === true) {
    return null; // Unlimited / bypass
  }

  if (user.userProfile.customRateLimit) {
    const c = user.userProfile.customRateLimit;
    return {
      burstPerMin: Number(c.burstLimit || c.burstPerMin || 120),
      dailyCap: Number(c.dailyCap || 3000)
    };
  }

  const effectiveRole = user.activeRole || user.role || 'user';
  const tier = getRoleTier(effectiveRole);

  switch (tier) {
    case 'tier2_admin':
      return {
        burstPerMin: parseInt(process.env.RATE_LIMIT_SMS_ADMIN_BURST || '500', 10),
        dailyCap: parseInt(process.env.RATE_LIMIT_SMS_ADMIN_DAILY || '10000', 10)
      };

    case 'tier3_sales_management':
      return {
        burstPerMin: parseInt(process.env.RATE_LIMIT_SMS_MGMT_BURST || '300', 10),
        dailyCap: parseInt(process.env.RATE_LIMIT_SMS_MGMT_DAILY || '5000', 10)
      };

    case 'tier4_sales_frontline':
      return {
        burstPerMin: parseInt(process.env.RATE_LIMIT_SMS_REP_BURST || '120', 10),
        dailyCap: parseInt(process.env.RATE_LIMIT_SMS_REP_DAILY || '3000', 10)
      };

    case 'tier5_franchisee':
      return {
        burstPerMin: parseInt(process.env.RATE_LIMIT_SMS_FRANCHISEE_BURST || '60', 10),
        dailyCap: parseInt(process.env.RATE_LIMIT_SMS_FRANCHISEE_DAILY || '1000', 10)
      };

    case 'tier6_finance':
      return {
        burstPerMin: parseInt(process.env.RATE_LIMIT_SMS_FINANCE_BURST || '30', 10),
        dailyCap: parseInt(process.env.RATE_LIMIT_SMS_FINANCE_DAILY || '500', 10)
      };

    case 'tier7_blocked':
    default:
      return {
        burstPerMin: 0,
        dailyCap: 0
      };
  }
}

/**
 * Checks in-memory sliding-window rate limit for a user.
 * Returns null if within quota, or a 429 response if exceeded.
 */
export function checkRateLimit(
  actionKey: string,
  user: AuthUser,
  customHourlyLimit?: number
): NextResponse | null {
  cleanupExpiredBuckets();

  const limits = resolveRateLimits(user);
  if (!limits) {
    return null; // Unlimited
  }

  if (limits.burstPerMin <= 0 || limits.dailyCap <= 0) {
    return NextResponse.json(
      {
        success: false,
        error: 'Forbidden',
        message: `Users with role "${user.activeRole || user.role || 'user'}" are not authorized to dispatch SMS.`
      },
      { status: 403 }
    );
  }

  const now = Date.now();
  const minKey = `${actionKey}:min:${user.uid}`;
  const dayKey = `${actionKey}:day:${user.uid}`;

  // 1. Check Burst (Per-Minute) Window
  let minBucket = minuteBuckets.get(minKey);
  if (!minBucket || now > minBucket.expiresAt) {
    minBucket = { count: 0, expiresAt: now + 60000 };
    minuteBuckets.set(minKey, minBucket);
  }

  if (minBucket.count >= limits.burstPerMin) {
    const retrySec = Math.max(1, Math.ceil((minBucket.expiresAt - now) / 1000));
    console.warn(`[RateLimit] User ${user.uid} (${user.email}) exceeded burst limit (${limits.burstPerMin}/min) on ${actionKey}.`);
    return NextResponse.json(
      {
        success: false,
        error: 'Rate limit exceeded',
        message: `Per-minute dispatch quota exceeded (${limits.burstPerMin}/min). Please wait ${retrySec}s before retrying.`,
        retryAfter: retrySec
      },
      {
        status: 429,
        headers: { 'Retry-After': String(retrySec) }
      }
    );
  }

  // 2. Check Daily Cap Window
  let dayBucket = dayBuckets.get(dayKey);
  if (!dayBucket || now > dayBucket.expiresAt) {
    dayBucket = { count: 0, expiresAt: now + 86400000 };
    dayBuckets.set(dayKey, dayBucket);
  }

  if (dayBucket.count >= limits.dailyCap) {
    const retrySec = Math.max(1, Math.ceil((dayBucket.expiresAt - now) / 1000));
    console.warn(`[RateLimit] User ${user.uid} (${user.email}) exceeded daily limit (${limits.dailyCap}/day) on ${actionKey}.`);
    return NextResponse.json(
      {
        success: false,
        error: 'Rate limit exceeded',
        message: `Daily dispatch cap reached (${limits.dailyCap}/day). Quota resets in ${Math.ceil(retrySec / 3600)}h.`,
        retryAfter: retrySec
      },
      {
        status: 429,
        headers: { 'Retry-After': String(retrySec) }
      }
    );
  }

  // 3. Optional Campaign Hourly Cap Window
  if (customHourlyLimit && customHourlyLimit > 0) {
    const hourKey = `${actionKey}:hour:${user.uid}`;
    let hourBucket = hourBuckets.get(hourKey);
    if (!hourBucket || now > hourBucket.expiresAt) {
      hourBucket = { count: 0, expiresAt: now + 3600000 };
      hourBuckets.set(hourKey, hourBucket);
    }
    if (hourBucket.count >= customHourlyLimit) {
      const retrySec = Math.max(1, Math.ceil((hourBucket.expiresAt - now) / 1000));
      return NextResponse.json(
        {
          success: false,
          error: 'Rate limit exceeded',
          message: `Campaign launch limit reached (${customHourlyLimit}/hour). Please wait before launching another campaign.`,
          retryAfter: retrySec
        },
        {
          status: 429,
          headers: { 'Retry-After': String(retrySec) }
        }
      );
    }
    hourBucket.count++;
  }

  // Increment counters
  minBucket.count++;
  dayBucket.count++;

  return null;
}

/**
 * Standard Next.js route middleware helper:
 * 1. Verifies Bearer ID token with Firebase Admin Auth
 * 2. Fetches user document from Firestore users/{uid}
 * 3. Validates roles and permissions
 * 4. Applies sliding-window rate limiting if actionKey is supplied
 */
/**
 * Cryptographically verifies a Firebase Bearer ID token without enforcing role restrictions
 * or applying x-impersonate-uid. Intended for auth/2FA lifecycle endpoints where the caller
 * must act strictly on their own Firebase Auth identity.
 */
export async function verifyFirebaseCaller(
  request: Request
): Promise<{ uid: string; email?: string; decodedToken: DecodedIdToken; errorResponse?: undefined } | { uid?: undefined; errorResponse: NextResponse }> {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized',
          message: 'Missing or malformed Authorization header. Bearer ID token required.',
        },
        { status: 401 }
      ),
    };
  }

  const idToken = authHeader.substring(7).trim();
  try {
    const decodedToken = await getAuth(adminApp).verifyIdToken(idToken);
    return {
      uid: decodedToken.uid,
      email: decodedToken.email,
      decodedToken,
    };
  } catch (authErr: any) {
    console.error('[API Auth] Firebase verifyIdToken failed:', authErr?.message || authErr);
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized',
          message: 'Invalid or expired Firebase authentication token.',
        },
        { status: 401 }
      ),
    };
  }
}

export async function requireUser(
  request: Request,
  options?: RequireUserOptions
): Promise<{ user: AuthUser; errorResponse?: undefined } | { user?: undefined; errorResponse: NextResponse }> {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized',
          message: 'Missing or malformed Authorization header. Bearer ID token required.'
        },
        { status: 401 }
      )
    };
  }

  const idToken = authHeader.substring(7).trim();
  let decodedToken: DecodedIdToken;

  try {
    decodedToken = await getAuth(adminApp).verifyIdToken(idToken);
  } catch (authErr: any) {
    console.error('[API Auth] Firebase verifyIdToken failed:', authErr.message || authErr);
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized',
          message: 'Invalid or expired Firebase authentication token.'
        },
        { status: 401 }
      )
    };
  }

  const effectiveUid = await resolveImpersonatedUid(request, decodedToken.uid);

  // Fetch user profile from Firestore
  let userProfile: Record<string, any> = {};
  try {
    const userDoc = await db.collection('users').doc(effectiveUid).get();
    if (userDoc.exists) {
      userProfile = userDoc.data() || {};
    }
  } catch (dbErr) {
    console.warn(`[API Auth] Could not fetch Firestore profile for ${effectiveUid}:`, dbErr);
  }

  const role = (userProfile.role || userProfile.activeRole || 'user').trim();
  const activeRole = (userProfile.activeRole || userProfile.role || 'user').trim();
  const assignedRoles: string[] = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles
    : [role];

  const authUser: AuthUser = {
    uid: effectiveUid,
    email: effectiveUid === decodedToken.uid ? (decodedToken.email || userProfile.email) : userProfile.email,
    role,
    activeRole,
    assignedRoles,
    userProfile,
    decodedToken
  };

  const isSuperAdmin = SUPER_ADMIN_UIDS.includes(effectiveUid);

  // Block base 'user' role by default (Super Admins are exempt)
  const normalizedEffectiveRole = activeRole.toLowerCase();
  if (!isSuperAdmin && normalizedEffectiveRole === 'user' && !options?.allowedRoles?.includes('user')) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
          message: 'Accounts with standard "user" role do not have permission to access this endpoint.'
        },
        { status: 403 }
      )
    };
  }

  // Validate allowedRoles whitelist if provided (Super Admins bypass role whitelist)
  if (!isSuperAdmin && options?.allowedRoles && options.allowedRoles.length > 0) {
    const allowedLower = options.allowedRoles.map((r) => r.toLowerCase());
    const hasAllowedRole =
      allowedLower.includes(activeRole.toLowerCase()) ||
      allowedLower.includes(role.toLowerCase()) ||
      assignedRoles.some((ar) => allowedLower.includes(ar.toLowerCase()));

    if (!hasAllowedRole) {
      return {
        errorResponse: NextResponse.json(
          {
            success: false,
            error: 'Forbidden',
            message: `User role "${activeRole}" is not authorized for this operation.`
          },
          { status: 403 }
        )
      };
    }
  }

  // Validate disallowedRoles blacklist if provided
  if (options?.disallowedRoles && options.disallowedRoles.length > 0) {
    const disallowedLower = options.disallowedRoles.map((r) => r.toLowerCase());
    const isDisallowed =
      disallowedLower.includes(activeRole.toLowerCase()) ||
      disallowedLower.includes(role.toLowerCase());

    if (isDisallowed) {
      return {
        errorResponse: NextResponse.json(
          {
            success: false,
            error: 'Forbidden',
            message: `User role "${activeRole}" is prohibited from this operation.`
          },
          { status: 403 }
        )
      };
    }
  }

  // Check rate limit if actionKey is provided
  if (options?.actionKey) {
    const rateLimitError = checkRateLimit(options.actionKey, authUser, options.campaignHourlyLimit);
    if (rateLimitError) {
      return { errorResponse: rateLimitError };
    }
  }

  return { user: authUser };
}

/**
 * Enforces that the request is made by an authenticated Super Administrator.
 * Cryptographically verifies the Firebase Bearer token and checks against SUPER_ADMIN_UIDS.
 */
export async function requireSuperAdmin(
  request: Request
): Promise<{ user: AuthUser; errorResponse?: undefined } | { user?: undefined; errorResponse: NextResponse }> {
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized',
          message: 'Missing or malformed Authorization header. Bearer ID token required.'
        },
        { status: 401 }
      )
    };
  }

  const idToken = authHeader.substring(7).trim();
  let decodedToken: DecodedIdToken;

  try {
    decodedToken = await getAuth(adminApp).verifyIdToken(idToken);
  } catch (authErr: any) {
    console.error('[API Auth] Firebase verifyIdToken failed in requireSuperAdmin:', authErr.message || authErr);
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Unauthorized',
          message: 'Invalid or expired Firebase authentication token.'
        },
        { status: 401 }
      )
    };
  }

  const effectiveUid = await resolveImpersonatedUid(request, decodedToken.uid);

  if (!SUPER_ADMIN_UIDS.includes(effectiveUid)) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
          message: 'Forbidden: Only Super Administrators can perform this action.'
        },
        { status: 403 }
      )
    };
  }

  // Fetch user profile from Firestore
  let userProfile: Record<string, any> = {};
  try {
    const userDoc = await db.collection('users').doc(effectiveUid).get();
    if (userDoc.exists) {
      userProfile = userDoc.data() || {};
    }
  } catch (dbErr) {
    console.warn(`[API Auth] Could not fetch Firestore profile for Super Admin ${effectiveUid}:`, dbErr);
  }

  const role = (userProfile.role || userProfile.activeRole || 'super user').trim();
  const activeRole = (userProfile.activeRole || userProfile.role || 'super user').trim();
  const assignedRoles: string[] = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles
    : [role];

  const authUser: AuthUser = {
    uid: effectiveUid,
    email: effectiveUid === decodedToken.uid ? (decodedToken.email || userProfile.email) : userProfile.email,
    role,
    activeRole,
    assignedRoles,
    userProfile,
    decodedToken
  };

  return { user: authUser };
}

/**
 * Enforces that the request is made by an authenticated Admin or Super Administrator.
 */
export async function requireAdminOrSuperAdmin(
  request: Request
): Promise<{ user: AuthUser; errorResponse?: undefined } | { user?: undefined; errorResponse: NextResponse }> {
  return requireUser(request, {
    allowedRoles: [
      'super user',
      'admin',
      'outbound admin',
      'data admin',
      'operations'
    ]
  });
}

/**
 * Validates background Cron / Server calls against CRON_SECRET.
 * Also permits authenticated Admin/Marketing users if triggered from UI.
 */
export async function requireCronOrAdmin(
  request: Request
): Promise<{ isCron?: boolean; user?: AuthUser; errorResponse?: NextResponse }> {
  const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';
  const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
  const cronHeader = request.headers.get('x-cron-key') || request.headers.get('X-Cron-Key');

  // 1. Check CRON_SECRET Bearer or header
  if (cronSecret) {
    if (authHeader && authHeader === `Bearer ${cronSecret}`) {
      return { isCron: true };
    }
    if (cronHeader && cronHeader === cronSecret) {
      return { isCron: true };
    }
  }

  // 2. If not cron secret, check if caller is an authenticated Admin / Marketing user
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const authResult = await requireUser(request, {
      allowedRoles: [
        'super user',
        'admin',
        'Outbound Admin',
        'Data Admin',
        'Marketing Manager',
        'Sales Manager',
        'Operations',
        'Customer Service',
        'Customer Success'
      ]
    });

    if (authResult.user) {
      return { user: authResult.user };
    }
  }

  return {
    errorResponse: NextResponse.json(
      {
        success: false,
        error: 'Unauthorized',
        message: 'Invalid or missing CRON_SECRET or administrative authorization.'
      },
      { status: 401 }
    )
  };
}
