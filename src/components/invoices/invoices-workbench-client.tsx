'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  ExternalLink,
  FileText,
  Filter,
  ReceiptText,
  RefreshCw,
  Search,
  Store,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { PageHeader } from '@/components/ui/page-header';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useAuth } from '@/hooks/use-auth';
import { UnifiedLoaderCard } from '@/components/ui/loader';
import type { SearchableInvoiceItem } from '@/app/api/invoices/search/route';
import { InvoiceCreditDrawer } from '@/components/invoices/invoice-credit-drawer';

interface SearchSummary {
  totalCount: number;
  openCount: number;
  partialCount: number;
  creditedCount: number;
  totalInvoicedIncGst: number;
  totalCreditedIncGst: number;
  totalBalanceDue: number;
}

const STATUS_OPTIONS = [
  { value: 'Open', label: 'Open' },
  { value: 'Partial', label: 'Partial' },
  { value: 'Credited', label: 'Credited' },
  { value: 'has_credits', label: 'With Credit Memos' },
  { value: 'Paid', label: 'Paid' },
  { value: 'Voided', label: 'Voided' },
  { value: 'All', label: 'All Statuses' },
];

const WINDOW_OPTIONS = [
  { value: 'all', label: 'All Time (Default)' },
  { value: '60d', label: 'Last 60 Days' },
  { value: 'this_month', label: 'This Billing Month' },
  { value: 'last_month', label: 'Last Billing Month' },
  { value: '90d', label: 'Last 90 Days' },
  { value: 'custom', label: 'Custom Date Range' },
];

type SortColumn =
  | 'invoiceNumber'
  | 'companyName'
  | 'franchiseeName'
  | 'invoiceDate'
  | 'effectiveTerms'
  | 'totalAmountIncGst'
  | 'creditedAmount'
  | 'balanceDue'
  | 'status';

type SortDirection = 'asc' | 'desc';

const STATUS_BADGE_CLASSES: Record<string, string> = {
  Open: 'bg-amber-50 text-amber-800 border-amber-200',
  Partial: 'bg-sky-50 text-sky-800 border-sky-200',
  Credited: 'bg-teal-50 text-teal-800 border-teal-200',
  Paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Voided: 'bg-red-50 text-red-800 border-red-200',
};

function getTermsBadgeClass(terms: string): string {
  const lower = (terms || '').toLowerCase();
  if (lower.includes('receipt') || lower.includes('immediate') || lower.includes('cod')) {
    return 'bg-rose-50 text-rose-800 border-rose-200';
  }
  const match = lower.match(/\d+/);
  const days = match ? parseInt(match[0], 10) : 15;
  if (days <= 7) return 'bg-sky-50 text-sky-800 border-sky-200';
  if (days <= 15) return 'bg-teal-50 text-teal-800 border-teal-200';
  if (days <= 30) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-indigo-50 text-indigo-800 border-indigo-200';
}

