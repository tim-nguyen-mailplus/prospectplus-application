import { NextRequest, NextResponse } from 'next/server';
import {
  getAccountsEnquiryById,
  updateAccountsEnquiryDetails,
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
    const actor = body.actor || 'accounts@mailplus.com.au';

    if (body?.status) {
      const enquiry = await updateAccountsEnquiryStatus(enquiryId, {
        status: body.status,
        notes: body.notes,
        actor,
      });
      return NextResponse.json({ success: true, enquiry });
    }

    if (
      body?.summary !== undefined ||
      body?.invoiceNumber !== undefined ||
      Array.isArray(body?.enquiryTypes) ||
      body?.note !== undefined
    ) {
      const enquiry = await updateAccountsEnquiryDetails(enquiryId, {
        summary: body.summary,
        invoiceNumber: body.invoiceNumber,
        enquiryTypes: body.enquiryTypes,
        note: body.note,
        actor,
      });
      return NextResponse.json({ success: true, enquiry });
    }

    return NextResponse.json(
      { success: false, error: 'status or editable fields (summary, invoiceNumber, enquiryTypes, note) are required' },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update enquiry' },
      { status: 500 }
    );
  }
}
