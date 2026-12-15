import { NextRequest, NextResponse } from 'next/server';
import { syncCsOutcomeToAccountsEnquiry } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const outcome = body?.outcome;
    if (
      outcome !== 'cancelled' &&
      outcome !== 'saved' &&
      outcome !== 'service_change' &&
      outcome !== 'closed_no_change'
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'outcome must be cancelled, saved, service_change, or closed_no_change',
        },
        { status: 400 }
      );
    }

    await syncCsOutcomeToAccountsEnquiry({
      leadId: body.leadId,
      csRequestDocId: body.csRequestDocId,
      cancellationDocId: body.cancellationDocId,
      outcome,
      actor: body.actor || 'Customer Success',
      notes: body.notes,
      previousMrr: typeof body.previousMrr === 'number' ? body.previousMrr : undefined,
      newMrr: typeof body.newMrr === 'number' ? body.newMrr : undefined,
      serviceChangeSummary: body.serviceChangeSummary,
      finalSurchargeRate:
        typeof body.finalSurchargeRate === 'number' ? body.finalSurchargeRate : undefined,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/sync-cs-outcome] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to sync CS outcome' },
      { status: 500 }
    );
  }
}
