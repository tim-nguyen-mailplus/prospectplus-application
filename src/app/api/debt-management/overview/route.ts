import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { format, subDays } from 'date-fns';
import { adminApp } from '@/lib/firebase-admin';
import {
  loadOverdueDebtAccounts,
  evaluateInvoiceUnpaid,
} from '@/lib/debt-management-server';
import {
  canAccessDebtManagement,
  canManageDebtAllocations,
} from '@/lib/lead-permissions';
import {
  DebtAssignedUser,
  isAccountAssignedToUser,
} from '@/lib/debt-management-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export interface DebtPaidInvoiceItem {
  id: string;
  invoiceDocumentID: string;
  companyId: string;
  companyName: string;
  amount: number;
  paidDate: string;
  paidAtIso: string;
  source: 'Assigned Account' | 'Watched Invoice';
}

export interface DebtCollectorSummary {
  uid: string;
  name: string;
  assignedAccountsCount: number;
  assignedOverdueBalance: number;
  paidInvoicesCount: number;
  paidAmount: number;
}

function toIsoDateOnly(raw: unknown): { dateOnly: string; iso: string } {
  if (!raw) return { dateOnly: '', iso: '' };
  if (typeof (raw as any)?.toDate === 'function') {
    const d: Date = (raw as any).toDate();
    if (!Number.isNaN(d.getTime())) {
      const iso = d.toISOString();
      return { dateOnly: iso.slice(0, 10), iso };
    }
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const iso = raw.toISOString();
    return { dateOnly: iso.slice(0, 10), iso };
  }
  const str = String(raw).trim();
  if (!str) return { dateOnly: '', iso: '' };
  const ymd = str.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return { dateOnly: ymd, iso: str };
  }
  const parsed = Date.parse(str);
  if (!Number.isNaN(parsed)) {
    const iso = new Date(parsed).toISOString();
    return { dateOnly: iso.slice(0, 10), iso };
  }
  return { dateOnly: '', iso: '' };
}

