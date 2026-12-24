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

  // Fetch companies, recent 60d packages, tickets, and overdue invoices in parallel
  const [companiesSnap, packagesSnap, ticketsSnap, overdueInvoicesSnap] = await Promise.all([
    db
      .collection('companies')
      .select(
        'companyName',
        'name',
        'franchisee',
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
      .collection('packages')
      .where('latest_scan_at', '>=', sixtyDaysAgoIso)
      .select('company_id', 'companyId', 'company_name', 'companyName', 'latest_scan_at')
      .get()
      .catch(() => null),
    db
      .collection('tickets')
      .select('companyId', 'companyName', 'status', 'enquiryType', 'category', 'createdAt')
      .get()
      .catch(() => null),
    db
      .collectionGroup('invoices')
      .where('status', 'in', ['Overdue', 'Past Due', 'Open', 'Unpaid'])
      .select('companyId', 'status', 'amountRemaining', 'total', 'dueDate')
      .get()
      .catch(() => null),
  ]);

  // Aggregate scans per company
  const scanCounts = new Map<string, { recent: number; prior: number }>();
  const scanCountsByName = new Map<string, { recent: number; prior: number }>();

  packagesSnap?.forEach((doc) => {
    const d = doc.data();
    const ts = String(d.latest_scan_at || '');
    const isRecent = ts >= thirtyDaysAgoIso;
    const cid = String(d.company_id || d.companyId || '').trim();
    const cname = String(d.company_name || d.companyName || '').trim().toLowerCase();

    if (cid) {
      const curr = scanCounts.get(cid) || { recent: 0, prior: 0 };
      if (isRecent) curr.recent += 1;
      else curr.prior += 1;
      scanCounts.set(cid, curr);
    } else if (cname) {
      const curr = scanCountsByName.get(cname) || { recent: 0, prior: 0 };
      if (isRecent) curr.recent += 1;
      else curr.prior += 1;
      scanCountsByName.set(cname, curr);
    }
  });

  // Aggregate tickets per company
  const ticketStats = new Map<string, { open: number; negative: number }>();
  const ticketStatsByName = new Map<string, { open: number; negative: number }>();

  ticketsSnap?.forEach((doc) => {
    const t = doc.data();
    const status = String(t.status || '').toLowerCase();
    const isOpen = !['closed', 'resolved', 'archived'].includes(status);
    const type = String(t.enquiryType || t.category || '').toLowerCase();
    const isNeg = NEGATIVE_TICKET_TYPES.has(type) || status === 'escalated';

    const cid = String(t.companyId || '').trim();
    const cname = String(t.companyName || '').trim().toLowerCase();

    if (cid) {
      const curr = ticketStats.get(cid) || { open: 0, negative: 0 };
      if (isOpen) curr.open += 1;
      if (isNeg) curr.negative += 1;
      ticketStats.set(cid, curr);
    } else if (cname) {
      const curr = ticketStatsByName.get(cname) || { open: 0, negative: 0 };
      if (isOpen) curr.open += 1;
      if (isNeg) curr.negative += 1;
      ticketStatsByName.set(cname, curr);
    }
  });

  // Aggregate overdue invoices per company
  const invoiceStats = new Map<string, { count: number; amount: number }>();
  const nowIso = new Date().toISOString().slice(0, 10);

  overdueInvoicesSnap?.forEach((doc) => {
    const inv = doc.data();
    const parentCompanyId = doc.ref.parent.parent?.id;
    const cid = String(inv.companyId || parentCompanyId || '').trim();
    if (!cid) return;

    const status = String(inv.status || '').toLowerCase();
    const dueDate = String(inv.dueDate || '');
    const isOverdue = status === 'overdue' || status === 'past due' || (dueDate && dueDate < nowIso);
    if (!isOverdue) return;

    const amount = Number(inv.amountRemaining ?? inv.total ?? 0) || 0;
    if (amount <= 0) return;

    const curr = invoiceStats.get(cid) || { count: 0, amount: 0 };
    curr.count += 1;
    curr.amount += amount;
    invoiceStats.set(cid, curr);
  });

  const rawInputs: RawChurnSignalInput[] = [];
  const franchiseeSet = new Set<string>();

  companiesSnap.forEach((doc) => {
    const c = doc.data();
    if (isFran && activeFran) {
      if (!isCustomerLinkedToLoggedInFranchisee(c as any, activeFran)) {
        return;
      }
    }

    const franchisee = String(c.franchisee || 'Unassigned').trim();
    if (franchisee) franchiseeSet.add(franchisee);

    const companyName = String(c.companyName || c.name || 'Unknown Company');
    const nameKey = companyName.trim().toLowerCase();
    const scans = scanCounts.get(doc.id) || scanCountsByName.get(nameKey) || { recent: 0, prior: 0 };
    const tickets = ticketStats.get(doc.id) || ticketStatsByName.get(nameKey) || { open: 0, negative: 0 };
    const invoices = invoiceStats.get(doc.id) || { count: 0, amount: 0 };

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
