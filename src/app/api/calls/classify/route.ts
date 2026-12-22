import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { VALID_CLASSIFICATION_CATEGORIES } from '@/lib/call-classification';
import { normalizeClassifiedPhoneKey } from '@/lib/call-classification-server';
import type { CallClassificationCategory } from '@/lib/types';

export const dynamic = 'force-dynamic';

type ClassifyAction = 'skip' | 'classify' | 'restore';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.substring(7);
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const actorEmail = decoded.email || decoded.uid;
    const actorName = decoded.name || actorEmail;

    const body = await req.json();
    const {
      callId,
      action,
      classification,
      label,
      applyToNumber = true,
      phoneNumber: bodyPhoneNumber,
    } = body as {
      callId: string;
      action: ClassifyAction;
      classification?: CallClassificationCategory;
      label?: string;
      applyToNumber?: boolean;
      phoneNumber?: string;
    };

    const cleanCallId = String(callId || '').trim();
    if (!cleanCallId) {
      return NextResponse.json({ error: 'Missing callId.' }, { status: 400 });
    }

    if (action !== 'skip' && action !== 'classify' && action !== 'restore') {
      return NextResponse.json({ error: 'Invalid action.' }, { status: 400 });
    }

    const db = getFirestore(adminApp);
    const callRef = db.collection('unassigned_calls').doc(cleanCallId);
    const callSnap = await callRef.get();

    if (!callSnap.exists) {
      return NextResponse.json({ error: 'Unassigned call not found.' }, { status: 404 });
    }

    const callData = callSnap.data() || {};
    const nowIso = new Date().toISOString();

    if (action === 'restore') {
      await callRef.set(
        {
          resolutionStatus: 'pending',
          classification: FieldValue.delete(),
          classificationLabel: FieldValue.delete(),
          resolvedBy: FieldValue.delete(),
          resolvedByName: FieldValue.delete(),
          resolvedAt: FieldValue.delete(),
          autoClassified: FieldValue.delete(),
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        callId: cleanCallId,
        action: 'restore',
      });
    }

    if (action === 'skip') {
      await callRef.set(
        {
          resolutionStatus: 'skipped',
          classification: 'skipped',
          resolvedBy: actorEmail,
          resolvedByName: actorName,
          resolvedAt: nowIso,
        },
        { merge: true }
      );

      return NextResponse.json({
        success: true,
        callId: cleanCallId,
        action: 'skip',
      });
    }

    // action === 'classify'
    if (!classification || !VALID_CLASSIFICATION_CATEGORIES.has(classification)) {
      return NextResponse.json(
        { error: 'Valid classification category is required.' },
        { status: 400 }
      );
    }

    const cleanLabel = String(label || '').trim();
    const rawPhone = String(callData.phoneNumber || bodyPhoneNumber || '').trim();
    const normalizedPhone = normalizeClassifiedPhoneKey(rawPhone);

    const callPatch: Record<string, any> = {
      resolutionStatus: 'classified',
      classification,
      classificationLabel: cleanLabel,
      resolvedBy: actorEmail,
      resolvedByName: actorName,
      resolvedAt: nowIso,
      autoClassified: false,
    };

    await callRef.set(callPatch, { merge: true });

    let resolvedMatchingCount = 0;

    if (applyToNumber && normalizedPhone) {
      await db
        .collection('classified_phone_numbers')
        .doc(normalizedPhone)
        .set(
          {
            normalizedPhone,
            rawPhone: rawPhone || normalizedPhone,
            classification,
            label: cleanLabel,
            classifiedBy: actorEmail,
            classifiedByName: actorName,
            classifiedAt: nowIso,
            updatedAt: nowIso,
            lastCallAt: callData.date || nowIso,
            hitCount: FieldValue.increment(1),
          },
          { merge: true }
        );

      // Also resolve any other pending unassigned calls from the exact same number
      const pendingSnap = await db.collection('unassigned_calls').get();
      const batch = db.batch();
      let batchCount = 0;

      for (const docSnap of pendingSnap.docs) {
        if (docSnap.id === cleanCallId) continue;
        const d = docSnap.data();
        if (d.resolutionStatus && d.resolutionStatus !== 'pending') continue;
        const docNormalized = normalizeClassifiedPhoneKey(d.phoneNumber);
        if (docNormalized && docNormalized === normalizedPhone) {
          batch.set(
            docSnap.ref,
            {
              resolutionStatus: 'classified',
              classification,
              classificationLabel: cleanLabel,
              resolvedBy: actorEmail,
              resolvedByName: actorName,
              resolvedAt: nowIso,
              autoClassified: true,
            },
            { merge: true }
          );
          batchCount += 1;
          resolvedMatchingCount += 1;
          if (batchCount >= 400) break;
        }
      }

      if (batchCount > 0) {
        await batch.commit();
      }
    }

    return NextResponse.json({
      success: true,
      callId: cleanCallId,
      action: 'classify',
      classification,
      normalizedPhone: applyToNumber ? normalizedPhone : null,
      resolvedMatchingCount,
    });
  } catch (error: any) {
    console.error('[API /calls/classify] error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
