import { NextRequest, NextResponse } from 'next/server';
import { syncSignedCompaniesToRta } from '@/services/rta-company-sync-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function parseBoundedInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';
    const authHeader = req.headers.get('authorization');

    if (process.env.NODE_ENV === 'production' && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const limit = parseBoundedInt(searchParams.get('limit'), 500, 1, 5000);
    const concurrency = parseBoundedInt(searchParams.get('concurrency'), 10, 1, 25);
    const dryRun = searchParams.get('dryRun') === 'true';

    const result = await syncSignedCompaniesToRta({ limit, concurrency, dryRun });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Cron sync-rta-companies] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to sync signed companies to RTA' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
