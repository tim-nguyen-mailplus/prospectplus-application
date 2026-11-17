import { NextRequest, NextResponse } from 'next/server';
import { sendWeeklyEnquiriesReportEmail } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const result = await sendWeeklyEnquiriesReportEmail({});
    return NextResponse.json({
      success: result.success,
      periodLabel: result.periodLabel,
      totalReceived: result.metrics.totalReceived,
      concededCount: result.metrics.conceded.count,
      atRiskCount: result.metrics.atRisk.count,
    });
  } catch (error: any) {
    console.error('[Cron weekly-accounts-enquiries-report] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Cron failed' },
      { status: 500 }
    );
  }
}
