'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Play } from 'lucide-react';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import type {
  AvailableFilter,
  HighlightColor,
  ReportCollectionSchema,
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
  onExportCsv: (runtimeFilters: RuntimeFilterValue[]) => void;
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
  onExportCsv,
}: ReportResultsTableProps) {
  const [page, setPage] = useState(1);

  const initialDraft = useMemo(() => {
    const obj: Record<string, string> = {};
    for (const af of availableFilters) {
      obj[af.field] = '';
    }
    return obj;
  }, [availableFilters]);

  const toRuntimeFilters = (values: Record<string, string>): RuntimeFilterValue[] =>
    availableFilters
      .map((af) => ({
        field: af.field,
        operator: af.defaultOperator || 'contains',
        value: values[af.field] ?? '',
      }))
      .filter((rf) => String(rf.value).trim() !== '');

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<Record<string, string>>(initialDraft);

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

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => onExportCsv(toRuntimeFilters(appliedFilters))}
            className="h-8 text-xs border-slate-200"
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={loading}
            onClick={() => {
              setPage(1);
              onRunWithFilters(toRuntimeFilters(appliedFilters));
            }}
            className="h-8 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white"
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
              const val = draftFilters[af.field] || '';
              return (
                <div key={af.id} className="space-y-1">
                  <Label
                    htmlFor={`rf-${af.id}`}
                    className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                  >
                    {label}
                  </Label>
                  {fieldDef?.enumValues && fieldDef.enumValues.length > 0 ? (
                    <SearchableSelect
                      id={`rf-${af.id}`}
                      value={val}
                      clearable
                      placeholder={`All ${label}...`}
                      options={[
                        { value: '', label: `All ${label}` },
                        ...fieldDef.enumValues.map((e) => ({ value: e, label: e })),
                      ]}
                      onValueChange={(v) => updateDraftFilter(af.field, v)}
                    />
                  ) : (
                    <Input
                      id={`rf-${af.id}`}
                      value={val}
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
                        return (
                          <td
                            key={col.id}
                            className={`px-4 py-2.5 text-slate-800 whitespace-nowrap ${
                              isNumeric ? 'text-right tabular-nums' : 'text-left'
                            }`}
                          >
                            {formatCellValue(row.cells[col.id], col.type)}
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
