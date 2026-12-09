import { NextRequest, NextResponse } from 'next/server';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { backfillSpecialCustomerLinks } from '@/services/special-customer-backfill-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    const summary = await backfillSpecialCustomerLinks({ dryRun: true });
    return NextResponse.json({
      success: true,
      mode: 'preview_dry_run',
      summary,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAdminOrSuperAdmin(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dryRun ?? false;
    const limit = body?.limit;

    const summary = await backfillSpecialCustomerLinks({ dryRun, limit });
    return NextResponse.json({
      success: true,
      mode: dryRun ? 'dry_run' : 'persisted',
      summary,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
