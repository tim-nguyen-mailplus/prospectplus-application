import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  cleanDocRefId,
  getTodaySydneyIso,
  round2,
  syncBillCreditCascade,
} from '@/lib/accounting-api-helper';
import { invalidateAccountingOverviewCache } from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';
import type { FranchiseeBillCredit, FranchiseeBillCreditLine } from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * POST /api/bill-credits/create
 * Creates a FranchiseeBillCredit document in `franchisee_bill_credits`,
 * updates the linked `franchisee_bills` document, and posts the GL journal entry.
 */
export async function POST(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawLinkedBillId = String(body?.linkedBillId || body?.billId || '').trim();
    const rawLinkedInvoiceId = cleanDocRefId(body?.linkedInvoiceId || body?.invoiceId);
    const resolvedBillId =
      rawLinkedBillId || (rawLinkedInvoiceId ? `BILL-${rawLinkedInvoiceId}` : '');

    if (!resolvedBillId) {
      return NextResponse.json(
        { success: false, error: 'linkedBillId (or billId / invoiceId) is required.' },
        { status: 400 }
      );
    }

    const billSnap = await db.collection('franchisee_bills').doc(resolvedBillId).get();
    const billData = billSnap.exists ? billSnap.data() || {} : {};

    const rawBcInternalId = String(
      body?.billCreditInternalId || body?.internalId || ''
    ).trim();
    const rawBcId = String(body?.billCreditId || body?.id || '').trim();
    const bcId =
      rawBcId ||
      (rawBcInternalId
        ? `BC-${rawBcInternalId}-${resolvedBillId}`
        : `BC-${resolvedBillId}-${Date.now()}`);

    const bcRef = db.collection('franchisee_bill_credits').doc(bcId);
    const existingSnap = await bcRef.get();
    const upsert = Boolean(body?.upsert);

    if (existingSnap.exists && !upsert) {
      return NextResponse.json(
        {
          success: false,
          error: `Bill Credit '${bcId}' already exists. Use /api/bill-credits/update or pass upsert: true.`,
        },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const creditDate = String(body?.creditDate || getTodaySydneyIso()).slice(0, 10);
    const creditMonth = String(body?.creditMonth || creditDate.slice(0, 7));
    const billCreditNumber = String(body?.billCreditNumber || bcId).trim();

    const lines: FranchiseeBillCreditLine[] = Array.isArray(body?.lines) ? body.lines : [];
    const computedExGst = lines.reduce(
      (sum, l) => sum + Number(l?.billLineCreditExGst || 0),
      0
    );
    const computedGst = lines.reduce((sum, l) => sum + Number(l?.gstAmount || 0), 0);

    const amountExGst = round2(
      body?.amountExGst !== undefined ? body.amountExGst : computedExGst
    );
    const gstAmount = round2(
      body?.gstAmount !== undefined ? body.gstAmount : computedGst
    );
    const amountIncGst = round2(
      body?.amountIncGst !== undefined ? body.amountIncGst : amountExGst + gstAmount
    );

    if (amountIncGst <= 0 && lines.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Bill credit amount or lines are required.' },
        { status: 400 }
      );
    }

    const existingData = existingSnap.exists ? (existingSnap.data() as Partial<FranchiseeBillCredit>) : {};

    const bcPayload: FranchiseeBillCredit = {
      id: bcId,
      internalId: rawBcInternalId || bcId,
      billCreditInternalId: rawBcInternalId || bcId,
      billCreditNumber,
      creditDate,
      creditMonth,
      linkedBillId: resolvedBillId,
      linkedBillPath: billSnap.exists ? billSnap.ref.path : `franchisee_bills/${resolvedBillId}`,
      invoiceInternalId: String(
        body?.invoiceInternalId || billData.linkedInvoiceId || rawLinkedInvoiceId || ''
      ),
      invoiceDocumentNumber: String(
        body?.invoiceDocumentNumber ||
          billData.linkedInvoiceDocumentId ||
          billData.linkedInvoiceId ||
          rawLinkedInvoiceId ||
          ''
      ),
      linkedCreditMemoInternalId: String(body?.linkedCreditMemoInternalId || ''),
      linkedCreditMemoNumber: String(body?.linkedCreditMemoNumber || ''),
      linkedCreditMemoDocId: body?.linkedCreditMemoDocId ?? null,
      linkedCreditMemoPath: body?.linkedCreditMemoPath ?? null,
      franchiseeId: String(body?.franchiseeId || billData.franchiseeId || ''),
      franchiseeName: String(body?.franchiseeName || billData.franchiseeName || ''),
      ...(body?.linkedFranchiseeInternalId
        ? { linkedFranchiseeInternalId: String(body.linkedFranchiseeInternalId) }
        : {}),
      amountExGst,
      gstAmount,
      amountIncGst,
      creditType:
        body?.creditType === 'Full' || body?.creditType === 'Partial'
          ? body.creditType
          : billSnap.exists && amountIncGst >= Number(billData.billTotalIncGst || 0) - 0.01
            ? 'Full'
            : 'Partial',
      lines,
      linkedJournalEntryId: `JE-${bcId}`,
      source: body?.source || 'prospectplus_app',
      importedBy: existingData.importedBy || auth.email || auth.uid || 'api',
      createdAt: existingData.createdAt || nowIso,
      updatedAt: nowIso,
    };

    await bcRef.set(bcPayload, { merge: upsert });

    const { billSyncResult, journalEntryId } = await syncBillCreditCascade({
      billCredit: bcPayload,
      billSnap: billSnap.exists ? billSnap : null,
    });

    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    return NextResponse.json(
      {
        success: true,
        billCreditId: bcId,
        created: !existingSnap.exists,
        billCredit: bcPayload,
        journalEntryId,
        ...(billSyncResult ? { bill: billSyncResult } : {}),
      },
      { status: existingSnap.exists ? 200 : 201 }
    );
  } catch (err: any) {
    console.error('[POST /api/bill-credits/create] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to create bill credit' },
      { status: 500 }
    );
  }
}
