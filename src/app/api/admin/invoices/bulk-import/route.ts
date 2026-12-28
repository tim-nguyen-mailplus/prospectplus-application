import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireUser, type AuthUser } from '@/lib/api-auth';
import { buildFullDocRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  GroupedInvoiceImportPayload,
  LEGACY_LINE_ITEM_FIELDS_TO_CLEAR,
  buildInvoiceDocumentPayload,
  classifyInvoiceStatus
} from '@/lib/invoice-import-helper';
import { computeInvoiceDiff, logInvoiceActivity } from '@/lib/invoice-activity-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const db = getFirestore(adminApp);

const ALLOWED_INVOICE_IMPORT_ROLES = [
  'admin',
  'superadmin',
  'super_admin',
  'super admin',
  'super user',
  'finance',
  'debt management',
  'finance manager',
  'finanace manager',
  'operations manager',
  'operations',
  'sales manager',
];

/**
 * Validates whether the requestor has authorization to import customer invoices.
 * Supports:
 * 1. API key header ('x-api-key').
 * 2. Verified Firebase ID token checking admin, superadmin, or finance roles.
 */
async function getAuthorizedActor(req: NextRequest): Promise<{ authorized: boolean; user?: AuthUser }> {
  const apiKeyHeader = req.headers.get('x-api-key');
  const validKey = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (validKey && apiKeyHeader && apiKeyHeader === validKey) {
    return { authorized: true };
  }

  const authResult = await requireUser(req, { allowedRoles: ALLOWED_INVOICE_IMPORT_ROLES });
  if (authResult.errorResponse || !authResult.user) return { authorized: false };
  if (EXCLUDED_ACCOUNTING_UIDS.includes(authResult.user.uid)) return { authorized: false };
  return { authorized: true, user: authResult.user };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { invoices, options } = body;

    if (!invoices || !Array.isArray(invoices)) {
      return NextResponse.json(
        { success: false, message: "The request payload must contain an 'invoices' array." },
        { status: 400 }
      );
    }

    const authCheck = await getAuthorizedActor(req);
    if (!authCheck.authorized) {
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
        totalPaid: 0,
        totalVoided: 0,
        totalOpen: 0,
        skippedCompanies: []
      });
    }

    // 1. Collect unique Customer Internal IDs and batch verify existence in `companies`,
    // falling back to `leads` if not found in `companies`.
    const uniqueCustomerIds = Array.from(
      new Set(
        invoices
          .map((inv: GroupedInvoiceImportPayload) => String(inv.customerInternalId || '').trim())
          .filter(Boolean)
      )
    );

    const targetResolveMap = new Map<
      string,
      { exists: boolean; collectionName: 'companies' | 'leads'; docId: string; data: any }
    >();

    // Helper to query a collection by internalid / internalId (string or numeric)
    const findByInternalId = async (
      collectionName: 'companies' | 'leads',
      custId: string
    ): Promise<{ docId: string; data: any } | null> => {
      try {
        let querySnap = await db
          .collection(collectionName)
          .where('internalid', '==', custId)
          .limit(1)
          .get();

        if (querySnap.empty && !isNaN(Number(custId))) {
          querySnap = await db
            .collection(collectionName)
            .where('internalid', '==', Number(custId))
            .limit(1)
            .get();
        }

        if (querySnap.empty) {
          querySnap = await db
            .collection(collectionName)
            .where('internalId', '==', custId)
            .limit(1)
            .get();
        }

        if (querySnap.empty && !isNaN(Number(custId))) {
          querySnap = await db
            .collection(collectionName)
            .where('internalId', '==', Number(custId))
            .limit(1)
            .get();
        }

        if (!querySnap.empty) {
          const foundDoc = querySnap.docs[0];
          return {
            docId: foundDoc.id,
            data: foundDoc.data() || {}
          };
        }
      } catch {
        // Ignore query errors and treat as not found
      }
      return null;
    };

    // Step 1a: Batch check direct document ID in `companies` in chunks of 100
    for (let i = 0; i < uniqueCustomerIds.length; i += 100) {
      const chunk = uniqueCustomerIds.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs);

      for (let j = 0; j < snaps.length; j++) {
        const snap = snaps[j];
        const custId = chunk[j];
        if (snap.exists) {
          targetResolveMap.set(custId, {
            exists: true,
            collectionName: 'companies',
            docId: snap.id,
            data: snap.data() || {}
          });
        }
      }
    }

    // Step 1b: Fallback query in `companies` by internalid / internalId
    for (const custId of uniqueCustomerIds) {
      if (!targetResolveMap.has(custId)) {
        const companyMatch = await findByInternalId('companies', custId);
        if (companyMatch) {
          targetResolveMap.set(custId, {
            exists: true,
            collectionName: 'companies',
            docId: companyMatch.docId,
            data: companyMatch.data
          });
        }
      }
    }

    // Step 1c: For IDs not found in `companies`, batch check direct document ID in `leads`
    const unresolvedAfterCompanies = uniqueCustomerIds.filter((id) => !targetResolveMap.has(id));
    for (let i = 0; i < unresolvedAfterCompanies.length; i += 100) {
      const chunk = unresolvedAfterCompanies.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('leads').doc(id));
      const snaps = await db.getAll(...refs);

      for (let j = 0; j < snaps.length; j++) {
        const snap = snaps[j];
        const custId = chunk[j];
        if (snap.exists) {
          targetResolveMap.set(custId, {
            exists: true,
            collectionName: 'leads',
            docId: snap.id,
            data: snap.data() || {}
          });
        }
      }
    }

    // Step 1d: Fallback query in `leads` by internalid / internalId, then mark remaining as missing
    for (const custId of unresolvedAfterCompanies) {
      if (!targetResolveMap.has(custId)) {
        const leadMatch = await findByInternalId('leads', custId);
        if (leadMatch) {
          targetResolveMap.set(custId, {
            exists: true,
            collectionName: 'leads',
            docId: leadMatch.docId,
            data: leadMatch.data
          });
        } else {
          targetResolveMap.set(custId, {
            exists: false,
            collectionName: 'companies',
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
      targetDocId: string;
      collectionName: 'companies' | 'leads';
      parentDocId: string;
      parentData: any;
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

      const targetInfo = targetResolveMap.get(custId);
      if (!targetInfo || !targetInfo.exists) {
        skippedCompanies.push({
          customerInternalId: custId,
          documentNumber: docNum,
          reason: `Company or Lead with ID '${custId}' does not exist in CRM database`
        });
        continue;
      }

      // User Requirement: Document ID needs to be the Internal ID from the column of the CSV.
      const targetDocId = String(inv.docId || inv.invoiceInternalId || inv.documentNumber).trim();
      const docRef = db
        .collection(targetInfo.collectionName)
        .doc(targetInfo.docId)
        .collection('invoices')
        .doc(targetDocId);

      validInvoices.push({
        inv,
        targetDocId,
        collectionName: targetInfo.collectionName,
        parentDocId: targetInfo.docId,
        parentData: targetInfo.data,
        docRef
      });
    }

    // 3. Batch check existing invoices in chunks of 100
    // Check both target docRef (Internal ID) and any alternate docRef (e.g. Document Number)
    // so any duplicate document previously created under the document number is detected, merged, and deleted.
    const refsToCheck: FirebaseFirestore.DocumentReference[] = [];
    for (const item of validInvoices) {
      refsToCheck.push(item.docRef);
      const internalId = String(item.inv.invoiceInternalId || '').trim();
      const docNum = String(item.inv.documentNumber || '').trim();
      
      // Check Document Number as alternate path if it differs from targetDocId
      if (docNum && docNum !== item.targetDocId) {
        const altRef = db
          .collection(item.collectionName)
          .doc(item.parentDocId)
          .collection('invoices')
          .doc(docNum);
        refsToCheck.push(altRef);
      }
      // Check internalId as alternate path if it differs from targetDocId
      if (internalId && internalId !== item.targetDocId) {
        const altRef2 = db
          .collection(item.collectionName)
          .doc(item.parentDocId)
          .collection('invoices')
          .doc(internalId);
        refsToCheck.push(altRef2);
      }
    }

    const existingInvoicesMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    for (let i = 0; i < refsToCheck.length; i += 100) {
      const chunk = refsToCheck.slice(i, i + 100);
      const snaps = await db.getAll(...chunk);

      for (const snap of snaps) {
        existingInvoicesMap.set(snap.ref.path, snap);
      }
    }

    // 4. Perform two-phase atomic batch commits (max 400 operations per batch):
    //    Phase A: Clear all existing line items (and legacy line-item fields) on existing invoices
    //             and delete any duplicate alternate documents.
    //    Phase B: Reimport the fresh invoice documents with updated line items and recalculated totals.
    let totalImported = 0;
    let totalUpdated = 0;
    let totalPaid = 0;
    let totalVoided = 0;
    let totalOpen = 0;
    const CHUNK_SIZE = 400;

    const resolvedItems = validInvoices.map((item) => {
      const { inv, targetDocId, collectionName, parentDocId, parentData, docRef } = item;
      const internalId = String(inv.invoiceInternalId || '').trim();
      const docNum = String(inv.documentNumber || '').trim();

      const existingSnap = existingInvoicesMap.get(docRef.path);

      const altDocNumPath = docNum && docNum !== targetDocId
        ? db.collection(collectionName).doc(parentDocId).collection('invoices').doc(docNum).path
        : null;
      const altDocNumSnap = altDocNumPath ? existingInvoicesMap.get(altDocNumPath) : null;

      const altInternalPath = internalId && internalId !== targetDocId
        ? db.collection(collectionName).doc(parentDocId).collection('invoices').doc(internalId).path
        : null;
      const altInternalSnap = altInternalPath ? existingInvoicesMap.get(altInternalPath) : null;

      const hasDirectDoc = Boolean(existingSnap && existingSnap.exists);
      const hasAltDocNum = Boolean(altDocNumSnap && altDocNumSnap.exists);
      const hasAltInternal = Boolean(altInternalSnap && altInternalSnap.exists);
      const isUpdate = hasDirectDoc || hasAltDocNum || hasAltInternal;

      const existingData = {
        ...(hasAltInternal ? altInternalSnap!.data() || {} : {}),
        ...(hasAltDocNum ? altDocNumSnap!.data() || {} : {}),
        ...(hasDirectDoc ? existingSnap!.data() || {} : {})
      };

      return {
        inv,
        parentData,
        docRef,
        altDocNumSnap,
        altInternalSnap,
        hasDirectDoc,
        hasAltDocNum,
        hasAltInternal,
        isUpdate,
        existingData
      };
    });

    // Phase A: Clear all existing line items on existing invoices and remove duplicate docs
    const clearFieldsMap: Record<string, any> = {
      lastUpdatedAt: FieldValue.serverTimestamp()
    };
    for (const field of LEGACY_LINE_ITEM_FIELDS_TO_CLEAR) {
      clearFieldsMap[field] = FieldValue.delete();
    }

    let clearBatch = db.batch();
    let clearBatchCount = 0;
    const operations: GenericRevertOperation[] = [];

    for (const entry of resolvedItems) {
      if (entry.hasAltDocNum && entry.altDocNumSnap) {
        operations.push(buildFullDocRevertOp(entry.altDocNumSnap.ref.path, entry.altDocNumSnap.data()));
        clearBatch.delete(entry.altDocNumSnap.ref);
        clearBatchCount++;
        if (clearBatchCount >= CHUNK_SIZE) {
          await clearBatch.commit();
          clearBatch = db.batch();
          clearBatchCount = 0;
        }
      }

      if (entry.hasAltInternal && entry.altInternalSnap) {
        operations.push(buildFullDocRevertOp(entry.altInternalSnap.ref.path, entry.altInternalSnap.data()));
        clearBatch.delete(entry.altInternalSnap.ref);
        clearBatchCount++;
        if (clearBatchCount >= CHUNK_SIZE) {
          await clearBatch.commit();
          clearBatch = db.batch();
          clearBatchCount = 0;
        }
      }

      if (entry.hasDirectDoc) {
        clearBatch.update(entry.docRef, clearFieldsMap);
        clearBatchCount++;
        if (clearBatchCount >= CHUNK_SIZE) {
          await clearBatch.commit();
          clearBatch = db.batch();
          clearBatchCount = 0;
        }
      }
    }

    if (clearBatchCount > 0) {
      await clearBatch.commit();
    }

    // Phase B: Reimport new line items and updated invoice metadata
    let currentBatch = db.batch();
    let currentBatchCount = 0;

    for (const entry of resolvedItems) {
      const { inv, parentData, docRef, isUpdate, existingData } = entry;
      const payload = buildInvoiceDocumentPayload(inv, existingData, parentData);

      // Track financial status category for summary report metrics
      const statusCategory = classifyInvoiceStatus(
        payload.invoiceStatus || inv.invoiceStatus,
        payload.paidDate || inv.paidDate || inv.rawPaidDate,
        payload.isPaid
      );
      if (statusCategory === 'paid') {
        totalPaid++;
      } else if (statusCategory === 'voided') {
        totalVoided++;
      } else {
        totalOpen++;
      }

      operations.push(buildFullDocRevertOp(docRef.path, isUpdate ? existingData : null));

      if (isUpdate) {
        payload.lastUpdatedAt = FieldValue.serverTimestamp();
        currentBatch.set(docRef, payload, { merge: true });
        totalUpdated++;
      } else {
        payload.createdAt = FieldValue.serverTimestamp();
        payload.lastUpdatedAt = FieldValue.serverTimestamp();
        currentBatch.set(docRef, payload);
        totalImported++;
      }

      const parentDocId = docRef.parent?.parent?.id;
      if (parentDocId) {
        const diffs = isUpdate ? computeInvoiceDiff(existingData || null, payload) : [];
        logInvoiceActivity(db, {
          companyId: parentDocId,
          invoiceId: docRef.id,
          type: 'Import',
          source: 'bulk_import',
          notes: isUpdate
            ? diffs.length > 0
              ? diffs.map((d) => `${d.label} (${d.oldValue} → ${d.newValue})`).join('; ')
              : `Updated via NetSuite Invoice Bulk Import.`
            : `Imported Invoice #${payload.invoiceDocumentID || docRef.id} via Bulk Import ($${Number(payload.invoiceTotal || 0).toFixed(2)}).`,
          changes: diffs,
          author: 'Bulk Import',
        }).catch(() => {});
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

    const batchId = await recordImportBatch({
      importType: 'invoices',
      fileName: String(body?.fileName || '').trim() || 'invoices_import.csv',
      importedBy: authCheck.user?.userProfile?.displayName || authCheck.user?.email || 'Admin',
      importedByEmail: authCheck.user?.email || null,
      importedByUid: authCheck.user?.uid || 'admin',
      summary: {
        totalRows: invoices.length,
        created: totalImported,
        updated: totalUpdated,
        paid: totalPaid,
        voided: totalVoided,
        open: totalOpen,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      batchId,
      totalProcessed: invoices.length,
      totalImported,
      totalUpdated,
      totalPaid,
      totalVoided,
      totalOpen,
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

