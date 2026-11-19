import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { canManageCallLink } from '@/lib/telephony';

export const dynamic = 'force-dynamic';

type SourceCollection = 'companies' | 'leads' | 'franchisees';
type TargetCollection = 'companies' | 'leads';

const VALID_SOURCE_COLLECTIONS = new Set<SourceCollection>(['companies', 'leads', 'franchisees']);
const VALID_TARGET_COLLECTIONS = new Set<TargetCollection>(['companies', 'leads']);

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
      action,
      sourceCollection,
      sourceId,
      activityId,
      targetCollection,
      targetId,
      targetName,
    } = body as {
      action: 'unlink' | 'reassign';
      sourceCollection: SourceCollection;
      sourceId: string;
      activityId: string;
      targetCollection?: TargetCollection;
      targetId?: string;
      targetName?: string;
    };

    if (!action || !['unlink', 'reassign'].includes(action)) {
      return NextResponse.json({ error: 'Invalid action. Must be "unlink" or "reassign".' }, { status: 400 });
    }
    if (!sourceCollection || !VALID_SOURCE_COLLECTIONS.has(sourceCollection) || !sourceId || !activityId) {
      return NextResponse.json({ error: 'Missing or invalid sourceCollection, sourceId, or activityId.' }, { status: 400 });
    }

    const db = getFirestore(adminApp);

    // Resolve the existing activity document (with companies <-> leads fallback in case of converted lead)
    let resolvedSourceCol: SourceCollection = sourceCollection;
    let sourceRef = db.collection(sourceCollection).doc(sourceId).collection('activity').doc(activityId);
    let sourceSnap = await sourceRef.get();

    if (!sourceSnap.exists && (sourceCollection === 'companies' || sourceCollection === 'leads')) {
      const altCol: SourceCollection = sourceCollection === 'companies' ? 'leads' : 'companies';
      const altRef = db.collection(altCol).doc(sourceId).collection('activity').doc(activityId);
      const altSnap = await altRef.get();
      if (altSnap.exists) {
        resolvedSourceCol = altCol;
        sourceRef = altRef;
        sourceSnap = altSnap;
      }
    }

    if (!sourceSnap.exists) {
      return NextResponse.json({ error: 'Call activity document not found.' }, { status: 404 });
    }

    const activityData = sourceSnap.data() || {};
    const userDoc = await db.collection('users').doc(decoded.uid).get();
    const userProfile = userDoc.exists ? userDoc.data() : null;
    const activeRoleHeader = req.headers.get('X-Active-Role');

    const allowed = canManageCallLink(userProfile, activityData, {
      authEmail: decoded.email,
      authUid: decoded.uid,
      activeRoleOverride: activeRoleHeader,
    });

    if (!allowed) {
      return NextResponse.json(
        { error: 'Forbidden: Only admins can unlink or reassign calls made by other users.' },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();

    if (action === 'unlink') {
      const unassignedDocId = String(activityData.callId || activityId).trim();
      const unassignedRef = db.collection('unassigned_calls').doc(unassignedDocId);

      await unassignedRef.set(
        {
          callId: unassignedDocId,
          phoneNumber: activityData.phoneNumber || '',
          direction: activityData.direction || 'outbound',
          duration: activityData.duration || '0s',
          notes: activityData.notes || '',
          author: activityData.author || actorEmail,
          email: activityData.email || actorEmail || null,
          date: activityData.date || nowIso,
          aircallStatus: activityData.aircallStatus || 'done',
          recordingUrl: activityData.recordingUrl || '',
          recordingAssetUrl: activityData.recordingAssetUrl || '',
          matches: [],
          unlinkedFrom: {
            collection: resolvedSourceCol,
            id: sourceId,
          },
          unlinkedAt: nowIso,
          unlinkedBy: actorEmail,
        },
        { merge: true }
      );

      await sourceRef.delete();

      return NextResponse.json({
        success: true,
        action: 'unlink',
        unassignedCallId: unassignedDocId,
      });
    }

    // action === 'reassign'
    if (!targetCollection || !VALID_TARGET_COLLECTIONS.has(targetCollection) || !targetId) {
      return NextResponse.json({ error: 'Missing or invalid targetCollection or targetId.' }, { status: 400 });
    }

    if (resolvedSourceCol === targetCollection && sourceId === targetId) {
      return NextResponse.json({ error: 'Call is already linked to this record.' }, { status: 400 });
    }

    const targetRef = db.collection(targetCollection).doc(targetId).collection('activity').doc(activityId);
    const updatedPayload = {
      ...activityData,
      event: 'call.reassigned',
      reassignedAt: nowIso,
      reassignedBy: actorEmail,
      reassignedFrom: {
        collection: resolvedSourceCol,
        id: sourceId,
      },
      ...(targetName ? { relatedCompanyName: targetName } : {}),
    };

    await targetRef.set(updatedPayload, { merge: true });
    await sourceRef.delete();

    return NextResponse.json({
      success: true,
      action: 'reassign',
      targetCollection,
      targetId,
      activityId,
    });
  } catch (error: any) {
    console.error('Error in /api/calls/reassign:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
