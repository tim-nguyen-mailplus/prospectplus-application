import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  GroupedInvoiceImportPayload,
  buildInvoiceDocumentPayload
} from '@/lib/invoice-import-helper';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * Validates whether the requestor has authorization to import customer invoices.
 * Supports:
 * 1. API key header ('x-api-key') or query parameter.
 * 2. Authenticated user requestor UID checking admin, superadmin, or finance roles.
 */
async function isAuthorizedRequest(req: NextRequest, requestorUid?: string): Promise<boolean> {
  // 1. API Key Check
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const providedKey = apiKeyHeader || apiKeyQuery;
  const validKey = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (validKey && providedKey && providedKey === validKey) {
    return true;
  }

  // 2. Requestor UID Check
  if (!requestorUid) return false;
  if (SUPER_ADMIN_UIDS.includes(requestorUid)) return true;

  try {
    const userDoc = await db.collection('users').doc(requestorUid).get();
    if (!userDoc.exists) return false;

    const uData = userDoc.data() || {};
    if (uData.isSuperAdmin === true || uData.superAdmin === true) return true;

    const role = String(uData.role || uData.activeRole || uData.defaultRole || '').trim().toLowerCase();
    const assignedRoles = Array.isArray(uData.assignedRoles)
      ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
      : [];

    const allowedRoles = [
      'admin',
      'superadmin',
      'super_admin',
      'super admin',
      'super user',
      'finance',
      'finance manager',
      'finanace manager',
      'operations manager',
      'operations',
      'sales manager'
    ];

    return allowedRoles.includes(role) || assignedRoles.some((r) => allowedRoles.includes(r));
  } catch (error) {
    console.error('Failed to verify user authorization:', error);
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { invoices, requestorUid, options } = body;

    if (!invoices || !Array.isArray(invoices)) {
      return NextResponse.json(
        { success: false, message: "The request payload must contain an 'invoices' array." },
        { status: 400 }
      );
    }

    const authorized = await isAuthorizedRequest(req, requestorUid);
    if (!authorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Admin or Finance role required to import invoices.' },
        { status: 403 }
      );
    }

    if (invoices.length === 0) {
      return NextResponse.json({
        success: true,
        totalProcessed: 0,
        totalImported: 0,
        totalUpdated: 0,
        skippedCompanies: []
      });
    }

    // 1. Collect unique Customer Internal IDs and batch verify existence in `companies`
    const uniqueCustomerIds = Array.from(
      new Set(
        invoices
          .map((inv: GroupedInvoiceImportPayload) => String(inv.customerInternalId || '').trim())
          .filter(Boolean)
      )
    );

    const companyResolveMap = new Map<string, { exists: boolean; docId: string; data: any }>();

    // Batch check direct document ID in chunks of 100
    for (let i = 0; i < uniqueCustomerIds.length; i += 100) {
      const chunk = uniqueCustomerIds.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs);

      for (let j = 0; j < snaps.length; j++) {
        const snap = snaps[j];
        const custId = chunk[j];
        if (snap.exists) {
          companyResolveMap.set(custId, {
            exists: true,
            docId: snap.id,
            data: snap.data() || {}
          });
        }
      }
    }

    // Fallback: For customer IDs not found as direct doc ID, check if any company has internalid == custId
    for (const custId of uniqueCustomerIds) {
      if (!companyResolveMap.has(custId)) {
        try {
          let querySnap = await db
            .collection('companies')
            .where('internalid', '==', custId)
            .limit(1)
            .get();

          if (querySnap.empty && !isNaN(Number(custId))) {
            querySnap = await db
              .collection('companies')
              .where('internalid', '==', Number(custId))
              .limit(1)
              .get();
          }

          if (querySnap.empty) {
            querySnap = await db
              .collection('companies')
              .where('internalId', '==', custId)
              .limit(1)
              .get();
          }

          if (!querySnap.empty) {
            const foundDoc = querySnap.docs[0];
            companyResolveMap.set(custId, {
              exists: true,
              docId: foundDoc.id,
              data: foundDoc.data() || {}
            });
          } else {
            companyResolveMap.set(custId, {
              exists: false,
              docId: custId,
              data: null
            });
          }
        } catch {
          companyResolveMap.set(custId, {
            exists: false,
            docId: custId,
            data: null
          });
        }
      }
    }

    // 2. Identify skipped invoices vs valid invoices
    const skippedCompanies: { customerInternalId: string; documentNumber: string; reason: string }[] = [];
    const validInvoices: {
      inv: GroupedInvoiceImportPayload;
      companyDocId: string;
      companyData: any;
      docRef: FirebaseFirestore.DocumentReference;
    }[] = [];

    for (const inv of invoices as GroupedInvoiceImportPayload[]) {
      const custId = String(inv.customerInternalId || '').trim();
      const docNum = String(inv.documentNumber || '').trim();

      if (!custId || !docNum) {
        skippedCompanies.push({
          customerInternalId: custId || 'UNKNOWN',
          documentNumber: docNum || 'UNKNOWN',
          reason: 'Missing Customer Internal ID or Document Number'
        });
        continue;
      }

      const companyInfo = companyResolveMap.get(custId);
      if (!companyInfo || !companyInfo.exists) {
        skippedCompanies.push({
          customerInternalId: custId,
          documentNumber: docNum,
          reason: `Company with ID '${custId}' does not exist in CRM database`
        });
        continue;
      }

      // Subcollection path: companies/{Customer Internal ID}/invoices/{Document Number}
      const docRef = db
        .collection('companies')
        .doc(companyInfo.docId)
        .collection('invoices')
        .doc(docNum);

      validInvoices.push({
        inv,
        companyDocId: companyInfo.docId,
        companyData: companyInfo.data,
        docRef
      });
    }

    // 3. Batch check existing invoices in chunks of 100
    const existingInvoicesMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    for (let i = 0; i < validInvoices.length; i += 100) {
      const chunk = validInvoices.slice(i, i + 100);
      const refs = chunk.map((item) => item.docRef);
      const snaps = await db.getAll(...refs);

      for (const snap of snaps) {
        existingInvoicesMap.set(snap.ref.path, snap);
      }
    }

    // 4. Perform atomic batch commits (max 400 operations per batch)
    let totalImported = 0;
    let totalUpdated = 0;
    const CHUNK_SIZE = 400;
    let currentBatch = db.batch();
    let currentBatchCount = 0;

    for (const item of validInvoices) {
      const { inv, companyDocId, companyData, docRef } = item;
      const existingSnap = existingInvoicesMap.get(docRef.path);
      const isUpdate = Boolean(existingSnap && existingSnap.exists);
      const existingData = isUpdate ? existingSnap!.data() || {} : {};

      const payload = buildInvoiceDocumentPayload(inv, existingData, companyData);

      if (isUpdate) {
        payload.lastUpdatedAt = FieldValue.serverTimestamp();
        // User Requirement: If the invoice already exists, existing line items MUST be deleted/replaced,
        // and whatever is newly imported needs to be added as the new items.
        // Also remove any legacy line item fields so only the new items array exists.
        payload.lines = FieldValue.delete();
        payload.lineItems = FieldValue.delete();
        payload.itemLines = FieldValue.delete();
        payload.invoiceItems = FieldValue.delete();
        payload.adminFeeRows = FieldValue.delete();
        currentBatch.set(docRef, payload, { merge: true });
        totalUpdated++;
      } else {
        payload.createdAt = FieldValue.serverTimestamp();
        payload.lastUpdatedAt = FieldValue.serverTimestamp();
        currentBatch.set(docRef, payload);
        totalImported++;
      }

      currentBatchCount++;

      if (currentBatchCount >= CHUNK_SIZE) {
        await currentBatch.commit();
        currentBatch = db.batch();
        currentBatchCount = 0;
      }
    }

    if (currentBatchCount > 0) {
      await currentBatch.commit();
    }

    return NextResponse.json({
      success: true,
      totalProcessed: invoices.length,
      totalImported,
      totalUpdated,
      skippedCompanies
    });
  } catch (error: any) {
    console.error('Bulk invoice import failed:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal server error while importing invoices.' },
      { status: 500 }
    );
  }
}

