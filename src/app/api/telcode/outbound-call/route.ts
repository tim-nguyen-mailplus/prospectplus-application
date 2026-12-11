import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { initiateTelcodeOutboundCall } from '@/services/telephony/telcode-provider';
import { getTelephonySettingsServer } from '@/services/telephony-server';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const toNumber = String(body.toNumber || body.number || '').trim();
    const extension = String(body.extension || body.fromUserId || '').trim();

    if (!toNumber) {
      return NextResponse.json({ success: false, message: 'Missing destination number (toNumber / number)' }, { status: 400 });
    }
    if (!extension) {
      return NextResponse.json({ success: false, message: 'Missing rep Telcode extension (extension / fromUserId)' }, { status: 400 });
    }

    const settings = await getTelephonySettingsServer();
    if (settings.telcode?.enabled === false && settings.activeProvider !== 'telcode') {
      return NextResponse.json({ success: false, message: 'Telcode is disabled in telephony settings.' }, { status: 400 });
    }

    const result = await initiateTelcodeOutboundCall({
      toNumber,
      extension,
      idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 400 });
  } catch (error: any) {
    console.error('[Telcode Outbound Call API] Error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
