export type CancellationCsStage =
  | 'pending'
  | 'in_progress'
  | 'scheduled'
  | 'saved'
  | 'cancelled';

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
  csStatus?: string | null;
  csStage?: CancellationCsStage | null;
  csStageLabel?: string | null;
  csStageStep?: 1 | 2 | 3 | null;
  csProcessedBy?: string | null;
  csProcessedAt?: string | null;
  csSaveStrategy?: string | null;
  csTicketId?: string | null;
}

export interface RawCsCancellationRecord {
  id: string;
  leadId?: string | null;
  prospectPlusId?: string | null;
  companyName?: string | null;
  billingMonth?: string | null;
  status?: string | null;
  requestType?: string | null;
  scheduledCancellationDate?: string | null;
  serviceCancelledOnDate?: string | null;
  serviceCancelledBy?: string | null;
  cancelledAt?: string | null;
  cancelledBy?: string | null;
  savedDate?: string | null;
  saveStrategy?: string | null;
  processedBy?: string | null;
  assignedTo?: string | null;
  updatedAt?: string | null;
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
  // Optional reporting enrichments (populated from /api/invoices/completions/reporting)
  customersInvoicedEffective?: number;
  customersNotInvoiced?: number;
  productOnlyNoServicesCount?: number;
  invoiceCount?: number;
  totalValueExGst?: number;
  topPartnerProgram?: string;
  partnerSummary?: string;
  invoiceTypeSummary?: string;
}

export interface CompletionSummaryKPIs {
  totalActiveFranchisees: number;
  completedCount: number;
  pendingCount: number;
  completionRatePct: number;
  totalCustomersInvoiced: number;
  totalSignedCustomers: number;
  totalInvoicedAmount: number;
  totalNoServicesCount: number;
  totalCancelledCount: number;
  totalReconciledCount: number;
  cancellationStageSummary: {
    pending: number;
    inProgress: number;
    finalized: number;
  };
}

export type CompletionSortColumn =
  | 'franchiseeName'
  | 'status'
  | 'submittedByName'
  | 'completedAt'
  | 'invoicedCustomersCount'
  | 'customersNotInvoiced'
  | 'noServicesCount'
  | 'cancelledCount'
  | 'topPartnerProgram'
  | 'totalReconciledCount'
  | 'totalInvoicedAmount';

