import { NextRequest, NextResponse } from 'next/server';
import {
  deactivateMailPlusCustomerOnServer,
  verifyRtaCallerAuthorization,
} from '@/services/mailplus-customer-deactivation-server';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { leadId, nsId, triggeredBy, deactivateStaff, callerUid: bodyUid, callerRole: bodyRole } = body || {};

    const callerUid = req.headers.get('x-user-uid') || bodyUid;
    const callerRole = req.headers.get('x-user-role') || bodyRole;
    const authCheck = await verifyRtaCallerAuthorization(callerUid, callerRole);
    if (!authCheck.authorized) {
      return NextResponse.json(
        { success: false, error: authCheck.message },
        { status: 403 }
      );
    }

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
      deactivateStaff: Boolean(deactivateStaff),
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
