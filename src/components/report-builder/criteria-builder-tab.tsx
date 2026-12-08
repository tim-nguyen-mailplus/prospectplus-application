'use client';

import React from 'react';
import { Plus, Trash2, FolderTree } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { getOperatorsForFieldType } from '@/lib/report-builder-registry';
import type {
  CriteriaGroup,
  CriteriaOperator,
  CriteriaRule,
  DatePresetValue,
  ReportCollectionSchema,
} from '@/lib/report-builder-types';

const DATE_PRESET_OPTIONS: Array<{ value: DatePresetValue; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'last_week', label: 'Last Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'last_7_days', label: 'Last 7 Days' },
  { value: 'last_30_days', label: 'Last 30 Days' },
  { value: 'last_90_days', label: 'Last 90 Days' },
  { value: 'this_year', label: 'This Year' },
];

interface CriteriaBuilderTabProps {
  schema?: ReportCollectionSchema;
  criteria: CriteriaGroup;
  onChange: (next: CriteriaGroup) => void;
  disabled?: boolean;
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function CriteriaBuilderTab({
  schema,
  criteria,
  onChange,
  disabled = false,
}: CriteriaBuilderTabProps) {
  const fields = schema?.fields || [];
  const fieldOptions = fields.map((f) => ({
    value: f.key,
    label: f.label,
    sublabel: f.type,
  }));

  const createDefaultRule = (): CriteriaRule => {
    const firstField = fields[0];
    const defaultOp = firstField
      ? getOperatorsForFieldType(firstField.type)[0]?.value || 'equals'
      : 'equals';
    return {
      id: makeId('rule'),
      kind: 'rule',
      field: firstField?.key || '',
      operator: defaultOp,
      value: '',
    };
  };

  const renderGroup = (
    group: CriteriaGroup,
    onGroupChange: (updated: CriteriaGroup) => void,
    onRemoveGroup?: () => void,
    depth: number = 0
  ) => {
    const updateItem = (idx: number, nextItem: CriteriaRule | CriteriaGroup) => {
      const nextItems = [...group.items];
      nextItems[idx] = nextItem;
      onGroupChange({ ...group, items: nextItems });
    };

    const removeItem = (idx: number) => {
      onGroupChange({
        ...group,
        items: group.items.filter((_, i) => i !== idx),
      });
    };

    return (
      <div
        key={group.id}
        className={
          depth === 0
            ? 'space-y-3'
            : 'rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-3'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {depth === 0 ? 'Match' : 'Nested Group'}
            </span>
            <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
              {(['AND', 'OR'] as const).map((logic) => (
                <button
                  key={logic}
                  type="button"
                  disabled={disabled}
                  onClick={() => onGroupChange({ ...group, logic })}
                  className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                    group.logic === logic
                      ? 'bg-[#095c7b] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {logic}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500">
              {group.logic === 'AND' ? 'All conditions must match' : 'Any condition may match'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || fields.length === 0}
              onClick={() =>
                onGroupChange({ ...group, items: [...group.items, createDefaultRule()] })
              }
              className="h-8 text-xs border-slate-200"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add Criterion
            </Button>
            {depth < 2 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || fields.length === 0}
                onClick={() =>
                  onGroupChange({
                    ...group,
                    items: [
                      ...group.items,
                      {
                        id: makeId('grp'),
                        kind: 'group',
                        logic: group.logic === 'AND' ? 'OR' : 'AND',
                        items: [createDefaultRule()],
                      },
                    ],
                  })
                }
                className="h-8 text-xs border-slate-200"
              >
                <FolderTree className="h-3.5 w-3.5 mr-1" />
                Add OR/AND Group
              </Button>
            )}
            {onRemoveGroup && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={onRemoveGroup}
                aria-label="Remove group"
                className="h-8 px-2 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>

        {group.items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-500">
            No criteria added yet. All accessible records from{' '}
            <span className="font-medium text-slate-700">{schema?.label || 'this collection'}</span>{' '}
            will be included.
          </div>
        ) : (
          <div className="space-y-2.5">
            {group.items.map((item, idx) => {
              if (item.kind === 'group') {
                return renderGroup(
                  item,
                  (updated) => updateItem(idx, updated),
                  () => removeItem(idx),
                  depth + 1
                );
              }

              const fieldDef = fields.find((f) => f.key === item.field);
              const fieldType = fieldDef?.type || 'string';
              const operators = getOperatorsForFieldType(fieldType);
              const activeOp = operators.find((o) => o.value === item.operator) || operators[0];

              return (
                <div
                  key={item.id}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end rounded-lg border border-slate-200 bg-white p-3"
                >
                  <div className="md:col-span-4 space-y-1">
                    <Label htmlFor={`${item.id}-field`} className="text-xs font-semibold text-slate-700">
                      Field
                    </Label>
                    <SearchableSelect
                      id={`${item.id}-field`}
                      value={item.field}
                      disabled={disabled}
                      options={fieldOptions}
                      placeholder="Select field..."
                      onValueChange={(nextField) => {
                        const nextDef = fields.find((f) => f.key === nextField);
                        const nextOps = getOperatorsForFieldType(nextDef?.type || 'string');
                        updateItem(idx, {
                          ...item,
                          field: nextField,
                          operator: nextOps[0]?.value || 'equals',
                          value: '',
                          valueTo: undefined,
                        });
                      }}
                    />
                  </div>

                  <div className="md:col-span-3 space-y-1">
                    <Label htmlFor={`${item.id}-op`} className="text-xs font-semibold text-slate-700">
                      Operator
                    </Label>
                    <SearchableSelect
                      id={`${item.id}-op`}
                      value={item.operator}
                      disabled={disabled}
                      options={operators.map((o) => ({ value: o.value, label: o.label }))}
                      onValueChange={(nextOp) =>
                        updateItem(idx, {
                          ...item,
                          operator: nextOp as CriteriaOperator,
                          value: nextOp === 'date_preset' ? 'this_month' : item.value,
                        })
                      }
                    />
                  </div>

                  <div className="md:col-span-4 space-y-1">
                    {activeOp?.requiresValue && (
                      <>
                        <Label htmlFor={`${item.id}-val`} className="text-xs font-semibold text-slate-700">
                          {activeOp.requiresSecondValue ? 'From Value' : 'Value'}
                        </Label>
                        {item.operator === 'date_preset' ? (
                          <SearchableSelect
                            id={`${item.id}-val`}
                            value={String(item.value || 'this_month')}
                            disabled={disabled}
                            options={DATE_PRESET_OPTIONS}
                            onValueChange={(v) => updateItem(idx, { ...item, value: v })}
                          />
                        ) : fieldType === 'boolean' ? (
                          <SearchableSelect
                            id={`${item.id}-val`}
                            value={String(item.value ?? 'true')}
                            disabled={disabled}
                            options={[
                              { value: 'true', label: 'True / Yes' },
                              { value: 'false', label: 'False / No' },
                            ]}
                            onValueChange={(v) => updateItem(idx, { ...item, value: v === 'true' })}
                          />
                        ) : fieldDef?.enumValues &&
                          fieldDef.enumValues.length > 0 &&
                          (item.operator === 'equals' || item.operator === 'not_equals') ? (
                          <SearchableSelect
                            id={`${item.id}-val`}
                            value={String(item.value ?? '')}
                            disabled={disabled}
                            options={fieldDef.enumValues.map((e) => ({ value: e, label: e }))}
                            placeholder="Select value..."
                            onValueChange={(v) => updateItem(idx, { ...item, value: v })}
                          />
                        ) : (
                          <div className={activeOp.requiresSecondValue ? 'grid grid-cols-2 gap-2' : ''}>
                            <Input
                              id={`${item.id}-val`}
                              type={
                                fieldType === 'date'
                                  ? 'date'
                                  : fieldType === 'number' || fieldType === 'currency'
                                    ? 'number'
                                    : 'text'
                              }
                              disabled={disabled}
                              value={String(item.value ?? '')}
                              placeholder={
                                item.operator === 'in' ? 'e.g. NSW, VIC, QLD' : 'Enter value...'
                              }
                              onChange={(e) => updateItem(idx, { ...item, value: e.target.value })}
                              className="h-9 text-sm focus-visible:ring-[#095c7b]"
                            />
                            {activeOp.requiresSecondValue && (
                              <Input
                                aria-label="To Value"
                                type={
                                  fieldType === 'date'
                                    ? 'date'
                                    : fieldType === 'number' || fieldType === 'currency'
                                      ? 'number'
                                      : 'text'
                                }
                                disabled={disabled}
                                value={String(item.valueTo ?? '')}
                                placeholder="To..."
                                onChange={(e) =>
                                  updateItem(idx, { ...item, valueTo: e.target.value })
                                }
                                className="h-9 text-sm focus-visible:ring-[#095c7b]"
                              />
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div className="md:col-span-1 flex justify-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      onClick={() => removeItem(idx)}
                      aria-label="Remove criterion"
                      className="h-9 px-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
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
  };

  return <div className="space-y-4">{renderGroup(criteria, onChange)}</div>;
}
