import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  buildCreditMemoJournalEntry,
  invalidateAccountingOverviewCache,
  resolveInvoiceCreditAndPaymentStatus,
} from '@/lib/accounting-server';
import { invalidateCommissionCache } from '@/lib/commission-server';
import type {
  CustomerCreditMemo,
  InvoiceCreditMemoSummary,
} from '@/lib/accounting-types';
import { buildFullDocRevertOp, buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';
import {
  cleanInvoiceDocNumber,
  CreditMemoImportGroup,
} from '@/lib/credit-memo-import-utils';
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

function getInvoiceTotalIncGst(inv: Record<string, any>): number {
  const candidates = [
    inv.totalAmountIncGst,
    inv.amountIncGst,
    inv.totalIncGst,
    inv.total,
    inv.amount,
  ];
  for (const val of candidates) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      return round2(num);
    }
  }
  return 0;
}

interface InvoiceDocEntry {
  docId: string;
  path: string;
  ref: FirebaseFirestore.DocumentReference;
  companyId: string;
  data: Record<string, any>;
}

async function resolveInvoiceMap(
  db: FirebaseFirestore.Firestore,
  groups: CreditMemoImportGroup[]
): Promise<{
  byInternalId: Map<string, InvoiceDocEntry>;
  byCleanDocId: Map<string, InvoiceDocEntry>;
}> {
  const byInternalId = new Map<string, InvoiceDocEntry>();
  const byCleanDocId = new Map<string, InvoiceDocEntry>();

  const neededInternalIds = Array.from(
    new Set(groups.map((g) => g.invoiceInternalId).filter(Boolean))
  );
  const neededDocNumbers = Array.from(
    new Set(
      groups
        .flatMap((g) => [g.invoiceDocumentNumber, g.cleanInvoiceId])
        .filter(Boolean)
    )
  );

  const registerSnap = (snap: FirebaseFirestore.QuerySnapshot) => {
    for (const doc of snap.docs) {
      if (!doc.ref.path.startsWith('companies/')) continue;
      const d = doc.data() || {};
      const parts = doc.ref.path.split('/');
      const companyId = parts[1] || String(d.companyId || '');
      const entry: InvoiceDocEntry = {
        docId: doc.id,
        path: doc.ref.path,
        ref: doc.ref,
        companyId,
        data: d,
      };
      const intId = String(
        d.invoiceInternalId || d.invoiceInternalID || d.internalId || ''
      ).trim();
      if (intId) byInternalId.set(intId, entry);

      const cleanCandidates = [
        doc.id,
        d.documentNumber,
        d.invoiceDocumentID,
        d.invoiceNumber,
        d.tranId,
        d.tranid,
      ]
        .map((v) => cleanInvoiceDocNumber(v))
        .filter(Boolean);
      for (const c of cleanCandidates) {
        if (!byCleanDocId.has(c)) byCleanDocId.set(c, entry);
      }
    }
  };

  // Query in chunks of 30 (`in` limit)
  const chunk = <T,>(arr: T[], size: number) =>
    Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
      arr.slice(i * size, i * size + size)
    );

  for (const ids of chunk(neededInternalIds, 30)) {
    const [s1, s2] = await Promise.all([
      db
        .collectionGroup('invoices')
        .where('invoiceInternalId', 'in', ids)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .where('internalId', 'in', ids)
        .get()
        .catch(() => null),
    ]);
    if (s1) registerSnap(s1);
    if (s2) registerSnap(s2);
  }

  for (const docs of chunk(neededDocNumbers, 30)) {
    const [s1, s2] = await Promise.all([
      db
        .collectionGroup('invoices')
        .where('documentNumber', 'in', docs)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .where('invoiceDocumentID', 'in', docs)
        .get()
        .catch(() => null),
    ]);
    if (s1) registerSnap(s1);
    if (s2) registerSnap(s2);
  }

  return { byInternalId, byCleanDocId };
}

