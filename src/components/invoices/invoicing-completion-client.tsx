'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { PageHeader } from '@/components/ui/page-header';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  Calendar,
  CalendarOff,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Loader2,
  Lock,
  Percent,
  RefreshCw,
  RotateCcw,
  Search,
  Store,
  Users,
  DollarSign,
} from 'lucide-react';
import {
  buildCompletionCsv,
  canUndoInvoicingCompletion,
  filterCompletionRows,
  getCurrentAustraliaBillingMonth,
  getDefaultCompletionBillingMonth,
  sortCompletionRows,
  type CompletionFilterState,
  type CompletionSortColumn,
  type CompletionSummaryKPIs,
  type FranchiseeCompletionRow,
  type SortDirection,
} from '@/lib/invoicing-completion-utils';
import {
  buildCompletedFranchiseeInvoicesCsv,
  type CompletedFranchiseeInvoiceExportItem,
  type InvoicingReportingPayload,
} from '@/lib/invoicing-completion-reporting';
import { InvoicingCompletionDrawer } from '@/components/invoices/invoicing-completion-drawer';
import { InvoicingCompletionReporting } from '@/components/invoices/invoicing-completion-reporting';
import {
  InvoicingCustomerExceptionDialog,
  type ExceptionDialogTab,
} from '@/components/invoices/invoicing-customer-exception-lists';
import { useToast } from '@/hooks/use-toast';

function buildRecentMonthOptions(count = 14): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  const current = getCurrentAustraliaBillingMonth();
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
  totalNoServicesCount: 0,
  totalCancelledCount: 0,
  totalReconciledCount: 0,
  cancellationStageSummary: {
    pending: 0,
    inProgress: 0,
    finalized: 0,
  },
};

const DEFAULT_DESC_COLUMNS = new Set<CompletionSortColumn>([
  'completedAt',
  'invoicedCustomersCount',
  'noServicesCount',
  'cancelledCount',
  'totalReconciledCount',
  'totalInvoicedAmount',
]);

