'use client';

import * as React from 'react';
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select';
import { getAllFranchisees } from '@/services/firebase';
import type { Franchisee } from '@/lib/types';

export interface FranchiseeSelectProps {
  value?: string;
  onValueChange: (value: string) => void;
  /**
   * Optional custom list of franchisees.
   * Can be Franchisee objects, Option objects ({ value, label }), or strings.
   * If not provided, it fetches all active franchisees automatically.
   */
  franchisees?: Franchisee[] | { value: string; label: string; sublabel?: string }[] | string[];
  placeholder?: string;
  searchPlaceholder?: string;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  disabled?: boolean;
  clearable?: boolean;
  /** Whether to include an "All Franchisees" option at the top (useful in filter regions) */
  includeAllOption?: boolean;
  allOptionLabel?: string;
  allOptionValue?: string;
  /** Whether to include an "Unassigned / None" option */
  includeUnassignedOption?: boolean;
  unassignedOptionLabel?: string;
  unassignedOptionValue?: string;
  /** Whether to use name as the value instead of internalId (default is false, which prefers internalId) */
  useNameToValue?: boolean;
  id?: string;
  name?: string;
}

export function FranchiseeSelect({
  value,
  onValueChange,
  franchisees: customFranchisees,
  placeholder = 'Select Franchisee...',
  searchPlaceholder = 'Search franchisee name or ID...',
  className,
  triggerClassName,
  contentClassName,
  disabled = false,
  clearable = false,
  includeAllOption = false,
  allOptionLabel = 'All Franchisees',
  allOptionValue = 'ALL',
  includeUnassignedOption = false,
  unassignedOptionLabel = 'Unassigned / None',
  unassignedOptionValue = 'UNASSIGNED',
  useNameToValue = false,
  id,
  name,
}: FranchiseeSelectProps) {
  const [loadedFranchisees, setLoadedFranchisees] = React.useState<Franchisee[]>([]);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!customFranchisees) {
      let isMounted = true;
      setLoading(true);
      getAllFranchisees()
        .then((list) => {
          if (isMounted) {
            setLoadedFranchisees(list || []);
          }
        })
        .catch((err) => {
          console.error('Failed to load franchisees in FranchiseeSelect:', err);
        })
        .finally(() => {
          if (isMounted) setLoading(false);
        });
      return () => {
        isMounted = false;
      };
    }
  }, [customFranchisees]);

  const options: SearchableSelectOption[] = React.useMemo(() => {
    const list: SearchableSelectOption[] = [];

    if (includeAllOption) {
      list.push({
        value: allOptionValue,
        label: allOptionLabel,
      });
    }

    if (includeUnassignedOption) {
      list.push({
        value: unassignedOptionValue,
        label: unassignedOptionLabel,
      });
    }

    const source = customFranchisees || loadedFranchisees;

    const rawOptions: SearchableSelectOption[] = [];

    source.forEach((item: any) => {
      if (!item) return;

      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) {
          rawOptions.push({
            value: trimmed,
            label: trimmed,
          });
        }
      } else if ('name' in item || 'internalId' in item) {
        // Franchisee object
        const f = item as Franchisee;
        const name = (f.name || f.internalId || 'Unknown').trim();
        const id = String(f.internalId || (f as any).id || name).trim();
        const val = useNameToValue ? name : id;

        rawOptions.push({
          value: val,
          label: name,
          sublabel: f.internalId && f.name !== f.internalId ? f.internalId : undefined,
        });
      } else if ('value' in item && 'label' in item) {
        // Option object
        rawOptions.push({
          value: String(item.value),
          label: String(item.label),
          sublabel: item.sublabel,
        });
      }
    });

    // Deduplicate by value
    const seenValues = new Set<string>();
    const deduplicated = rawOptions.filter((opt) => {
      if (seenValues.has(opt.value)) return false;
      seenValues.add(opt.value);
      return true;
    });

    // Sort alphabetically by label A to Z
    deduplicated.sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true })
    );

    return [...list, ...deduplicated];
  }, [
    customFranchisees,
    loadedFranchisees,
    includeAllOption,
    allOptionLabel,
    allOptionValue,
    includeUnassignedOption,
    unassignedOptionLabel,
    unassignedOptionValue,
    useNameToValue,
  ]);

  return (
    <SearchableSelect
      id={id}
      name={name}
      value={value}
      onValueChange={onValueChange}
      options={options}
      placeholder={loading ? 'Loading franchisees...' : placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyMessage="No franchisees found matching search"
      className={className}
      triggerClassName={triggerClassName}
      contentClassName={contentClassName}
      disabled={disabled || loading}
      clearable={clearable}
      sortAlphabetically={false} // Already sorted alphabetically with pinned headers
    />
  );
}

