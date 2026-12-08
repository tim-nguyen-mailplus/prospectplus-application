'use client';

import React from 'react';
import { ArrowDown, ArrowUp, Calculator, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type {
  ReportCollectionSchema,
  ResultColumn,
  SummaryType,
} from '@/lib/report-builder-types';

const SUMMARY_OPTIONS: Array<{ value: SummaryType; label: string }> = [
  { value: 'none', label: 'None (Detail)' },
  { value: 'group', label: 'Group By' },
  { value: 'count', label: 'Count' },
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Average' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maximum' },
];

const SORT_OPTIONS = [
  { value: 'none', label: 'No Sort' },
  { value: 'asc', label: 'Ascending (A→Z / 0→9)' },
  { value: 'desc', label: 'Descending (Z→A / 9→0)' },
];

interface ResultsColumnsTabProps {
  schema?: ReportCollectionSchema;
  columns: ResultColumn[];
  onChange: (next: ResultColumn[]) => void;
  disabled?: boolean;
}

function makeColId(): string {
  return `col_${Math.random().toString(36).slice(2, 9)}`;
}

export function ResultsColumnsTab({
  schema,
  columns,
  onChange,
  disabled = false,
}: ResultsColumnsTabProps) {
  const fields = schema?.fields || [];
  const fieldOptions = fields.map((f) => ({
    value: f.key,
    label: f.label,
    sublabel: f.type,
  }));

  const addFieldColumn = () => {
    const unused = fields.find((f) => !columns.some((c) => !c.isFormula && c.field === f.key)) || fields[0];
    if (!unused) return;
    onChange([
      ...columns,
      {
        id: makeColId(),
        field: unused.key,
        summaryType: 'none',
        sortDirection: null,
      },
    ]);
  };

  const addFormulaColumn = () => {
    onChange([
      ...columns,
      {
        id: makeColId(),
        field: 'formula',
        customLabel: 'Custom Formula',
        summaryType: 'none',
        isFormula: true,
        formulaType: 'number',
        formulaExpression: '',
      },
    ]);
  };

  const updateCol = (idx: number, patch: Partial<ResultColumn>) => {
    const next = [...columns];
    next[idx] = { ...next[idx], ...patch };
    onChange(next);
  };

  const moveCol = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= columns.length) return;
    const next = [...columns];
    const [removed] = next.splice(idx, 1);
    next.splice(target, 0, removed);
    onChange(next);
  };

  const removeCol = (idx: number) => {
    onChange(columns.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-800">
            Configure output columns, summary aggregations, and sort order
          </p>
          <p className="text-xs text-slate-500">
            Set any column to <strong>Group By</strong> alongside <strong>Count / Sum / Average</strong> for NetSuite-style summary reports.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || fields.length === 0}
            onClick={addFieldColumn}
            className="h-8 text-xs border-slate-200"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add Column
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || fields.length === 0}
            onClick={addFormulaColumn}
            className="h-8 text-xs border-slate-200"
          >
            <Calculator className="h-3.5 w-3.5 mr-1" />
            Add Formula Column
          </Button>
        </div>
      </div>

      {columns.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-500">
          No columns selected. Add columns or formula fields to display in your report.
        </div>
      ) : (
        <div className="space-y-2.5">
          {columns.map((col, idx) => (
            <div
              key={col.id}
              className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5"
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor={`${col.id}-field`} className="text-xs font-semibold text-slate-700">
                    {col.isFormula ? 'Formula Type' : 'Field'}
                  </Label>
                  {col.isFormula ? (
                    <SearchableSelect
                      id={`${col.id}-field`}
                      value={col.formulaType || 'number'}
                      disabled={disabled}
                      options={[
                        { value: 'number', label: 'Formula (Numeric)' },
                        { value: 'currency', label: 'Formula (Currency $)' },
                        { value: 'string', label: 'Formula (Text)' },
                      ]}
                      onValueChange={(v) =>
                        updateCol(idx, { formulaType: v as 'string' | 'number' | 'currency' })
                      }
                    />
                  ) : (
                    <SearchableSelect
                      id={`${col.id}-field`}
                      value={col.field}
                      disabled={disabled}
                      options={fieldOptions}
                      onValueChange={(v) => updateCol(idx, { field: v })}
                    />
                  )}
                </div>

                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor={`${col.id}-label`} className="text-xs font-semibold text-slate-700">
                    Custom Label
                  </Label>
                  <Input
                    id={`${col.id}-label`}
                    disabled={disabled}
                    value={col.customLabel || ''}
                    placeholder={
                      fields.find((f) => f.key === col.field)?.label || 'Column header...'
                    }
                    onChange={(e) => updateCol(idx, { customLabel: e.target.value })}
                    className="h-9 text-sm focus-visible:ring-[#095c7b]"
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor={`${col.id}-sum`} className="text-xs font-semibold text-slate-700">
                    Summary
                  </Label>
                  <SearchableSelect
                    id={`${col.id}-sum`}
                    value={col.summaryType || 'none'}
                    disabled={disabled}
                    options={SUMMARY_OPTIONS}
                    onValueChange={(v) => updateCol(idx, { summaryType: v as SummaryType })}
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor={`${col.id}-sort`} className="text-xs font-semibold text-slate-700">
                    Sort
                  </Label>
                  <SearchableSelect
                    id={`${col.id}-sort`}
                    value={col.sortDirection || 'none'}
                    disabled={disabled}
                    options={SORT_OPTIONS}
                    onValueChange={(v) =>
                      updateCol(idx, {
                        sortDirection: v === 'none' ? null : (v as 'asc' | 'desc'),
                        sortPriority: v === 'none' ? undefined : idx + 1,
                      })
                    }
                  />
                </div>

                <div className="md:col-span-2 flex items-center justify-end gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled || idx === 0}
                    onClick={() => moveCol(idx, -1)}
                    aria-label="Move column up"
                    className="h-9 px-2 text-slate-500 hover:text-slate-900"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled || idx === columns.length - 1}
                    onClick={() => moveCol(idx, 1)}
                    aria-label="Move column down"
                    className="h-9 px-2 text-slate-500 hover:text-slate-900"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => removeCol(idx)}
                    aria-label="Remove column"
                    className="h-9 px-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {col.isFormula && (
                <div className="pt-1 border-t border-slate-100 space-y-1">
                  <Label htmlFor={`${col.id}-expr`} className="text-xs font-semibold text-slate-700">
                    Formula Expression
                  </Label>
                  <Input
                    id={`${col.id}-expr`}
                    disabled={disabled}
                    value={col.formulaExpression || ''}
                    placeholder="e.g. {mrr} * 12  or  CASE WHEN {mrr} >= 1000 THEN 'Enterprise' ELSE 'Standard' END"
                    onChange={(e) => updateCol(idx, { formulaExpression: e.target.value })}
                    className="h-9 font-mono text-xs focus-visible:ring-[#095c7b]"
                  />
                  <p className="text-[11px] text-slate-500">
                    Reference fields with <code className="bg-slate-100 px-1 rounded">{'{fieldKey}'}</code>. Supports{' '}
                    <code className="bg-slate-100 px-1 rounded">+ - * /</code>,{' '}
                    <code className="bg-slate-100 px-1 rounded">CONCAT(...)</code>, and{' '}
                    <code className="bg-slate-100 px-1 rounded">CASE WHEN ... THEN ... ELSE ... END</code>.
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
