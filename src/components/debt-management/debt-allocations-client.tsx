'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import {
  DebtAccount,
  DebtAllocationLogEntry,
  DebtAssignedUser,
  DebtDistributionStrategy,
  formatCurrencyRounded,
} from '@/lib/debt-management-types';
import { CollectorWorkloadSummary } from '@/lib/debt-management/allocation-engine';
import { CollectorTargetsDialog } from './collector-targets-dialog';
import { BulkTransferDialog } from './bulk-transfer-dialog';
import { useToast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  FileText,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Shuffle,
  Sliders,
  Users,
  UserMinus,
} from 'lucide-react';

interface AllocationsFilterState {
  search: string;
  collectorUid: string;
  agingBucket: string;
  debtStatus: string;
  coverOnly: string;
}

const INITIAL_FILTERS: AllocationsFilterState = {
  search: '',
  collectorUid: 'all',
  agingBucket: 'all',
  debtStatus: 'all',
  coverOnly: 'all',
};

export function DebtAllocationsClient() {
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [collectors, setCollectors] = useState<CollectorWorkloadSummary[]>([]);
  const [unassigned, setUnassigned] = useState({
    customerCount: 0,
    invoiceCount: 0,
    totalBalance: 0,
  });
  const [totals, setTotals] = useState({
    customers: 0,
    invoices: 0,
    balance: 0,
  });
  const [accounts, setAccounts] = useState<DebtAccount[]>([]);
  const [teamMembers, setTeamMembers] = useState<DebtAssignedUser[]>([]);
  const [logs, setLogs] = useState<DebtAllocationLogEntry[]>([]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkMoveTargetUid, setBulkMoveTargetUid] = useState<string>('');
  const [bulkStrategy, setBulkStrategy] = useState<DebtDistributionStrategy>('weighted_balance');
  const [bulkBusy, setBulkBusy] = useState(false);

  const [targetsDialogOpen, setTargetsDialogOpen] = useState(false);
  const [transferCollector, setTransferCollector] = useState<CollectorWorkloadSummary | null>(null);
  const [showLogs, setShowLogs] = useState(false);

  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
  } = useStagedFilters<AllocationsFilterState>(INITIAL_FILTERS);

  const callerName = useMemo(() => {
    return (
      `${userProfile?.firstName || ''} ${userProfile?.lastName || ''}`.trim() ||
      userProfile?.displayName ||
      user?.displayName ||
      user?.email ||
      'Finance Manager'
    );
  }, [userProfile, user]);

  const fetchAllocations = useCallback(
    async (forceRefresh = false) => {
      if (!user?.uid) return;
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        const res = await fetch(
          `/api/debt-management/allocations${forceRefresh ? '?refresh=1' : ''}`,
          {
            headers: {
              'x-user-uid': user.uid,
              'x-user-role': String(userProfile?.activeRole || userProfile?.role || ''),
              'x-user-email': user.email || '',
              'x-user-name': callerName,
            },
          }
        );
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to load allocations.');
        }
        setCollectors(data.collectors || []);
        setUnassigned(data.unassigned || { customerCount: 0, invoiceCount: 0, totalBalance: 0 });
        setTotals({
          customers: data.totalOverdueCustomers || 0,
          invoices: data.totalOverdueInvoices || 0,
          balance: data.totalOverdueBalance || 0,
        });
        setAccounts(data.accounts || []);
        setTeamMembers(data.teamMembers || []);
        setLogs(data.logs || []);
      } catch (err: any) {
        toast({
          title: 'Failed to Load Allocations',
          description: err.message || 'Please try again.',
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.uid, user?.email, userProfile?.activeRole, userProfile?.role, callerName, toast]
  );

  useEffect(() => {
    fetchAllocations(false);
  }, [fetchAllocations]);

  const offboardedWithAccounts = useMemo(() => {
    return collectors.filter(
      (c) => (c.status === 'offboarded' || c.status === 'on_leave') && c.customerCount > 0
    );
  }, [collectors]);

  const filteredAccounts = useMemo(() => {
    const q = appliedFilters.search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (appliedFilters.collectorUid === 'unassigned') {
        if (acc.assignedTo?.uid) return false;
      } else if (appliedFilters.collectorUid !== 'all') {
        if (acc.assignedTo?.uid !== appliedFilters.collectorUid) return false;
      }

      if (appliedFilters.agingBucket !== 'all' && acc.agingBucket !== appliedFilters.agingBucket) {
        return false;
      }

      if (appliedFilters.debtStatus !== 'all' && acc.debtStatus !== appliedFilters.debtStatus) {
        return false;
      }

      if (appliedFilters.coverOnly === 'covered' && !acc.coveredFor?.coveredForUid) {
        return false;
      }

      if (q) {
        const hay = `${acc.companyName} ${acc.accountNumber} ${acc.companyId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [accounts, appliedFilters]);

  const selectedInvoicesSum = useMemo(() => {
    const set = new Set(selectedIds);
    return accounts
      .filter((a) => set.has(a.companyId))
      .reduce((s, a) => s + (a.overdueInvoicesCount || 0), 0);
  }, [accounts, selectedIds]);

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredAccounts.length && filteredAccounts.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredAccounts.map((a) => a.companyId));
    }
  };

  const toggleOne = (companyId: string) => {
    setSelectedIds((prev) =>
      prev.includes(companyId) ? prev.filter((id) => id !== companyId) : [...prev, companyId]
    );
  };

  const handleBulkMove = async (targetUid: string | null) => {
    if (!selectedIds.length || !user?.uid) return;
    const targetMember = targetUid ? collectors.find((c) => c.uid === targetUid) : null;

    setBulkBusy(true);
    try {
      const res = await fetch('/api/debt-management/allocations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': user.uid,
          'x-user-name': callerName,
          'x-user-email': user.email || '',
        },
        body: JSON.stringify({
          action: 'bulk_move',
          userUid: user.uid,
          companyIds: selectedIds,
          targetUser: targetMember
            ? { uid: targetMember.uid, name: targetMember.name, email: targetMember.email }
            : null,
          reason: targetMember
            ? `Bulk moved to ${targetMember.name}`
            : 'Bulk unassigned by manager',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Bulk move failed.');
      }
      toast({ title: 'Accounts Moved', description: data.message });
      setSelectedIds([]);
      setBulkMoveTargetUid('');
      await fetchAllocations(true);
    } catch (err: any) {
      toast({
        title: 'Bulk Move Failed',
        description: err.message || 'Could not reassign selected accounts.',
        variant: 'destructive',
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDistribute = async (onlyUnassigned = false) => {
    if (!user?.uid) return;
    const targetIds = onlyUnassigned ? [] : selectedIds;
    if (!onlyUnassigned && !targetIds.length) return;

    setBulkBusy(true);
    try {
      const res = await fetch('/api/debt-management/allocations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': user.uid,
          'x-user-name': callerName,
          'x-user-email': user.email || '',
        },
        body: JSON.stringify({
          action: 'bulk_distribute',
          userUid: user.uid,
          companyIds: targetIds,
          strategy: bulkStrategy,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Distribution failed.');
      }
      toast({ title: 'Workload Distributed', description: data.message });
      setSelectedIds([]);
      await fetchAllocations(true);
    } catch (err: any) {
      toast({
        title: 'Distribution Failed',
        description: err.message || 'Could not distribute accounts.',
        variant: 'destructive',
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleRestoreCover = async (collector: CollectorWorkloadSummary) => {
    if (!user?.uid) return;
    setBulkBusy(true);
    try {
      const res = await fetch('/api/debt-management/allocations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-uid': user.uid,
          'x-user-name': callerName,
          'x-user-email': user.email || '',
        },
        body: JSON.stringify({
          action: 'restore_cover',
          userUid: user.uid,
          targetUid: collector.uid,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Restore failed.');
      }
      toast({ title: 'Cover Restored', description: data.message });
      await fetchAllocations(true);
    } catch (err: any) {
      toast({
        title: 'Restore Failed',
        description: err.message || 'Could not restore covered accounts.',
        variant: 'destructive',
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const activeCollectors = useMemo(
    () => collectors.filter((c) => c.status === 'active'),
    [collectors]
  );

  return (
    <div className="min-h-screen bg-[#d0dfcd] px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-[1440px] mx-auto space-y-5">
        <PageHeader
          eyebrow={
            <Link
              href="/admin/debt-management"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#095c7b] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Debt Management
            </Link>
          }
          title="Debt Team Allocations & Quotas"
          description="Monitor how many customers and overdue invoices each collector handles, set target quotas, and transfer portfolios in bulk for annual leave or offboarding."
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fetchAllocations(true)}
                disabled={refreshing}
                className="bg-white border-slate-300 text-xs font-semibold gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTargetsDialogOpen(true)}
                className="bg-white border-[#095c7b]/30 text-[#095c7b] text-xs font-semibold gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5" />
                Set Quotas & Leave Status
              </Button>
              {unassigned.customerCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleBulkDistribute(true)}
                  disabled={bulkBusy}
                  className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-bold gap-1.5"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Auto-Split {unassigned.customerCount} Unassigned
                </Button>
              )}
            </>
          }
        />

        {/* Warning Banner for Offboarded / On Leave collectors holding accounts */}
        {offboardedWithAccounts.length > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>Attention:</strong>{' '}
                {offboardedWithAccounts
                  .map(
                    (c) =>
                      `${c.name} (${c.status === 'offboarded' ? 'Offboarded' : 'On Leave'}) still holds ${c.customerCount} customer(s) / ${c.invoiceCount} invoices`
                  )
                  .join(' · ')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {offboardedWithAccounts.map((c) => (
                <Button
                  key={c.uid}
                  type="button"
                  size="sm"
                  onClick={() => setTransferCollector(c)}
                  className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                >
                  Transfer {c.name}&apos;s Book
                </Button>
              ))}
            </div>
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-500">Overdue Customers</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{totals.customers}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Across {activeCollectors.length} active collectors
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-500">Total Invoices Handled</div>
            <div className="text-2xl font-bold text-[#095c7b] mt-1">{totals.invoices}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Active overdue invoices</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-500">Total Overdue Balance</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">
              {formatCurrencyRounded(totals.balance)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Assigned + Unassigned</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200/80 p-4 shadow-2xs">
            <div className="text-xs font-semibold text-slate-500">Unassigned Queue</div>
            <div className="text-2xl font-bold text-rose-600 mt-1">
              {unassigned.customerCount}{' '}
              <span className="text-sm font-semibold text-slate-500">
                ({unassigned.invoiceCount} inv)
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {formatCurrencyRounded(unassigned.totalBalance)} awaiting allocation
            </div>
          </div>
        </div>

        {/* Collector Capacity & Workload Grid */}
        <section className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#095c7b]" />
              <h2 className="text-sm font-bold text-slate-900">
                Debt Team Capacity & Invoice Load
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Click any collector to filter their customers & invoice counts below
            </span>
          </div>

          {loading ? (
            <div className="p-8 flex items-center justify-center text-xs text-slate-500 gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#095c7b]" />
              Loading debt team workload...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 p-4">
              {collectors.map((c) => {
                const isSelectedFilter = appliedFilters.collectorUid === c.uid;
                const statusBadge =
                  c.status === 'active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : c.status === 'on_leave'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-rose-50 text-rose-700 border-rose-200';
                const statusLabel =
                  c.status === 'active'
                    ? 'Active'
                    : c.status === 'on_leave'
                      ? 'On Leave'
                      : 'Offboarded';

                return (
                  <div
                    key={c.uid}
                    className={`rounded-lg border p-3.5 transition-all ${
                      isSelectedFilter
                        ? 'border-[#095c7b] bg-[#095c7b]/5 ring-1 ring-[#095c7b]/30'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          applyFilters((prev) => ({
                            ...prev,
                            collectorUid: prev.collectorUid === c.uid ? 'all' : c.uid,
                          }))
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="font-bold text-sm text-slate-900 truncate">{c.name}</div>
                        <div className="text-[11px] text-slate-500 truncate">{c.email}</div>
                      </button>
                      <Badge variant="outline" className={`text-[10px] font-bold shrink-0 ${statusBadge}`}>
                        {statusLabel}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mt-3 py-2 px-2.5 bg-slate-50 rounded-md text-center">
                      <div>
                        <div className="text-[10px] text-slate-500 font-medium">Customers</div>
                        <div className="text-sm font-bold text-slate-900">{c.customerCount}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 font-medium">Invoices</div>
                        <div className="text-sm font-bold text-[#095c7b]">{c.invoiceCount}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-500 font-medium">Overdue $</div>
                        <div className="text-sm font-bold text-slate-900">
                          {formatCurrencyRounded(c.totalBalance)}
                        </div>
                      </div>
                    </div>

                    {/* Quota Progress */}
                    <div className="mt-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-600">
                          Actual: <strong>{c.actualBalanceSharePct}%</strong> of $
                        </span>
                        <span className="text-slate-500">
                          Target: <strong>{c.targetSharePct}%</strong>
                          {c.maxAccounts ? ` · Cap ${c.maxAccounts}` : ''}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            c.variancePct > 10
                              ? 'bg-amber-500'
                              : 'bg-[#095c7b]'
                          }`}
                          style={{ width: `${Math.min(100, c.actualBalanceSharePct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          applyFilters((prev) => ({
                            ...prev,
                            collectorUid: prev.collectorUid === c.uid ? 'all' : c.uid,
                          }))
                        }
                        className="h-7 text-[11px] px-2.5"
                      >
                        {isSelectedFilter ? 'Showing Customers' : 'View Customers'}
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setTransferCollector(c)}
                        className="h-7 text-[11px] px-2.5 gap-1 text-[#095c7b] border-[#095c7b]/30"
                      >
                        <ArrowRightLeft className="w-3 h-3" />
                        Transfer / Leave
                      </Button>

                      {c.coveredAwayCount > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleRestoreCover(c)}
                          disabled={bulkBusy}
                          className="h-7 text-[11px] px-2.5 gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore ({c.coveredAwayCount})
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Customer & Invoice Allocation Table */}
        <section className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
          {/* Staged Filter Bar */}
          <div className="p-4 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end bg-slate-50/50">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                Search Customer
              </label>
              <Input
                value={draftFilters.search}
                onChange={(e) => updateDraftFilter('search', e.target.value)}
                onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
                placeholder="Name, Acc #, ID..."
                className="h-9 text-xs bg-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400" />
                Collector
              </label>
              <SearchableSelect
                value={draftFilters.collectorUid}
                onValueChange={(v) => updateDraftFilter('collectorUid', v)}
                options={[
                  { value: 'all', label: 'All Collectors' },
                  { value: 'unassigned', label: `Unassigned (${unassigned.customerCount})` },
                  ...collectors.map((c) => ({
                    value: c.uid,
                    label: `${c.name} (${c.customerCount} cust · ${c.invoiceCount} inv)`,
                  })),
                ]}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Aging Bucket</label>
              <SearchableSelect
                value={draftFilters.agingBucket}
                onValueChange={(v) => updateDraftFilter('agingBucket', v)}
                options={[
                  { value: 'all', label: 'All Aging Buckets' },
                  { value: '1-15', label: '1-15 Days' },
                  { value: '16-30', label: '16-30 Days' },
                  { value: '31-60', label: '31-60 Days' },
                  { value: '60+', label: '60+ Days' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Debt Status</label>
              <SearchableSelect
                value={draftFilters.debtStatus}
                onValueChange={(v) => updateDraftFilter('debtStatus', v)}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'Pending Call', label: 'Pending Call' },
                  { value: 'Callback Scheduled', label: 'Callback Scheduled' },
                  { value: 'Promise to Pay', label: 'Promise to Pay' },
                  { value: 'Disputed', label: 'Disputed' },
                  { value: 'Escalated to CS', label: 'Escalated to CS' },
                ]}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Leave Cover</label>
              <SearchableSelect
                value={draftFilters.coverOnly}
                onValueChange={(v) => updateDraftFilter('coverOnly', v)}
                options={[
                  { value: 'all', label: 'All Accounts' },
                  { value: 'covered', label: 'Temporary Cover Only' },
                ]}
              />
            </div>

            <div className="flex items-center gap-2">
              <ApplyFiltersButton
                hasUnappliedFilters={hasUnappliedFilters}
                onApply={() => applyFilters()}
                className="flex-1 h-9"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => resetFilters()}
                className="h-9 text-xs bg-white"
              >
                Reset
              </Button>
            </div>
          </div>

          {/* Bulk Action Bar */}
          {selectedIds.length > 0 && (
            <div className="bg-[#095c7b]/10 border-b border-[#095c7b]/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#095c7b]">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {selectedIds.length} customer(s) selected ({selectedInvoicesSum} invoices)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="ml-1 underline font-normal text-slate-600 hover:text-slate-900"
                >
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="w-52">
                  <SearchableSelect
                    value={bulkMoveTargetUid}
                    onValueChange={setBulkMoveTargetUid}
                    placeholder="Move selected to..."
                    options={activeCollectors.map((c) => ({
                      value: c.uid,
                      label: c.name,
                      sublabel: `${c.customerCount} cust · ${c.invoiceCount} inv`,
                    }))}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!bulkMoveTargetUid || bulkBusy}
                  onClick={() => handleBulkMove(bulkMoveTargetUid)}
                  className="h-8 text-xs bg-[#095c7b] hover:bg-[#074760] text-white font-semibold"
                >
                  Move Selected
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => handleBulkMove(null)}
                  className="h-8 text-xs bg-white border-slate-300 gap-1"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  Unassign
                </Button>

                <div className="h-5 w-px bg-slate-300 mx-1 hidden sm:block" />

                <div className="w-44">
                  <SearchableSelect
                    value={bulkStrategy}
                    onValueChange={(v) => setBulkStrategy(v as DebtDistributionStrategy)}
                    options={[
                      { value: 'weighted_balance', label: 'Quota Split ($ Balance)' },
                      { value: 'weighted_invoices', label: 'Quota Split (Invoices)' },
                      { value: 'even_count', label: 'Even Customer Count' },
                    ]}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={bulkBusy}
                  onClick={() => handleBulkDistribute(false)}
                  className="h-8 text-xs bg-emerald-700 hover:bg-emerald-800 text-white font-semibold gap-1"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Split by Quota
                </Button>
              </div>
            </div>
          )}

          {/* Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[900px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] font-bold">
                <tr>
                  <th className="py-3 px-4 w-10">
                    <Checkbox
                      checked={
                        filteredAccounts.length > 0 &&
                        selectedIds.length === filteredAccounts.length
                      }
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all filtered customers"
                    />
                  </th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4 text-center">Invoices Handled</th>
                  <th className="py-3 px-4 text-right">Overdue Balance</th>
                  <th className="py-3 px-4">Max Overdue</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Allocated Collector</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No overdue customers match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => {
                    const checked = selectedIds.includes(acc.companyId);
                    return (
                      <tr
                        key={acc.companyId}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          checked ? 'bg-[#095c7b]/5' : ''
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleOne(acc.companyId)}
                            aria-label={`Select ${acc.companyName}`}
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{acc.companyName}</div>
                          <div className="text-[11px] text-slate-500">Acc: {acc.accountNumber}</div>
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <Badge
                            variant="outline"
                            className="bg-[#095c7b]/10 text-[#095c7b] border-[#095c7b]/25 font-bold gap-1"
                          >
                            <FileText className="w-3 h-3" />
                            {acc.overdueInvoicesCount}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                          {formatCurrencyRounded(acc.totalOverdueBalance)}
                        </td>
                        <td className="py-2.5 px-4">
                          <Badge
                            variant="outline"
                            className={
                              acc.agingBucket === '60+'
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                            }
                          >
                            {acc.maxDaysOverdue}d ({acc.agingBucket})
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">{acc.debtStatus}</td>
                        <td className="py-2.5 px-4">
                          {acc.assignedTo ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900">
                                {acc.assignedTo.name}
                              </span>
                              {acc.coveredFor?.coveredForName && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-amber-50 text-amber-800 border-amber-200"
                                >
                                  Covering {acc.coveredFor.coveredForName}
                                </Badge>
                              )}
                            </div>
                          ) : (
                            <span className="text-rose-600 font-semibold">Unassigned</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Audit Trail */}
        <section className="bg-white rounded-xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="w-full px-5 py-3 flex items-center justify-between text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <span className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#095c7b]" />
              Recent Allocation & Transfer Audit Log ({logs.length})
            </span>
            <span className="text-[#095c7b]">{showLogs ? 'Hide' : 'Show'}</span>
          </button>

          {showLogs && (
            <div className="border-t border-slate-100 divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {logs.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 text-center">
                  No allocation changes recorded yet.
                </div>
              ) : (
                logs.map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{log.actorName}</span>{' '}
                      <span className="text-slate-600">— {log.reason}</span>
                      {log.customersCount > 0 && (
                        <span className="ml-2 text-[#095c7b] font-semibold">
                          ({log.customersCount} customers · {log.invoicesCount} invoices ·{' '}
                          {formatCurrencyRounded(log.totalBalance)})
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400">
                      {new Date(log.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      <CollectorTargetsDialog
        open={targetsDialogOpen}
        onOpenChange={setTargetsDialogOpen}
        collectors={collectors}
        currentUser={{ uid: user?.uid, name: callerName, email: user?.email || '' }}
        onSuccess={() => fetchAllocations(true)}
      />

      <BulkTransferDialog
        open={Boolean(transferCollector)}
        onOpenChange={(open) => {
          if (!open) setTransferCollector(null);
        }}
        sourceCollector={transferCollector}
        collectors={collectors}
        accounts={accounts}
        currentUser={{ uid: user?.uid, name: callerName, email: user?.email || '' }}
        onSuccess={() => fetchAllocations(true)}
      />
    </div>
  );
}
