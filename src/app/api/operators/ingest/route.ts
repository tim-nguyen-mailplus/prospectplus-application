import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { OperatorSchema } from '@/lib/franchisee-schema';
import { normalizeOperatorFranchiseePayload } from '@/lib/operator-server-utils';
import type { FranchiseeRef } from '@/lib/operator-franchisee-utils';
import { buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';
import { z } from 'zod';

export async function POST(request: Request) {
  try {
    const apiKey = request.headers.get('x-api-key');
    const validApiKey = process.env.PROSPECTPLUS_API_KEY;
    const authHeader = request.headers.get('authorization');

    let isAuthorized = false;
    let actorUid = 'api';
    let actorEmail: string | null = null;

    if (validApiKey && apiKey === validApiKey) {
      isAuthorized = true;
    } else if (authHeader?.startsWith('Bearer ')) {
      const idToken = authHeader.slice(7).trim();
      if (idToken) {
        try {
          const decoded = await adminApp.auth().verifyIdToken(idToken);
          isAuthorized = true;
          actorUid = decoded.uid;
          actorEmail = decoded.email || null;
        } catch (authErr) {
          console.warn('[API /operators/ingest] Invalid Bearer token:', authErr);
        }
      }
    } else if (!validApiKey) {
      isAuthorized = true;
    }

    if (!isAuthorized) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();

    if (!Array.isArray(body)) {
      return NextResponse.json({ success: false, message: 'Payload must be an array of operator objects' }, { status: 400 });
    }

    const db = adminApp.firestore();
    const franSnap = await db.collection('franchisees').get();
    const franchisees: FranchiseeRef[] = franSnap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        internalId: data.internalId ?? d.id,
        name: data.name || '',
      };
    });

    let batch = db.batch();
    const operatorsRef = db.collection('operators');
    const existingOperatorsSnap = await operatorsRef.get();
    const existingOperatorsById = new Map<string, Record<string, any>>();
    existingOperatorsSnap.forEach((d) => {
      existingOperatorsById.set(d.id, d.data() || {});
    });

    let processedCount = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let batchCount = 0;
    const errors: { index: number; error: any }[] = [];
    const operations: GenericRevertOperation[] = [];

    // Parse and prepare batch operations
    for (let i = 0; i < body.length; i++) {
      try {
        const parsedData = normalizeOperatorFranchiseePayload(
          OperatorSchema.parse(body[i]),
          franchisees
        );
        
        // Ensure ID matches internalId 
        const docRef = operatorsRef.doc(parsedData.internalId);
        const existingOp = existingOperatorsById.get(parsedData.internalId);
        if (existingOp) updatedCount++;
        else createdCount++;
        operations.push(buildMergeRevertOp(docRef.path, existingOp, Object.keys(parsedData)));
        
        batch.set(docRef, parsedData, { merge: true }); // Merge ensures we can update existing gracefully
        processedCount++;
        batchCount++;

        // Firestore batches have a 500 document limit, so commit every 400
        if (batchCount === 400) {
          await batch.commit();
          batch = db.batch();
          batchCount = 0;
        }

      } catch (err) {
        if (err instanceof z.ZodError) {
           errors.push({ index: i, error: err.errors });
        } else {
           errors.push({ index: i, error: String(err) });
        }
      }
    }

    // Commit any remaining operations in the final batch
    if (batchCount > 0) {
      await batch.commit();
    }

    const batchId = await recordImportBatch({
      importType: 'operators',
      fileName: request.headers.get('x-import-filename') || 'operators_import.csv',
      importedBy: actorEmail || actorUid,
      importedByEmail: actorEmail,
      importedByUid: actorUid,
      summary: {
        totalRows: body.length,
        created: createdCount,
        updated: updatedCount,
        failed: errors.length,
      },
      operations,
    });

    return NextResponse.json({ 
      success: true, 
      batchId,
      processed: processedCount, 
      failed: errors.length,
      errors: errors.length > 0 ? errors : undefined
    });

  } catch (error: any) {
    console.error('[API /operators/ingest] Fatal error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
