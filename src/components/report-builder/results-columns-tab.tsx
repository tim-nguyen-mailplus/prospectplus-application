'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  Check,
  ChevronsUp,
  GripVertical,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import type {
  ReportCollectionSchema,
  ReportFieldSchema,
  ResultColumn,
  SummaryType,
} from '@/lib/report-builder-types';

const SUMMARY_OPTIONS: Array<{ value: SummaryType; label: string }> = [
  { value: 'none', label: 'Detail' },
  { value: 'group', label: 'Group By' },
  { value: 'count', label: 'Count' },
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Avg' },
  { value: 'min', label: 'Min' },
  { value: 'max', label: 'Max' },
];

const SORT_OPTIONS = [
  { value: 'none', label: 'No Sort' },
  { value: 'asc', label: 'Asc (A→Z)' },
  { value: 'desc', label: 'Desc (Z→A)' },
];

const TYPE_BADGE_CLASS: Record<string, string> = {
  currency: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  number: 'bg-sky-50 text-sky-700 border-sky-200',
  date: 'bg-amber-50 text-amber-800 border-amber-200',
  boolean: 'bg-purple-50 text-purple-700 border-purple-200',
  array: 'bg-slate-100 text-slate-700 border-slate-200',
  string: 'bg-slate-50 text-slate-600 border-slate-200',
};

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
  const [fieldSearch, setFieldSearch] = useState('');
  const [fieldFilter, setFieldFilter] = useState<'all' | 'selected' | 'unselected'>('all');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const fields = schema?.fields || [];

  const selectedFieldKeys = useMemo(
    () => new Set(columns.filter((c) => !c.isFormula).map((c) => c.field)),
    [columns]
  );

  const filteredFields = useMemo(() => {
    const q = fieldSearch.trim().toLowerCase();
    return fields.filter((f) => {
      const isAdded = selectedFieldKeys.has(f.key);
      if (fieldFilter === 'selected' && !isAdded) return false;
      if (fieldFilter === 'unselected' && isAdded) return false;
      if (!q) return true;
      return (
        f.label.toLowerCase().includes(q) ||
        f.key.toLowerCase().includes(q) ||
        f.type.toLowerCase().includes(q)
      );
    });
  }, [fields, fieldSearch, fieldFilter, selectedFieldKeys]);

  const toggleFieldFromShuttle = (field: ReportFieldSchema) => {
    if (disabled) return;
    if (selectedFieldKeys.has(field.key)) {
      onChange(columns.filter((c) => c.isFormula || c.field !== field.key));
    } else {
      onChange([
        ...columns,
        {
          id: makeColId(),
          field: field.key,
          summaryType: 'none',
          sortDirection: null,
        },
      ]);
    }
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

  const moveColToTop = (idx: number) => {
    if (idx <= 0 || disabled) return;
    const next = [...columns];
    const [removed] = next.splice(idx, 1);
    next.unshift(removed);
    onChange(next);
  };

  const handleDrop = (dropIdx: number) => {
    if (dragIndex === null || dragIndex === dropIdx || disabled) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    const next = [...columns];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(dropIdx, 0, moved);
    onChange(next);
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const removeCol = (idx: number) => {
    onChange(columns.filter((_, i) => i !== idx));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Pane: Compact Available Fields Shuttle */}
      <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col overflow-hidden">
        <div className="px-3.5 py-3 bg-white border-b border-slate-200 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Available Fields</h3>
              <p className="text-[11px] text-slate-500">
                Click to add/remove ({fields.length} discovered)
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || fields.length === 0}
              onClick={addFormulaColumn}
              className="h-7 px-2.5 text-xs border-slate-200 bg-white cursor-pointer"
            >
              <Calculator className="h-3.5 w-3.5 mr-1 text-[#095c7b]" />
              Formula
            </Button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              aria-label="Search available fields"
              value={fieldSearch}
              onChange={(e) => setFieldSearch(e.target.value)}
              placeholder="Search fields..."
              className="h-8 pl-8 text-xs bg-slate-50 border-slate-200 focus-visible:ring-[#095c7b]"
            />
          </div>

          <div className="inline-flex w-full rounded-md border border-slate-200 bg-slate-50 p-0.5 gap-0.5">
            {(
              [
                { id: 'all', label: `All (${fields.length})` },
                { id: 'selected', label: `Added (${selectedFieldKeys.size})` },
                { id: 'unselected', label: 'Unselected' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFieldFilter(tab.id)}
                className={`flex-1 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                  fieldFilter === tab.id
                    ? 'bg-[#095c7b] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-2 max-h-[520px] overflow-y-auto space-y-1">
          {filteredFields.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No fields match your filter.
            </div>
          ) : (
            filteredFields.map((field) => {
              const isAdded = selectedFieldKeys.has(field.key);
              return (
                <button
                  key={field.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleFieldFromShuttle(field)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors flex items-center justify-between gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] ${
                    isAdded
                      ? 'bg-[#095c7b]/8 border-[#095c7b]/30 text-slate-900'
                      : 'bg-white border-slate-200/80 hover:border-slate-300 text-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{field.label}</div>
                    <div className="text-[10px] text-slate-500 font-mono truncate">{field.key}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge
                      variant="outline"
                      className={`text-[10px] px-1.5 py-0 font-normal ${
                        TYPE_BADGE_CLASS[field.type] || TYPE_BADGE_CLASS.string
                      }`}
                    >
                      {field.type}
                    </Badge>
                    {isAdded ? (
                      <span className="h-4 w-4 rounded-full bg-[#095c7b] text-white inline-flex items-center justify-center">
                        <Check className="h-2.5 w-2.5" />
                      </span>
                    ) : (
                      <span className="h-4 w-4 rounded-full bg-slate-100 text-slate-600 inline-flex items-center justify-center">
                        <Plus className="h-2.5 w-2.5" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Pane: Bird's-Eye Order Strip + High-Density Selected Columns Table */}
      <div className="lg:col-span-8 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Selected Columns ({columns.length})
            </h3>
            <p className="text-xs text-slate-500">
              Drag any chip or table row to reorder. Edit header labels, summaries, and sorting inline.
            </p>
          </div>
        </div>

        {/* Bird's-Eye Column Order Chip Bar (See all added columns at once!) */}
        {columns.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
            <div className="text-[11px] font-semibold text-slate-600 mb-2">
              Column Order Overview (drag chips to reorder)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {columns.map((col, idx) => {
                const fieldDef = fields.find((f) => f.key === col.field);
                const chipLabel =
                  col.customLabel?.trim() || fieldDef?.label || col.field;
                const isDropTarget = dragOverIndex === idx && dragIndex !== idx;
                return (
                  <div
                    key={`chip-${col.id}`}
                    draggable={!disabled}
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragOverIndex !== idx) setDragOverIndex(idx);
                    }}
                    onDragLeave={() => setDragOverIndex(null)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-all select-none ${
                      disabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                    } ${
                      isDropTarget
                        ? 'border-[#095c7b] bg-[#095c7b]/15 ring-1 ring-[#095c7b]'
                        : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-[#095c7b] tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="max-w-[140px] truncate">{chipLabel}</span>
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => removeCol(idx)}
                        aria-label={`Remove ${chipLabel}`}
                        className="text-slate-400 hover:text-rose-600 ml-0.5 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {columns.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-6 py-12 text-center text-sm text-slate-500">
            Click fields on the left to add them as report columns, or add a Formula column.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="max-h-[460px] overflow-y-auto overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-left text-[11px] font-semibold text-slate-600">
                    <th className="px-2.5 py-2 w-12">#</th>
                    <th className="px-2.5 py-2 min-w-[140px]">Field</th>
                    <th className="px-2.5 py-2 min-w-[150px]">Custom Header Label</th>
                    <th className="px-2.5 py-2 w-32">Summary</th>
                    <th className="px-2.5 py-2 w-32">Sort</th>
                    <th className="px-2.5 py-2 w-28 text-right">Order / Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {columns.map((col, idx) => {
                    const fieldDef = fields.find((f) => f.key === col.field);
                    const isDropTarget = dragOverIndex === idx && dragIndex !== idx;

                    return (
                      <React.Fragment key={col.id}>
                        <tr
                          draggable={!disabled}
                          onDragStart={() => setDragIndex(idx)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverIndex !== idx) setDragOverIndex(idx);
                          }}
                          onDragLeave={() => setDragOverIndex(null)}
                          onDrop={() => handleDrop(idx)}
                          onDragEnd={() => {
                            setDragIndex(null);
                            setDragOverIndex(null);
                          }}
                          className={`transition-colors ${
                            isDropTarget
                              ? 'bg-[#095c7b]/10'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="px-2.5 py-1.5 whitespace-nowrap">
                            <div className="flex items-center gap-1 text-slate-500">
                              <GripVertical className="h-3.5 w-3.5 cursor-grab active:cursor-grabbing text-slate-400" />
                              <span className="font-semibold tabular-nums text-slate-700">
                                {idx + 1}
                              </span>
                            </div>
                          </td>
                          <td className="px-2.5 py-1.5">
                            <div className="font-medium text-slate-900 truncate max-w-[170px]">
                              {col.isFormula
                                ? 'Formula Column'
                                : fieldDef?.label || col.field}
                            </div>
                            {!col.isFormula && (
                              <div className="text-[10px] font-mono text-slate-400 truncate max-w-[170px]">
                                {col.field}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <Input
                              aria-label={`Custom Header Label for ${col.field}`}
                              disabled={disabled}
                              value={col.customLabel || ''}
                              placeholder={fieldDef?.label || 'Column header...'}
                              onChange={(e) => updateCol(idx, { customLabel: e.target.value })}
                              className="h-7 text-xs px-2 focus-visible:ring-[#095c7b]"
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <SearchableSelect
                              aria-label={`Summary for ${col.field}`}
                              value={col.summaryType || 'none'}
                              disabled={disabled}
                              options={SUMMARY_OPTIONS}
                              triggerClassName="h-7 text-xs px-2"
                              onValueChange={(v) => updateCol(idx, { summaryType: v as SummaryType })}
                            />
                          </td>
                          <td className="px-2.5 py-1.5">
                            <SearchableSelect
                              aria-label={`Sort for ${col.field}`}
                              value={col.sortDirection || 'none'}
                              disabled={disabled}
                              options={SORT_OPTIONS}
                              triggerClassName="h-7 text-xs px-2"
                              onValueChange={(v) =>
                                updateCol(idx, {
                                  sortDirection: v === 'none' ? null : (v as 'asc' | 'desc'),
                                  sortPriority: v === 'none' ? undefined : idx + 1,
                                })
                              }
                            />
                          </td>
                          <td className="px-2.5 py-1.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled || idx === 0}
                                onClick={() => moveColToTop(idx)}
                                title="Move to first column"
                                aria-label="Move column to top"
                                className="h-7 w-6 p-0 text-slate-400 hover:text-[#095c7b] cursor-pointer"
                              >
                                <ChevronsUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled || idx === 0}
                                onClick={() => moveCol(idx, -1)}
                                aria-label="Move column up"
                                className="h-7 w-6 p-0 text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled || idx === columns.length - 1}
                                onClick={() => moveCol(idx, 1)}
                                aria-label="Move column down"
                                className="h-7 w-6 p-0 text-slate-500 hover:text-slate-900 cursor-pointer"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled}
                                onClick={() => removeCol(idx)}
                                aria-label="Remove column"
                                className="h-7 w-6 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>

                        {col.isFormula && (
                          <tr className="bg-slate-50/60">
                            <td />
                            <td colSpan={5} className="px-2.5 py-2">
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                <div className="sm:col-span-3">
                                  <SearchableSelect
                                    aria-label="Formula Output Format"
                                    value={col.formulaType || 'number'}
                                    disabled={disabled}
                                    triggerClassName="h-7 text-xs px-2"
                                    options={[
                                      { value: 'number', label: 'Format: Numeric' },
                                      { value: 'currency', label: 'Format: Currency ($)' },
                                      { value: 'string', label: 'Format: Text' },
                                    ]}
                                    onValueChange={(v) =>
                                      updateCol(idx, {
                                        formulaType: v as 'string' | 'number' | 'currency',
                                      })
                                    }
                                  />
                                </div>
                                <div className="sm:col-span-9">
                                  <Input
                                    aria-label="Formula Expression"
                                    disabled={disabled}
                                    value={col.formulaExpression || ''}
                                    placeholder="e.g. {mrr} * 12  or  CASE WHEN {mrr} >= 1000 THEN 'Enterprise' ELSE 'Standard' END"
                                    onChange={(e) =>
                                      updateCol(idx, { formulaExpression: e.target.value })
                                    }
                                    className="h-7 font-mono text-xs px-2 bg-white focus-visible:ring-[#095c7b]"
                                  />
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
