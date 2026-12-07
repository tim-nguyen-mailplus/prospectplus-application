import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { getInvoiceLineItems } from '@/lib/utils';
import type { InvoiceCreditMemoSummary } from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES = new Set([
  'admin',
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
  'finance',
  'finance manager',
  'finance_manager',
  'finanace manager',
  'debt management',
  'debt_management',
  'debt-management',
]);

export type InvoiceCanonicalStatus = 'Open' | 'Partial' | 'Credited' | 'Paid' | 'Voided';

export interface SearchableInvoiceItem {
  docId: string;
  companyId: string;
  invoiceNumber: string;
  invoiceInternalId: string;
  companyName: string;
  accountNumber: string;
  franchiseeId: string;
  franchiseeName: string;
  invoiceDate: string;
  startDate?: string;
  dueDate: string;
  fuelSurchargePercent?: number;
  effectiveTerms: string;
  termsSource: 'customer' | 'invoice' | 'default';
  daysOverdue: number;
  totalAmountIncGst: number;
  totalAmountExGst: number;
  gstAmount: number;
  creditedAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: InvoiceCanonicalStatus;
  creditMemos: InvoiceCreditMemoSummary[];
  lineItems: any[];
}

async function isAuthorizedRequest(req: NextRequest): Promise<boolean> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;

  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = decoded.uid;
    if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) return false;
    if (SUPER_ADMIN_UIDS.includes(uid)) return true;

    const userDoc = await adminApp.firestore().collection('users').doc(uid).get();
    const userData = userDoc.data();
    const role = String(userData?.activeRole || userData?.role || '').toLowerCase().trim();
    return ALLOWED_ROLES.has(role);
  } catch {
    return false;
  }
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function parseAmount(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[$,\s]/g, '').trim();
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toIsoDate(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return '';
  }
  if (typeof val.toDate === 'function') {
    try {
      return val.toDate().toISOString().slice(0, 10);
    } catch {
      return '';
    }
  }
  if (typeof val.seconds === 'number' || typeof val._seconds === 'number') {
    const secs = Number(val.seconds ?? val._seconds ?? 0);
    return new Date(secs * 1000).toISOString().slice(0, 10);
  }
  return '';
}

