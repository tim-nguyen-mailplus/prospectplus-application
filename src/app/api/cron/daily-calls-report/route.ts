import { NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireCronOrAdmin } from '@/lib/api-auth';
import { sendDailyCallsReportEmail } from '@/services/daily-calls-report-server';

export const dynamic = 'force-dynamic';

async function handleCron(request: Request) {
  const auth = await requireCronOrAdmin(request);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const { searchParams } = new URL(request.url);
    const dateParam = searchParams.get('date') || undefined;
    const force = searchParams.get('force') === 'true';

    const db = getFirestore(adminApp);
    const configDoc = await db.collection('settings').doc('daily_calls_report').get();
    const config = configDoc.exists ? configDoc.data() || {} : {};

    const frequency = String(config.frequency || '08:00');
    if (frequency === 'disabled' && !force) {
      return NextResponse.json({
        success: true,
        skipped: true,
        reason: 'daily_calls_report is disabled in settings',
      });
    }

    const recipients: string[] =
      Array.isArray(config.recipients) && config.recipients.length > 0
        ? config.recipients.map((r: unknown) => String(r).trim()).filter(Boolean)
        : ['ankith.ravindran@mailplus.com.au'];

    const fromAddress = config.fromAddress ? String(config.fromAddress).trim() : undefined;

    const result = await sendDailyCallsReportEmail({
      recipients,
      date: dateParam,
      fromAddressOverride: fromAddress,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || 'Failed to send daily calls report' },
        { status: result.statusCode || 500 }
      );
    }

    return NextResponse.json({
      success: true,
      dateString: result.dateString,
      recipients,
      message: result.message,
    });
  } catch (error: any) {
    console.error('[Cron Daily Calls Report] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to run daily calls report cron' },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
