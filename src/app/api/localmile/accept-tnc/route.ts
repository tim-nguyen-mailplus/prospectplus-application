import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  isProtectedFromLocalMilePending,
  isRecordAlreadySigned,
} from '@/lib/netsuite-status-guard';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const API_KEY = process.env.PROSPECTPLUS_API_KEY;

/**
 * Records LocalMile Platform T&C acceptance from LocalMile Plus.
 * - Always updates `localMileTermsAccepted` and `localMileTermsAcceptedAt` on `companies/{id}` and `leads/{id}`.
 * - Never overwrites `status` / `customerStatus` / `bucket` when the record is already
 *   `Signed`, `Won`, `Quote Sent`, or `Quote Accepted`.
 * - Returns `isSigned` so LocalMile Plus knows whether to skip NetSuite Scriptlet 2651.
 */
export async function POST(req: NextRequest) {
  const apiKeyHeader = req.headers.get('x-api-key');
  if (!API_KEY || apiKeyHeader !== API_KEY) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => null);
    const rawId = String(body?.customer_id || body?.leadId || body?.id || '').trim();
    if (!rawId) {
      return NextResponse.json({ success: false, error: 'customer_id is required.' }, { status: 400 });
    }

    const compRef = db.collection('companies').doc(rawId);
    const leadRef = db.collection('leads').doc(rawId);
    const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

    if (!compSnap.exists && !leadSnap.exists) {
      return NextResponse.json({ success: false, error: 'Lead or company not found.' }, { status: 404 });
    }

    const compData = compSnap.exists ? compSnap.data() || {} : null;
    const leadData = leadSnap.exists ? leadSnap.data() || {} : null;
    const primaryData = compData || leadData || {};

    const isSigned = isRecordAlreadySigned(primaryData, compSnap.exists);
    const isProtected = isProtectedFromLocalMilePending(primaryData, compSnap.exists);
    const nowIso = new Date().toISOString();

    const commonUpdates: Record<string, any> = {
      localMileTermsAccepted: true,
      localMileTermsAcceptedAt: primaryData.localMileTermsAcceptedAt || nowIso,
      updatedAt: nowIso,
    };

    if (!primaryData.dateLocalmileAccepted) {
      commonUpdates.dateLocalmileAccepted = nowIso;
    }
    if (!primaryData.localMileAcceptedAt) {
      commonUpdates.localMileAcceptedAt = nowIso;
    }

    const activityNotes = isSigned
      ? "LocalMile Platform T&C's accepted by customer in LocalMile Plus (already signed — status preserved, NetSuite API skipped)."
      : isProtected
        ? "LocalMile Platform T&C's accepted by customer in LocalMile Plus (Quote status preserved)."
        : "LocalMile Platform T&C's accepted by customer in LocalMile Plus. Status updated to LocalMile Pending.";

    if (compSnap.exists) {
      const compUpdates: Record<string, any> = { ...commonUpdates };
      if (!isProtected && !isSigned) {
        compUpdates.customerStatus = 'LocalMile Pending';
        compUpdates.bucket = 'account_manager';
      }
      await compRef.update(compUpdates);
      await compRef.collection('activity').add({
        type: 'Update',
        date: nowIso,
        notes: activityNotes,
        author: 'LocalMile Plus',
      });
    }

    if (leadSnap.exists) {
      const leadUpdates: Record<string, any> = { ...commonUpdates };
      if (!isProtected && !isSigned) {
        leadUpdates.customerStatus = 'LocalMile Pending';
        leadUpdates.bucket = 'account_manager';
      }
      await leadRef.update(leadUpdates);
      await leadRef.collection('activity').add({
        type: 'Update',
        date: nowIso,
        notes: activityNotes,
        author: 'LocalMile Plus',
      });
    }

    return NextResponse.json({
      success: true,
      id: rawId,
      isSigned,
      isProtectedStatus: isProtected,
      statusPreserved: isSigned || isProtected,
    });
  } catch (error: any) {
    console.error('[POST /api/localmile/accept-tnc] Error:', error);
    return NextResponse.json({ success: false, error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
