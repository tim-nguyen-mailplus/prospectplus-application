import { NextRequest, NextResponse } from 'next/server';
import { dispatchScheduledReportsCron } from '@/lib/report-builder-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const summary = await dispatchScheduledReportsCron(new Date());
    return NextResponse.json({ success: true, ...summary });
  } catch (err: any) {
    console.error('[Cron run-scheduled-reports] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Cron failed' },
      { status: 500 }
    );
  }
}
