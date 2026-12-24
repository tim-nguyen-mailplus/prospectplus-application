import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  getActiveFranchiseeForUser,
  isCustomerLinkedToLoggedInFranchisee,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { computeCompanyChurnSignals, type RawChurnSignalInput } from '@/lib/churn-risk-signals';
import { logActivityServer } from '@/services/firebase-server';
import type { ChurnPlaybookActionType } from '@/lib/churn-risk-types';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES = new Set([
  'customer success',
  'customer_success',
  'customer service',
  'customer_service',
  'account manager',
  'account managers',
  'sales manager',
  'marketing manager',
  'franchisee',
  'admin',
  'superadmin',
  'super user',
]);

const NEGATIVE_TICKET_TYPES = new Set([
  'damaged item',
  'delayed item',
  'delivered to incorrect address',
  'dispute of delivery',
  'complaint',
  'missed pickup',
]);

function hasChurnRiskAccess(userProfile: Partial<UserProfile> | null): boolean {
  if (!userProfile) return false;
  const roles = [
    ...(userProfile.assignedRoles || []),
    userProfile.defaultRole,
    userProfile.activeRole,
    userProfile.role,
  ]
    .filter(Boolean)
    .map((r) => String(r).trim().toLowerCase());

  return roles.some((r) => ALLOWED_ROLES.has(r));
}

