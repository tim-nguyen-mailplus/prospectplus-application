import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { pollAndCorrelate8x8Cdrs, syncSpecific8x8Activity } from '@/services/telephony/eight-by-eight-sync';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const VALID_COLLECTIONS = new Set([
  'leads',
  'companies',
  'franchisees',
  'operators',
  'cs_requests',
  'accounts_enquiries',
  'tickets',
]);

/**
 * Manual sync trigger from a Lead/Company profile when a user clicks "Sync Call ID"
 * on a pending 8x8 call activity. Runs 8x8 CDR correlation and checks whether the
 * target activity now has a matched callId.
 */
export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : '';
    const activityId = typeof body.activityId === 'string' ? body.activityId.trim() : '';
    const collectionTypeRaw = typeof body.collectionType === 'string' ? body.collectionType.trim() : '';
    const collectionType = (VALID_COLLECTIONS.has(collectionTypeRaw) ? collectionTypeRaw : 'leads') as
      | 'leads'
      | 'companies'
      | 'franchisees'
      | 'operators'
      | 'cs_requests'
      | 'accounts_enquiries'
      | 'tickets';
    const bodyPhone = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';

    let windowStart: Date | undefined;
    let windowEnd: Date | undefined;
    let preData: FirebaseFirestore.DocumentData | null = null;
    let parsedMs = NaN;

    if (leadId && activityId) {
      const preSnap = await db
        .collection(collectionType)
        .doc(leadId)
        .collection('activity')
        .doc(activityId)
        .get();
      preData = preSnap.exists ? preSnap.data() || null : null;
      if (preData?.callId) {
        return NextResponse.json({
          success: true,
          callId: preData.callId,
          message: `8x8 call already synced (ID: ${preData.callId}).`,
        });
      }
      const rawDate = preData?.clickedAt || preData?.date;
      parsedMs = rawDate ? Date.parse(String(rawDate)) : NaN;
      if (!Number.isNaN(parsedMs)) {
        windowStart = new Date(parsedMs - 5 * 60 * 1000);
        windowEnd = new Date(Math.min(Date.now(), parsedMs + 60 * 60 * 1000));
      }
    }

    const pollResult = await pollAndCorrelate8x8Cdrs({
      startTime: windowStart,
      endTime: windowEnd,
    });

    const upstreamInfo = {
      pbxId: process.env.EIGHT_BY_EIGHT_PBX_ID || 'arrowvoiceanddata791',
      hasApiKey: Boolean(process.env.EIGHT_BY_EIGHT_API_KEY),
      windowStart: windowStart?.toISOString() || null,
      windowEnd: windowEnd?.toISOString() || null,
    };

    if (leadId && activityId) {
      const actSnap = await db
        .collection(collectionType)
        .doc(leadId)
        .collection('activity')
        .doc(activityId)
        .get();

      const actData = actSnap.exists ? actSnap.data() : null;
      if (actData?.callId) {
        return NextResponse.json({
          success: true,
          callId: actData.callId,
          message: `8x8 call synced (ID: ${actData.callId}).`,
          upstreamInfo,
          pollResult,
        });
      }

      const targetPhone = bodyPhone || String(actData?.phoneNumber || preData?.phoneNumber || '').trim();
      const refTime = !Number.isNaN(parsedMs) ? new Date(parsedMs) : new Date();
      if (targetPhone) {
        const directMatch = await syncSpecific8x8Activity({
          activityDocPath: `${collectionType}/${leadId}/activity/${activityId}`,
          recordCollection: collectionType,
          recordId: leadId,
          phoneNumber: targetPhone,
          referenceTime: refTime,
          author: actData?.author || preData?.author || '8x8 Work',
        });
        if (directMatch?.callId) {
          return NextResponse.json({
            success: true,
            callId: directMatch.callId,
            message: `8x8 call synced (ID: ${directMatch.callId}).`,
            upstreamInfo,
            pollResult,
          });
        }
      }
    }

    return NextResponse.json({
      success: false,
      message: 'No matching 8x8 Work CDR found yet. CDRs may take 1–2 minutes after call hangup.',
      upstreamInfo,
      pollResult,
    });
  } catch (error: any) {
    console.error('[8x8 Sync Call API] Error:', error);
    const msg = error?.message || 'Failed to sync 8x8 call';
    const isMissingCreds = msg.includes('missing');
    return NextResponse.json(
      { success: false, message: msg, isMissingCreds },
      { status: isMissingCreds ? 400 : 500 }
    );
  }
}
