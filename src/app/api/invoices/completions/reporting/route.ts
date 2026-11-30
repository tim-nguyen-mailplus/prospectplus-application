import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  mergeFranchiseeCompletions,
  type RawCompletionDoc,
  type RawFranchiseeDoc,
} from '@/lib/invoicing-completion-utils';
import {
  buildInvoicingReporting,
  type RawReportingCompany,
  type RawReportingInvoice,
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

function getDefaultBillingMonth(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || String(now.getFullYear());
  const month =
    parts.find((p) => p.type === 'month')?.value ||
    String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

const INVOICE_SELECT_FIELDS = [
  'companyId',
  'companyName',
  'franchisee',
  'franchiseeName',
  'franchiseeId',
  'invoiceDate',
  'billingMonth',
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
];

function parseMoney(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[$,\s]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

const COMPANY_SELECT_FIELDS = [
  'companyName',
  'franchisee',
  'franchiseeId',
  'status',
  'customerStatus',
  'customerSource',
  'campaign',
  'partnerProgram',
  'leadSource',
  'promoCode',
  'notes',
];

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
      : getDefaultBillingMonth();
    const franchiseeFilter = (searchParams.get('franchisee') || 'all').trim();

    const [yr, mo] = billingMonth.split('-');
    const unpaddedMo = String(parseInt(mo, 10));
    const db = getFirestore(adminApp);

    // Query invoices for billingMonth across ISO (YYYY-MM*) and AU (DD/MM/YYYY) date formats
    const invoiceQueries: Array<Promise<FirebaseFirestore.QuerySnapshot | null>> = [
      db
        .collectionGroup('invoices')
        .select(...INVOICE_SELECT_FIELDS)
        .where('billingMonth', '==', billingMonth)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...INVOICE_SELECT_FIELDS)
        .where('invoiceDate', '>=', `${yr}-${mo}`)
        .where('invoiceDate', '<=', `${yr}-${mo}\uf8ff`)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...INVOICE_SELECT_FIELDS)
        .where(
          'invoiceDate',
          'in',
          Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(2, '0')}/${mo}/${yr}`)
        )
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .select(...INVOICE_SELECT_FIELDS)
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
          .select(...INVOICE_SELECT_FIELDS)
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
          .select(...INVOICE_SELECT_FIELDS)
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
        companyMap.set(doc.id, { id: doc.id, ...(doc.data() as any) });
      }
    }
    if (companiesSnap) {
      for (const doc of companiesSnap.docs) {
        companyMap.set(doc.id, { id: doc.id, ...(doc.data() as any) });
      }
    }

    // Deduplicate invoices across companies vs leads mirror & overlapping queries (prefer companies/)
    const invoiceByKey = new Map<string, { isCompanyCol: boolean; inv: RawReportingInvoice }>();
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

        invoiceByKey.set(dedupeKey, {
          isCompanyCol,
          inv: {
            id: doc.id,
            companyId,
            companyName: d.companyName || undefined,
            franchisee: d.franchiseeName || d.franchisee || undefined,
            franchiseeId: d.franchiseeId || undefined,
            invoiceDate: d.invoiceDate || undefined,
            billingMonth: d.billingMonth || undefined,
            invoiceType: d.invoiceType || d.type || d.invoice_type || undefined,
            status: d.invoiceStatus || d.status || undefined,
            totalAmountIncGst: inc,
            totalAmountExGst: ex,
            partnerChannel: d.partnerChannel || undefined,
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

    const report = buildInvoicingReporting({
      billingMonth,
      completionRows,
      invoices: Array.from(invoiceByKey.values()).map((x) => x.inv),
      companies: Array.from(companyMap.values()),
      franchiseeFilter,
    });

    return NextResponse.json({
      success: true,
      report,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/completions/reporting] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to generate invoicing report' },
      { status: 500 }
    );
  }
}
