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
    const result = await pollAndCorrelate8x8Cdrs();
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Cron 8x8 CDRs] Error polling 8x8 CDRs:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to poll 8x8 CDRs' },
      { status: 500 }
    );
  }
}
