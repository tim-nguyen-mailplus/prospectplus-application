import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  buildBillCreditJournalEntry,
  invalidateAccountingOverviewCache,
} from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';
import type {
  FranchiseeBillCredit,
  FranchiseeBillCreditSummary,
} from '@/lib/accounting-types';
import { cleanInvoiceDocNumber } from '@/lib/credit-memo-import-utils';
import { buildFullDocRevertOp, buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';
import { BillCreditImportGroup } from '@/lib/bill-credit-import-utils';
import { resolveBillOwnershipAttribution } from '@/lib/invoice-visibility';
import { loadFranchiseeOwnershipRecords } from '@/lib/invoice-visibility-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES = new Set([
  'admin',
  'owner',
  'finance',
  'debt management',
  'debt_management',
  'finance_manager',
  'manager',
]);

async function isAuthorizedRequest(req: NextRequest): Promise<{
  authorized: boolean;
  uid?: string;
  email?: string;
}> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { authorized: false };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { authorized: false };

  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = decoded.uid;
    if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) {
      return { authorized: false };
    }
    if (SUPER_ADMIN_UIDS.includes(uid)) {
      return { authorized: true, uid, email: decoded.email };
    }
    const userDoc = await adminApp.firestore().collection('users').doc(uid).get();
    const role = String(userDoc.data()?.role || '').toLowerCase();
    if (ALLOWED_ROLES.has(role)) {
      return { authorized: true, uid, email: decoded.email };
    }
    return { authorized: false };
  } catch {
    return { authorized: false };
  }
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

interface BillEntry {
  billId: string;
  ref: FirebaseFirestore.DocumentReference;
  data: Record<string, any>;
}

async function resolveBillsMap(
  db: FirebaseFirestore.Firestore,
  groups: BillCreditImportGroup[]
): Promise<{
  byCleanInvoiceId: Map<string, BillEntry>;
  byInvoiceInternalId: Map<string, BillEntry>;
}> {
  const byCleanInvoiceId = new Map<string, BillEntry>();
  const byInvoiceInternalId = new Map<string, BillEntry>();

  const cleanIds = Array.from(
    new Set(groups.map((g) => g.cleanInvoiceId).filter(Boolean))
  );
  const internalIds = Array.from(
    new Set(groups.map((g) => g.invoiceInternalId).filter(Boolean))
  );

  // Fast direct lookups on deterministic BILL-{cleanInvoiceId}
  const billRefs = cleanIds.map((id) =>
    db.collection('franchisee_bills').doc(`BILL-${id}`)
  );
  if (billRefs.length > 0) {
    const docs = await db.getAll(...billRefs);
    docs.forEach((doc) => {
      if (!doc.exists) return;
      const d = doc.data() || {};
      const entry: BillEntry = { billId: doc.id, ref: doc.ref, data: d };
      const clean = cleanInvoiceDocNumber(d.linkedInvoiceId || doc.id.replace(/^BILL-/, ''));
      if (clean) byCleanInvoiceId.set(clean, entry);
      if (d.linkedInvoiceId) byCleanInvoiceId.set(String(d.linkedInvoiceId), entry);
    });
  }

  // Fallback query by linkedInvoiceId / invoiceInternalId in chunks of 30
  const chunk = <T,>(arr: T[], size: number) =>
    Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
      arr.slice(i * size, i * size + size)
    );

  for (const ids of chunk([...cleanIds, ...internalIds], 30)) {
    const snap = await db
      .collection('franchisee_bills')
      .where('linkedInvoiceId', 'in', ids)
      .get()
      .catch(() => null);
    if (snap) {
      snap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const entry: BillEntry = { billId: doc.id, ref: doc.ref, data: d };
        if (d.linkedInvoiceId) {
          byCleanInvoiceId.set(String(d.linkedInvoiceId), entry);
          byInvoiceInternalId.set(String(d.linkedInvoiceId), entry);
        }
      });
    }
  }

  return { byCleanInvoiceId, byInvoiceInternalId };
}

