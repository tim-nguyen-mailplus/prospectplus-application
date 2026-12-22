import { NextResponse } from 'next/server';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { sendDailyCallsReportEmail } from '@/services/daily-calls-report-server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const authResult = await requireAdminOrSuperAdmin(request);
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await request.json();
    const { recipients, date } = body;

    if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
      return NextResponse.json({ error: 'Recipients list is required' }, { status: 400 });
    }

    const result = await sendDailyCallsReportEmail({ recipients, date });
    if (!result.success) {
      return NextResponse.json({ error: result.error || 'Failed to transmit email' }, { status: result.statusCode || 500 });
    }

    return NextResponse.json({ message: result.message });
  } catch (error: any) {
    console.error('Error sending test calls report:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
