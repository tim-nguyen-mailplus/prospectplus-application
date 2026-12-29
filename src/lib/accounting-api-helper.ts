import { NextRequest } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { validateExternalApiKey } from '@/lib/external-api-auth';

const db = getFirestore(adminApp);

const ALLOWED_ACCOUNTING_API_ROLES = new Set([
  'admin',
  'superadmin',
  'super_admin',
  'super admin',
  'super user',
  'owner',
  'finance',
  'finance_manager',
  'finance manager',
  'debt management',
  'debt_management',
  'operations',
  'operations manager',
  'manager',
  'sales manager',
]);

export interface AccountingApiActor {
  authorized: boolean;
  uid?: string;
  email?: string;
  viaApiKey?: boolean;
}

/**
 * Authorizes an accounting API request using either:
 * 1. External API key (`x-api-key`, `?api_key=`, or Bearer API key), or
 * 2. A verified Firebase ID token belonging to an admin/finance/operations role.
 */
export async function authorizeAccountingApiRequest(
  req: NextRequest
): Promise<AccountingApiActor> {
  // 1. Check API key or Bearer token against external API keys first
  const apiKeyHeader = req.headers.get('x-api-key') || req.headers.get('X-API-KEY');
  const url = new URL(req.url);
  const apiKeyQuery = url.searchParams.get('api_key') || url.searchParams.get('apiKey');
  if (apiKeyHeader || apiKeyQuery) {
    const valid = await validateExternalApiKey(req);
    return valid ? { authorized: true, viaApiKey: true, email: 'api-key' } : { authorized: false };
  }

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { authorized: false };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { authorized: false };
  }

  // Try Firebase ID token first
  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = decoded.uid;
    if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) {
      return { authorized: false };
    }
    if (SUPER_ADMIN_UIDS.includes(uid)) {
      return { authorized: true, uid, email: decoded.email };
    }
    const userDoc = await db.collection('users').doc(uid).get();
    const userData = userDoc.data() || {};
    const rolesToCheck = [
      userData.role,
      userData.activeRole,
      ...(Array.isArray(userData.assignedRoles) ? userData.assignedRoles : []),
    ]
      .filter(Boolean)
      .map((r) => String(r).trim().toLowerCase());

    if (rolesToCheck.some((r) => ALLOWED_ACCOUNTING_API_ROLES.has(r))) {
      return { authorized: true, uid, email: decoded.email };
    }
    return { authorized: false };
  } catch {
    // Fall back to checking if Bearer token is an external API key
    const valid = await validateExternalApiKey(req);
    return valid ? { authorized: true, viaApiKey: true, email: 'api-key' } : { authorized: false };
  }
}

export function round2(n: unknown): number {
  const num = Number(n);
  return Number((Number.isFinite(num) ? num : 0).toFixed(2));
}

export function getTodaySydneyIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function cleanDocRefId(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^#/, '');
}

export interface LocatedInvoice {
  ref: FirebaseFirestore.DocumentReference;
  companyDocRef: FirebaseFirestore.DocumentReference | null;
  companyId: string;
  data: Record<string, any>;
}

/**
 * Finds a customer invoice document in Firestore by companyId + invoiceId/docNumber/internalId,
 * or via collectionGroup('invoices') if companyId is omitted.
 */
export async function locateCustomerInvoice(params: {
  companyId?: string;
  invoiceId: string;
}): Promise<LocatedInvoice | null> {
  const cleanId = cleanDocRefId(params.invoiceId);
  const companyId = String(params.companyId || '').trim();
  if (!cleanId) return null;

  const matchesInvoice = (docId: string, data: Record<string, any>) => {
    const candidates = [
      docId,
      data.invoiceDocumentID,
      data.documentNumber,
      data.documentId,
      data.invoiceInternalID,
      data.internalId,
      data.internalid,
    ];
    return candidates.some((c) => c != null && cleanDocRefId(c) === cleanId);
  };

  if (companyId && companyId !== 'any') {
    const compRef = db.collection('companies').doc(companyId);
    const direct = await compRef.collection('invoices').doc(cleanId).get();
    if (direct.exists) {
      return {
        ref: direct.ref,
        companyDocRef: compRef,
        companyId,
        data: direct.data() || {},
      };
    }

    const snap = await compRef.collection('invoices').get();
    const found = snap.docs.find((d) => matchesInvoice(d.id, d.data() || {}));
    if (found) {
      return {
        ref: found.ref,
        companyDocRef: compRef,
        companyId,
        data: found.data() || {},
      };
    }
  }

  // Fallback: query collectionGroup('invoices') by indexed fields, then scan if needed
  const fieldQueries = ['invoiceDocumentID', 'documentNumber', 'invoiceInternalID', 'internalId'];
  for (const field of fieldQueries) {
    const qSnap = await db
      .collectionGroup('invoices')
      .where(field, '==', cleanId)
      .limit(5)
      .get()
      .catch(() => null);
    if (qSnap && !qSnap.empty) {
      const doc = qSnap.docs.find((d) => !d.ref.path.startsWith('leads/'));
      if (doc) {
        const compRef = doc.ref.parent?.parent || null;
        return {
          ref: doc.ref,
          companyDocRef: compRef,
          companyId: compRef?.id || companyId,
          data: doc.data() || {},
        };
      }
    }
  }

  return null;
}

