import { NextRequest, NextResponse } from 'next/server';
import { generateUnifiedCallsReport } from '@/services/unified-calls-reporting-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const fromParam = searchParams.get('from');
    const toParam = searchParams.get('to');
    const providerParam = searchParams.get('provider');
    const directionParam = searchParams.get('direction');
    const lineKeysParam = searchParams.get('lineKeys');
    const userIdsParam = searchParams.get('userIds');

    const now = Math.floor(Date.now() / 1000);
    let fromSeconds = fromParam ? Math.floor(new Date(fromParam).getTime() / 1000) : now - 2 * 24 * 3600;
    let toSeconds = toParam ? Math.floor(new Date(toParam).getTime() / 1000) : now;

    if (isNaN(fromSeconds)) fromSeconds = now - 2 * 24 * 3600;
    if (isNaN(toSeconds)) toSeconds = now;

    if (toSeconds < fromSeconds) {
      const tmp = fromSeconds;
      fromSeconds = toSeconds;
      toSeconds = tmp;
    }

    const provider: 'all' | 'aircall' | 'dialpad' | 'telcode' | '8x8' =
      providerParam === 'aircall' ||
      providerParam === 'dialpad' ||
      providerParam === 'telcode' ||
      providerParam === '8x8'
        ? providerParam
        : 'all';

    const direction: 'all' | 'inbound' | 'outbound' =
      directionParam === 'inbound' || directionParam === 'outbound' ? directionParam : 'all';

    const lineKeys = lineKeysParam
      ? lineKeysParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    const userIds = userIdsParam
      ? userIdsParam
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    const report = await generateUnifiedCallsReport({
      fromSeconds,
      toSeconds,
      provider,
      direction,
      lineKeys,
      userIds,
    });

    return NextResponse.json({
      success: true,
      timeframe: {
        from: new Date(fromSeconds * 1000).toISOString(),
        to: new Date(toSeconds * 1000).toISOString(),
      },
      ...report,
    });
  } catch (error: any) {
    console.error('[Unified Calls Report API Error]', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to generate unified calls report',
      },
      { status: 500 }
    );
  }
}
