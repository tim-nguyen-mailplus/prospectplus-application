import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { UpdatePartnerLocationSchema } from '@/lib/partner-location-schema';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ internalId: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const internalId = resolvedParams.internalId;

    if (!internalId) {
      return NextResponse.json({ success: false, message: 'Missing internalId parameter.' }, { status: 400 });
    }

    let docRef = db.collection('partner_locations').doc(internalId);
    let docSnap = await docRef.get();

    if (!docSnap.exists) {
      const qSnap = await db.collection('partner_locations').where('internalId', '==', internalId).limit(1).get();
      if (!qSnap.empty) {
        docSnap = qSnap.docs[0];
      } else {
        return NextResponse.json({ success: false, message: `Partner location "${internalId}" not found.` }, { status: 404 });
      }
    }

    return NextResponse.json({
      success: true,
      partnerLocation: {
        id: docSnap.id,
        ...docSnap.data()
      }
    });

  } catch (error: any) {
    console.error('[API /api/v1/partner-locations/[internalId] GET] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

async function handleUpdate(
  req: NextRequest,
  { params }: { params: Promise<{ internalId: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const internalId = resolvedParams.internalId;

    if (!internalId) {
      return NextResponse.json({ success: false, message: 'Missing internalId parameter.' }, { status: 400 });
    }

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const parsedData = UpdatePartnerLocationSchema.parse(rawBody);

    let docRef = db.collection('partner_locations').doc(internalId);
    let docSnap = await docRef.get();

    if (!docSnap.exists) {
      const qSnap = await db.collection('partner_locations').where('internalId', '==', internalId).limit(1).get();
      if (!qSnap.empty) {
        docRef = qSnap.docs[0].ref;
        docSnap = qSnap.docs[0];
      } else {
        return NextResponse.json({ success: false, message: `Partner location "${internalId}" not found.` }, { status: 404 });
      }
    }

    const updatePayload: Record<string, any> = Object.fromEntries(
      Object.entries(parsedData).filter(([_, v]) => v !== undefined)
    );

    updatePayload.updatedAt = FieldValue.serverTimestamp();

    await docRef.update(updatePayload);

    return NextResponse.json({
      success: true,
      internalId,
      message: 'Partner location updated successfully.',
      data: updatePayload
    });

  } catch (error: any) {
    console.error('[API /api/v1/partner-locations/[internalId] UPDATE] error:', error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, message: 'Validation failed', errors: error.errors }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ internalId: string }> }
) {
  return handleUpdate(req, context);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ internalId: string }> }
) {
  return handleUpdate(req, context);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ internalId: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const internalId = resolvedParams.internalId;

    if (!internalId) {
      return NextResponse.json({ success: false, message: 'Missing internalId parameter.' }, { status: 400 });
    }

    let docRef = db.collection('partner_locations').doc(internalId);
    let docSnap = await docRef.get();

    if (!docSnap.exists) {
      const qSnap = await db.collection('partner_locations').where('internalId', '==', internalId).limit(1).get();
      if (!qSnap.empty) {
        docRef = qSnap.docs[0].ref;
        docSnap = qSnap.docs[0];
      } else {
        return NextResponse.json({ success: false, message: `Partner location "${internalId}" not found.` }, { status: 404 });
      }
    }

    await docRef.delete();

    return NextResponse.json({
      success: true,
      internalId,
      message: 'Partner location deleted successfully.'
    });

  } catch (error: any) {
    console.error('[API /api/v1/partner-locations/[internalId] DELETE] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
