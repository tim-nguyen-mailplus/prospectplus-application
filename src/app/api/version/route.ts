import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Returns the active server build ID so open client tabs can detect
 * when a new deployment has gone live without requiring a hard refresh.
 */
export async function GET() {
  const buildId = process.env.NEXT_PUBLIC_BUILD_ID || 'dev';

  return NextResponse.json(
    { buildId },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      },
    }
  );
}
