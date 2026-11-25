import { NextRequest, NextResponse } from 'next/server';
import { recordEnquiryFollowUp } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const body = await req.json();
    if (!body?.stage || (body.stage !== 'franchisee_chase' && !body?.outcome)) {
      return NextResponse.json(
        { success: false, error: 'stage and outcome are required' },
        { status: 400 }
      );
    }

    const enquiry = await recordEnquiryFollowUp(enquiryId, {
      stage: body.stage,
      method: body.method,
      outcome: body.outcome || 'chased',
      notes: body.notes,
      actor: body.actor || 'accounts@mailplus.com.au',
      actorEmail: body.actorEmail,
      phoneNumber: body.phoneNumber,
      telephonyProvider: body.telephonyProvider,
      franchiseeId: body.franchiseeId,
      franchiseeName: body.franchiseeName,
    });

    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/follow-up] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to record follow-up' },
      { status: 400 }
    );
  }
}