export async function POST(req: NextRequest) {
  const auth = await isAuthorizedRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const groups: CreditMemoImportGroup[] = Array.isArray(body?.groups)
      ? body.groups
      : [];
    const dryRun = Boolean(body?.dryRun);

    if (groups.length === 0) {
      return NextResponse.json(
        { error: 'No credit memo groups provided.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();
    const { byInternalId, byCleanDocId } = await resolveInvoiceMap(db, groups);

    const previewRows: any[] = [];
    const unmatchedRows: any[] = [];
    const matchedGroups: Array<{
      group: CreditMemoImportGroup;
      invoice: InvoiceDocEntry;
      matchedBy: string;
    }> = [];

    for (const g of groups) {
      let inv: InvoiceDocEntry | undefined;
      let matchedBy = '';

      if (g.invoiceInternalId && byInternalId.has(g.invoiceInternalId)) {
        inv = byInternalId.get(g.invoiceInternalId);
        matchedBy = 'Invoice Internal ID';
      } else if (g.cleanInvoiceId && byCleanDocId.has(g.cleanInvoiceId)) {
        inv = byCleanDocId.get(g.cleanInvoiceId);
        matchedBy = 'Invoice Document ID';
      }

      if (!inv) {
        unmatchedRows.push({
          creditMemoInternalId: g.creditMemoInternalId,
          creditMemoNumber: g.creditMemoNumber,
          invoiceInternalId: g.invoiceInternalId,
          invoiceDocumentNumber: g.invoiceDocumentNumber,
          companyName: g.companyName,
          amountIncGst: g.amountIncGst,
          reason: 'No matching Customer Invoice found in Firestore',
        });
        continue;
      }

      matchedGroups.push({ group: g, invoice: inv, matchedBy });

      const invTotal = getInvoiceTotalIncGst(inv.data);
      const existingPaid = round2(Number(inv.data.amountPaidTotal || 0));
      const existingCredited = round2(
        Number(inv.data.creditAmountTotalIncGst || 0)
      );
      const existingCMs: InvoiceCreditMemoSummary[] = Array.isArray(
        inv.data.creditMemos
      )
        ? inv.data.creditMemos
        : [];
      const alreadyHasThisCm = existingCMs.some(
        (c) => c.creditMemoId === g.deterministicId
      );
      const projectedCredited = alreadyHasThisCm
        ? existingCredited
        : round2(existingCredited + g.amountIncGst);

      const resolved = resolveInvoiceCreditAndPaymentStatus({
        invoiceTotalIncGst: invTotal,
        amountPaidTotal: existingPaid,
        creditAmountTotalIncGst: projectedCredited,
      });

      const creditType: 'Full' | 'Partial' =
        invTotal > 0 && g.amountIncGst >= invTotal - 0.01 ? 'Full' : 'Partial';

      previewRows.push({
        creditMemoId: g.deterministicId,
        creditMemoNumber: g.creditMemoNumber,
        creditDate: g.creditDate,
        invoiceDocId: inv.docId,
        invoiceDocumentNumber:
          inv.data.documentNumber ||
          inv.data.invoiceDocumentID ||
          g.invoiceDocumentNumber,
        companyName:
          inv.data.companyName || inv.data.customerName || g.companyName,
        franchiseeName: inv.data.franchiseeName || '',
        matchedBy,
        lineCount: g.lines.length,
        amountExGst: g.amountExGst,
        gstAmount: g.gstAmount,
        amountIncGst: g.amountIncGst,
        invoiceTotal: invTotal,
        newRemaining: resolved.amountRemaining,
        creditType,
        newStatus: resolved.status,
      });
    }

    if (dryRun) {
      return NextResponse.json({
        success: true,
        dryRun: true,
        summary: {
          totalCreditMemos: groups.length,
          matchedCount: matchedGroups.length,
          unmatchedCount: unmatchedRows.length,
          fullCreditsCount: previewRows.filter((r) => r.creditType === 'Full')
            .length,
          partialCreditsCount: previewRows.filter(
            (r) => r.creditType === 'Partial'
          ).length,
          totalCreditedIncGst: round2(
            previewRows.reduce((s, r) => s + r.amountIncGst, 0)
          ),
        },
        previewRows,
        unmatchedRows,
      });
    }

    // Live commit: write dedicated customer_credit_memos docs, update parent invoices + leads mirrors, post GL JEs
    const now = new Date().toISOString();
    const franOwnership = await loadFranchiseeOwnershipRecords(db);
    let importedCount = 0;
    let markedCreditedCount = 0;
    let markedPartialCount = 0;
    let markedPaidCount = 0;
    let glPostedCount = 0;

    // Group matched credit memos by invoice path so multi-CM batches on one invoice merge cleanly
    const byInvoicePath = new Map<
      string,
      Array<{ group: CreditMemoImportGroup; invoice: InvoiceDocEntry }>
    >();
    for (const item of matchedGroups) {
      const list = byInvoicePath.get(item.invoice.path) || [];
      list.push({ group: item.group, invoice: item.invoice });
      byInvoicePath.set(item.invoice.path, list);
    }

    // Phase A: Clear existing line items (`lines`, `lineItems`, `items`) on any existing credit memos
    const cmRefsToCheck = matchedGroups.map((m) =>
      db.collection('customer_credit_memos').doc(m.group.deterministicId)
    );
    const existingCmRefs: FirebaseFirestore.DocumentReference[] = [];
    const existingCmDataById = new Map<string, Record<string, any>>();
    for (let i = 0; i < cmRefsToCheck.length; i += 100) {
      const snaps = await db.getAll(...cmRefsToCheck.slice(i, i + 100));
      for (const snap of snaps) {
        if (snap.exists) {
          existingCmRefs.push(snap.ref);
          existingCmDataById.set(snap.id, snap.data() || {});
        }
      }
    }
    const operations: GenericRevertOperation[] = [];
    let createdCmCount = 0;
    let updatedCmCount = 0;
    for (let i = 0; i < existingCmRefs.length; i += 400) {
      const clearBatch = db.batch();
      for (const ref of existingCmRefs.slice(i, i + 400)) {
        clearBatch.update(ref, {
          lines: FieldValue.delete(),
          lineItems: FieldValue.delete(),
          items: FieldValue.delete(),
          updatedAt: now,
        });
      }
      await clearBatch.commit();
    }

    // Phase B: Reimport credit memos with fresh line items & updated totals
    const batch = db.batch();

    for (const items of byInvoicePath.values()) {
      const inv = items[0].invoice;
      const invData = inv.data;
      const invTotal = getInvoiceTotalIncGst(invData);
      const existingPaid = round2(Number(invData.amountPaidTotal || 0));

      const existingCMs: InvoiceCreditMemoSummary[] = Array.isArray(
        invData.creditMemos
      )
        ? [...invData.creditMemos]
        : [];
      const cmMap = new Map<string, InvoiceCreditMemoSummary>();
      for (const c of existingCMs) {
        if (c?.creditMemoId) cmMap.set(c.creditMemoId, c);
      }

      for (const { group } of items) {
        const creditType: 'Full' | 'Partial' =
          invTotal > 0 && group.amountIncGst >= invTotal - 0.01
            ? 'Full'
            : 'Partial';

        // Check if any Bill Credits were already imported referencing this Credit Memo Internal ID
        const bcSnap = await db
          .collection('franchisee_bill_credits')
          .where('linkedCreditMemoInternalId', '==', group.creditMemoInternalId)
          .get()
          .catch(() => null);

        const linkedBillCreditIds: string[] = [];
        if (bcSnap && !bcSnap.empty) {
          for (const bcDoc of bcSnap.docs) {
            linkedBillCreditIds.push(bcDoc.id);
            operations.push(
              buildMergeRevertOp(bcDoc.ref.path, bcDoc.data() || {}, [
                'linkedCreditMemoDocId',
                'linkedCreditMemoPath',
                'updatedAt',
              ])
            );
            batch.set(
              bcDoc.ref,
              {
                linkedCreditMemoDocId: group.deterministicId,
                linkedCreditMemoPath: `customer_credit_memos/${group.deterministicId}`,
                updatedAt: now,
              },
              { merge: true }
            );
          }
        }

        const cmAttr = resolveBillOwnershipAttribution({
          franchisees: franOwnership,
          invoiceData: invData,
          invoiceOrBillDate: group.creditDate || invData.invoiceDate,
        });

        const cmDoc: CustomerCreditMemo & { ownerUserId?: string } = {
          id: group.deterministicId,
          internalId: group.internalId,
          creditMemoInternalId: group.creditMemoInternalId,
          creditMemoNumber: group.creditMemoNumber,
          creditDate: group.creditDate,
          creditMonth: group.creditMonth,
          invoiceInternalId: group.invoiceInternalId,
          invoiceDocumentNumber:
            group.invoiceDocumentNumber ||
            String(invData.documentNumber || invData.invoiceDocumentID || ''),
          linkedInvoiceId: inv.docId,
          linkedCompanyId: inv.companyId,
          linkedInvoicePath: inv.path,
          customerInternalId: group.customerInternalId,
          companyName:
            invData.companyName || invData.customerName || group.companyName,
          franchiseeId: cmAttr.franchiseeId || String(invData.franchiseeId || ''),
          franchiseeName: cmAttr.franchiseeName || String(invData.franchiseeName || ''),
          ...(cmAttr.ownerUserId ? { ownerUserId: cmAttr.ownerUserId } : {}),
          amountExGst: group.amountExGst,
          gstAmount: group.gstAmount,
          amountIncGst: group.amountIncGst,
          creditType,
          lines: group.lines,
          linkedBillCreditIds,
          ...(group.amountIncGst > 0
            ? { linkedJournalEntryId: `JE-${group.deterministicId}` }
            : {}),
          source: 'csv_credit_memo_import',
          importedBy: auth.email || auth.uid || 'admin',
          createdAt: now,
          updatedAt: now,
        };

        const cmRef = db
          .collection('customer_credit_memos')
          .doc(group.deterministicId);
        const priorCm = existingCmDataById.get(group.deterministicId);
        if (priorCm) updatedCmCount++;
        else createdCmCount++;
        operations.push(buildFullDocRevertOp(cmRef.path, priorCm));
        batch.set(cmRef, cmDoc, { merge: true });
        importedCount++;

        cmMap.set(group.deterministicId, {
          creditMemoId: group.deterministicId,
          creditMemoInternalId: group.creditMemoInternalId,
          creditMemoNumber: group.creditMemoNumber,
          creditDate: group.creditDate,
          creditMonth: group.creditMonth,
          amountExGst: group.amountExGst,
          gstAmount: group.gstAmount,
          amountIncGst: group.amountIncGst,
          creditType,
          lines: group.lines,
        });

        if (group.amountIncGst > 0) {
          const je = buildCreditMemoJournalEntry({
            creditMemoDocId: group.deterministicId,
            creditMemoNumber: group.creditMemoNumber,
            creditDate: group.creditDate,
            creditMonth: group.creditMonth,
            linkedInvoiceId: cleanInvoiceDocNumber(inv.docId) || inv.docId,
            linkedBillId: String(invData.linkedBillId || ''),
            companyId: inv.companyId,
            customerId: String(invData.customerId || group.customerInternalId || ''),
            customerName:
              invData.companyName || invData.customerName || group.companyName,
            franchiseeId: cmAttr.franchiseeId || String(invData.franchiseeId || ''),
            franchiseeName: cmAttr.franchiseeName || String(invData.franchiseeName || ''),
            amountExGst: group.amountExGst,
            gstAmount: group.gstAmount,
            amountIncGst: group.amountIncGst,
            lines: group.lines,
          });
          const jeRef = db.collection('gl_journal_entries').doc(je.id);
          operations.push(buildFullDocRevertOp(jeRef.path, null));
          batch.set(jeRef, je, {
            merge: true,
          });
          glPostedCount++;
        }
      }

      const mergedCMs = Array.from(cmMap.values());
      const creditAmountTotalExGst = round2(
        mergedCMs.reduce((s, c) => s + (c.amountExGst || 0), 0)
      );
      const creditAmountGstTotal = round2(
        mergedCMs.reduce((s, c) => s + (c.gstAmount || 0), 0)
      );
      const creditAmountTotalIncGst = round2(
        mergedCMs.reduce((s, c) => s + (c.amountIncGst || 0), 0)
      );

      const resolved = resolveInvoiceCreditAndPaymentStatus({
        invoiceTotalIncGst: invTotal,
        amountPaidTotal: existingPaid,
        creditAmountTotalIncGst,
      });

      if (resolved.status === 'Credited') markedCreditedCount++;
      else if (resolved.status === 'Partially Credited') markedPartialCount++;
      else if (resolved.status === 'Paid') markedPaidCount++;

      const invoicePatch = {
        creditMemos: mergedCMs,
        creditAmountTotalExGst,
        creditAmountGstTotal,
        creditAmountTotalIncGst,
        netInvoiceTotalIncGst: resolved.netInvoiceTotalIncGst,
        amountRemaining: resolved.amountRemaining,
        invoiceStatus: resolved.status,
        status: resolved.status,
        accountingPaid: resolved.accountingPaid,
        updatedAt: FieldValue.serverTimestamp(),
      };

      operations.push(buildMergeRevertOp(inv.ref.path, invData, Object.keys(invoicePatch)));
      batch.update(inv.ref, invoicePatch);

      // Mirror to leads/{companyId}/invoices/{docId} if present
      const leadInvRef = db
        .collection('leads')
        .doc(inv.companyId)
        .collection('invoices')
        .doc(inv.docId);
      const leadSnap = await leadInvRef.get().catch(() => null);
      if (leadSnap?.exists) {
        operations.push(buildMergeRevertOp(leadInvRef.path, leadSnap.data() || {}, Object.keys(invoicePatch)));
        batch.update(leadInvRef, invoicePatch);
      }
    }

    await batch.commit();
    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    const batchId = await recordImportBatch({
      importType: 'credit_memos',
      fileName: String(body?.fileName || '').trim() || 'credit_memos_import.csv',
      importedBy: auth.email || auth.uid || 'admin',
      importedByEmail: auth.email || null,
      importedByUid: auth.uid || 'admin',
      summary: {
        totalRows: groups.length,
        created: createdCmCount,
        updated: updatedCmCount,
        glPosted: glPostedCount,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      dryRun: false,
      batchId,
      summary: {
        totalCreditMemos: groups.length,
        importedCount,
        unmatchedCount: unmatchedRows.length,
        markedCreditedCount,
        markedPartialCount,
        markedPaidCount,
        glPostedCount,
        totalCreditedIncGst: round2(
          matchedGroups.reduce((s, m) => s + m.group.amountIncGst, 0)
        ),
      },
      unmatchedRows,
    });
  } catch (err: any) {
    console.error('[credit-memos/bulk-import] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