/**
 * Re-aggregates a customer invoice's payments array and recalculates its
 * amountPaid, amountDue, status, and linked FranchiseeBill.
 */
export async function syncInvoicePaymentCascade(params: {
  invoice: LocatedInvoice;
  paymentEntry: {
    paymentId: string;
    internalId: string;
    paymentInternalId: string;
    paymentNumber: string;
    paymentDate: string;
    paymentMonth: string;
    paymentMethod: string;
    amountPaid: number;
    source: string;
    status?: string;
    notes?: string;
    updatedAt: string;
  };
  updatedBy?: string;
}) {
  const { resolveInvoiceCreditAndPaymentStatus, syncFranchiseeBillAndLedgerForInvoice } =
    await import('@/lib/accounting-server');

  const invData = params.invoice.data;
  const existingPayments: any[] = Array.isArray(invData.payments) ? [...invData.payments] : [];

  const idx = existingPayments.findIndex(
    (p) =>
      String(p?.paymentId || '') === params.paymentEntry.paymentId ||
      String(p?.internalId || '') === params.paymentEntry.paymentId
  );

  const isVoided = String(params.paymentEntry.status || '').toLowerCase() === 'voided';
  if (isVoided) {
    if (idx >= 0) existingPayments.splice(idx, 1);
  } else if (idx >= 0) {
    existingPayments[idx] = { ...existingPayments[idx], ...params.paymentEntry };
  } else {
    existingPayments.push(params.paymentEntry);
  }

  const totalPaid = round2(
    existingPayments.reduce((sum, p) => sum + Number(p?.amountPaid || 0), 0)
  );
  const invoiceTotalIncGst = round2(
    invData.totalAmount ?? invData.total ?? invData.amount ?? 0
  );
  const creditAmountTotalIncGst = round2(
    invData.creditMemoTotal ?? invData.creditTotal ?? 0
  );
  const isInvVoided = String(invData.status || '').toLowerCase() === 'voided';

  const resolved = resolveInvoiceCreditAndPaymentStatus({
    invoiceTotalIncGst,
    amountPaidTotal: totalPaid,
    creditAmountTotalIncGst,
    isVoided: isInvVoided,
  });

  const nowIso = new Date().toISOString();
  const latestPayment = existingPayments
    .slice()
    .sort((a, b) => String(b?.paymentDate || '').localeCompare(String(a?.paymentDate || '')))[0];

  const invoiceUpdates: Record<string, any> = {
    payments: existingPayments,
    amountPaid: totalPaid,
    amountDue: resolved.amountRemaining,
    netInvoiceTotalIncGst: resolved.netInvoiceTotalIncGst,
    status: resolved.status,
    accountingPaid: resolved.accountingPaid,
    paidAt: resolved.accountingPaid ? latestPayment?.paymentDate || nowIso : null,
    paymentDate: latestPayment?.paymentDate || null,
    paymentReference: latestPayment?.paymentNumber || null,
    updatedAt: nowIso,
  };

  await params.invoice.ref.set(invoiceUpdates, { merge: true });

  const mergedInvoice = { ...invData, ...invoiceUpdates };
  const cleanInvoiceId = cleanDocRefId(
    invData.invoiceDocumentID || invData.documentNumber || params.invoice.ref.id
  );

  await syncFranchiseeBillAndLedgerForInvoice(db, {
    invoiceId: cleanInvoiceId || params.invoice.ref.id,
    invoiceData: mergedInvoice,
    companyDocRef: params.invoice.companyDocRef,
  });

  return {
    totalPaid,
    amountDue: resolved.amountRemaining,
    status: resolved.status,
  };
}

/**
 * Updates the linked FranchiseeBill's billCredits summary array and net payable totals,
 * and writes the corresponding GL Journal Entry for a FranchiseeBillCredit.
 */
