import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import {
  fetch8x8RecordingContent,
  verify8x8AudioToken,
} from '@/services/telephony/eight-by-eight-provider';

export const dynamic = 'force-dynamic';

/**
 * Streams 8x8 Work call recording audio from 8x8 Cloud Storage v3 so native
 * `<audio controls>` players and direct download links work without exposing
 * 8x8 OAuth credentials to the browser.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ objectId: string }> }
) {
  const { objectId } = await context.params;
  const cleanObjectId = decodeURIComponent(objectId || '').trim();

  if (!cleanObjectId || !/^[a-zA-Z0-9_.:-]+$/.test(cleanObjectId)) {
    return NextResponse.json(
      { success: false, message: 'Invalid 8x8 recording object ID.' },
      { status: 400 }
    );
  }

  const region = (req.nextUrl.searchParams.get('region') || 'ap').trim() || 'ap';
  const token = (req.nextUrl.searchParams.get('token') || '').trim();

  // Allow either a signed HMAC token (for native <audio src="..."> tags) or an authenticated Firebase user
  const hasValidSignedToken = token ? verify8x8AudioToken(cleanObjectId, region, token) : false;
  if (!hasValidSignedToken) {
    const { errorResponse } = await requireUser(req);
    if (errorResponse) return errorResponse;
  }

  try {
    const settings = await getTelephonySettingsServer().catch(() => null);
    const { response, contentType, contentLength } = await fetch8x8RecordingContent(
      cleanObjectId,
      region,
      {
        pbxId: settings?.eightByEight?.pbxId,
        apiKey: settings?.eightByEight?.apiKey,
        apiSecret: settings?.eightByEight?.apiSecret,
        storageRegion: settings?.eightByEight?.storageRegion || region,
      }
    );

    const headers = new Headers();
    headers.set('Content-Type', contentType);
    if (contentLength) {
      headers.set('Content-Length', contentLength);
    }
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', 'private, max-age=300');

    return new NextResponse(response.body, {
      status: 200,
      headers,
    });
  } catch (error: any) {
    console.error('[8x8 Audio Proxy] Error streaming recording:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to stream 8x8 recording.' },
      { status: 500 }
    );
  }
}
