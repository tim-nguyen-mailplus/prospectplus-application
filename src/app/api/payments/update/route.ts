import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  cleanDocRefId,
  locateCustomerInvoice,
  round2,
  syncInvoicePaymentCascade,
} from '@/lib/accounting-api-helper';
import { invalidateAccountingOverviewCache } from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

async function resolvePaymentDoc(rawPaymentId: string) {
  const candidates = [
    rawPaymentId,
    rawPaymentId && !rawPaymentId.startsWith('PAY-') ? `PAY-${rawPaymentId}` : '',
  ].filter(Boolean);

  for (const id of candidates) {
    const snap = await db.collection('customer_payments').doc(id).get();
    if (snap.exists) return snap;
  }

  if (rawPaymentId) {
    for (const field of ['paymentNumber', 'paymentInternalId', 'internalId']) {
      const q = await db
        .collection('customer_payments')
        .where(field, '==', rawPaymentId)
        .limit(1)
        .get();
      if (!q.empty) return q.docs[0];
    }
  }

  return null;
}

async function handlePaymentUpdate(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawPaymentId = String(
      body?.paymentId || body?.id || body?.paymentNumber || ''
    ).trim();

    if (!rawPaymentId) {
      return NextResponse.json(
        { success: false, error: 'paymentId (or id / paymentNumber) is required.' },
        { status: 400 }
      );
    }

    const paymentSnap = await resolvePaymentDoc(rawPaymentId);
    if (!paymentSnap || !paymentSnap.exists) {
      return NextResponse.json(
        { success: false, error: `Payment '${rawPaymentId}' not found.` },
        { status: 404 }
      );
    }

    const existing = paymentSnap.data() || {};
    const nowIso = new Date().toISOString();

    const amountPaid =
      body?.amountPaid !== undefined || body?.amount !== undefined
        ? round2(body?.amountPaid ?? body?.amount)
        : round2(existing.amountPaid);

    if (amountPaid < 0) {
      return NextResponse.json(
        { success: false, error: 'amountPaid cannot be negative.' },
        { status: 400 }
      );
    }

    const paymentDate =
      body?.paymentDate !== undefined
        ? String(body.paymentDate).slice(0, 10)
        : String(existing.paymentDate || '');
    const paymentMonth =
      body?.paymentMonth !== undefined
        ? String(body.paymentMonth)
        : body?.paymentDate !== undefined && paymentDate
          ? paymentDate.slice(0, 7)
          : String(existing.paymentMonth || '');

    const paymentNumber =
      body?.paymentNumber !== undefined
        ? String(body.paymentNumber).trim()
        : String(existing.paymentNumber || paymentSnap.id);
    const paymentMethod =
      body?.paymentMethod !== undefined
        ? String(body.paymentMethod).trim()
        : String(existing.paymentMethod || 'EFT');
    const status =
      body?.status !== undefined ? String(body.status).trim() : String(existing.status || 'Posted');
    const notes =
      body?.notes !== undefined ? String(body.notes).trim() : existing.notes;

    const linkedInvoiceId = cleanDocRefId(
      body?.invoiceId ?? body?.linkedInvoiceId ?? existing.linkedInvoiceId
    );
    const linkedCompanyId = String(
      body?.companyId ?? body?.linkedCompanyId ?? existing.linkedCompanyId ?? ''
    ).trim();

    const updates: Record<string, any> = {
      amountPaid,
      paymentDate,
      paymentMonth,
      paymentNumber,
      paymentMethod,
      status,
      ...(notes !== undefined ? { notes } : {}),
      ...(body?.franchiseeId !== undefined ? { franchiseeId: String(body.franchiseeId) } : {}),
      ...(body?.franchiseeName !== undefined ? { franchiseeName: String(body.franchiseeName) } : {}),
      ...(body?.companyName !== undefined ? { companyName: String(body.companyName) } : {}),
      ...(linkedInvoiceId ? { linkedInvoiceId } : {}),
      ...(linkedCompanyId ? { linkedCompanyId } : {}),
      updatedBy: auth.email || auth.uid || 'api',
      updatedAt: nowIso,
    };

    await paymentSnap.ref.set(updates, { merge: true });

    let invoiceSyncResult: Record<string, any> | null = null;
    if (linkedInvoiceId) {
      const locatedInvoice = await locateCustomerInvoice({
        companyId: linkedCompanyId,
        invoiceId: linkedInvoiceId,
      });
      if (locatedInvoice) {
        invoiceSyncResult = await syncInvoicePaymentCascade({
          invoice: locatedInvoice,
          paymentEntry: {
            paymentId: paymentSnap.id,
            internalId: String(existing.internalId || paymentSnap.id),
            paymentInternalId: String(existing.paymentInternalId || paymentSnap.id),
            paymentNumber,
            paymentDate,
            paymentMonth,
            paymentMethod,
            amountPaid,
            source: String(existing.source || 'prospectplus_app'),
            status,
            notes,
            updatedAt: nowIso,
          },
          updatedBy: auth.email || auth.uid || 'api',
        });
      }
    }

    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    const updatedSnap = await paymentSnap.ref.get();
    return NextResponse.json({
      success: true,
      paymentId: paymentSnap.id,
      payment: { id: paymentSnap.id, ...updatedSnap.data() },
      ...(invoiceSyncResult ? { invoice: invoiceSyncResult } : {}),
    });
  } catch (err: any) {
    console.error('[UPDATE /api/payments/update] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update payment' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handlePaymentUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handlePaymentUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handlePaymentUpdate(req);
}