export type SortDirection = 'asc' | 'desc';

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
  let totalNoServicesCount = 0;
  let totalCancelledCount = 0;
  let totalReconciledCount = 0;
  let cancelPending = 0;
  let cancelInProgress = 0;
  let cancelFinalized = 0;

  for (const row of rows) {
    if (row.isCompleted) {
      completedCount++;
      totalCustomersInvoiced += row.invoicedCustomersCount;
      totalSignedCustomers += row.totalSignedCustomers;
      totalInvoicedAmount += row.totalInvoicedAmount;
      totalNoServicesCount += row.noServicesCount;
      totalCancelledCount += row.cancelledCount;
      totalReconciledCount += row.totalReconciledCount;

      for (const item of row.cancelledCustomers) {
        const step = item.csStageStep ?? 1;
        if (step === 3) {
          cancelFinalized++;
        } else if (step === 2) {
          cancelInProgress++;
        } else {
          cancelPending++;
        }
      }
      // Fallback if cancelledCount > cancelledCustomers.length (legacy docs without array items)
      const uncounted = Math.max(0, row.cancelledCount - row.cancelledCustomers.length);
      cancelPending += uncounted;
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
    totalNoServicesCount,
    totalCancelledCount,
    totalReconciledCount,
    cancellationStageSummary: {
      pending: cancelPending,
      inProgress: cancelInProgress,
      finalized: cancelFinalized,
    },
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

function getStatusSortRank(row: FranchiseeCompletionRow): number {
  if (!row.isCompleted) return 0;
  return row.isLocked ? 2 : 1;
}

/**
 * Sorts completion rows by any table column while keeping pending/incomplete
 * rows ordered predictably at the bottom for completion-specific columns.
 */
export function sortCompletionRows(
  rows: FranchiseeCompletionRow[],
  sortColumn: CompletionSortColumn,
  sortDirection: SortDirection
): FranchiseeCompletionRow[] {
  const dir = sortDirection === 'asc' ? 1 : -1;
  const copy = [...rows];

  copy.sort((a, b) => {
    if (sortColumn === 'franchiseeName') {
      return (
        a.franchiseeName.localeCompare(b.franchiseeName, undefined, {
          numeric: true,
          sensitivity: 'base',
        }) * dir
      );
    }

    if (sortColumn === 'status') {
      const rankDiff = getStatusSortRank(a) - getStatusSortRank(b);
      if (rankDiff !== 0) return rankDiff * dir;
      return a.franchiseeName.localeCompare(b.franchiseeName, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }

    // For completion-only columns, keep uncompleted (pending) rows below completed rows
    if (a.isCompleted !== b.isCompleted) {
      return a.isCompleted ? -1 : 1;
    }

    switch (sortColumn) {
      case 'submittedByName': {
        const aName = (a.submittedByName || '').trim();
        const bName = (b.submittedByName || '').trim();
        if (!aName && bName) return 1;
        if (aName && !bName) return -1;
        const cmp = aName.localeCompare(bName, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
        if (cmp !== 0) return cmp * dir;
        break;
      }

      case 'completedAt': {
        const aTime = a.completedAt ? new Date(a.completedAt).getTime() : NaN;
        const bTime = b.completedAt ? new Date(b.completedAt).getTime() : NaN;
        const aValid = Number.isFinite(aTime);
        const bValid = Number.isFinite(bTime);
        if (!aValid && bValid) return 1;
        if (aValid && !bValid) return -1;
        if (aValid && bValid && aTime !== bTime) {
          return (aTime - bTime) * dir;
        }
        break;
      }

      case 'invoicedCustomersCount': {
        if (a.invoicedCustomersCount !== b.invoicedCustomersCount) {
          return (a.invoicedCustomersCount - b.invoicedCustomersCount) * dir;
        }
        if (a.totalSignedCustomers !== b.totalSignedCustomers) {
          return (a.totalSignedCustomers - b.totalSignedCustomers) * dir;
        }
        break;
      }

      case 'customersNotInvoiced': {
        const aNot = a.customersNotInvoiced ?? Math.max(0, a.totalSignedCustomers - a.invoicedCustomersCount);
        const bNot = b.customersNotInvoiced ?? Math.max(0, b.totalSignedCustomers - b.invoicedCustomersCount);
        if (aNot !== bNot) {
          return (aNot - bNot) * dir;
        }
        break;
      }

      case 'topPartnerProgram': {
        const aTop = (a.topPartnerProgram || '').trim();
        const bTop = (b.topPartnerProgram || '').trim();
        if (!aTop && bTop) return 1;
        if (aTop && !bTop) return -1;
        const cmp = aTop.localeCompare(bTop, undefined, { sensitivity: 'base' });
        if (cmp !== 0) return cmp * dir;
        break;
      }

      case 'noServicesCount': {
        if (a.noServicesCount !== b.noServicesCount) {
          return (a.noServicesCount - b.noServicesCount) * dir;
        }
        break;
      }

      case 'cancelledCount': {
        if (a.cancelledCount !== b.cancelledCount) {
          return (a.cancelledCount - b.cancelledCount) * dir;
        }
        break;
      }

      case 'totalReconciledCount': {
        if (a.totalReconciledCount !== b.totalReconciledCount) {
          return (a.totalReconciledCount - b.totalReconciledCount) * dir;
        }
        break;
      }

      case 'totalInvoicedAmount': {
        if (a.totalInvoicedAmount !== b.totalInvoicedAmount) {
          return (a.totalInvoicedAmount - b.totalInvoicedAmount) * dir;
        }
        break;
      }
    }

    return a.franchiseeName.localeCompare(b.franchiseeName, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  return copy;
}

export function normalizeCancellationCsStage(
  rawStatus?: string | null,
  scheduledDate?: string | null
): {
  stage: CancellationCsStage;
  label: string;
  step: 1 | 2 | 3;
  rawStatus: string;
} {
  const status = String(rawStatus || '').trim();
  const lower = status.toLowerCase();

  if (lower === 'cancelled' || lower === 'canceled' || lower === 'lost customer') {
    return {
      stage: 'cancelled',
      label: 'Cancellation Finalized',
      step: 3,
      rawStatus: status || 'Cancelled',
    };
  }
  if (lower === 'saved' || lower === 'retained') {
    return {
      stage: 'saved',
      label: 'Saved by CS',
      step: 3,
      rawStatus: status || 'Saved',
    };
  }
  if (lower === 'scheduled' || (scheduledDate && lower !== 'pending')) {
    return {
      stage: 'scheduled',
      label: 'Scheduled for Cancellation',
      step: 2,
      rawStatus: status || 'Scheduled',
    };
  }
  if (
    lower === 'in progress' ||
    lower === 'in review' ||
    lower === 'save stage' ||
    lower === 'processing'
  ) {
    return {
      stage: 'in_progress',
      label: lower === 'save stage' ? 'Retention / Save Stage' : 'In CS Review',
      step: 2,
      rawStatus: status,
    };
  }

  return {
    stage: 'pending',
    label: 'Awaiting CS Review',
    step: 1,
    rawStatus: status || 'Pending',
  };
}

function getStagePriority(step: 1 | 2 | 3, stage: CancellationCsStage): number {
  if (step === 3) return stage === 'cancelled' ? 5 : 4;
  if (step === 2) return stage === 'scheduled' ? 3 : 2;
  return 1;
}

/**
 * Enriches `cancelledCustomers` on each completion row with live Customer Success
 * processing status and stage from `cancellations` and `cs_requests`.
 */
export function enrichRowsWithCsCancellationStatus(
  rows: FranchiseeCompletionRow[],
  csRecords: RawCsCancellationRecord[]
): FranchiseeCompletionRow[] {
  const bestByLeadId = new Map<string, RawCsCancellationRecord>();
  const bestByCompanyName = new Map<string, RawCsCancellationRecord>();

  const pickBetter = (
    existing: RawCsCancellationRecord | undefined,
    candidate: RawCsCancellationRecord
  ): RawCsCancellationRecord => {
    if (!existing) return candidate;
    const exMeta = normalizeCancellationCsStage(existing.status, existing.scheduledCancellationDate);
    const candMeta = normalizeCancellationCsStage(candidate.status, candidate.scheduledCancellationDate);
    return getStagePriority(candMeta.step, candMeta.stage) >=
      getStagePriority(exMeta.step, exMeta.stage)
      ? candidate
      : existing;
  };

  for (const rec of csRecords) {
    if (rec.requestType && rec.requestType !== 'cancellation') continue;
    const lid = String(rec.leadId || '').trim();
    const ppid = String(rec.prospectPlusId || '').trim();
    const cname = normalizeName(rec.companyName);

    if (lid) bestByLeadId.set(lid, pickBetter(bestByLeadId.get(lid), rec));
    if (ppid) bestByLeadId.set(ppid, pickBetter(bestByLeadId.get(ppid), rec));
    if (cname) bestByCompanyName.set(cname, pickBetter(bestByCompanyName.get(cname), rec));
  }

  return rows.map((row) => {
    if (row.cancelledCustomers.length === 0) return row;

    const enrichedCancelled = row.cancelledCustomers.map((item) => {
      const match =
        (item.companyId ? bestByLeadId.get(String(item.companyId).trim()) : undefined) ||
        (item.prospectPlusId ? bestByLeadId.get(String(item.prospectPlusId).trim()) : undefined) ||
        (item.companyName ? bestByCompanyName.get(normalizeName(item.companyName)) : undefined);

      if (!match) {
        const fallback = normalizeCancellationCsStage('Pending', null);
        return {
          ...item,
          csStatus: fallback.rawStatus,
          csStage: fallback.stage,
          csStageLabel: fallback.label,
          csStageStep: fallback.step,
        };
      }

      const meta = normalizeCancellationCsStage(match.status, match.scheduledCancellationDate);
      return {
        ...item,
        csStatus: meta.rawStatus,
        csStage: meta.stage,
        csStageLabel: meta.label,
        csStageStep: meta.step,
        csProcessedBy:
          match.serviceCancelledBy ||
          match.cancelledBy ||
          match.processedBy ||
          match.assignedTo ||
          null,
        csProcessedAt:
          match.serviceCancelledOnDate ||
          match.savedDate ||
          match.cancelledAt ||
          match.updatedAt ||
          null,
        csSaveStrategy: match.saveStrategy || null,
        csTicketId: match.id || null,
      };
    });

    return {
      ...row,
      cancelledCustomers: enrichedCancelled,
    };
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

export const UNDO_COMPLETION_ALLOWED_ROLES = new Set([
  'admin',
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
  'finance manager',
  'finance_manager',
  'finanace manager',
]);

/**
 * Checks whether a user (via their profile role(s) or superadmin flag) is permitted
 * to undo monthly invoicing completion for a franchisee.
 * Restricted to Admins, Superadmins, and Finance Managers.
 */
export function canUndoInvoicingCompletion(
  userProfile?: {
    role?: unknown;
    activeRole?: unknown;
    assignedRoles?: unknown;
    isSuperAdmin?: unknown;
  } | null,
  isSuperAdmin = false
): boolean {
  if (isSuperAdmin || userProfile?.isSuperAdmin === true) {
    return true;
  }
  if (!userProfile) return false;

  const primaryRole = String(userProfile.activeRole || userProfile.role || '')
    .toLowerCase()
    .trim();
  if (primaryRole && UNDO_COMPLETION_ALLOWED_ROLES.has(primaryRole)) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];
  return assignedRoles.some((r) => UNDO_COMPLETION_ALLOWED_ROLES.has(r));
}

/**
 * Builds the deterministic Firestore document ID for `franchisee_invoicing_completions`.
 */
export function buildCompletionDocId(franchiseeName: string, billingMonth: string): string {
  const sanitized = String(franchiseeName || 'all')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
  return `${sanitized}_${billingMonth.trim()}`;
}

function getAustraliaSydneyDateParts(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value || now.getFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || now.getMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value || now.getDate());
  return { year, month, day };
}

/**
 * Returns the current calendar billing month (`YYYY-MM`) in Australia/Sydney time.
 */
export function getCurrentAustraliaBillingMonth(now: Date = new Date()): string {
  const { year, month } = getAustraliaSydneyDateParts(now);
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Default Billing Month Rule for Monthly Invoicing Completion:
 * During the first 2 weeks of a new month (day <= 14 in Australia/Sydney),
 * default to the previous month. From day 15 onwards, default to the current month.
 */
export function getDefaultCompletionBillingMonth(now: Date = new Date()): {
  yearMonth: string;
  isFirstTwoWeeksRule: boolean;
} {
  const { year, month, day } = getAustraliaSydneyDateParts(now);
  const isFirstTwoWeeksRule = day <= 14;
  if (isFirstTwoWeeksRule) {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    return {
      yearMonth: `${prevYear}-${String(prevMonth).padStart(2, '0')}`,
      isFirstTwoWeeksRule: true,
    };
  }
  return {
    yearMonth: `${year}-${String(month).padStart(2, '0')}`,
    isFirstTwoWeeksRule: false,
  };
}
