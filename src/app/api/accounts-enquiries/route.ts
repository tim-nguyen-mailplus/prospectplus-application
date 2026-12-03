import { NextRequest, NextResponse } from 'next/server';
import {
  createAccountsEnquiry,
  listAccountsEnquiries,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const leadId = searchParams.get('leadId')?.trim();
    const netsuiteId = searchParams.get('netsuiteId')?.trim();

    let enquiries = await listAccountsEnquiries();
    if (leadId || netsuiteId) {
      enquiries = enquiries.filter((e) => {
        if (leadId && e.leadId === leadId) return true;
        if (netsuiteId && e.netsuiteId === netsuiteId) return true;
        if (leadId && e.netsuiteId === leadId) return true;
        if (netsuiteId && e.leadId === netsuiteId) return true;
        return false;
      });
    }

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
    const hasType = Boolean(body?.enquiryType) || (Array.isArray(body?.enquiryTypes) && body.enquiryTypes.length > 0);
    const normalizedInvoiceNumber = String(body?.invoiceNumber || '').trim().toUpperCase();
    if (!body?.summary || !hasType || !body?.channel || !normalizedInvoiceNumber) {
      return NextResponse.json(
        { success: false, error: 'summary, invoiceNumber, enquiryType, and channel are required' },
        { status: 400 }
      );
    }
    if (!/^INV/i.test(normalizedInvoiceNumber)) {
      return NextResponse.json(
        { success: false, error: 'Invoice number must begin with INV' },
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
      enquiryType: body.enquiryType || body.enquiryTypes?.[0],
      enquiryTypes: body.enquiryTypes,
      enableFinanceChaseAlongsideCs: Boolean(body.enableFinanceChaseAlongsideCs),
      channel: body.channel,
      invoiceNumber: normalizedInvoiceNumber,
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
      source: body.source || 'accounts_dashboard',
      franchiseeEmail: body.franchiseeEmail,
      aveInvValueExFuelGst:
        body.aveInvValueExFuelGst !== undefined
          ? Number(body.aveInvValueExFuelGst)
          : undefined,
      surchargeBilledEst:
        body.surchargeBilledEst !== undefined
          ? Number(body.surchargeBilledEst)
          : undefined,
      firstCustomerContactAt: body.firstCustomerContactAt,
      ppPic: body.ppPic,
      nextStepComments: body.nextStepComments,
      emailThreadUrl: body.emailThreadUrl,
      proofAttachments: Array.isArray(body.proofAttachments) ? body.proofAttachments : undefined,
      queriedLineItems: Array.isArray(body.queriedLineItems) ? body.queriedLineItems : undefined,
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
