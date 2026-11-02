import { NextRequest, NextResponse } from 'next/server';
import { deactivateMailPlusCustomerOnServer } from '@/services/mailplus-customer-deactivation-server';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { leadId, nsId, triggeredBy } = body || {};

    if (!leadId && !nsId) {
      return NextResponse.json(
        { success: false, error: 'Either leadId or nsId is required' },
        { status: 400 }
      );
    }

    const result = await deactivateMailPlusCustomerOnServer({
      leadId: leadId ? String(leadId) : undefined,
      nsId: nsId ? String(nsId) : undefined,
      triggeredBy: triggeredBy ? String(triggeredBy) : 'Client Request',
    });

    return NextResponse.json(result, { status: result.success ? 200 : 502 });
  } catch (error: any) {
    console.error('[API /api/companies/deactivate-mailplus Error]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}
