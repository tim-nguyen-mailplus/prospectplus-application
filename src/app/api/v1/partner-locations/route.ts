import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { PartnerLocationSchema } from '@/lib/partner-location-schema';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const locationType = searchParams.get('locationType') || searchParams.get('type');
    const state = searchParams.get('state')?.trim().toUpperCase();
    const suburb = searchParams.get('suburb')?.trim().toLowerCase();
    const postCode = searchParams.get('postCode') || searchParams.get('postcode') || searchParams.get('zip');
    const search = searchParams.get('search')?.trim().toLowerCase();
    const limitNum = Math.min(Math.max(parseInt(searchParams.get('limit') || '100', 10), 1), 500);

    let query: FirebaseFirestore.Query = db.collection('partner_locations');

    if (locationType) {
      query = query.where('locationType', '==', locationType);
    }
    if (state) {
      query = query.where('state', '==', state);
    }
    if (postCode) {
      query = query.where('postCode', '==', postCode);
    }

    const snapshot = await query.limit(limitNum).get();
    let locations = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as any[];

    if (suburb) {
      locations = locations.filter(loc => (loc.suburb || '').toLowerCase() === suburb);
    }

    if (search) {
      locations = locations.filter(loc => {
        const text = `${loc.name || ''} ${loc.internalId || ''} ${loc.suburb || ''} ${loc.postCode || ''} ${loc.address1 || ''} ${loc.locationType || ''}`.toLowerCase();
        return text.includes(search);
      });
    }

    return NextResponse.json({
      success: true,
      count: locations.length,
      locations
    });

  } catch (error: any) {
    console.error('[API /api/v1/partner-locations GET] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const parsedData = PartnerLocationSchema.parse(rawBody);
    const docId = String(parsedData.internalId).trim();
    const docRef = db.collection('partner_locations').doc(docId);
    const existingDoc = await docRef.get();

    if (existingDoc.exists && rawBody.allowUpsert !== true && rawBody.merge !== true) {
      return NextResponse.json({
        success: false,
        message: `Partner location with internalId "${docId}" already exists. Set "allowUpsert": true or call PUT/PATCH to update.`
      }, { status: 409 });
    }

    const payload: Record<string, any> = {
      ...parsedData,
      id: docId,
      updatedAt: FieldValue.serverTimestamp()
    };

    if (!existingDoc.exists) {
      payload.createdAt = FieldValue.serverTimestamp();
    }

    await docRef.set(payload, { merge: true });

    return NextResponse.json({
      success: true,
      internalId: docId,
      message: 'Partner location saved successfully.',
      data: payload
    }, { status: existingDoc.exists ? 200 : 201 });

  } catch (error: any) {
    console.error('[API /api/v1/partner-locations POST] error:', error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, message: 'Validation failed', errors: error.errors }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
