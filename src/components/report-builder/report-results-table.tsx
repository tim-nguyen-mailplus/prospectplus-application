'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Play,
} from 'lucide-react';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import type {
  AvailableFilter,
  HighlightColor,
  ReportCollectionSchema,
  ReportExportMode,
  ReportFieldType,
  ReportRunResult,
  RuntimeFilterValue,
} from '@/lib/report-builder-types';

const HIGHLIGHT_ROW_CLASSES: Record<HighlightColor, string> = {
  emerald: 'bg-emerald-50/80 hover:bg-emerald-100/70',
  amber: 'bg-amber-50/80 hover:bg-amber-100/70',
  rose: 'bg-rose-50/80 hover:bg-rose-100/70',
  navy: 'bg-sky-50/80 hover:bg-sky-100/70',
  slate: 'bg-slate-100/80 hover:bg-slate-200/60',
};

const PAGE_SIZE = 50;

interface ReportResultsTableProps {
  schema?: ReportCollectionSchema;
  availableFilters: AvailableFilter[];
  result: ReportRunResult | null;
  loading: boolean;
  error?: string | null;
  onRunWithFilters: (runtimeFilters: RuntimeFilterValue[]) => void;
  onExport: (runtimeFilters: RuntimeFilterValue[], exportMode: ReportExportMode) => void;
}

function formatObjectItemTitle(item: Record<string, any>, idx: number): string {
  const primary =
    item.name ||
    item.serviceName ||
    item.title ||
    item.label ||
    item.contactName ||
    item.email ||
    `Item ${idx + 1}`;
  if (item.rate !== undefined && item.rate !== null && Number.isFinite(Number(item.rate))) {
    return `${primary} ($${Number(item.rate).toFixed(2)})`;
  }
  return String(primary);
}

function formatDetailKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function formatDetailVal(val: unknown): string {
  if (val == null || val === '') return '—';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function ArrayCellDisplay({
  items,
  columnLabel,
}: {
  items: unknown[];
  columnLabel: string;
}) {
  if (items.length === 0) return <span className="text-slate-400">—</span>;

  const hasObjects = items.some((i) => i && typeof i === 'object' && !Array.isArray(i));
  if (!hasObjects) {
    const visible = items.slice(0, 3);
    const extra = items.length - visible.length;
    return (
      <div className="flex flex-wrap items-center gap-1">
        {visible.map((v, idx) => (
          <Badge
            key={idx}
            variant="secondary"
            className="text-[11px] font-medium bg-slate-100 text-slate-700"
          >
            {String(v)}
          </Badge>
        ))}
        {extra > 0 && (
          <span className="text-[11px] text-slate-500 font-medium">+{extra}</span>
        )}
      </div>
    );
  }

  const objItems = items.filter(
    (i): i is Record<string, any> => Boolean(i && typeof i === 'object')
  );
  const preview = objItems.slice(0, 2);
  const remaining = objItems.length - preview.length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex flex-wrap items-center gap-1 text-left cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] rounded"
        >
          {preview.map((obj, idx) => (
            <Badge
              key={idx}
              variant="outline"
              className="text-[11px] font-medium bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/25 group-hover:bg-[#095c7b]/10 transition-colors"
            >
              {formatObjectItemTitle(obj, idx)}
            </Badge>
          ))}
          <Badge
            variant="secondary"
            className="text-[10px] font-semibold bg-slate-100 text-slate-600 group-hover:bg-slate-200 transition-colors"
          >
            {remaining > 0 ? `+${remaining} more` : 'Details'}
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 sm:w-96 max-h-80 overflow-y-auto p-3 bg-white border-slate-200 shadow-lg space-y-2.5"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <span className="text-xs font-semibold text-slate-900">
            {columnLabel} ({objItems.length})
          </span>
        </div>
        <div className="space-y-2">
          {objItems.map((obj, idx) => {
            const entries = Object.entries(obj).filter(
              ([k, v]) => k !== 'id' && v !== null && v !== undefined && v !== ''
            );
            return (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5"
              >
                <div className="text-xs font-semibold text-[#095c7b]">
                  {formatObjectItemTitle(obj, idx)}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  {entries.map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <span className="block text-[10px] font-medium text-slate-500">
                        {formatDetailKey(k)}
                      </span>
                      <span className="block text-[11px] text-slate-800 break-words">
                        {formatDetailVal(v)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function formatCellValue(val: unknown, type: ReportFieldType): string {
  if (val == null || val === '') return '—';
  if (Array.isArray(val)) return val.join(', ');
  if (type === 'currency') {
    const n = Number(val);
    if (Number.isFinite(n)) {
      return n.toLocaleString('en-AU', { style: 'currency', currency: 'AUD' });
    }
  }
  if (type === 'number') {
    const n = Number(val);
    if (Number.isFinite(n)) {
      return n.toLocaleString('en-AU', { maximumFractionDigits: 2 });
    }
  }
  if (type === 'boolean') {
    return val === true || String(val).toLowerCase() === 'true' ? 'Yes' : 'No';
  }
  if (type === 'date' && typeof val === 'string') {
    const ms = Date.parse(val);
    if (!Number.isNaN(ms)) {
      return new Date(ms).toLocaleDateString('en-AU', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  }
  return String(val);
}

export function ReportResultsTable({
  schema,
  availableFilters,
  result,
  loading,
  error,
  onRunWithFilters,
  onExport,
}: ReportResultsTableProps) {
  const [page, setPage] = useState(1);
  const [cachedFilterOptions, setCachedFilterOptions] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (result?.filterOptions) {
      setCachedFilterOptions((prev) => ({
        ...prev,
        ...result.filterOptions,
      }));
    }
  }, [result?.filterOptions]);

  const initialDraft = useMemo(() => {
    const obj: Record<string, string | string[]> = {};
    for (const af of availableFilters) {
      obj[af.field] = af.controlType === 'multi_dropdown' ? [] : '';
    }
    return obj;
  }, [availableFilters]);

  const toRuntimeFilters = (values: Record<string, string | string[]>): RuntimeFilterValue[] =>
    availableFilters
      .map((af) => {
        const val = values[af.field];
        const isMulti = af.controlType === 'multi_dropdown';
        return {
          field: af.field,
          operator: isMulti ? ('in' as const) : af.defaultOperator || 'contains',
          value: val ?? (isMulti ? [] : ''),
        };
      })
      .filter((rf) =>
        Array.isArray(rf.value) ? rf.value.length > 0 : String(rf.value).trim() !== ''
      );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<Record<string, string | string[]>>(initialDraft);

  const handleApplyRuntimeFilters = () => {
    const next = applyFilters();
    setPage(1);
    onRunWithFilters(toRuntimeFilters(next));
  };

  const totalRows = result?.rows.length || 0;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const pagedRows = useMemo(() => {
    if (!result) return [];
    const start = (page - 1) * PAGE_SIZE;
    return result.rows.slice(start, start + PAGE_SIZE);
  }, [result, page]);

  const currencyTotals = useMemo(() => {
    if (!result || result.rows.length === 0) return [];
    return result.columns
      .filter((c) => c.type === 'currency')
      .slice(0, 3)
      .map((col) => {
        const sum = result.rows.reduce((acc, r) => {
          const n = Number(r.cells[col.id]);
          return Number.isFinite(n) ? acc + n : acc;
        }, 0);
        return { id: col.id, label: col.label, sum };
      });
  }, [result]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Summary KPI Strip */}
      {result && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 px-5 py-3.5 bg-slate-50/90 border-b border-slate-200">
          <div className="rounded-lg bg-white border border-slate-200/80 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Matched Records</div>
            <div className="text-lg font-bold text-[#1A3D33] tabular-nums mt-0.5">
              {result.totalMatched.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-white border border-slate-200/80 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">
              {result.isGrouped ? 'Grouped Rows' : 'Displayed Rows'}
            </div>
            <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              {result.rows.length.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-white border border-slate-200/80 px-3.5 py-2.5">
            <div className="text-[11px] font-medium text-slate-500">Scanned & Speed</div>
            <div className="text-sm font-semibold text-slate-800 tabular-nums mt-1">
              {result.rawDocsScanned.toLocaleString()} docs · {result.executionMs} ms
            </div>
          </div>
          {currencyTotals.slice(0, 2).map((ct) => (
            <div key={ct.id} className="rounded-lg bg-white border border-slate-200/80 px-3.5 py-2.5">
              <div className="text-[11px] font-medium text-slate-500 truncate">Total {ct.label}</div>
              <div className="text-lg font-bold text-[#095c7b] tabular-nums mt-0.5">
                {ct.sum.toLocaleString('en-AU', { style: 'currency', currency: 'AUD' })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-base font-semibold text-slate-900">Report Results</h2>
          {result && (
            <>
              <Badge variant="secondary" className="bg-slate-100 text-slate-700 tabular-nums">
                {result.totalMatched.toLocaleString()} matched
                {result.isGrouped ? ` (${result.rows.length.toLocaleString()} groups)` : ''}
              </Badge>
              <span className="text-xs text-slate-500 tabular-nums">
                {result.executionMs} ms · scanned {result.rawDocsScanned.toLocaleString()} docs
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loading}
                className="h-8 text-xs border-slate-200 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export
                <ChevronDown className="h-3.5 w-3.5 ml-1 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 bg-white">
              <DropdownMenuLabel className="text-xs text-slate-500">
                Choose Export Format
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => onExport(toRuntimeFilters(appliedFilters), 'csv_compact')}
                className="cursor-pointer flex items-start gap-2.5 py-2"
              >
                <FileText className="h-4 w-4 text-slate-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    CSV — 1 Row per Record
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Compact summary (array items joined in one cell)
                  </div>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onExport(toRuntimeFilters(appliedFilters), 'csv_exploded')}
                className="cursor-pointer flex items-start gap-2.5 py-2"
              >
                <Layers className="h-4 w-4 text-[#095c7b] mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    CSV — 1 Row per Array Item
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Expands services/arrays into separate rows &amp; columns
                  </div>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => onExport(toRuntimeFilters(appliedFilters), 'xlsx_multisheet')}
                className="cursor-pointer flex items-start gap-2.5 py-2"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Excel (.xlsx) — Multi-Sheet
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Summary sheet + linked detail sheets for arrays
                  </div>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            size="sm"
            disabled={loading}
            onClick={() => {
              setPage(1);
              onRunWithFilters(toRuntimeFilters(appliedFilters));
            }}
            className="h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 mr-1.5" />
            Refresh Results
          </Button>
        </div>
      </div>

      {availableFilters.length > 0 && (
        <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            {availableFilters.map((af) => {
              const fieldDef = schema?.fields.find((f) => f.key === af.field);
              const label = af.label || fieldDef?.label || af.field;
              const rawOptions = Array.from(
                new Set([
                  ...(fieldDef?.enumValues || []),
                  ...(cachedFilterOptions[af.field] || []),
                ])
              ).sort((a, b) =>
                a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
              );

              const effectiveControl =
                af.controlType && af.controlType !== 'auto'
                  ? af.controlType
                  : fieldDef?.enumValues?.length || af.field === 'franchisee'
                    ? 'dropdown'
                    : 'text';

              const val = draftFilters[af.field];
              const strVal = Array.isArray(val) ? '' : String(val || '');
              const arrVal = Array.isArray(val) ? val : val ? [String(val)] : [];

              return (
                <div key={af.id} className="space-y-1">
                  <Label
                    htmlFor={`rf-${af.id}`}
                    className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                  >
                    {label}
                  </Label>
                  {effectiveControl === 'multi_dropdown' ? (
                    <MultiSelectCombobox
                      options={rawOptions.map((o) => ({ value: o, label: o }))}
                      selected={arrVal}
                      onSelectedChange={(next) => updateDraftFilter(af.field, next)}
                      placeholder={`All ${label}...`}
                      searchPlaceholder={`Search ${label}...`}
                      sortAlphabetically
                      showBulkActions
                    />
                  ) : effectiveControl === 'dropdown' ? (
                    <SearchableSelect
                      id={`rf-${af.id}`}
                      value={strVal}
                      clearable
                      sortAlphabetically
                      placeholder={`All ${label}...`}
                      options={[
                        { value: '', label: `All ${label}` },
                        ...rawOptions.map((o) => ({ value: o, label: o })),
                      ]}
                      onValueChange={(v) => updateDraftFilter(af.field, v)}
                    />
                  ) : (
                    <Input
                      id={`rf-${af.id}`}
                      value={strVal}
                      placeholder={`Filter ${label}...`}
                      onChange={(e) => updateDraftFilter(af.field, e.target.value)}
                      onKeyDown={(e) => onFilterKeyDown(e, handleApplyRuntimeFilters)}
                      className="h-9 text-sm bg-white focus-visible:ring-[#095c7b]"
                    />
                  )}
                </div>
              );
            })}

            <div className="flex items-center gap-2">
              <ApplyFiltersButton
                onApply={handleApplyRuntimeFilters}
                hasUnappliedFilters={hasUnappliedFilters}
                hasActiveFilters={hasActiveFilters}
                isLoading={loading}
                onReset={() => {
                  resetFilters();
                  setPage(1);
                  onRunWithFilters([]);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {result?.truncated && (
        <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>
            Results reached the {result.rawDocsScanned.toLocaleString()}-record scan ceiling. Add narrower Criteria filters for exact full-dataset totals.
          </span>
        </div>
      )}

      {error && (
        <div className="p-5 bg-rose-50 border-b border-rose-200 text-sm text-rose-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-5 space-y-2.5">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-3/4" />
        </div>
      ) : !result ? (
        <div className="px-6 py-12 text-center text-sm text-slate-500">
          Configure your Criteria and Results Columns above, then click{' '}
          <strong className="text-slate-700">Run Preview</strong> to execute the report.
        </div>
      ) : result.rows.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-slate-500">
          No records matched your criteria. Try broadening your filters.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  {result.columns.map((col) => (
                    <th
                      key={col.id}
                      className={`px-4 py-2.5 text-xs font-semibold text-slate-700 whitespace-nowrap ${
                        col.type === 'number' || col.type === 'currency'
                          ? 'text-right'
                          : 'text-left'
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedRows.map((row) => {
                  const rowCls = row.highlight
                    ? HIGHLIGHT_ROW_CLASSES[row.highlight.color]
                    : 'hover:bg-slate-50/70';
                  return (
                    <tr
                      key={row.rowId}
                      title={row.highlight ? `Highlighted by: ${row.highlight.ruleLabel}` : undefined}
                      className={`transition-colors ${rowCls} ${
                        row.highlight?.bold ? 'font-semibold' : ''
                      }`}
                    >
                      {result.columns.map((col) => {
                        const isNumeric = col.type === 'number' || col.type === 'currency';
                        const cellVal = row.cells[col.id];
                        return (
                          <td
                            key={col.id}
                            className={`px-4 py-2.5 text-slate-800 whitespace-nowrap ${
                              isNumeric ? 'text-right tabular-nums' : 'text-left'
                            }`}
                          >
                            {Array.isArray(cellVal) ? (
                              <ArrayCellDisplay items={cellVal} columnLabel={col.label} />
                            ) : cellVal && typeof cellVal === 'object' ? (
                              <ArrayCellDisplay items={[cellVal]} columnLabel={col.label} />
                            ) : (
                              formatCellValue(cellVal, col.type)
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span className="tabular-nums">
                Page {page} of {totalPages} ({totalRows.toLocaleString()} rows)
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-7 px-2"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-7 px-2"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
