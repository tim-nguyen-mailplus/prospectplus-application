import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  cleanDocRefId,
  getTodaySydneyIso,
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

/**
 * POST /api/bills/create
 * Creates a FranchiseeBill document in `franchisee_bills`.
 */
export async function POST(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawLinkedInvoiceId = cleanDocRefId(body?.linkedInvoiceId || body?.invoiceId);
    const rawBillId = String(body?.billId || body?.id || '').trim();
    const billId =
      rawBillId || (rawLinkedInvoiceId ? `BILL-${rawLinkedInvoiceId}` : `BILL-${Date.now()}`);

    const franchiseeId = String(body?.franchiseeId || '').trim();
    const franchiseeName = String(body?.franchiseeName || '').trim();
    const customerId = String(body?.customerId || body?.linkedCompanyId || '').trim();
    const customerName = String(body?.customerName || body?.companyName || '').trim();
    const linkedCompanyId = String(body?.linkedCompanyId || customerId || '').trim();

    if (!franchiseeId && !rawLinkedInvoiceId) {
      return NextResponse.json(
        {
          success: false,
          error: 'At least one of linkedInvoiceId or franchiseeId is required.',
        },
        { status: 400 }
      );
    }

    const billRef = db.collection('franchisee_bills').doc(billId);
    const existingSnap = await billRef.get();
    const upsert = Boolean(body?.upsert);

    if (existingSnap.exists && !upsert) {
      return NextResponse.json(
        {
          success: false,
          error: `Bill '${billId}' already exists. Use /api/bills/update or pass upsert: true.`,
        },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const billDate = String(body?.billDate || body?.invoiceDate || getTodaySydneyIso()).slice(0, 10);
    const billingMonth = String(body?.billingMonth || billDate.slice(0, 7));

    const lines: FranchiseeBillLineItem[] = Array.isArray(body?.lines) ? body.lines : [];

    const computedSubFromLines = lines.reduce(
      (sum, l) => sum + Number(l?.billLineTotalExGst || 0),
      0
    );
    const computedGstFromLines = lines.reduce(
      (sum, l) => sum + Number(l?.billLineGstAmount || 0),
      0
    );

    const billSubtotalExGst = round2(
      body?.billSubtotalExGst !== undefined ? body.billSubtotalExGst : computedSubFromLines
    );
    const billGstTotal = round2(
      body?.billGstTotal !== undefined ? body.billGstTotal : computedGstFromLines
    );
    const billTotalIncGst = round2(
      body?.billTotalIncGst !== undefined
        ? body.billTotalIncGst
        : billSubtotalExGst + billGstTotal
    );

    const amountPaidExGst = round2(body?.amountPaidExGst ?? 0);
    const amountPaidIncGst = round2(body?.amountPaidIncGst ?? 0);
    const billCreditTotalExGst = round2(body?.billCreditTotalExGst ?? 0);
    const billCreditGstTotal = round2(body?.billCreditGstTotal ?? 0);
    const billCreditTotalIncGst = round2(body?.billCreditTotalIncGst ?? 0);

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

    const requestedStatus = String(body?.status || '').trim() as FranchiseeBillStatus;
    const status: FranchiseeBillStatus = VALID_BILL_STATUSES.has(requestedStatus)
      ? requestedStatus
      : amountOutstandingIncGst <= 0.01 && billTotalIncGst > 0
        ? 'Paid'
        : amountPaidIncGst > 0.01
          ? 'Partially Paid'
          : 'Awaiting Customer Payment';

    const customerInvoiceSubtotalExGst = round2(body?.customerInvoiceSubtotalExGst ?? 0);
    const customerInvoiceGstTotal = round2(body?.customerInvoiceGstTotal ?? 0);
    const customerInvoiceTotalIncGst = round2(
      body?.customerInvoiceTotalIncGst ??
        customerInvoiceSubtotalExGst + customerInvoiceGstTotal
    );
    const franchisorRetainedExGst = round2(
      body?.franchisorRetainedExGst !== undefined
        ? body.franchisorRetainedExGst
        : customerInvoiceSubtotalExGst - billSubtotalExGst
    );
    const franchisorEffectiveMarginPercent =
      customerInvoiceSubtotalExGst > 0
        ? round2((franchisorRetainedExGst / customerInvoiceSubtotalExGst) * 100)
        : 0;

    const existingData = existingSnap.exists ? (existingSnap.data() as Partial<FranchiseeBill>) : {};

    const billPayload: FranchiseeBill = {
      id: billId,
      billNumber: String(body?.billNumber || billId),
      ...(body?.billDocumentNumber ? { billDocumentNumber: String(body.billDocumentNumber) } : {}),
      ...(body?.lpoInvoiceId !== undefined ? { lpoInvoiceId: body.lpoInvoiceId } : {}),
      linkedInvoiceId: rawLinkedInvoiceId || String(body?.linkedInvoiceId || ''),
      ...(body?.linkedInvoiceDocumentId
        ? { linkedInvoiceDocumentId: String(body.linkedInvoiceDocumentId) }
        : {}),
      linkedCompanyId,
      customerId,
      customerName,
      franchiseeId,
      franchiseeName,
      franchiseeDefaultCommissionRate: Number(body?.franchiseeDefaultCommissionRate ?? 0.7),
      ...(body?.commissionRatePercent !== undefined
        ? { commissionRatePercent: Number(body.commissionRatePercent) }
        : {}),
      invoiceDate: String(body?.invoiceDate || billDate),
      billingMonth,
      billDate,
      dueDate: body?.dueDate ?? null,
      periodStartDate: String(body?.periodStartDate || billDate),
      periodEndDate: String(body?.periodEndDate || billDate),
      customerInvoiceSubtotalExGst,
      customerInvoiceGstTotal,
      customerInvoiceTotalIncGst,
      billSubtotalExGst,
      billGstTotal,
      billTotalIncGst,
      franchisorRetainedExGst,
      franchisorEffectiveMarginPercent,
      status,
      customerInvoiceStatus: body?.customerInvoiceStatus || 'Open',
      amountPaidExGst,
      amountPaidIncGst,
      amountOutstandingIncGst,
      paidAt: body?.paidAt ?? null,
      paymentDate: body?.paymentDate ?? null,
      paymentReference: body?.paymentReference ?? null,
      paymentNotes: body?.paymentNotes ?? null,
      ...(Array.isArray(body?.billCredits) ? { billCredits: body.billCredits } : {}),
      billCreditTotalExGst,
      billCreditGstTotal,
      billCreditTotalIncGst,
      netBillPayableExGst,
      netBillPayableIncGst,
      arAccountCode: String(body?.arAccountCode || '1200'),
      apAccountCode: String(body?.apAccountCode || '2100'),
      lines,
      source: body?.source || 'prospectplus_app',
      createdFromApp: body?.createdFromApp ?? true,
      billSchemaVersion: 2,
      createdAt: existingData?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    await billRef.set(billPayload, { merge: upsert });
    invalidateAccountingOverviewCache();

    return NextResponse.json(
      {
        success: true,
        billId,
        created: !existingSnap.exists,
        bill: billPayload,
      },
      { status: existingSnap.exists ? 200 : 201 }
    );
  } catch (err: any) {
    console.error('[POST /api/bills/create] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to create bill' },
      { status: 500 }
    );
  }
}
