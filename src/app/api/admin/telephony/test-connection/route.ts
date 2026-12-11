import { NextRequest, NextResponse } from 'next/server';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { testProviderConnectionServer } from '@/services/telephony-server';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const { provider, apiKey } = body;

    if (!provider || !['aircall', 'dialpad', 'telcode'].includes(provider)) {
      return NextResponse.json({ success: false, message: 'Invalid provider specified' }, { status: 400 });
    }

    const result = await testProviderConnectionServer(provider, apiKey);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Admin Telephony Test API] Error:', error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
