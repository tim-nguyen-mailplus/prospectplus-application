import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { syncFranchiseeBillAndLedgerForInvoice } from '@/lib/accounting-server';
import { getInvoiceLineItemSortPriority } from '@/lib/utils';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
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

    if (!rawCompanyId) {
      return NextResponse.json(
        { success: false, message: 'Missing required parameter: companyId' },
        { status: 400 }
      );
    }

    const body = await req.json();

    if (!body || Object.keys(body).length === 0) {
      return NextResponse.json(
        { success: false, message: 'Empty payload provided' },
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

    // Determine target document ID (prioritizing invoiceInternalID)
    const docId = String(
      body.invoiceInternalID || body.internalid || body.invoiceDocumentID || body.invoiceNum || body.id || invoicesRef.doc().id
    );

    // Format items if provided, ensuring Account Admin Fee and Fuel Surcharge are always the last 2 lines
    let items: any[] = [];
    if (Array.isArray(body.items)) {
      items = body.items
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

    const existingDocSnap = await invoicesRef.doc(docId).get();
    const existingData = existingDocSnap.exists ? existingDocSnap.data() || {} : {};

    const companyData = companyDoc.exists ? companyDoc.data() || {} : {};
    const compAddr = companyData.address || companyData.customerAddress || companyData.billingAddress || {};

    // Preserve existing snapshot if already recorded, otherwise snapshot current company state
    const resolvedBillingName = String(
      existingData.companyName ||
      existingData.customerName ||
      existingData.billingAddress?.companyName ||
      body.companyName ||
      body.billingAddress?.companyName ||
      body.billingAddress?.name ||
      companyData.companyName ||
      'Valued Customer'
    ).trim();

    const resolvedBillingPoBox = String(
      existingData.billingAddress?.poBox ||
      body.billingAddress?.poBox ||
      compAddr.poBox ||
      compAddr.box ||
      ''
    ).trim();

    const resolvedBillingStreet1 = String(
      existingData.billingAddress?.street1 ||
      existingData.billingAddress?.street ||
      body.billingAddress?.street1 ||
      body.billingAddress?.street ||
      compAddr.street1 ||
      compAddr.street ||
      compAddr.address1 ||
      ''
    ).trim();

    const resolvedBillingStreet2 = String(
      existingData.billingAddress?.street2 ||
      body.billingAddress?.street2 ||
      compAddr.street2 ||
      compAddr.address2 ||
      ''
    ).trim();

    const resolvedBillingCity = String(
      existingData.billingAddress?.city ||
      existingData.billingAddress?.suburb ||
      body.billingAddress?.city ||
      body.billingAddress?.suburb ||
      compAddr.city ||
      compAddr.suburb ||
      ''
    ).trim();

    const resolvedBillingState = String(
      existingData.billingAddress?.state ||
      body.billingAddress?.state ||
      compAddr.state ||
      ''
    ).trim();

    const resolvedBillingPostcode = String(
      existingData.billingAddress?.postcode ||
      existingData.billingAddress?.postalCode ||
      body.billingAddress?.postcode ||
      body.billingAddress?.postalCode ||
      compAddr.postcode ||
      compAddr.postalCode ||
      compAddr.zip ||
      ''
    ).trim();

    const resolvedAbn = String(
      existingData.abn ||
      existingData.companyAbn ||
      existingData.billingAddress?.abn ||
      body.companyAbn ||
      body.abn ||
      body.billingAddress?.abn ||
      companyData.abn ||
      companyData.custentity_abn ||
      ''
    ).trim();

    const frozenBillingAddress = {
      companyName: resolvedBillingName,
      name: resolvedBillingName,
      poBox: resolvedBillingPoBox || null,
      street: resolvedBillingStreet1 || null,
      street1: resolvedBillingStreet1 || null,
      street2: resolvedBillingStreet2 || null,
      suburb: resolvedBillingCity || null,
      city: resolvedBillingCity || null,
      state: resolvedBillingState || null,
      postcode: resolvedBillingPostcode || null,
      postalCode: resolvedBillingPostcode || null,
      abn: resolvedAbn || null,
    };

    const rawInvoiceType = String(body.invoiceType || existingData.invoiceType || '').trim();
    const lowerInvoiceType = rawInvoiceType.toLowerCase();
    const resolvedInvoiceType =
      !rawInvoiceType ||
      rawInvoiceType === '- None -' ||
      lowerInvoiceType === 'service invoice' ||
      lowerInvoiceType === 'serivce invoice' ||
      lowerInvoiceType === 'serivce' ||
      lowerInvoiceType === 'standard service'
        ? 'Service'
        : rawInvoiceType;

    const invoicePayload = {
      invoiceDate: body.invoiceDate || new Date().toISOString(),
      invoiceDocumentID: body.invoiceDocumentID || body.invoiceNum || docId,
      invoiceInternalID: body.invoiceInternalID || body.internalid || '',
      invoiceStatus: body.invoiceStatus || body.status || 'Open',
      invoiceTotal: body.invoiceTotal != null ? String(body.invoiceTotal) : '0.00',
      invoiceType: resolvedInvoiceType,
      invoiceURL: body.invoiceURL || '',
      syncedWithNetSuite: body.syncedWithNetSuite !== undefined ? Boolean(body.syncedWithNetSuite) : true,
      items: items.length > 0 ? items : (Array.isArray(existingData.items) ? existingData.items : []),
      billingAddress: frozenBillingAddress,
      companyAddress: frozenBillingAddress,
      companyName: resolvedBillingName,
      customerName: resolvedBillingName,
      abn: resolvedAbn || null,
      companyAbn: resolvedAbn || null,
      createdAt: existingData.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await invoicesRef.doc(docId).set(invoicePayload, { merge: true });

    const isExistingInv = Object.keys(existingData).length > 0;
    await logInvoiceActivity(db, {
      companyId: companyDocId,
      invoiceId: docId,
      type: isExistingInv ? 'Update' : 'Created',
      source: 'api',
      notes: isExistingInv
        ? `Invoice #${invoicePayload.invoiceDocumentID || docId} updated via API — Total $${Number(invoicePayload.invoiceTotal || 0).toFixed(2)}.`
        : `Invoice #${invoicePayload.invoiceDocumentID || docId} added via API — Total $${Number(invoicePayload.invoiceTotal || 0).toFixed(2)}.`,
      author: body.author || body.requestorName || 'API / NetSuite Sync',
      authorEmail: body.requestorEmail,
      requestorUid: body.requestorUid,
    });

    let linkedBillData: any = null;
    const isAppCreatedInvoice = Boolean(
      existingData.createdByUser ||
        existingData.createdBy ||
        existingData.source === 'prospectplus_app' ||
        existingData.appCreated === true
    );

    if (isAppCreatedInvoice) {
      try {
        const syncRes = await syncFranchiseeBillAndLedgerForInvoice(db, {
          invoiceId: docId,
          invoiceData: {
            ...existingData,
            ...invoicePayload,
            id: docId,
            companyId: companyDocId,
            franchiseeId:
              body.franchiseeId ||
              existingData.franchiseeId ||
              companyData.franchisee_id ||
              companyData.franchiseeId ||
              '',
            franchiseeName:
              body.franchiseeName ||
              existingData.franchiseeName ||
              companyData.franchisee ||
              companyData.franchiseeName ||
              '',
          },
          companyDocRef: db.collection('companies').doc(companyDocId),
        });
        linkedBillData = syncRes.bill;
      } catch (syncErr) {
        console.warn('[Invoice Creation API] Could not sync linked franchisee bill:', syncErr);
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Invoice document created successfully',
        companyId: companyDocId,
        invoiceId: docId,
        invoice: invoicePayload,
        linkedBill: linkedBillData
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('Invoice Creation API Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return POST(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return POST(req, ctx);
}

