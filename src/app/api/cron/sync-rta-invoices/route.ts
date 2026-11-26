import { NextRequest, NextResponse } from 'next/server';
import { syncUnsyncedInvoicesToRta } from '@/services/rta-invoice-sync-server';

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
    const limit = parseBoundedInt(searchParams.get('limit'), 1000, 1, 5000);
    const concurrency = parseBoundedInt(searchParams.get('concurrency'), 15, 1, 25);
    const rawScanLimit = searchParams.get('scanLimit');
    const scanLimit = rawScanLimit ? parseBoundedInt(rawScanLimit, 2000, 1, 200000) : undefined;
    const dryRun = searchParams.get('dryRun') === 'true';

    const result = await syncUnsyncedInvoicesToRta({ limit, concurrency, scanLimit, dryRun });
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Cron sync-rta-invoices] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to sync invoices to RTA' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
