import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { getInvoiceLineItems } from '@/lib/utils';
import {
  getDefaultCompletionBillingMonth,
  mergeFranchiseeCompletions,
  type RawCompletionDoc,
  type RawFranchiseeDoc,
} from '@/lib/invoicing-completion-utils';
import {
  scopeCompletedFranchiseeInvoicesForExport,
  type RawExportableInvoice,
  type RawReportingCompany,
} from '@/lib/invoicing-completion-reporting';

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
]);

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

    const userDoc = await getFirestore(adminApp).collection('users').doc(uid).get();
    const userData = userDoc.data();
    const role = String(userData?.activeRole || userData?.role || '')
      .toLowerCase()
      .trim();
    if (ALLOWED_ROLES.has(role)) return true;

    const assignedRoles = Array.isArray(userData?.assignedRoles)
      ? userData.assignedRoles.map((r: unknown) => String(r).toLowerCase().trim())
      : [];
    return assignedRoles.some((r: string) => ALLOWED_ROLES.has(r));
  } catch {
    return false;
  }
}

function parseMoney(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[$,\s]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function formatCreationDate(rawVal: unknown, docCreateTime?: FirebaseFirestore.Timestamp): string {
  let date: Date | null = null;
  if (rawVal && typeof (rawVal as any)?.toDate === 'function') {
    date = (rawVal as any).toDate();
  } else if (typeof rawVal === 'string' && rawVal.trim()) {
    const parsed = new Date(rawVal.trim());
    if (!Number.isNaN(parsed.getTime())) {
      date = parsed;
    } else {
      return rawVal.trim();
    }
  } else if (docCreateTime && typeof docCreateTime.toDate === 'function') {
    date = docCreateTime.toDate();
  }

  if (!date || Number.isNaN(date.getTime())) return '';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const y = parts.find((p) => p.type === 'year')?.value || '';
  const m = parts.find((p) => p.type === 'month')?.value || '';
  const d = parts.find((p) => p.type === 'day')?.value || '';
  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

const INVOICE_EXPORT_SELECT_FIELDS = [
  'companyId',
  'companyName',
  'customerName',
  'franchisee',
  'franchiseeName',
  'franchiseeId',
  'invoiceDocumentID',
  'invoiceInternalID',
  'documentId',
  'documentNumber',
  'invoiceNumber',
  'invoiceNum',
  'tranId',
  'invoiceDate',
  'tranDate',
  'trandate',
  'billingMonth',
  'createdAt',
  'invoiceType',
  'type',
  'invoice_type',
  'status',
  'invoiceStatus',
  'invoiceTotal',
  'totalIncGst',
  'subtotal',
  'subtotalExGst',
  'totalAmountIncGst',
  'totalAmountExGst',
  'totalAmount',
  'amount',
  'partnerChannel',
  'items',
  'lineItems',
  'invoiceItems',
  'lines',
  'itemLines',
  'products',
  'services',
  'adminFeeRows',
  'includeFuelSurcharge',
  'fuelSurchargeAmount',
  'fuelSurchargePercent',
];

const COMPANY_SELECT_FIELDS = [
  'companyName',
  'company',
  'name',
  'franchisee',
  'franchiseeId',
  'customerSource',
  'campaign',
  'partnerProgram',
  'leadSource',
  'promoCode',
  'notes',
];

function parseMultiParam(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function GET(req: NextRequest) {
  try {
    const authorized = await isAuthorizedRequest(req);
    if (!authorized) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin, Finance, or Finance Manager access required.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const rawMonth = (searchParams.get('billingMonth') || '').trim();
    const billingMonth = /^\d{4}-\d{2}$/.test(rawMonth)
      ? rawMonth
      : getDefaultCompletionBillingMonth().yearMonth;
    const franchiseeFilter = (searchParams.get('franchisee') || 'all').trim();
    const franchiseesFilter = parseMultiParam(searchParams.get('franchisees'));
    const partnerPrograms = parseMultiParam(searchParams.get('partnerPrograms'));
    const invoiceTypes = parseMultiParam(searchParams.get('invoiceTypes'));

    const [yr, mo] = billingMonth.split('-');
    const unpaddedMo = String(parseInt(mo, 10));
    const db = getFirestore(adminApp);

    const invoiceQueries: Array<Promise<FirebaseFirestore.QuerySnapshot | null>> = [
      db
        .collectionGroup('invoices')
        .select(...INVOICE_EXPORT_SELECT_FIELDS)
        .where('billingMonth', '==', billingMonth)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...INVOICE_EXPORT_SELECT_FIELDS)
        .where('invoiceDate', '>=', `${yr}-${mo}`)
        .where('invoiceDate', '<=', `${yr}-${mo}\uf8ff`)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...INVOICE_EXPORT_SELECT_FIELDS)
        .where(
          'invoiceDate',
          'in',
          Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(2, '0')}/${mo}/${yr}`)
        )
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...INVOICE_EXPORT_SELECT_FIELDS)
        .where(
          'invoiceDate',
          'in',
          [`31/${mo}/${yr}`, ...Array.from({ length: 9 }, (_, i) => `${i + 1}/${mo}/${yr}`)]
        )
        .get()
        .catch(() => null),
    ];

    if (unpaddedMo !== mo) {
      invoiceQueries.push(
        db
          .collectionGroup('invoices')
          .select(...INVOICE_EXPORT_SELECT_FIELDS)
          .where(
            'invoiceDate',
            'in',
            Array.from(
              { length: 30 },
              (_, i) => `${String(i + 1).padStart(2, '0')}/${unpaddedMo}/${yr}`
            )
          )
          .get()
          .catch(() => null),
        db
          .collectionGroup('invoices')
          .select(...INVOICE_EXPORT_SELECT_FIELDS)
          .where(
            'invoiceDate',
            'in',
            [
              `31/${unpaddedMo}/${yr}`,
              ...Array.from({ length: 9 }, (_, i) => `${i + 1}/${unpaddedMo}/${yr}`),
            ]
          )
          .get()
          .catch(() => null)
      );
    }

    const [compSnap, franchSnap, companiesSnap, leadsSnap, ...invSnaps] = await Promise.all([
      db
        .collection('franchisee_invoicing_completions')
        .where('billingMonth', '==', billingMonth)
        .get(),
      db
        .collection('franchisees')
        .select('internalId', 'name', 'state', 'status', 'isInactive')
        .get(),
      db.collection('companies').select(...COMPANY_SELECT_FIELDS).get().catch(() => null),
      db.collection('leads').select(...COMPANY_SELECT_FIELDS).get().catch(() => null),
      ...invoiceQueries,
    ]);

    const completions: RawCompletionDoc[] = compSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<RawCompletionDoc, 'id'>),
    }));

    const franchisees: RawFranchiseeDoc[] = franchSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<RawFranchiseeDoc, 'id'>),
    }));

    const companyMap = new Map<string, RawReportingCompany>();
    if (leadsSnap) {
      for (const doc of leadsSnap.docs) {
        const data = doc.data() as Record<string, any>;
        companyMap.set(doc.id, {
          id: doc.id,
          companyName: data.companyName || data.company || data.name || undefined,
          franchisee: data.franchisee || undefined,
          franchiseeId: data.franchiseeId || undefined,
          customerSource: data.customerSource || undefined,
          campaign: data.campaign || undefined,
          partnerProgram: data.partnerProgram || undefined,
          leadSource: data.leadSource || undefined,
          promoCode: data.promoCode || undefined,
          notes: data.notes || undefined,
        });
      }
    }
    if (companiesSnap) {
      for (const doc of companiesSnap.docs) {
        const data = doc.data() as Record<string, any>;
        companyMap.set(doc.id, {
          id: doc.id,
          companyName: data.companyName || data.company || data.name || undefined,
          franchisee: data.franchisee || undefined,
          franchiseeId: data.franchiseeId || undefined,
          customerSource: data.customerSource || undefined,
          campaign: data.campaign || undefined,
          partnerProgram: data.partnerProgram || undefined,
          leadSource: data.leadSource || undefined,
          promoCode: data.promoCode || undefined,
          notes: data.notes || undefined,
        });
      }
    }

    // Deduplicate invoices across companies vs leads mirror & overlapping queries (prefer companies/)
    const invoiceByKey = new Map<string, { isCompanyCol: boolean; inv: RawExportableInvoice }>();
    for (const snap of invSnaps) {
      if (!snap) continue;
      for (const doc of snap.docs) {
        const d = doc.data() as Record<string, any>;
        const parentDoc = doc.ref.parent.parent;
        const parentCol = parentDoc?.parent?.id || '';
        const companyId = String(d.companyId || parentDoc?.id || '').trim();
        const isCompanyCol = parentCol === 'companies';
        const dedupeKey = `${companyId}::${doc.id}`;

        const existing = invoiceByKey.get(dedupeKey);
        if (existing && existing.isCompanyCol && !isCompanyCol) continue;

        const inc = parseMoney(
          d.invoiceTotal ?? d.totalIncGst ?? d.totalAmountIncGst ?? d.totalAmount ?? d.amount ?? 0
        );
        const rawEx = d.subtotalExGst ?? d.subtotal ?? d.totalAmountExGst;
        const ex = rawEx != null ? parseMoney(rawEx) : inc ? inc / 1.1 : 0;

        const invoiceNumber = String(
          d.invoiceDocumentID ||
            d.documentNumber ||
            d.invoiceNumber ||
            d.tranId ||
            d.documentId ||
            d.invoiceNum ||
            doc.id
        ).trim();

        const lineItems = getInvoiceLineItems(d);

        invoiceByKey.set(dedupeKey, {
          isCompanyCol,
          inv: {
            id: doc.id,
            invoiceNumber,
            companyId,
            companyName: d.companyName || d.customerName || undefined,
            franchisee: d.franchiseeName || d.franchisee || undefined,
            franchiseeId: d.franchiseeId || undefined,
            createdAt: formatCreationDate(d.createdAt, doc.createTime),
            invoiceDate: String(d.invoiceDate || d.tranDate || d.trandate || '').trim() || undefined,
            billingMonth: d.billingMonth || undefined,
            invoiceType: d.invoiceType || d.type || d.invoice_type || undefined,
            status: d.invoiceStatus || d.status || undefined,
            totalAmountIncGst: inc,
            totalAmountExGst: ex,
            partnerChannel: d.partnerChannel || undefined,
            lineItems,
          },
        });
      }
    }

    const completionRows = mergeFranchiseeCompletions(
      completions,
      franchisees,
      [],
      billingMonth
    );

    const invoices = scopeCompletedFranchiseeInvoicesForExport({
      completionRows,
      invoices: Array.from(invoiceByKey.values()).map((x) => x.inv),
      companies: Array.from(companyMap.values()),
      franchiseeFilter,
      franchisees: franchiseesFilter,
      partnerPrograms,
      invoiceTypes,
    });

    const lineItemCount = invoices.reduce(
      (sum, inv) => sum + (inv.lineItems.length > 0 ? inv.lineItems.length : 1),
      0
    );

    return NextResponse.json({
      success: true,
      billingMonth,
      invoiceCount: invoices.length,
      lineItemCount,
      invoices,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/completions/export-invoices] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to export completed franchisee invoices' },
      { status: 500 }
    );
  }
}
