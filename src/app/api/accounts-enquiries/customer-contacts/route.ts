import { NextRequest, NextResponse } from 'next/server';
import { getCustomerContactsForEnquiry } from '@/lib/accounts-enquiry-server';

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
