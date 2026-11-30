import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  mergeFranchiseeCompletions,
  enrichRowsWithCsCancellationStatus,
  computeCompletionSummary,
  getSortedFranchiseeNames,
  type RawCompletionDoc,
  type RawCsCancellationRecord,
  type RawFranchiseeDoc,
  type RawReminderDoc,
} from '@/lib/invoicing-completion-utils';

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

function toIsoOrNull(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof (val as any)?.toDate === 'function') {
    return (val as any).toDate().toISOString();
  }
  return null;
}

function mapCsDoc(id: string, data: Record<string, any>): RawCsCancellationRecord {
  return {
    id,
    leadId: data.leadId || null,
    prospectPlusId: data.prospectPlusId || null,
    companyName: data.companyName || null,
    billingMonth: data.billingMonth || null,
    status: data.status || null,
    requestType: data.requestType || null,
    scheduledCancellationDate: data.scheduledCancellationDate || null,
    serviceCancelledOnDate: data.serviceCancelledOnDate || null,
    serviceCancelledBy: data.serviceCancelledBy || null,
    cancelledAt: toIsoOrNull(data.cancelledAt),
    cancelledBy: data.cancelledBy || null,
    savedDate: data.savedDate || null,
    saveStrategy: data.saveStrategy || null,
    processedBy: data.processedBy || null,
    assignedTo: data.assignedTo || null,
    updatedAt: toIsoOrNull(data.updatedAt),
  };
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
      : getDefaultBillingMonth();

    const db = getFirestore(adminApp);

    const [compSnap, franchSnap, remSnap, cancelMonthSnap, csReqMonthSnap] = await Promise.all([
      db
        .collection('franchisee_invoicing_completions')
        .where('billingMonth', '==', billingMonth)
        .get(),
      db
        .collection('franchisees')
        .select('internalId', 'name', 'state', 'status', 'isInactive')
        .get(),
      db
        .collection('franchisee_invoicing_reminders')
        .where('billingMonth', '==', billingMonth)
        .get()
        .catch(() => null),
      db
        .collection('cancellations')
        .where('billingMonth', '==', billingMonth)
        .get()
        .catch(() => null),
      db
        .collection('cs_requests')
        .where('billingMonth', '==', billingMonth)
        .get()
        .catch(() => null),
    ]);

    const completions: RawCompletionDoc[] = compSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<RawCompletionDoc, 'id'>),
    }));

    const franchisees: RawFranchiseeDoc[] = franchSnap.docs.map((doc) => ({
      id: doc.id,
      ...(doc.data() as Omit<RawFranchiseeDoc, 'id'>),
    }));

    const reminders: RawReminderDoc[] = remSnap
      ? remSnap.docs.map((doc) => ({
          id: doc.id,
          ...(doc.data() as Omit<RawReminderDoc, 'id'>),
        }))
      : [];

    const csRecords: RawCsCancellationRecord[] = [
      ...(cancelMonthSnap ? cancelMonthSnap.docs.map((d) => mapCsDoc(d.id, d.data())) : []),
      ...(csReqMonthSnap ? csReqMonthSnap.docs.map((d) => mapCsDoc(d.id, d.data())) : []),
    ];

    const mergedRows = mergeFranchiseeCompletions(completions, franchisees, reminders, billingMonth);

    // Fallback: if any cancelled customer has no month-scoped CS record yet, look up by leadId
    const matchedLeadIds = new Set(
      csRecords.map((r) => String(r.leadId || '').trim()).filter(Boolean)
    );
    const unmatchedCompanyIds = Array.from(
      new Set(
        mergedRows
          .flatMap((r) => r.cancelledCustomers)
          .map((c) => String(c.companyId || '').trim())
          .filter((id) => id && !matchedLeadIds.has(id))
      )
    );

    if (unmatchedCompanyIds.length > 0) {
      for (let i = 0; i < unmatchedCompanyIds.length; i += 30) {
        const chunk = unmatchedCompanyIds.slice(i, i + 30);
        const fallbackSnap = await db
          .collection('cancellations')
          .where('leadId', 'in', chunk)
          .get()
          .catch(() => null);
        if (fallbackSnap) {
          for (const d of fallbackSnap.docs) {
            csRecords.push(mapCsDoc(d.id, d.data()));
          }
        }
      }
    }

    const rows = enrichRowsWithCsCancellationStatus(mergedRows, csRecords);
    const summary = computeCompletionSummary(rows);
    const franchiseeOptions = getSortedFranchiseeNames(rows);

    return NextResponse.json({
      success: true,
      billingMonth,
      summary,
      rows,
      franchiseeOptions,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/completions] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load invoicing completions' },
      { status: 500 }
    );
  }
}
