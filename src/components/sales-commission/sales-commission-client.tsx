'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Download,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { useAuth } from '@/hooks/use-auth';
import { useToast } from '@/hooks/use-toast';
import { buildCommissionCsv } from '@/lib/sales-commission-helper';
import type { FinanceCommissionStatus, SalesCommissionResponse } from '@/lib/sales-commission-types';
import { CommissionKpiStrip } from '@/components/sales-commission/commission-kpi-strip';
import { CommissionSignupsTable } from '@/components/sales-commission/commission-signups-table';
import { cn } from '@/lib/utils';

interface CommissionFilterState {
  serviceStartMonths: string[];
  serviceStartStartDate: string;
  serviceStartEndDate: string;
  payoutMonths: string[];
  months: string[];
  startDate: string;
  endDate: string;
  accountManagers: string[];
  customer: string;
  eventTypes: string[];
  eligibilities: string[];
  smStatuses: string[];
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
  const searchParams = useSearchParams();

  const initialSmStatuses = useMemo(() => {
    const raw = (searchParams.get('smStatuses') || '').trim();
    return raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  }, [searchParams]);

  const currentMonth = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const initialFilters: CommissionFilterState = useMemo(
    () => ({
      serviceStartMonths: initialSmStatuses.length > 0 ? [] : [currentMonth],
      serviceStartStartDate: '',
      serviceStartEndDate: '',
      payoutMonths: [],
      months: [],
      startDate: '',
      endDate: '',
      accountManagers: [],
      customer: '',
      eventTypes: [],
      eligibilities: [],
      smStatuses: initialSmStatuses,
      discrepanciesOnly: false,
    }),
    [currentMonth, initialSmStatuses]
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
        if (filters.serviceStartMonths.length > 0) {
          params.set('serviceStartMonths', filters.serviceStartMonths.join(','));
        }
        if (filters.serviceStartMonths.includes('custom')) {
          if (filters.serviceStartStartDate) {
            params.set('serviceStartStartDate', filters.serviceStartStartDate);
          }
          if (filters.serviceStartEndDate) {
            params.set('serviceStartEndDate', filters.serviceStartEndDate);
          }
        }
        if (filters.payoutMonths.length > 0) {
          params.set('payoutMonths', filters.payoutMonths.join(','));
        }
        if (filters.months.length > 0) {
          params.set('months', filters.months.join(','));
        }
        if (filters.months.includes('custom')) {
          if (filters.startDate) params.set('startDate', filters.startDate);
          if (filters.endDate) params.set('endDate', filters.endDate);
        }
        if (filters.accountManagers.length > 0) {
          params.set('accountManagers', filters.accountManagers.join(','));
        }
        if (filters.customer.trim()) params.set('customer', filters.customer.trim());
        if (filters.eventTypes.length > 0) {
          params.set('eventTypes', filters.eventTypes.join(','));
        }
        if (filters.eligibilities.length > 0) {
          params.set('eligibilities', filters.eligibilities.join(','));
        }
        if (filters.smStatuses.length > 0) {
          params.set('smStatuses', filters.smStatuses.join(','));
        }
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

  const handleLockSignupAm = async (
    companyId: string,
    accountManager: string,
    smConfirm = false
  ) => {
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
        ...(smConfirm ? { smConfirm: true } : {}),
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
      title: smConfirm ? 'SM Confirmed & Attribution Locked' : 'Commission Owner Confirmed',
      description: `Locked commission attribution to ${accountManager}.`,
    });
    await fetchCommissionData(appliedFilters);
  };

  const canConfirmSm = useMemo(() => {
    if (!userProfile) return false;
    if (Boolean((userProfile as any).isSuperAdmin) || Boolean((userProfile as any).superAdmin)) {
      return true;
    }
    const allowed = new Set(['admin', 'superadmin', 'super user', 'sales manager']);
    const candidates = [
      userProfile.activeRole,
      userProfile.role,
      ...(Array.isArray(userProfile.assignedRoles) ? userProfile.assignedRoles : []),
    ];
    return candidates.some((r) =>
      allowed.has(String(r || '').trim().toLowerCase().replace(/[_-]+/g, ' '))
    );
  }, [userProfile]);

  const handleSmConfirm = async (
    companyIds: string[],
    commissionAttribution: 'am_signed' | 'head_office' = 'am_signed'
  ) => {
    if (!user || companyIds.length === 0) return;
    const token = await user.getIdToken();
    const res = await fetch('/api/sales-commission', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(userProfile?.activeRole ? { 'X-Active-Role': String(userProfile.activeRole) } : {}),
      },
      body: JSON.stringify({
        companyIds,
        smConfirm: true,
        commissionAttribution,
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      toast({
        variant: 'destructive',
        title: 'SM Confirmation Failed',
        description: json?.error || 'Could not update Sales Manager confirmation.',
      });
      return;
    }

    toast({
      title: commissionAttribution === 'head_office' ? 'Marked Head Office' : 'SM Confirmed',
      description: `Updated ${json.count || companyIds.length} ${(json.count || companyIds.length) === 1 ? 'account' : 'accounts'}.`,
    });
    await fetchCommissionData(appliedFilters);
  };

  const handleRequestSmReview = async (
    companyIds: string[],
    salesManagerUid?: string,
    note?: string
  ) => {
    if (!user || companyIds.length === 0) return;
    const token = await user.getIdToken();
    const res = await fetch('/api/sales-commission/request-sm-review', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(userProfile?.activeRole ? { 'X-Active-Role': String(userProfile.activeRole) } : {}),
      },
      body: JSON.stringify({
        companyIds,
        ...(salesManagerUid && salesManagerUid !== 'all' ? { salesManagerUid } : {}),
        ...(note?.trim() ? { note: note.trim() } : {}),
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      toast({
        variant: 'destructive',
        title: 'Send to SM Failed',
        description: json?.error || 'Could not send review request to Sales Manager.',
      });
      return;
    }

    toast({
      title: 'Sent to Sales Manager',
      description: `Notified ${json.targetName || 'Sales Manager'} for ${json.count || companyIds.length} ${(json.count || companyIds.length) === 1 ? 'account' : 'accounts'}${json.emailSent ? ' (bell + email)' : ' (in-app notification)'}.`,
    });
    await fetchCommissionData(appliedFilters);
  };

  const canConfirmFinance = useMemo(() => {
    if (!userProfile) return false;
    if (Boolean((userProfile as any).isSuperAdmin) || Boolean((userProfile as any).superAdmin)) {
      return true;
    }
    const allowed = new Set(['admin', 'superadmin', 'super user', 'finance manager', 'finanace manager']);
    const candidates = [
      userProfile.activeRole,
      userProfile.role,
      ...(Array.isArray(userProfile.assignedRoles) ? userProfile.assignedRoles : []),
    ];
    return candidates.some((r) =>
      allowed.has(String(r || '').trim().toLowerCase().replace(/[_-]+/g, ' '))
    );
  }, [userProfile]);

  const handleFinanceConfirm = async (
    companyIds: string[],
    financeCommissionStatus: FinanceCommissionStatus,
    financeCommissionNotes?: string
  ) => {
    if (!user || companyIds.length === 0) return;
    const token = await user.getIdToken();
    const res = await fetch('/api/sales-commission', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(userProfile?.activeRole ? { 'X-Active-Role': String(userProfile.activeRole) } : {}),
      },
      body: JSON.stringify({
        companyIds,
        financeCommissionStatus,
        ...(financeCommissionNotes !== undefined ? { financeCommissionNotes } : {}),
      }),
    });

    const json = await res.json();
    if (!res.ok) {
      toast({
        variant: 'destructive',
        title: 'Finance Confirmation Failed',
        description: json?.error || 'Could not update finance commission status.',
      });
      return;
    }

    const label =
      financeCommissionStatus === 'approved'
        ? 'Finance Approved'
        : financeCommissionStatus === 'on_hold'
          ? 'Placed On Hold'
          : financeCommissionStatus === 'ineligible'
            ? 'Marked Ineligible'
            : 'Reset to Pending';
    toast({
      title: label,
      description: `Updated ${json.count || companyIds.length} ${(json.count || companyIds.length) === 1 ? 'company' : 'companies'}.`,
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
    const suffix =
      appliedFilters.serviceStartMonths.length === 0
        ? 'all-periods'
        : appliedFilters.serviceStartMonths.join('_');
    link.setAttribute('download', `sales_commission_${suffix}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const serviceStartMonthOptions = useMemo(() => {
    const raw = new Set<string>(data?.filterOptions.serviceStartMonths || []);
    raw.add(currentMonth);
    const sorted = Array.from(raw).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'custom', label: 'Custom Date Range' },
      ...sorted.map((m) => ({ value: m, label: `${formatMonthLabel(m)} (${m})` })),
    ];
  }, [data?.filterOptions.serviceStartMonths, currentMonth]);

  const signupMonthOptions = useMemo(() => {
    const raw = new Set<string>(data?.filterOptions.months || []);
    raw.add(currentMonth);
    const sorted = Array.from(raw).sort((a, b) => b.localeCompare(a));
    return [
      { value: 'custom', label: 'Custom Date Range' },
      ...sorted.map((m) => ({ value: m, label: `${formatMonthLabel(m)} (${m})` })),
    ];
  }, [data?.filterOptions.months, currentMonth]);

  const payoutMonthOptions = useMemo(() => {
    const raw = new Set<string>(data?.filterOptions.payoutMonths || []);
    raw.add(currentMonth);
    return Array.from(raw)
      .sort((a, b) => b.localeCompare(a))
      .map((m) => ({ value: m, label: `${formatMonthLabel(m)} (${m})` }));
  }, [data?.filterOptions.payoutMonths, currentMonth]);

  const amOptions = useMemo(() => {
    const list = data?.filterOptions.accountManagers || [];
    return list.map((am) => ({ value: am, label: am }));
  }, [data?.filterOptions.accountManagers]);

  const summary = data?.summary || {
    totalCustomers: 0,
    eligibleCount: 0,
    qualified3mCount: 0,
    building1to2mCount: 0,
    startMonthCount: 0,
    nextMonthCarryoverCount: 0,
    delayedInvoiceCount: 0,
    notEligibleCount: 0,
    totalResells: 0,
    totalMrr: 0,
    eligibleMrr: 0,
    qualified3mMrr: 0,
    totalServices: 0,
    discrepancyCount: 0,
    smConfirmedCount: 0,
    notSmConfirmedCount: 0,
    smReviewRequestedCount: 0,
    financeApprovedCount: 0,
    financeApprovedMrr: 0,
    financePendingCount: 0,
    financeOnHoldCount: 0,
    financeIneligibleCount: 0,
    byAccountManager: [],
  };

  const clearAllFilters = () =>
    resetFilters({
      ...initialFilters,
      serviceStartMonths: [],
      smStatuses: [],
    });

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <PageHeader
        title="Sales Commission Signups"
        description="Filter by service start month, verify invoice generation in the start or following month, and audit account manager commissions."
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
              <CalendarCheck2 className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Service Start Period</span>
            </label>
            <MultiSelectCombobox
              options={serviceStartMonthOptions}
              selected={draftFilters.serviceStartMonths}
              onSelectedChange={(vals) => updateDraftFilter('serviceStartMonths', vals)}
              placeholder="All Service Start Months"
              searchPlaceholder="Search service start month..."
              sortAlphabetically={false}
              showBulkActions
              maxVisibleChips={2}
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Signup Period</span>
            </label>
            <MultiSelectCombobox
              options={signupMonthOptions}
              selected={draftFilters.months}
              onSelectedChange={(vals) => updateDraftFilter('months', vals)}
              placeholder="All Signup Months"
              searchPlaceholder="Search signup month..."
              sortAlphabetically={false}
              showBulkActions
              maxVisibleChips={2}
            />
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <UserCheck className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Account Managers</span>
            </label>
            <MultiSelectCombobox
              options={amOptions}
              selected={draftFilters.accountManagers}
              onSelectedChange={(vals) => updateDraftFilter('accountManagers', vals)}
              placeholder="All Account Managers"
              searchPlaceholder="Search account manager..."
              sortAlphabetically
              showBulkActions
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Signup Type</span>
            </label>
            <MultiSelectCombobox
              options={[
                { value: 'new_signup', label: 'New Signups' },
                { value: 'resell', label: 'Resells' },
              ]}
              selected={draftFilters.eventTypes}
              onSelectedChange={(vals) => updateDraftFilter('eventTypes', vals)}
              placeholder="All Types"
              searchPlaceholder="Filter type..."
              sortAlphabetically={false}
              showBulkActions
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#095c7b]" />
              <span>Payout Eligibility</span>
            </label>
            <MultiSelectCombobox
              options={[
                { value: 'qualified_3m', label: '3+ Months Invoiced (Qualified)' },
                { value: 'building_1_2m', label: '1–2 Months Invoiced (In Window)' },
                { value: 'start_month', label: '1st Inv in Start Month (M0)' },
                { value: 'next_month', label: '1st Inv in Next Month (M1)' },
                { value: 'delayed_invoice', label: 'Delayed 1st Inv (+2+ Mo)' },
                { value: 'not_invoiced', label: 'Uninvoiced (0 Invoices)' },
              ]}
              selected={draftFilters.eligibilities}
              onSelectedChange={(vals) => updateDraftFilter('eligibilities', vals)}
              placeholder="All Eligibility"
              searchPlaceholder="Filter eligibility..."
              sortAlphabetically={false}
              showBulkActions
            />
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-end justify-between gap-3.5">
          <div className="flex flex-wrap items-end gap-3.5 flex-1">
            <div className="w-full sm:w-56 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#095c7b]" />
                <span>SM Confirmation</span>
              </label>
              <MultiSelectCombobox
                options={[
                  { value: 'confirmed', label: 'SM Confirmed' },
                  { value: 'not_confirmed', label: 'Not SM Confirmed' },
                  { value: 'review_requested', label: 'Sent to SM for Review' },
                ]}
                selected={draftFilters.smStatuses}
                onSelectedChange={(vals) => updateDraftFilter('smStatuses', vals)}
                placeholder="All SM Statuses"
                searchPlaceholder="Filter SM status..."
                sortAlphabetically={false}
                showBulkActions
              />
            </div>

            <div className="w-full sm:w-64 space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <CalendarCheck2 className="h-3.5 w-3.5 text-[#095c7b]" />
                <span>First Invoice / Payout Month</span>
              </label>
              <MultiSelectCombobox
                options={payoutMonthOptions}
                selected={draftFilters.payoutMonths}
                onSelectedChange={(vals) => updateDraftFilter('payoutMonths', vals)}
                placeholder="All Payout Months"
                searchPlaceholder="Search payout month..."
                sortAlphabetically={false}
                showBulkActions
                maxVisibleChips={2}
              />
            </div>

            <div className="w-full sm:w-64 space-y-1.5">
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

            {draftFilters.serviceStartMonths.includes('custom') && (
              <div className="flex items-end gap-2.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <CalendarCheck2 className="h-3.5 w-3.5 text-[#095c7b]" />
                    <span>Service Start From</span>
                  </label>
                  <Input
                    type="date"
                    value={draftFilters.serviceStartStartDate}
                    onChange={(e) => updateDraftFilter('serviceStartStartDate', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                    className="h-9 bg-white tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <CalendarCheck2 className="h-3.5 w-3.5 text-[#095c7b]" />
                    <span>Service Start To</span>
                  </label>
                  <Input
                    type="date"
                    value={draftFilters.serviceStartEndDate}
                    onChange={(e) => updateDraftFilter('serviceStartEndDate', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                    className="h-9 bg-white tabular-nums"
                  />
                </div>
              </div>
            )}

            {draftFilters.months.includes('custom') && (
              <div className="flex items-end gap-2.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                    <span>Signup From</span>
                  </label>
                  <Input
                    type="date"
                    value={draftFilters.startDate}
                    onChange={(e) => updateDraftFilter('startDate', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                    className="h-9 bg-white tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
                    <span>Signup To</span>
                  </label>
                  <Input
                    type="date"
                    value={draftFilters.endDate}
                    onChange={(e) => updateDraftFilter('endDate', e.target.value)}
                    onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                    className="h-9 bg-white tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          <ApplyFiltersButton
            onApply={() => applyFilters()}
            hasUnappliedFilters={hasUnappliedFilters}
            hasActiveFilters={hasActiveFilters}
            isLoading={isLoading}
            onReset={clearAllFilters}
          />
        </div>
      </div>

      {/* Account Manager Rollup Strip */}
      {summary.byAccountManager.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3 shadow-sm">
          <div className="text-xs font-semibold text-slate-600 mb-2">
            Commission-Eligible Rollup by Account Manager
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.byAccountManager.map((am) => {
              const isSelected = appliedFilters.accountManagers.includes(am.accountManager);
              return (
                <button
                  key={am.accountManager}
                  type="button"
                  onClick={() =>
                    applyFilters((prev) => {
                      const exists = prev.accountManagers.includes(am.accountManager);
                      return {
                        ...prev,
                        accountManagers: exists
                          ? prev.accountManagers.filter((x) => x !== am.accountManager)
                          : [...prev.accountManagers, am.accountManager],
                      };
                    })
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
                    {am.eligibleCount}/{am.customerCount} eligible
                  </span>
                  <span className={cn('font-bold tabular-nums', isSelected ? 'text-white' : 'text-[#095c7b]')}>
                    {currencyFmt.format(am.eligibleMrr)}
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
        salesManagerOptions={data?.filterOptions.salesManagers || []}
        isLoading={isLoading}
        canConfirmFinance={canConfirmFinance}
        canConfirmSm={canConfirmSm}
        onLockSignupAm={handleLockSignupAm}
        onSmConfirm={handleSmConfirm}
        onRequestSmReview={handleRequestSmReview}
        onFinanceConfirm={handleFinanceConfirm}
        onResetFilters={clearAllFilters}
      />
    </div>
  );
}
