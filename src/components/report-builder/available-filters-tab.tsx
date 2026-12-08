'use client';

import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { getOperatorsForFieldType } from '@/lib/report-builder-registry';
import type {
  AvailableFilter,
  CriteriaOperator,
  ReportCollectionSchema,
  RuntimeFilterControlType,
} from '@/lib/report-builder-types';

const CONTROL_TYPE_OPTIONS: Array<{ value: RuntimeFilterControlType; label: string }> = [
  { value: 'auto', label: 'Auto (Dropdown for Franchisee/Enums)' },
  { value: 'text', label: 'Text Input' },
  { value: 'dropdown', label: 'Searchable Dropdown' },
  { value: 'multi_dropdown', label: 'Multi-Select Dropdown' },
];

interface AvailableFiltersTabProps {
  schema?: ReportCollectionSchema;
  filters: AvailableFilter[];
  onChange: (next: AvailableFilter[]) => void;
  disabled?: boolean;
}

export function AvailableFiltersTab({
  schema,
  filters,
  onChange,
  disabled = false,
}: AvailableFiltersTabProps) {
  const fields = schema?.fields || [];
  const fieldOptions = fields.map((f) => ({
    value: f.key,
    label: f.label,
    sublabel: f.type,
  }));

  const addFilter = () => {
    const unused = fields.find((f) => !filters.some((af) => af.field === f.key)) || fields[0];
    if (!unused) return;
    onChange([
      ...filters,
      {
        id: `af_${Math.random().toString(36).slice(2, 9)}`,
        field: unused.key,
        label: unused.label,
        defaultOperator: getOperatorsForFieldType(unused.type)[0]?.value || 'equals',
        controlType: 'auto',
      },
    ]);
  };

  const updateFilter = (idx: number, patch: Partial<AvailableFilter>) => {
    const next = [...filters];
    next[idx] = { ...next[idx], ...patch };
    onChange(next);
  };

  const removeFilter = (idx: number) => {
    onChange(filters.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-800">Runtime Available Filters</p>
          <p className="text-xs text-slate-500">
            Expose up to 6 quick-filter controls above the Results table so shared viewers can slice the report dynamically. Choose Text Input, Searchable Dropdown, or Multi-Select Dropdown per filter.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || fields.length === 0 || filters.length >= 6}
          onClick={addFilter}
          className="h-8 text-xs border-slate-200 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Add Available Filter
        </Button>
      </div>

      {filters.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-500">
          No runtime filters configured. Add fields here to let report viewers filter results dynamically.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filters.map((af, idx) => {
            const fieldDef = fields.find((f) => f.key === af.field);
            const operators = getOperatorsForFieldType(fieldDef?.type || 'string');
            return (
              <div
                key={af.id}
                className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end rounded-lg border border-slate-200 bg-white p-3"
              >
                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor={`${af.id}-field`} className="text-xs font-semibold text-slate-700">
                    Field
                  </Label>
                  <SearchableSelect
                    id={`${af.id}-field`}
                    value={af.field}
                    disabled={disabled}
                    options={fieldOptions}
                    onValueChange={(v) => {
                      const nextDef = fields.find((f) => f.key === v);
                      const nextOps = getOperatorsForFieldType(nextDef?.type || 'string');
                      updateFilter(idx, {
                        field: v,
                        label: nextDef?.label || v,
                        defaultOperator: nextOps[0]?.value || 'equals',
                      });
                    }}
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor={`${af.id}-label`} className="text-xs font-semibold text-slate-700">
                    Filter Label
                  </Label>
                  <Input
                    id={`${af.id}-label`}
                    disabled={disabled}
                    value={af.label || ''}
                    onChange={(e) => updateFilter(idx, { label: e.target.value })}
                    className="h-9 text-sm focus-visible:ring-[#095c7b]"
                  />
                </div>

                <div className="md:col-span-3 space-y-1">
                  <Label htmlFor={`${af.id}-ctrl`} className="text-xs font-semibold text-slate-700">
                    Control Type
                  </Label>
                  <SearchableSelect
                    id={`${af.id}-ctrl`}
                    value={af.controlType || 'auto'}
                    disabled={disabled}
                    options={CONTROL_TYPE_OPTIONS}
                    onValueChange={(v) => {
                      const nextCtrl = v as RuntimeFilterControlType;
                      updateFilter(idx, {
                        controlType: nextCtrl,
                        defaultOperator:
                          nextCtrl === 'multi_dropdown'
                            ? 'in'
                            : nextCtrl === 'dropdown'
                              ? 'equals'
                              : af.defaultOperator,
                      });
                    }}
                  />
                </div>

                <div className="md:col-span-2 space-y-1">
                  <Label htmlFor={`${af.id}-op`} className="text-xs font-semibold text-slate-700">
                    Operator
                  </Label>
                  <SearchableSelect
                    id={`${af.id}-op`}
                    value={af.defaultOperator || operators[0]?.value || 'equals'}
                    disabled={disabled || af.controlType === 'multi_dropdown'}
                    options={operators.map((o) => ({ value: o.value, label: o.label }))}
                    onValueChange={(v) =>
                      updateFilter(idx, { defaultOperator: v as CriteriaOperator })
                    }
                  />
                </div>

                <div className="md:col-span-1 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    onClick={() => removeFilter(idx)}
                    aria-label="Remove available filter"
                    className="h-9 px-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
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
