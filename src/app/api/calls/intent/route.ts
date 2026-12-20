import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { normalizeToE164AU } from '@/lib/phone-utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const VALID_COLLECTIONS = new Set(['leads', 'companies', 'franchisees']);

/**
 * Records a click-to-dial call intent before launching the standalone 8x8 Work Desktop App
 * via `callto://`. The CDR polling worker correlates this intent using the agent's
 * 8x8 extension, normalized E.164 customer phone, and a +/-90s timestamp window.
 */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const crmRecordId = typeof body.crmRecordId === 'string' ? body.crmRecordId.trim() : '';
    const entityCollectionRaw = typeof body.entityCollection === 'string' ? body.entityCollection.trim() : '';
    const entityCollection = VALID_COLLECTIONS.has(entityCollectionRaw) ? entityCollectionRaw : 'leads';
    const rawPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
    const customerPhone = normalizeToE164AU(rawPhone);
    const sourceLabel = typeof body.sourceLabel === 'string' ? body.sourceLabel.trim() : '';
    const csRequestId = typeof body.csRequestId === 'string' ? body.csRequestId.trim() : '';
    const enquiryId = typeof body.enquiryId === 'string' ? body.enquiryId.trim() : '';
    const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
    const viaMobile = Boolean(body.viaMobile);
    const appSurfaceLabel = viaMobile ? '8x8 Work Mobile App' : '8x8 Work Desktop App';

    if (!customerPhone) {
      return NextResponse.json(
        { success: false, error: 'A valid customerPhone is required.' },
        { status: 400 }
      );
    }

    const userSnap = await db.collection('users').doc(user.uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const agentExtension = String(userData.eightByEightExtension || '').trim();
    const author =
      String(userData.displayName || '').trim() ||
      [userData.firstName, userData.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'System';

    const clickedAt = new Date().toISOString();

    let activityDocPath: string | null = null;
    if (crmRecordId) {
      const activityRef = await db
        .collection(entityCollection)
        .doc(crmRecordId)
        .collection('activity')
        .add({
          type: 'Call',
          date: clickedAt,
          clickedAt,
          direction: 'outbound',
          phoneNumber: customerPhone,
          agentExtension: agentExtension || null,
          crmRecordId,
          entityCollection,
          notes: sourceLabel
            ? `Initiated call to ${customerPhone} via ${appSurfaceLabel} (${sourceLabel}).`
            : `Initiated call to ${customerPhone} via ${appSurfaceLabel}.`,
          author,
          ...(user.email ? { email: user.email } : {}),
          telephonyProvider: '8x8',
          telephonyStatus: 'intent_logged',
          ...(csRequestId ? { csRequestId } : {}),
          ...(enquiryId ? { enquiryId } : {}),
          ...(ticketId ? { ticketId } : {}),
        });
      activityDocPath = activityRef.path;
    }

    const intentRef = await db.collection('call_intents').add({
      crmRecordId: crmRecordId || null,
      entityCollection: crmRecordId ? entityCollection : null,
      activityDocPath,
      agentUid: user.uid,
      agentEmail: user.email || null,
      agentName: author,
      agentExtension: agentExtension || null,
      direction: 'outbound',
      customerPhone,
      clickedAt,
      eightByEightCallId: null,
      durationSeconds: null,
      recordingUrl: null,
      transcriptText: null,
      status: 'intent_logged',
      ...(csRequestId ? { csRequestId } : {}),
      ...(enquiryId ? { enquiryId } : {}),
      ...(ticketId ? { ticketId } : {}),
    });

    return NextResponse.json(
      {
        status: 'intent_recorded',
        intentId: intentRef.id,
        activityDocPath,
        customerPhone,
        agentExtension: agentExtension || null,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[Calls Intent API] Error recording call intent:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to record call intent' },
      { status: 500 }
    );
  }
}
