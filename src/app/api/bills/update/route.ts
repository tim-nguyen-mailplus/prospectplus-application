import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  cleanDocRefId,
  round2,
} from '@/lib/accounting-api-helper';
import { invalidateAccountingOverviewCache } from '@/lib/accounting-server';
import type { FranchiseeBill, FranchiseeBillLineItem, FranchiseeBillStatus } from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const VALID_BILL_STATUSES = new Set<FranchiseeBillStatus>([
  'Awaiting Customer Payment',
  'Partially Paid',
  'Paid',
  'Credited',
  'Voided',
]);

async function resolveBillDoc(rawBillId: string, rawInvoiceId: string) {
  const candidates = [
    rawBillId,
    rawInvoiceId ? `BILL-${rawInvoiceId}` : '',
    rawBillId && !rawBillId.startsWith('BILL-') ? `BILL-${rawBillId}` : '',
  ].filter(Boolean);

  for (const id of candidates) {
    const snap = await db.collection('franchisee_bills').doc(id).get();
    if (snap.exists) return snap;
  }

  if (rawBillId) {
    const q = await db
      .collection('franchisee_bills')
      .where('billDocumentNumber', '==', rawBillId)
      .limit(1)
      .get();
    if (!q.empty) return q.docs[0];
  }

  return null;
}

