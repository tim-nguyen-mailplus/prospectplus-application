import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { fetchTelcodeCall } from '@/services/telephony/telcode-provider';
import { syncRecentTelcodeCallForLead, syncTelcodeWebhookPayload } from '@/services/telephony/telcode-sync';

const TELCODE_DISABLED = true;

export async function POST(req: NextRequest) {
  if (TELCODE_DISABLED) {
    return NextResponse.json(
      { disabled: true, message: 'Telcode integration has been disabled.' },
      { status: 410 }
    );
  }

  const { errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const { leadId, phoneNumber, activityId, manualCallId, collectionType } = body;

    if (!leadId && !phoneNumber && !manualCallId) {
      return NextResponse.json(
        { success: false, message: 'Missing leadId, phoneNumber, or manualCallId' },
        { status: 400 }
      );
    }

    if (manualCallId) {
      const callData = await fetchTelcodeCall(String(manualCallId).trim());
      if (!callData) {
        return NextResponse.json(
          {
            success: false,
            message: `Could not retrieve call details for Telcode Call ID "${manualCallId}".`,
          },
          { status: 404 }
        );
      }

      const res = await syncTelcodeWebhookPayload(callData as Record<string, any>, {
        overrideTarget: leadId
          ? { leadId, collectionType: collectionType || 'leads', activityId }
          : undefined,
      });
      return NextResponse.json(res, { status: res.success ? 200 : 400 });
    }

    const res = await syncRecentTelcodeCallForLead(
      leadId,
      phoneNumber,
      collectionType || 'leads',
      activityId
    );
    return NextResponse.json(res, { status: res.success ? 200 : 400 });
  } catch (error: any) {
    console.error('[Telcode Sync Call API] Error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Internal Server Error' }, { status: 500 });
  }
}
