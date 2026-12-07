'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/use-auth';
import {
  Receipt,
  RefreshCw,
  Download,
  BarChart3,
  FileText,
  Users,
  Building2,
  Calendar,
  ArrowUpRight,
  TrendingUp,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  ShieldAlert,
  Eye,
  XCircle,
  HelpCircle,
  Sparkles,
  FileMinus2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FranchiseeSelect } from '@/components/ui/franchisee-select';
import { FullScreenLoader } from '@/components/ui/loader';
import { FranchiseeBill } from '@/lib/accounting-types';
import { canAccessAccountingAndFinance, isFranchiseeRole } from '@/lib/lead-permissions';
import {
  formatBillingMonth,
  computeMonthlyCommissionSummary,
  buildHistoricalMoMSeries,
  buildFranchiseeLeagueRows,
  aggregateAllHistoricalSummaries,
  inferFranchiseeState,
  extractTopCustomerAccounts,
  isBillPaid,
  isBillVoided,
  MonthlyCommissionSummary,
  FranchiseeLeagueRow,
} from './commission-utils';
import { CommissionFilters } from './commission-filters';
import { CreditAdjustmentsTab } from './credit-adjustments-tab';
import { PayoutCockpitHero } from './payout-cockpit-hero';
import { CommissionKpiCards } from './commission-kpi-cards';
import { CommissionWaterfall } from './commission-waterfall';
import { TopCustomerAccounts } from './top-customer-accounts';
import { MonthOnMonthTrend } from './month-on-month-trend';
import { FranchiseeLeagueTable } from './franchisee-league-table';
import { ItemizedBillsTable } from './itemized-bills-table';
import { exportItemizedBillsCsv, exportFranchiseeLeagueCsv } from './commission-export';
import type { AllTimeOutstandingSummary } from '@/lib/commission-server';
import { useExportAccess } from '@/hooks/use-export-access';
import {
  ExportRestrictedBanner,
  ExportRequestDialog,
} from '@/components/shared/export-request-dialog';

