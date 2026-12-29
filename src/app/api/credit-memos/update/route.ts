import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  cleanDocRefId,
  locateCustomerInvoice,
  round2,
} from '@/lib/accounting-api-helper';
import {
  buildCreditMemoJournalEntry,
  invalidateAccountingOverviewCache,
  resolveInvoiceCreditAndPaymentStatus,
} from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';
import type {
  CustomerCreditMemo,
  CustomerCreditMemoLine,
  InvoiceCreditMemoSummary,
} from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

async function resolveCreditMemoDoc(rawId: string) {
  const candidates = [
    rawId,
    rawId && !rawId.startsWith('CM-') ? `CM-${rawId}` : '',
  ].filter(Boolean);

  for (const id of candidates) {
    const snap = await db.collection('customer_credit_memos').doc(id).get();
    if (snap.exists) return snap;
  }

  if (rawId) {
    for (const field of ['creditMemoNumber', 'creditMemoInternalId', 'internalId']) {
      const q = await db
        .collection('customer_credit_memos')
        .where(field, '==', rawId)
        .limit(1)
        .get();
      if (!q.empty) return q.docs[0];
    }
  }

  return null;
}

async function handleCreditMemoUpdate(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawCreditMemoId = String(
      body?.creditMemoId || body?.id || body?.creditMemoNumber || ''
    ).trim();

    if (!rawCreditMemoId) {
      return NextResponse.json(
        { success: false, error: 'creditMemoId (or id / creditMemoNumber) is required.' },
        { status: 400 }
      );
    }

    const cmSnap = await resolveCreditMemoDoc(rawCreditMemoId);
    if (!cmSnap || !cmSnap.exists) {
      return NextResponse.json(
        { success: false, error: `Credit Memo '${rawCreditMemoId}' not found.` },
        { status: 404 }
      );
    }

    const existing = (cmSnap.data() || {}) as CustomerCreditMemo;
    const nowIso = new Date().toISOString();

    const lines: CustomerCreditMemoLine[] = Array.isArray(body?.lines)
      ? body.lines
      : Array.isArray(existing.lines)
        ? existing.lines
        : [];
    const hasNewLines = Array.isArray(body?.lines);

    const computedExGst = lines.reduce((sum, l) => sum + Number(l?.amountExGst || 0), 0);
    const computedGst = lines.reduce((sum, l) => sum + Number(l?.gstAmount || 0), 0);

    const amountExGst = round2(
      body?.amountExGst !== undefined
        ? body.amountExGst
        : hasNewLines
          ? computedExGst
          : existing.amountExGst
    );
    const gstAmount = round2(
      body?.gstAmount !== undefined
        ? body.gstAmount
        : hasNewLines
          ? computedGst
          : existing.gstAmount
    );
    const amountIncGst = round2(
      body?.amountIncGst !== undefined
        ? body.amountIncGst
        : hasNewLines || body?.amountExGst !== undefined || body?.gstAmount !== undefined
          ? amountExGst + gstAmount
          : existing.amountIncGst
    );

    const creditDate =
      body?.creditDate !== undefined
        ? String(body.creditDate).slice(0, 10)
        : existing.creditDate;
    const creditMonth =
      body?.creditMonth !== undefined
        ? String(body.creditMonth)
        : body?.creditDate !== undefined
          ? creditDate.slice(0, 7)
          : existing.creditMonth;

    const creditMemoNumber =
      body?.creditMemoNumber !== undefined
        ? String(body.creditMemoNumber).trim()
        : existing.creditMemoNumber;

    const memo = body?.memo !== undefined ? String(body.memo).trim() : existing.memo;
    const creditType: 'Full' | 'Partial' =
      body?.creditType === 'Full' || body?.creditType === 'Partial'
        ? body.creditType
        : existing.creditType;

    const updates: Partial<CustomerCreditMemo> = {
      creditMemoNumber,
      creditDate,
      creditMonth,
      ...(memo !== undefined ? { memo } : {}),
      amountExGst,
      gstAmount,
      amountIncGst,
      creditType,
      lines,
      ...(body?.fuelSurchargePercent !== undefined
        ? { fuelSurchargePercent: round2(body.fuelSurchargePercent) }
        : {}),
      ...(body?.fuelSurchargeSource !== undefined
        ? { fuelSurchargeSource: String(body.fuelSurchargeSource) }
        : {}),
      updatedAt: nowIso,
    };

    await cmSnap.ref.set(updates, { merge: true });

    const mergedCm: CustomerCreditMemo = { ...existing, ...updates, id: cmSnap.id };

    // Update linked invoice creditMemos summary & status if present
    const linkedInvoiceId = cleanDocRefId(
      existing.linkedInvoiceId || existing.invoiceDocumentNumber
    );
    let invoiceSyncResult: Record<string, any> | null = null;

    if (linkedInvoiceId) {
      const locatedInvoice = await locateCustomerInvoice({
        companyId: existing.linkedCompanyId,
        invoiceId: linkedInvoiceId,
      });

      if (locatedInvoice) {
        const invData = locatedInvoice.data;
        const existingSummaries: InvoiceCreditMemoSummary[] = Array.isArray(invData.creditMemos)
          ? [...invData.creditMemos]
          : [];

        const summaryEntry: InvoiceCreditMemoSummary = {
          creditMemoId: cmSnap.id,
          creditMemoInternalId: mergedCm.creditMemoInternalId,
          creditMemoNumber: mergedCm.creditMemoNumber,
          creditDate: mergedCm.creditDate,
          creditMonth: mergedCm.creditMonth,
          ...(mergedCm.memo ? { memo: mergedCm.memo } : {}),
          amountExGst: mergedCm.amountExGst,
          gstAmount: mergedCm.gstAmount,
          amountIncGst: mergedCm.amountIncGst,
          creditType: mergedCm.creditType,
          lines: mergedCm.lines,
        };

        const idx = existingSummaries.findIndex(
          (c) =>
            c.creditMemoId === cmSnap.id ||
            (mergedCm.creditMemoInternalId &&
              c.creditMemoInternalId === mergedCm.creditMemoInternalId)
        );
        if (idx >= 0) {
          existingSummaries[idx] = summaryEntry;
        } else {
          existingSummaries.push(summaryEntry);
        }

        const totalCreditIncGst = round2(
          existingSummaries.reduce((sum, c) => sum + Number(c?.amountIncGst || 0), 0)
        );
        const totalCreditExGst = round2(
          existingSummaries.reduce((sum, c) => sum + Number(c?.amountExGst || 0), 0)
        );
        const invoiceTotalIncGst = round2(
          invData.totalAmount ?? invData.total ?? invData.amount ?? 0
        );
        const amountPaidTotal = round2(invData.amountPaid ?? 0);

        const resolved = resolveInvoiceCreditAndPaymentStatus({
          invoiceTotalIncGst,
          amountPaidTotal,
          creditAmountTotalIncGst: totalCreditIncGst,
          isVoided: String(invData.status || '').toLowerCase() === 'voided',
        });

        await locatedInvoice.ref.set(
          {
            creditMemos: existingSummaries,
            creditTotal: totalCreditIncGst,
            creditMemoTotal: totalCreditIncGst,
            creditMemoTotalExGst: totalCreditExGst,
            netInvoiceTotalIncGst: resolved.netInvoiceTotalIncGst,
            amountDue: resolved.amountRemaining,
            status: resolved.status,
            accountingPaid: resolved.accountingPaid,
            updatedAt: nowIso,
          },
          { merge: true }
        );

        invoiceSyncResult = {
          creditTotal: totalCreditIncGst,
          amountDue: resolved.amountRemaining,
          status: resolved.status,
        };
      }
    }

    // Update linked GL Journal Entry
    const je = buildCreditMemoJournalEntry({
      creditMemoDocId: cmSnap.id,
      creditMemoNumber: mergedCm.creditMemoNumber,
      creditDate: mergedCm.creditDate,
      creditMonth: mergedCm.creditMonth,
      linkedInvoiceId: mergedCm.linkedInvoiceId,
      linkedBillId: mergedCm.linkedInvoiceId ? `BILL-${cleanDocRefId(mergedCm.linkedInvoiceId)}` : '',
      companyId: mergedCm.linkedCompanyId,
      customerId: mergedCm.customerInternalId,
      customerName: mergedCm.companyName,
      franchiseeId: mergedCm.franchiseeId,
      franchiseeName: mergedCm.franchiseeName,
      amountExGst: mergedCm.amountExGst,
      gstAmount: mergedCm.gstAmount,
      amountIncGst: mergedCm.amountIncGst,
      lines: mergedCm.lines,
    });
    await db.collection('gl_journal_entries').doc(je.id).set(je, { merge: true });

    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    return NextResponse.json({
      success: true,
      creditMemoId: cmSnap.id,
      creditMemo: mergedCm,
      ...(invoiceSyncResult ? { invoice: invoiceSyncResult } : {}),
    });
  } catch (err: any) {
    console.error('[UPDATE /api/credit-memos/update] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update credit memo' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleCreditMemoUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handleCreditMemoUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleCreditMemoUpdate(req);
}
