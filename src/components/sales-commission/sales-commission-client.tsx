'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Download, RefreshCw, Search, UserCheck } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { buildCommissionCsv } from '@/lib/sales-commission-helper';
import type { SalesCommissionResponse } from '@/lib/sales-commission-types';
import { CommissionKpiStrip } from '@/components/sales-commission/commission-kpi-strip';
import { CommissionSignupsTable } from '@/components/sales-commission/commission-signups-table';
import { cn } from '@/lib/utils';

interface CommissionFilterState {
  month: string;
  accountManager: string;
  customer: string;
  discrepanciesOnly: boolean;
}

const currencyFmt = new Intl.NumberFormat('en-AU', {
  style: 'currency',
  currency: 'AUD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 1, 1);
  return d.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' });
}

export function SalesCommissionClient() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const currentMonth = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const initialFilters: CommissionFilterState = useMemo(
    () => ({
      month: currentMonth,
      accountManager: 'all',
      customer: '',
      discrepanciesOnly: false,
    }),
    [currentMonth]
  );

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters,
  } = useStagedFilters<CommissionFilterState>(initialFilters);

  const [data, setData] = useState<SalesCommissionResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchCommissionData = useCallback(
    async (filters: CommissionFilterState) => {
      if (!user) return;
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const token = await user.getIdToken();
        const params = new URLSearchParams();
        if (filters.month && filters.month !== 'all') params.set('month', filters.month);
        if (filters.accountManager && filters.accountManager !== 'all') {
          params.set('accountManager', filters.accountManager);
        }
        if (filters.customer.trim()) params.set('customer', filters.customer.trim());
        if (filters.discrepanciesOnly) params.set('discrepanciesOnly', 'true');

        const res = await fetch(`/api/sales-commission?${params.toString()}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            ...(userProfile?.activeRole ? { 'X-Active-Role': String(userProfile.activeRole) } : {}),
          },
        });

        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || 'Failed to load sales commission signups.');
        }
        setData(json as SalesCommissionResponse);
      } catch (err: any) {
        const msg = err?.message || 'Unable to load sales commission data.';
        setErrorMsg(msg);
        toast({
          variant: 'destructive',
          title: 'Load Failed',
          description: msg,
        });
      } finally {
        setIsLoading(false);
      }
    },
    [user, userProfile?.activeRole, toast]
  );

  useEffect(() => {
    fetchCommissionData(appliedFilters);
  }, [appliedFilters, fetchCommissionData]);

  const handleLockSignupAm = async (companyId: string, accountManager: string) => {
    if (!user) return;
    const token = await user.getIdToken();
    const res = await fetch('/api/sales-commission', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(userProfile?.activeRole ? { 'X-Active-Role': String(userProfile.activeRole) } : {}),
      },
      body: JSON.stringify({
        companyId,
        signedUpAccountManager: accountManager,
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: json?.error || 'Could not update signup account manager.',
      });
      return;
    }

    toast({
      title: 'Signup AM Confirmed',
      description: `Locked signup account manager to ${accountManager}.`,
    });
    await fetchCommissionData(appliedFilters);
  };

  const handleExportCsv = () => {
    if (!data || data.records.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No Data',
        description: 'No records to export for the current filters.',
      });
      return;
    }
    const csv = buildCommissionCsv(data.records);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = appliedFilters.month === 'all' ? 'all-months' : appliedFilters.month;
    link.setAttribute('download', `sales_commission_signups_${suffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const monthOptions = useMemo(() => {
    const raw = new Set<string>(data?.filterOptions.months || []);
    raw.add(currentMonth);
    const sorted = Array.from(raw).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'all', label: 'All Months' },
      ...sorted.map((m) => ({ value: m, label: `${formatMonthLabel(m)} (${m})` })),
    ];
  }, [data?.filterOptions.months, currentMonth]);

  const amOptions = useMemo(() => {
    const list = data?.filterOptions.accountManagers || [];
    return [
      { value: 'all', label: 'All Account Managers' },
      ...list.map((am) => ({ value: am, label: am })),
    ];
  }, [data?.filterOptions.accountManagers]);

  const summary = data?.summary || {
    totalCustomers: 0,
    totalResells: 0,
    totalMrr: 0,
    totalServices: 0,
    discrepancyCount: 0,
    byAccountManager: [],
  };

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <PageHeader
        title="Sales Commission Signups"
        description="Company-level signup attribution, signed services, and MRR for sales commission verification."
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fetchCommissionData(appliedFilters)}
              disabled={isLoading}
              className="bg-white hover:bg-slate-50 text-slate-700 border-slate-300"
            >
              <RefreshCw className={cn('h-3.5 w-3.5 mr-1.5', isLoading && 'animate-spin')} />
              Refresh
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleExportCsv}
              disabled={isLoading || !data || data.records.length === 0}
              className="bg-[#095c7b] hover:bg-[#07475f] text-white"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              Export CSV ({data?.records.length ?? 0})
            </Button>
          </div>
        }
      />

      <CommissionKpiStrip
        summary={summary}
        discrepanciesOnly={appliedFilters.discrepanciesOnly}
        onToggleDiscrepancies={() =>
          applyFilters((prev) => ({
            ...prev,
            discrepanciesOnly: !prev.discrepanciesOnly,
          }))
        }
        isLoading={isLoading}
      />

      {/* Staged Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
          <div className="md:col-span-3 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Signup Month</span>
            </label>
            <SearchableSelect
              value={draftFilters.month}
              onValueChange={(val) => updateDraftFilter('month', val || 'all')}
              options={monthOptions}
              placeholder="Select month..."
              searchPlaceholder="Search month..."
            />
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <UserCheck className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Account Manager</span>
            </label>
            <SearchableSelect
              value={draftFilters.accountManager}
              onValueChange={(val) => updateDraftFilter('accountManager', val || 'all')}
              options={amOptions}
              placeholder="All Account Managers"
              searchPlaceholder="Search account manager..."
            />
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Search className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Customer Name or Entity ID</span>
            </label>
            <Input
              value={draftFilters.customer}
              onChange={(e) => updateDraftFilter('customer', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              placeholder="Search company name or ID..."
              className="h-9 bg-white"
            />
          </div>

          <div className="md:col-span-2 flex items-center justify-end">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={isLoading}
              onReset={() => resetFilters({ ...initialFilters, month: 'all' })}
              className="w-full justify-end"
            />
          </div>
        </div>
      </div>

      {/* Account Manager Rollup Strip */}
      {summary.byAccountManager.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 shadow-sm">
          <div className="text-xs font-semibold text-slate-600 mb-2">
            Commission Rollup by Signup Account Manager
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.byAccountManager.map((am) => {
              const isSelected = appliedFilters.accountManager === am.accountManager;
              return (
                <button
                  key={am.accountManager}
                  type="button"
                  onClick={() =>
                    applyFilters((prev) => ({
                      ...prev,
                      accountManager: isSelected ? 'all' : am.accountManager,
                    }))
                  }
                  className={cn(
                    'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors',
                    isSelected
                      ? 'bg-[#095c7b] text-white border-[#095c7b]'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-[#095c7b]/40'
                  )}
                >
                  <span className="font-semibold">{am.accountManager}</span>
                  <span className={cn('tabular-nums', isSelected ? 'text-white/90' : 'text-slate-500')}>
                    {am.customerCount} {am.customerCount === 1 ? 'signup' : 'signups'}
                  </span>
                  <span className={cn('font-bold tabular-nums', isSelected ? 'text-white' : 'text-[#095c7b]')}>
                    {currencyFmt.format(am.totalMrr)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-white rounded-xl border border-red-200 p-4 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <CommissionSignupsTable
        records={data?.records || []}
        accountManagerOptions={data?.filterOptions.accountManagers || []}
        isLoading={isLoading}
        onLockSignupAm={handleLockSignupAm}
        onResetFilters={() => resetFilters({ ...initialFilters, month: 'all' })}
      />
    </div>
  );
}
