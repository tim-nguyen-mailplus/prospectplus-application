import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  invalidateAccountingOverviewCache,
  syncFranchiseeBillAndLedgerForInvoice,
} from '@/lib/accounting-server';
import {
  cleanInvoiceDocNumber,
  PaymentImportRow,
} from '@/lib/payment-import-utils';
import { computeInvoiceDiff, logInvoiceActivity } from '@/lib/invoice-activity-server';
import { buildFullDocRevertOp, buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';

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
  companyDocRef: FirebaseFirestore.DocumentReference | null;
  companyId: string;
  data: Record<string, any>;
}

interface StoredInvoicePayment {
  paymentId: string;
  internalId: string;
  paymentInternalId: string;
  paymentNumber: string;
  paymentDate: string;
  paymentMonth: string;
  paymentMethod: string;
  amountPaid: number;
  source: string;
  importedAt: string;
}

export async function POST(req: NextRequest) {
  const auth = await isAuthorizedRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const rows: PaymentImportRow[] = Array.isArray(body?.rows) ? body.rows : [];
    const dryRun = Boolean(body?.dryRun);

    if (rows.length === 0) {
      return NextResponse.json(
        { error: 'No valid payment rows provided.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();

    const byInternalId = new Map<string, InvoiceDocEntry>();
    const byDocNumber = new Map<string, InvoiceDocEntry>();
    const seenPaths = new Set<string>();

    const indexInvoiceDoc = (doc: FirebaseFirestore.DocumentSnapshot) => {
      if (!doc.exists || seenPaths.has(doc.ref.path)) {
        return;
      }
      seenPaths.add(doc.ref.path);
      const data = doc.data() || {};
      const companyDocRef = doc.ref.parent.parent ?? null;
      const isCompanyDoc = doc.ref.path.startsWith('companies/');
      const entry: InvoiceDocEntry = {
        docId: doc.id,
        path: doc.ref.path,
        ref: doc.ref,
        companyDocRef,
        companyId: companyDocRef?.id || String(data.companyId || ''),
        data,
      };

      const internalCandidates = [
        doc.id,
        data.invoiceInternalId,
        data.invoiceInternalID,
        data.internalId,
        data.netsuiteInternalId,
      ];
      for (const c of internalCandidates) {
        const key = String(c || '').trim();
        if (!key) continue;
        const existing = byInternalId.get(key);
        if (!existing || (isCompanyDoc && !existing.path.startsWith('companies/'))) {
          byInternalId.set(key, entry);
        }
      }

      const docCandidates = [
        data.documentNumber,
        data.invoiceDocumentID,
        data.invoiceNumber,
        data.tranId,
        data.tranid,
        data.documentId,
        doc.id,
      ];
      for (const c of docCandidates) {
        const key = cleanInvoiceDocNumber(c);
        if (!key) continue;
        const existing = byDocNumber.get(key);
        if (!existing || (isCompanyDoc && !existing.path.startsWith('companies/'))) {
          byDocNumber.set(key, entry);
        }
      }
    };

    const chunkValues = <T,>(arr: T[], size: number): T[][] => {
      const out: T[][] = [];
      for (let i = 0; i < arr.length; i += size) {
        out.push(arr.slice(i, i + size));
      }
      return out;
    };

    const isRowResolved = (r: PaymentImportRow): boolean => {
      const ik = String(r.invoiceInternalId || '').trim();
      const ck = cleanInvoiceDocNumber(r.cleanInvoiceId || r.invoiceDocumentNumber);
      return Boolean((ik && byInternalId.has(ik)) || (ck && byDocNumber.has(ck)));
    };

    // Tier 1A: Resolve companies (then leads fallback) by customerInternalId
    const uniqueCustomerIds = Array.from(
      new Set(
        rows
          .map((r) => String(r.customerInternalId || '').trim())
          .filter(Boolean)
      )
    );
    const targetParentMap = new Map<
      string,
      { collectionName: 'companies' | 'leads'; docId: string }
    >(); // customerInternalId -> parent collection & docId

    const resolveParentCollection = async (
      collectionName: 'companies' | 'leads',
      ids: string[]
    ) => {
      if (ids.length === 0) return;

      const idChunks = chunkValues(ids, 300);
      await Promise.all(
        idChunks.map(async (chunk) => {
          const refs = chunk.map((id) => db.collection(collectionName).doc(id));
          const snaps = await db.getAll(...refs);
          snaps.forEach((snap, idx) => {
            if (snap.exists && !targetParentMap.has(chunk[idx])) {
              targetParentMap.set(chunk[idx], { collectionName, docId: snap.id });
            }
          });
        })
      );

      const remainingIds = ids.filter((id) => !targetParentMap.has(id));
      if (remainingIds.length > 0) {
        const custInChunks = chunkValues(remainingIds, 30);
        await Promise.all(
          custInChunks.map(async (chunk) => {
            const numericChunk = chunk
              .map((id) => Number(id))
              .filter((n) => Number.isFinite(n));
            const queries: Promise<FirebaseFirestore.QuerySnapshot>[] = [
              db.collection(collectionName).where('internalid', 'in', chunk).get(),
              db.collection(collectionName).where('internalId', 'in', chunk).get(),
            ];
            if (numericChunk.length > 0) {
              queries.push(
                db.collection(collectionName).where('internalid', 'in', numericChunk).get(),
                db.collection(collectionName).where('internalId', 'in', numericChunk).get()
              );
            }
            const snaps = await Promise.all(queries);
            snaps.forEach((snap) => {
              snap.docs.forEach((d) => {
                const data = d.data() || {};
                const key = String(data.internalid ?? data.internalId ?? d.id).trim();
                if (key && !targetParentMap.has(key)) {
                  targetParentMap.set(key, { collectionName, docId: d.id });
                }
              });
            });
          })
        );
      }
    };

    await resolveParentCollection('companies', uniqueCustomerIds);
    const unresolvedAfterCompanies = uniqueCustomerIds.filter((id) => !targetParentMap.has(id));
    await resolveParentCollection('leads', unresolvedAfterCompanies);

    // Tier 1B (Pass 1): Fast parallel direct db.getAll on primary ID (invoiceInternalId, else cleanDoc)
    const primaryRefs: FirebaseFirestore.DocumentReference[] = [];
    const seenRefPaths = new Set<string>();
    for (const r of rows) {
      const custId = String(r.customerInternalId || '').trim();
      const parentTarget = custId ? targetParentMap.get(custId) : undefined;
      if (!parentTarget) continue;

      const primaryId =
        String(r.invoiceInternalId || '').trim() ||
        cleanInvoiceDocNumber(r.cleanInvoiceId || r.invoiceDocumentNumber);
      if (!primaryId) continue;

      const ref = db
        .collection(parentTarget.collectionName)
        .doc(parentTarget.docId)
        .collection('invoices')
        .doc(primaryId);
      if (!seenRefPaths.has(ref.path)) {
        seenRefPaths.add(ref.path);
        primaryRefs.push(ref);
      }
    }

    await Promise.all(
      chunkValues(primaryRefs, 300).map(async (chunk) => {
        const snaps = await db.getAll(...chunk);
        snaps.forEach(indexInvoiceDoc);
      })
    );

    // Tier 1B (Pass 2): Fallback candidate doc IDs only for rows still unresolved
    const fallbackRefs: FirebaseFirestore.DocumentReference[] = [];
    for (const r of rows) {
      if (isRowResolved(r)) continue;
      const custId = String(r.customerInternalId || '').trim();
      const parentTarget = custId ? targetParentMap.get(custId) : undefined;
      if (!parentTarget) continue;

      const rawDoc = String(r.invoiceDocumentNumber || '').trim();
      const cleanDoc = cleanInvoiceDocNumber(r.cleanInvoiceId || rawDoc);
      const ids = Array.from(
        new Set([cleanDoc, cleanDoc ? `INV${cleanDoc}` : '', rawDoc])
      ).filter(Boolean);

      for (const id of ids) {
        const ref = db
          .collection(parentTarget.collectionName)
          .doc(parentTarget.docId)
          .collection('invoices')
          .doc(id);
        if (!seenRefPaths.has(ref.path)) {
          seenRefPaths.add(ref.path);
          fallbackRefs.push(ref);
        }
      }
    }

    if (fallbackRefs.length > 0) {
      await Promise.all(
        chunkValues(fallbackRefs, 300).map(async (chunk) => {
          const snaps = await db.getAll(...chunk);
          snaps.forEach(indexInvoiceDoc);
        })
      );
    }

    // Tier 1C: For rows with a known company or lead still unresolved, query its invoices subcollection directly
    const unresolvedWithParent = new Map<
      string,
      { collectionName: 'companies' | 'leads'; docId: string }
    >();
    for (const r of rows) {
      if (isRowResolved(r)) continue;
      const custId = String(r.customerInternalId || '').trim();
      const parentTarget = custId ? targetParentMap.get(custId) : undefined;
      if (!parentTarget) continue;
      const mapKey = `${parentTarget.collectionName}/${parentTarget.docId}`;
      if (!unresolvedWithParent.has(mapKey)) {
        unresolvedWithParent.set(mapKey, parentTarget);
      }
    }

    const parentEntries = Array.from(unresolvedWithParent.values());
    for (let i = 0; i < parentEntries.length; i += 6) {
      await Promise.all(
        parentEntries.slice(i, i + 6).map(async (target) => {
          const snap = await db
            .collection(target.collectionName)
            .doc(target.docId)
            .collection('invoices')
            .get();
          snap.docs.forEach(indexInvoiceDoc);
        })
      );
    }

    // Tier 2: Indexed collectionGroup('invoices') fallback ONLY on fields in firestore.indexes.json
    const runIndexedCollectionGroupIn = async (field: string, values: string[]) => {
      const chunks = chunkValues(values, 30);
      for (let i = 0; i < chunks.length; i += 6) {
        const snaps = await Promise.all(
          chunks.slice(i, i + 6).map((chunk) =>
            db.collectionGroup('invoices').where(field, 'in', chunk).get()
          )
        );
        snaps.forEach((snap) => snap.docs.forEach(indexInvoiceDoc));
      }
    };

    const stillUnresolved = rows.filter((r) => !isRowResolved(r));
    if (stillUnresolved.length > 0) {
      const cgInternalIds = Array.from(
        new Set(
          stillUnresolved
            .map((r) => String(r.invoiceInternalId || '').trim())
            .filter(Boolean)
        )
      );
      if (cgInternalIds.length > 0) {
        await runIndexedCollectionGroupIn('invoiceInternalID', cgInternalIds);
      }
    }

    const stillUnresolvedAfterId = rows.filter((r) => !isRowResolved(r));
    if (stillUnresolvedAfterId.length > 0) {
      const cgDocVariants = Array.from(
        new Set(
          stillUnresolvedAfterId.flatMap((r) => {
            const rawDoc = String(r.invoiceDocumentNumber || '').trim();
            const cleanDoc = cleanInvoiceDocNumber(r.cleanInvoiceId || rawDoc);
            return [rawDoc, cleanDoc, cleanDoc ? `INV${cleanDoc}` : ''].filter(Boolean);
          })
        )
      );
      if (cgDocVariants.length > 0) {
        await runIndexedCollectionGroupIn('invoiceDocumentID', cgDocVariants);
      }
    }

    const matchedByInvoicePath = new Map<
      string,
      {
        invoice: InvoiceDocEntry;
        items: Array<{ row: PaymentImportRow; matchedBy: string }>;
      }
    >();
    const unmatched: Array<{
      rowIndex: number;
      paymentInternalId: string;
      paymentNumber: string;
      invoiceInternalId: string;
      invoiceDocumentNumber: string;
      companyName: string;
      amountPaid: number;
      reason: string;
    }> = [];

    let matchedRows = 0;
    let totalAmountMatched = 0;

    for (const row of rows) {
      const invInternalKey = String(row.invoiceInternalId || '').trim();
      const docNumKey = cleanInvoiceDocNumber(
        row.cleanInvoiceId || row.invoiceDocumentNumber
      );

      let target: InvoiceDocEntry | undefined;
      let matchedBy = '';

      if (invInternalKey && byInternalId.has(invInternalKey)) {
        target = byInternalId.get(invInternalKey);
        matchedBy = 'invoiceInternalId';
      } else if (docNumKey && byDocNumber.has(docNumKey)) {
        target = byDocNumber.get(docNumKey);
        matchedBy = 'documentNumber';
      }

      if (!target) {
        unmatched.push({
          rowIndex: row.rowIndex,
          paymentInternalId: row.paymentInternalId,
          paymentNumber: row.paymentNumber,
          invoiceInternalId: row.invoiceInternalId,
          invoiceDocumentNumber: row.invoiceDocumentNumber,
          companyName: row.companyName,
          amountPaid: row.amountPaid,
          reason: 'No matching invoice found by Invoice Internal ID or Document Number',
        });
        continue;
      }

      matchedRows += 1;
      totalAmountMatched = round2(totalAmountMatched + Number(row.amountPaid || 0));

      const existingGroup = matchedByInvoicePath.get(target.path);
      if (existingGroup) {
        existingGroup.items.push({ row, matchedBy });
      } else {
        matchedByInvoicePath.set(target.path, {
          invoice: target,
          items: [{ row, matchedBy }],
        });
      }
    }

    const nowIso = new Date().toISOString();
    let willMarkPaidCount = 0;
    let willMarkPartialCount = 0;

    const invoiceComputations = Array.from(matchedByInvoicePath.values()).map(
      ({ invoice, items }) => {
        const existingPayments: StoredInvoicePayment[] = Array.isArray(
          invoice.data.payments
        )
          ? invoice.data.payments.map((p: any) => ({
              paymentId: String(p.paymentId || ''),
              internalId: String(p.internalId || ''),
              paymentInternalId: String(p.paymentInternalId || ''),
              paymentNumber: String(p.paymentNumber || ''),
              paymentDate: String(p.paymentDate || ''),
              paymentMonth: String(p.paymentMonth || ''),
              paymentMethod: String(p.paymentMethod || ''),
              amountPaid: round2(Number(p.amountPaid || 0)),
              source: String(p.source || 'csv-import'),
              importedAt: String(p.importedAt || nowIso),
            }))
          : [];

        const paymentMap = new Map<string, StoredInvoicePayment>();
        existingPayments.forEach((p) => {
          if (p.paymentId) paymentMap.set(p.paymentId, p);
        });

        items.forEach(({ row }) => {
          paymentMap.set(row.deterministicPaymentId, {
            paymentId: row.deterministicPaymentId,
            internalId: row.internalId,
            paymentInternalId: row.paymentInternalId,
            paymentNumber: row.paymentNumber,
            paymentDate: row.paymentDate,
            paymentMonth: row.paymentMonth,
            paymentMethod: row.paymentMethod,
            amountPaid: round2(row.amountPaid),
            source: 'csv-import',
            importedAt: nowIso,
          });
        });

        const mergedPayments = Array.from(paymentMap.values()).sort((a, b) =>
          a.paymentDate.localeCompare(b.paymentDate)
        );
        const amountPaidTotal = round2(
          mergedPayments.reduce((acc, p) => acc + p.amountPaid, 0)
        );
        const invoiceTotal = getInvoiceTotalIncGst(invoice.data);
        const amountRemaining = round2(Math.max(0, invoiceTotal - amountPaidTotal));
        const willMarkPaid =
          invoiceTotal > 0
            ? amountPaidTotal >= invoiceTotal - 0.01
            : amountPaidTotal > 0;

        if (willMarkPaid) {
          willMarkPaidCount += 1;
        } else {
          willMarkPartialCount += 1;
        }

        const latestPayment = mergedPayments[mergedPayments.length - 1];
        const newStatus = willMarkPaid ? 'Paid' : 'Partially Paid';

        return {
          invoice,
          items,
          mergedPayments,
          invoiceTotal,
          amountPaidTotal,
          amountRemaining,
          willMarkPaid,
          newStatus,
          latestPayment,
        };
      }
    );

    if (dryRun) {
      const preview = invoiceComputations.slice(0, 100).map((c) => ({
        invoiceDocId: c.invoice.docId,
        documentNumber:
          c.invoice.data.documentNumber ||
          c.invoice.data.invoiceDocumentID ||
          c.invoice.docId,
        companyName:
          c.invoice.data.companyName || c.items[0]?.row.companyName || '',
        franchiseeName:
          c.invoice.data.franchiseeName ||
          c.items[0]?.row.franchiseeName ||
          '',
        matchedBy: c.items[0]?.matchedBy || '',
        paymentCount: c.items.length,
        incomingAmount: round2(
          c.items.reduce((acc, i) => acc + i.row.amountPaid, 0)
        ),
        invoiceTotal: c.invoiceTotal,
        amountPaidTotal: c.amountPaidTotal,
        amountRemaining: c.amountRemaining,
        newStatus: c.newStatus,
        paidAt: c.latestPayment?.paymentDate || '',
      }));

      return NextResponse.json({
        dryRun: true,
        summary: {
          totalRows: rows.length,
          matchedRows,
          unmatchedRows: unmatched.length,
          uniqueInvoices: invoiceComputations.length,
          willMarkPaidCount,
          willMarkPartialCount,
          totalAmountMatched,
        },
        preview,
        unmatched,
      });
    }

    // Live commit: check matching leads/{companyId}/invoices/{invoiceDocId} mirrors
    const leadMirrorExists = new Map<string, FirebaseFirestore.DocumentReference>();
    const leadMirrorData = new Map<string, Record<string, any>>();
    await Promise.all(
      invoiceComputations.map(async ({ invoice }) => {
        if (!invoice.companyId || invoice.path.startsWith('leads/')) return;
        const leadInvRef = db
          .collection('leads')
          .doc(invoice.companyId)
          .collection('invoices')
          .doc(invoice.docId);
        const snap = await leadInvRef.get();
        if (snap.exists) {
          leadMirrorExists.set(invoice.path, leadInvRef);
          leadMirrorData.set(invoice.path, snap.data() || {});
        }
      })
    );

    // Pre-fetch existing customer_payments for accurate revert snapshots
    const existingPaymentSnaps = new Map<string, Record<string, any>>();
    const allPayIds = Array.from(
      new Set(
        invoiceComputations.flatMap((c) => c.items.map((it) => it.row.deterministicPaymentId))
      )
    );
    for (let i = 0; i < allPayIds.length; i += 100) {
      const refs = allPayIds.slice(i, i + 100).map((id) => db.collection('customer_payments').doc(id));
      const snaps = await db.getAll(...refs);
      snaps.forEach((snap) => {
        if (snap.exists) {
          existingPaymentSnaps.set(snap.id, snap.data() || {});
        }
      });
    }

    const operations: GenericRevertOperation[] = [];
    let createdPaymentsCount = 0;
    let updatedPaymentsCount = 0;

    const CHUNK_SIZE = 380;
    let batch = db.batch();
    let opCount = 0;

    const commitIfFull = async () => {
      if (opCount >= CHUNK_SIZE) {
        await batch.commit();
        batch = db.batch();
        opCount = 0;
      }
    };

    for (const comp of invoiceComputations) {
      const {
        invoice,
        items,
        mergedPayments,
        amountPaidTotal,
        amountRemaining,
        willMarkPaid,
        newStatus,
        latestPayment,
      } = comp;

      for (const { row, matchedBy } of items) {
        const payRef = db
          .collection('customer_payments')
          .doc(row.deterministicPaymentId);
        const priorPay = existingPaymentSnaps.get(row.deterministicPaymentId);
        if (priorPay) updatedPaymentsCount++;
        else createdPaymentsCount++;
        operations.push(buildFullDocRevertOp(payRef.path, priorPay));
        batch.set(
          payRef,
          {
            paymentId: row.deterministicPaymentId,
            internalId: row.internalId,
            paymentInternalId: row.paymentInternalId,
            paymentNumber: row.paymentNumber,
            paymentDate: row.paymentDate,
            paymentMonth: row.paymentMonth,
            paymentMethod: row.paymentMethod,
            amountPaid: round2(row.amountPaid),
            customerInternalId: row.customerInternalId,
            companyName: row.companyName || invoice.data.companyName || '',
            franchiseeName:
              row.franchiseeName || invoice.data.franchiseeName || '',
            invoiceInternalId: row.invoiceInternalId,
            invoiceDocumentNumber: row.invoiceDocumentNumber,
            cleanInvoiceId: row.cleanInvoiceId,
            companyId: invoice.companyId,
            invoiceDocId: invoice.docId,
            invoicePath: invoice.path,
            matchedBy,
            status: 'linked',
            source: 'csv-import',
            importedAt: nowIso,
            importedBy: auth.email || auth.uid || 'system',
            updatedAt: nowIso,
          },
          { merge: true }
        );
        opCount += 1;
        await commitIfFull();
      }

      const invoiceUpdatePayload: Record<string, any> = {
        payments: mergedPayments,
        amountPaidTotal,
        amountRemaining,
        paidAt: latestPayment?.paymentDate || nowIso.slice(0, 10),
        paymentMethod:
          latestPayment?.paymentMethod || invoice.data.paymentMethod || 'EFT',
        paymentReference:
          latestPayment?.paymentNumber ||
          latestPayment?.paymentInternalId ||
          invoice.data.paymentReference ||
          '',
        invoiceStatus: newStatus,
        accountingPaid: willMarkPaid,
        updatedAt: nowIso,
      };

      operations.push(
        buildMergeRevertOp(invoice.ref.path, invoice.data, Object.keys(invoiceUpdatePayload))
      );
      batch.update(invoice.ref, invoiceUpdatePayload);
      opCount += 1;
      await commitIfFull();

      const leadRef = leadMirrorExists.get(invoice.path);
      if (leadRef) {
        operations.push(
          buildMergeRevertOp(
            leadRef.path,
            leadMirrorData.get(invoice.path) || invoice.data,
            Object.keys(invoiceUpdatePayload)
          )
        );
        batch.update(leadRef, invoiceUpdatePayload);
        opCount += 1;
        await commitIfFull();
      }

      const compId = invoice.ref.parent?.parent?.id;
      if (compId) {
        const diffs = computeInvoiceDiff(invoice.data, {
          ...invoice.data,
          ...invoiceUpdatePayload,
        });
        logInvoiceActivity(db, {
          companyId: compId,
          invoiceId: invoice.ref.id,
          type: 'Payment',
          source: 'bulk_import',
          notes: `Payment bulk import updated status to ${newStatus} (Paid $${Number(invoiceUpdatePayload.amountPaid || 0).toFixed(2)}).`,
          changes: diffs,
          author: 'Payment Bulk Import',
        }).catch(() => {});
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }

    // Cascade paid invoices to franchisee bill & ledger sync
    const paidComputations = invoiceComputations.filter((c) => c.willMarkPaid);
    let billsSyncedCount = 0;
    let billsSkippedCompanyOwnedCount = 0;

    if (paidComputations.length > 0) {
      const [servicesSnap, franchiseesSnap] = await Promise.all([
        db.collection('services').get(),
        db.collection('franchisees').get(),
      ]);
      const firestoreServices = servicesSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));
      const cachedFranchisees = franchiseesSnap.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      }));

      for (const comp of paidComputations) {
        const updatedInvoiceData = {
          ...comp.invoice.data,
          payments: comp.mergedPayments,
          amountPaidTotal: comp.amountPaidTotal,
          amountRemaining: comp.amountRemaining,
          paidAt: comp.latestPayment?.paymentDate || nowIso.slice(0, 10),
          paymentMethod:
            comp.latestPayment?.paymentMethod ||
            comp.invoice.data.paymentMethod ||
            'EFT',
          paymentReference:
            comp.latestPayment?.paymentNumber ||
            comp.latestPayment?.paymentInternalId ||
            comp.invoice.data.paymentReference ||
            '',
          invoiceStatus: comp.newStatus,
          accountingPaid: true,
        };

        const syncRes = await syncFranchiseeBillAndLedgerForInvoice(db, {
          invoiceId: comp.invoice.docId,
          invoiceData: updatedInvoiceData,
          companyDocRef: comp.invoice.companyDocRef,
          firestoreServices,
          cachedFranchisees,
          source: 'csv_import',
        });

        if (syncRes?.bill) {
          billsSyncedCount += 1;
        } else {
          billsSkippedCompanyOwnedCount += 1;
        }
      }
    }

    invalidateAccountingOverviewCache();

    const batchId = await recordImportBatch({
      importType: 'payments',
      fileName: String(body?.fileName || '').trim() || 'payments_import.csv',
      importedBy: auth.email || auth.uid || 'system',
      importedByEmail: auth.email || null,
      importedByUid: auth.uid || 'system',
      summary: {
        totalRows: rows.length,
        created: createdPaymentsCount,
        updated: updatedPaymentsCount,
        uniqueInvoices: invoiceComputations.length,
      },
      operations,
    });

    return NextResponse.json({
      dryRun: false,
      batchId,
      summary: {
        totalRows: rows.length,
        matchedRows,
        unmatchedRows: unmatched.length,
        uniqueInvoices: invoiceComputations.length,
        markedPaidCount: willMarkPaidCount,
        markedPartialCount: willMarkPartialCount,
        totalAmountMatched,
        billsSyncedCount,
        billsSkippedCompanyOwnedCount,
      },
      unmatched,
    });
  } catch (error: any) {
    console.error('[payments/bulk-import] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to bulk import customer payments.' },
      { status: 500 }
    );
  }
}
