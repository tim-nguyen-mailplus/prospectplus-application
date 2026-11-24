'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { PageHeader } from '@/components/ui/page-header';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Lock,
  Percent,
  Search,
  Store,
  Users,
  DollarSign,
} from 'lucide-react';
import {
  buildCompletionCsv,
  filterCompletionRows,
  type CompletionFilterState,
  type CompletionSummaryKPIs,
  type FranchiseeCompletionRow,
} from '@/lib/invoicing-completion-utils';
import { InvoicingCompletionDrawer } from '@/components/invoices/invoicing-completion-drawer';
import { useToast } from '@/hooks/use-toast';

function getCurrentBillingMonth(): string {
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

function buildRecentMonthOptions(count = 14): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  const current = getCurrentBillingMonth();
  const [startYear, startMonth] = current.split('-').map(Number);

  for (let i = 0; i < count; i++) {
    const d = new Date(startYear, startMonth - 1 - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const value = `${yyyy}-${mm}`;
    const label = new Intl.DateTimeFormat('en-AU', {
      month: 'long',
      year: 'numeric',
    }).format(d);
    options.push({ value, label });
  }
  return options;
}

function formatAud(amount: number): string {
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

function formatCompletedAt(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-AU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

const EMPTY_SUMMARY: CompletionSummaryKPIs = {
  totalActiveFranchisees: 0,
  completedCount: 0,
  pendingCount: 0,
  completionRatePct: 0,
  totalCustomersInvoiced: 0,
  totalSignedCustomers: 0,
  totalInvoicedAmount: 0,
  totalReconciledCount: 0,
};

export function InvoicingCompletionClient() {
  const { user } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Monthly Invoicing Completion');

  const defaultMonth = useMemo(() => getCurrentBillingMonth(), []);
  const monthOptions = useMemo(() => buildRecentMonthOptions(14), []);

  const initialFilters = useMemo<CompletionFilterState>(
    () => ({
      billingMonth: defaultMonth,
      status: 'completed',
      franchisee: 'all',
      search: '',
    }),
    [defaultMonth]
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<CompletionFilterState>(initialFilters);

  const [rows, setRows] = useState<FranchiseeCompletionRow[]>([]);
  const [summary, setSummary] = useState<CompletionSummaryKPIs>(EMPTY_SUMMARY);
  const [franchiseeNames, setFranchiseeNames] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<FranchiseeCompletionRow | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  const fetchCompletions = useCallback(
    async (billingMonth: string) => {
      if (!user) return;
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const token = await user.getIdToken();
        const res = await fetch(
          `/api/invoices/completions?billingMonth=${encodeURIComponent(billingMonth)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load invoicing completion data.');
        }
        setRows(Array.isArray(data.rows) ? data.rows : []);
        setSummary(data.summary || EMPTY_SUMMARY);
        setFranchiseeNames(Array.isArray(data.franchiseeOptions) ? data.franchiseeOptions : []);
      } catch (err: any) {
        const msg = err?.message || 'Could not load invoicing completion data.';
        setErrorMsg(msg);
        toast({
          variant: 'destructive',
          title: 'Load Error',
          description: msg,
        });
      } finally {
        setIsLoading(false);
      }
    },
    [user, toast]
  );

  useEffect(() => {
    fetchCompletions(appliedFilters.billingMonth);
  }, [fetchCompletions, appliedFilters.billingMonth]);

  const filteredRows = useMemo(
    () => filterCompletionRows(rows, appliedFilters),
    [rows, appliedFilters]
  );

  const franchiseeSelectOptions = useMemo(() => {
    const sorted = [...franchiseeNames].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((name) => ({ value: name, label: name })),
    ];
  }, [franchiseeNames]);

  const statusSelectOptions = useMemo(
    () => [
      { value: 'completed', label: 'Completed' },
      { value: 'pending', label: 'Pending' },
      { value: 'all', label: 'All Franchisees' },
    ],
    []
  );

  const handleExportCsv = () => {
    if (filteredRows.length === 0) {
      toast({
        title: 'Nothing to export',
        description: 'No rows match the current filters.',
      });
      return;
    }
    exportAccess.runProtectedExport(
      'Invoicing Completion CSV',
      `Month: ${appliedFilters.billingMonth}, Status: ${appliedFilters.status}`,
      () => {
        const csv = buildCompletionCsv(filteredRows);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute(
          'download',
          `franchisee-invoicing-completion-${appliedFilters.billingMonth}.csv`
        );
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
    );
  };

  const selectedMonthLabel =
    monthOptions.find((m) => m.value === appliedFilters.billingMonth)?.label ||
    appliedFilters.billingMonth;

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <PageHeader
          title="Monthly Invoicing Completion"
          description={`Franchisees that have completed customer invoicing and reconciliation for ${selectedMonthLabel}.`}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={isLoading || filteredRows.length === 0}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                {exportAccess.canExport || exportAccess.getApprovedGrant('Invoicing Completion CSV')
                  ? 'Export CSV'
                  : 'Request Export'}
              </Button>
              <Button
                asChild
                size="sm"
                className="bg-[#095c7b] hover:bg-[#07475f] text-white"
              >
                <Link href={`/admin/customer-invoicing?month=${encodeURIComponent(appliedFilters.billingMonth)}`}>
                  Customer Invoicing
                  <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            </>
          }
        />

        {/* 4-Card Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Completed Franchisees</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                {isLoading ? '—' : summary.completedCount}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                / {isLoading ? '—' : summary.totalActiveFranchisees} active
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Completion Rate</span>
              <Percent className="h-4 w-4 text-[#095c7b]" />
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                {isLoading ? '—' : `${summary.completionRatePct}%`}
              </span>
              <span className="text-xs text-amber-700 tabular-nums">
                {isLoading ? '' : `${summary.pendingCount} pending`}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#095c7b] transition-all"
                style={{ width: `${isLoading ? 0 : summary.completionRatePct}%` }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Customers Invoiced</span>
              <Users className="h-4 w-4 text-[#095c7b]" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-slate-900 tabular-nums">
                {isLoading ? '—' : summary.totalCustomersInvoiced.toLocaleString()}
              </span>
              <span className="text-xs text-slate-500 tabular-nums">
                {isLoading ? '' : `of ${summary.totalSignedCustomers.toLocaleString()} signed`}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Invoiced (Inc GST)</span>
              <DollarSign className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2">
              <span className="text-2xl font-semibold text-[#095c7b] tabular-nums">
                {isLoading ? '—' : formatAud(summary.totalInvoicedAmount)}
              </span>
            </div>
          </div>
        </div>

        {/* Staged Filter Toolbar */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-3 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-500" />
                Billing Month
              </label>
              <SearchableSelect
                value={draftFilters.billingMonth}
                onValueChange={(val) => updateDraftFilter('billingMonth', val)}
                options={monthOptions}
                placeholder="Select month..."
                searchPlaceholder="Search month..."
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-slate-500" />
                Status
              </label>
              <SearchableSelect
                value={draftFilters.status}
                onValueChange={(val) =>
                  updateDraftFilter('status', val as CompletionFilterState['status'])
                }
                options={statusSelectOptions}
                placeholder="Status..."
                searchPlaceholder="Filter status..."
              />
            </div>

            <div className="lg:col-span-3 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5 text-slate-500" />
                Franchisee
              </label>
              <SearchableSelect
                value={draftFilters.franchisee}
                onValueChange={(val) => updateDraftFilter('franchisee', val || 'all')}
                options={franchiseeSelectOptions}
                placeholder="All Franchisees"
                searchPlaceholder="Search franchisee..."
              />
            </div>

            <div className="lg:col-span-2 space-y-1.5">
              <label
                htmlFor="completion-search"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <Search className="h-3.5 w-3.5 text-slate-500" />
                Search
              </label>
              <Input
                id="completion-search"
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                placeholder="Name, ID, submitter..."
                className="h-9 text-sm"
              />
            </div>

            <div className="lg:col-span-2 flex justify-start lg:justify-end">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                onReset={() => resetFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={isLoading}
                className="w-full lg:w-auto justify-end"
              />
            </div>
          </div>
        </div>

        {/* Completion Ledger Table */}
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 bg-slate-50/50">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#095c7b]" />
              <h2 className="text-sm font-semibold text-slate-800">
                {appliedFilters.status === 'completed'
                  ? 'Completed Franchisees'
                  : appliedFilters.status === 'pending'
                  ? 'Pending Franchisees'
                  : 'All Franchisees'}
              </h2>
              <Badge variant="outline" className="text-xs tabular-nums bg-white">
                {isLoading ? '…' : filteredRows.length}
              </Badge>
            </div>
            <span className="text-xs text-slate-500">
              Showing {selectedMonthLabel}
            </span>
          </div>

          {errorMsg ? (
            <div className="p-8 text-center text-sm text-red-600">{errorMsg}</div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                    <TableHead className="font-semibold text-slate-700">Franchisee</TableHead>
                    <TableHead className="font-semibold text-slate-700">Status</TableHead>
                    <TableHead className="font-semibold text-slate-700">Completed By</TableHead>
                    <TableHead className="font-semibold text-slate-700">Completed At</TableHead>
                    <TableHead className="font-semibold text-slate-700 text-right">
                      Customers Invoiced
                    </TableHead>
                    <TableHead className="font-semibold text-slate-700 text-right">
                      Reconciled
                    </TableHead>
                    <TableHead className="font-semibold text-slate-700 text-right">
                      Total Invoiced
                    </TableHead>
                    <TableHead className="font-semibold text-slate-700 text-right">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading ? (
                    Array.from({ length: 6 }).map((_, idx) => (
                      <TableRow key={idx}>
                        <TableCell>
                          <Skeleton className="h-4 w-36" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-5 w-24" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-28" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-32" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-16 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-10 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-24 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-8 w-20 ml-auto" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : filteredRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="h-40 text-center">
                        <div className="space-y-2">
                          <p className="text-sm font-medium text-slate-700">
                            No franchisees match your current filters for {selectedMonthLabel}.
                          </p>
                          <p className="text-xs text-slate-500">
                            Try switching the status filter or selecting another billing month.
                          </p>
                          {hasActiveFilters && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => resetFilters()}
                              className="mt-2"
                            >
                              Reset Filters
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredRows.map((row) => (
                      <TableRow
                        key={row.key}
                        className="cursor-pointer hover:bg-slate-50/90"
                        onClick={() => {
                          setSelectedRow(row);
                          setDrawerOpen(true);
                        }}
                      >
                        <TableCell>
                          <div className="font-medium text-slate-900">
                            {row.franchiseeName}
                          </div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {[row.franchiseeId ? `ID: ${row.franchiseeId}` : null, row.state]
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.isCompleted ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-50 gap-1">
                                <CheckCircle2 className="h-3 w-3" />
                                Completed
                              </Badge>
                            ) : (
                              <Badge className="bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-50 gap-1">
                                <Clock className="h-3 w-3" />
                                Pending
                              </Badge>
                            )}
                            {row.isLocked && (
                              <Badge
                                variant="outline"
                                className="bg-slate-50 text-slate-600 border-slate-200 gap-1 text-[11px]"
                              >
                                <Lock className="h-2.5 w-2.5" />
                                Locked
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {row.isCompleted ? (
                            <div>
                              <div className="text-sm text-slate-800">
                                {row.submittedByName || '—'}
                              </div>
                              {row.submittedByEmail && (
                                <div className="text-xs text-slate-500">
                                  {row.submittedByEmail}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-slate-700 tabular-nums">
                          {row.isCompleted ? formatCompletedAt(row.completedAt) : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.isCompleted ? (
                            <span className="text-sm font-medium text-slate-900">
                              {row.invoicedCustomersCount}
                              <span className="text-xs font-normal text-slate-500">
                                {' '}
                                / {row.totalSignedCustomers}
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.isCompleted ? (
                            row.totalReconciledCount > 0 ? (
                              <Badge
                                variant="outline"
                                className="bg-amber-50 text-amber-700 border-amber-200 tabular-nums"
                              >
                                {row.totalReconciledCount}
                              </Badge>
                            ) : (
                              <span className="text-xs text-slate-400">0</span>
                            )
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-slate-900 tabular-nums">
                          {row.isCompleted ? formatAud(row.totalInvoicedAmount) : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRow(row);
                              setDrawerOpen(true);
                            }}
                            className="h-8 text-xs border-slate-200 text-[#095c7b] hover:bg-slate-50"
                          >
                            <Eye className="mr-1.5 h-3.5 w-3.5" />
                            Details
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>

      <InvoicingCompletionDrawer
        row={selectedRow}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
      />
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