function parseTermsDays(rawTerms: string): number {
  const lower = rawTerms.toLowerCase();
  if (lower.includes('receipt') || lower.includes('immediate') || lower.includes('cod')) {
    return 0;
  }
  const match = lower.match(/\d+/);
  if (match) {
    const parsed = parseInt(match[0], 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return 15;
}

function deriveDueDate(invoiceDateIso: string, terms: string): string {
  if (!invoiceDateIso) return '';
  const parsed = new Date(`${invoiceDateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  const days = parseTermsDays(terms);
  const due = new Date(parsed.getTime() + days * 86400000);
  return due.toISOString().slice(0, 10);
}

function getSydneyTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function resolveCanonicalStatus(params: {
  rawStatus: string;
  totalIncGst: number;
  creditedAmount: number;
  paidAmount: number;
  isPaidFlag: boolean;
}): InvoiceCanonicalStatus {
  const lower = params.rawStatus.toLowerCase().trim();
  if (lower === 'voided' || lower === 'void') return 'Voided';

  if (
    lower === 'credited' ||
    (params.totalIncGst > 0 && params.creditedAmount >= params.totalIncGst - 0.01)
  ) {
    return 'Credited';
  }

  const remainingAfterCredit = Math.max(0, round2(params.totalIncGst - params.creditedAmount));
  if (
    params.isPaidFlag ||
    lower === 'paid' ||
    lower === 'paid in full' ||
    (params.totalIncGst > 0 && params.paidAmount >= remainingAfterCredit - 0.01 && remainingAfterCredit > 0)
  ) {
    return 'Paid';
  }

  if (params.creditedAmount > 0.01 || params.paidAmount > 0.01 || lower.includes('partial')) {
    return 'Partial';
  }

  return 'Open';
}

function getWindowCutoffDate(windowParam: string): { from: string; to: string } {
  const now = new Date();
  const sydneyToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

  if (windowParam === 'all') return { from: '', to: '' };

  if (windowParam === 'this_month') {
    return { from: `${sydneyToday.slice(0, 7)}-01`, to: sydneyToday };
  }

  if (windowParam === 'last_month') {
    const [y, m] = sydneyToday.split('-').map(Number);
    const firstOfLastMonth = new Date(Date.UTC(y, m - 2, 1));
    const lastOfLastMonth = new Date(Date.UTC(y, m - 1, 0));
    return {
      from: firstOfLastMonth.toISOString().slice(0, 10),
      to: lastOfLastMonth.toISOString().slice(0, 10),
    };
  }

  const days = windowParam === '90d' ? 90 : 60;
  const cutoff = new Date(now.getTime() - days * 86400000);
  return { from: cutoff.toISOString().slice(0, 10), to: '' };
}

export async function GET(req: NextRequest) {
  const authorized = await isAuthorizedRequest(req);
  if (!authorized) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const statusFilter = (searchParams.get('status') || 'all').trim().toLowerCase();
    const franchiseeFilter = (searchParams.get('franchiseeId') || 'all').trim();
    const windowParam = (searchParams.get('window') || 'all').trim();
    const customFrom = (searchParams.get('dateFrom') || '').trim();
    const customTo = (searchParams.get('dateTo') || '').trim();
    const limitParam = Math.min(1500, Math.max(20, Number(searchParams.get('limit') || 300)));

    const db = adminApp.firestore();
    const cgSnap = await db.collectionGroup('invoices').limit(2500).get();

    // Collect companyIds from parent paths (`companies/{companyId}/invoices/{docId}`)
    const companyIdsToLoad = new Set<string>();
    const rawDocs: Array<{ docId: string; companyId: string; data: Record<string, any> }> = [];

    for (const docSnap of cgSnap.docs) {
      const parentCol = docSnap.ref.parent.parent?.parent?.id;
      const companyId = docSnap.ref.parent.parent?.id || '';
      // Prefer canonical `companies/{companyId}/invoices` over `leads` mirror to avoid duplicates
      if (parentCol && parentCol !== 'companies') continue;

      const data = docSnap.data() || {};
      rawDocs.push({ docId: docSnap.id, companyId, data });
      if (companyId) {
        companyIdsToLoad.add(companyId);
      }
    }

    const companyMap = new Map<string, Record<string, any>>();
    const companyIdsArr = Array.from(companyIdsToLoad);
    for (let i = 0; i < companyIdsArr.length; i += 250) {
      const chunk = companyIdsArr.slice(i, i + 250);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs);
      for (const s of snaps) {
        if (s.exists) companyMap.set(s.id, s.data() || {});
      }
    }

    const sydneyToday = getSydneyTodayIso();
    const { from: presetFrom, to: presetTo } = getWindowCutoffDate(windowParam);
    const windowFrom = windowParam === 'custom' ? customFrom : presetFrom;
    const windowTo = windowParam === 'custom' ? customTo : presetTo;
    const franchiseeSet = new Map<string, string>();
    const matched: SearchableInvoiceItem[] = [];

    for (const { docId, companyId, data } of rawDocs) {
      const comp = companyMap.get(companyId) || {};
      const invoiceNumber = String(
        data.documentNumber ||
          data.invoiceDocumentID ||
          data.invoiceNumber ||
          data.tranId ||
          docId
      ).trim();
      const invoiceInternalId = String(
        data.invoiceInternalId || data.invoiceInternalID || data.internalId || ''
      ).trim();
      const companyName = String(
        data.companyName ||
          data.customerName ||
          comp.companyName ||
          comp.company ||
          comp.name ||
          'Unknown Customer'
      ).trim();
      const accountNumber = String(
        data.accountNumber || data.customerEntityId || comp.accountNumber || comp.entityId || ''
      ).trim();
      const franchiseeId = String(data.franchiseeId || comp.franchisee_id || '').trim();
      const franchiseeName = String(
        data.franchiseeName || comp.franchisee || comp.franchiseeName || franchiseeId || 'Unassigned'
      ).trim();

      if (franchiseeId || franchiseeName) {
        const key = franchiseeId || franchiseeName;
        if (!franchiseeSet.has(key)) {
          franchiseeSet.set(key, franchiseeName);
        }
      }

      const invoiceDate = toIsoDate(
        data.invoiceDate || data.tranDate || data.trandate || data.createdAt
      );

      // Customer terms take precedence over invoice-level terms
      const customerTerms = String(
        comp.customerInvoiceTerms ||
          comp.invoiceTerms ||
          comp.paymentTerms ||
          data.customerInvoiceTerms ||
          ''
      ).trim();
      const invoiceTerms = String(
        data.invoiceTerms || data.paymentTerms || data.terms || ''
      ).trim();
      const effectiveTerms = customerTerms || invoiceTerms || 'Net 15 Days';
      const termsSource: 'customer' | 'invoice' | 'default' = customerTerms
        ? 'customer'
        : invoiceTerms
          ? 'invoice'
          : 'default';

      const dueDate = toIsoDate(data.dueDate) || deriveDueDate(invoiceDate, effectiveTerms);

      // Apply date window (custom date range applies even when searching; presets apply when set)
      if (windowFrom && (!invoiceDate || invoiceDate < windowFrom)) continue;
      if (windowTo && (!invoiceDate || invoiceDate > windowTo)) continue;

      const lineItems = getInvoiceLineItems(data as any);

      const totalAmountExGst = round2(
        parseAmount(data.totalAmountExGst ?? data.amountExGst ?? data.subtotal ?? 0)
      );
      const parsedTax = round2(parseAmount(data.gstAmount ?? data.taxTotal ?? 0));
      let totalAmountIncGst = round2(
        parseAmount(
          data.totalAmountIncGst ??
            data.totalIncGst ??
            data.invoiceTotal ??
            data.totalAmount ??
            data.amountIncGst ??
            data.total ??
            (totalAmountExGst > 0 ? totalAmountExGst + parsedTax : 0)
        )
      );

      if (totalAmountIncGst <= 0 && lineItems.length > 0) {
        totalAmountIncGst = round2(
          lineItems.reduce((sum, item: any) => {
            const lineAmt = parseAmount(item.totalAmount ?? Number(item.qty || 1) * Number(item.rate || 0));
            const isTaxFree =
              item.gstApplicable === 'No' ||
              item.gstApplicable === false ||
              String(item.taxItem || '').toUpperCase() === 'GSTFR';
            return sum + (isTaxFree ? lineAmt : lineAmt * 1.1);
          }, 0)
        );
      }

      const gstAmount =
        parsedTax > 0
          ? parsedTax
          : round2(Math.max(0, totalAmountIncGst - totalAmountExGst));

      const creditMemos: InvoiceCreditMemoSummary[] = Array.isArray(data.creditMemos)
        ? data.creditMemos
        : [];
      const creditedFromList = round2(
        creditMemos.reduce((sum, cm) => sum + parseAmount(cm?.amountIncGst), 0)
      );
      const creditedAmount = round2(
        Math.max(
          parseAmount(data.creditedAmount ?? data.creditAmountTotalIncGst ?? 0),
          creditedFromList
        )
      );
      const paidAmount = round2(
        parseAmount(data.paidAmount ?? data.amountPaidTotal ?? data.amountPaid ?? 0)
      );
      const isPaidFlag = Boolean(data.isPaid || data.accountingPaid);
      const status = resolveCanonicalStatus({
        rawStatus: String(data.invoiceStatus || data.status || 'Open'),
        totalIncGst: totalAmountIncGst,
        creditedAmount,
        paidAmount,
        isPaidFlag,
      });

      const explicitRemaining =
        data.amountRemaining !== undefined && data.amountRemaining !== null
          ? parseAmount(data.amountRemaining)
          : null;

      const balanceDue =
        status === 'Paid' || status === 'Credited' || status === 'Voided'
          ? 0
          : explicitRemaining !== null && creditedAmount === 0 && paidAmount === 0
            ? round2(Math.max(0, explicitRemaining))
            : Math.max(0, round2(totalAmountIncGst - creditedAmount - paidAmount));

      // Search filter (matches invoice fields, customer/account, and embedded credit memos)
      if (q) {
        const cmHaystack = creditMemos
          .map((cm) =>
            [
              cm?.creditMemoNumber,
              cm?.creditMemoInternalId,
              cm?.creditMemoId,
              cm?.memo,
            ]
              .filter(Boolean)
              .join(' ')
          )
          .join(' ');
        const haystack = `${invoiceNumber} ${invoiceInternalId} ${docId} ${companyName} ${accountNumber} ${cmHaystack}`.toLowerCase();
        if (!haystack.includes(q)) continue;
      }

      // Status filter
      if (statusFilter === 'has_credits') {
        if (creditedAmount <= 0.01 && creditMemos.length === 0) continue;
      } else if (statusFilter !== 'all' && status.toLowerCase() !== statusFilter) {
        continue;
      }

      // Franchisee filter
      if (
        franchiseeFilter !== 'all' &&
        franchiseeId !== franchiseeFilter &&
        franchiseeName !== franchiseeFilter
      ) {
        continue;
      }

      const daysOverdue =
        balanceDue > 0.01 && dueDate && dueDate < sydneyToday
          ? Math.max(
              0,
              Math.floor(
                (new Date(`${sydneyToday}T00:00:00Z`).getTime() -
                  new Date(`${dueDate}T00:00:00Z`).getTime()) /
                  86400000
              )
            )
          : 0;

      matched.push({
        docId,
        companyId,
        invoiceNumber,
        invoiceInternalId,
        companyName,
        accountNumber,
        franchiseeId,
        franchiseeName,
        invoiceDate,
        startDate: toIsoDate(data.startDate || data.billingPeriodStart) || undefined,
        dueDate,
        ...(data.fuelSurchargePercent !== undefined &&
        data.fuelSurchargePercent !== null &&
        !Number.isNaN(Number(data.fuelSurchargePercent))
          ? { fuelSurchargePercent: Number(Number(data.fuelSurchargePercent).toFixed(2)) }
          : {}),
        effectiveTerms,
        termsSource,
        daysOverdue,
        totalAmountIncGst,
        totalAmountExGst,
        gstAmount,
        creditedAmount,
        paidAmount,
        balanceDue,
        status,
        creditMemos,
        lineItems,
      });
    }

    // Default sort: invoicing date from old to new
    matched.sort((a, b) =>
      (a.invoiceDate || '9999-12-31').localeCompare(b.invoiceDate || '9999-12-31')
    );

    let totalInvoicedIncGst = 0;
    let totalCreditedIncGst = 0;
    let totalBalanceDue = 0;
    let openCount = 0;
    let partialCount = 0;
    let creditedCount = 0;

    for (const inv of matched) {
      totalInvoicedIncGst += inv.totalAmountIncGst;
      totalCreditedIncGst += inv.creditedAmount;
      totalBalanceDue += inv.balanceDue;
      if (inv.status === 'Open') openCount++;
      if (inv.status === 'Partial') partialCount++;
      if (inv.creditedAmount > 0) creditedCount++;
    }

    const franchisees = Array.from(franchiseeSet.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));

    return NextResponse.json({
      success: true,
      invoices: matched.slice(0, limitParam),
      totalMatched: matched.length,
      hasMore: matched.length > limitParam,
      franchisees,
      summary: {
        totalCount: matched.length,
        openCount,
        partialCount,
        creditedCount,
        totalInvoicedIncGst: round2(totalInvoicedIncGst),
        totalCreditedIncGst: round2(totalCreditedIncGst),
        totalBalanceDue: round2(totalBalanceDue),
      },
    });
  } catch (err: any) {
    console.error('[api/invoices/search] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to search invoices.' },
      { status: 500 }
    );
  }
}
