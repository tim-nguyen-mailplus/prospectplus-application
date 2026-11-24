import { NextRequest, NextResponse } from 'next/server';
import { acceptEnquiryOffer } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const body = await req.json().catch(() => ({}));

    const enquiry = await acceptEnquiryOffer(enquiryId, {
      actor: body.actor || 'accounts@mailplus.com.au',
      fromEmail: body.fromEmail,
      method: body.method || 'email_yes',
      notes: body.notes,
      offeredRate:
        body.offeredRate !== undefined ? Number(body.offeredRate) : undefined,
      respondedAt: body.respondedAt,
      sendConfirmationToCustomer: body.sendConfirmationToCustomer !== false,
      customerEmailOptions: body.customerEmailOptions,
    });

    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/accept-offer] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to apply offer' },
      { status: 400 }
    );
  }
}
