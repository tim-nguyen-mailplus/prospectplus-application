import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

export const dynamic = 'force-dynamic';

type TargetCollection = 'leads' | 'companies' | 'franchisees' | 'operators';

const VALID_TARGET_COLLECTIONS = new Set<TargetCollection>([
  'leads',
  'companies',
  'franchisees',
  'operators',
]);

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.substring(7);
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const actorEmail = decoded.email || decoded.uid;

    const body = await req.json();
    const {
      callId,
      targetCollection,
      targetId,
      targetName,
      callData,
    } = body as {
      callId: string;
      targetCollection: TargetCollection;
      targetId: string;
      targetName?: string;
      callData?: Record<string, any>;
    };

    const cleanCallId = String(callId || '').trim();
    const cleanTargetId = String(targetId || '').trim();

    if (!cleanCallId || !cleanTargetId || !targetCollection || !VALID_TARGET_COLLECTIONS.has(targetCollection)) {
      return NextResponse.json(
        { error: 'Missing or invalid callId, targetCollection, or targetId.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const targetRef = db.collection(targetCollection).doc(cleanTargetId);
    const targetSnap = await targetRef.get();

    if (!targetSnap.exists) {
      return NextResponse.json(
        { error: `Target ${targetCollection.slice(0, -1)} record not found.` },
        { status: 404 }
      );
    }

    const unassignedRef = db.collection('unassigned_calls').doc(cleanCallId);
    const unassignedSnap = await unassignedRef.get();
    const source = {
      ...(callData || {}),
      ...(unassignedSnap.exists ? unassignedSnap.data() : {}),
    } as Record<string, any>;

    const nowIso = new Date().toISOString();
    const activityPayload: Record<string, any> = {
      type: 'Call',
      date: source.date || nowIso,
      duration: source.duration || '0s',
      notes: source.notes || '',
      callId: cleanCallId,
      author: source.author || actorEmail,
      ...(source.direction ? { direction: source.direction } : {}),
      ...(source.phoneNumber ? { phoneNumber: source.phoneNumber } : {}),
      ...(typeof source.durationSeconds === 'number' ? { durationSeconds: source.durationSeconds } : {}),
      ...(source.agentExtension ? { agentExtension: source.agentExtension } : {}),
      ...(source.aircallStatus !== undefined ? { aircallStatus: source.aircallStatus } : {}),
      ...(source.telephonyProvider ? { telephonyProvider: source.telephonyProvider } : {}),
      ...(source.eightByEightRecordingObjectId ? { eightByEightRecordingObjectId: source.eightByEightRecordingObjectId } : {}),
      ...(source.eightByEightStorageRegion ? { eightByEightStorageRegion: source.eightByEightStorageRegion } : {}),
      recordingUrl: source.recordingUrl || '',
      recordingAssetUrl: source.recordingAssetUrl || '',
      matchedEntityId: cleanTargetId,
      matchedEntityType: targetCollection,
      ...(targetName ? { matchedEntityName: targetName } : {}),
      linkedAt: nowIso,
      linkedBy: actorEmail,
      event: 'call.linked',
    };

    await targetRef.collection('activity').doc(cleanCallId).set(activityPayload, { merge: true });

    await targetRef
      .set(
        {
          lastCallId: cleanCallId,
          recentCallIds: FieldValue.arrayUnion(cleanCallId),
        },
        { merge: true }
      )
      .catch((err) => {
        console.warn('[API /calls/link] Non-fatal target metadata update error:', err);
      });

    if (unassignedSnap.exists) {
      await unassignedRef.delete();
    } else {
      const unassignedByCallId = await db
        .collection('unassigned_calls')
        .where('callId', '==', cleanCallId)
        .limit(5)
        .get();
      if (!unassignedByCallId.empty) {
        await Promise.all(unassignedByCallId.docs.map((d) => d.ref.delete()));
      }
    }

    const intentSnap = await db
      .collection('call_intents')
      .where('callId', '==', cleanCallId)
      .limit(5)
      .get();
    if (!intentSnap.empty) {
      await Promise.all(
        intentSnap.docs.map((d) =>
          d.ref.set(
            {
              crmRecordId: cleanTargetId,
              entityCollection: targetCollection,
              activityDocPath: `${targetCollection}/${cleanTargetId}/activity/${cleanCallId}`,
            },
            { merge: true }
          )
        )
      );
    }

    return NextResponse.json({
      success: true,
      callId: cleanCallId,
      targetCollection,
      targetId: cleanTargetId,
    });
  } catch (error: any) {
    console.error('[API /calls/link] error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
