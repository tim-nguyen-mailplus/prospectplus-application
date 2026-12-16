import { NextRequest, NextResponse } from 'next/server';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { getTelephonySettingsServer, updateTelephonySettingsServer } from '@/services/telephony-server';

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;
  try {
    const settings = await getTelephonySettingsServer();
    // Return sanitized settings (mask sensitive token lengths if needed)
    return NextResponse.json({
      success: true,
      settings: {
        ...settings,
        aircall: {
          ...settings.aircall,
          apiId: settings.aircall?.apiId ? '••••••••' + settings.aircall.apiId.slice(-4) : '',
          apiToken: settings.aircall?.apiToken ? '••••••••' : '',
        },
        dialpad: {
          ...settings.dialpad,
          apiKey: settings.dialpad?.apiKey ? '••••••••' + settings.dialpad.apiKey.slice(-4) : '',
        },
        telcode: {
          ...settings.telcode,
          apiKey: settings.telcode?.apiKey ? '••••••••' + settings.telcode.apiKey.slice(-4) : '',
          apiSecret: settings.telcode?.apiSecret ? '••••••••' : '',
        },
        eightByEight: {
          ...settings.eightByEight,
          apiKey: settings.eightByEight?.apiKey ? '••••••••' + settings.eightByEight.apiKey.slice(-4) : '',
          apiSecret: settings.eightByEight?.apiSecret ? '••••••••' : '',
          webhookSecret: settings.eightByEight?.webhookSecret ? '••••••••' : '',
        },
      }
    });
  } catch (error: any) {
    console.error('[Admin Telephony API] GET error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const { activeProvider, aircall, dialpad, telcode, eightByEight } = body;

    if (activeProvider && !['dialpad', 'telcode', '8x8'].includes(activeProvider)) {
      return NextResponse.json({ success: false, error: 'Invalid provider. Must be "dialpad", "telcode", or "8x8"' }, { status: 400 });
    }

    const updated = await updateTelephonySettingsServer(
      {
        activeProvider,
        aircall,
        dialpad,
        telcode,
        eightByEight,
      },
      user.email || user.uid
    );

    return NextResponse.json({ success: true, settings: updated });
  } catch (error: any) {
    console.error('[Admin Telephony API] POST error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
