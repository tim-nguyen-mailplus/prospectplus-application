import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { normalizeToE164AU } from '@/lib/phone-utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * Creates a new Lead directly from an unassigned call, attaches the call activity
 * (and any recording/transcript), and removes the item from `unassigned_calls`.
 */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
    const companyName = typeof body.companyName === 'string' ? body.companyName.trim() : '';
    const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
    const contactEmail = typeof body.contactEmail === 'string' ? body.contactEmail.trim() : '';
    const rawPhone = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const callData = (body.callData && typeof body.callData === 'object' ? body.callData : {}) as Record<string, any>;

    if (!callId || !companyName) {
      return NextResponse.json(
        { success: false, error: 'callId and companyName are required.' },
        { status: 400 }
      );
    }

    const userSnap = await db.collection('users').doc(user.uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const authorName =
      String(userData.displayName || '').trim() ||
      [userData.firstName, userData.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'Staff Member';

    const unassignedRef = db.collection('unassigned_calls').doc(callId);
    const unassignedSnap = await unassignedRef.get();
    const source = {
      ...callData,
      ...(unassignedSnap.exists ? unassignedSnap.data() : {}),
    } as Record<string, any>;

    const phoneNumber = normalizeToE164AU(rawPhone || source.phoneNumber || '') || rawPhone || source.phoneNumber || '';
    const nowIso = new Date().toISOString();

    const leadRef = await db.collection('leads').add({
      companyName,
      name: companyName,
      status: 'New',
      source: 'Inbound Call',
      customerPhone: phoneNumber || null,
      customerServiceEmail: contactEmail || null,
      dialerAssigned: authorName,
      dialerAssignedUid: user.uid,
      createdAt: nowIso,
      createdBy: authorName,
      lastCallId: callId,
      recentCallIds: [callId],
      ...(notes ? { notes } : {}),
    });

    if (phoneNumber || contactName || contactEmail) {
      await leadRef.collection('contacts').add({
        name: contactName || companyName,
        phone: phoneNumber || '',
        email: contactEmail || '',
        title: 'Primary Contact',
        isPrimary: true,
        source: 'unassigned_call_create_lead',
        createdAt: nowIso,
      });
    }

    await leadRef.collection('activity').doc(callId).set({
      type: 'Call',
      date: source.date || nowIso,
      duration: source.duration || '0s',
      notes: notes || source.notes || `Lead created from inbound call (${phoneNumber}).`,
      callId,
      author: source.author || authorName,
      ...(source.direction ? { direction: source.direction } : {}),
      ...(phoneNumber ? { phoneNumber } : {}),
      ...(typeof source.durationSeconds === 'number' ? { durationSeconds: source.durationSeconds } : {}),
      ...(source.agentExtension ? { agentExtension: source.agentExtension } : {}),
      ...(source.telephonyProvider ? { telephonyProvider: source.telephonyProvider } : {}),
      ...(source.eightByEightRecordingObjectId ? { eightByEightRecordingObjectId: source.eightByEightRecordingObjectId } : {}),
      ...(source.eightByEightStorageRegion ? { eightByEightStorageRegion: source.eightByEightStorageRegion } : {}),
      ...(source.recordingUrl || source.recordingAssetUrl
        ? { recordingUrl: source.recordingUrl || source.recordingAssetUrl }
        : {}),
      ...(source.transcriptText ? { transcriptSummary: String(source.transcriptText).slice(0, 500) } : {}),
      matchedEntityId: leadRef.id,
      matchedEntityType: 'leads',
      matchedEntityName: companyName,
      linkedAt: nowIso,
      linkedBy: authorName,
      event: 'call.created_lead',
    });

    if (unassignedSnap.exists) {
      await unassignedRef.delete();
    } else {
      const unassignedByCallId = await db
        .collection('unassigned_calls')
        .where('callId', '==', callId)
        .limit(5)
        .get();
      if (!unassignedByCallId.empty) {
        await Promise.all(unassignedByCallId.docs.map((d) => d.ref.delete()));
      }
    }

    const intentSnap = await db
      .collection('call_intents')
      .where('eightByEightCallId', '==', callId)
      .limit(5)
      .get();
    if (!intentSnap.empty) {
      await Promise.all(
        intentSnap.docs.map((d) =>
          d.ref.set(
            {
              crmRecordId: leadRef.id,
              entityCollection: 'leads',
              activityDocPath: `leads/${leadRef.id}/activity/${callId}`,
            },
            { merge: true }
          )
        )
      );
    }

    return NextResponse.json({
      success: true,
      leadId: leadRef.id,
      companyName,
    });
  } catch (error: any) {
    console.error('[API /calls/create-lead] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to create lead from call' },
      { status: 500 }
    );
  }
}
