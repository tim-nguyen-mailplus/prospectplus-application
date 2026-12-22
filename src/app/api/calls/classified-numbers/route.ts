import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { VALID_CLASSIFICATION_CATEGORIES } from '@/lib/call-classification';
import { normalizeClassifiedPhoneKey } from '@/lib/call-classification-server';
import type { CallClassificationCategory, ClassifiedPhoneNumber } from '@/lib/types';

export const dynamic = 'force-dynamic';

async function verifyRequest(req: NextRequest) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.substring(7);
  return getAuth(adminApp).verifyIdToken(idToken);
}

export async function GET(req: NextRequest) {
  try {
    const decoded = await verifyRequest(req);
    if (!decoded) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = getFirestore(adminApp);
    const snap = await db
      .collection('classified_phone_numbers')
      .orderBy('updatedAt', 'desc')
      .limit(500)
      .get();

    const items: ClassifiedPhoneNumber[] = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        normalizedPhone: String(data.normalizedPhone || docSnap.id),
        rawPhone: String(data.rawPhone || data.normalizedPhone || docSnap.id),
        classification: data.classification as CallClassificationCategory,
        label: String(data.label || ''),
        classifiedBy: String(data.classifiedBy || ''),
        classifiedByName: data.classifiedByName ? String(data.classifiedByName) : undefined,
        classifiedAt: String(data.classifiedAt || ''),
        updatedAt: String(data.updatedAt || ''),
        hitCount: typeof data.hitCount === 'number' ? data.hitCount : 1,
        lastCallAt: data.lastCallAt ? String(data.lastCallAt) : undefined,
      };
    });

    return NextResponse.json({ success: true, items });
  } catch (error: any) {
    console.error('[API /calls/classified-numbers GET] error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const decoded = await verifyRequest(req);
    if (!decoded) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { id, classification, label } = body as {
      id: string;
      classification?: CallClassificationCategory;
      label?: string;
    };

    const docId = normalizeClassifiedPhoneKey(id) || String(id || '').trim();
    if (!docId) {
      return NextResponse.json({ error: 'Missing phone id.' }, { status: 400 });
    }

    const patch: Record<string, any> = {
      updatedAt: new Date().toISOString(),
    };

    if (classification !== undefined) {
      if (!VALID_CLASSIFICATION_CATEGORIES.has(classification)) {
        return NextResponse.json({ error: 'Invalid classification.' }, { status: 400 });
      }
      patch.classification = classification;
    }

    if (label !== undefined) {
      patch.label = String(label || '').trim();
    }

    const db = getFirestore(adminApp);
    const ref = db.collection('classified_phone_numbers').doc(docId);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Classified number not found.' }, { status: 404 });
    }

    await ref.set(patch, { merge: true });
    return NextResponse.json({ success: true, id: docId });
  } catch (error: any) {
    console.error('[API /calls/classified-numbers PATCH] error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const decoded = await verifyRequest(req);
    if (!decoded) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const rawId = searchParams.get('id') || '';
    const docId = normalizeClassifiedPhoneKey(rawId) || rawId.trim();

    if (!docId) {
      return NextResponse.json({ error: 'Missing id parameter.' }, { status: 400 });
    }

    const db = getFirestore(adminApp);
    await db.collection('classified_phone_numbers').doc(docId).delete();

    return NextResponse.json({ success: true, id: docId });
  } catch (error: any) {
    console.error('[API /calls/classified-numbers DELETE] error:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
