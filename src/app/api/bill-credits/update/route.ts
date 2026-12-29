import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  authorizeAccountingApiRequest,
  round2,
  syncBillCreditCascade,
} from '@/lib/accounting-api-helper';
import { invalidateAccountingOverviewCache } from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';
import type { FranchiseeBillCredit, FranchiseeBillCreditLine } from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

async function resolveBillCreditDoc(rawId: string) {
  const candidates = [
    rawId,
    rawId && !rawId.startsWith('BC-') ? `BC-${rawId}` : '',
  ].filter(Boolean);

  for (const id of candidates) {
    const snap = await db.collection('franchisee_bill_credits').doc(id).get();
    if (snap.exists) return snap;
  }

  if (rawId) {
    for (const field of ['billCreditNumber', 'billCreditInternalId', 'internalId']) {
      const q = await db
        .collection('franchisee_bill_credits')
        .where(field, '==', rawId)
        .limit(1)
        .get();
      if (!q.empty) return q.docs[0];
    }
  }

  return null;
}

async function handleBillCreditUpdate(req: NextRequest) {
  const auth = await authorizeAccountingApiRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rawBcId = String(
      body?.billCreditId || body?.id || body?.billCreditNumber || ''
    ).trim();

    if (!rawBcId) {
      return NextResponse.json(
        { success: false, error: 'billCreditId (or id / billCreditNumber) is required.' },
        { status: 400 }
      );
    }

    const bcSnap = await resolveBillCreditDoc(rawBcId);
    if (!bcSnap || !bcSnap.exists) {
      return NextResponse.json(
        { success: false, error: `Bill Credit '${rawBcId}' not found.` },
        { status: 404 }
      );
    }

    const existing = (bcSnap.data() || {}) as FranchiseeBillCredit;
    const nowIso = new Date().toISOString();

    const lines: FranchiseeBillCreditLine[] = Array.isArray(body?.lines)
      ? body.lines
      : Array.isArray(existing.lines)
        ? existing.lines
        : [];
    const hasNewLines = Array.isArray(body?.lines);

    const computedExGst = lines.reduce(
      (sum, l) => sum + Number(l?.billLineCreditExGst || 0),
      0
    );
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

    const billCreditNumber =
      body?.billCreditNumber !== undefined
        ? String(body.billCreditNumber).trim()
        : existing.billCreditNumber;

    const creditType: 'Full' | 'Partial' =
      body?.creditType === 'Full' || body?.creditType === 'Partial'
        ? body.creditType
        : existing.creditType;

    const updates: Partial<FranchiseeBillCredit> = {
      billCreditNumber,
      creditDate,
      creditMonth,
      amountExGst,
      gstAmount,
      amountIncGst,
      creditType,
      lines,
      ...(body?.franchiseeId !== undefined ? { franchiseeId: String(body.franchiseeId) } : {}),
      ...(body?.franchiseeName !== undefined ? { franchiseeName: String(body.franchiseeName) } : {}),
      ...(body?.linkedCreditMemoInternalId !== undefined
        ? { linkedCreditMemoInternalId: String(body.linkedCreditMemoInternalId) }
        : {}),
      ...(body?.linkedCreditMemoNumber !== undefined
        ? { linkedCreditMemoNumber: String(body.linkedCreditMemoNumber) }
        : {}),
      updatedAt: nowIso,
    };

    await bcSnap.ref.set(updates, { merge: true });

    const mergedBc: FranchiseeBillCredit = { ...existing, ...updates, id: bcSnap.id };
    const billSnap = mergedBc.linkedBillId
      ? await db.collection('franchisee_bills').doc(mergedBc.linkedBillId).get()
      : null;

    const { billSyncResult, journalEntryId } = await syncBillCreditCascade({
      billCredit: mergedBc,
      billSnap: billSnap && billSnap.exists ? billSnap : null,
    });

    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    return NextResponse.json({
      success: true,
      billCreditId: bcSnap.id,
      billCredit: mergedBc,
      journalEntryId,
      ...(billSyncResult ? { bill: billSyncResult } : {}),
    });
  } catch (err: any) {
    console.error('[UPDATE /api/bill-credits/update] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update bill credit' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleBillCreditUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handleBillCreditUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleBillCreditUpdate(req);
}
