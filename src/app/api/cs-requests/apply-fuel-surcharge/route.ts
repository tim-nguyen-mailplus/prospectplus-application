import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { applyCsFuelSurchargeUpdate } from '@/lib/cs-fuel-surcharge-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      leadId,
      csRequestId,
      requestType,
      newFuelSurchargeRate,
      effectiveDate,
      reason,
      actorName,
      actorEmail,
    } = body || {};

    if (!leadId || newFuelSurchargeRate === undefined || newFuelSurchargeRate === null) {
      return NextResponse.json(
        { success: false, error: 'leadId and newFuelSurchargeRate are required' },
        { status: 400 }
      );
    }

    const resolvedActorName =
      actorName ||
      user.userProfile?.displayName ||
      user.userProfile?.name ||
      user.email ||
      'Customer Success';
    const resolvedActorEmail = actorEmail || user.email || '';

    const result = await applyCsFuelSurchargeUpdate({
      leadId: String(leadId),
      csRequestId: csRequestId ? String(csRequestId) : undefined,
      requestType:
        requestType === 'change_of_service' || requestType === 'cancellation'
          ? requestType
          : undefined,
      newFuelSurchargeRate: Number(newFuelSurchargeRate),
      effectiveDate: effectiveDate ? String(effectiveDate) : undefined,
      reason: reason ? String(reason) : undefined,
      actorName: resolvedActorName,
      actorEmail: resolvedActorEmail,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[POST /api/cs-requests/apply-fuel-surcharge] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to apply fuel surcharge update' },
      { status: 400 }
    );
  }
}
