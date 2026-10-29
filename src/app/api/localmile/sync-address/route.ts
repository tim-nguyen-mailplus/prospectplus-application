import { NextRequest, NextResponse } from 'next/server';
import { syncLocalMileCompanyAddress } from '@/services/localmile-company-service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      companyId,
      leadId,
      id,
      syncedBy = 'ProspectPlus Staff',
      address,
    } = body;

    const targetId = companyId || leadId || id;

    if (!targetId) {
      return NextResponse.json(
        { success: false, message: 'companyId or leadId is required.' },
        { status: 400 }
      );
    }

    const result = await syncLocalMileCompanyAddress({
      companyId: String(targetId),
      syncedBy: String(syncedBy),
      address,
    });

    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[API /localmile/sync-address] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
