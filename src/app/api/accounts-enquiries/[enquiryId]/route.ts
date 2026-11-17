import { NextRequest, NextResponse } from 'next/server';
import {
  getAccountsEnquiryById,
  updateAccountsEnquiryStatus,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const enquiry = await getAccountsEnquiryById(enquiryId);
    if (!enquiry) {
      return NextResponse.json({ success: false, error: 'Enquiry not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch enquiry' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const body = await req.json();
    if (!body?.status) {
      return NextResponse.json(
        { success: false, error: 'status is required' },
        { status: 400 }
      );
    }

    const enquiry = await updateAccountsEnquiryStatus(enquiryId, {
      status: body.status,
      notes: body.notes,
      actor: body.actor || 'accounts@mailplus.com.au',
    });
    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update enquiry' },
      { status: 500 }
    );
  }
}
