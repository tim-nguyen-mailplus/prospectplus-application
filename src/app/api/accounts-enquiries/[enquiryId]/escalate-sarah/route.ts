import { NextRequest, NextResponse } from 'next/server';
import { escalateEnquiryToSarah } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const body = await req.json().catch(() => ({}));

    const enquiry = await escalateEnquiryToSarah(enquiryId, {
      actor: body.actor || 'accounts@mailplus.com.au',
      reasons: body.reasons,
      notes: body.notes,
      assignedCsUserName: body.assignedCsUserName,
      assignedCsUserEmail: body.assignedCsUserEmail,
      respondedAt: body.respondedAt,
      isDeclinedOffer: Boolean(body.isDeclinedOffer),
      keepFinanceFranchiseeChaseOpen: Boolean(body.keepFinanceFranchiseeChaseOpen),
      financeChaseReasons: body.financeChaseReasons,
    });

    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/escalate-sarah] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to escalate to Sarah' },
      { status: 400 }
    );
  }
}
