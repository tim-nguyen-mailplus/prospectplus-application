import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { canDeleteCustomerInvoice } from '@/lib/lead-permissions';
import {
  syncFranchiseeBillAndLedgerForInvoice,
  deleteLinkedBillAndLedgerForInvoice,
} from '@/lib/accounting-server';
import { getInvoiceLineItemSortPriority } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

async function handleUpdate(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string }> }
) {
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const providedKey = apiKeyHeader || apiKeyQuery;

  const API_KEY = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (API_KEY && providedKey !== API_KEY) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized. Please provide a valid X-API-KEY or api_key parameter.' },
      { status: 401 }
    );
  }

  try {
    const resolvedParams = await params;
    const rawCompanyId = resolvedParams.id;
    const rawInvoiceId = resolvedParams.invoiceId;

    if (!rawCompanyId || !rawInvoiceId) {
      return NextResponse.json(
        { success: false, message: 'Missing required parameters: companyId or invoiceId' },
        { status: 400 }
      );
    }

    const body = await req.json();

    if (!body || Object.keys(body).length === 0) {
      return NextResponse.json(
        { success: false, message: 'Empty update payload provided' },
        { status: 400 }
      );
    }

    // Resolve company document ID (supports doc ID or internalid)
    let companyDocId = rawCompanyId;
    let companyDoc = await db.collection('companies').doc(companyDocId).get();

    if (!companyDoc.exists) {
      let querySnap = await db.collection('companies').where('internalid', '==', rawCompanyId).limit(1).get();
      if (querySnap.empty && !isNaN(Number(rawCompanyId))) {
        querySnap = await db.collection('companies').where('internalid', '==', Number(rawCompanyId)).limit(1).get();
      }
      if (querySnap.empty) {
        querySnap = await db.collection('companies').where('internalId', '==', rawCompanyId).limit(1).get();
      }

      if (!querySnap.empty) {
        companyDocId = querySnap.docs[0].id;
      } else {
        return NextResponse.json(
          { success: false, message: 'Company not found' },
          { status: 404 }
        );
      }
    }

    const invoicesRef = db.collection('companies').doc(companyDocId).collection('invoices');

    // Resolve invoice document ID (avoid .where() on invoices subcollection as single-field indexes are exempted)
    let targetInvoiceDocId = rawInvoiceId;
    let invoiceDoc = await invoicesRef.doc(targetInvoiceDocId).get();

    if (!invoiceDoc.exists) {
      const cleanTarget = rawInvoiceId.replace(/^#/, '').trim().toLowerCase();
      const allSnap = await invoicesRef.get();
      const matchedDoc = allSnap.docs.find((d) => {
        const data = d.data() || {};
        const candidates = [
          d.id,
          data.invoiceInternalID,
          data.invoiceDocumentID,
          data.documentId,
          data.invoiceNum,
          data.id,
        ];
        return candidates.some(
          (c) => c != null && String(c).replace(/^#/, '').trim().toLowerCase() === cleanTarget
        );
      });

      if (matchedDoc) {
        targetInvoiceDocId = matchedDoc.id;
        invoiceDoc = matchedDoc;
      }
    }

    const updatePayload: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };

    if (body.invoiceStatus !== undefined || body.status !== undefined) {
      updatePayload.invoiceStatus = body.invoiceStatus || body.status;
      updatePayload.status = body.invoiceStatus || body.status;
    }

    if (body.invoiceTotal !== undefined) {
      updatePayload.invoiceTotal = String(body.invoiceTotal);
    }

    if (body.invoiceDate !== undefined) {
      updatePayload.invoiceDate = body.invoiceDate;
    }

    if (body.invoiceURL !== undefined) {
      updatePayload.invoiceURL = body.invoiceURL;
    }

    if (body.syncedWithNetSuite !== undefined) {
      updatePayload.syncedWithNetSuite = Boolean(body.syncedWithNetSuite);
    }

    if (Array.isArray(body.items)) {
      updatePayload.items = body.items
        .map((item: any) => ({
          ...item,
          service: item.service || item.itemName || item.description || item.name || '',
          rate: Number(item.rate || 0),
          qty: Number(item.qty || item.quantity || 1),
          totalAmount: Number(
            item.totalAmount ||
              item.amount ||
              Number(item.rate || 0) * Number(item.qty || item.quantity || 1)
          ),
        }))
        .sort(
          (a: any, b: any) =>
            getInvoiceLineItemSortPriority(a) - getInvoiceLineItemSortPriority(b)
        );
    }

    await invoicesRef.doc(targetInvoiceDocId).set(updatePayload, { merge: true });

    const finalDocSnap = await invoicesRef.doc(targetInvoiceDocId).get();
    const finalInvData = { id: finalDocSnap.id, ...finalDocSnap.data() };

    // Automatically cascade invoice status (e.g. Paid) or line updates to the linked Franchisee Bill & GL Ledger
    let linkedBillData: any = null;
    try {
      const compData = companyDoc.exists ? companyDoc.data() || {} : {};
      const syncRes = await syncFranchiseeBillAndLedgerForInvoice(db, {
        invoiceId: targetInvoiceDocId,
        invoiceData: {
          ...finalInvData,
          companyId: companyDocId,
          customerName:
            (finalInvData as any).companyName ||
            (finalInvData as any).customerName ||
            compData.companyName,
          franchiseeId:
            (finalInvData as any).franchiseeId || compData.franchisee_id || compData.franchiseeId,
          franchiseeName:
            (finalInvData as any).franchiseeName || compData.franchisee || compData.franchiseeName,
        },
        companyDocRef: db.collection('companies').doc(companyDocId),
      });
      linkedBillData = syncRes.bill;
    } catch (syncErr) {
      console.warn('[Invoice Update API] Could not sync linked franchisee bill:', syncErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Invoice updated successfully',
      companyId: companyDocId,
      invoiceId: targetInvoiceDocId,
      invoice: finalInvData,
      linkedBill: linkedBillData,
    });
  } catch (error: any) {
    console.error('Invoice Update API Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; invoiceId: string }> }) {
  return handleUpdate(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string; invoiceId: string }> }) {
  return handleUpdate(req, ctx);
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string; invoiceId: string }> }) {
  return handleUpdate(req, ctx);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string }> }
) {
  try {
    const resolvedParams = await params;
    const rawCompanyId = String(resolvedParams.id || '').trim();
    const rawInvoiceId = String(resolvedParams.invoiceId || '').trim();

    if (!rawInvoiceId) {
      return NextResponse.json(
        { success: false, message: 'Missing required parameter: invoiceId' },
        { status: 400 }
      );
    }

    const { searchParams } = new URL(req.url);
    const apiKeyHeader = req.headers.get('x-api-key');
    const apiKeyQuery = searchParams.get('api_key');
    const providedKey = apiKeyHeader || apiKeyQuery;
    const API_KEY = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      // Optional body on DELETE
    }

    const requestorUid = String(
      searchParams.get('requestorUid') || body?.requestorUid || ''
    ).trim();

    let isAuthorized = false;
    if (API_KEY && providedKey === API_KEY) {
      isAuthorized = true;
    } else if (requestorUid) {
      const userSnap = await db.collection('users').doc(requestorUid).get();
      if (userSnap.exists) {
        const userData = { uid: requestorUid, ...userSnap.data() };
        if (canDeleteCustomerInvoice(userData as any)) {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        {
          success: false,
          message: 'Forbidden: Only Admins and Superadmins can delete invoices.',
        },
        { status: 403 }
      );
    }

    const deletedPaths = new Set<string>();
    const cleanTarget = rawInvoiceId.replace(/^#/, '').trim();
    const cleanTargetLower = cleanTarget.toLowerCase();

    const matchesTargetInvoice = (docId: string, data: any): boolean => {
      const candidates = [
        docId,
        data?.invoiceDocumentID,
        data?.invoiceInternalID,
        data?.documentId,
        data?.invoiceNum,
        data?.id,
        data?.lpoInvoiceId,
      ];
      return candidates.some(
        (c) => c != null && String(c).replace(/^#/, '').trim().toLowerCase() === cleanTargetLower
      );
    };

    const deleteFromSubcollection = async (
      parentCollection: 'companies' | 'leads',
      parentId: string
    ) => {
      if (!parentId || parentId === 'any') return;
      const parentRef = db.collection(parentCollection).doc(parentId);
      const invoicesRef = parentRef.collection('invoices');

      // 1. Direct document ID check
      for (const val of Array.from(new Set([rawInvoiceId, cleanTarget]))) {
        if (!val) continue;
        try {
          const directSnap = await invoicesRef.doc(val).get();
          if (directSnap.exists && !deletedPaths.has(directSnap.ref.path)) {
            deletedPaths.add(directSnap.ref.path);
            await directSnap.ref.delete();
          }
        } catch (err) {
          console.warn(`[Invoice Delete] Direct doc check warning (${parentCollection}/${parentId}/${val}):`, err);
        }
      }

      // 2. In-memory scan of subcollection (avoids Firestore FAILED_PRECONDITION on unindexed fields)
      try {
        const allSnap = await invoicesRef.get();
        for (const d of allSnap.docs) {
          if (deletedPaths.has(d.ref.path)) continue;
          if (matchesTargetInvoice(d.id, d.data())) {
            deletedPaths.add(d.ref.path);
            await d.ref.delete();
          }
        }
      } catch (err) {
        console.warn(`[Invoice Delete] Subcollection scan warning (${parentCollection}/${parentId}):`, err);
      }

      // 3. Also clean up any matching "Created NetSuite Invoice #<id>" activity note if present
      try {
        const actSnap = await parentRef.collection('activity').get();
        for (const actDoc of actSnap.docs) {
          const notes = String(actDoc.data()?.notes || '');
          if (
            notes.includes(`#${cleanTarget}`) ||
            notes.includes(`Invoice ${cleanTarget}`)
          ) {
            await actDoc.ref.delete();
          }
        }
      } catch {
        // Ignore activity cleanup errors
      }
    };

    let companyFound = false;

    // Resolve company document ID if provided
    if (rawCompanyId && rawCompanyId !== 'any') {
      let resolvedCompanyId = rawCompanyId;
      let compDoc = await db.collection('companies').doc(rawCompanyId).get();
      if (!compDoc.exists) {
        let querySnap = await db
          .collection('companies')
          .where('internalid', '==', rawCompanyId)
          .limit(1)
          .get();
        if (querySnap.empty && !isNaN(Number(rawCompanyId))) {
          querySnap = await db
            .collection('companies')
            .where('internalid', '==', Number(rawCompanyId))
            .limit(1)
            .get();
        }
        if (querySnap.empty) {
          querySnap = await db
            .collection('companies')
            .where('internalId', '==', rawCompanyId)
            .limit(1)
            .get();
        }
        if (!querySnap.empty) {
          resolvedCompanyId = querySnap.docs[0].id;
          compDoc = querySnap.docs[0];
        }
      }

      if (compDoc.exists) {
        companyFound = true;
      } else {
        const leadDoc = await db.collection('leads').doc(resolvedCompanyId).get();
        if (leadDoc.exists) {
          companyFound = true;
        }
      }

      await deleteFromSubcollection('companies', resolvedCompanyId);
      await deleteFromSubcollection('leads', resolvedCompanyId);

      // Also check linked special account if this is a Secure Cash Parent account
      const linkedSpecialId = String(compDoc.data()?.linkedSpecialAccountId || '').trim();
      if (linkedSpecialId && linkedSpecialId !== resolvedCompanyId) {
        await deleteFromSubcollection('companies', linkedSpecialId);
        await deleteFromSubcollection('leads', linkedSpecialId);
      }
    }

    // If a known company was specified and the invoice is already absent from its subcollections
    // (e.g. deleted on an earlier attempt), return idempotent success so the UI unlocks cleanly.
    if (deletedPaths.size === 0 && companyFound) {
      return NextResponse.json({
        success: true,
        alreadyDeleted: true,
        message: `Invoice "${rawInvoiceId}" was already deleted.`,
        invoiceId: rawInvoiceId,
        deletedCount: 1,
        deletedPaths: [],
      });
    }

    // Fallback when companyId is 'any' or unknown: scan collectionGroup('invoices') without field indexes
    if (deletedPaths.size === 0) {
      try {
        const cgSnap = await db.collectionGroup('invoices').get();
        for (const d of cgSnap.docs) {
          if (deletedPaths.has(d.ref.path)) continue;
          if (matchesTargetInvoice(d.id, d.data())) {
            deletedPaths.add(d.ref.path);
            await d.ref.delete();
          }
        }
      } catch (cgErr) {
        console.warn('[Invoice Delete] collectionGroup scan warning:', cgErr);
      }
    }

    if (deletedPaths.size === 0) {
      return NextResponse.json(
        {
          success: false,
          message: `Invoice "${rawInvoiceId}" not found in database.`,
        },
        { status: 404 }
      );
    }

    // Also delete linked Franchisee Bill and GL Journal Entries
    try {
      await deleteLinkedBillAndLedgerForInvoice(db, cleanTarget);
    } catch (billDelErr) {
      console.warn('[Invoice Delete] Could not delete linked franchisee bill:', billDelErr);
    }

    return NextResponse.json({
      success: true,
      message: `Invoice "${rawInvoiceId}" deleted successfully.`,
      invoiceId: rawInvoiceId,
      deletedCount: deletedPaths.size,
      deletedPaths: Array.from(deletedPaths),
    });
  } catch (error: any) {
    console.error('Invoice Delete API Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

