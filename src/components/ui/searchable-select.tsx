'use client';

import * as React from 'react';
import { Check, ChevronsUpDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Badge } from '@/components/ui/badge';
import { isFranchiseeIdString, resolveFranchiseeDisplayName } from '@/lib/franchisee-resolver';

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string | number;
  badgeClassName?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value?: string;
  onValueChange: (value: string) => void;
  options?: (SearchableSelectOption | string)[];
  children?: React.ReactNode;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  disabled?: boolean;
  clearable?: boolean;
  sortAlphabetically?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
}

export interface SearchableSelectItemProps {
  value: string;
  children: React.ReactNode;
  label?: string;
  className?: string;
  sublabel?: string;
  badge?: string | number;
  disabled?: boolean;
}

export function SearchableSelectItem({
  value,
  children,
  label,
  className,
  sublabel,
  badge,
  disabled,
}: SearchableSelectItemProps) {
  return null;
}

function extractTextFromChildren(children: React.ReactNode): string {
  if (children === null || children === undefined || typeof children === 'boolean') {
    return '';
  }
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(extractTextFromChildren).join('');
  }
  if (React.isValidElement(children)) {
    return extractTextFromChildren((children.props as any)?.children);
  }
  return '';
}

/**
 * Intelligent sorting helper:
 * - Keeps "All" / "" at the top
 * - Keeps "Unassigned" next
 * - Sorts everything else alphabetically (case-insensitive, numeric-aware)
 */
