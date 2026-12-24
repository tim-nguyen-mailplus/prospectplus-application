import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';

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
 * Resolves an 8x8 missed/abandoned call: marks the call activity & intent as resolved,
 * completes the linked follow-up callback task, marks the notification read, and logs
 * a resolution entry on the CRM record.
 */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const callId = typeof body.callId === 'string' ? body.callId.trim() : '';
    const resolutionType = typeof body.resolutionType === 'string' ? body.resolutionType.trim() : 'called_back_spoke';
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const recordId = typeof body.recordId === 'string' ? body.recordId.trim() : '';
    const recordCollectionRaw = typeof body.recordCollection === 'string' ? body.recordCollection.trim() : '';
    const recordCollection = VALID_COLLECTIONS.has(recordCollectionRaw) ? recordCollectionRaw : '';
    const activityDocPath = typeof body.activityDocPath === 'string' ? body.activityDocPath.trim() : '';
    const taskPath = typeof body.taskPath === 'string' ? body.taskPath.trim() : '';
    const notificationId = typeof body.notificationId === 'string' ? body.notificationId.trim() : '';
    const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';

    if (!callId && !activityDocPath && !taskPath) {
      return NextResponse.json(
        { success: false, error: 'At least one of callId, activityDocPath, or taskPath is required.' },
        { status: 400 }
      );
    }

    const userSnap = await db.collection('users').doc(user.uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const resolvedByName =
      String(userData.displayName || '').trim() ||
      [userData.firstName, userData.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'Staff Member';
    const resolvedAt = new Date().toISOString();

    const resolutionPayload = {
      missedCallStatus: 'resolved',
      missedCallResolution: resolutionType,
      missedCallResolutionNotes: notes || null,
      missedCallResolvedBy: resolvedByName,
      missedCallResolvedByUid: user.uid,
      missedCallResolvedAt: resolvedAt,
    };

    if (activityDocPath) {
      await db.doc(activityDocPath).set(resolutionPayload, { merge: true }).catch(() => {});
    }

    if (taskPath) {
      await db
        .doc(taskPath)
        .set(
          {
            isCompleted: true,
            completedAt: resolvedAt,
            completedBy: resolvedByName,
            resolutionType,
            ...(notes ? { resolutionNotes: notes } : {}),
          },
          { merge: true }
        )
        .catch(() => {});
    }

    if (callId) {
      const intentsSnap = await db
        .collection('call_intents')
        .where('eightByEightCallId', '==', callId)
        .limit(5)
        .get();
      for (const intentDoc of intentsSnap.docs) {
        const intentData = intentDoc.data() || {};
        await intentDoc.ref.set(resolutionPayload, { merge: true }).catch(() => {});
        if (!activityDocPath && intentData.activityDocPath) {
          await db.doc(intentData.activityDocPath).set(resolutionPayload, { merge: true }).catch(() => {});
        }
        if (!taskPath && intentData.missedCallTaskPath) {
          await db
            .doc(intentData.missedCallTaskPath)
            .set(
              {
                isCompleted: true,
                completedAt: resolvedAt,
                completedBy: resolvedByName,
                resolutionType,
              },
              { merge: true }
            )
            .catch(() => {});
        }
      }
    }

    if (notificationId) {
      await db
        .collection('users')
        .doc(user.uid)
        .collection('notifications')
        .doc(notificationId)
        .set({ isRead: true, resolvedAt }, { merge: true })
        .catch(() => {});
    }

    if (recordCollection && recordId) {
      const labelMap: Record<string, string> = {
        called_back_spoke: 'Called back & spoke',
        left_voicemail: 'Called back & left voicemail',
        sent_sms_email: 'Followed up via SMS/Email',
        no_longer_needed: 'No longer needed',
      };
      const resolutionLabel = labelMap[resolutionType] || resolutionType;
      await db
        .collection(recordCollection)
        .doc(recordId)
        .collection('activity')
        .add({
          type: 'Update',
          date: resolvedAt,
          author: resolvedByName,
          email: user.email || null,
          notes: `Missed call${phoneNumber ? ` (${phoneNumber})` : ''} resolved: ${resolutionLabel}.${notes ? ` Notes: ${notes}` : ''}`,
          callId: callId || null,
        })
        .catch(() => {});
    }

    return NextResponse.json({ success: true, resolvedAt, resolvedBy: resolvedByName });
  } catch (error: any) {
    console.error('[8x8 Missed Call Resolve] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to resolve missed call' },
      { status: 500 }
    );
  }
}
