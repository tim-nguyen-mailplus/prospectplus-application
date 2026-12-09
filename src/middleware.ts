import { NextRequest, NextResponse } from 'next/server';

/**
 * Default-deny Edge perimeter for all `/api/admin/*` endpoints.
 *
 * Next.js Middleware runs on the Edge Runtime where `firebase-admin` cannot
 * execute, so cryptographic token verification and role enforcement still
 * happen inside every route handler (`requireAdminOrSuperAdmin`,
 * `requireSuperAdmin`, `requireCronOrAdmin`, or role-scoped `requireUser`).
 *
 * This perimeter guarantees fail-closed protection: any request lacking a
 * Bearer token (or explicit machine header `x-cron-key` / `x-api-key`) is
 * immediately rejected with HTTP 401 before reaching any route handler.
 */
export function middleware(request: NextRequest) {
  if (request.method === 'OPTIONS') {
    return NextResponse.next();
  }

  const authHeader =
    request.headers.get('authorization') ||
    request.headers.get('Authorization') ||
    '';
  const hasBearer =
    authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length > 0;

  const cronKey = (
    request.headers.get('x-cron-key') ||
    request.headers.get('X-Cron-Key') ||
    ''
  ).trim();
  const apiKey = (
    request.headers.get('x-api-key') ||
    request.headers.get('X-Api-Key') ||
    ''
  ).trim();

  if (!hasBearer && !cronKey && !apiKey) {
    return NextResponse.json(
      {
        success: false,
        error: 'Unauthorized',
        message: 'Authentication required for admin endpoints.',
      },
      { status: 401 }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/api/admin/:path*'],
};
