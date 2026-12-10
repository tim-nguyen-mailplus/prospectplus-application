'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  Printer,
  RefreshCw,
  Search,
  Building2,
  ListOrdered,
  PackageOpen,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { isFranchiseeRole, getActiveFranchiseeForUser } from '@/lib/lead-permissions';
import { PageHeader } from '@/components/ui/page-header';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { ParcelGranularity, ParcelStatisticsResponse } from '@/lib/parcel-statistics-types';
import { CustomerWrappedCard } from './customer-wrapped-card';

interface ParcelFilterState {
  granularity: ParcelGranularity;
  monthKey: string;
  quarterKey: string;
  yearKey: string;
  weekDate: string;
  customStart: string;
  customEnd: string;
  franchisee: string;
  topN: string;
  customerSearch: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getInitialFilters(): ParcelFilterState {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const q = Math.floor(now.getMonth() / 3) + 1;
  const firstOfMonth = `${yyyy}-${mm}-01`;
  const todayStr = `${yyyy}-${mm}-${String(now.getDate()).padStart(2, '0')}`;

  return {
    granularity: 'monthly',
    monthKey: `${yyyy}-${mm}`,
    quarterKey: `${yyyy}-Q${q}`,
    yearKey: `${yyyy}`,
    weekDate: todayStr,
    customStart: firstOfMonth,
    customEnd: todayStr,
    franchisee: 'all',
    topN: '20',
    customerSearch: '',
  };
}

function buildMonthOptions(): SearchableSelectOption[] {
  const opts: SearchableSelectOption[] = [];
  const now = new Date();
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    opts.push({
      value: val,
      label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`,
    });
  }
  return opts;
}

function buildQuarterOptions(): SearchableSelectOption[] {
  const opts: SearchableSelectOption[] = [];
  const now = new Date();
  let y = now.getFullYear();
  let q = Math.floor(now.getMonth() / 3) + 1;
  for (let i = 0; i < 12; i++) {
    opts.push({ value: `${y}-Q${q}`, label: `Q${q} ${y}` });
    q -= 1;
    if (q === 0) {
      q = 4;
      y -= 1;
    }
  }
  return opts;
}

function buildYearOptions(): SearchableSelectOption[] {
  const currentYear = new Date().getFullYear();
  return Array.from({ length: 5 }, (_, i) => {
    const y = String(currentYear - i);
    return { value: y, label: y };
  });
}

function getPeriodKeyForState(filters: ParcelFilterState): string {
  switch (filters.granularity) {
    case 'weekly':
      return filters.weekDate;
    case 'quarterly':
      return filters.quarterKey;
    case 'yearly':
      return filters.yearKey;
    case 'monthly':
    default:
      return filters.monthKey;
  }
}

export function ParcelStatisticsClient() {
  const { user, userProfile } = useAuth();
  const isFranchisee = isFranchiseeRole(userProfile);
  const activeFranchisee = getActiveFranchiseeForUser(userProfile);

  const initialFilters = useMemo(() => getInitialFilters(), []);
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<ParcelFilterState>(initialFilters);

  const [data, setData] = useState<ParcelStatisticsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const monthOptions = useMemo(() => buildMonthOptions(), []);
  const quarterOptions = useMemo(() => buildQuarterOptions(), []);
  const yearOptions = useMemo(() => buildYearOptions(), []);

  const topNOptions: SearchableSelectOption[] = useMemo(
    () => [
      { value: '10', label: 'Top 10 Customers' },
      { value: '20', label: 'Top 20 Customers' },
      { value: '50', label: 'Top 50 Customers' },
    ],
    []
  );

  const franchiseeOptions: SearchableSelectOption[] = useMemo(() => {
    const list = data?.meta.franchisees || [];
    const sorted = [...list].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
    return [
      { value: 'all', label: 'All Franchisees' },
      ...sorted.map((f) => ({ value: f, label: f })),
    ];
  }, [data?.meta.franchisees]);

  const fetchStatistics = useCallback(
    async (filters: ParcelFilterState, forceRefresh = false) => {
      setIsLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('granularity', filters.granularity);
        params.set('periodKey', getPeriodKeyForState(filters));
        if (filters.granularity === 'custom') {
          params.set('startDate', filters.customStart);
          params.set('endDate', filters.customEnd);
        }
        if (filters.franchisee && filters.franchisee !== 'all') {
          params.set('franchisee', filters.franchisee);
        }
        if (filters.customerSearch.trim()) {
          params.set('customer', filters.customerSearch.trim());
        }
        params.set('topN', filters.topN);
        if (forceRefresh) {
          params.set('refresh', 'true');
        }

        const headers: Record<string, string> = {};
        if (user) {
          const token = await user.getIdToken();
          headers['Authorization'] = `Bearer ${token}`;
        }
        if (userProfile?.activeRole) {
          headers['X-Active-Role'] = userProfile.activeRole;
        }

        const res = await fetch(`/api/scans/parcel-statistics?${params.toString()}`, { headers });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `Request failed (${res.status})`);
        }
        const json: ParcelStatisticsResponse = await res.json();
        setData(json);
      } catch (err: any) {
        setError(err?.message || 'Unable to load parcel statistics.');
      } finally {
        setIsLoading(false);
      }
    },
    [user, userProfile?.activeRole]
  );

  useEffect(() => {
    fetchStatistics(appliedFilters);
  }, [appliedFilters, fetchStatistics]);

  const handleApply = () => {
    applyFilters();
  };

  const handleReset = () => {
    resetFilters(initialFilters);
  };

  const handleExportCsv = () => {
    if (!data || data.customers.length === 0) return;
    const headers = [
      'Rank',
      'Customer',
      'Franchisee',
      'Total Parcels',
      'Network Share %',
      'Top State',
      'Top State %',
      'Peak Day',
      'Peak Day %',
      'Interstate %',
      'Most Common Size',
      'Avg Weight (kg)',
      'Unique Suburbs',
    ];
    const rows = data.customers.map((c) => [
      c.rank,
      `"${c.name.replace(/"/g, '""')}"`,
      `"${(c.franchisee || '').replace(/"/g, '""')}"`,
      c.totalParcels,
      c.shareOfNetworkPct.toFixed(1),
      c.topState || '',
      c.topStatePct.toFixed(1),
      c.peakDay,
      c.peakDayPct.toFixed(1),
      c.interstatePct.toFixed(0),
      c.mostCommonWeightBand,
      c.avgKgPerParcel,
      c.uniqueSuburbsCount,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `parcel-statistics-${appliedFilters.granularity}-${getPeriodKeyForState(appliedFilters)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const granularityTabs: { id: ParcelGranularity; label: string }[] = [
    { id: 'weekly', label: 'Weekly' },
    { id: 'monthly', label: 'Monthly' },
    { id: 'quarterly', label: 'Quarterly' },
    { id: 'yearly', label: 'Yearly' },
    { id: 'custom', label: 'Custom' },
  ];

  const subtitle = data
    ? `${data.meta.periodLabel} · ${data.meta.totalParcels.toLocaleString()} parcels analysed across Top ${data.customers.length} customers`
    : 'Parcel destination, day-of-week, and weight analytics by customer';

  return (
    <div id="parcel-stats-top" className="min-h-screen bg-[#d0dfcd] pb-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        <PageHeader
          title="Parcel Statistics"
          description={subtitle}
          actions={
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchStatistics(appliedFilters, true)}
                disabled={isLoading}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', isLoading && 'animate-spin')} />
                Refresh
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={!data || data.customers.length === 0}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                disabled={!data || data.customers.length === 0}
                className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5 mr-1.5" />
                Print
              </Button>
            </div>
          }
        />

        {/* Staged Filter & Period Bar */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-4 print:hidden">
          {/* Granularity Segmented Control */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap items-center rounded-xl bg-slate-100 p-1 gap-1">
              {granularityTabs.map((tab) => {
                const active = draftFilters.granularity === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => updateDraftFilter('granularity', tab.id)}
                    className={cn(
                      'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all',
                      active
                        ? 'bg-[#095c7b] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <ApplyFiltersButton
              onApply={handleApply}
              onReset={handleReset}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={isLoading}
            />
          </div>

          {/* Filter Controls Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Period Selector */}
            {draftFilters.granularity === 'monthly' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                  Month
                </label>
                <SearchableSelect
                  value={draftFilters.monthKey}
                  onValueChange={(v) => updateDraftFilter('monthKey', v)}
                  options={monthOptions}
                  placeholder="Select month..."
                  searchPlaceholder="Search month..."
                />
              </div>
            )}

            {draftFilters.granularity === 'quarterly' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                  Quarter
                </label>
                <SearchableSelect
                  value={draftFilters.quarterKey}
                  onValueChange={(v) => updateDraftFilter('quarterKey', v)}
                  options={quarterOptions}
                  placeholder="Select quarter..."
                  searchPlaceholder="Search quarter..."
                />
              </div>
            )}

            {draftFilters.granularity === 'yearly' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                  Year
                </label>
                <SearchableSelect
                  value={draftFilters.yearKey}
                  onValueChange={(v) => updateDraftFilter('yearKey', v)}
                  options={yearOptions}
                  placeholder="Select year..."
                  searchPlaceholder="Search year..."
                />
              </div>
            )}

            {draftFilters.granularity === 'weekly' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                  Week Containing
                </label>
                <Input
                  type="date"
                  value={draftFilters.weekDate}
                  onChange={(e) => updateDraftFilter('weekDate', e.target.value)}
                  onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                  className="bg-white border-slate-200 h-9 text-sm"
                />
              </div>
            )}

            {draftFilters.granularity === 'custom' && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                  Date Range
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="date"
                    value={draftFilters.customStart}
                    onChange={(e) => updateDraftFilter('customStart', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                    className="bg-white border-slate-200 h-9 text-xs"
                  />
                  <Input
                    type="date"
                    value={draftFilters.customEnd}
                    onChange={(e) => updateDraftFilter('customEnd', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                    className="bg-white border-slate-200 h-9 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Franchisee Filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-[#095c7b]" />
                Franchisee
              </label>
              {isFranchisee ? (
                <Input
                  value={activeFranchisee?.name || 'My Franchise'}
                  disabled
                  className="bg-slate-50 border-slate-200 h-9 text-sm text-slate-700"
                />
              ) : (
                <SearchableSelect
                  value={draftFilters.franchisee}
                  onValueChange={(v) => updateDraftFilter('franchisee', v)}
                  options={franchiseeOptions}
                  placeholder="All Franchisees"
                  searchPlaceholder="Search franchisee..."
                />
              )}
            </div>

            {/* Top N Filter */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <ListOrdered className="h-3.5 w-3.5 text-[#095c7b]" />
                Ranking Depth
              </label>
              <SearchableSelect
                value={draftFilters.topN}
                onValueChange={(v) => updateDraftFilter('topN', v)}
                options={topNOptions}
                placeholder="Top 20 Customers"
                searchPlaceholder="Select count..."
              />
            </div>

            {/* Customer Search */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5 text-[#095c7b]" />
                Customer Filter
              </label>
              <Input
                type="text"
                value={draftFilters.customerSearch}
                onChange={(e) => updateDraftFilter('customerSearch', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, handleApply)}
                placeholder="Filter by customer name..."
                className="bg-white border-slate-200 h-9 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="bg-white rounded-2xl border border-red-200 p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-red-700">{error}</p>
            <Button
              type="button"
              size="sm"
              onClick={() => fetchStatistics(appliedFilters, true)}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              Retry Loading
            </Button>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3">
              <Skeleton className="h-5 w-44" />
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 rounded-xl" />
                ))}
              </div>
            </div>
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="bg-white rounded-2xl border border-slate-200/90 p-6 space-y-4"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="h-12 w-12 rounded-xl" />
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-52" />
                    <Skeleton className="h-4 w-72" />
                  </div>
                </div>
                <Skeleton className="h-11 w-full rounded-xl" />
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Skeleton className="h-72 rounded-xl" />
                  <Skeleton className="h-72 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !error && data && data.customers.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-10 text-center space-y-3">
            <div className="mx-auto h-12 w-12 rounded-full bg-[#095c7b]/10 flex items-center justify-center text-[#095c7b]">
              <PackageOpen className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-semibold text-slate-900">No parcel activity found</h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              No manifested or scanned parcels matched <strong>{data.meta.periodLabel}</strong>
              {appliedFilters.franchisee !== 'all'
                ? ` for ${appliedFilters.franchisee}`
                : ''}
              . Try switching to a broader period or resetting your filters.
            </p>
            <Button
              type="button"
              size="sm"
              onClick={handleReset}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              Reset to Current Month
            </Button>
          </div>
        )}

        {/* Live Wrapped Content */}
        {!isLoading && !error && data && data.customers.length > 0 && (
          <div className="space-y-6">
            {/* Jump Index */}
            <nav
              aria-label="Top customers index"
              className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 print:hidden"
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Top {data.customers.length} Customers Jump Index
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {Math.round(data.meta.topSharePct)}% of network volume
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {data.customers.map((c) => (
                  <a
                    key={c.id}
                    href={`#${c.id}`}
                    className="flex items-center gap-2.5 rounded-xl bg-slate-50 hover:bg-[#095c7b]/10 border border-slate-200/70 hover:border-[#095c7b]/30 px-3 py-2 text-xs font-medium text-slate-800 transition-colors"
                  >
                    <span className="flex-none h-6 w-6 rounded-full bg-[#095c7b] text-white font-bold text-[11px] flex items-center justify-center tabular-nums">
                      {c.rank}
                    </span>
                    <span className="truncate flex-1">{c.name}</span>
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {c.totalParcels.toLocaleString()}
                    </span>
                  </a>
                ))}
              </div>
            </nav>

            {/* Top N Combined Summary Card */}
            {data.summaryAll && <CustomerWrappedCard stats={data.summaryAll} />}

            {/* Ranked Customer Cards */}
            {data.customers.map((customer) => (
              <CustomerWrappedCard key={customer.id} stats={customer} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
