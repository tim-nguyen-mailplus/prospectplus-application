import { NextRequest, NextResponse } from 'next/server';
import {
  getCustomerCreditableInvoicesForEnquiry,
  getCustomerOpenInvoicesForEnquiry,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const leadId = searchParams.get('leadId') || undefined;
    const netsuiteId = searchParams.get('netsuiteId') || undefined;
    const companyName = searchParams.get('companyName') || undefined;
    const mode = searchParams.get('mode') || undefined;

    if (!leadId && !netsuiteId && !companyName) {
      return NextResponse.json({ success: true, invoices: [] });
    }

    if (mode === 'creditable') {
      const invoices = await getCustomerCreditableInvoicesForEnquiry({
        leadId,
        netsuiteId,
        companyName,
      });
      return NextResponse.json({ success: true, invoices });
    }

    const invoices = await getCustomerOpenInvoicesForEnquiry({
      leadId,
      netsuiteId,
      companyName,
    });

    return NextResponse.json({ success: true, invoices });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/customer-invoices] Error:', error);
    return NextResponse.json(
      { success: false, invoices: [], error: error?.message || 'Failed to load open invoices' },
      { status: 500 }
    );
  }
}
