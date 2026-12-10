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
  CustomerCreditMemoLine,
  InvoiceCreditMemoSummary,
} from '@/lib/accounting-types';
import {
  cleanInvoiceDocNumber,
  isTaxableGstCode,
  normalizeDateIso,
} from '@/lib/credit-memo-import-utils';
import { createCreditMemoInNetSuite } from '@/services/netsuite-credit-memo-proxy';
import { computeInvoiceDiff, logInvoiceActivity } from '@/lib/invoice-activity-server';
import { isFuelSurchargeLineItem } from '@/lib/utils';
import { DEFAULT_SURCHARGES_AND_FEES } from '@/lib/surcharges-fees-types';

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

function getTodaySydneyIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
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

interface IncomingLineInput {
  itemId: string;
  itemName: string;
  quantity: number;
  rate: number;
  originalQuantity?: number;
  originalRate?: number;
  taxItem?: string;
  gstApplicable?: 'Yes' | 'No' | boolean;
}

export async function POST(req: NextRequest) {
  const auth = await isAuthorizedRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const companyId = String(body?.companyId || '').trim();
    const invoiceDocId = String(body?.invoiceDocId || '').trim();
    const memo = String(body?.memo || '').trim();
    const rawLines: IncomingLineInput[] = Array.isArray(body?.lines) ? body.lines : [];
    const rawFuelSurchargePercent = body?.fuelSurchargePercent;
    const fuelSurchargePercent =
      rawFuelSurchargePercent !== undefined &&
      rawFuelSurchargePercent !== null &&
      Number.isFinite(Number(rawFuelSurchargePercent))
        ? round2(Number(rawFuelSurchargePercent))
        : undefined;
    const fuelSurchargeSource =
      typeof body?.fuelSurchargeSource === 'string' && body.fuelSurchargeSource.trim()
        ? body.fuelSurchargeSource.trim()
        : undefined;

    if (!companyId || !invoiceDocId) {
      return NextResponse.json(
        { error: 'companyId and invoiceDocId are required.' },
        { status: 400 }
      );
    }

    if (rawLines.length === 0) {
      return NextResponse.json(
        { error: 'At least one credit memo line item is required.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();
    const invRef = db
      .collection('companies')
      .doc(companyId)
      .collection('invoices')
      .doc(invoiceDocId);
    const companyRef = db.collection('companies').doc(companyId);
    const fuelSurchargeRef = db.collection('surcharges_and_fees').doc('fuel_surcharge');

    const [invSnap, companySnap, fuelSurchargeSnap] = await Promise.all([
      invRef.get(),
      companyRef.get(),
      fuelSurchargeRef.get(),
    ]);

    const defaultFuelSurchargeId =
      DEFAULT_SURCHARGES_AND_FEES.find((s) => s.id === 'fuel_surcharge')?.netsuiteItemId || '10909';
    const fsData = fuelSurchargeSnap.exists ? fuelSurchargeSnap.data() : undefined;
    const rawFsNsId = String(fsData?.netsuiteItemId || '').trim();
    const fuelSurchargeNetSuiteId =
      rawFsNsId && /^\d+$/.test(rawFsNsId) ? rawFsNsId : defaultFuelSurchargeId;

    if (!invSnap.exists) {
      return NextResponse.json(
        { error: `Invoice not found at companies/${companyId}/invoices/${invoiceDocId}.` },
        { status: 404 }
      );
    }

    const invData = invSnap.data() || {};
    const companyData = companySnap.exists ? companySnap.data() || {} : {};

    const invoiceInternalId = String(
      invData.invoiceInternalId ||
        invData.invoiceInternalID ||
        invData.internalId ||
        (/^\d+$/.test(invoiceDocId) ? invoiceDocId : '')
    ).trim();

    if (!invoiceInternalId) {
      return NextResponse.json(
        {
          error:
            'This invoice does not have a NetSuite invoiceInternalId and cannot be credited via NetSuite.',
        },
        { status: 400 }
      );
    }

    // Validate lines, deduplicate check, and build NetSuite + Firestore line payloads
    const seenItemIds = new Set<string>();
    const nsLines: Array<{ itemId: string; qty?: string; rate?: string }> = [];
    const cmLines: CustomerCreditMemoLine[] = [];

    let lineCounter = 0;
    for (const line of rawLines) {
      const rawItemId = String(line?.itemId || '').trim();
      const itemName = String(line?.itemName || rawItemId).trim();
      const isFuelLine = isFuelSurchargeLineItem({
        itemId: rawItemId,
        itemName,
        service: itemName,
      });
      const itemId =
        isFuelLine && (!rawItemId || !/^\d+$/.test(rawItemId))
          ? fuelSurchargeNetSuiteId
          : rawItemId;
      const quantity = Number(line?.quantity);
      const rate = Number(line?.rate);

      if (!itemId) {
        return NextResponse.json(
          { error: `Line "${itemName || 'Unknown'}" is missing a NetSuite itemId.` },
          { status: 400 }
        );
      }

      if (seenItemIds.has(itemId)) {
        return NextResponse.json(
          {
            error: `Duplicate NetSuite itemId "${itemId}". Each invoice item can only be listed once.`,
          },
          { status: 400 }
        );
      }

      if (!Number.isFinite(quantity) || quantity <= 0) {
        continue;
      }

      if (!Number.isFinite(rate) || rate < 0) {
        return NextResponse.json(
          { error: `Invalid rate for item "${itemName}".` },
          { status: 400 }
        );
      }

      seenItemIds.add(itemId);
      lineCounter++;

      // Omit qty / rate when unchanged from original invoice line, per NetSuite API spec
      const nsLine: { itemId: string; qty?: string; rate?: string } = { itemId };
      const origQty =
        line.originalQuantity !== undefined ? Number(line.originalQuantity) : undefined;
      const origRate =
        line.originalRate !== undefined ? Number(line.originalRate) : undefined;

      if (origQty === undefined || !Number.isFinite(origQty) || Math.abs(quantity - origQty) > 0.0001) {
        nsLine.qty = String(quantity);
      }
      if (origRate === undefined || !Number.isFinite(origRate) || Math.abs(rate - origRate) > 0.0001) {
        nsLine.rate = rate.toFixed(2);
      }
      nsLines.push(nsLine);

      const resolvedTaxItem = (() => {
        if (line.taxItem && String(line.taxItem).trim()) {
          return String(line.taxItem).trim();
        }
        if (line.gstApplicable === 'No' || line.gstApplicable === false) {
          return 'GSTFR';
        }
        return 'GST';
      })();

      const amountExGst = round2(quantity * rate);
      const gstAmount = isTaxableGstCode(resolvedTaxItem) ? round2(amountExGst * 0.1) : 0;
      const amountIncGst = round2(amountExGst + gstAmount);

      cmLines.push({
        lineNumber: lineCounter,
        itemName,
        itemRate: round2(rate),
        quantity,
        amountExGst,
        taxItem: resolvedTaxItem,
        gstAmount,
        amountIncGst,
      });
    }

    if (nsLines.length === 0) {
      return NextResponse.json(
        { error: 'At least one line item with quantity > 0 is required.' },
        { status: 400 }
      );
    }

    // 1. Call NetSuite API FIRST. Only create Firestore docs if NetSuite succeeds.
    const nsRes = await createCreditMemoInNetSuite({
      invoiceId: invoiceInternalId,
      ...(memo ? { memo } : {}),
      lines: nsLines,
    });

    if (!nsRes.success || !nsRes.creditMemoCreated || !nsRes.creditMemoId) {
      return NextResponse.json(
        {
          error: nsRes.success
            ? 'NetSuite did not confirm credit memo creation.'
            : nsRes.error,
          rawResponse: nsRes.rawResponse,
        },
        { status: 502 }
      );
    }

    // 2. NetSuite succeeded -> construct canonical CustomerCreditMemo document
    const now = new Date().toISOString();
    const creditMemoInternalId = nsRes.creditMemoId;
    const creditMemoNumber =
      nsRes.creditMemoTranId || `CM-${creditMemoInternalId}`;
    const creditDate =
      normalizeDateIso(nsRes.creditDate) || getTodaySydneyIso();
    const creditMonth = creditDate.slice(0, 7);

    const cleanInvId =
      cleanInvoiceDocNumber(
        invData.documentNumber ||
          invData.invoiceDocumentID ||
          invData.invoiceNumber ||
          invoiceDocId
      ) || invoiceDocId;

    const deterministicId = `CM-${creditMemoInternalId}-${invoiceInternalId || cleanInvId}`;

    const amountExGst = round2(cmLines.reduce((s, l) => s + l.amountExGst, 0));
    const gstAmount = round2(cmLines.reduce((s, l) => s + l.gstAmount, 0));
    const amountIncGst = round2(amountExGst + gstAmount);

    const invTotal = getInvoiceTotalIncGst(invData);
    const creditType: 'Full' | 'Partial' =
      invTotal > 0 && amountIncGst >= invTotal - 0.01 ? 'Full' : 'Partial';

    const invoiceDocumentNumber = String(
      invData.documentNumber ||
        invData.invoiceDocumentID ||
        invData.invoiceNumber ||
        invData.tranId ||
        invoiceDocId
    ).trim();

    const customerInternalId = String(
      invData.customerInternalId ||
        invData.customerId ||
        companyData.netsuiteId ||
        companyData.internalid ||
        companyId
    ).trim();

    const companyName = String(
      invData.companyName ||
        invData.customerName ||
        companyData.companyName ||
        companyData.name ||
        ''
    ).trim();

    const franchiseeId = String(
      invData.franchiseeId || companyData.franchisee_id || companyData.franchiseeId || ''
    ).trim();

    const franchiseeName = String(
      invData.franchiseeName || companyData.franchisee || companyData.franchiseeName || ''
    ).trim();

    const batch = db.batch();

    // Link any pre-existing Bill Credits referencing this creditMemoInternalId
    const bcSnap = await db
      .collection('franchisee_bill_credits')
      .where('linkedCreditMemoInternalId', '==', creditMemoInternalId)
      .get()
      .catch(() => null);

    const linkedBillCreditIds: string[] = [];
    if (bcSnap && !bcSnap.empty) {
      for (const bcDoc of bcSnap.docs) {
        linkedBillCreditIds.push(bcDoc.id);
        batch.set(
          bcDoc.ref,
          {
            linkedCreditMemoDocId: deterministicId,
            linkedCreditMemoPath: `customer_credit_memos/${deterministicId}`,
            updatedAt: now,
          },
          { merge: true }
        );
      }
    }

    const cmDoc: CustomerCreditMemo = {
      id: deterministicId,
      internalId: creditMemoInternalId,
      creditMemoInternalId,
      creditMemoNumber,
      creditDate,
      creditMonth,
      ...(memo ? { memo } : {}),
      invoiceInternalId,
      invoiceDocumentNumber,
      linkedInvoiceId: invoiceDocId,
      linkedCompanyId: companyId,
      linkedInvoicePath: invRef.path,
      customerInternalId,
      companyName,
      franchiseeId,
      franchiseeName,
      amountExGst,
      gstAmount,
      amountIncGst,
      creditType,
      lines: cmLines,
      ...(fuelSurchargePercent !== undefined ? { fuelSurchargePercent } : {}),
      ...(fuelSurchargeSource ? { fuelSurchargeSource } : {}),
      linkedBillCreditIds,
      ...(amountIncGst > 0 ? { linkedJournalEntryId: `JE-${deterministicId}` } : {}),
      source: 'prospectplus_app',
      importedBy: auth.email || auth.uid || 'admin',
      createdAt: now,
      updatedAt: now,
    };

    batch.set(db.collection('customer_credit_memos').doc(deterministicId), cmDoc, {
      merge: true,
    });

    // 3. Post GL Journal Entry
    if (amountIncGst > 0) {
      const je = buildCreditMemoJournalEntry({
        creditMemoDocId: deterministicId,
        creditMemoNumber,
        creditDate,
        creditMonth,
        linkedInvoiceId: cleanInvId,
        linkedBillId: String(invData.linkedBillId || ''),
        companyId,
        customerId: customerInternalId,
        customerName: companyName,
        franchiseeId,
        franchiseeName,
        amountExGst,
        gstAmount,
        amountIncGst,
        lines: cmLines,
      });
      batch.set(db.collection('gl_journal_entries').doc(je.id), je, { merge: true });
    }

    // 4. Update parent invoice (+ leads mirror if present)
    const existingCMs: InvoiceCreditMemoSummary[] = Array.isArray(invData.creditMemos)
      ? [...invData.creditMemos]
      : [];
    const cmMap = new Map<string, InvoiceCreditMemoSummary>();
    for (const c of existingCMs) {
      if (c?.creditMemoId) cmMap.set(c.creditMemoId, c);
    }
    cmMap.set(deterministicId, {
      creditMemoId: deterministicId,
      creditMemoInternalId,
      creditMemoNumber,
      creditDate,
      creditMonth,
      ...(memo ? { memo } : {}),
      amountExGst,
      gstAmount,
      amountIncGst,
      creditType,
      lines: cmLines,
    });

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

    const existingPaid = round2(Number(invData.amountPaidTotal || 0));
    const resolved = resolveInvoiceCreditAndPaymentStatus({
      invoiceTotalIncGst: invTotal,
      amountPaidTotal: existingPaid,
      creditAmountTotalIncGst,
    });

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

    batch.update(invRef, invoicePatch);

    const leadInvRef = db
      .collection('leads')
      .doc(companyId)
      .collection('invoices')
      .doc(invoiceDocId);
    const leadSnap = await leadInvRef.get().catch(() => null);
    if (leadSnap?.exists) {
      batch.update(leadInvRef, invoicePatch);
    }

    await batch.commit();
    invalidateAccountingOverviewCache();
    invalidateCommissionCache();

    const cmDiffs = computeInvoiceDiff(invData, { ...invData, ...invoicePatch });
    await logInvoiceActivity(db, {
      companyId,
      invoiceId: invoiceDocId,
      type: 'Credit Memo',
      source: req.headers.get('x-api-key') ? 'api' : 'app_ui',
      notes: `Applied Credit Memo #${creditMemoNumber} ($${Number((cmDoc as any).totalAmountIncGst ?? (cmDoc as any).totalIncGst ?? 0).toFixed(2)} Inc GST).`,
      changes: cmDiffs,
      author: String((cmDoc as any).createdByName || (cmDoc as any).createdBy || 'Finance Team'),
      authorUid: (cmDoc as any).createdByUid ? String((cmDoc as any).createdByUid) : undefined,
    });

    return NextResponse.json({
      success: true,
      creditMemoId: creditMemoInternalId,
      creditMemoDocId: deterministicId,
      creditMemoNumber,
      creditMemo: cmDoc,
      invoicePatch: {
        creditMemos: mergedCMs,
        creditAmountTotalExGst,
        creditAmountGstTotal,
        creditAmountTotalIncGst,
        netInvoiceTotalIncGst: resolved.netInvoiceTotalIncGst,
        amountRemaining: resolved.amountRemaining,
        invoiceStatus: resolved.status,
        status: resolved.status,
        accountingPaid: resolved.accountingPaid,
      },
    });
  } catch (err: any) {
    console.error('[credit-memos/create] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
