'use client';

import React from 'react';
import {
  Calendar,
  Building2,
  MapPin,
  CheckCircle2,
  Clock,
  Filter,
  RotateCcw,
  Sparkles,
  Layers,
  Search,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select';
import { FranchiseeSelect } from '@/components/ui/franchisee-select';
import { AUSTRALIAN_STATES, formatBillingMonth } from './commission-utils';

export interface CommissionFiltersProps {
  // Periods
  availableMonths: string[];
  selectedMonth: string;
  stagedMonth?: string;
  onSelectMonth: (month: string) => void;
  onStagedMonthChange?: (month: string) => void;

  // Franchisee
  isFranchiseeView: boolean;
  franchiseeName: string;
  franchiseeId: string;
  selectedFranchisee: string;
  stagedFranchisee?: string;
  onSelectFranchisee: (franchiseeId: string) => void;
  onStagedFranchiseeChange?: (franchiseeId: string) => void;

  // State
  selectedState: string;
  stagedState?: string;
  onSelectState: (state: string) => void;
  onStagedStateChange?: (state: string) => void;

  // Status
  selectedStatus: 'all' | 'paid' | 'awaiting' | 'overdue';
  stagedStatus?: 'all' | 'paid' | 'awaiting' | 'overdue';
  onSelectStatus: (status: 'all' | 'paid' | 'awaiting' | 'overdue') => void;
  onStagedStatusChange?: (status: 'all' | 'paid' | 'awaiting' | 'overdue') => void;

  // GST Mode
  gstMode: 'ex' | 'inc';
  onToggleGstMode: (mode: 'ex' | 'inc') => void;

  // Search
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;

  // Actions
  onQuickPeriodSelect?: (month: string) => void;
  onApplyFilters?: () => void;
  onResetFilters: () => void;
  hasUnappliedFilters?: boolean;
  isApplying?: boolean;
  activeFilterCount: number;
}

export function CommissionFilters({
  availableMonths,
  selectedMonth,
  stagedMonth,
  onSelectMonth,
  onStagedMonthChange,
  isFranchiseeView,
  franchiseeName,
  franchiseeId,
  selectedFranchisee,
  stagedFranchisee,
  onSelectFranchisee,
  onStagedFranchiseeChange,
  selectedState,
  stagedState,
  onSelectState,
  onStagedStateChange,
  selectedStatus,
  stagedStatus,
  onSelectStatus,
  onStagedStatusChange,
  gstMode,
  onToggleGstMode,
  searchQuery,
  onSearchQueryChange,
  onQuickPeriodSelect,
  onApplyFilters,
  onResetFilters,
  hasUnappliedFilters = false,
  isApplying = false,
  activeFilterCount,
}: CommissionFiltersProps) {
  const currentStagedMonth = stagedMonth ?? selectedMonth;
  const currentStagedFranchisee = stagedFranchisee ?? selectedFranchisee;
  const currentStagedState = stagedState ?? selectedState;
  const currentStagedStatus = stagedStatus ?? selectedStatus;

  const handleMonthChange = (m: string) => {
    if (onStagedMonthChange) {
      onStagedMonthChange(m);
    } else {
      onSelectMonth(m);
    }
  };

  const handleFranchiseeChange = (f: string) => {
    if (onStagedFranchiseeChange) {
      onStagedFranchiseeChange(f);
    } else {
      onSelectFranchisee(f);
    }
  };

  const handleStateChange = (s: string) => {
    if (onStagedStateChange) {
      onStagedStateChange(s);
    } else {
      onSelectState(s);
    }
  };

  const handleStatusChange = (st: 'all' | 'paid' | 'awaiting' | 'overdue') => {
    if (onStagedStatusChange) {
      onStagedStatusChange(st);
    } else {
      onSelectStatus(st);
    }
  };

  const handleQuickPeriod = (m: string) => {
    if (onQuickPeriodSelect) {
      onQuickPeriodSelect(m);
    } else {
      handleMonthChange(m);
      if (onApplyFilters) onApplyFilters();
    }
  };

  const sortedMonths = React.useMemo(() => {
    return [...availableMonths].sort((a, b) => b.localeCompare(a));
  }, [availableMonths]);

  const latestMonth = sortedMonths[0] || '';
  const priorMonth = sortedMonths[1] || '';

  // Month options for SearchableSelect: strictly ordered descending with latest month on top
  const monthOptions: SearchableSelectOption[] = React.useMemo(() => {
    const list: SearchableSelectOption[] = [
      {
        value: 'all',
        label: 'All Billing Months (Cumulative)',
        sublabel: 'Full historical ledger',
      },
    ];
    sortedMonths.forEach((m) => {
      list.push({
        value: m,
        label: `${formatBillingMonth(m)} (${m})`,
        sublabel: m === latestMonth ? 'Latest billing run' : undefined,
      });
    });
    return list;
  }, [sortedMonths, latestMonth]);

  // State options
  const stateOptions: SearchableSelectOption[] = React.useMemo(() => {
    return AUSTRALIAN_STATES.map((s) => ({
      value: s.code,
      label: s.name,
    }));
  }, []);

  // Status options
  const statusOptions: SearchableSelectOption[] = [
    { value: 'all', label: 'All Settlement Statuses', sublabel: 'Paid and pending customer payment' },
    { value: 'paid', label: 'Cleared & Paid (Remitted)', sublabel: 'Disbursed to franchisee account' },
    { value: 'awaiting', label: 'Awaiting Customer Payment', sublabel: 'Invoiced, pending collection' },
    { value: 'overdue', label: 'Overdue / Aging (>30 Days)', sublabel: 'High priority customer follow-up' },
  ];

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
      {/* Header Row: Presets & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5 mr-1">
            <Filter className="h-3.5 w-3.5 text-[#095c7b]" />
            Quick Periods:
          </span>

          <button
            type="button"
            onClick={() => handleQuickPeriod(latestMonth || 'latest')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              currentStagedMonth === latestMonth
                ? 'bg-[#095c7b] text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
            }`}
          >
            Latest Month ({formatBillingMonth(latestMonth)})
          </button>

          {priorMonth && (
            <button
              type="button"
              onClick={() => handleQuickPeriod(priorMonth)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                currentStagedMonth === priorMonth
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              Prior Month ({formatBillingMonth(priorMonth)})
            </button>
          )}

          <button
            type="button"
            onClick={() => handleQuickPeriod('all')}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              currentStagedMonth === 'all'
                ? 'bg-[#095c7b] text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
            }`}
          >
            All Historical (Cumulative)
          </button>
        </div>

        {/* GST View Toggle, Apply Filter & Active Filter Reset */}
        <div className="flex items-center gap-2.5 self-end lg:self-center flex-wrap">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            <span className="text-[11px] font-bold text-slate-600 px-2 uppercase tracking-wider">
              GST:
            </span>
            <button
              type="button"
              onClick={() => onToggleGstMode('ex')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                gstMode === 'ex'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Ex GST
            </button>
            <button
              type="button"
              onClick={() => onToggleGstMode('inc')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                gstMode === 'inc'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Inc GST (Remittance)
            </button>
          </div>

          {/* Primary Apply Filter Button */}
          {onApplyFilters && (
            <Button
              type="button"
              onClick={onApplyFilters}
              disabled={isApplying}
              className={`h-8 text-xs font-semibold gap-1.5 px-4 rounded-xl shadow-xs cursor-pointer transition-all duration-200 ${
                hasUnappliedFilters
                  ? 'bg-amber-600 hover:bg-amber-700 text-white ring-2 ring-amber-300 shadow-md scale-[1.02]'
                  : 'bg-[#095c7b] hover:bg-[#074760] text-white'
              }`}
            >
              {isApplying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Filter className="h-3.5 w-3.5" />
              )}
              <span>{isApplying ? 'Reloading...' : hasUnappliedFilters ? 'Apply Filters (Pending)' : 'Apply Filters'}</span>
            </Button>
          )}

          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onResetFilters}
              disabled={isApplying}
              className="h-8 text-xs font-semibold text-slate-600 hover:text-rose-600 hover:bg-rose-50 gap-1 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Filters
              <Badge variant="secondary" className="ml-1 px-1.5 py-0 text-[10px] bg-slate-200">
                {activeFilterCount}
              </Badge>
            </Button>
          )}
        </div>
      </div>

      {/* Main Filter Form Controls Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Filter 1: Billing Month */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
            Billing Period
          </label>
          <SearchableSelect
            value={currentStagedMonth}
            onValueChange={handleMonthChange}
            options={monthOptions}
            placeholder="Select Month..."
            searchPlaceholder="Search month or year..."
            triggerClassName="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white"
            sortAlphabetically={false}
          />
        </div>

        {/* Filter 2: Franchise Territory */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <Building2 className="h-3.5 w-3.5 text-[#095c7b]" />
            Franchise Territory
          </label>
          {isFranchiseeView ? (
            <div className="h-9 px-3 text-xs bg-slate-100 border border-slate-200 rounded-md flex items-center justify-between text-slate-800 font-semibold">
              <span className="truncate">{franchiseeName}</span>
              <span className="text-[10px] font-mono text-slate-500 shrink-0 ml-2">
                ID: {franchiseeId || 'Scoped'}
              </span>
            </div>
          ) : (
            <FranchiseeSelect
              value={currentStagedFranchisee}
              onValueChange={handleFranchiseeChange}
              includeAllOption={true}
              allOptionLabel="All Franchisees (National Network)"
              allOptionValue="all"
              triggerClassName="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white"
            />
          )}
        </div>

        {/* Filter 3: Australian State / Territory */}
        {!isFranchiseeView ? (
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-[#095c7b]" />
              State / Region
            </label>
            <SearchableSelect
              value={currentStagedState}
              onValueChange={handleStateChange}
              options={stateOptions}
              placeholder="All States..."
              searchPlaceholder="Search state (NSW, VIC, QLD...)"
              triggerClassName="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white"
            />
          </div>
        ) : (
          /* For Franchisee View: Instant Customer Search in the top deck */
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-[#095c7b]" />
              Customer / Invoice Search
            </label>
            <div className="relative">
              <Input
                placeholder="Search account name, Inv #..."
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onApplyFilters && onApplyFilters()}
                className="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white pl-8"
              />
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-3 pointer-events-none" />
            </div>
          </div>
        )}

        {/* Filter 4: Settlement Status */}
        <div className="space-y-1">
          <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#095c7b]" />
            Settlement Status
          </label>
          <SearchableSelect
            value={currentStagedStatus}
            onValueChange={(val) => handleStatusChange(val as any)}
            options={statusOptions}
            placeholder="All Statuses..."
            searchPlaceholder="Search status..."
            triggerClassName="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white"
            sortAlphabetically={false}
          />
        </div>
      </div>

      {/* Visual notification when filter inputs have unsaved/unapplied changes */}
      {hasUnappliedFilters && (
        <div className="flex items-center justify-between px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 animate-in fade-in slide-in-from-top-1 duration-200">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
            <span className="font-medium">
              Filter criteria modified. Click <strong className="font-semibold text-amber-900">&quot;Apply Filters&quot;</strong> to reload the commission dashboard.
            </span>
          </div>
          {onApplyFilters && (
            <Button
              type="button"
              size="sm"
              onClick={onApplyFilters}
              disabled={isApplying}
              className="h-7 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-semibold flex items-center gap-1.5 px-3 rounded-lg shadow-xs cursor-pointer"
            >
              {isApplying ? <Loader2 className="h-3 w-3 animate-spin" /> : <Filter className="h-3 w-3" />}
              Apply Filters
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
