'use client';

import * as React from 'react';
import { Filter, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function onFilterKeyDown(
  e: React.KeyboardEvent,
  applyFn: () => void
): void {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    applyFn();
  }
}

export interface ApplyFiltersButtonProps {
  onApply: () => void;
  hasUnappliedFilters?: boolean;
  hasActiveFilters?: boolean;
  isLoading?: boolean;
  onReset?: () => void;
  showReset?: boolean;
  label?: string;
  loadingLabel?: string;
  resetLabel?: string;
  size?: 'default' | 'sm' | 'lg';
  disabled?: boolean;
  className?: string;
  showPendingHint?: boolean;
}

export function ApplyFiltersButton({
  onApply,
  hasUnappliedFilters = false,
  hasActiveFilters = false,
  isLoading = false,
  onReset,
  showReset,
  label = 'Apply Filters',
  loadingLabel = 'Applying...',
  resetLabel = 'Reset',
  size = 'sm',
  disabled = false,
  className,
  showPendingHint = false,
}: ApplyFiltersButtonProps) {
  const shouldShowReset =
    Boolean(onReset) && (showReset !== undefined ? showReset : hasActiveFilters || hasUnappliedFilters);

  return (
    <div className={cn('inline-flex flex-wrap items-center gap-2', className)}>
      <Button
        type="button"
        size={size}
        onClick={onApply}
        disabled={disabled || isLoading}
        className={cn(
          'relative font-semibold transition-all',
          hasUnappliedFilters &&
            !isLoading &&
            'ring-2 ring-amber-400/90 ring-offset-1 shadow-md'
        )}
      >
        {isLoading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Filter className="h-3.5 w-3.5" />
        )}
        <span>{isLoading ? loadingLabel : label}</span>
        {hasUnappliedFilters && !isLoading && (
          <span
            className="ml-0.5 inline-flex h-2 w-2 rounded-full bg-amber-300 animate-pulse"
            title="Pending filter changes"
            aria-label="Pending filter changes"
          />
        )}
      </Button>

      {shouldShowReset && onReset && (
        <Button
          type="button"
          variant="outline"
          size={size}
          onClick={onReset}
          disabled={isLoading}
          className="bg-white text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{resetLabel}</span>
        </Button>
      )}

      {showPendingHint && hasUnappliedFilters && !isLoading && (
        <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5">
          Pending changes
        </span>
      )}
    </div>
  );
}

export interface FilterActionBarProps extends ApplyFiltersButtonProps {
  children?: React.ReactNode;
  barClassName?: string;
}

export function FilterActionBar({
  children,
  barClassName,
  ...buttonProps
}: FilterActionBarProps) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2', barClassName)}>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      <ApplyFiltersButton {...buttonProps} />
    </div>
  );
}
