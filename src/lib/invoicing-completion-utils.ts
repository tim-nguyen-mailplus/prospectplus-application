export interface ReconciliationCustomerItem {
  companyId: string;
  companyName: string;
  entityId?: string | null;
  netsuiteId?: string | null;
  prospectPlusId?: string | null;
  action: 'no_services' | 'cancel' | 'accounts_assistance' | 'sales_followup';
  notes?: string | null;
  issueReason?: string | null;
  isMissingCustomer?: boolean | null;
  salesRepAssigned?: string | null;
  cancellationReason?: string | null;
  cancellationDate?: string | null;
  cancellationTheme?: string | null;
  cancellationWhy?: string | null;
}

export interface RawCompletionDoc {
  id: string;
  franchiseeName?: string;
  franchiseeId?: string | null;
  billingMonth?: string;
  billingMonthLabel?: string;
  submittedByUid?: string | null;
  submittedByName?: string;
  submittedByEmail?: string | null;
  completedAt?: string;
  isLocked?: boolean;
  lockedAt?: string;
  totalSignedCustomers?: number;
  invoicedCustomersCount?: number;
  totalInvoicedAmount?: number;
  noServicesCount?: number;
  cancelledCount?: number;
  accountsAssistanceCount?: number;
  salesFollowupCount?: number;
  noServicesCustomers?: ReconciliationCustomerItem[];
  cancelledCustomers?: ReconciliationCustomerItem[];
  accountsAssistanceCustomers?: ReconciliationCustomerItem[];
  salesFollowupCustomers?: ReconciliationCustomerItem[];
  reconciliations?: ReconciliationCustomerItem[];
}

export interface RawFranchiseeDoc {
  id: string;
  internalId?: string;
  name?: string;
  state?: string;
  status?: string;
  isInactive?: boolean;
}

export interface RawReminderDoc {
  id: string;
  franchiseeName?: string;
  billingMonth?: string;
  lastRemindedAt?: string;
  lastRemindedByName?: string;
  reminderCount?: number;
}

export interface FranchiseeCompletionRow {
  key: string;
  franchiseeId: string;
  franchiseeName: string;
  state: string;
  status: 'completed' | 'pending';
  isCompleted: boolean;
  isLocked: boolean;
  billingMonth: string;
  billingMonthLabel: string;
  completedAt: string | null;
  submittedByName: string | null;
  submittedByEmail: string | null;
  totalSignedCustomers: number;
  invoicedCustomersCount: number;
  totalInvoicedAmount: number;
  noServicesCount: number;
  cancelledCount: number;
  accountsAssistanceCount: number;
  salesFollowupCount: number;
  totalReconciledCount: number;
  noServicesCustomers: ReconciliationCustomerItem[];
  cancelledCustomers: ReconciliationCustomerItem[];
  accountsAssistanceCustomers: ReconciliationCustomerItem[];
  salesFollowupCustomers: ReconciliationCustomerItem[];
  reconciliations: ReconciliationCustomerItem[];
  lastRemindedAt: string | null;
  reminderCount: number;
}

export interface CompletionSummaryKPIs {
  totalActiveFranchisees: number;
  completedCount: number;
  pendingCount: number;
  completionRatePct: number;
  totalCustomersInvoiced: number;
  totalSignedCustomers: number;
  totalInvoicedAmount: number;
  totalReconciledCount: number;
}

export interface CompletionFilterState {
  billingMonth: string;
  status: 'completed' | 'pending' | 'all';
  franchisee: string;
  search: string;
}

function normalizeName(name?: string | null): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function isActiveFranchisee(f: RawFranchiseeDoc): boolean {
  if (f.isInactive === true) return false;
  const status = normalizeName(f.status);
  if (status === 'inactive' || status === 'terminated' || status === 'closed') {
    return false;
  }
  return Boolean(String(f.name || '').trim());
}

/**
 * Merges `franchisee_invoicing_completions` documents with the active `franchisees` directory
 * and `franchisee_invoicing_reminders` for a given billing month.
 */
