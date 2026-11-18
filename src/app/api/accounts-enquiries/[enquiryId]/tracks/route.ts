import { NextRequest, NextResponse } from 'next/server';
import { updateEnquiryTrack } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const body = await req.json();
    if (!body?.action) {
      return NextResponse.json(
        { success: false, error: 'action is required' },
        { status: 400 }
      );
    }

    const enquiry = await updateEnquiryTrack(enquiryId, {
      action: body.action,
      outcome: body.outcome,
      notes: body.notes,
      enquiryTypes: body.enquiryTypes,
      actor: body.actor || 'accounts@mailplus.com.au',
    });

    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    console.error('[PATCH /api/accounts-enquiries/tracks] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update enquiry track' },
      { status: 400 }
    );
  }
}
