import { NextRequest, NextResponse } from 'next/server';
import { processAccountsEnquiryThreeDayReminders } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';
    const authHeader = req.headers.get('authorization');

    if (
      process.env.NODE_ENV === 'production' &&
      authHeader !== `Bearer ${cronSecret}`
    ) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const result = await processAccountsEnquiryThreeDayReminders();
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Cron accounts-enquiry-reminders] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to process 3-day reminders' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
