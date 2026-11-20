import { NextRequest, NextResponse } from 'next/server';
import {
  addCustomerContactForEnquiry,
  getCustomerContactsForEnquiry,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const leadId = searchParams.get('leadId') || undefined;
    const netsuiteId = searchParams.get('netsuiteId') || undefined;
    const companyName = searchParams.get('companyName') || undefined;

    if (!leadId && !netsuiteId && !companyName) {
      return NextResponse.json({ success: true, contacts: [] });
    }

    const contacts = await getCustomerContactsForEnquiry({
      leadId,
      netsuiteId,
      companyName,
    });

    return NextResponse.json({ success: true, contacts });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/customer-contacts] Error:', error);
    return NextResponse.json(
      { success: false, contacts: [], error: error?.message || 'Failed to load contacts' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body?.name?.trim()) {
      return NextResponse.json(
        { success: false, error: 'Contact name is required.' },
        { status: 400 }
      );
    }

    const contact = await addCustomerContactForEnquiry({
      leadId: body.leadId || undefined,
      netsuiteId: body.netsuiteId || undefined,
      companyName: body.companyName || undefined,
      name: body.name,
      email: body.email || undefined,
      phone: body.phone || undefined,
      title: body.title || undefined,
      actor: body.actor || undefined,
    });

    return NextResponse.json({ success: true, contact }, { status: 201 });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/customer-contacts] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to save contact' },
      { status: 500 }
    );
  }
}
