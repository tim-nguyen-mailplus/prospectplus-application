import { NextResponse } from 'next/server';
import { processScheduledCancellations } from '@/services/scheduled-service-transition';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';

    if (process.env.NODE_ENV === 'production' && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const result = await processScheduledCancellations();
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Cron API Error] process-scheduled-cancellations failed:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