function sortOptions(items: SearchableSelectOption[]): SearchableSelectOption[] {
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

export function SearchableSelect({
  value,
  onValueChange,
  options: rawOptions,
  children,
  placeholder = 'Select option...',
  searchPlaceholder = 'Search...',
  emptyMessage = 'No options found',
  className,
  triggerClassName,
  contentClassName,
  disabled = false,
  clearable = false,
  sortAlphabetically = true,
  id,
  name,
  'aria-label': ariaLabel,
}: SearchableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');

  // Extract options either from options prop or from children
  const parsedOptions: SearchableSelectOption[] = React.useMemo(() => {
    if (rawOptions && rawOptions.length > 0) {
      return rawOptions.map((opt) => {
        if (typeof opt === 'string') {
          let label = opt;
          if (isFranchiseeIdString(label)) {
            const resolved = resolveFranchiseeDisplayName(label);
            if (resolved && !isFranchiseeIdString(resolved)) {
              label = resolved;
            }
          }
          return { value: opt, label };
        }
        let label = opt.label || opt.value;
        if (isFranchiseeIdString(label)) {
          const resolved = resolveFranchiseeDisplayName(label || opt.value);
          if (resolved && !isFranchiseeIdString(resolved)) {
            label = resolved;
          }
        }
        return { ...opt, label };
      });
    }

    if (children) {
      const items: SearchableSelectOption[] = [];
      React.Children.forEach(children, (child) => {
        if (React.isValidElement(child)) {
          const props = child.props as any;
          if (props && props.value !== undefined) {
            const rawChildrenText = extractTextFromChildren(props.children).trim();
            let label = props.label || rawChildrenText || String(props.value);
            if (!label || isFranchiseeIdString(label)) {
              const resolved = resolveFranchiseeDisplayName(label || props.value);
              if (resolved && !isFranchiseeIdString(resolved)) {
                label = resolved;
              }
            }
            items.push({
              value: String(props.value),
              label,
              sublabel: props.sublabel,
              badge: props.badge,
              disabled: props.disabled,
            });
          }
        }
      });
      return items;
    }

    return [];
  }, [rawOptions, children]);

  // Apply sorting
  const options = React.useMemo(() => {
    if (!sortAlphabetically) return parsedOptions;
    return sortOptions(parsedOptions);
  }, [parsedOptions, sortAlphabetically]);

  const selectedOption = React.useMemo(() => {
    return options.find((opt) => opt.value === value);
  }, [options, value]);

  const handleSelect = (val: string) => {
    onValueChange(val);
    setOpen(false);
    setSearchQuery('');
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onValueChange('');
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          name={name}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel || placeholder}
          disabled={disabled}
          className={cn(
            'flex h-9 w-full items-center justify-between rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-normal text-slate-800 dark:text-slate-100 hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b] focus-visible:ring-offset-1 transition-all shadow-2xs cursor-pointer',
            disabled && 'cursor-not-allowed opacity-50 bg-slate-100 dark:bg-slate-800/60',
            triggerClassName,
            className
          )}
        >
          <span className="truncate flex-1 text-left min-w-0">
            {selectedOption ? (
              <span className="flex items-center gap-1.5 truncate">
                <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                  {selectedOption.label && !isFranchiseeIdString(selectedOption.label)
                    ? selectedOption.label
                    : resolveFranchiseeDisplayName(selectedOption.value) || selectedOption.label}
                </span>
                {selectedOption.sublabel && (
                  <span className="text-[10px] text-slate-400 font-mono shrink-0">
                    ({selectedOption.sublabel})
                  </span>
                )}
                {selectedOption.badge && (
                  <Badge
                    variant="secondary"
                    className={cn(
                      'text-[10px] py-0 px-1.5 font-semibold shrink-0 whitespace-nowrap',
                      selectedOption.badgeClassName
                    )}
                  >
                    {selectedOption.badge}
                  </Badge>
                )}
              </span>
            ) : value ? (
              <span className="text-slate-700 dark:text-slate-300 font-medium">
                {resolveFranchiseeDisplayName(value) || value}
              </span>
            ) : (
              <span className="text-slate-400 dark:text-slate-500">{placeholder}</span>
            )}
          </span>

          <div className="flex items-center gap-1 ml-1.5 shrink-0">
            {clearable && value && !disabled && (
              <div
                role="button"
                tabIndex={0}
                aria-label="Clear selection"
                onClick={handleClear}
                className="p-0.5 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 transition-colors"
              >
                <X className="h-3 w-3" />
              </div>
            )}
            <ChevronsUpDown className="h-3.5 w-3.5 opacity-50 text-slate-500 shrink-0" />
          </div>
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        sideOffset={4}
        className={cn(
          'w-[max(var(--radix-popover-trigger-width),260px)] max-w-[420px] p-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl z-[120] overflow-hidden',
          contentClassName
        )}
      >
        <Command
          filter={(itemValue, search) => {
            if (!search) return 1;
            const searchLower = search.toLowerCase().trim();
            const itemLower = itemValue.toLowerCase();
            return itemLower.includes(searchLower) ? 1 : 0;
          }}
          className="w-full"
        >
          <div className="relative [&_[cmdk-input-wrapper]]:border-slate-100 dark:[&_[cmdk-input-wrapper]]:border-slate-800 [&_[cmdk-input-wrapper]]:px-3 [&_[cmdk-input-wrapper]]:bg-slate-50/70 dark:[&_[cmdk-input-wrapper]]:bg-slate-800/40">
            <CommandInput
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder={searchPlaceholder}
              className="h-9 w-full bg-transparent text-xs outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-50 border-0 focus:ring-0 pr-7"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-sm"
                aria-label="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <CommandList className="max-h-64 overflow-y-auto p-1 text-xs">
            <CommandEmpty className="py-6 text-center text-xs text-slate-500 space-y-1">
              <Search className="h-4 w-4 mx-auto text-slate-400 stroke-1" />
              <p className="font-medium text-slate-700 dark:text-slate-300">{emptyMessage}</p>
              <p className="text-[11px] text-slate-400">Try typing a different name or keyword</p>
            </CommandEmpty>

            <CommandGroup>
              {options.map((option) => {
                const isSelected = option.value === value;
                const searchKeywords = `${option.label} ${option.value} ${option.sublabel || ''}`;

                return (
                  <CommandItem
                    key={option.value}
                    value={searchKeywords}
                    disabled={option.disabled}
                    onSelect={() => handleSelect(option.value)}
                    onPointerDown={(e) => {
                      // Prevent focus disruption in dialogs
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    className={cn(
                      'cursor-pointer rounded-lg px-2.5 py-2 text-xs flex items-center justify-between text-slate-700 dark:text-slate-200 hover:bg-[#095c7b]/8 aria-selected:bg-[#095c7b]/8 aria-selected:text-[#1A3D33] data-[selected=true]:bg-[#095c7b]/8 data-[selected=true]:text-[#1A3D33] dark:hover:bg-slate-800 dark:aria-selected:bg-slate-800 transition-colors',
                      isSelected && 'bg-[#095c7b]/10 text-[#095c7b] dark:bg-[#095c7b]/20 dark:text-teal-300 font-semibold',
                      option.disabled && 'opacity-50 cursor-not-allowed'
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <div className="flex flex-col min-w-0 flex-1 gap-0.5">
                        <span className="truncate leading-snug">
                          {option.label && !isFranchiseeIdString(option.label)
                            ? option.label
                            : resolveFranchiseeDisplayName(option.value) || option.label}
                        </span>
                        {option.sublabel && (
                          <span className="truncate text-[11px] leading-tight text-slate-500 dark:text-slate-400 font-mono">
                            {option.sublabel}
                          </span>
                        )}
                      </div>
                      {option.badge && (
                        <Badge
                          variant="secondary"
                          className={cn(
                            'text-[10px] py-0 px-1.5 font-semibold shrink-0 whitespace-nowrap',
                            option.badgeClassName
                          )}
                        >
                          {option.badge}
                        </Badge>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 text-[#095c7b] dark:text-teal-400 shrink-0 ml-2" />
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

