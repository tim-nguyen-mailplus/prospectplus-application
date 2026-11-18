import { NextRequest, NextResponse } from 'next/server';
import {
  createAccountsEnquiry,
  listAccountsEnquiries,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const enquiries = await listAccountsEnquiries();
    return NextResponse.json({ success: true, enquiries });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load enquiries' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body?.summary || !body?.enquiryType || !body?.channel) {
      return NextResponse.json(
        { success: false, error: 'summary, enquiryType, and channel are required' },
        { status: 400 }
      );
    }

    const enquiry = await createAccountsEnquiry({
      leadId: body.leadId,
      netsuiteId: body.netsuiteId,
      companyName: body.companyName,
      franchisee: body.franchisee,
      contactName: body.contactName,
      contactEmail: body.contactEmail,
      contactPhone: body.contactPhone,
      enquiryType: body.enquiryType,
      channel: body.channel,
      invoiceNumber: body.invoiceNumber,
      summary: body.summary,
      monthlySpend: body.monthlySpend !== undefined ? Number(body.monthlySpend) : undefined,
      currentFuelSurchargeRate:
        body.currentFuelSurchargeRate !== undefined
          ? Number(body.currentFuelSurchargeRate)
          : undefined,
      offeredFuelSurchargeRate:
        body.offeredFuelSurchargeRate !== undefined
          ? Number(body.offeredFuelSurchargeRate)
          : undefined,
      explicitStraightToSarahReasons: body.explicitStraightToSarahReasons || [],
      assignedCsUserName: body.assignedCsUserName,
      assignedCsUserEmail: body.assignedCsUserEmail,
      escalationNotes: body.escalationNotes,
      loggedBy: body.loggedBy || 'accounts@mailplus.com.au',
      loggedByUid: body.loggedByUid,
      loggedByEmail: body.loggedByEmail,
      immediateAction: body.immediateAction || 'log_only',
      emailOptions: body.emailOptions,
    });

    return NextResponse.json({ success: true, enquiry }, { status: 201 });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to log enquiry' },
      { status: 500 }
    );
  }
}
