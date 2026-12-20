import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { fetchTelcodeRecordingDownloadUrl } from '@/services/telephony/telcode-provider';

export const dynamic = 'force-dynamic';

const TELCODE_DISABLED = true;

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ recordingId: string }> }
) {
  if (TELCODE_DISABLED) {
    await context.params;
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const { errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const { recordingId } = await context.params;
    const cleanId = decodeURIComponent(recordingId || '').trim();
    if (!cleanId || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
      return NextResponse.json(
        { success: false, message: 'Invalid Telcode recording ID.' },
        { status: 400 }
      );
    }

    const settings = await getTelephonySettingsServer().catch(() => null);
    if (settings?.telcode?.enabled === false && settings?.activeProvider !== 'telcode') {
      return NextResponse.json(
        { success: false, message: 'Telcode is disabled in telephony settings.' },
        { status: 400 }
      );
    }

    const presignedUrl = await fetchTelcodeRecordingDownloadUrl(
      cleanId,
      settings?.telcode?.apiKey,
      settings?.telcode?.baseUrl
    );

    if (!presignedUrl) {
      return NextResponse.json(
        { success: false, message: 'Recording audio not found or unavailable in Telcode.' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, url: presignedUrl, recordingId: cleanId },
      {
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (error: any) {
    console.error('[Telcode Audio API] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
