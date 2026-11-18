import { NextRequest, NextResponse } from 'next/server';
import { requireCronOrAdmin } from '@/lib/api-auth';
import { backfillFuelSurchargeHistory } from '@/lib/fuel-surcharge-history-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireCronOrAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    let body: { dryRun?: boolean; limitCompanies?: number } = {};
    try {
      body = await req.json();
    } catch {
      // Optional JSON body
    }

    const result = await backfillFuelSurchargeHistory({
      dryRun: Boolean(body.dryRun),
      limitCompanies:
        typeof body.limitCompanies === 'number' ? body.limitCompanies : undefined,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    console.error('[API backfill-fuel-surcharge] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Backfill failed' },
      { status: 500 }
    );
  }
}