export function mergeFranchiseeCompletions(
  completions: RawCompletionDoc[],
  franchisees: RawFranchiseeDoc[],
  reminders: RawReminderDoc[],
  billingMonth: string
): FranchiseeCompletionRow[] {
  const reminderByName = new Map<string, RawReminderDoc>();
  for (const r of reminders) {
    const k = normalizeName(r.franchiseeName);
    if (k) reminderByName.set(k, r);
  }

  const completionById = new Map<string, RawCompletionDoc>();
  const completionByName = new Map<string, RawCompletionDoc>();
  for (const c of completions) {
    const fId = String(c.franchiseeId || '').trim();
    const fName = normalizeName(c.franchiseeName);
    if (fId) completionById.set(fId, c);
    if (fName) completionByName.set(fName, c);
  }

  const rows: FranchiseeCompletionRow[] = [];
  const matchedCompletionKeys = new Set<string>();

  for (const f of franchisees) {
    if (!isActiveFranchisee(f)) continue;
    const fId = String(f.internalId || f.id || '').trim();
    const fName = String(f.name || '').trim();
    const normName = normalizeName(fName);

    const comp =
      (fId ? completionById.get(fId) : undefined) ||
      (normName ? completionByName.get(normName) : undefined);

    if (comp) {
      matchedCompletionKeys.add(comp.id);
    }

    const rem = normName ? reminderByName.get(normName) : undefined;
    rows.push(buildRow(fId, fName, String(f.state || '').trim(), billingMonth, comp, rem));
  }

  // Include any completion records whose territory is not in the active franchisees directory
  for (const comp of completions) {
    if (matchedCompletionKeys.has(comp.id)) continue;
    const fId = String(comp.franchiseeId || '').trim();
    const fName = String(comp.franchiseeName || comp.id || 'Unknown Franchisee').trim();
    const rem = reminderByName.get(normalizeName(fName));
    rows.push(buildRow(fId, fName, '', billingMonth, comp, rem));
  }

  return rows.sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) {
      return a.isCompleted ? -1 : 1;
    }
    if (a.isCompleted && b.isCompleted && a.completedAt && b.completedAt) {
      const timeDiff = new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime();
      if (!Number.isNaN(timeDiff) && timeDiff !== 0) return timeDiff;
    }
    return a.franchiseeName.localeCompare(b.franchiseeName, undefined, { numeric: true });
  });
}

function buildRow(
  franchiseeId: string,
  franchiseeName: string,
  state: string,
  billingMonth: string,
  comp?: RawCompletionDoc,
  rem?: RawReminderDoc
): FranchiseeCompletionRow {
  const noServicesCustomers = Array.isArray(comp?.noServicesCustomers) ? comp.noServicesCustomers : [];
  const cancelledCustomers = Array.isArray(comp?.cancelledCustomers) ? comp.cancelledCustomers : [];
  const accountsAssistanceCustomers = Array.isArray(comp?.accountsAssistanceCustomers)
    ? comp.accountsAssistanceCustomers
    : [];
  const salesFollowupCustomers = Array.isArray(comp?.salesFollowupCustomers)
    ? comp.salesFollowupCustomers
    : [];
  const reconciliations = Array.isArray(comp?.reconciliations) ? comp.reconciliations : [];

  const noServicesCount = comp?.noServicesCount ?? noServicesCustomers.length;
  const cancelledCount = comp?.cancelledCount ?? cancelledCustomers.length;
  const accountsAssistanceCount = comp?.accountsAssistanceCount ?? accountsAssistanceCustomers.length;
  const salesFollowupCount = comp?.salesFollowupCount ?? salesFollowupCustomers.length;
  const totalReconciledCount =
    noServicesCount + cancelledCount + accountsAssistanceCount + salesFollowupCount;

  return {
    key: `${franchiseeId || normalizeName(franchiseeName)}_${billingMonth}`,
    franchiseeId: franchiseeId || String(comp?.franchiseeId || '').trim(),
    franchiseeName,
    state,
    status: comp ? 'completed' : 'pending',
    isCompleted: Boolean(comp),
    isLocked: Boolean(comp?.isLocked),
    billingMonth,
    billingMonthLabel: comp?.billingMonthLabel || billingMonth,
    completedAt: comp?.completedAt || null,
    submittedByName: comp?.submittedByName || null,
    submittedByEmail: comp?.submittedByEmail || null,
    totalSignedCustomers: Number(comp?.totalSignedCustomers || 0),
    invoicedCustomersCount: Number(comp?.invoicedCustomersCount || 0),
    totalInvoicedAmount: round2(Number(comp?.totalInvoicedAmount || 0)),
    noServicesCount,
    cancelledCount,
    accountsAssistanceCount,
    salesFollowupCount,
    totalReconciledCount,
    noServicesCustomers,
    cancelledCustomers,
    accountsAssistanceCustomers,
    salesFollowupCustomers,
    reconciliations,
    lastRemindedAt: rem?.lastRemindedAt || null,
    reminderCount: Number(rem?.reminderCount || 0),
  };
}

