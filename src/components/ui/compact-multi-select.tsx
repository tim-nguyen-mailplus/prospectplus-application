'use client';

import React, { useState, useMemo } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ChevronDown, X, Search, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MultiSelectOption {
  value: string;
  label: string;
  count?: number;
}

interface CompactMultiSelectProps {
  label: string;
  placeholder?: string;
  options: MultiSelectOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
  className?: string;
  triggerClassName?: string;
  popoverWidth?: string;
  searchable?: boolean;
}

export function CompactMultiSelect({
  label,
  placeholder,
  options,
  selected,
  onChange,
  className,
  triggerClassName,
  popoverWidth = 'w-64',
  searchable,
}: CompactMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const isSearchable = searchable ?? options.length > 6;

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;
    const q = search.toLowerCase();
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q)
    );
  }, [options, search]);

  const handleToggle = (val: string) => {
    if (selected.includes(val)) {
      onChange(selected.filter((item) => item !== val));
    } else {
      onChange([...selected, val]);
    }
  };

  const handleSelectAll = () => {
    // If searching, add all filtered options, else select all options
    const targetValues = filteredOptions.map((o) => o.value);
    const combined = Array.from(new Set([...selected, ...targetValues]));
    onChange(combined);
  };

  const handleClear = () => {
    if (search.trim()) {
      const filteredValuesSet = new Set(filteredOptions.map((o) => o.value));
      onChange(selected.filter((v) => !filteredValuesSet.has(v)));
    } else {
      onChange([]);
    }
  };

  const hasSelection = selected.length > 0;

  // Selected label text for button
  const triggerLabel = useMemo(() => {
    if (!hasSelection) {
      return placeholder || `All ${label}s`;
    }
    if (selected.length === 1) {
      const opt = options.find((o) => o.value === selected[0]);
      return opt ? opt.label : selected[0];
    }
    return `${label} (${selected.length})`;
  }, [hasSelection, selected, options, placeholder, label]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'h-9 text-xs justify-between gap-1.5 px-2.5 font-normal transition-all select-none',
            hasSelection
              ? 'border-[#095c7b] bg-[#095c7b]/10 text-[#095c7b] font-medium shadow-xs hover:bg-[#095c7b]/15'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300',
            triggerClassName,
            className
          )}
        >
          <span className="truncate max-w-[140px] text-left">{triggerLabel}</span>

          <div className="flex items-center gap-1 shrink-0 ml-auto">
            {hasSelection && (
              <span
                role="button"
                tabIndex={0}
                aria-label={`Clear ${label} filter`}
                className="p-0.5 rounded-full hover:bg-[#095c7b]/20 text-[#095c7b] transition-colors"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange([]);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    onChange([]);
                  }
                }}
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </div>
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={4}
        className={cn('p-2.5 z-[70] shadow-lg rounded-xl border-slate-200 bg-white', popoverWidth)}
      >
        {/* Header with Title & Quick Actions */}
        <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-slate-800">{label}</span>
            {hasSelection && (
              <Badge
                variant="secondary"
                className="h-4 px-1.5 text-[10px] bg-[#095c7b]/10 text-[#095c7b] font-medium"
              >
                {selected.length}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleSelectAll}
              className="text-[11px] text-[#095c7b] hover:text-[#07475f] font-medium px-1.5 py-0.5 rounded hover:bg-slate-100 transition-colors"
            >
              Select All
            </button>
            <span className="text-slate-300 text-[10px]">|</span>
            <button
              type="button"
              onClick={handleClear}
              disabled={!hasSelection}
              className="text-[11px] text-slate-500 hover:text-slate-700 disabled:opacity-40 px-1.5 py-0.5 rounded hover:bg-slate-100 transition-colors"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Optional Search */}
        {isSearchable && (
          <div className="relative mb-2">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${label.toLowerCase()}...`}
              className="h-7 pl-8 pr-2 text-xs bg-slate-50/70 border-slate-200 focus:bg-white"
            />
          </div>
        )}

        {/* Options List */}
        <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1 -mr-1">
          {filteredOptions.length === 0 ? (
            <div className="p-3 text-center text-xs text-slate-400">
              No matching {label.toLowerCase()} found.
            </div>
          ) : (
            filteredOptions.map((opt) => {
              const isChecked = selected.includes(opt.value);
              return (
                <div
                  key={opt.value}
                  onClick={() => handleToggle(opt.value)}
                  className={cn(
                    'flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-xs select-none transition-colors',
                    isChecked
                      ? 'bg-[#095c7b]/10 text-[#095c7b] font-medium'
                      : 'hover:bg-slate-100 text-slate-700'
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={() => handleToggle(opt.value)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-3.5 w-3.5 border-slate-300 data-[state=checked]:bg-[#095c7b] data-[state=checked]:border-[#095c7b]"
                    />
                    <span className="truncate">{opt.label}</span>
                  </div>
                  {opt.count !== undefined && (
                    <span
                      className={cn(
                        'text-[10px] font-mono shrink-0 ml-1.5',
                        isChecked ? 'text-[#095c7b]' : 'text-slate-400'
                      )}
                    >
                      {opt.count}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Info & Close */}
        <div className="pt-2 mt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {selected.length} of {options.length} selected
          </span>
          <Button
            size="sm"
            type="button"
            className="h-6 px-2.5 text-xs bg-[#095c7b] hover:bg-[#07475f] text-white"
            onClick={() => setOpen(false)}
          >
            Apply
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
