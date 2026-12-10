'use client';

import * as React from 'react';
import { Calendar, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import type { ResolvedMonthlyFuelSurcharge } from '@/lib/fuel-surcharge-history';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton } from '@/components/ui/apply-filters-button';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const MONTH_OPTIONS: SearchableSelectOption[] = [
  { value: 'all', label: 'All Months' },
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

const PAGE_SIZE_OPTIONS = [6, 12, 24] as const;

interface FuelHistoryFilterState {
  year: string;
  month: string;
}

export interface FuelSurchargeHistoryTableProps {
  timeline: ResolvedMonthlyFuelSurcharge[];
  defaultPageSize?: (typeof PAGE_SIZE_OPTIONS)[number];
}

function getRateSourceLabel(row: ResolvedMonthlyFuelSurcharge): string {
  switch (row.rateSource) {
    case 'mailplus_website':
      return 'mailplus.com.au/surcharges';
    case 'custom_override':
      return row.reason || 'Customer Override';
    case 'invoice_snapshot':
      return 'Historical Invoice';
    case 'exempt':
      return 'Exempt (0%)';
    default:
      return 'Website rate unavailable';
  }
}

function ModeBadge({ mode }: { mode: ResolvedMonthlyFuelSurcharge['mode'] }) {
  if (mode === 'mailplus_standard') {
    return (
      <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
        MailPlus Monthly
      </Badge>
    );
  }
  if (mode === 'custom') {
    return (
      <Badge variant="outline" className="text-[10px] bg-blue-50 text-blue-700 border-blue-200 whitespace-nowrap">
        Custom Override
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[10px] bg-slate-100 text-slate-600 border-slate-200 whitespace-nowrap">
      Exempt
    </Badge>
  );
}

/**
 * Compact, paginated, and filterable table for monthly resolved fuel surcharge history.
 * Uses staged Month/Year filters with searchable dropdowns and client-side pagination
 * so long multi-year histories remain easy to scan.
 */
export function FuelSurchargeHistoryTable({
  timeline,
  defaultPageSize = 6,
}: FuelSurchargeHistoryTableProps) {
  const [pageSize, setPageSize] = React.useState<number>(defaultPageSize);
  const [currentPage, setCurrentPage] = React.useState<number>(1);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<FuelHistoryFilterState>({
    year: 'all',
    month: 'all',
  });

  const yearOptions = React.useMemo<SearchableSelectOption[]>(() => {
    const years = new Set<string>();
    for (const row of timeline) {
      const [year] = (row.monthKey || '').split('-');
      if (year && /^\d{4}$/.test(year)) {
        years.add(year);
      }
    }
    const sortedYears = Array.from(years).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'all', label: 'All Years' },
      ...sortedYears.map((y) => ({ value: y, label: y })),
    ];
  }, [timeline]);

  const filteredTimeline = React.useMemo(() => {
    return timeline.filter((row) => {
      const [rowYear = '', rowMonth = ''] = (row.monthKey || '').split('-');
      if (appliedFilters.year !== 'all' && rowYear !== appliedFilters.year) {
        return false;
      }
      if (appliedFilters.month !== 'all' && rowMonth !== appliedFilters.month) {
        return false;
      }
      return true;
    });
  }, [timeline, appliedFilters]);

  const totalItems = filteredTimeline.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [appliedFilters, pageSize, timeline]);

  const paginatedRows = React.useMemo(() => {
    const startIndex = (safePage - 1) * pageSize;
    return filteredTimeline.slice(startIndex, startIndex + pageSize);
  }, [filteredTimeline, safePage, pageSize]);

  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

  const handleApply = () => {
    applyFilters();
    setCurrentPage(1);
  };

  const handleReset = () => {
    resetFilters();
    setCurrentPage(1);
  };

  if (timeline.length === 0) {
    return (
      <div className="rounded-md border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
        No historical fuel surcharge records found yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div className="grid grid-cols-2 gap-2.5 flex-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#095c7b]" />
                Year
              </label>
              <SearchableSelect
                value={draftFilters.year}
                onValueChange={(val) => updateDraftFilter('year', val || 'all')}
                options={yearOptions}
                placeholder="All Years"
                searchPlaceholder="Search year..."
                triggerClassName="h-8 text-xs bg-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#095c7b]" />
                Month
              </label>
              <SearchableSelect
                value={draftFilters.month}
                onValueChange={(val) => updateDraftFilter('month', val || 'all')}
                options={MONTH_OPTIONS}
                placeholder="All Months"
                searchPlaceholder="Search month..."
                triggerClassName="h-8 text-xs bg-white"
              />
            </div>
          </div>

          <ApplyFiltersButton
            onApply={handleApply}
            onReset={handleReset}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters}
            size="sm"
            className="shrink-0"
          />
        </div>
      </div>

      {/* Results Table or Empty Filtered State */}
      {filteredTimeline.length === 0 ? (
        <div className="rounded-md border border-slate-200 bg-slate-50/60 p-6 text-center space-y-2.5">
          <p className="text-xs text-slate-600">
            No fuel surcharge records match the selected month/year filter.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="h-7 text-xs gap-1.5"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Filters
          </Button>
        </div>
      ) : (
        <div className="rounded-md border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <Table className="text-xs">
              <TableHeader className="bg-slate-50 border-b border-slate-200">
                <TableRow className="hover:bg-slate-50">
                  <TableHead className="h-8 px-3 text-left font-semibold text-slate-600">Month</TableHead>
                  <TableHead className="h-8 px-3 text-left font-semibold text-slate-600">Rule / Mode</TableHead>
                  <TableHead className="h-8 px-3 text-right font-semibold text-slate-600">Rate</TableHead>
                  <TableHead className="h-8 px-3 text-left font-semibold text-slate-600">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-slate-100">
                {paginatedRows.map((row) => (
                  <TableRow key={row.monthKey} className="hover:bg-slate-50/60">
                    <TableCell className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                      {row.monthLabel}
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      <ModeBadge mode={row.mode} />
                    </TableCell>
                    <TableCell className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      {row.rate !== null ? `${row.rate.toFixed(2)}%` : '—'}
                    </TableCell>
                    <TableCell className="px-3 py-2 text-slate-500">
                      {getRateSourceLabel(row)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Compact Pagination & Page-Size Footer */}
      {totalItems > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-slate-600">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="tabular-nums">
              Showing <span className="font-semibold text-slate-900">{startItem}</span>–
              <span className="font-semibold text-slate-900">{endItem}</span> of{' '}
              <span className="font-semibold text-slate-900">{totalItems}</span>
              {totalItems !== timeline.length && (
                <span className="text-slate-400"> (filtered from {timeline.length})</span>
              )}
            </span>

            <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
              <span className="px-1.5 text-[11px] text-slate-500">Rows:</span>
              {PAGE_SIZE_OPTIONS.map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPageSize(size)}
                  className={cn(
                    'px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors tabular-nums',
                    pageSize === size
                      ? 'bg-[#095c7b] text-white shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-200/70'
                  )}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 self-end sm:self-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="h-7 px-2 text-xs gap-1"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </Button>
            <span className="px-2 text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
              Page {safePage} of {totalPages}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="h-7 px-2 text-xs gap-1"
              aria-label="Next page"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
