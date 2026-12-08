'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { getOperatorsForFieldType } from '@/lib/report-builder-registry';
import type {
  CriteriaOperator,
  HighlightColor,
  HighlightingRule,
  ReportCollectionSchema,
} from '@/lib/report-builder-types';

const COLOR_OPTIONS: Array<{ value: HighlightColor; label: string }> = [
  { value: 'emerald', label: 'Emerald (Positive / Retained)' },
  { value: 'amber', label: 'Amber (Warning / Attention)' },
  { value: 'rose', label: 'Rose (Critical / Overdue)' },
  { value: 'navy', label: 'Brand Navy (Priority)' },
  { value: 'slate', label: 'Slate (Muted)' },
];

interface HighlightingTabProps {
  schema?: ReportCollectionSchema;
  rules: HighlightingRule[];
  onChange: (next: HighlightingRule[]) => void;
  disabled?: boolean;
}

export function HighlightingTab({
  schema,
  rules,
  onChange,
  disabled = false,
}: HighlightingTabProps) {
  const fields = schema?.fields || [];
  const fieldOptions = fields.map((f) => ({
    value: f.key,
    label: f.label,
    sublabel: f.type,
  }));

  const addRule = () => {
    const first = fields[0];
    if (!first) return;
    onChange([
      ...rules,
      {
        id: `hl_${Math.random().toString(36).slice(2, 9)}`,
        label: 'Highlight Rule',
        field: first.key,
        operator: getOperatorsForFieldType(first.type)[0]?.value || 'equals',
        value: '',
        color: 'amber',
        bold: false,
      },
    ]);
  };

  const updateRule = (idx: number, patch: Partial<HighlightingRule>) => {
    const next = [...rules];
    next[idx] = { ...next[idx], ...patch };
    onChange(next);
  };

  const removeRule = (idx: number) => {
    onChange(rules.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-800">Conditional Row Highlighting</p>
          <p className="text-xs text-slate-500">
            First matching rule styles the row in the Results table for quick visual scanning.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || fields.length === 0}
          onClick={addRule}
          className="h-8 text-xs border-slate-200"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add Highlight Rule
        </Button>
      </div>

      {rules.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-500">
          No highlighting rules configured.
        </div>
      ) : (
        <div className="space-y-2.5">
          {rules.map((rule, idx) => {
            const fieldDef = fields.find((f) => f.key === rule.field);
            const operators = getOperatorsForFieldType(fieldDef?.type || 'string');
            const activeOp = operators.find((o) => o.value === rule.operator) || operators[0];

            return (
              <div
                key={rule.id}
                className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end rounded-lg border border-slate-200 bg-white p-3"
              >
                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor={`${rule.id}-lbl`} className="text-xs font-semibold text-slate-700">
                    Rule Name
                  </Label>
                  <Input
                    id={`${rule.id}-lbl`}
                    disabled={disabled}
                    value={rule.label}
                    onChange={(e) => updateRule(idx, { label: e.target.value })}
                    className="h-9 text-sm focus-visible:ring-[#095c7b]"
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor={`${rule.id}-fld`} className="text-xs font-semibold text-slate-700">
                    Field
                  </Label>
                  <SearchableSelect
                    id={`${rule.id}-fld`}
                    value={rule.field}
                    disabled={disabled}
                    options={fieldOptions}
                    onValueChange={(v) => {
                      const nextDef = fields.find((f) => f.key === v);
                      const nextOps = getOperatorsForFieldType(nextDef?.type || 'string');
                      updateRule(idx, {
                        field: v,
                        operator: nextOps[0]?.value || 'equals',
                        value: '',
                      });
                    }}
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor={`${rule.id}-op`} className="text-xs font-semibold text-slate-700">
                    Operator
                  </Label>
                  <SearchableSelect
                    id={`${rule.id}-op`}
                    value={rule.operator}
                    disabled={disabled}
                    options={operators.map((o) => ({ value: o.value, label: o.label }))}
                    onValueChange={(v) => updateRule(idx, { operator: v as CriteriaOperator })}
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  {activeOp?.requiresValue && (
                    <>
                      <Label htmlFor={`${rule.id}-val`} className="text-xs font-semibold text-slate-700">
                        Value
                      </Label>
                      <Input
                        id={`${rule.id}-val`}
                        disabled={disabled}
                        value={String(rule.value ?? '')}
                        onChange={(e) => updateRule(idx, { value: e.target.value })}
                        className="h-9 text-sm focus-visible:ring-[#095c7b]"
                      />
                    </>
                  )}
                </div>

                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor={`${rule.id}-col`} className="text-xs font-semibold text-slate-700">
                    Highlight Color
                  </Label>
                  <SearchableSelect
                    id={`${rule.id}-col`}
                    value={rule.color}
                    disabled={disabled}
                    options={COLOR_OPTIONS}
                    onValueChange={(v) => updateRule(idx, { color: v as HighlightColor })}
                  />
                </div>

                <div className="md:col-span-1 flex items-center justify-between gap-2 pb-1">
                  <div className="flex items-center gap-1.5">
                    <Checkbox
                      id={`${rule.id}-bold`}
                      disabled={disabled}
                      checked={Boolean(rule.bold)}
                      onCheckedChange={(checked) => updateRule(idx, { bold: checked === true })}
                    />
                    <Label htmlFor={`${rule.id}-bold`} className="text-xs text-slate-600 cursor-pointer">
                      Bold
                    </Label>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => removeRule(idx)}
                    aria-label="Remove highlighting rule"
                    className="h-8 px-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
