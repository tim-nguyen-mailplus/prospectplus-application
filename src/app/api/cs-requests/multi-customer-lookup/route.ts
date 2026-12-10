import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';
import { resolveMultiCustomerInfo, MultiCustomerInfo } from '@/lib/accounts-enquiry-helper';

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

    const results: Record<string, MultiCustomerInfo> = {};
    const unresolvedIds: string[] = [];

    // Batch-fetch from `companies` first, then `leads` for any missing IDs
    const chunkSize = 100;
    for (let i = 0; i < leadIds.length; i += chunkSize) {
      const chunk = leadIds.slice(i, i + chunkSize);
      const refs = chunk.map((id) => adminDb.collection('companies').doc(id));
      const snaps = await adminDb.getAll(...refs).catch(() => []);
      snaps.forEach((snap, idx) => {
        const id = chunk[idx];
        if (snap && snap.exists) {
          results[id] = resolveMultiCustomerInfo(snap.data() || {});
        } else {
          unresolvedIds.push(id);
        }
      });
    }

    for (let i = 0; i < unresolvedIds.length; i += chunkSize) {
      const chunk = unresolvedIds.slice(i, i + chunkSize);
      const refs = chunk.map((id) => adminDb.collection('leads').doc(id));
      const snaps = await adminDb.getAll(...refs).catch(() => []);
      snaps.forEach((snap, idx) => {
        const id = chunk[idx];
        if (snap && snap.exists) {
          results[id] = resolveMultiCustomerInfo(snap.data() || {});
        }
      });
    }

    return NextResponse.json({ success: true, results });
  } catch (error: any) {
    console.error('[POST /api/cs-requests/multi-customer-lookup] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Lookup failed', results: {} },
      { status: 500 }
    );
  }
}
