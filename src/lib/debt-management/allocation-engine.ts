import {
  CollectorAvailabilityStatus,
  DebtAccount,
  DebtAssignedUser,
  DebtCollectorTargetConfig,
  DebtDistributionStrategy,
} from '../debt-management-types';

export interface CollectorWorkloadSummary {
  uid: string;
  name: string;
  email: string;
  status: CollectorAvailabilityStatus;
  targetSharePct: number;
  maxAccounts: number | null;
  maxBalance: number | null;
  customerCount: number;
  invoiceCount: number;
  totalBalance: number;
  critical60Count: number;
  actualBalanceSharePct: number;
  actualCustomerSharePct: number;
  variancePct: number;
  coveringCount: number;
  coveredAwayCount: number;
}

export interface QuotaDistributionAssignment {
  companyId: string;
  assignedTo: DebtAssignedUser;
}

export type TransferPortfolioScope = 'all' | 'urgent_60_plus' | 'callbacks_and_promises' | 'selected';

/**
 * Computes per-collector workload summaries (customers, total overdue invoices,
 * total overdue $, target quota vs actual share, and cover/leave counts).
 */
export function computeCollectorWorkloadSummary(
  accounts: DebtAccount[],
  teamMembers: DebtAssignedUser[],
  targets: DebtCollectorTargetConfig[] = []
): {
  collectors: CollectorWorkloadSummary[];
  unassigned: { customerCount: number; invoiceCount: number; totalBalance: number };
  totalOverdueCustomers: number;
  totalOverdueInvoices: number;
  totalOverdueBalance: number;
} {
  const targetMap = new Map<string, DebtCollectorTargetConfig>();
  for (const t of targets) {
    if (t.uid) targetMap.set(t.uid, t);
  }

  const memberMap = new Map<string, { uid: string; name: string; email: string }>();
  for (const m of teamMembers) {
    if (m.uid) memberMap.set(m.uid, m);
  }
  for (const t of targets) {
    if (t.uid && !memberMap.has(t.uid)) {
      memberMap.set(t.uid, { uid: t.uid, name: t.name, email: t.email });
    }
  }
  // Ensure any collector currently holding accounts appears even if not in active roster (e.g. offboarded)
  for (const acc of accounts) {
    if (acc.assignedTo?.uid && !memberMap.has(acc.assignedTo.uid)) {
      memberMap.set(acc.assignedTo.uid, {
        uid: acc.assignedTo.uid,
        name: acc.assignedTo.name || acc.assignedTo.email || 'Unknown Collector',
        email: acc.assignedTo.email || '',
      });
    }
  }

  const accStats = new Map<
    string,
    {
      customerCount: number;
      invoiceCount: number;
      totalBalance: number;
      critical60Count: number;
      coveringCount: number;
    }
  >();

  const coveredAwayCounts = new Map<string, number>();
  const unassigned = { customerCount: 0, invoiceCount: 0, totalBalance: 0 };

  let totalOverdueInvoices = 0;
  let totalOverdueBalance = 0;

  for (const acc of accounts) {
    const invCount = Number(acc.overdueInvoicesCount || 0);
    const bal = Number(acc.totalOverdueBalance || 0);
    totalOverdueInvoices += invCount;
    totalOverdueBalance += bal;

    if (acc.coveredFor?.coveredForUid) {
      coveredAwayCounts.set(
        acc.coveredFor.coveredForUid,
        (coveredAwayCounts.get(acc.coveredFor.coveredForUid) || 0) + 1
      );
    }

    const uid = acc.assignedTo?.uid;
    if (!uid) {
      unassigned.customerCount += 1;
      unassigned.invoiceCount += invCount;
      unassigned.totalBalance += bal;
      continue;
    }

    const existing = accStats.get(uid) || {
      customerCount: 0,
      invoiceCount: 0,
      totalBalance: 0,
      critical60Count: 0,
      coveringCount: 0,
    };

    existing.customerCount += 1;
    existing.invoiceCount += invCount;
    existing.totalBalance += bal;
    if (acc.agingBucket === '60+') {
      existing.critical60Count += 1;
    }
    if (acc.coveredFor?.coveredForUid && acc.coveredFor.coveredForUid !== uid) {
      existing.coveringCount += 1;
    }
    accStats.set(uid, existing);
  }

  const assignedTotalBalance = Math.max(totalOverdueBalance - unassigned.totalBalance, 0);
  const assignedTotalCustomers = Math.max(accounts.length - unassigned.customerCount, 0);

  // Default equal share for active collectors if no explicit targetSharePct configured
  const activeUids = Array.from(memberMap.keys()).filter((uid) => {
    const status = targetMap.get(uid)?.status || 'active';
    return status === 'active';
  });
  const defaultShare = activeUids.length > 0 ? Number((100 / activeUids.length).toFixed(1)) : 0;
  const hasExplicitTargets = targets.some((t) => typeof t.targetSharePct === 'number' && t.targetSharePct > 0);

  const collectors: CollectorWorkloadSummary[] = Array.from(memberMap.values()).map((member) => {
    const target = targetMap.get(member.uid);
    const status: CollectorAvailabilityStatus = target?.status || 'active';
    const stats = accStats.get(member.uid) || {
      customerCount: 0,
      invoiceCount: 0,
      totalBalance: 0,
      critical60Count: 0,
      coveringCount: 0,
    };

    const targetSharePct =
      status !== 'active'
        ? 0
        : hasExplicitTargets
          ? Number(target?.targetSharePct ?? 0)
          : defaultShare;

    const actualBalanceSharePct =
      assignedTotalBalance > 0
        ? Number(((stats.totalBalance / assignedTotalBalance) * 100).toFixed(1))
        : 0;
    const actualCustomerSharePct =
      assignedTotalCustomers > 0
        ? Number(((stats.customerCount / assignedTotalCustomers) * 100).toFixed(1))
        : 0;

    const variancePct = Number((actualBalanceSharePct - targetSharePct).toFixed(1));

    return {
      uid: member.uid,
      name: member.name,
      email: member.email,
      status,
      targetSharePct,
      maxAccounts: target?.maxAccounts ?? null,
      maxBalance: target?.maxBalance ?? null,
      customerCount: stats.customerCount,
      invoiceCount: stats.invoiceCount,
      totalBalance: Number(stats.totalBalance.toFixed(2)),
      critical60Count: stats.critical60Count,
      actualBalanceSharePct,
      actualCustomerSharePct,
      variancePct,
      coveringCount: stats.coveringCount,
      coveredAwayCount: coveredAwayCounts.get(member.uid) || 0,
    };
  });

  collectors.sort((a, b) => {
    const order: Record<CollectorAvailabilityStatus, number> = {
      active: 0,
      on_leave: 1,
      offboarded: 2,
    };
    if (order[a.status] !== order[b.status]) {
      return order[a.status] - order[b.status];
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return {
    collectors,
    unassigned: {
      customerCount: unassigned.customerCount,
      invoiceCount: unassigned.invoiceCount,
      totalBalance: Number(unassigned.totalBalance.toFixed(2)),
    },
    totalOverdueCustomers: accounts.length,
    totalOverdueInvoices,
    totalOverdueBalance: Number(totalOverdueBalance.toFixed(2)),
  };
}

/**
 * Distributes a set of accounts across eligible collectors using either:
 * - 'even_count': Round-robin by account count
 * - 'weighted_balance': LPT greedy assignment balancing total $ overdue against targetSharePct
 * - 'weighted_invoices': LPT greedy assignment balancing total overdue invoices against targetSharePct
 */
export function distributeAccountsByQuota(
  accountsToAssign: DebtAccount[],
  allAccounts: DebtAccount[],
  collectors: Array<{
    uid: string;
    name: string;
    email: string;
    status?: CollectorAvailabilityStatus;
    targetSharePct?: number;
    maxAccounts?: number | null;
    maxBalance?: number | null;
  }>,
  strategy: DebtDistributionStrategy = 'weighted_balance',
  assignedBy?: string
): QuotaDistributionAssignment[] {
  if (!accountsToAssign.length) return [];

  const eligible = collectors.filter((c) => (c.status || 'active') === 'active');
  if (!eligible.length) return [];

  const nowIso = new Date().toISOString();

  if (strategy === 'even_count') {
    return accountsToAssign.map((acc, idx) => {
      const member = eligible[idx % eligible.length];
      return {
        companyId: acc.companyId,
        assignedTo: {
          uid: member.uid,
          name: member.name,
          email: member.email,
          assignedAt: nowIso,
          ...(assignedBy ? { assignedBy } : {}),
        },
      };
    });
  }

  // Compute current loads excluding the accounts being reassigned so gap-filling is accurate
  const movingIds = new Set(accountsToAssign.map((a) => a.companyId));
  const currentLoads = new Map<string, { count: number; balance: number; invoices: number }>();
  for (const c of eligible) {
    currentLoads.set(c.uid, { count: 0, balance: 0, invoices: 0 });
  }
  for (const acc of allAccounts) {
    if (movingIds.has(acc.companyId)) continue;
    const uid = acc.assignedTo?.uid;
    if (uid && currentLoads.has(uid)) {
      const cur = currentLoads.get(uid)!;
      cur.count += 1;
      cur.balance += Number(acc.totalOverdueBalance || 0);
      cur.invoices += Number(acc.overdueInvoicesCount || 0);
    }
  }

  const rawSum = eligible.reduce((s, c) => s + Math.max(Number(c.targetSharePct || 0), 0), 0);
  const weights = new Map<string, number>();
  for (const c of eligible) {
    const w = rawSum > 0 ? Math.max(Number(c.targetSharePct || 0), 0) / rawSum : 1 / eligible.length;
    weights.set(c.uid, w > 0 ? w : 0.0001);
  }

  // Sort accounts largest-first for balanced LPT packing
  const sortedAccounts = [...accountsToAssign].sort((a, b) => {
    if (strategy === 'weighted_invoices') {
      const diff = (b.overdueInvoicesCount || 0) - (a.overdueInvoicesCount || 0);
      if (diff !== 0) return diff;
    }
    return (b.totalOverdueBalance || 0) - (a.totalOverdueBalance || 0);
  });

  const assignments: QuotaDistributionAssignment[] = [];

  for (const acc of sortedAccounts) {
    const accMetric =
      strategy === 'weighted_invoices'
        ? Math.max(Number(acc.overdueInvoicesCount || 1), 1)
        : Math.max(Number(acc.totalOverdueBalance || 0), 1);

    // Filter out collectors who have hit their hard cap if any remain under cap
    const underCap = eligible.filter((c) => {
      const cur = currentLoads.get(c.uid)!;
      if (c.maxAccounts != null && c.maxAccounts > 0 && cur.count >= c.maxAccounts) {
        return false;
      }
      if (
        c.maxBalance != null &&
        c.maxBalance > 0 &&
        cur.balance + Number(acc.totalOverdueBalance || 0) > c.maxBalance
      ) {
        return false;
      }
      return true;
    });

    const pool = underCap.length > 0 ? underCap : eligible;

    // Pick collector with lowest normalized load (currentMetric / weight)
    let chosen = pool[0];
    let lowestScore = Infinity;

    for (const c of pool) {
      const cur = currentLoads.get(c.uid)!;
      const w = weights.get(c.uid) || 1 / eligible.length;
      const currentMetric = strategy === 'weighted_invoices' ? cur.invoices : cur.balance;
      const score = (currentMetric + accMetric * 0.5) / w;
      if (score < lowestScore) {
        lowestScore = score;
        chosen = c;
      }
    }

    const chosenLoad = currentLoads.get(chosen.uid)!;
    chosenLoad.count += 1;
    chosenLoad.balance += Number(acc.totalOverdueBalance || 0);
    chosenLoad.invoices += Number(acc.overdueInvoicesCount || 0);

    assignments.push({
      companyId: acc.companyId,
      assignedTo: {
        uid: chosen.uid,
        name: chosen.name,
        email: chosen.email,
        assignedAt: nowIso,
        ...(assignedBy ? { assignedBy } : {}),
      },
    });
  }

  return assignments;
}

/**
 * Selects accounts belonging to `fromUid` matching the requested transfer scope.
 */
export function filterAccountsForTransfer(
  accounts: DebtAccount[],
  fromUid: string,
  scope: TransferPortfolioScope,
  customCompanyIds?: string[]
): DebtAccount[] {
  const owned = accounts.filter((a) => a.assignedTo?.uid === fromUid);
  switch (scope) {
    case 'urgent_60_plus':
      return owned.filter((a) => a.agingBucket === '60+' || a.maxDaysOverdue >= 60);
    case 'callbacks_and_promises':
      return owned.filter(
        (a) =>
          a.debtStatus === 'Callback Scheduled' ||
          a.debtStatus === 'Promise to Pay' ||
          Boolean(a.nextCallbackDate) ||
          Boolean(a.promiseToPayDate)
      );
    case 'selected': {
      const set = new Set(customCompanyIds || []);
      return owned.filter((a) => set.has(a.companyId));
    }
    case 'all':
    default:
      return owned;
  }
}