export function InvoicingCompletionClient() {
  const { user, userProfile, isSuperAdmin } = useAuth();
  const { toast } = useToast();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Monthly Invoicing Completion');

  const canUndoCompletion = useMemo(
    () => canUndoInvoicingCompletion(userProfile, isSuperAdmin),
    [userProfile, isSuperAdmin]
  );

  const defaultMonthInfo = useMemo(() => getDefaultCompletionBillingMonth(), []);
  const monthOptions = useMemo(() => buildRecentMonthOptions(14), []);

  const initialFilters = useMemo<CompletionFilterState>(
    () => ({
      billingMonth: defaultMonthInfo.yearMonth,
      status: 'completed',
      franchisee: 'all',
      search: '',
    }),
    [defaultMonthInfo.yearMonth]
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
  const [exceptionDialogOpen, setExceptionDialogOpen] = useState<boolean>(false);
  const [exceptionDialogTab, setExceptionDialogTab] = useState<ExceptionDialogTab>('not_invoiced');
  const [exceptionNoServicesOnly, setExceptionNoServicesOnly] = useState<boolean>(false);
  const [gstMode, setGstMode] = useState<'inc' | 'ex'>('inc');
  const [report, setReport] = useState<InvoicingReportingPayload | null>(null);
  const [isReportLoading, setIsReportLoading] = useState<boolean>(true);
  const [reportErrorMsg, setReportErrorMsg] = useState<string | null>(null);
  const [sortColumn, setSortColumn] = useState<CompletionSortColumn>('completedAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [undoTargetRow, setUndoTargetRow] = useState<FranchiseeCompletionRow | null>(null);
  const [undoReason, setUndoReason] = useState<string>('');
  const [isUndoing, setIsUndoing] = useState<boolean>(false);
  const [isExportingInvoices, setIsExportingInvoices] = useState<boolean>(false);
  const [exportInvoicesDialogOpen, setExportInvoicesDialogOpen] = useState<boolean>(false);
  const [selectedExportFranchisees, setSelectedExportFranchisees] = useState<string[]>([]);
  const [selectedExportPartnerPrograms, setSelectedExportPartnerPrograms] = useState<string[]>([]);
  const [selectedExportInvoiceTypes, setSelectedExportInvoiceTypes] = useState<string[]>([]);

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

  const fetchReport = useCallback(
    async (billingMonth: string, franchisee: string) => {
      if (!user) return;
      setIsReportLoading(true);
      setReportErrorMsg(null);
      try {
        const token = await user.getIdToken();
        const params = new URLSearchParams({
          billingMonth,
          franchisee: franchisee || 'all',
        });
        const res = await fetch(`/api/invoices/completions/reporting?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load invoicing analytics.');
        }
        setReport(data.report || null);
      } catch (err: any) {
        setReportErrorMsg(err?.message || 'Could not load invoicing analytics.');
      } finally {
        setIsReportLoading(false);
      }
    },
    [user]
  );

  const openUndoDialog = useCallback((row: FranchiseeCompletionRow) => {
    setUndoReason('');
    setUndoTargetRow(row);
  }, []);

  const handleConfirmUndo = useCallback(async () => {
    if (!user || !undoTargetRow) return;
    setIsUndoing(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/invoices/completions/undo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          franchiseeName: undoTargetRow.franchiseeName,
          billingMonth: undoTargetRow.billingMonth,
          reason: undoReason.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to undo invoicing completion.');
      }

      const unlockedCount = Number(data.unlockedInvoicesCount || 0);
      toast({
        title: 'Invoice Completion Undone',
        description: `${undoTargetRow.franchiseeName} (${undoTargetRow.billingMonthLabel}) has been reopened. ${unlockedCount} ${unlockedCount === 1 ? 'invoice' : 'invoices'} unlocked.`,
      });

      if (selectedRow?.key === undoTargetRow.key) {
        setDrawerOpen(false);
        setSelectedRow(null);
      }
      setUndoTargetRow(null);
      setUndoReason('');

      await Promise.all([
        fetchCompletions(appliedFilters.billingMonth),
        fetchReport(appliedFilters.billingMonth, appliedFilters.franchisee),
      ]);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Undo Failed',
        description: err?.message || 'Could not undo invoicing completion.',
      });
    } finally {
      setIsUndoing(false);
    }
  }, [
    user,
    undoTargetRow,
    undoReason,
    toast,
    selectedRow,
    fetchCompletions,
    fetchReport,
    appliedFilters.billingMonth,
    appliedFilters.franchisee,
  ]);

  useEffect(() => {
    fetchCompletions(appliedFilters.billingMonth);
  }, [fetchCompletions, appliedFilters.billingMonth]);

  useEffect(() => {
    fetchReport(appliedFilters.billingMonth, appliedFilters.franchisee);
  }, [fetchReport, appliedFilters.billingMonth, appliedFilters.franchisee]);

  const enrichedRows = useMemo(() => {
    if (!report || report.franchisees.length === 0) return rows;
    const byKey = new Map(report.franchisees.map((f) => [f.key, f]));
    return rows.map((row) => {
      const rep = byKey.get(row.key);
      if (!rep) return row;
      return {
        ...row,
        customersInvoicedEffective: rep.customersInvoiced,
        customersNotInvoiced: rep.customersNotInvoiced,
        productOnlyNoServicesCount: rep.productOnlyNoServicesCount,
        invoiceCount: rep.invoiceCount,
        totalValueExGst: rep.totalValueExGst,
        topPartnerProgram: rep.topPartnerProgram,
        partnerSummary: rep.partnerSummary,
        invoiceTypeSummary: rep.invoiceTypeSummary,
      };
    });
  }, [rows, report]);

  const filteredRows = useMemo(
    () => filterCompletionRows(enrichedRows, appliedFilters),
    [enrichedRows, appliedFilters]
  );

  const sortedRows = useMemo(
    () => sortCompletionRows(filteredRows, sortColumn, sortDirection),
    [filteredRows, sortColumn, sortDirection]
  );

  const filteredTotals = useMemo(() => {
    let invoicedCustomers = 0;
    let signedCustomers = 0;
    let notInvoiced = 0;
    let noServices = 0;
    let productOnlyNoServices = 0;
    let cancelled = 0;
    let reconciled = 0;
    let invoicedAmount = 0;

    for (const r of sortedRows) {
      if (r.isCompleted) {
        const effInvoiced = r.customersInvoicedEffective ?? r.invoicedCustomersCount;
        invoicedCustomers += effInvoiced;
        signedCustomers += r.totalSignedCustomers;
        notInvoiced +=
          r.customersNotInvoiced ??
          Math.max(0, r.totalSignedCustomers - effInvoiced - r.cancelledCount);
        noServices += r.noServicesCount;
        productOnlyNoServices += r.productOnlyNoServicesCount ?? 0;
        cancelled += r.cancelledCount;
        reconciled += r.totalReconciledCount;
        invoicedAmount +=
          gstMode === 'inc'
            ? r.totalInvoicedAmount
            : r.totalValueExGst ?? r.totalInvoicedAmount / 1.1;
      }
    }

    return {
      invoicedCustomers,
      signedCustomers,
      notInvoiced,
      noServices,
      productOnlyNoServices,
      cancelled,
      reconciled,
      invoicedAmount,
    };
  }, [sortedRows, gstMode]);

  const handleSort = (column: CompletionSortColumn) => {
    if (sortColumn === column) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortColumn(column);
    setSortDirection(DEFAULT_DESC_COLUMNS.has(column) ? 'desc' : 'asc');
  };

  const renderSortIcon = (column: CompletionSortColumn) => {
    if (sortColumn !== column) {
      return (
        <ArrowUpDown
          className="h-3.5 w-3.5 text-slate-400 opacity-60 group-hover:opacity-100 transition-opacity"
          aria-hidden="true"
        />
      );
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-[#095c7b]" aria-hidden="true" />
    );
  };

  const getAriaSort = (column: CompletionSortColumn): 'ascending' | 'descending' | 'none' => {
    if (sortColumn !== column) return 'none';
    return sortDirection === 'asc' ? 'ascending' : 'descending';
  };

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
    if (sortedRows.length === 0) {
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
        const csv = buildCompletionCsv(sortedRows);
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

  const completedFranchiseeExportOptions = useMemo(() => {
    const names = new Set<string>();
    for (const r of rows) {
      if (r.isCompleted && r.franchiseeName) {
        names.add(r.franchiseeName.trim());
      }
    }
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      .map((name) => ({ value: name, label: name }));
  }, [rows]);

  const partnerProgramExportOptions = useMemo(() => {
    const names = new Set<string>([
      'Secure Cash',
      'NeoPost',
      'Iron Mountain',
      'Dashback',
      'Standard (BAU)',
    ]);
    for (const p of report?.partnerPrograms || []) {
      if (p.partnerProgram) names.add(p.partnerProgram);
    }
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .map((name) => ({ value: name, label: name }));
  }, [report?.partnerPrograms]);

  const invoiceTypeExportOptions = useMemo(() => {
    const types = new Set<string>(['Service', 'MP Products', 'Standard']);
    for (const t of report?.invoiceTypes || []) {
      if (t.invoiceType) types.add(t.invoiceType);
    }
    return Array.from(types)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .map((name) => ({ value: name, label: name }));
  }, [report?.invoiceTypes]);

  const handleOpenExportInvoicesDialog = () => {
    if (summary.completedCount === 0) {
      toast({
        title: 'No Completed Franchisees',
        description: 'No franchisees have completed invoicing for this billing month yet.',
      });
      return;
    }
    if (appliedFilters.franchisee && appliedFilters.franchisee !== 'all') {
      setSelectedExportFranchisees([appliedFilters.franchisee]);
    } else {
      setSelectedExportFranchisees([]);
    }
    setExportInvoicesDialogOpen(true);
  };

  const handleExportCompletedInvoicesCsv = async () => {
    if (!user) return;
    if (summary.completedCount === 0) {
      toast({
        title: 'No Completed Franchisees',
        description: 'No franchisees have completed invoicing for this billing month yet.',
      });
      return;
    }

    const exportType = 'Completed Franchisees Invoices CSV';
    const grant = exportAccess.getApprovedGrant(exportType);
    if (!exportAccess.canExport && !grant) {
      const franchiseeSummary =
        selectedExportFranchisees.length > 0
          ? selectedExportFranchisees.join(', ')
          : 'All Completed Franchisees';
      const partnerSummary =
        selectedExportPartnerPrograms.length > 0
          ? selectedExportPartnerPrograms.join(', ')
          : 'All';
      const typeSummary =
        selectedExportInvoiceTypes.length > 0
          ? selectedExportInvoiceTypes.join(', ')
          : 'All';
      exportAccess.openExportRequest(
        exportType,
        `Month: ${appliedFilters.billingMonth}, Franchisees: ${franchiseeSummary}, Partner Programs: ${partnerSummary}, Invoice Types: ${typeSummary}`
      );
      return;
    }

    setIsExportingInvoices(true);
    try {
      const token = await user.getIdToken();
      const params = new URLSearchParams({
        billingMonth: appliedFilters.billingMonth,
      });
      if (selectedExportFranchisees.length > 0) {
        params.set('franchisees', selectedExportFranchisees.join(','));
      }
      if (selectedExportPartnerPrograms.length > 0) {
        params.set('partnerPrograms', selectedExportPartnerPrograms.join(','));
      }
      if (selectedExportInvoiceTypes.length > 0) {
        params.set('invoiceTypes', selectedExportInvoiceTypes.join(','));
      }

      const res = await fetch(
        `/api/invoices/completions/export-invoices?${params.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to export completed franchisee invoices.');
      }

      const invoices = (Array.isArray(data.invoices)
        ? data.invoices
        : []) as CompletedFranchiseeInvoiceExportItem[];
      if (invoices.length === 0) {
        toast({
          title: 'No Invoices to Export',
          description: 'No invoices were found for completed franchisees matching the selected filters.',
        });
        return;
      }

      const csv = buildCompletedFranchiseeInvoicesCsv(invoices);
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const franchiseeSlug =
        selectedExportFranchisees.length === 1
          ? `-${selectedExportFranchisees[0].toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
          : selectedExportFranchisees.length > 1
            ? `-${selectedExportFranchisees.length}-franchisees`
            : '';
      link.setAttribute(
        'download',
        `completed-franchisees-invoices-${appliedFilters.billingMonth}${franchiseeSlug}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      if (grant) {
        void exportAccess.consumeGrant(grant.id);
      }

      setExportInvoicesDialogOpen(false);
      const lineCount = Number(data.lineItemCount || 0);
      toast({
        title: 'Invoices Exported',
        description: `Exported ${invoices.length.toLocaleString()} ${invoices.length === 1 ? 'invoice' : 'invoices'
          } (${lineCount.toLocaleString()} line ${lineCount === 1 ? 'item' : 'items'}).`,
      });
    } catch (err: any) {
      toast({
        title: 'Export Failed',
        description: err?.message || 'Unable to export completed franchisee invoices.',
        variant: 'destructive',
      });
    } finally {
      setIsExportingInvoices(false);
    }
  };

  const selectedMonthLabel =
    monthOptions.find((m) => m.value === appliedFilters.billingMonth)?.label ||
    appliedFilters.billingMonth;

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <PageHeader
          title="Monthly Invoicing Completion"
          description={
            <>
              Franchisees that have completed customer invoicing, reconciliation, and partner/type reporting for{' '}
              {selectedMonthLabel}.
              {defaultMonthInfo.isFirstTwoWeeksRule &&
                appliedFilters.billingMonth === defaultMonthInfo.yearMonth && (
                  <span className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-amber-200/80 bg-amber-50/90 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                    Auto-selected previous month (first 2 weeks of month)
                  </span>
                )}
            </>
          }
          actions={
            <>
              <div
                role="group"
                aria-label="GST display mode"
                className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => setGstMode('inc')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${gstMode === 'inc'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Inc GST
                </button>
                <button
                  type="button"
                  onClick={() => setGstMode('ex')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${gstMode === 'ex'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Ex GST
                </button>
              </div>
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
                type="button"
                variant="outline"
                size="sm"
                onClick={handleOpenExportInvoicesDialog}
                disabled={isLoading || isExportingInvoices || summary.completedCount === 0}
                title="Export line-item CSV of all invoices for franchisees that completed invoicing this month"
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                {isExportingInvoices ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5 text-[#095c7b]" />
                )}
                {exportAccess.canExport ||
                  exportAccess.getApprovedGrant('Completed Franchisees Invoices CSV')
                  ? isExportingInvoices
                    ? 'Exporting Invoices…'
                    : 'Export Completed Invoices'
                  : 'Request Invoice Export'}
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

        {/* Unified Monthly Close Summary Strip */}
        <section
          aria-label={`Monthly invoicing summary for ${selectedMonthLabel}`}
          className="rounded-xl border border-slate-200/90 bg-white shadow-sm overflow-hidden"
        >
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-slate-200/80">
            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Completed Franchisees</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {isLoading ? '—' : <AnimatedMetric value={summary.completedCount} />}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  / {isLoading ? '—' : summary.totalActiveFranchisees} active
                </span>
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Completion Rate</span>
                <Percent className="h-4 w-4 text-[#095c7b] shrink-0" />
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {isLoading ? '—' : <AnimatedMetric value={`${summary.completionRatePct}%`} />}
                </span>
                <span className="text-xs font-medium text-amber-700 tabular-nums">
                  {isLoading ? '' : `${summary.pendingCount} pending`}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#095c7b] transition-all duration-300"
                  style={{ width: `${isLoading ? 0 : summary.completionRatePct}%` }}
                />
              </div>
            </div>

            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Customers Invoiced</span>
                <Users className="h-4 w-4 text-[#095c7b] shrink-0" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {isLoading ? '—' : <AnimatedMetric value={summary.totalCustomersInvoiced} />}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {isLoading ? '' : `of ${summary.totalSignedCustomers.toLocaleString()}`}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setExceptionDialogTab('not_invoiced');
                setExceptionNoServicesOnly(true);
                setExceptionDialogOpen(true);
              }}
              className="group p-4 sm:p-5 text-left hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b]/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>No Services (Month)</span>
                <CalendarOff className="h-4 w-4 text-slate-500 shrink-0" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <span className="text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                  {isLoading ? '—' : <AnimatedMetric value={summary.totalNoServicesCount} />}
                </span>
                <span className="text-xs text-slate-500">customers</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                {!isLoading && (report?.totals.productOnlyNoServicesCount || 0) > 0 && (
                  <span className="font-medium text-emerald-700 tabular-nums">
                    {report!.totals.productOnlyNoServicesCount} w/ other invoice
                  </span>
                )}
                <span className="font-medium text-[#095c7b] opacity-80 group-hover:opacity-100 group-hover:underline">
                  View &amp; export list
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setExceptionDialogTab('cancellations');
                setExceptionNoServicesOnly(false);
                setExceptionDialogOpen(true);
              }}
              className="group p-4 sm:p-5 bg-amber-50/30 text-left hover:bg-amber-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#095c7b]/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-700">
                <span>Needs Cancellation</span>
                <Ban className="h-4 w-4 text-amber-600 shrink-0" />
              </div>
              <div className="mt-2.5 flex items-baseline gap-1.5">
                <span
                  className={`text-2xl font-semibold tracking-tight tabular-nums ${!isLoading && summary.totalCancelledCount > 0
                    ? 'text-amber-800'
                    : 'text-slate-900'
                    }`}
                >
                  {isLoading ? '—' : <AnimatedMetric value={summary.totalCancelledCount} />}
                </span>
                <span className="text-xs text-slate-500">customers</span>
              </div>
              {!isLoading && summary.totalCancelledCount > 0 ? (
                <div
                  role="status"
                  className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums"
                >
                  {summary.cancellationStageSummary.pending > 0 && (
                    <span className="text-amber-800 font-medium">
                      {summary.cancellationStageSummary.pending} pending
                    </span>
                  )}
                  {summary.cancellationStageSummary.inProgress > 0 && (
                    <span className="text-[#095c7b] font-medium">
                      {summary.cancellationStageSummary.inProgress} in review
                    </span>
                  )}
                  {summary.cancellationStageSummary.finalized > 0 && (
                    <span className="text-emerald-700 font-medium">
                      {summary.cancellationStageSummary.finalized} finalized
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-1.5 text-[11px] font-medium text-[#095c7b] opacity-80 group-hover:opacity-100 group-hover:underline">
                  View &amp; export list
                </div>
              )}
            </button>

            <div className="p-4 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-600">
                <span>Total Invoiced ({gstMode === 'inc' ? 'Inc GST' : 'Ex GST'})</span>
                <DollarSign className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>
              <div className="mt-2.5">
                <span className="text-2xl font-semibold tracking-tight text-[#095c7b] tabular-nums">
                  {isLoading ? (
                    '—'
                  ) : (
                    <AnimatedMetric
                      value={formatAud(
                        gstMode === 'inc'
                          ? summary.totalInvoicedAmount
                          : report?.totals.totalValueExGst ?? summary.totalInvoicedAmount / 1.1
                      )}
                    />
                  )}
                </span>
              </div>
            </div>
          </div>
        </section>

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

        {/* Completed Franchisees Visual Analytics (Customer Outcomes Pie, Partner Programs, Invoice Types) */}
        <InvoicingCompletionReporting
          report={report}
          isLoading={isReportLoading}
          errorMsg={reportErrorMsg}
          onRetry={() => fetchReport(appliedFilters.billingMonth, appliedFilters.franchisee)}
          billingMonthLabel={selectedMonthLabel}
          gstMode={gstMode}
        />

        {/* Unified Franchisee Completion & Invoicing Ledger */}
        <div className="rounded-xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 bg-slate-50/60">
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
                {isLoading ? '…' : sortedRows.length}
              </Badge>
            </div>
            <span className="text-xs text-slate-500">
              Showing {selectedMonthLabel}
            </span>
          </div>

          {errorMsg ? (
            <div className="p-10 text-center space-y-3">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900">Unable to load invoicing completions</p>
                <p className="text-xs text-red-600">{errorMsg}</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchCompletions(appliedFilters.billingMonth)}
                className="border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Retry
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                    <TableHead aria-sort={getAriaSort('franchiseeName')} className="font-semibold text-slate-700">
                      <button
                        type="button"
                        onClick={() => handleSort('franchiseeName')}
                        className="group inline-flex items-center gap-1.5 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Franchisee</span>
                        {renderSortIcon('franchiseeName')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('status')} className="font-semibold text-slate-700">
                      <button
                        type="button"
                        onClick={() => handleSort('status')}
                        className="group inline-flex items-center gap-1.5 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Status</span>
                        {renderSortIcon('status')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('submittedByName')} className="font-semibold text-slate-700">
                      <button
                        type="button"
                        onClick={() => handleSort('submittedByName')}
                        className="group inline-flex items-center gap-1.5 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Completed By</span>
                        {renderSortIcon('submittedByName')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('completedAt')} className="font-semibold text-slate-700">
                      <button
                        type="button"
                        onClick={() => handleSort('completedAt')}
                        className="group inline-flex items-center gap-1.5 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Completed At</span>
                        {renderSortIcon('completedAt')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('invoicedCustomersCount')} className="font-semibold text-slate-700 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('invoicedCustomersCount')}
                        className="group inline-flex items-center justify-end gap-1.5 ml-auto hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Invoiced</span>
                        {renderSortIcon('invoicedCustomersCount')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('customersNotInvoiced')} className="font-semibold text-slate-700 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('customersNotInvoiced')}
                        className="group inline-flex items-center justify-end gap-1.5 ml-auto hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Not Invoiced</span>
                        {renderSortIcon('customersNotInvoiced')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('noServicesCount')} className="font-semibold text-slate-700 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('noServicesCount')}
                        className="group inline-flex items-center justify-end gap-1.5 ml-auto hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>No Services</span>
                        {renderSortIcon('noServicesCount')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('cancelledCount')} className="font-semibold text-slate-700 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('cancelledCount')}
                        className="group inline-flex items-center justify-end gap-1.5 ml-auto hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>To Cancel</span>
                        {renderSortIcon('cancelledCount')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('totalReconciledCount')} className="font-semibold text-slate-700 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('totalReconciledCount')}
                        className="group inline-flex items-center justify-end gap-1.5 ml-auto hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Reconciled</span>
                        {renderSortIcon('totalReconciledCount')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('topPartnerProgram')} className="font-semibold text-slate-700">
                      <button
                        type="button"
                        onClick={() => handleSort('topPartnerProgram')}
                        className="group inline-flex items-center gap-1.5 hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Partner &amp; Type Mix</span>
                        {renderSortIcon('topPartnerProgram')}
                      </button>
                    </TableHead>
                    <TableHead aria-sort={getAriaSort('totalInvoicedAmount')} className="font-semibold text-slate-700 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('totalInvoicedAmount')}
                        className="group inline-flex items-center justify-end gap-1.5 ml-auto hover:text-[#095c7b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]/40 rounded px-1 -mx-1 py-0.5 transition-colors"
                      >
                        <span>Total Value ({gstMode === 'inc' ? 'Inc' : 'Ex'})</span>
                        {renderSortIcon('totalInvoicedAmount')}
                      </button>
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
                          <Skeleton className="h-4 w-10 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-10 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-10 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-32" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-4 w-24 ml-auto" />
                        </TableCell>
                        <TableCell>
                          <Skeleton className="h-8 w-20 ml-auto" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : sortedRows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={12} className="h-40 text-center">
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
                    sortedRows.map((row) => (
                      <TableRow
                        key={row.key}
                        tabIndex={0}
                        className="cursor-pointer hover:bg-[#095c7b]/[0.03] focus-visible:outline-none focus-visible:bg-[#095c7b]/[0.05] transition-colors"
                        onClick={() => {
                          setSelectedRow(row);
                          setDrawerOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedRow(row);
                            setDrawerOpen(true);
                          }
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
                        <TableCell className="text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {row.isCompleted ? formatCompletedAt(row.completedAt) : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.isCompleted ? (
                            <div className="inline-flex flex-col items-end">
                              <span className="text-sm font-medium text-slate-900">
                                {row.customersInvoicedEffective ?? row.invoicedCustomersCount}
                                <span className="text-xs font-normal text-slate-500">
                                  {' '}
                                  / {row.totalSignedCustomers}
                                </span>
                              </span>
                              {typeof row.invoiceCount === 'number' && row.invoiceCount > 0 && (
                                <span className="text-[10px] text-slate-500">
                                  {row.invoiceCount} {row.invoiceCount === 1 ? 'invoice' : 'invoices'}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm text-slate-700">
                          {row.isCompleted
                            ? (
                              row.customersNotInvoiced ??
                              Math.max(
                                0,
                                row.totalSignedCustomers -
                                (row.customersInvoicedEffective ?? row.invoicedCustomersCount) -
                                row.cancelledCount
                              )
                            ).toLocaleString()
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.isCompleted ? (
                            row.noServicesCount > 0 ? (
                              <div className="inline-flex flex-col items-end gap-0.5">
                                <Badge
                                  variant="outline"
                                  className="bg-slate-100 text-slate-700 border-slate-300 tabular-nums"
                                >
                                  {row.noServicesCount}
                                </Badge>
                                {(row.productOnlyNoServicesCount || 0) > 0 && (
                                  <span className="text-[10px] font-medium text-emerald-700 whitespace-nowrap">
                                    {row.productOnlyNoServicesCount} w/ other invoice
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">0</span>
                            )
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {row.isCompleted ? (
                            row.cancelledCount > 0 ? (
                              <div className="inline-flex flex-col items-end gap-0.5">
                                <Badge
                                  variant="outline"
                                  className="bg-rose-50 text-rose-700 border-rose-200 tabular-nums"
                                >
                                  {row.cancelledCount}
                                </Badge>
                                {row.cancelledCustomers.length > 0 && (() => {
                                  const finalized = row.cancelledCustomers.filter((c) => c.csStageStep === 3).length;
                                  const inReview = row.cancelledCustomers.filter((c) => c.csStageStep === 2).length;
                                  const pending = row.cancelledCustomers.length - finalized - inReview;
                                  if (finalized === row.cancelledCustomers.length) {
                                    return (
                                      <span className="text-[10px] font-medium text-emerald-700">
                                        CS finalized
                                      </span>
                                    );
                                  }
                                  if (inReview > 0 && pending === 0) {
                                    return (
                                      <span className="text-[10px] font-medium text-[#095c7b]">
                                        {inReview} in CS review
                                      </span>
                                    );
                                  }
                                  return (
                                    <span className="text-[10px] font-medium text-amber-700">
                                      {pending > 0 ? `${pending} CS pending` : `${finalized}/${row.cancelledCustomers.length} done`}
                                    </span>
                                  );
                                })()}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">0</span>
                            )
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
                        <TableCell className="max-w-[220px]">
                          {row.isCompleted ? (
                            row.partnerSummary && row.partnerSummary !== '—' ? (
                              <div>
                                <div className="text-xs font-medium text-slate-800 truncate" title={row.partnerSummary}>
                                  {row.partnerSummary}
                                </div>
                                {row.invoiceTypeSummary && row.invoiceTypeSummary !== '—' && (
                                  <div className="text-[11px] text-slate-500 truncate" title={row.invoiceTypeSummary}>
                                    {row.invoiceTypeSummary}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                          {row.isCompleted
                            ? formatAud(
                              gstMode === 'inc'
                                ? row.totalInvoicedAmount
                                : row.totalValueExGst ?? row.totalInvoicedAmount / 1.1
                            )
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canUndoCompletion && row.isCompleted && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openUndoDialog(row);
                                }}
                                title={`Undo invoicing completion for ${row.franchiseeName}`}
                                className="h-8 text-xs border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                              >
                                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                                Undo
                              </Button>
                            )}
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
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
                {!isLoading && sortedRows.length > 0 && (
                  <TableFooter className="bg-slate-50/90 border-t border-slate-200 font-semibold text-slate-800">
                    <TableRow className="hover:bg-slate-50/90">
                      <TableCell colSpan={4} className="text-xs uppercase tracking-wide text-slate-600">
                        Filtered Totals ({sortedRows.length}{' '}
                        {sortedRows.length === 1 ? 'franchisee' : 'franchisees'})
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums text-slate-900">
                        {filteredTotals.invoicedCustomers.toLocaleString()}
                        <span className="text-xs font-normal text-slate-500">
                          {' '}
                          / {filteredTotals.signedCustomers.toLocaleString()}
                        </span>
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums text-slate-900">
                        {filteredTotals.notInvoiced.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums text-slate-900">
                        <div>{filteredTotals.noServices.toLocaleString()}</div>
                        {filteredTotals.productOnlyNoServices > 0 && (
                          <div className="text-[10px] font-medium text-emerald-700">
                            {filteredTotals.productOnlyNoServices.toLocaleString()} w/ other invoice
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums text-rose-700">
                        {filteredTotals.cancelled.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right text-sm tabular-nums text-amber-800">
                        {filteredTotals.reconciled.toLocaleString()}
                      </TableCell>
                      <TableCell />
                      <TableCell className="text-right text-sm tabular-nums text-[#095c7b] whitespace-nowrap">
                        {formatAud(filteredTotals.invoicedAmount)}
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </div>
          )}
        </div>
      </div>

      <InvoicingCustomerExceptionDialog
        open={exceptionDialogOpen}
        onOpenChange={setExceptionDialogOpen}
        initialTab={exceptionDialogTab}
        initialNoServicesOnly={exceptionNoServicesOnly}
        billingMonth={appliedFilters.billingMonth}
        billingMonthLabel={selectedMonthLabel}
        notInvoicedCustomers={report?.notInvoicedCustomers || []}
        completedRows={filteredRows}
        isLoadingNotInvoiced={isReportLoading}
        isLoadingCancellations={isLoading}
        canExportLabel={
          exportAccess.canExport || exportAccess.getApprovedGrant('Invoicing Completion CSV')
            ? 'Export CSV'
            : 'Request Export'
        }
        onExportCsv={(csvContent, filename, reportTitle) => {
          exportAccess.runProtectedExport(
            'Invoicing Completion CSV',
            reportTitle,
            () => {
              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.setAttribute('download', filename);
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              URL.revokeObjectURL(url);
            }
          );
        }}
      />

      <InvoicingCompletionDrawer
        row={selectedRow}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        canUndo={canUndoCompletion}
        onRequestUndo={openUndoDialog}
      />

      <Dialog
        open={Boolean(undoTargetRow)}
        onOpenChange={(open) => {
          if (!open && !isUndoing) {
            setUndoTargetRow(null);
            setUndoReason('');
          }
        }}
      >
        <DialogContent className="sm:max-w-[460px] bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-900">
              <RotateCcw className="h-4 w-4 text-rose-600" />
              Undo Invoice Completion
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1">
              Are you sure you want to undo monthly invoicing completion for{' '}
              <span className="font-semibold text-slate-900">
                {undoTargetRow?.franchiseeName}
              </span>{' '}
              ({undoTargetRow?.billingMonthLabel})?
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 space-y-1">
              <p className="font-semibold">What this will do:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
                <li>Remove the completion record so the franchisee returns to Pending.</li>
                <li>Unlock all invoices for this territory in {undoTargetRow?.billingMonthLabel} so they can be edited or new invoices created.</li>
                <li>Record this action in the audit log.</li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="undo-completion-reason" className="text-xs font-semibold text-slate-700">
                Reason (optional)
              </Label>
              <Textarea
                id="undo-completion-reason"
                value={undoReason}
                onChange={(e) => setUndoReason(e.target.value)}
                placeholder="e.g. Franchisee needs to add a missed customer invoice before month-end close..."
                rows={3}
                maxLength={500}
                disabled={isUndoing}
                className="text-xs resize-none"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isUndoing}
              onClick={() => {
                setUndoTargetRow(null);
                setUndoReason('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={isUndoing}
              onClick={handleConfirmUndo}
            >
              {isUndoing ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Undoing...
                </>
              ) : (
                <>
                  <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                  Undo Completion
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Export Completed Franchisees Invoices Dialog */}
      <Dialog
        open={exportInvoicesDialogOpen}
        onOpenChange={(open) => {
          if (!isExportingInvoices) {
            setExportInvoicesDialogOpen(open);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <FileSpreadsheet className="h-4 w-4 text-[#095c7b]" />
              Export Completed Franchisees Invoices
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Export line-item invoice details for franchisees that completed invoicing for{' '}
              <strong className="text-slate-800">{selectedMonthLabel}</strong>
              {appliedFilters.franchisee !== 'all'
                ? ` (${appliedFilters.franchisee})`
                : ` (${summary.completedCount} completed ${
                    summary.completedCount === 1 ? 'franchisee' : 'franchisees'
                  })`}
              .
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Completed Franchisees
              </Label>
              <MultiSelectCombobox
                options={completedFranchiseeExportOptions}
                selected={selectedExportFranchisees}
                onSelectedChange={setSelectedExportFranchisees}
                placeholder="All Completed Franchisees"
                searchPlaceholder="Search completed franchisee..."
                emptyMessage="No completed franchisees found."
                showBulkActions={true}
                sortAlphabetically={true}
              />
              <p className="text-[11px] text-slate-500">
                Leave empty to include all completed franchisees for {selectedMonthLabel}.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Partner Programs
              </Label>
              <MultiSelectCombobox
                options={partnerProgramExportOptions}
                selected={selectedExportPartnerPrograms}
                onSelectedChange={setSelectedExportPartnerPrograms}
                placeholder="All Partner Programs"
                searchPlaceholder="Search partner program..."
                emptyMessage="No partner programs found."
                showBulkActions={true}
                sortAlphabetically={true}
              />
              <p className="text-[11px] text-slate-500">
                Leave empty to include all partner programs.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-slate-700">
                Invoice Types
              </Label>
              <MultiSelectCombobox
                options={invoiceTypeExportOptions}
                selected={selectedExportInvoiceTypes}
                onSelectedChange={setSelectedExportInvoiceTypes}
                placeholder="All Invoice Types"
                searchPlaceholder="Search invoice type..."
                emptyMessage="No invoice types found."
                showBulkActions={true}
                sortAlphabetically={true}
              />
              <p className="text-[11px] text-slate-500">
                Leave empty to include all invoice types.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isExportingInvoices}
              onClick={() => setExportInvoicesDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isExportingInvoices}
              onClick={handleExportCompletedInvoicesCsv}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              {isExportingInvoices ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Exporting…
                </>
              ) : (
                <>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  {exportAccess.canExport ||
                  exportAccess.getApprovedGrant('Completed Franchisees Invoices CSV')
                    ? 'Export CSV'
                    : 'Request Export'}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