function isPaidInvoiceRecord(inv: any): boolean {
  if (!inv) return false;
  const evalRes = evaluateInvoiceUnpaid(inv);
  if (evalRes.unpaid) return false;

  const rawStatus = String(inv.status || inv.invoiceStatus || '')
    .trim()
    .toLowerCase();
  const isExplicitlyUnpaid = rawStatus === 'unpaid' || rawStatus.includes('unpaid');
  const isPaidStatus =
    !isExplicitlyUnpaid &&
    (rawStatus === 'paid' ||
      rawStatus === 'paid in full' ||
      rawStatus === 'fully paid' ||
      rawStatus.startsWith('paid') ||
      rawStatus.endsWith('paid') ||
      rawStatus.includes('paid in full') ||
      rawStatus.includes('closed - paid'));

  return Boolean(
    isPaidStatus ||
      inv.paidAt ||
      inv.paidDate ||
      inv.isPaid === true ||
      inv.isPaid === 'yes' ||
      inv.isPaid === 'Yes' ||
      inv.accountingPaid === true
  );
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);

    const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
    const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();
    const requestedTargetUid = (searchParams.get('targetUid') || '').trim();
    const forceRefresh = searchParams.get('refresh') === '1';

    let uData: any = null;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      uData = userDoc && userDoc.exists ? userDoc.data() : null;
    }

    const resolvedProfile = uData || {
      role: callerRole as any,
      activeRole: callerRole,
      email: callerEmail,
      uid: callerUid,
    };
    const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);

    if (!canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: Unauthorized access to Debt Management Overview.',
        },
        { status: 403 }
      );
    }

    const isManager = canManageDebtAllocations(resolvedProfile, isSuperAdmin, callerUid);

    // Non-managers (Debt Management, Finance) are strictly locked to their own UID.
    const effectiveUid =
      isManager && requestedTargetUid ? requestedTargetUid : callerUid;

    // 1. Load overdue accounts, users, and watcher docs in parallel
    const [loadedAccounts, usersSnap, watchersSnap, assignedCompaniesSnap] = await Promise.all([
      loadOverdueDebtAccounts(db, undefined, { forceRefresh }),
      db
        .collection('users')
        .select('firstName', 'lastName', 'displayName', 'email', 'role', 'activeRole')
        .get()
        .catch(() => ({ docs: [] } as any)),
      db.collection('invoice_payment_watchers').get().catch(() => ({ docs: [] } as any)),
      effectiveUid
        ? db
            .collection('companies')
            .where('debtAssignedTo.uid', '==', effectiveUid)
            .get()
            .catch(() => ({ docs: [] } as any))
        : Promise.resolve({ docs: [] } as any),
    ]);

    const teamMembers: DebtAssignedUser[] = [];
    let effectiveEmail = callerEmail;

    usersSnap.docs.forEach((d: any) => {
      const u = d.data() || {};
      const name =
        `${u.firstName || ''} ${u.lastName || ''}`.trim() ||
        u.displayName ||
        u.email ||
        'Team Member';
      const email = String(u.email || '').trim();
      if (d.id === effectiveUid && email) {
        effectiveEmail = email.toLowerCase();
      }
      if (email && !email.includes('test') && !email.includes('bot')) {
        teamMembers.push({ uid: d.id, name, email });
      }
    });
    teamMembers.sort((a, b) => a.name.localeCompare(b.name));

    // 2. Filter overdue accounts strictly to effectiveUid
    const assignedAccounts = effectiveUid
      ? loadedAccounts.filter((acc) =>
          isAccountAssignedToUser(acc, effectiveUid, effectiveEmail)
        )
      : [];

    // 3. Collect recently paid invoices (last 30 days) for assigned accounts & watched invoices
    const cutoffDate = format(subDays(new Date(), 30), 'yyyy-MM-dd');
    const paidMap = new Map<string, DebtPaidInvoiceItem>();

    // 3a. Invoices under companies directly assigned to effectiveUid
    if (assignedCompaniesSnap && assignedCompaniesSnap.docs.length > 0) {
      await Promise.all(
        assignedCompaniesSnap.docs.map(async (cDoc: any) => {
          const cData = cDoc.data() || {};
          const companyName = cData.companyName || cData.company || cData.name || 'Customer';
          const invSnap = await cDoc.ref
            .collection('invoices')
            .get()
            .catch(() => ({ docs: [] } as any));

          invSnap.docs.forEach((invDoc: any) => {
            const inv = invDoc.data() || {};
            if (!isPaidInvoiceRecord(inv)) return;

            const { dateOnly, iso } = toIsoDateOnly(
              inv.paidAt || inv.paidDate || inv.updatedAt || inv.dateModified
            );
            if (!dateOnly || dateOnly < cutoffDate) return;

            const docId = String(inv.invoiceDocumentID || inv.invoiceNumber || invDoc.id).trim();
            const amount = Number(
              inv.amountPaidTotal ?? inv.invoiceTotal ?? inv.total ?? inv.amount ?? 0
            );
            const key = `${cDoc.id}:${docId}`;
            if (!paidMap.has(key)) {
              paidMap.set(key, {
                id: invDoc.id,
                invoiceDocumentID: docId,
                companyId: cDoc.id,
                companyName,
                amount: Number.isFinite(amount) ? amount : 0,
                paidDate: dateOnly,
                paidAtIso: iso || `${dateOnly}T00:00:00.000Z`,
                source: 'Assigned Account',
              });
            }
          });
        })
      );
    }

    // 3b. Watched invoices from `invoice_payment_watchers` where effectiveUid is a watcher
    const watchedRefs: Array<{ companyId: string; invoiceId: string; docId: string; companyName?: string }> = [];
    watchersSnap.docs.forEach((wDoc: any) => {
      const wData = wDoc.data() || {};
      const watchers = Array.isArray(wData.watchers) ? wData.watchers : [];
      const isWatched = watchers.some(
        (w: any) =>
          (effectiveUid && w.uid === effectiveUid) ||
          (effectiveEmail && String(w.email || '').toLowerCase() === effectiveEmail)
      );
      if (isWatched && wData.companyId) {
        watchedRefs.push({
          companyId: String(wData.companyId),
          invoiceId: String(wData.invoiceId || wDoc.id),
          docId: String(wData.invoiceDocumentID || wDoc.id),
          companyName: wData.companyName,
        });
      }
    });

    if (watchedRefs.length > 0) {
      await Promise.all(
        watchedRefs.map(async (refItem) => {
          const invDoc = await db
            .collection('companies')
            .doc(refItem.companyId)
            .collection('invoices')
            .doc(refItem.invoiceId)
            .get()
            .catch(() => null);
          if (!invDoc || !invDoc.exists) return;
          const inv = invDoc.data() || {};
          if (!isPaidInvoiceRecord(inv)) return;

          const { dateOnly, iso } = toIsoDateOnly(
            inv.paidAt || inv.paidDate || inv.updatedAt || inv.dateModified
          );
          if (!dateOnly || dateOnly < cutoffDate) return;

          const docId = String(inv.invoiceDocumentID || refItem.docId || invDoc.id).trim();
          const amount = Number(
            inv.amountPaidTotal ?? inv.invoiceTotal ?? inv.total ?? inv.amount ?? 0
          );
          const key = `${refItem.companyId}:${docId}`;
          if (!paidMap.has(key)) {
            paidMap.set(key, {
              id: invDoc.id,
              invoiceDocumentID: docId,
              companyId: refItem.companyId,
              companyName: refItem.companyName || inv.companyName || 'Customer',
              amount: Number.isFinite(amount) ? amount : 0,
              paidDate: dateOnly,
              paidAtIso: iso || `${dateOnly}T00:00:00.000Z`,
              source: 'Watched Invoice',
            });
          }
        })
      );
    }

    const paidInvoices = Array.from(paidMap.values()).sort((a, b) =>
      b.paidAtIso.localeCompare(a.paidAtIso)
    );

    // 4. Build collector workload summary (only populated for managers/admins;
    //    standard collectors only receive their own summary row).
    const collectorMap = new Map<string, DebtCollectorSummary>();
    for (const acc of loadedAccounts) {
      if (!acc.assignedTo?.uid) continue;
      if (!isManager && acc.assignedTo.uid !== effectiveUid) continue;
      const existing = collectorMap.get(acc.assignedTo.uid) || {
        uid: acc.assignedTo.uid,
        name: acc.assignedTo.name || acc.assignedTo.email || 'Collector',
        assignedAccountsCount: 0,
        assignedOverdueBalance: 0,
        paidInvoicesCount: 0,
        paidAmount: 0,
      };
      existing.assignedAccountsCount += 1;
      existing.assignedOverdueBalance += Number(acc.totalOverdueBalance || 0);
      collectorMap.set(acc.assignedTo.uid, existing);
    }

    if (effectiveUid) {
      const targetEntry = collectorMap.get(effectiveUid) || {
        uid: effectiveUid,
        name:
          teamMembers.find((m) => m.uid === effectiveUid)?.name ||
          resolvedProfile.displayName ||
          resolvedProfile.email ||
          'Collector',
        assignedAccountsCount: assignedAccounts.length,
        assignedOverdueBalance: assignedAccounts.reduce(
          (sum, a) => sum + Number(a.totalOverdueBalance || 0),
          0
        ),
        paidInvoicesCount: 0,
        paidAmount: 0,
      };
      targetEntry.paidInvoicesCount = paidInvoices.length;
      targetEntry.paidAmount = paidInvoices.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      collectorMap.set(effectiveUid, targetEntry);
    }

    const collectorSummaries = Array.from(collectorMap.values()).sort(
      (a, b) => b.assignedAccountsCount - a.assignedAccountsCount
    );

    return NextResponse.json({
      success: true,
      targetUid: effectiveUid,
      isManager,
      assignedAccounts,
      paidInvoices,
      collectorSummaries,
      teamMembers: isManager ? teamMembers : [],
    });
  } catch (error: any) {
    console.error('[GET /api/debt-management/overview] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load Debt Management Overview.',
      },
      { status: 500 }
    );
  }
}