export default function FranchiseeCommissionClient() {
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Franchisee Commission');

  // Core asynchronous data state
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const retryCountRef = React.useRef(0);

  const [allBills, setAllBills] = useState<FranchiseeBill[]>([]);
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedFranchisee, setSelectedFranchisee] = useState<string>('all');
  const [selectedState, setSelectedState] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<'all' | 'paid' | 'awaiting' | 'overdue'>('all');
  const [gstMode, setGstMode] = useState<'ex' | 'inc'>('ex');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Staged filter state (in draft before clicking "Apply Filter")
  const [stagedMonth, setStagedMonth] = useState<string>('');
  const [stagedFranchisee, setStagedFranchisee] = useState<string>('all');
  const [stagedState, setStagedState] = useState<string>('ALL');
  const [stagedStatus, setStagedStatus] = useState<'all' | 'paid' | 'awaiting' | 'overdue'>('all');
  const [stagedSearchQuery, setStagedSearchQuery] = useState<string>('');

  const [activeTab, setActiveTab] = useState<'overview' | 'bills' | 'credits' | 'league'>('overview');
  const [creditAdjustments, setCreditAdjustments] = useState<any[]>([]);
  const [isCapped, setIsCapped] = useState<boolean>(false);
  const [totalMatchingBills, setTotalMatchingBills] = useState<number>(0);
  const [loadingBills, setLoadingBills] = useState<boolean>(false);
  const [billsLoadedKey, setBillsLoadedKey] = useState<string | null>(null);

  const [serverHistoricalSeries, setServerHistoricalSeries] = useState<MonthlyCommissionSummary[]>([]);
  const [serverLeagueRows, setServerLeagueRows] = useState<FranchiseeLeagueRow[]>([]);
  const [serverCommissionSummary, setServerCommissionSummary] = useState<MonthlyCommissionSummary | null>(null);
  const [allTimeOutstanding, setAllTimeOutstanding] = useState<AllTimeOutstandingSummary | null>(null);

  // Simulation state for Finance Managers
  const [isSimulatingFranchisee, setIsSimulatingFranchisee] = useState(false);
  const [simulatedFranchiseeId, setSimulatedFranchiseeId] = useState<string>('');

  // Determine whether this user is Finance Staff / SuperAdmin
  const isFinanceStaff = useMemo(() => {
    return canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid);
  }, [userProfile, isSuperAdmin, user?.uid]);

  // Determine whether real user is a Franchisee role
  const isFranchisee = useMemo(() => {
    return (
      isFranchiseeRole(userProfile) ||
      Boolean(
        userProfile?.franchiseeId ||
        (userProfile as any)?.franchiseeInternalId ||
        (userProfile as any)?.linkedFranchiseeId
      )
    );
  }, [userProfile]);

  const userFranchiseeId = useMemo(() => {
    return (
      userProfile?.franchiseeId ||
      (userProfile as any)?.franchiseeInternalId ||
      ''
    );
  }, [userProfile]);

  const userFranchiseeName = useMemo(() => {
    return (
      (userProfile as any)?.franchiseeName ||
      (userProfile as any)?.territoryName ||
      userProfile?.name ||
      'Your Franchise Territory'
    );
  }, [userProfile]);

  // Franchisee view mode is true if real user is a Franchisee, lacks Finance/SuperAdmin access, or Finance staff is simulating a franchisee
  const isFranchiseeView = useMemo(() => {
    if (isFinanceStaff && isSimulatingFranchisee && simulatedFranchiseeId) {
      return true;
    }
    if (isSuperAdmin && !isFranchiseeRole(userProfile) && !isSimulatingFranchisee) {
      return false;
    }
    return isFranchisee || !isFinanceStaff;
  }, [isFinanceStaff, isSimulatingFranchisee, simulatedFranchiseeId, isSuperAdmin, userProfile, isFranchisee]);

  // Effective franchisee ID filter
  const effectiveFranchiseeFilter = useMemo(() => {
    if (isFinanceStaff && isSimulatingFranchisee && simulatedFranchiseeId) {
      return simulatedFranchiseeId.trim();
    }
    if (isFranchisee && userFranchiseeId) {
      return String(userFranchiseeId).trim();
    }
    return selectedFranchisee;
  }, [isFinanceStaff, isSimulatingFranchisee, simulatedFranchiseeId, isFranchisee, userFranchiseeId, selectedFranchisee]);

  // Effective franchisee name label
  const effectiveFranchiseeLabel = useMemo(() => {
    if (effectiveFranchiseeFilter === 'all') {
      return isFranchisee ? 'My Franchise Territories' : 'All Franchisees (National Network)';
    }

    const matchFromLeague = serverLeagueRows.find(
      (r) => r.franchiseeId === effectiveFranchiseeFilter
    );
    if (matchFromLeague) return matchFromLeague.franchiseeName;

    const matchFromBills = allBills.find(
      (b) =>
        String(b.franchiseeId) === effectiveFranchiseeFilter ||
        String(b.franchiseeName).toLowerCase() === effectiveFranchiseeFilter.toLowerCase()
    );
    if (matchFromBills?.franchiseeName) return matchFromBills.franchiseeName;

    if (isFranchisee && userFranchiseeName) return userFranchiseeName;
    return effectiveFranchiseeFilter;
  }, [effectiveFranchiseeFilter, serverLeagueRows, allBills, isFranchisee, userFranchiseeName]);

  // Stable refs to prevent loadCommissionData re-creation and infinite fetch/blur loops
  const initialFetchDoneRef = React.useRef(false);
  const hasLoadedInitialSummaryRef = React.useRef(false);
  const lastLoadedFranRef = React.useRef<string>('all');

  const effectiveFranchiseeFilterRef = React.useRef(effectiveFranchiseeFilter);
  effectiveFranchiseeFilterRef.current = effectiveFranchiseeFilter;

  const selectedMonthRef = React.useRef(selectedMonth);
  selectedMonthRef.current = selectedMonth;

  const activeTabRef = React.useRef(activeTab);
  activeTabRef.current = activeTab;

  const isFranchiseeViewRef = React.useRef(isFranchiseeView);
  isFranchiseeViewRef.current = isFranchiseeView;

  // Fetch Commission data from dedicated endpoint
  const loadCommissionData = useCallback(
    async (
      force = false,
      monthOverride?: string,
      franOverride?: string,
      withBills?: boolean
    ) => {
      const activeFran =
        franOverride !== undefined
          ? franOverride
          : effectiveFranchiseeFilterRef.current;

      const activeMonth =
        monthOverride !== undefined ? monthOverride : selectedMonthRef.current || 'latest';

      const shouldFetchBills =
        withBills !== undefined
          ? withBills
          : activeTabRef.current === 'bills' || isFranchiseeViewRef.current || activeFran !== 'all';

      try {
        if (shouldFetchBills) {
          setLoadingBills(true);
        }
        if (force) {
          setIsRefreshing(true);
        } else if (!hasLoadedInitialSummaryRef.current) {
          setLoading(true);
        } else {
          setIsFiltering(true);
        }
        setLoadError(null);

        const params = new URLSearchParams({
          refresh: force ? '1' : '0',
          month: activeMonth,
          franchiseeId: activeFran,
          status: 'all',
          includeBills: shouldFetchBills ? 'true' : 'false',
        });

        const token = user ? await user.getIdToken().catch(() => null) : null;
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const activeRole = userProfile?.activeRole || userProfile?.role;
        if (activeRole) headers['X-Active-Role'] = String(activeRole);

        const res = await fetch(`/api/franchisee-commission/overview?${params.toString()}`, {
          cache: 'no-store',
          headers,
        });
        if (!res.ok) {
          throw new Error(`Failed to load commission data (${res.status})`);
        }
        const json = await res.json();

        if (json.success) {
          retryCountRef.current = 0;
          hasLoadedInitialSummaryRef.current = true;
          lastLoadedFranRef.current = activeFran;

          if (Array.isArray(json.bills) && shouldFetchBills) {
            setAllBills(json.bills);
            setBillsLoadedKey(`${json.selectedMonth || activeMonth}-${activeFran}`);
          }
          setIsCapped(Boolean(json.isCapped));
          setTotalMatchingBills(Number(json.totalMatchingBills || json.bills?.length || 0));

          if (Array.isArray(json.historicalSeries)) {
            setServerHistoricalSeries(json.historicalSeries);
          }
          if (Array.isArray(json.leagueRows)) {
            setServerLeagueRows(json.leagueRows);
          }
          const summaryData = json.currentSummary || json.commissionSummary;
          if (summaryData) {
            setServerCommissionSummary(summaryData);
          }
          if (json.allTimeOutstanding) {
            setAllTimeOutstanding(json.allTimeOutstanding);
          }
          if (Array.isArray(json.creditAdjustments)) {
            setCreditAdjustments(json.creditAdjustments);
          }

          if (Array.isArray(json.availableMonths) && json.availableMonths.length > 0) {
            setAvailableMonths(json.availableMonths);
          }

          if (json.selectedMonth && (!selectedMonthRef.current || selectedMonthRef.current === 'latest')) {
            setSelectedMonth(json.selectedMonth);
            setStagedMonth(json.selectedMonth);
          }
        } else if (!json.success) {
          throw new Error(json.error || 'Failed to retrieve commission data');
        }
      } catch (err: any) {
        console.error('[FranchiseeCommission] Error loading data:', err);
        if (retryCountRef.current < 2) {
          retryCountRef.current += 1;
          setTimeout(() => {
            loadCommissionData(false, monthOverride, franOverride, withBills);
          }, 1500);
        } else {
          setLoadError(
            err?.message?.includes('Failed to fetch')
              ? 'Connection refused: could not connect to development server at port 9002. Please ensure the dev server is active and click Retry.'
              : err?.message || 'Error connecting to billing service.'
          );
        }
      } finally {
        setLoading(false);
        setIsRefreshing(false);
        setIsFiltering(false);
        setLoadingBills(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!authLoading && !initialFetchDoneRef.current) {
      initialFetchDoneRef.current = true;
      loadCommissionData(false);
    }
  }, [authLoading, loadCommissionData]);

  // If real user is franchisee, lock selectedFranchisee
  useEffect(() => {
    if (isFranchisee && userFranchiseeId && !isSimulatingFranchisee) {
      const fid = String(userFranchiseeId);
      setSelectedFranchisee(fid);
      setStagedFranchisee(fid);
      if (lastLoadedFranRef.current !== fid) {
        lastLoadedFranRef.current = fid;
        loadCommissionData(false, undefined, fid);
      }
    }
  }, [isFranchisee, userFranchiseeId, isSimulatingFranchisee, loadCommissionData]);

  // Shared bill filter predicate so KPIs, charts, ledger, league, and itemized bills stay in sync
  const matchesBillFilters = useCallback(
    (
      b: FranchiseeBill,
      opts: {
        month: string;
        franchiseeFilter: string;
        state: string;
        status: 'all' | 'paid' | 'awaiting' | 'overdue';
        query: string;
      }
    ) => {
      if (isBillVoided(b)) return false;
      if (opts.month !== 'all' && b.billingMonth !== opts.month) return false;

      if (opts.franchiseeFilter !== 'all') {
        const match =
          String(b.franchiseeId || '').trim() === opts.franchiseeFilter ||
          String(b.franchiseeName || '').trim().toLowerCase() === opts.franchiseeFilter.toLowerCase();
        if (!match) return false;
      }

      if (opts.state !== 'ALL') {
        const bState = inferFranchiseeState(b.franchiseeName);
        if (bState !== opts.state) return false;
      }

      const paid = isBillPaid(b);
      if (opts.status === 'paid' && !paid) return false;
      if (opts.status === 'awaiting' && paid) return false;
      if (opts.status === 'overdue') {
        if (paid) return false;
        const due = b.dueDate ? new Date(b.dueDate).getTime() : NaN;
        if (!Number.isNaN(due) && due >= Date.now()) return false;
      }

      if (opts.query.trim()) {
        const q = opts.query.toLowerCase();
        const custName = (b.customerName || '').toLowerCase();
        const custId = String(b.customerId || '').toLowerCase();
        const invId = String(b.linkedInvoiceId || (b as any).linkedInvoiceDocumentId || '').toLowerCase();
        const billNum = String(b.billNumber || b.billDocumentNumber || b.id || '').toLowerCase();
        const franName = (b.franchiseeName || '').toLowerCase();

        return (
          custName.includes(q) ||
          custId.includes(q) ||
          invId.includes(q) ||
          billNum.includes(q) ||
          franName.includes(q)
        );
      }

      return true;
    },
    []
  );

  // Compute metrics for the active month and filter instantly in memory (0ms)
  const currentSummary = useMemo(() => {
    // 1. If bills are loaded and specific state, status, or search filter is active, compute dynamically
    if (allBills.length > 0 && (selectedState !== 'ALL' || selectedStatus !== 'all' || searchQuery.trim())) {
      const matchingBills = allBills.filter((b) =>
        matchesBillFilters(b, {
          month: selectedMonth,
          franchiseeFilter: effectiveFranchiseeFilter,
          state: selectedState,
          status: selectedStatus,
          query: searchQuery,
        })
      );
      return computeMonthlyCommissionSummary(matchingBills, selectedMonth, effectiveFranchiseeFilter);
    }

    // 2. If a specific month is selected and available in serverHistoricalSeries, return in 0ms
    if (selectedMonth && selectedMonth !== 'all' && serverHistoricalSeries.length > 0) {
      const match = serverHistoricalSeries.find((s) => s.month === selectedMonth);
      if (match) return match;
    }

    // 3. If 'all' months selected, roll up all historical series in memory (0ms)
    if (selectedMonth === 'all' && serverHistoricalSeries.length > 0) {
      return aggregateAllHistoricalSummaries(serverHistoricalSeries);
    }

    // 4. Fallback to serverCommissionSummary if month matches
    if (serverCommissionSummary && (selectedMonth === 'all' || serverCommissionSummary.month === selectedMonth)) {
      return serverCommissionSummary;
    }

    // 5. Fallback to computing from loaded bills
    if (allBills.length > 0) {
      return computeMonthlyCommissionSummary(allBills, selectedMonth, effectiveFranchiseeFilter);
    }

    // 6. Safe default
    return (
      serverCommissionSummary || {
        month: selectedMonth || 'latest',
        formattedMonth: formatBillingMonth(selectedMonth || 'latest'),
        customerInvoicedExGst: 0,
        totalCommissionExGst: 0,
        totalCommissionIncGst: 0,
        paidCommissionIncGst: 0,
        awaitingCommissionIncGst: 0,
        franchisorRetainedExGst: 0,
        retainedMarginPercent: 0,
        billsCount: 0,
        paidBillsCount: 0,
        awaitingBillsCount: 0,
        averageCommissionRate: 0,
      }
    );
  }, [serverCommissionSummary, serverHistoricalSeries, allBills, selectedMonth, effectiveFranchiseeFilter, selectedState, selectedStatus, searchQuery]);

  // Historical Series (respects state, status, and search filters when active)
  const historicalSeries = useMemo(() => {
    const hasClientFilter =
      selectedState !== 'ALL' || selectedStatus !== 'all' || Boolean(searchQuery.trim());
    if (hasClientFilter && allBills.length > 0) {
      const matchingAllMonths = allBills.filter((b) =>
        matchesBillFilters(b, {
          month: 'all',
          franchiseeFilter: effectiveFranchiseeFilter,
          state: selectedState,
          status: selectedStatus,
          query: searchQuery,
        })
      );
      return buildHistoricalMoMSeries(matchingAllMonths, effectiveFranchiseeFilter);
    }
    if (serverHistoricalSeries.length > 0) {
      return serverHistoricalSeries;
    }
    return buildHistoricalMoMSeries(allBills, effectiveFranchiseeFilter);
  }, [
    serverHistoricalSeries,
    allBills,
    effectiveFranchiseeFilter,
    selectedState,
    selectedStatus,
    searchQuery,
    matchesBillFilters,
  ]);

  // Filter bills for itemized view and customer analysis
  const filteredBills = useMemo(() => {
    return allBills.filter((b) =>
      matchesBillFilters(b, {
        month: selectedMonth,
        franchiseeFilter: effectiveFranchiseeFilter,
        state: selectedState,
        status: selectedStatus,
        query: searchQuery,
      })
    );
  }, [allBills, selectedMonth, effectiveFranchiseeFilter, selectedState, selectedStatus, searchQuery, matchesBillFilters]);

  // Top Customer Accounts (Extracted from filtered bills)
  const topCustomerAccounts = useMemo(() => {
    return extractTopCustomerAccounts(filteredBills, 10);
  }, [filteredBills]);

  // Franchisee League rows (respects active franchisee, state, status, and search filters)
  const leagueRows = useMemo(() => {
    const hasClientFilter =
      selectedState !== 'ALL' || selectedStatus !== 'all' || Boolean(searchQuery.trim());
    if (hasClientFilter && allBills.length > 0) {
      return buildFranchiseeLeagueRows(filteredBills, selectedMonth);
    }
    let rows = serverLeagueRows;
    if (rows.length === 0 && allBills.length > 0) {
      rows = buildFranchiseeLeagueRows(filteredBills, selectedMonth);
    }
    if (effectiveFranchiseeFilter !== 'all') {
      rows = rows.filter(
        (r) =>
          String(r.franchiseeId) === effectiveFranchiseeFilter ||
          String(r.franchiseeName || '').toLowerCase() === effectiveFranchiseeFilter.toLowerCase()
      );
    }
    if (selectedState !== 'ALL') {
      rows = rows.filter((r) => (r.state || '').toUpperCase() === selectedState.toUpperCase());
    }
    return rows;
  }, [
    serverLeagueRows,
    allBills,
    filteredBills,
    selectedMonth,
    effectiveFranchiseeFilter,
    selectedState,
    selectedStatus,
    searchQuery,
  ]);

  // Active filter count
  const latestMonth = availableMonths[0] || '';
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedMonth && selectedMonth !== latestMonth) count++;
    if (effectiveFranchiseeFilter !== 'all' && !isFranchisee) count++;
    if (selectedState !== 'ALL') count++;
    if (selectedStatus !== 'all') count++;
    if (searchQuery.trim()) count++;
    return count;
  }, [selectedMonth, latestMonth, effectiveFranchiseeFilter, isFranchisee, selectedState, selectedStatus, searchQuery]);

  // Unapplied changes detection
  const hasUnappliedFilters = useMemo(() => {
    const curMonth = stagedMonth || selectedMonth;
    const curFran = stagedFranchisee;
    const curState = stagedState;
    const curStatus = stagedStatus;
    const curQuery = stagedSearchQuery;

    return (
      (curMonth !== '' && curMonth !== selectedMonth) ||
      curFran !== selectedFranchisee ||
      curState !== selectedState ||
      curStatus !== selectedStatus ||
      curQuery.trim() !== searchQuery.trim()
    );
  }, [stagedMonth, selectedMonth, stagedFranchisee, selectedFranchisee, stagedState, selectedState, stagedStatus, selectedStatus, stagedSearchQuery, searchQuery]);

  // Apply staged filters and reload dashboard data
  const handleApplyFilters = useCallback(() => {
    const targetMonth = stagedMonth || selectedMonth || latestMonth || 'latest';
    const targetFran = isFranchisee && userFranchiseeId && !isSimulatingFranchisee
      ? String(userFranchiseeId)
      : stagedFranchisee;

    setSelectedMonth(targetMonth);
    setSelectedFranchisee(targetFran);
    setSelectedState(stagedState);
    setSelectedStatus(stagedStatus);
    setSearchQuery(stagedSearchQuery);

    const needsBills =
      activeTab === 'bills' ||
      isFranchiseeView ||
      targetFran !== 'all' ||
      stagedState !== 'ALL' ||
      stagedStatus !== 'all' ||
      Boolean(stagedSearchQuery.trim());

    loadCommissionData(
      true, // force reload from server with fresh ledger data
      targetMonth,
      targetFran,
      needsBills
    );
  }, [
    stagedMonth,
    selectedMonth,
    latestMonth,
    stagedFranchisee,
    stagedState,
    stagedStatus,
    stagedSearchQuery,
    activeTab,
    isFranchisee,
    userFranchiseeId,
    isSimulatingFranchisee,
    isFranchiseeView,
    loadCommissionData,
  ]);

  // Reset filters to default and reload
  const handleResetFilters = useCallback(() => {
    const defMonth = latestMonth || 'latest';
    const defFran = isFranchisee ? String(userFranchiseeId || 'all') : 'all';

    setStagedMonth(defMonth);
    setStagedFranchisee(defFran);
    setStagedState('ALL');
    setStagedStatus('all');
    setStagedSearchQuery('');

    setSelectedMonth(defMonth);
    setSelectedFranchisee(defFran);
    setSelectedState('ALL');
    setSelectedStatus('all');
    setSearchQuery('');

    loadCommissionData(
      true,
      defMonth,
      defFran,
      activeTab === 'bills' || isFranchiseeView || defFran !== 'all'
    );
  }, [latestMonth, isFranchisee, userFranchiseeId, activeTab, isFranchiseeView, loadCommissionData]);

  // Quick period shortcut
  const handleQuickPeriodSelect = useCallback((m: string) => {
    setStagedMonth(m);
    setSelectedMonth(m);
    loadCommissionData(
      true,
      m,
      stagedFranchisee,
      activeTab === 'bills'
    );
  }, [stagedFranchisee, activeTab, loadCommissionData]);

  const handleSelectFranchiseeFromLeague = (franId: string) => {
    if (isFinanceStaff) {
      setIsSimulatingFranchisee(true);
      setSimulatedFranchiseeId(franId);
    }
    setStagedFranchisee(franId);
    setSelectedFranchisee(franId);
    setActiveTab('bills');
    loadCommissionData(true, selectedMonth, franId, true);
  };

  if (authLoading || loading) {
    return <FullScreenLoader />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Simulation Banner for Finance Staff */}
      {isFinanceStaff && isSimulatingFranchisee && (
        <div className="bg-amber-500 text-slate-950 px-4 py-3 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md border border-amber-600">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-xl bg-slate-950 text-amber-400 flex items-center justify-center shrink-0">
              <Eye className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-900">
                Franchisee Experience Simulator Active
              </div>
              <p className="text-xs text-slate-900 font-medium">
                Viewing territory: <strong>{effectiveFranchiseeLabel}</strong> (ID: {effectiveFranchiseeFilter}). The screen below matches what this franchisee sees.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <Button
              size="sm"
              onClick={() => {
                setIsSimulatingFranchisee(false);
                setSimulatedFranchiseeId('');
                setSelectedFranchisee('all');
                loadCommissionData(false, selectedMonth, 'all', false);
              }}
              className="h-8 bg-slate-950 hover:bg-slate-900 text-white text-xs font-bold gap-1.5 cursor-pointer shadow-xs"
            >
              <XCircle className="h-3.5 w-3.5" />
              Exit Simulation &amp; Return to National View
            </Button>
          </div>
        </div>
      )}

      {/* Top Banner: Finance Staff Link to General Ledger & Simulator Trigger */}
      {isFinanceStaff && !isSimulatingFranchisee && (
        <div className="bg-white/95 backdrop-blur-xs rounded-2xl border border-slate-200/80 p-3.5 px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <span className="h-2 w-2 rounded-full bg-[#095c7b] shrink-0" />
            <span>
              <strong>Franchisee Commission &amp; Remittance Portal:</strong> Managing national franchise splits, remittance clearance, and franchisor retained margins.
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/admin/chart-of-accounts"
              className="inline-flex items-center gap-1.5 font-semibold text-[#095c7b] hover:text-[#07475f] transition-colors"
            >
              <span>General Ledger &amp; Accounting</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      )}

      {/* Connection / Load Error Notice */}
      {loadError && (
        <div className="bg-amber-50 border border-amber-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 text-amber-900 text-xs">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
            <div>
              <p className="font-semibold">Unable to connect to billing service</p>
              <p className="text-amber-700/90 mt-0.5">{loadError}</p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => {
              retryCountRef.current = 0;
              loadCommissionData(true, selectedMonth, effectiveFranchiseeFilter, activeTab === 'bills');
            }}
            className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry Connection
          </Button>
        </div>
      )}

      {/* Hero Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
        <div>
          <div className="mb-1.5 flex items-center gap-2 flex-wrap">
            {isFranchiseeView ? (
              <Badge
                variant="outline"
                className="bg-white text-emerald-800 border-emerald-300 text-xs font-semibold shadow-2xs"
              >
                {effectiveFranchiseeLabel}
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-white text-[#095c7b] border-[#095c7b]/20 text-xs font-semibold shadow-2xs"
              >
                National Network Cockpit
              </Badge>
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
            Franchisee Commission
          </h1>
          <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
            {isFranchiseeView
              ? 'Review your cleared payouts, pending collections, and commission adjustments.'
              : 'Review franchisee commission payouts, pending collections, and retained margins.'}
          </p>
        </div>

        {/* Global Header Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Quick Simulation Trigger for Finance Staff */}
          {isFinanceStaff && !isSimulatingFranchisee && (
            <div className="w-56 hidden sm:block">
              <FranchiseeSelect
                value=""
                onValueChange={(franId) => {
                  if (franId && franId !== 'ALL' && franId !== 'all') {
                    setIsSimulatingFranchisee(true);
                    setSimulatedFranchiseeId(franId);
                    setSelectedFranchisee(franId);
                    loadCommissionData(false, selectedMonth, franId, true);
                  }
                }}
                placeholder="Simulate Franchisee..."
                searchPlaceholder="Search territory to preview..."
                triggerClassName="h-9 text-xs bg-white border-slate-200 text-slate-700 shadow-xs"
              />
            </div>
          )}

          {/* Quick Ex/Inc GST Switcher */}
          <div
            className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-0.5 shadow-xs"
            role="group"
            aria-label="GST display mode"
          >
            <button
              type="button"
              onClick={() => setGstMode('ex')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${gstMode === 'ex'
                ? 'bg-[#095c7b] text-white'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              Ex GST
            </button>
            <button
              type="button"
              onClick={() => setGstMode('inc')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${gstMode === 'inc'
                ? 'bg-[#095c7b] text-white'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              Inc GST
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportAccess.runProtectedExport(
                'Statement CSV',
                `Month: ${formatBillingMonth(selectedMonth)}, Territory: ${effectiveFranchiseeLabel}`,
                () =>
                  exportItemizedBillsCsv(
                    filteredBills,
                    formatBillingMonth(selectedMonth),
                    effectiveFranchiseeLabel,
                    isFranchiseeView
                  )
              )
            }
            className="h-9 bg-white border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold gap-1.5 shadow-xs cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#095c7b]" />
            {exportAccess.canExport || exportAccess.getApprovedGrant('Statement CSV')
              ? 'Export Statement CSV'
              : 'Request Statement Export'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              loadCommissionData(true, selectedMonth, effectiveFranchiseeFilter, activeTab === 'bills')
            }
            disabled={isRefreshing || loading}
            className="h-9 bg-white border-slate-200 text-slate-700 hover:bg-slate-50 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#095c7b]' : 'text-slate-500'
                }`}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Multi-Dimensional Filter Deck */}
      <ExportRestrictedBanner {...exportAccess.bannerProps} />

      <CommissionFilters
        availableMonths={availableMonths}
        selectedMonth={selectedMonth}
        stagedMonth={stagedMonth || selectedMonth}
        onSelectMonth={(m) => {
          setSelectedMonth(m);
          setStagedMonth(m);
          loadCommissionData(true, m, effectiveFranchiseeFilter, activeTab === 'bills');
        }}
        onStagedMonthChange={setStagedMonth}
        isFranchiseeView={isFranchiseeView}
        franchiseeName={effectiveFranchiseeLabel}
        franchiseeId={effectiveFranchiseeFilter}
        selectedFranchisee={selectedFranchisee}
        stagedFranchisee={stagedFranchisee}
        onSelectFranchisee={(f) => {
          setSelectedFranchisee(f);
          setStagedFranchisee(f);
          loadCommissionData(true, selectedMonth, f, activeTab === 'bills');
        }}
        onStagedFranchiseeChange={setStagedFranchisee}
        selectedState={selectedState}
        stagedState={stagedState}
        onSelectState={setSelectedState}
        onStagedStateChange={setStagedState}
        selectedStatus={selectedStatus}
        stagedStatus={stagedStatus}
        onSelectStatus={setSelectedStatus}
        onStagedStatusChange={setStagedStatus}
        gstMode={gstMode}
        onToggleGstMode={setGstMode}
        searchQuery={stagedSearchQuery}
        onSearchQueryChange={setStagedSearchQuery}
        onQuickPeriodSelect={handleQuickPeriodSelect}
        onApplyFilters={handleApplyFilters}
        onResetFilters={handleResetFilters}
        hasUnappliedFilters={hasUnappliedFilters}
        isApplying={isFiltering || isRefreshing}
        activeFilterCount={activeFilterCount}
      />

      {/* 2-Zone Cash-First Payout Cockpit + Blocker Rail */}
      <PayoutCockpitHero
        summary={currentSummary}
        allTimeOutstanding={allTimeOutstanding}
        bills={filteredBills}
        selectedMonth={selectedMonth}
        gstMode={gstMode}
        isFranchiseeView={isFranchiseeView}
        isLoading={isFiltering || isRefreshing}
        isLoadingBills={loadingBills}
        creditAdjustmentsCount={creditAdjustments.length}
        onViewUnpaidBills={(allTime) => {
          const targetMonth = allTime ? 'all' : selectedMonth || 'latest';
          setStagedMonth(targetMonth);
          setSelectedMonth(targetMonth);
          setStagedStatus('awaiting');
          setSelectedStatus('awaiting');
          setActiveTab('bills');
          loadCommissionData(false, targetMonth, effectiveFranchiseeFilter, true);
        }}
        onInspectBlockerCustomer={(custName) => {
          setStagedSearchQuery(custName);
          setSearchQuery(custName);
          setStagedStatus('awaiting');
          setSelectedStatus('awaiting');
          setActiveTab('bills');
        }}
        onViewCredits={() => setActiveTab('credits')}
      />

      {/* 4-Metric KPI Strip */}
      <CommissionKpiCards
        summary={currentSummary}
        isFranchiseeView={isFranchiseeView}
        canViewRetainedMargin={!isFranchiseeView && (isFinanceStaff || isSuperAdmin)}
        selectedMonth={selectedMonth}
        franchiseeName={effectiveFranchiseeLabel}
        isFiltering={isFiltering}
        gstMode={gstMode}
      />

      {/* Tab Navigation Deck */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'overview'
              ? 'bg-[#095c7b] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Overview &amp; Trends</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('bills');
              const key = `${selectedMonth}-${effectiveFranchiseeFilter}`;
              if (billsLoadedKey !== key) {
                loadCommissionData(false, selectedMonth, effectiveFranchiseeFilter, true);
              }
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'bills'
              ? 'bg-[#095c7b] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Itemized Invoices &amp; Bills</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeTab === 'bills'
                ? 'bg-white/20 text-white'
                : 'bg-slate-200 text-slate-700'
                }`}
            >
              {totalMatchingBills > 0 ? totalMatchingBills : filteredBills.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('credits')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'credits'
              ? 'bg-[#095c7b] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
          >
            <FileMinus2 className="h-3.5 w-3.5" />
            <span>Credit Memos &amp; Bill Credits</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeTab === 'credits'
                ? 'bg-white/20 text-white'
                : 'bg-slate-200 text-slate-700'
                }`}
            >
              {creditAdjustments.length}
            </span>
          </button>

          {!isFranchiseeView && (
            <button
              type="button"
              onClick={() => setActiveTab('league')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'league'
                ? 'bg-[#095c7b] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Franchise Network League</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeTab === 'league'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-200 text-slate-700'
                  }`}
              >
                {leagueRows.length}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs pr-2">
          {isFiltering ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#095c7b]/10 text-[#095c7b] border border-[#095c7b]/25 animate-pulse">
              <Loader2 className="h-3 w-3 animate-spin" />
              Reconciling metrics...
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium text-slate-600 bg-slate-100 border border-slate-200">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              Live Ledger Synced
            </span>
          )}
          <div className="flex items-center gap-1 text-slate-500 font-mono">
            <span>Period:</span>
            <strong className="text-slate-800">{formatBillingMonth(selectedMonth)}</strong>
          </div>
        </div>
      </div>

      {/* Active Tab Views */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Realization Waterfall Bar */}
          <CommissionWaterfall
            summary={currentSummary}
            isFranchiseeView={isFranchiseeView}
            gstMode={gstMode}
          />

          {/* Top Customer Accounts Leaderboard */}
          <TopCustomerAccounts
            accounts={topCustomerAccounts}
            isFranchiseeView={isFranchiseeView}
            gstMode={gstMode}
            onFilterByCustomer={(custName) => {
              setSearchQuery(custName);
              setActiveTab('bills');
            }}
            isLoading={loadingBills && allBills.length === 0}
          />

          {/* MoM Interactive Charts & Historical Ledger */}
          <MonthOnMonthTrend
            series={historicalSeries}
            selectedMonth={selectedMonth}
            onSelectMonth={(m) => {
              setSelectedMonth(m);
              loadCommissionData(false, m, effectiveFranchiseeFilter, false);
            }}
            isFranchiseeView={isFranchiseeView}
            isFiltering={isFiltering}
          />
        </div>
      )}

      {activeTab === 'bills' && (
        <ItemizedBillsTable
          bills={filteredBills}
          selectedMonthLabel={formatBillingMonth(selectedMonth)}
          franchiseeName={effectiveFranchiseeLabel}
          isFranchiseeView={isFranchiseeView}
          isCapped={isCapped}
          totalMatchingBills={totalMatchingBills}
          isLoading={loadingBills}
          gstMode={gstMode}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          statusFilter={selectedStatus}
          onStatusFilterChange={setSelectedStatus}
        />
      )}

      {activeTab === 'credits' && (
        <CreditAdjustmentsTab
          items={creditAdjustments}
          isFranchiseeView={isFranchiseeView}
          gstMode={gstMode}
        />
      )}

      {activeTab === 'league' && !isFranchiseeView && (
        <FranchiseeLeagueTable
          rows={leagueRows}
          selectedMonth={selectedMonth}
          selectedMonthLabel={formatBillingMonth(selectedMonth)}
          onSelectFranchisee={handleSelectFranchiseeFromLeague}
          gstMode={gstMode}
          selectedState={selectedState}
          onSelectState={setSelectedState}
          canExport={exportAccess.canExport || Boolean(exportAccess.getApprovedGrant('League CSV'))}
          onExportCsv={(filteredRows) =>
            exportAccess.runProtectedExport(
              'League CSV',
              `Month: ${formatBillingMonth(selectedMonth)}, State: ${selectedState}`,
              () => exportFranchiseeLeagueCsv(filteredRows, formatBillingMonth(selectedMonth))
            )
          }
        />
      )}

      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
