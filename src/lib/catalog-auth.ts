import { NextResponse } from 'next/server';
import { requireUser, type AuthUser } from '@/lib/api-auth';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';

const CATALOG_EDIT_ROLES = [
  'admin',
  'super_admin',
  'super admin',
  'super user',
  'superadmin',
  'finance manager',
  'finanace manager',
];

const EXCLUDED_CATALOG_EMAILS = new Set(['aleyna.harnett@mailplus.com.au']);

type CatalogAuthResult =
  | { user: AuthUser; errorResponse?: undefined }
  | { user?: undefined; errorResponse: NextResponse };

/**
 * Verifies a signed-in non-'user' Firebase caller for read-only catalog endpoints.
 */
export async function requireCatalogRead(request: Request): Promise<CatalogAuthResult> {
  return requireUser(request, { disallowedRoles: ['user'] });
}

/**
 * Verifies an Admin, Super Admin, or Finance Manager caller via Firebase ID token
 * for catalog and pricing mutation endpoints.
 */
export async function requireCatalogEdit(request: Request): Promise<CatalogAuthResult> {
  const authResult = await requireUser(request, { allowedRoles: CATALOG_EDIT_ROLES });
  if (authResult.errorResponse || !authResult.user) {
    return authResult;
  }

  const emailLower = String(
    authResult.user.email || authResult.user.userProfile?.email || ''
  )
    .trim()
    .toLowerCase();

  if (
    EXCLUDED_ACCOUNTING_UIDS.includes(authResult.user.uid) ||
    EXCLUDED_CATALOG_EMAILS.has(emailLower)
  ) {
    return {
      errorResponse: NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
          message: 'Unauthorized: Only Admins, Super Admins, or Finance Managers can modify catalog items.',
        },
        { status: 403 }
      ),
    };
  }

  return { user: authResult.user };
}
