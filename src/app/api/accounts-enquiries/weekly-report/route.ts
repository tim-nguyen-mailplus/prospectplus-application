import { NextRequest, NextResponse } from 'next/server';
import {
  getWeeklyEnquiriesReport,
  sendWeeklyEnquiriesReportEmail,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const periodStart = searchParams.get('start') || undefined;
    const periodEnd = searchParams.get('end') || undefined;

    const metrics = await getWeeklyEnquiriesReport(periodStart, periodEnd);
    return NextResponse.json({ success: true, metrics });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/weekly-report] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to generate weekly report' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await sendWeeklyEnquiriesReportEmail({
      recipients: body.recipients,
      periodStart: body.periodStart,
      periodEnd: body.periodEnd,
    });

    return NextResponse.json({ success: result.success, result });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/weekly-report] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to send weekly report' },
      { status: 500 }
    );
  }
}
