import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { changeMailPlusCustomerCompanyNameOnServer } from '@/services/mailplus-customer-deactivation-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const { leadId, nsId, companyName } = body || {};

    const cleanCompanyName = String(companyName || '').trim();
    if (!cleanCompanyName) {
      return NextResponse.json(
        { success: false, error: 'companyName is required' },
        { status: 400 }
      );
    }

    if (!leadId && !nsId) {
      return NextResponse.json(
        { success: false, error: 'Either leadId or nsId is required' },
        { status: 400 }
      );
    }

    const result = await changeMailPlusCustomerCompanyNameOnServer({
      leadId: leadId ? String(leadId) : undefined,
      nsId: nsId ? String(nsId) : undefined,
      companyName: cleanCompanyName,
    });

    return NextResponse.json(result, { status: result.success ? 200 : 502 });
  } catch (error: any) {
    console.error('[API /api/companies/change-company-name Error]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}