/**
 * Computes summary KPIs across all merged franchisee rows for the selected month.
 */
export function computeCompletionSummary(rows: FranchiseeCompletionRow[]): CompletionSummaryKPIs {
  const totalActiveFranchisees = rows.length;
  let completedCount = 0;
  let totalCustomersInvoiced = 0;
  let totalSignedCustomers = 0;
  let totalInvoicedAmount = 0;
  let totalReconciledCount = 0;

  for (const row of rows) {
    if (row.isCompleted) {
      completedCount++;
      totalCustomersInvoiced += row.invoicedCustomersCount;
      totalSignedCustomers += row.totalSignedCustomers;
      totalInvoicedAmount += row.totalInvoicedAmount;
      totalReconciledCount += row.totalReconciledCount;
    }
  }

  const pendingCount = Math.max(0, totalActiveFranchisees - completedCount);
  const completionRatePct =
    totalActiveFranchisees > 0
      ? Math.round((completedCount / totalActiveFranchisees) * 100)
      : 0;

  return {
    totalActiveFranchisees,
    completedCount,
    pendingCount,
    completionRatePct,
    totalCustomersInvoiced,
    totalSignedCustomers,
    totalInvoicedAmount: round2(totalInvoicedAmount),
    totalReconciledCount,
  };
}

/**
 * Filters completion rows by status, franchisee, and search query.
 */
export function filterCompletionRows(
  rows: FranchiseeCompletionRow[],
  filters: Pick<CompletionFilterState, 'status' | 'franchisee' | 'search'>
): FranchiseeCompletionRow[] {
  const query = normalizeName(filters.search);
  const targetFranchisee = filters.franchisee;

  return rows.filter((row) => {
    if (filters.status === 'completed' && !row.isCompleted) return false;
    if (filters.status === 'pending' && row.isCompleted) return false;

    if (targetFranchisee && targetFranchisee !== 'all') {
      if (row.franchiseeName !== targetFranchisee) return false;
    }

    if (query) {
      const haystack = [
        row.franchiseeName,
        row.franchiseeId,
        row.state,
        row.submittedByName,
        row.submittedByEmail,
      ]
        .map((v) => normalizeName(v))
        .join(' ');
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

/**
 * Returns alphabetically sorted unique franchisee names for dropdowns.
 */
export function getSortedFranchiseeNames(rows: FranchiseeCompletionRow[]): string[] {
  const names = new Set<string>();
  for (const r of rows) {
    if (r.franchiseeName) names.add(r.franchiseeName);
  }
  return Array.from(names).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Builds a CSV string for the filtered completion rows.
 */
export function buildCompletionCsv(rows: FranchiseeCompletionRow[]): string {
  const headers = [
    'Franchisee',
    'Franchisee ID',
    'State',
    'Billing Month',
    'Status',
    'Locked',
    'Completed By',
    'Completed By Email',
    'Completed At',
    'Customers Invoiced',
    'Total Signed Customers',
    'Total Invoiced (AUD)',
    'No Services',
    'Cancelled',
    'Accounts Assistance',
    'Sales Follow-up',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const r of rows) {
    lines.push(
      [
        r.franchiseeName,
        r.franchiseeId,
        r.state,
        r.billingMonth,
        r.isCompleted ? 'Completed' : 'Pending',
        r.isLocked ? 'Yes' : 'No',
        r.submittedByName || '',
        r.submittedByEmail || '',
        r.completedAt || '',
        r.invoicedCustomersCount,
        r.totalSignedCustomers,
        r.totalInvoicedAmount.toFixed(2),
        r.noServicesCount,
        r.cancelledCount,
        r.accountsAssistanceCount,
        r.salesFollowupCount,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}
