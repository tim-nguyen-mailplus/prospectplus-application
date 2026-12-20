import { NextRequest, NextResponse } from 'next/server';
import { generateTelcodeCallsReport } from '@/services/telcode-reporting-server';

export const dynamic = 'force-dynamic';

const TELCODE_DISABLED = true;

export async function GET(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const now = new Date();
    const defaultFrom = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString();

    const fromIso = searchParams.get('from') || defaultFrom;
    const toIso = searchParams.get('to') || now.toISOString();
    const priority = searchParams.get('priority') || 'all';
    const messageTeam = searchParams.get('messageTeam') || 'all';
    const matchStatusParam = searchParams.get('matchStatus');
    const matchStatus: 'all' | 'matched' | 'unassigned' =
      matchStatusParam === 'matched' || matchStatusParam === 'unassigned' ? matchStatusParam : 'all';
    const directionParam = searchParams.get('direction');
    const direction: 'all' | 'inbound' | 'outbound' =
      directionParam === 'inbound' || directionParam === 'outbound' ? directionParam : 'all';
    const officeHoursParam = searchParams.get('officeHours');
    const officeHours: 'all' | 'after_hours' | 'office_hours' =
      officeHoursParam === 'after_hours' || officeHoursParam === 'office_hours' ? officeHoursParam : 'all';
    const sourceModeParam = searchParams.get('sourceMode');
    const sourceMode: 'all' | 'virtual_assistant' =
      sourceModeParam === 'virtual_assistant' ? 'virtual_assistant' : 'all';
    const search = searchParams.get('search') || '';

    const report = await generateTelcodeCallsReport({
      fromIso,
      toIso,
      priority,
      messageTeam,
      matchStatus,
      direction,
      officeHours,
      sourceMode,
      search,
    });

    return NextResponse.json({
      success: true,
      timeframe: { from: fromIso, to: toIso },
      ...report,
    });
  } catch (error: any) {
    console.error('[Telcode Calls Report API Error]', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to generate Telcode calls report',
      },
      { status: 500 }
    );
  }
}