async function handleBillUpdate(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawBillId = String(body?.billId || body?.id || '').trim();
    const rawInvoiceId = cleanDocRefId(body?.linkedInvoiceId || body?.invoiceId);

    if (!rawBillId && !rawInvoiceId) {
      return NextResponse.json(
        { success: false, error: 'billId (or id / linkedInvoiceId) is required.' },
        { status: 400 }
      );
    }

    const billSnap = await resolveBillDoc(rawBillId, rawInvoiceId);
    if (!billSnap || !billSnap.exists) {
      return NextResponse.json(
        { success: false, error: `Bill '${rawBillId || `BILL-${rawInvoiceId}`}' not found.` },
        { status: 404 }
      );
    }

    const existing = (billSnap.data() || {}) as FranchiseeBill;
    const nowIso = new Date().toISOString();

    const lines: FranchiseeBillLineItem[] = Array.isArray(body?.lines)
      ? body.lines
      : Array.isArray(existing.lines)
        ? existing.lines
        : [];

    const hasNewLines = Array.isArray(body?.lines);
    const computedSubFromLines = lines.reduce(
      (sum, l) => sum + Number(l?.billLineTotalExGst || 0),
      0
    );
    const computedGstFromLines = lines.reduce(
      (sum, l) => sum + Number(l?.billLineGstAmount || 0),
      0
    );

    const billSubtotalExGst = round2(
      body?.billSubtotalExGst !== undefined
        ? body.billSubtotalExGst
        : hasNewLines
          ? computedSubFromLines
          : existing.billSubtotalExGst ?? 0
    );
    const billGstTotal = round2(
      body?.billGstTotal !== undefined
        ? body.billGstTotal
        : hasNewLines
          ? computedGstFromLines
          : existing.billGstTotal ?? 0
    );
    const billTotalIncGst = round2(
      body?.billTotalIncGst !== undefined
        ? body.billTotalIncGst
        : hasNewLines || body?.billSubtotalExGst !== undefined || body?.billGstTotal !== undefined
          ? billSubtotalExGst + billGstTotal
          : existing.billTotalIncGst ?? billSubtotalExGst + billGstTotal
    );

    const billCreditTotalExGst = round2(
      body?.billCreditTotalExGst ?? existing.billCreditTotalExGst ?? 0
    );
    const billCreditGstTotal = round2(
      body?.billCreditGstTotal ?? existing.billCreditGstTotal ?? 0
    );
    const billCreditTotalIncGst = round2(
      body?.billCreditTotalIncGst ?? existing.billCreditTotalIncGst ?? 0
    );

    const amountPaidExGst = round2(body?.amountPaidExGst ?? existing.amountPaidExGst ?? 0);
    const amountPaidIncGst = round2(body?.amountPaidIncGst ?? existing.amountPaidIncGst ?? 0);

    const netBillPayableExGst = round2(
      body?.netBillPayableExGst !== undefined
        ? body.netBillPayableExGst
        : Math.max(0, billSubtotalExGst - billCreditTotalExGst)
    );
    const netBillPayableIncGst = round2(
      body?.netBillPayableIncGst !== undefined
        ? body.netBillPayableIncGst
        : Math.max(0, billTotalIncGst - billCreditTotalIncGst)
    );
    const amountOutstandingIncGst = round2(
      body?.amountOutstandingIncGst !== undefined
        ? body.amountOutstandingIncGst
        : Math.max(0, netBillPayableIncGst - amountPaidIncGst)
    );

    let status: FranchiseeBillStatus = existing.status;
    if (body?.status !== undefined) {
      const requestedStatus = String(body.status).trim() as FranchiseeBillStatus;
      if (!VALID_BILL_STATUSES.has(requestedStatus)) {
        return NextResponse.json(
          { success: false, error: `Invalid bill status: '${body.status}'.` },
          { status: 400 }
        );
      }
      status = requestedStatus;
    }

    const billDate = body?.billDate !== undefined ? String(body.billDate).slice(0, 10) : existing.billDate;
    const billingMonth =
      body?.billingMonth !== undefined
        ? String(body.billingMonth)
        : body?.billDate !== undefined
          ? billDate.slice(0, 7)
          : existing.billingMonth;

    const updates: Partial<FranchiseeBill> = {
      ...(body?.billNumber !== undefined ? { billNumber: String(body.billNumber) } : {}),
      ...(body?.billDocumentNumber !== undefined
        ? { billDocumentNumber: String(body.billDocumentNumber) }
        : {}),
      ...(body?.lpoInvoiceId !== undefined ? { lpoInvoiceId: body.lpoInvoiceId } : {}),
      ...(body?.franchiseeId !== undefined ? { franchiseeId: String(body.franchiseeId) } : {}),
      ...(body?.franchiseeName !== undefined ? { franchiseeName: String(body.franchiseeName) } : {}),
      ...(body?.customerId !== undefined ? { customerId: String(body.customerId) } : {}),
      ...(body?.customerName !== undefined ? { customerName: String(body.customerName) } : {}),
      ...(body?.linkedCompanyId !== undefined ? { linkedCompanyId: String(body.linkedCompanyId) } : {}),
      ...(body?.dueDate !== undefined ? { dueDate: body.dueDate } : {}),
      ...(body?.periodStartDate !== undefined ? { periodStartDate: String(body.periodStartDate) } : {}),
      ...(body?.periodEndDate !== undefined ? { periodEndDate: String(body.periodEndDate) } : {}),
      ...(body?.customerInvoiceStatus !== undefined
        ? { customerInvoiceStatus: body.customerInvoiceStatus }
        : {}),
      ...(body?.paidAt !== undefined ? { paidAt: body.paidAt } : {}),
      ...(body?.paymentDate !== undefined ? { paymentDate: body.paymentDate } : {}),
      ...(body?.paymentReference !== undefined ? { paymentReference: body.paymentReference } : {}),
      ...(body?.paymentNotes !== undefined ? { paymentNotes: body.paymentNotes } : {}),
      ...(body?.bankTransferStatus !== undefined
        ? { bankTransferStatus: body.bankTransferStatus }
        : {}),
      ...(body?.bankTransferDate !== undefined ? { bankTransferDate: body.bankTransferDate } : {}),
      ...(body?.bankTransferReference !== undefined
        ? { bankTransferReference: body.bankTransferReference }
        : {}),
      ...(body?.bankTransferredAmountIncGst !== undefined
        ? { bankTransferredAmountIncGst: round2(body.bankTransferredAmountIncGst) }
        : {}),
      billDate,
      billingMonth,
      lines,
      billSubtotalExGst,
      billGstTotal,
      billTotalIncGst,
      billCreditTotalExGst,
      billCreditGstTotal,
      billCreditTotalIncGst,
      amountPaidExGst,
      amountPaidIncGst,
      netBillPayableExGst,
      netBillPayableIncGst,
      amountOutstandingIncGst,
      status,
      updatedAt: nowIso,
    };

    await billSnap.ref.set(updates, { merge: true });
    invalidateAccountingOverviewCache();

    const updatedSnap = await billSnap.ref.get();
    return NextResponse.json({
      success: true,
      billId: billSnap.id,
      bill: { id: billSnap.id, ...updatedSnap.data() },
    });
  } catch (err: any) {
    console.error('[UPDATE /api/bills/update] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update bill' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleBillUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handleBillUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleBillUpdate(req);
}
