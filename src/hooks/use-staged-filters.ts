'use client';

import * as React from 'react';

function stableSerialize(value: unknown): string {
  if (value === null || value === undefined) {
    return String(value);
  }
  if (value instanceof Date) {
    return `Date:${Number.isNaN(value.getTime()) ? 'Invalid' : value.toISOString()}`;
  }
  if (value instanceof Set) {
    return `Set:[${Array.from(value).map(stableSerialize).sort().join(',')}]`;
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(',')}]`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    const entries = keys
      .filter((k) => obj[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableSerialize(obj[k])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export interface UseStagedFiltersReturn<T> {
  draftFilters: T;
  appliedFilters: T;
  setDraftFilters: React.Dispatch<React.SetStateAction<T>>;
  updateDraftFilter: <K extends keyof T>(key: K, value: T[K]) => void;
  applyFilters: (override?: T | ((prev: T) => T)) => T;
  resetFilters: (overrideInitial?: T) => T;
  hasUnappliedFilters: boolean;
  hasActiveFilters: boolean;
}

/**
 * Manages staged draft vs. applied filter state so filter UI controls
 * never trigger immediate API/Firestore reloads or expensive re-filtering
 * until the user explicitly clicks "Apply Filters" (or presses Enter).
 */
export function useStagedFilters<T>(initialFilters: T): UseStagedFiltersReturn<T> {
  const initialRef = React.useRef<T>(initialFilters);
  const [draftFilters, setDraftFilters] = React.useState<T>(initialFilters);
  const [appliedFilters, setAppliedFilters] = React.useState<T>(initialFilters);

  const updateDraftFilter = React.useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setDraftFilters((prev) => ({
      ...prev,
      [key]: value,
    }));
  }, []);

  const applyFilters = React.useCallback(
    (override?: T | ((prev: T) => T)): T => {
      if (override !== undefined) {
        const next =
          typeof override === 'function'
            ? (override as (prev: T) => T)(draftFilters)
            : override;
        setDraftFilters(next);
        setAppliedFilters(next);
        return next;
      }
      setAppliedFilters(draftFilters);
      return draftFilters;
    },
    [draftFilters]
  );

  const resetFilters = React.useCallback((overrideInitial?: T): T => {
    const target = overrideInitial !== undefined ? overrideInitial : initialRef.current;
    if (overrideInitial !== undefined) {
      initialRef.current = overrideInitial;
    }
    setDraftFilters(target);
    setAppliedFilters(target);
    return target;
  }, []);

  const draftSerialized = React.useMemo(() => stableSerialize(draftFilters), [draftFilters]);
  const appliedSerialized = React.useMemo(() => stableSerialize(appliedFilters), [appliedFilters]);
  const initialSerialized = React.useMemo(
    () => stableSerialize(initialRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appliedFilters, draftFilters]
  );

  const hasUnappliedFilters = draftSerialized !== appliedSerialized;
  const hasActiveFilters =
    appliedSerialized !== initialSerialized || draftSerialized !== initialSerialized;

  return {
    draftFilters,
    appliedFilters,
    setDraftFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  };
}
