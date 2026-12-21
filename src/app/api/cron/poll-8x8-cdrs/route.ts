import { NextResponse } from 'next/server';
import { requireCronOrAdmin } from '@/lib/api-auth';
import { pollAndCorrelate8x8Cdrs } from '@/services/telephony/eight-by-eight-sync';

export const dynamic = 'force-dynamic';

/**
 * Polls 8x8 Work CDRs every 1-2 minutes (via Cloud Scheduler with Bearer CRON_SECRET)
 * to correlate click-to-dial intents, auto-link manual/inbound calls, and fetch transcripts.
 */
export async function GET(request: Request) {
  const auth = await requireCronOrAdmin(request);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const { searchParams } = new URL(request.url);
    const lookbackRaw = Number(searchParams.get('lookbackMinutes') || '0');
    const lookbackMinutes =
      Number.isFinite(lookbackRaw) && lookbackRaw > 0 ? Math.min(lookbackRaw, 1440) : 0;
    const endTime = new Date();
    const startTime =
      lookbackMinutes > 0 ? new Date(endTime.getTime() - lookbackMinutes * 60 * 1000) : undefined;

    const result = await pollAndCorrelate8x8Cdrs(
      startTime ? { startTime, endTime } : undefined
    );
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Cron 8x8 CDRs] Error polling 8x8 CDRs:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to poll 8x8 CDRs' },
      { status: 500 }
    );
  }
}