export async function syncBillCreditCascade(params: {
  billCredit: import('@/lib/accounting-types').FranchiseeBillCredit;
  billSnap: FirebaseFirestore.DocumentSnapshot | null;
}) {
  const { buildBillCreditJournalEntry } = await import('@/lib/accounting-server');
  const bc = params.billCredit;
  const nowIso = new Date().toISOString();

  let billSyncResult: Record<string, any> | null = null;
  let companyId = '';
  let customerId = '';
  let customerName = '';
  let linkedInvoiceId = bc.invoiceDocumentNumber || '';

  if (params.billSnap && params.billSnap.exists) {
    const billData = (params.billSnap.data() || {}) as import('@/lib/accounting-types').FranchiseeBill;
    companyId = billData.linkedCompanyId || '';
    customerId = billData.customerId || '';
    customerName = billData.customerName || '';
    linkedInvoiceId = billData.linkedInvoiceId || linkedInvoiceId;

    const existingCredits = Array.isArray(billData.billCredits) ? [...billData.billCredits] : [];
    const summary: import('@/lib/accounting-types').FranchiseeBillCreditSummary = {
      billCreditId: bc.id,
      billCreditInternalId: bc.billCreditInternalId,
      billCreditNumber: bc.billCreditNumber,
      creditDate: bc.creditDate,
      creditMonth: bc.creditMonth,
      linkedCreditMemoInternalId: bc.linkedCreditMemoInternalId,
      linkedCreditMemoNumber: bc.linkedCreditMemoNumber,
      linkedCreditMemoDocId: bc.linkedCreditMemoDocId,
      ...(bc.linkedFranchiseeInternalId
        ? { linkedFranchiseeInternalId: bc.linkedFranchiseeInternalId }
        : {}),
      amountExGst: bc.amountExGst,
      gstAmount: bc.gstAmount,
      amountIncGst: bc.amountIncGst,
      creditType: bc.creditType,
      lines: bc.lines,
    };

    const idx = existingCredits.findIndex(
      (c) =>
        c.billCreditId === bc.id ||
        (bc.billCreditInternalId && c.billCreditInternalId === bc.billCreditInternalId)
    );
    if (idx >= 0) {
      existingCredits[idx] = summary;
    } else {
      existingCredits.push(summary);
    }

    const billCreditTotalExGst = round2(
      existingCredits.reduce((s, c) => s + Number(c?.amountExGst || 0), 0)
    );
    const billCreditGstTotal = round2(
      existingCredits.reduce((s, c) => s + Number(c?.gstAmount || 0), 0)
    );
    const billCreditTotalIncGst = round2(
      existingCredits.reduce((s, c) => s + Number(c?.amountIncGst || 0), 0)
    );

    const netBillPayableExGst = round2(
      Math.max(0, Number(billData.billSubtotalExGst || 0) - billCreditTotalExGst)
    );
    const netBillPayableIncGst = round2(
      Math.max(0, Number(billData.billTotalIncGst || 0) - billCreditTotalIncGst)
    );
    const amountOutstandingIncGst = round2(
      Math.max(0, netBillPayableIncGst - Number(billData.amountPaidIncGst || 0))
    );

    const isFullyCredited =
      billCreditTotalIncGst > 0 &&
      billCreditTotalIncGst >= Number(billData.billTotalIncGst || 0) - 0.01;
    const hasPartialBillCredit = billCreditTotalIncGst > 0.01 && !isFullyCredited;

    const billUpdates: Record<string, any> = {
      billCredits: existingCredits,
      billCreditTotalExGst,
      billCreditGstTotal,
      billCreditTotalIncGst,
      netBillPayableExGst,
      netBillPayableIncGst,
      amountOutstandingIncGst,
      hasPartialBillCredit,
      ...(isFullyCredited ? { status: 'Credited' } : {}),
      updatedAt: nowIso,
    };

    await params.billSnap.ref.set(billUpdates, { merge: true });
    billSyncResult = {
      billId: params.billSnap.id,
      billCreditTotalIncGst,
      netBillPayableIncGst,
      amountOutstandingIncGst,
      status: isFullyCredited ? 'Credited' : billData.status,
    };
  }

  const je = buildBillCreditJournalEntry({
    billCreditDocId: bc.id,
    billCreditNumber: bc.billCreditNumber,
    creditDate: bc.creditDate,
    creditMonth: bc.creditMonth,
    linkedInvoiceId,
    linkedBillId: bc.linkedBillId,
    companyId,
    customerId,
    customerName,
    franchiseeId: bc.franchiseeId,
    franchiseeName: bc.franchiseeName,
    amountExGst: bc.amountExGst,
    gstAmount: bc.gstAmount,
    amountIncGst: bc.amountIncGst,
  });
  await db.collection('gl_journal_entries').doc(je.id).set(je, { merge: true });

  return { billSyncResult, journalEntryId: je.id };
}