async function resolveCreditMemoMap(
  db: FirebaseFirestore.Firestore,
  groups: BillCreditImportGroup[]
): Promise<Map<string, { docId: string; path: string; data: Record<string, any> }>> {
  const map = new Map<
    string,
    { docId: string; path: string; data: Record<string, any> }
  >();
  const cmInternalIds = Array.from(
    new Set(groups.map((g) => g.linkedCreditMemoInternalId).filter(Boolean))
  );
  for (let i = 0; i < cmInternalIds.length; i += 30) {
    const slice = cmInternalIds.slice(i, i + 30);
    const snap = await db
      .collection('customer_credit_memos')
      .where('creditMemoInternalId', 'in', slice)
      .get()
      .catch(() => null);
    if (snap) {
      snap.docs.forEach((doc) => {
        const d = doc.data() || {};
        const key = `${d.creditMemoInternalId}::${d.invoiceInternalId || ''}`;
        map.set(key, { docId: doc.id, path: doc.ref.path, data: d });
        if (!map.has(String(d.creditMemoInternalId))) {
          map.set(String(d.creditMemoInternalId), {
            docId: doc.id,
            path: doc.ref.path,
            data: d,
          });
        }
      });
    }
  }
  return map;
}

export async function POST(req: NextRequest) {
  const auth = await isAuthorizedRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const groups: BillCreditImportGroup[] = Array.isArray(body?.groups)
      ? body.groups
      : [];
    const dryRun = Boolean(body?.dryRun);

    if (groups.length === 0) {
      return NextResponse.json(
        { error: 'No bill credit groups provided.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();
    const [{ byCleanInvoiceId, byInvoiceInternalId }, cmMap] = await Promise.all([
      resolveBillsMap(db, groups),
      resolveCreditMemoMap(db, groups),
    ]);

    const previewRows: any[] = [];
    const unmatchedRows: any[] = [];
    const matchedGroups: Array<{
      group: BillCreditImportGroup;
      bill: BillEntry;
      matchedBy: string;
      linkedCm: { docId: string; path: string; data: Record<string, any> } | null;
      resolvedDate: string;
    }> = [];

    const todayIso = new Date().toISOString().slice(0, 10);

    for (const g of groups) {
      let bill: BillEntry | undefined;
      let matchedBy = '';

      if (g.cleanInvoiceId && byCleanInvoiceId.has(g.cleanInvoiceId)) {
        bill = byCleanInvoiceId.get(g.cleanInvoiceId);
        matchedBy = 'Invoice Document ID (BILL-)';
      } else if (
        g.invoiceInternalId &&
        byInvoiceInternalId.has(g.invoiceInternalId)
      ) {
        bill = byInvoiceInternalId.get(g.invoiceInternalId);
        matchedBy = 'Invoice Internal ID';
      }

      if (!bill) {
        unmatchedRows.push({
          billCreditInternalId: g.billCreditInternalId,
          billCreditNumber: g.billCreditNumber,
          invoiceInternalId: g.invoiceInternalId,
          invoiceDocumentNumber: g.invoiceDocumentNumber,
          linkedCreditMemoNumber: g.linkedCreditMemoNumber,
          linkedFranchiseeInternalId: g.linkedFranchiseeInternalId || '',
          amountIncGst: g.amountIncGst,
          reason: 'No matching Franchisee Bill found in franchisee_bills',
        });
        continue;
      }

      const linkedCm =
        cmMap.get(`${g.linkedCreditMemoInternalId}::${g.invoiceInternalId}`) ||
        cmMap.get(g.linkedCreditMemoInternalId) ||
        null;

      const resolvedDate =
        g.creditDate ||
        String(linkedCm?.data?.creditDate || '') ||
        String(bill.data.billDate || '') ||
        todayIso;

      matchedGroups.push({
        group: g,
        bill,
        matchedBy,
        linkedCm,
        resolvedDate,
      });

      const billTotalIncGst = round2(Number(bill.data.billTotalIncGst || 0));
      const existingCredits: FranchiseeBillCreditSummary[] = Array.isArray(
        bill.data.billCredits
      )
        ? bill.data.billCredits
        : [];
      const existingCreditTotal = round2(
        Number(bill.data.billCreditTotalIncGst || 0)
      );
      const alreadyHas = existingCredits.some(
        (c) => c.billCreditId === g.deterministicId
      );
      const projectedCreditIncGst = alreadyHas
        ? existingCreditTotal
        : round2(existingCreditTotal + g.amountIncGst);
      const netPayableIncGst = round2(
        Math.max(0, billTotalIncGst - projectedCreditIncGst)
      );

      const alreadyTransferredAmt =
        bill.data.bankTransferStatus === 'Transferred'
          ? round2(
              Number(bill.data.bankTransferredAmountIncGst || billTotalIncGst)
            )
          : 0;
      const clawbackIncGst =
        alreadyTransferredAmt > netPayableIncGst + 0.01
          ? round2(alreadyTransferredAmt - netPayableIncGst)
          : 0;

      const creditType: 'Full' | 'Partial' =
        billTotalIncGst > 0 && g.amountIncGst >= billTotalIncGst - 0.01
          ? 'Full'
          : 'Partial';

      previewRows.push({
        billCreditId: g.deterministicId,
        billCreditNumber: g.billCreditNumber,
        creditDate: resolvedDate,
        billId: bill.billId,
        invoiceDocumentNumber: g.invoiceDocumentNumber,
        linkedCreditMemoNumber: g.linkedCreditMemoNumber,
        linkedCreditMemoDocId: linkedCm?.docId || null,
        linkedFranchiseeInternalId: g.linkedFranchiseeInternalId || '',
        franchiseeId: g.linkedFranchiseeInternalId || bill.data.franchiseeId || '',
        franchiseeName: bill.data.franchiseeName || '',
        customerName: bill.data.customerName || '',
        matchedBy,
        lineCount: g.lines.length,
        amountExGst: g.amountExGst,
        gstAmount: g.gstAmount,
        amountIncGst: g.amountIncGst,
        billTotalIncGst,
        netPayableIncGst,
        creditType,
        clawbackIncGst,
      });
    }

    if (dryRun) {
      return NextResponse.json({
        success: true,
        dryRun: true,
        summary: {
          totalBillCredits: groups.length,
          matchedCount: matchedGroups.length,
          unmatchedCount: unmatchedRows.length,
          fullCreditsCount: previewRows.filter((r) => r.creditType === 'Full')
            .length,
          partialCreditsCount: previewRows.filter(
            (r) => r.creditType === 'Partial'
          ).length,
          clawbackAlertsCount: previewRows.filter((r) => r.clawbackIncGst > 0)
            .length,
          totalClawbackIncGst: round2(
            previewRows.reduce((s, r) => s + r.clawbackIncGst, 0)
          ),
          totalCreditedIncGst: round2(
            previewRows.reduce((s, r) => s + r.amountIncGst, 0)
          ),
        },
        previewRows,
        unmatchedRows,
      });
    }

    const now = new Date().toISOString();
    const franOwnership = await loadFranchiseeOwnershipRecords(db);
    let importedCount = 0;
    let billsMarkedCreditedCount = 0;
    let billsPartialCreditCount = 0;
    let clawbackAlertsCount = 0;
    let glPostedCount = 0;

    const byBillId = new Map<
      string,
      Array<(typeof matchedGroups)[number]>
    >();
    for (const item of matchedGroups) {
      const list = byBillId.get(item.bill.billId) || [];
      list.push(item);
      byBillId.set(item.bill.billId, list);
    }

    // Phase A: Clear existing line items (`lines`, `lineItems`, `items`) on any existing bill credits
    const bcRefsToCheck = matchedGroups.map((m) =>
      db.collection('franchisee_bill_credits').doc(m.group.deterministicId)
    );
    const existingBcRefs: FirebaseFirestore.DocumentReference[] = [];
    const existingBcDataById = new Map<string, Record<string, any>>();
    for (let i = 0; i < bcRefsToCheck.length; i += 100) {
      const snaps = await db.getAll(...bcRefsToCheck.slice(i, i + 100));
      for (const snap of snaps) {
        if (snap.exists) {
          existingBcRefs.push(snap.ref);
          existingBcDataById.set(snap.id, snap.data() || {});
        }
      }
    }
    const operations: GenericRevertOperation[] = [];
    let createdBcCount = 0;
    let updatedBcCount = 0;
    for (let i = 0; i < existingBcRefs.length; i += 400) {
      const clearBatch = db.batch();
      for (const ref of existingBcRefs.slice(i, i + 400)) {
        clearBatch.update(ref, {
          lines: FieldValue.delete(),
          lineItems: FieldValue.delete(),
          items: FieldValue.delete(),
          updatedAt: now,
        });
      }
      await clearBatch.commit();
    }

    // Phase B: Reimport bill credits with fresh line items & updated totals
    const batch = db.batch();

    for (const items of byBillId.values()) {
      const bill = items[0].bill;
      const bData = bill.data;
      const billTotalExGst = round2(Number(bData.billSubtotalExGst || 0));
      const billTotalIncGst = round2(Number(bData.billTotalIncGst || 0));

      const existingList: FranchiseeBillCreditSummary[] = Array.isArray(
        bData.billCredits
      )
        ? [...bData.billCredits]
        : [];
      const bcMap = new Map<string, FranchiseeBillCreditSummary>();
      for (const c of existingList) {
        if (c?.billCreditId) bcMap.set(c.billCreditId, c);
      }

      for (const { group, linkedCm, resolvedDate } of items) {
        const creditMonth = resolvedDate.slice(0, 7);
        const creditType: 'Full' | 'Partial' =
          billTotalIncGst > 0 && group.amountIncGst >= billTotalIncGst - 0.01
            ? 'Full'
            : 'Partial';

        const bcAttr = resolveBillOwnershipAttribution({
          franchisees: franOwnership,
          billFranchiseeName: String(bData.franchiseeName || ''),
          billFranchiseeId: String(
            group.linkedFranchiseeInternalId || bData.franchiseeId || ''
          ),
          invoiceOrBillDate: resolvedDate || bData.invoiceDate || bData.billDate,
        });
        const resolvedOwnerUserId = bData.ownerUserId || bcAttr.ownerUserId;
        const resolvedFranchiseeId =
          group.linkedFranchiseeInternalId ||
          bcAttr.franchiseeId ||
          String(bData.franchiseeId || '');
        const resolvedFranchiseeName =
          bcAttr.franchiseeName || String(bData.franchiseeName || '');

        const bcDoc: FranchiseeBillCredit & { ownerUserId?: string } = {
          id: group.deterministicId,
          internalId: group.internalId,
          billCreditInternalId: group.billCreditInternalId,
          billCreditNumber: group.billCreditNumber,
          creditDate: resolvedDate,
          creditMonth,
          linkedBillId: bill.billId,
          linkedBillPath: bill.ref.path,
          invoiceInternalId: group.invoiceInternalId,
          invoiceDocumentNumber:
            group.invoiceDocumentNumber ||
            String(bData.linkedInvoiceDocumentId || ''),
          linkedCreditMemoInternalId: group.linkedCreditMemoInternalId,
          linkedCreditMemoNumber: group.linkedCreditMemoNumber,
          linkedCreditMemoDocId: linkedCm?.docId || null,
          linkedCreditMemoPath: linkedCm?.path || null,
          franchiseeId: resolvedFranchiseeId,
          franchiseeName: resolvedFranchiseeName,
          ...(group.linkedFranchiseeInternalId
            ? { linkedFranchiseeInternalId: group.linkedFranchiseeInternalId }
            : {}),
          ...(resolvedOwnerUserId ? { ownerUserId: String(resolvedOwnerUserId) } : {}),
          amountExGst: group.amountExGst,
          gstAmount: group.gstAmount,
          amountIncGst: group.amountIncGst,
          creditType,
          lines: group.lines,
          ...(group.amountIncGst > 0
            ? { linkedJournalEntryId: `JE-${group.deterministicId}` }
            : {}),
          source: 'csv_bill_credit_import',
          importedBy: auth.email || auth.uid || 'admin',
          createdAt: now,
          updatedAt: now,
        };

        const bcRef = db.collection('franchisee_bill_credits').doc(group.deterministicId);
        const priorBc = existingBcDataById.get(group.deterministicId);
        if (priorBc) updatedBcCount++;
        else createdBcCount++;
        operations.push(buildFullDocRevertOp(bcRef.path, priorBc));
        batch.set(bcRef, bcDoc, { merge: true });
        importedCount++;

        if (linkedCm) {
          const cmRef = db.collection('customer_credit_memos').doc(linkedCm.docId);
          operations.push(
            buildMergeRevertOp(cmRef.path, linkedCm.data || {}, ['linkedBillCreditIds', 'updatedAt'])
          );
          batch.set(
            cmRef,
            {
              linkedBillCreditIds: FieldValue.arrayUnion(group.deterministicId),
              updatedAt: now,
            },
            { merge: true }
          );
        }

        bcMap.set(group.deterministicId, {
          billCreditId: group.deterministicId,
          billCreditInternalId: group.billCreditInternalId,
          billCreditNumber: group.billCreditNumber,
          creditDate: resolvedDate,
          creditMonth,
          linkedCreditMemoInternalId: group.linkedCreditMemoInternalId,
          linkedCreditMemoNumber: group.linkedCreditMemoNumber,
          linkedCreditMemoDocId: linkedCm?.docId || null,
          ...(group.linkedFranchiseeInternalId
            ? { linkedFranchiseeInternalId: group.linkedFranchiseeInternalId }
            : {}),
          amountExGst: group.amountExGst,
          gstAmount: group.gstAmount,
          amountIncGst: group.amountIncGst,
          creditType,
          lines: group.lines,
        });

        if (group.amountIncGst > 0) {
          const je = buildBillCreditJournalEntry({
            billCreditDocId: group.deterministicId,
            billCreditNumber: group.billCreditNumber,
            creditDate: resolvedDate,
            creditMonth,
            linkedInvoiceId: String(bData.linkedInvoiceId || group.cleanInvoiceId),
            linkedBillId: bill.billId,
            companyId: String(bData.linkedCompanyId || ''),
            customerId: String(bData.customerId || ''),
            customerName: String(bData.customerName || ''),
            franchiseeId: resolvedFranchiseeId,
            franchiseeName: resolvedFranchiseeName,
            amountExGst: group.amountExGst,
            gstAmount: group.gstAmount,
            amountIncGst: group.amountIncGst,
          });
          const jeRef = db.collection('gl_journal_entries').doc(je.id);
          operations.push(buildFullDocRevertOp(jeRef.path, null));
          batch.set(jeRef, je, {
            merge: true,
          });
          glPostedCount++;
        }
      }

      const mergedBCs = Array.from(bcMap.values());
      const billCreditTotalExGst = round2(
        mergedBCs.reduce((s, c) => s + (c.amountExGst || 0), 0)
      );
      const billCreditGstTotal = round2(
        mergedBCs.reduce((s, c) => s + (c.gstAmount || 0), 0)
      );
      const billCreditTotalIncGst = round2(
        mergedBCs.reduce((s, c) => s + (c.amountIncGst || 0), 0)
      );

      const netBillPayableExGst = round2(
        Math.max(0, billTotalExGst - billCreditTotalExGst)
      );
      const netBillPayableIncGst = round2(
        Math.max(0, billTotalIncGst - billCreditTotalIncGst)
      );

      const isFullyCredited = netBillPayableIncGst <= 0.01;
      if (isFullyCredited) billsMarkedCreditedCount++;
      else billsPartialCreditCount++;

      const alreadyTransferredAmt =
        bData.bankTransferStatus === 'Transferred'
          ? round2(
              Number(bData.bankTransferredAmountIncGst || billTotalIncGst)
            )
          : 0;
      const postTransferClawbackIncGst =
        alreadyTransferredAmt > netBillPayableIncGst + 0.01
          ? round2(alreadyTransferredAmt - netBillPayableIncGst)
          : 0;

      if (postTransferClawbackIncGst > 0) clawbackAlertsCount++;

      const billPatch: Record<string, any> = {
        billCredits: mergedBCs,
        billCreditTotalExGst,
        billCreditGstTotal,
        billCreditTotalIncGst,
        netBillPayableExGst,
        netBillPayableIncGst,
        hasPartialBillCredit: !isFullyCredited && billCreditTotalIncGst > 0,
        postTransferClawbackIncGst,
        clawbackStatus:
          postTransferClawbackIncGst > 0 ? 'Pending Offset' : null,
        updatedAt: now,
      };

      if (isFullyCredited) {
        billPatch.status = 'Credited';
        billPatch.amountOutstandingIncGst = 0;
      }

      operations.push(buildMergeRevertOp(bill.ref.path, bData, Object.keys(billPatch)));
      batch.update(bill.ref, billPatch);
    }

    await batch.commit();
    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    const batchId = await recordImportBatch({
      importType: 'bill_credits',
      fileName: String(body?.fileName || '').trim() || 'bill_credits_import.csv',
      importedBy: auth.email || auth.uid || 'admin',
      importedByEmail: auth.email || null,
      importedByUid: auth.uid || 'admin',
      summary: {
        totalRows: groups.length,
        created: createdBcCount,
        updated: updatedBcCount,
        glPosted: glPostedCount,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      dryRun: false,
      batchId,
      summary: {
        totalBillCredits: groups.length,
        importedCount,
        unmatchedCount: unmatchedRows.length,
        billsMarkedCreditedCount,
        billsPartialCreditCount,
        clawbackAlertsCount,
        glPostedCount,
        totalCreditedIncGst: round2(
          matchedGroups.reduce((s, m) => s + m.group.amountIncGst, 0)
        ),
      },
      unmatchedRows,
    });
  } catch (err: any) {
    console.error('[bill-credits/bulk-import] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