async function authenticateRequest(request: NextRequest) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const db = getFirestore(adminApp);
    const userDoc = await db.collection('users').doc(decoded.uid).get();
    const userProfile = userDoc.exists ? ({ uid: decoded.uid, ...userDoc.data() } as UserProfile) : null;
    return { decoded, userProfile, db };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasChurnRiskAccess(auth.userProfile)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { db, userProfile } = auth;
  const searchParams = request.nextUrl.searchParams;
  const franchiseeFilter = (searchParams.get('franchisee') || 'all').trim();
  const riskTierFilter = (searchParams.get('riskTier') || 'all').trim();
  const search = (searchParams.get('search') || '').trim().toLowerCase();
  const minMrr = Number(searchParams.get('minMrr') || 0);

  const isFran = isFranchiseeRole(userProfile);
  const activeFran = isFran ? getActiveFranchiseeForUser(userProfile) : null;

  const now = Date.now();
  const thirtyDaysAgoIso = new Date(now - 30 * 86400 * 1000).toISOString();
  const sixtyDaysAgoIso = new Date(now - 60 * 86400 * 1000).toISOString();

  let packagesError: string | null = null;
  let ticketsError: string | null = null;
  let invoicesError: string | null = null;

  // Fetch companies, recent tickets, and open/overdue invoices in parallel; stream 60d packages
  const [companiesSnap, ticketsSnap, openInvoicesSnap, overdueInvoicesSnap] = await Promise.all([
    db
      .collection('companies')
      .select(
        'companyName',
        'name',
        'internalid',
        'internalId',
        'entityId',
        'franchisee',
        'franchiseeName',
        'franchisee_id',
        'franchiseeId',
        'linkedFranchisees',
        'customerStatus',
        'status',
        'currentMRR',
        'monthlyRecurringRevenue',
        'shipmateStatus',
        'localmileStatus',
        'churnPlaybookLastAction'
      )
      .get(),
    db
      .collection('tickets')
      .select('companyId', 'companyName', 'customerCompany', 'customerName', 'customerAccountNumber', 'status', 'enquiryType', 'category', 'createdAt')
      .limit(3000)
      .get()
      .catch((err: any) => {
        ticketsError = err?.message || 'Tickets query failed';
        return null;
      }),
    db
      .collectionGroup('invoices')
      .where('status', '==', 'Open')
      .select('companyId', 'status', 'amountRemaining', 'total', 'dueDate')
      .get()
      .catch((err: any) => {
        invoicesError = err?.message || 'Open invoices query failed';
        return null;
      }),
    db
      .collectionGroup('invoices')
      .where('status', '==', 'Overdue')
      .select('companyId', 'status', 'amountRemaining', 'total', 'dueDate')
      .get()
      .catch((err: any) => {
        if (!invoicesError) invoicesError = err?.message || 'Overdue invoices query failed';
        return null;
      }),
  ]);

  // Aggregate scans per company via streaming (avoids loading huge 60d packages snapshot into memory)
  const scanCounts = new Map<string, { recent: number; prior: number }>();
  const scanCountsByName = new Map<string, { recent: number; prior: number }>();
  let packagesScanned = 0;

  try {
    const pkgStream = db
      .collection('packages')
      .where('latest_scan_at', '>=', sixtyDaysAgoIso)
      .select('customerInternalId', 'customer_name', 'company_id', 'companyId', 'company_name', 'companyName', 'latest_scan_at', 'scans')
      .stream();

    for await (const doc of pkgStream as AsyncIterable<FirebaseFirestore.QueryDocumentSnapshot>) {
      packagesScanned += 1;
      const d = doc.data();
      const rawTs = d.latest_scan_at;
      const ts =
        typeof rawTs === 'string'
          ? rawTs
          : rawTs?.toDate
            ? rawTs.toDate().toISOString()
            : '';
      const isRecent = ts >= thirtyDaysAgoIso;
      const scansArr: any[] = Array.isArray(d.scans) ? d.scans : [];
      const latestScan = scansArr.length > 0 ? scansArr[scansArr.length - 1] : null;
      const cid = String(
        d.customerInternalId ||
          latestScan?.customer_ns_id ||
          d.company_id ||
          d.companyId ||
          ''
      ).trim();
      const cname = String(
        d.customer_name || d.company_name || d.companyName || ''
      )
        .trim()
        .toLowerCase();

      if (cid) {
        const curr = scanCounts.get(cid) || { recent: 0, prior: 0 };
        if (isRecent) curr.recent += 1;
        else curr.prior += 1;
        scanCounts.set(cid, curr);
      }
      if (cname) {
        const curr = scanCountsByName.get(cname) || { recent: 0, prior: 0 };
        if (isRecent) curr.recent += 1;
        else curr.prior += 1;
        scanCountsByName.set(cname, curr);
      }
    }
  } catch (err: any) {
    packagesError = err?.message || 'Packages stream failed';
  }

  // Aggregate tickets per company (supports both companyId/companyName and customerCompany/customerAccountNumber)
  const ticketStats = new Map<string, { open: number; negative: number }>();
  const ticketStatsByName = new Map<string, { open: number; negative: number }>();

  ticketsSnap?.forEach((doc) => {
    const t = doc.data();
    const status = String(t.status || '').toLowerCase();
    const isOpen = !['closed', 'resolved', 'archived', 'complete', 'completed'].includes(status);
    const rawTypes = Array.isArray(t.enquiryType)
      ? t.enquiryType
      : [t.enquiryType || t.category || ''];
    const isNeg =
      status === 'escalated' ||
      rawTypes.some((val: any) => NEGATIVE_TICKET_TYPES.has(String(val || '').toLowerCase().trim()));

    const cid = String(t.companyId || t.customerAccountNumber || '').trim();
    const cname = String(t.customerCompany || t.companyName || t.customerName || '')
      .trim()
      .toLowerCase();

    if (cid) {
      const curr = ticketStats.get(cid) || { open: 0, negative: 0 };
      if (isOpen) curr.open += 1;
      if (isNeg) curr.negative += 1;
      ticketStats.set(cid, curr);
    }
    if (cname) {
      const curr = ticketStatsByName.get(cname) || { open: 0, negative: 0 };
      if (isOpen) curr.open += 1;
      if (isNeg) curr.negative += 1;
      ticketStatsByName.set(cname, curr);
    }
  });

  // Aggregate overdue invoices per company
  const invoiceStats = new Map<string, { count: number; amount: number }>();
  const nowIso = new Date().toISOString().slice(0, 10);
  const seenInvoiceIds = new Set<string>();

  const processInvoiceDoc = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
    if (seenInvoiceIds.has(doc.ref.path)) return;
    seenInvoiceIds.add(doc.ref.path);
    const inv = doc.data();
    const parentCompanyId = doc.ref.parent.parent?.id;
    const cid = String(inv.companyId || parentCompanyId || '').trim();
    if (!cid) return;

    const status = String(inv.status || '').toLowerCase();
    if (['paid', 'void', 'voided', 'cancelled', 'draft'].includes(status)) return;
    const dueDate = String(inv.dueDate || '');
    const isOverdue = status === 'overdue' || status === 'past due' || (dueDate && dueDate < nowIso);
    if (!isOverdue) return;

    const amount = Number(inv.amountRemaining ?? inv.total ?? 0) || 0;
    if (amount <= 0) return;

    const curr = invoiceStats.get(cid) || { count: 0, amount: 0 };
    curr.count += 1;
    curr.amount += amount;
    invoiceStats.set(cid, curr);
  };

  openInvoicesSnap?.forEach(processInvoiceDoc);
  overdueInvoicesSnap?.forEach(processInvoiceDoc);

  const rawInputs: RawChurnSignalInput[] = [];
  const franchiseeSet = new Set<string>();

  companiesSnap.forEach((doc) => {
    const c = doc.data();
    if (isFran && activeFran) {
      if (!isCustomerLinkedToLoggedInFranchisee(c as any, activeFran)) {
        return;
      }
    }

    const franchisee = String(c.franchisee || c.franchiseeName || 'Unassigned').trim();
    if (franchisee) franchiseeSet.add(franchisee);

    const companyName = String(c.companyName || c.name || 'Unknown Company');
    const nameKey = companyName.trim().toLowerCase();
    const nsInternalId = String(c.internalid || c.internalId || '').trim();
    const entityId = String(c.entityId || '').trim();

    const scans =
      scanCounts.get(doc.id) ||
      (nsInternalId ? scanCounts.get(nsInternalId) : undefined) ||
      scanCountsByName.get(nameKey) ||
      { recent: 0, prior: 0 };
    const tickets =
      ticketStats.get(doc.id) ||
      (entityId ? ticketStats.get(entityId) : undefined) ||
      ticketStatsByName.get(nameKey) ||
      { open: 0, negative: 0 };
    const invoices =
      invoiceStats.get(doc.id) ||
      (nsInternalId ? invoiceStats.get(nsInternalId) : undefined) ||
      { count: 0, amount: 0 };

    rawInputs.push({
      companyId: doc.id,
      companyName,
      franchisee,
      customerStatus: String(c.customerStatus || c.status || 'Won'),
      currentMrr: Number(c.currentMRR ?? c.monthlyRecurringRevenue ?? 0) || 0,
      recentScanCount: scans.recent,
      priorScanCount: scans.prior,
      openTicketCount: tickets.open,
      negativeTicketCount: tickets.negative,
      overdueInvoiceCount: invoices.count,
      overdueAmount: invoices.amount,
      hasShipMate: Boolean(c.shipmateStatus && String(c.shipmateStatus).toLowerCase() !== 'none'),
      hasLocalMile: Boolean(c.localmileStatus && String(c.localmileStatus).toLowerCase() !== 'none'),
      lastPlaybookAction: c.churnPlaybookLastAction || null,
    });
  });

  const allFlagged = computeCompanyChurnSignals(rawInputs, 25);

  const filtered = allFlagged.filter((item) => {
    if (franchiseeFilter && franchiseeFilter.toLowerCase() !== 'all') {
      if (item.franchisee.toLowerCase() !== franchiseeFilter.toLowerCase()) return false;
    }
    if (riskTierFilter && riskTierFilter.toLowerCase() !== 'all') {
      if (item.riskTier.toLowerCase() !== riskTierFilter.toLowerCase()) return false;
    }
    if (search) {
      const matchesName = item.companyName.toLowerCase().includes(search);
      const matchesFran = item.franchisee.toLowerCase().includes(search);
      if (!matchesName && !matchesFran) return false;
    }
    if (minMrr > 0 && item.currentMrr < minMrr) return false;
    return true;
  });

  const kpis = {
    totalAtRisk: filtered.length,
    criticalCount: filtered.filter((i) => i.riskTier === 'Critical').length,
    highCount: filtered.filter((i) => i.riskTier === 'High').length,
    mrrAtRisk: filtered.reduce((sum, i) => sum + i.currentMrr, 0),
    actionedCount: filtered.filter((i) => Boolean(i.lastPlaybookAction)).length,
  };

  const franchisees = Array.from(franchiseeSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  return NextResponse.json({
    items: filtered.slice(0, 200),
    kpis,
    franchisees,
    diagnostics: {
      companiesLoaded: companiesSnap.size,
      packagesScanned,
      ticketsLoaded: ticketsSnap?.size ?? 0,
      invoicesLoaded: seenInvoiceIds.size,
      packagesError,
      ticketsError,
      invoicesError,
    },
  });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request);
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasChurnRiskAccess(auth.userProfile)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = await request.json();
  const companyId = typeof body?.companyId === 'string' ? body.companyId.trim() : '';
  const actionType = typeof body?.actionType === 'string' ? (body.actionType.trim() as ChurnPlaybookActionType) : '';
  const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';

  if (!companyId || !actionType) {
    return NextResponse.json({ error: 'companyId and actionType are required' }, { status: 400 });
  }

  const actionedAt = new Date().toISOString();
  const actionedByName =
    auth.userProfile?.displayName ||
    auth.userProfile?.name ||
    auth.userProfile?.email ||
    'CS User';

  const lastPlaybookAction = {
    actionType,
    actionedAt,
    actionedByName,
  };

  await auth.db.collection('companies').doc(companyId).update({
    churnPlaybookLastAction: lastPlaybookAction,
  });

  await logActivityServer(companyId, 'companies', {
    type: 'Update',
    notes: `Churn-Risk Save Playbook Action (${actionType.replace(/_/g, ' ')}) by ${actionedByName}${notes ? `: ${notes}` : ''}`,
    author: actionedByName,
  });

  return NextResponse.json({ success: true, lastPlaybookAction });
}
