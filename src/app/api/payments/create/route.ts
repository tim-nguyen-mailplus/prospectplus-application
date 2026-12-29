import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  cleanDocRefId,
  getTodaySydneyIso,
  locateCustomerInvoice,
  round2,
  syncInvoicePaymentCascade,
} from '@/lib/accounting-api-helper';
import { invalidateAccountingOverviewCache } from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * POST /api/payments/create
 * Creates a customer payment in `customer_payments` and cascades to the linked
 * customer invoice and franchisee bill when `invoiceId` is provided.
 */
export async function POST(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawPaymentId = String(body?.paymentId || body?.id || '').trim();
    const paymentInternalId = String(body?.paymentInternalId || body?.internalId || '').trim();
    const rawInvoiceId = cleanDocRefId(body?.invoiceId || body?.linkedInvoiceId);
    const companyId = String(body?.companyId || body?.linkedCompanyId || '').trim();
    const amountPaid = round2(body?.amountPaid ?? body?.amount);

    if (amountPaid <= 0) {
      return NextResponse.json(
        { success: false, error: 'amountPaid must be greater than 0.' },
        { status: 400 }
      );
    }

    const paymentId =
      rawPaymentId ||
      (paymentInternalId
        ? `PAY-${paymentInternalId}`
        : `PAY-${rawInvoiceId || 'MANUAL'}-${Date.now()}`);

    const paymentRef = db.collection('customer_payments').doc(paymentId);
    const existingSnap = await paymentRef.get();
    const upsert = Boolean(body?.upsert);

    if (existingSnap.exists && !upsert) {
      return NextResponse.json(
        {
          success: false,
          error: `Payment '${paymentId}' already exists. Use /api/payments/update or pass upsert: true.`,
        },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const paymentDate = String(body?.paymentDate || getTodaySydneyIso()).slice(0, 10);
    const paymentMonth = String(body?.paymentMonth || paymentDate.slice(0, 7));
    const paymentNumber = String(body?.paymentNumber || body?.reference || paymentId).trim();
    const paymentMethod = String(body?.paymentMethod || 'EFT').trim();
    const status = String(body?.status || 'Posted').trim();
    const notes = body?.notes ? String(body.notes).trim() : '';

    const locatedInvoice = rawInvoiceId
      ? await locateCustomerInvoice({ companyId, invoiceId: rawInvoiceId })
      : null;

    const existingData = existingSnap.exists ? existingSnap.data() || {} : {};

    const paymentPayload: Record<string, any> = {
      id: paymentId,
      paymentId,
      internalId: paymentInternalId || paymentId,
      paymentInternalId: paymentInternalId || paymentId,
      paymentNumber,
      paymentDate,
      paymentMonth,
      paymentMethod,
      amountPaid,
      status,
      ...(notes ? { notes } : {}),
      linkedInvoiceId: rawInvoiceId || locatedInvoice?.ref.id || null,
      linkedInvoicePath: locatedInvoice?.ref.path || null,
      invoiceDocumentNumber:
        body?.invoiceDocumentNumber ||
        locatedInvoice?.data?.invoiceDocumentID ||
        locatedInvoice?.data?.documentNumber ||
        rawInvoiceId ||
        null,
      linkedCompanyId: locatedInvoice?.companyId || companyId || null,
      companyName:
        body?.companyName ||
        locatedInvoice?.data?.companyName ||
        locatedInvoice?.data?.customerName ||
        null,
      franchiseeId:
        body?.franchiseeId || locatedInvoice?.data?.franchiseeId || null,
      franchiseeName:
        body?.franchiseeName || locatedInvoice?.data?.franchiseeName || null,
      source: body?.source || 'prospectplus_app',
      createdBy: existingData.createdBy || auth.email || auth.uid || 'api',
      updatedBy: auth.email || auth.uid || 'api',
      createdAt: existingData.createdAt || nowIso,
      updatedAt: nowIso,
    };

    await paymentRef.set(paymentPayload, { merge: upsert });

    let invoiceSyncResult: Record<string, any> | null = null;
    if (locatedInvoice) {
      invoiceSyncResult = await syncInvoicePaymentCascade({
        invoice: locatedInvoice,
        paymentEntry: {
          paymentId,
          internalId: paymentPayload.internalId,
          paymentInternalId: paymentPayload.paymentInternalId,
          paymentNumber,
          paymentDate,
          paymentMonth,
          paymentMethod,
          amountPaid,
          source: paymentPayload.source,
          status,
          notes,
          updatedAt: nowIso,
        },
        updatedBy: auth.email || auth.uid || 'api',
      });
    }

    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    return NextResponse.json(
      {
        success: true,
        paymentId,
        created: !existingSnap.exists,
        payment: paymentPayload,
        ...(invoiceSyncResult ? { invoice: invoiceSyncResult } : {}),
      },
      { status: existingSnap.exists ? 200 : 201 }
    );
  } catch (err: any) {
    console.error('[POST /api/payments/create] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to create payment' },
      { status: 500 }
    );
  }
}
