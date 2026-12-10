import { NextRequest, NextResponse } from 'next/server';
import { batchResolveVerifiedMultiCustomerInfo, VerifiedMultiCustomerInfo } from '@/lib/multi-customer-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawIds: string[] = Array.isArray(body?.leadIds) ? body.leadIds : [];
    const leadIds = Array.from(
      new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))
    ).slice(0, 500);

    if (leadIds.length === 0) {
      return NextResponse.json({ success: true, results: {} });
    }

    const infoMap = await batchResolveVerifiedMultiCustomerInfo(leadIds);
    const results: Record<string, VerifiedMultiCustomerInfo> = {};
    infoMap.forEach((val, key) => {
      results[key] = val;
    });

    return NextResponse.json({ success: true, results });
  } catch (error: any) {
    console.error('[POST /api/cs-requests/multi-customer-lookup] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Lookup failed', results: {} },
      { status: 500 }
    );
  }
}
