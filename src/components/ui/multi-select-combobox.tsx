'use client';

import * as React from 'react';
import { Check, X, ChevronsUpDown, Search, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Badge } from '@/components/ui/badge';
import { resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';

export interface Option {
  value: string;
  label: string;
  sublabel?: string;
}

interface MultiSelectComboboxProps {
  options: Option[];
  selected: string[];
  onSelectedChange: (selected: string[]) => void;
  className?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  sortAlphabetically?: boolean;
  maxRenderedOptions?: number;
  showBulkActions?: boolean;
  maxVisibleChips?: number;
  contentClassName?: string;
  loading?: boolean;
  loadingMessage?: string;
}

function sortOptions(items: Option[]): Option[] {
  return [...items].sort((a, b) => {
    const aLabel = a.label || a.value || '';
    const bLabel = b.label || b.value || '';
    const aVal = (a.value || '').toLowerCase();
    const bVal = (b.value || '').toLowerCase();
    const aLabLower = aLabel.toLowerCase();
    const bLabLower = bLabel.toLowerCase();

    const isAll = (v: string, l: string) =>
      v === 'all' || v === '' || l.startsWith('all ') || l === 'all';
    const aIsAll = isAll(aVal, aLabLower);
    const bIsAll = isAll(bVal, bLabLower);
    if (aIsAll && !bIsAll) return -1;
    if (!aIsAll && bIsAll) return 1;

    const isUnassigned = (v: string, l: string) =>
      v === 'unassigned' || l.startsWith('unassigned') || l === 'none';
    const aIsUn = isUnassigned(aVal, aLabLower);
    const bIsUn = isUnassigned(bVal, bLabLower);
    if (aIsUn && !bIsUn) return -1;
    if (!aIsUn && bIsUn) return 1;

    return aLabel.localeCompare(bLabel, undefined, { sensitivity: 'base', numeric: true });
  });
}

export function MultiSelectCombobox({
  options: rawOptions,
  selected = [],
  onSelectedChange,
  className,
  placeholder = 'Select options...',
  searchPlaceholder = 'Search...',
  emptyMessage = 'No options found',
  sortAlphabetically = true,
  maxRenderedOptions,
  showBulkActions = false,
  maxVisibleChips = 6,
  contentClassName,
  loading = false,
  loadingMessage = 'Loading options...',
}: MultiSelectComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');

  const options = React.useMemo(() => {
    if (!sortAlphabetically) return rawOptions;
    return sortOptions(rawOptions);
  }, [rawOptions, sortAlphabetically]);

  const { displayedOptions, isTruncated } = React.useMemo(() => {
    if (!maxRenderedOptions) {
      return { displayedOptions: options, isTruncated: false };
    }
    const query = searchQuery.toLowerCase().trim();
    const filtered = query
      ? options.filter((opt) => {
          const text = `${opt.label} ${opt.value} ${opt.sublabel || ''}`.toLowerCase();
          return text.includes(query);
        })
      : options;
    return {
      displayedOptions: filtered.slice(0, maxRenderedOptions),
      isTruncated: filtered.length > maxRenderedOptions,
    };
  }, [options, searchQuery, maxRenderedOptions]);

  const handleSelect = (value: string) => {
    const newSelected = selected.includes(value)
      ? selected.filter((item) => item !== value)
      : [...selected, value];
    onSelectedChange(newSelected);
  };

  const handleClearAll = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectedChange([]);
  };

  const handleSelectVisible = () => {
    const query = searchQuery.toLowerCase().trim();
    const matching = query
      ? options.filter((opt) =>
          `${opt.label} ${opt.value} ${opt.sublabel || ''}`.toLowerCase().includes(query)
        )
      : options;
    const next = new Set(selected);
    matching.forEach((opt) => next.add(opt.value));
    onSelectedChange(Array.from(next));
  };

  const visibleChips = selected.length > maxVisibleChips ? selected.slice(0, maxVisibleChips) : selected;
  const hiddenChipCount = selected.length > maxVisibleChips ? selected.length - maxVisibleChips : 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn(
            'w-full justify-between h-auto min-h-9 px-3 py-1.5 font-normal text-xs whitespace-normal flex-wrap rounded-lg border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xs hover:border-slate-400 focus-visible:ring-2 focus-visible:ring-[#095c7b]',
            className
          )}
        >
          <div className="flex gap-1 flex-wrap items-center min-w-0 flex-1">
            {selected.length > 0 ? (
              <>
                {visibleChips.map((value) => {
                  const option = options.find((opt) => opt.value === value);
                  const displayLabel = option?.label || resolveFranchiseeDisplayName(value) || value;
                  return (
                    <Badge
                      key={value}
                      variant="secondary"
                      className="mr-0.5 flex items-center gap-1 max-w-full min-w-0 text-[11px] py-0 px-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <span className="truncate block flex-1">{displayLabel}</span>
                      <div
                        role="button"
                        aria-label={`Remove ${displayLabel}`}
                        tabIndex={0}
                        className="appearance-none rounded-full outline-none ring-offset-background hover:bg-slate-300 dark:hover:bg-slate-700 p-0.5 shrink-0 transition-colors"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelect(value);
                          }
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelect(value);
                        }}
                      >
                        <X className="h-2.5 w-2.5" />
                        <span className="sr-only">Remove {displayLabel}</span>
                      </div>
                    </Badge>
                  );
                })}
                {hiddenChipCount > 0 && (
                  <Badge
                    variant="secondary"
                    className="text-[11px] py-0 px-1.5 bg-[#095c7b]/10 text-[#095c7b] font-semibold shrink-0"
                  >
                    +{hiddenChipCount} more
                  </Badge>
                )}
              </>
            ) : (
              <span className="text-slate-400 dark:text-slate-500 truncate whitespace-nowrap">{placeholder}</span>
            )}
          </div>
          <div className="flex items-center gap-1 ml-1 shrink-0">
            {selected.length > 0 && (
              <div
                role="button"
                tabIndex={0}
                aria-label="Clear all selected"
                onClick={handleClearAll}
                className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="h-3 w-3" />
              </div>
            )}
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b] shrink-0" />
            ) : (
              <ChevronsUpDown className="h-3.5 w-3.5 opacity-50 text-slate-500 shrink-0" />
            )}
          </div>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        className={cn(
          'w-[max(var(--radix-popover-trigger-width),320px)] max-w-[440px] p-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-[120] overflow-hidden',
          contentClassName
        )}
      >
        <Command
          shouldFilter={!maxRenderedOptions}
          filter={(itemValue, search) => {
            if (!search) return 1;
            const searchLower = search.toLowerCase().trim();
            const itemLower = itemValue.toLowerCase();
            return itemLower.includes(searchLower) ? 1 : 0;
          }}
          className="w-full"
        >
          <div className="relative border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
            <CommandInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder={searchPlaceholder}
              className="h-9 w-full bg-transparent text-xs outline-none placeholder:text-slate-400 border-0 focus:ring-0 pr-7"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {showBulkActions && options.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/40 text-[11px]">
              <span className="text-slate-500 font-medium">
                {selected.length} / {options.length} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSelectVisible}
                  className="text-[#095c7b] hover:underline font-semibold cursor-pointer"
                >
                  {searchQuery.trim() ? 'Select matching' : 'Select all'}
                </button>
                {selected.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectedChange([])}
                    className="text-rose-600 hover:underline font-medium cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}
          <CommandList className="max-h-60 overflow-y-auto overscroll-contain p-1 text-xs">
            {loading && options.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 space-y-1.5">
                <Loader2 className="h-4 w-4 mx-auto animate-spin text-[#095c7b]" />
                <p className="font-medium text-slate-700 dark:text-slate-300">{loadingMessage}</p>
              </div>
            ) : (
              <>
                <CommandEmpty className="py-6 text-center text-xs text-slate-500 space-y-1">
                  <Search className="h-4 w-4 mx-auto text-slate-400 stroke-1" />
                  <p className="font-medium text-slate-700 dark:text-slate-300">{emptyMessage}</p>
                  <p className="text-[11px] text-slate-400">Try typing a different name or keyword</p>
                </CommandEmpty>
                <CommandGroup>
              {displayedOptions.map((option) => {
                const isChecked = selected.includes(option.value);
                const searchKeywords = `${option.label} ${option.value} ${option.sublabel || ''}`;

                return (
                  <CommandItem
                    key={option.value}
                    value={searchKeywords}
                    onSelect={() => handleSelect(option.value)}
                    onPointerDown={(e) => {
                      // Prevent focus management from closing the dropdown prematurely when in a Dialog
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    className={cn(
                      'cursor-pointer rounded-lg px-2.5 py-2 text-xs flex items-center justify-between text-slate-700 dark:text-slate-200 hover:bg-[#095c7b]/8 aria-selected:bg-[#095c7b]/8 aria-selected:text-[#1A3D33] data-[selected=true]:bg-[#095c7b]/8 data-[selected=true]:text-[#1A3D33] dark:hover:bg-slate-800 dark:aria-selected:bg-slate-800 transition-colors',
                      isChecked && 'bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#095c7b]/20 dark:text-teal-300'
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div
                        className={cn(
                          'mt-0.5 flex h-4 w-4 items-center justify-center rounded border border-slate-300 shrink-0 transition-colors',
                          isChecked ? 'bg-[#095c7b] border-[#095c7b] text-white' : 'bg-white'
                        )}
                      >
                        {isChecked && <Check className="h-3 w-3 stroke-[3]" />}
                      </div>
                      <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                        <span className={cn('truncate text-xs leading-snug', isChecked ? 'font-semibold text-[#095c7b]' : 'font-medium text-slate-800 dark:text-slate-100')}>
                          {option.label}
                        </span>
                        {option.sublabel && (
                          <span className="truncate text-[11px] leading-tight text-slate-500 dark:text-slate-400 font-mono">
                            {option.sublabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </CommandItem>
                );
              })}
            </CommandGroup>
              </>
            )}
            {isTruncated && (
              <div className="px-2.5 py-1.5 text-[10px] text-slate-400 border-t border-slate-100 dark:border-slate-800 text-center">
                Showing first {maxRenderedOptions} matches — type to narrow results
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
