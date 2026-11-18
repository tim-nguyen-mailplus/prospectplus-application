import { NextRequest, NextResponse } from 'next/server';
import { updateEnquiryType } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ typeId: string }> }
) {
  try {
    const { typeId } = await context.params;
    const body = await req.json();
    const type = await updateEnquiryType(typeId, {
      label: body.label,
      description: body.description,
      defaultTrack: body.defaultTrack,
      triggersSarahEscalation: body.triggersSarahEscalation,
      requiresFranchiseeChase: body.requiresFranchiseeChase,
      active: body.active,
    });
    return NextResponse.json({ success: true, type });
  } catch (error: any) {
    console.error('[PATCH /api/accounts-enquiries/types] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update enquiry type' },
      { status: 400 }
    );
  }
}