function formatCurrency(val: number): string {
  return `$${Number(val || 0).toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface InvoiceFilters {
  query: string;
  status: string;
  franchiseeId: string;
  window: string;
  dateFrom: string;
  dateTo: string;
}

const DEFAULT_INVOICE_FILTERS: InvoiceFilters = {
  query: '',
  status: 'Open',
  franchiseeId: 'all',
  window: 'all',
  dateFrom: '',
  dateTo: '',
};

export function InvoicesWorkbenchClient() {
  const { user } = useAuth();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters: resetStagedFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<InvoiceFilters>(DEFAULT_INVOICE_FILTERS);

  const [sortColumn, setSortColumn] = useState<SortColumn>('invoiceDate');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  const [invoices, setInvoices] = useState<SearchableInvoiceItem[]>([]);
  const [franchisees, setFranchisees] = useState<Array<{ value: string; label: string }>>([]);
  const [summary, setSummary] = useState<SearchSummary>({
    totalCount: 0,
    openCount: 0,
    partialCount: 0,
    creditedCount: 0,
    totalInvoicedIncGst: 0,
    totalCreditedIncGst: 0,
    totalBalanceDue: 0,
  });
  const [hasMore, setHasMore] = useState(false);
  const [limit, setLimit] = useState(300);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedInvoice, setSelectedInvoice] = useState<SearchableInvoiceItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // '/' keyboard shortcut to focus search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fetchInvoices = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    setError(null);

    try {
      const token = await user.getIdToken();
      const params = new URLSearchParams({
        window: appliedFilters.window,
        status: appliedFilters.status.toLowerCase(),
        franchiseeId: appliedFilters.franchiseeId,
        limit: String(limit),
      });
      if (appliedFilters.query.trim()) params.set('q', appliedFilters.query.trim());
      if (appliedFilters.window === 'custom') {
        if (appliedFilters.dateFrom) params.set('dateFrom', appliedFilters.dateFrom);
        if (appliedFilters.dateTo) params.set('dateTo', appliedFilters.dateTo);
      }

      const res = await fetch(`/api/invoices/search?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load invoices.');
      }

      setInvoices(data.invoices || []);
      if (Array.isArray(data.franchisees) && data.franchisees.length > 0) {
        setFranchisees(data.franchisees);
      }
      if (data.summary) {
        setSummary(data.summary);
      }
      setHasMore(Boolean(data.hasMore));
    } catch (err: any) {
      setError(err?.message || 'Unable to load invoices.');
    } finally {
      setIsLoading(false);
    }
  }, [user, appliedFilters, limit]);

  useEffect(() => {
    fetchInvoices();
  }, [fetchInvoices]);

  const franchiseeOptions = useMemo(() => {
    const sorted = [...franchisees].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true })
    );
    return [{ value: 'all', label: 'All Franchisees' }, ...sorted];
  }, [franchisees]);

  const resetFilters = () => {
    setLimit(300);
    resetStagedFilters(DEFAULT_INVOICE_FILTERS);
  };

  const handleSort = (col: SortColumn) => {
    if (sortColumn === col) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(col);
      setSortDirection(
        col === 'invoiceDate' ||
          col === 'totalAmountIncGst' ||
          col === 'creditedAmount' ||
          col === 'balanceDue'
          ? 'desc'
          : 'asc'
      );
    }
  };

  const sortedInvoices = useMemo(() => {
    const copy = [...invoices];
    const dir = sortDirection === 'asc' ? 1 : -1;
    copy.sort((a, b) => {
      switch (sortColumn) {
        case 'totalAmountIncGst':
        case 'creditedAmount':
        case 'balanceDue':
          return (a[sortColumn] - b[sortColumn]) * dir;
        case 'invoiceNumber':
        case 'companyName':
        case 'franchiseeName':
        case 'invoiceDate':
        case 'effectiveTerms':
        case 'status':
        default:
          return (
            String(a[sortColumn] || '').localeCompare(
              String(b[sortColumn] || ''),
              undefined,
              { numeric: true, sensitivity: 'base' }
            ) * dir
          );
      }
    });
    return copy;
  }, [invoices, sortColumn, sortDirection]);

  const renderSortIcon = (col: SortColumn) => {
    if (sortColumn !== col) {
      return <ArrowUpDown className="h-3 w-3 opacity-45" aria-hidden="true" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#095c7b]" aria-hidden="true" />
    );
  };

  const handleOpenCreditDrawer = (inv: SearchableInvoiceItem) => {
    setSelectedInvoice(inv);
    setDrawerOpen(true);
  };

  const handleCreditSuccess = (result: {
    invoiceDocId: string;
    companyId: string;
    creditMemoId: string;
    creditMemoNumber: string;
    invoicePatch: Record<string, any>;
  }) => {
    setInvoices((prev) =>
      prev.map((inv) => {
        if (inv.docId !== result.invoiceDocId || inv.companyId !== result.companyId) {
          return inv;
        }
        const patch = result.invoicePatch || {};
        const nextCredited = Number(patch.creditedAmount ?? inv.creditedAmount);
        const nextBalance = Number(
          patch.balanceDue ?? Math.max(0, inv.totalAmountIncGst - nextCredited - inv.paidAmount)
        );
        const nextStatus = (patch.status || inv.status) as SearchableInvoiceItem['status'];
        const nextCreditMemos = Array.isArray(patch.creditMemos)
          ? patch.creditMemos
          : inv.creditMemos;

        return {
          ...inv,
          creditedAmount: nextCredited,
          balanceDue: nextBalance,
          status: nextStatus,
          creditMemos: nextCreditMemos,
        };
      })
    );
    // Refresh summary totals cleanly in background
    fetchInvoices();
  };

  if (isLoading && invoices.length === 0 && !hasActiveFilters) {
    return (
      <div className="min-h-screen bg-[#d0dfcd] flex items-center justify-center p-6">
        <UnifiedLoaderCard
          message="Loading Invoices & Credits..."
          sublabel="Fetching customer invoices and credit memo balances"
          steps={[
            'Authenticating finance session',
            'Querying customer invoices',
            'Calculating credit & AR balances',
          ]}
          completedSteps={1}
          mode="fullscreen"
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] text-slate-900">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Page Header (matches Account Lookup PageHeader typography & weight) */}
        <PageHeader
          title="Invoices & Credits"
          description="Search customer invoices across the network and process NetSuite credit memos inline."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchInvoices}
                disabled={isLoading}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50 shadow-sm"
              >
                <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isLoading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Button
                asChild
                size="sm"
                className="bg-[#095c7b] hover:bg-[#07475f] text-white shadow-sm"
              >
                <Link href="/admin/customer-invoicing">
                  <FileText className="h-3.5 w-3.5 mr-1.5" />
                  Customer Invoicing
                </Link>
              </Button>
            </>
          }
        />

        {/* 4-Card Summary KPI Strip */}
        <section
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          aria-label="Invoice summary metrics"
        >
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Matching Invoices
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {summary.totalCount.toLocaleString()}
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {summary.openCount} open · {summary.partialCount} partial
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Total Invoiced (Inc GST)
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {formatCurrency(summary.totalInvoicedIncGst)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Gross billed in current filter
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Credits Applied (Inc GST)
            </div>
            <div className="text-2xl font-bold text-[#095c7b] tabular-nums mt-1">
              {formatCurrency(summary.totalCreditedIncGst)}
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              {summary.creditedCount} invoice{summary.creditedCount === 1 ? '' : 's'} with credits
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4">
            <div className="text-xs font-medium text-slate-500 uppercase tracking-wider">
              Net Balance Due
            </div>
            <div className="text-2xl font-bold text-[#1A3D33] tabular-nums mt-1">
              {formatCurrency(summary.totalBalanceDue)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Remaining AR across results
            </div>
          </div>
        </section>

        {/* Search & Filter Toolbar */}
        <section
          className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4"
          aria-label="Search and filters"
        >
          <div className="flex flex-col lg:flex-row lg:items-end gap-3">
            {/* 1. Search Input */}
            <div className="flex-1 min-w-0 space-y-1.5">
              <label
                htmlFor="invoice-search-input"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <Search className="h-3.5 w-3.5 text-slate-400" />
                Search Invoices
              </label>
              <div className="relative">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  id="invoice-search-input"
                  ref={searchInputRef}
                  value={draftFilters.query}
                  onChange={(e) => {
                    const nextQuery = e.target.value;
                    updateDraftFilter('query', nextQuery);
                    if (/^cm[-_]?\d+/i.test(nextQuery.trim()) && draftFilters.status === 'Open') {
                      updateDraftFilter('status', 'All');
                    }
                  }}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  placeholder="Invoice #, Credit Memo #, Customer Name, Account #, or NS ID... (/)"
                  className="pl-9 pr-8 bg-white border-slate-200 focus-visible:ring-[#095c7b]"
                  aria-label="Search invoices"
                />
                {draftFilters.query && (
                  <button
                    type="button"
                    onClick={() => updateDraftFilter('query', '')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 2. Searchable & Alphabetically Sorted Franchisee Filter */}
            <div className="w-full lg:w-56 shrink-0 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5 text-slate-400" />
                Franchisee
              </label>
              <SearchableSelect
                value={draftFilters.franchiseeId}
                onValueChange={(val) => updateDraftFilter('franchiseeId', val)}
                options={franchiseeOptions}
                placeholder="All Franchisees"
                searchPlaceholder="Search franchisee..."
                emptyMessage="No matching franchisees"
                aria-label="Filter by franchisee"
              />
            </div>

            {/* 3. Searchable Status Filter */}
            <div className="w-full lg:w-40 shrink-0 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-slate-400" />
                Status
              </label>
              <SearchableSelect
                value={draftFilters.status}
                onValueChange={(val) => updateDraftFilter('status', val)}
                options={STATUS_OPTIONS}
                placeholder="Open"
                searchPlaceholder="Search status..."
                emptyMessage="No matching status"
                aria-label="Filter by status"
              />
            </div>

            {/* 4. Searchable Date Window Filter */}
            <div className="w-full lg:w-48 shrink-0 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                Date Range
              </label>
              <SearchableSelect
                value={draftFilters.window}
                onValueChange={(val) => updateDraftFilter('window', val)}
                options={WINDOW_OPTIONS}
                placeholder="All Time (Default)"
                searchPlaceholder="Search range..."
                emptyMessage="No matching range"
                aria-label="Date range"
              />
            </div>

            {/* 5. Apply Filters & Reset */}
            <div className="shrink-0">
              <ApplyFiltersButton
                onApply={() => applyFilters()}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={isLoading}
                onReset={resetFilters}
                size="default"
              />
            </div>
          </div>

          {/* Custom Date Range Pickers */}
          {draftFilters.window === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 mt-3 border-t border-slate-100">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  From Date
                </label>
                <Input
                  type="date"
                  value={draftFilters.dateFrom}
                  onChange={(e) => updateDraftFilter('dateFrom', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white border-slate-200 focus-visible:ring-[#095c7b] tabular-nums"
                  aria-label="From date"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  To Date
                </label>
                <Input
                  type="date"
                  value={draftFilters.dateTo}
                  onChange={(e) => updateDraftFilter('dateTo', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                  className="bg-white border-slate-200 focus-visible:ring-[#095c7b] tabular-nums"
                  aria-label="To date"
                />
              </div>
            </div>
          )}
        </section>

        {/* Error Banner */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center justify-between gap-3 text-sm text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={fetchInvoices}>
              Retry
            </Button>
          </div>
        )}

        {/* Invoices Ledger Table */}
        <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-slate-600 tabular-nums">
              {isLoading ? (
                <span>Loading invoices...</span>
              ) : (
                <span>
                  Showing <strong className="text-slate-900">{sortedInvoices.length.toLocaleString()}</strong>
                  {summary.totalCount > sortedInvoices.length
                    ? ` of ${summary.totalCount.toLocaleString()}`
                    : ''}{' '}
                  invoice{sortedInvoices.length === 1 ? '' : 's'}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500">
              Click any column header to sort
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => handleSort('invoiceNumber')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase">
                      Invoice # {renderSortIcon('invoiceNumber')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => handleSort('companyName')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase">
                      Customer {renderSortIcon('companyName')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => handleSort('franchiseeName')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase">
                      Franchisee {renderSortIcon('franchiseeName')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => handleSort('invoiceDate')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase">
                      Invoice Date {renderSortIcon('invoiceDate')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => handleSort('effectiveTerms')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase">
                      Terms {renderSortIcon('effectiveTerms')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => handleSort('totalAmountIncGst')} className="inline-flex items-center justify-end gap-1 hover:text-slate-900 cursor-pointer uppercase ml-auto">
                      Total (Inc GST) {renderSortIcon('totalAmountIncGst')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => handleSort('creditedAmount')} className="inline-flex items-center justify-end gap-1 hover:text-slate-900 cursor-pointer uppercase ml-auto">
                      Credited {renderSortIcon('creditedAmount')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">
                    <button type="button" onClick={() => handleSort('balanceDue')} className="inline-flex items-center justify-end gap-1 hover:text-slate-900 cursor-pointer uppercase ml-auto">
                      Balance Due {renderSortIcon('balanceDue')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button type="button" onClick={() => handleSort('status')} className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer uppercase">
                      Status {renderSortIcon('status')}
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {isLoading ? (
                  Array.from({ length: 8 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-3.5 px-4"><div className="h-4 w-24 bg-slate-200 rounded" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 w-44 bg-slate-200 rounded" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 w-28 bg-slate-200 rounded" /></td>
                      <td className="py-3.5 px-4"><div className="h-4 w-20 bg-slate-200 rounded" /></td>
                      <td className="py-3.5 px-4 text-right"><div className="h-4 w-16 bg-slate-200 rounded ml-auto" /></td>
                      <td className="py-3.5 px-4 text-right"><div className="h-4 w-14 bg-slate-200 rounded ml-auto" /></td>
                      <td className="py-3.5 px-4 text-right"><div className="h-4 w-16 bg-slate-200 rounded ml-auto" /></td>
                      <td className="py-3.5 px-4"><div className="h-5 w-16 bg-slate-200 rounded-full" /></td>
                      <td className="py-3.5 px-4 text-right"><div className="h-7 w-24 bg-slate-200 rounded ml-auto" /></td>
                    </tr>
                  ))
                ) : sortedInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 px-4 text-center">
                      <div className="text-sm font-semibold text-slate-800">
                        No invoices match your search or filters
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Try searching by a different invoice number, NetSuite ID, or customer name, or expand the date window.
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={resetFilters}
                        className="mt-3 bg-[#095c7b] hover:bg-[#07475f] text-white"
                      >
                        Reset Filters
                      </Button>
                    </td>
                  </tr>
                ) : (
                  sortedInvoices.map((inv) => {
                    const canCredit =
                      inv.status !== 'Credited' && inv.status !== 'Voided';
                    return (
                      <tr
                        key={`${inv.companyId}-${inv.docId}`}
                        className="hover:bg-slate-50/90 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 tabular-nums">
                            {inv.invoiceNumber}
                          </div>
                          {inv.invoiceInternalId && (
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              NS #{inv.invoiceInternalId}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {inv.companyId ? (
                            <Link
                              href={`/leads/${inv.companyId}`}
                              className="font-medium text-slate-900 hover:text-[#095c7b] hover:underline inline-flex items-center gap-1"
                            >
                              <span>{inv.companyName}</span>
                              <ExternalLink className="h-3 w-3 opacity-50" />
                            </Link>
                          ) : (
                            <div className="font-medium text-slate-900">
                              {inv.companyName}
                            </div>
                          )}
                          {inv.accountNumber && (
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              {inv.accountNumber}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {inv.franchiseeName}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                          <div>{inv.invoiceDate || '—'}</div>
                          {inv.daysOverdue > 0 && (
                            <div className="text-[11px] font-medium text-red-600">
                              Overdue {inv.daysOverdue}d
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-col items-start gap-0.5">
                            <Badge
                              variant="outline"
                              className={`text-[11px] font-semibold ${getTermsBadgeClass(inv.effectiveTerms)}`}
                              title={
                                inv.termsSource === 'customer'
                                  ? 'Customer-level terms (takes precedence)'
                                  : inv.termsSource === 'invoice'
                                    ? 'Invoice-level terms'
                                    : 'Default terms'
                              }
                            >
                              {inv.effectiveTerms}
                            </Badge>
                            {inv.termsSource === 'customer' && (
                              <span className="text-[10px] text-slate-500 font-medium">
                                Customer terms
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-slate-900 tabular-nums">
                          {formatCurrency(inv.totalAmountIncGst)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right tabular-nums ${
                            inv.creditedAmount > 0 || (inv.creditMemos && inv.creditMemos.length > 0)
                              ? 'text-[#095c7b] font-medium'
                              : 'text-slate-400'
                          }`}
                        >
                          <div>
                            {inv.creditedAmount > 0
                              ? formatCurrency(inv.creditedAmount)
                              : '—'}
                          </div>
                          {Array.isArray(inv.creditMemos) && inv.creditMemos.length > 0 && (
                            <div className="flex flex-wrap justify-end gap-1 mt-1">
                              {inv.creditMemos.map((cm, cmIdx) => (
                                <Badge
                                  key={cm.creditMemoId || cm.creditMemoNumber || cmIdx}
                                  variant="outline"
                                  className="text-[10px] font-mono px-1.5 py-0 h-4 bg-teal-50 text-teal-800 border-teal-200"
                                  title={cm.memo || `${cm.creditMemoNumber} (${formatCurrency(cm.amountIncGst)})`}
                                >
                                  {cm.creditMemoNumber || cm.creditMemoId}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-semibold tabular-nums ${
                            inv.balanceDue > 0
                              ? 'text-slate-900'
                              : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(inv.balanceDue)}
                        </td>
                        <td className="py-3 px-4">
                          <Badge
                            variant="outline"
                            className={`text-[11px] font-semibold ${
                              STATUS_BADGE_CLASSES[inv.status] ||
                              'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {inv.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant={canCredit ? 'outline' : 'ghost'}
                            onClick={() => handleOpenCreditDrawer(inv)}
                            className={
                              canCredit
                                ? 'h-8 text-xs font-semibold border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b] hover:text-white'
                                : 'h-8 text-xs text-slate-600'
                            }
                          >
                            <ReceiptText className="h-3.5 w-3.5 mr-1.5" />
                            {canCredit ? 'Process Credit' : 'View Credits'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {hasMore && !isLoading && (
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing <strong className="text-slate-900">{sortedInvoices.length.toLocaleString()}</strong> of{' '}
                <strong className="text-slate-900">{summary.totalCount.toLocaleString()}</strong> matching invoices.
              </span>
              {limit < 1500 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setLimit((prev) => Math.min(1500, prev + 300))}
                  className="h-7 text-xs bg-white"
                >
                  Load More (+300)
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Slide-Over Credit Processing Drawer */}
      <InvoiceCreditDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        invoice={selectedInvoice}
        onSuccess={handleCreditSuccess}
      />
    </div>
  );
}
