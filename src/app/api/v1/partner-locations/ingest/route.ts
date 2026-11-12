import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { PartnerLocationSchema } from '@/lib/partner-location-schema';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => null);
    if (!Array.isArray(body)) {
      return NextResponse.json({ success: false, message: 'Payload must be a JSON array of partner location objects.' }, { status: 400 });
    }

    if (body.length === 0) {
      return NextResponse.json({ success: false, message: 'Array cannot be empty.' }, { status: 400 });
    }

    if (body.length > 500) {
      return NextResponse.json({ success: false, message: 'Maximum 500 records per batch.' }, { status: 400 });
    }

    let processedCount = 0;
    const errors: { index: number; internalId?: string; error: any }[] = [];

    // Chunk in batches of 200 for Firestore batch limits
    const CHUNK_SIZE = 200;
    for (let i = 0; i < body.length; i += CHUNK_SIZE) {
      const chunk = body.slice(i, i + CHUNK_SIZE);
      const batch = db.batch();

      for (let j = 0; j < chunk.length; j++) {
        const itemIdx = i + j;
        const rawItem = chunk[j];

        try {
          const parsed = PartnerLocationSchema.parse(rawItem);
          const docId = String(parsed.internalId).trim();
          const docRef = db.collection('partner_locations').doc(docId);

          batch.set(docRef, {
            ...parsed,
            id: docId,
            updatedAt: FieldValue.serverTimestamp()
          }, { merge: true });

          processedCount++;
        } catch (itemErr: any) {
          errors.push({
            index: itemIdx,
            internalId: rawItem?.internalId,
            error: itemErr instanceof z.ZodError ? itemErr.errors : itemErr.message
          });
        }
      }

      await batch.commit();
    }

    return NextResponse.json({
      success: errors.length === 0,
      total: body.length,
      processedCount,
      errorCount: errors.length,
      errors: errors.length > 0 ? errors : undefined,
      message: `Processed ${processedCount} of ${body.length} partner locations.`
    }, { status: errors.length > 0 ? 207 : 200 });

  } catch (error: any) {
    console.error('[API /api/v1/partner-locations/ingest POST] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
