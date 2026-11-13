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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FranchiseeSelect } from '@/components/ui/franchisee-select';
import { FullScreenLoader } from '@/components/ui/loader';
import { FranchiseeBill } from '@/lib/accounting-types';
import { canAccessAccountingAndFinance, isFranchiseeRole } from '@/lib/lead-permissions';
import {
  formatBillingMonth,
  computeMonthlyCommissionSummary,
  buildHistoricalMoMSeries,
  buildFranchiseeLeagueRows,
  MonthlyCommissionSummary,
  FranchiseeLeagueRow,
} from './commission-utils';
import { CommissionKpiCards } from './commission-kpi-cards';
import { MonthOnMonthTrend } from './month-on-month-trend';
import { FranchiseeLeagueTable } from './franchisee-league-table';
import { ItemizedBillsTable } from './itemized-bills-table';
import { exportItemizedBillsCsv } from './commission-export';

export default function FranchiseeCommissionClient() {
  const { user, userProfile, isSuperAdmin, loading: authLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const retryCountRef = React.useRef(0);
  const [allBills, setAllBills] = useState<FranchiseeBill[]>([]);
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedFranchisee, setSelectedFranchisee] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'overview' | 'bills' | 'league'>('overview');
  const [isCapped, setIsCapped] = useState<boolean>(false);
  const [totalMatchingBills, setTotalMatchingBills] = useState<number>(0);
  const [serverHistoricalSeries, setServerHistoricalSeries] = useState<MonthlyCommissionSummary[]>([]);
  const [serverLeagueRows, setServerLeagueRows] = useState<FranchiseeLeagueRow[]>([]);
  const [serverCommissionSummary, setServerCommissionSummary] = useState<MonthlyCommissionSummary | null>(null);

  // Determine whether this user should be scoped as a Franchisee or a Finance Manager
  const isFinanceStaff = useMemo(() => {
    return canAccessAccountingAndFinance(userProfile, isSuperAdmin, user?.uid);
  }, [userProfile, isSuperAdmin, user?.uid]);

  const isFranchisee = useMemo(() => {
    return isFranchiseeRole(userProfile) || Boolean(userProfile?.franchiseeId);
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

  // Franchisee view mode is true if user is a franchisee and not accessing via SuperAdmin full bypass
  const isFranchiseeView = useMemo(() => {
    if (isSuperAdmin && !isFranchiseeRole(userProfile)) return false;
    return isFranchisee;
  }, [isSuperAdmin, userProfile, isFranchisee]);

  // Effective franchisee filter: locked if franchisee, selectable if finance staff
  const effectiveFranchiseeFilter = useMemo(() => {
    if (isFranchiseeView && userFranchiseeId) {
      return String(userFranchiseeId).trim();
    }
    return selectedFranchisee;
  }, [isFranchiseeView, userFranchiseeId, selectedFranchisee]);

  // Fetch Bills from Accounting API
  const loadBillsData = useCallback(
    async (force = false, monthOverride?: string, franOverride?: string) => {
      try {
        if (force) {
          setIsRefreshing(true);
        } else {
          setLoading(true);
        }
        setLoadError(null);

        const activeFran =
          franOverride !== undefined
            ? franOverride
            : isFranchiseeView && userFranchiseeId
            ? String(userFranchiseeId).trim()
            : selectedFranchisee;

        const activeMonth =
          monthOverride !== undefined ? monthOverride : selectedMonth || 'all';

        const params = new URLSearchParams({
          refresh: force ? '1' : '0',
          month: activeMonth,
          franchiseeId: activeFran,
          status: 'all',
        });

        const res = await fetch(`/api/accounting/overview?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          throw new Error(`Failed to load bills data (${res.status})`);
        }
        const json = await res.json();

        if (json.success && Array.isArray(json.bills)) {
          retryCountRef.current = 0;
          const validBills: FranchiseeBill[] = json.bills;
          setAllBills(validBills);
          setIsCapped(Boolean(json.isCapped));
          setTotalMatchingBills(Number(json.totalMatchingBills || validBills.length));

          if (Array.isArray(json.historicalSeries)) {
            setServerHistoricalSeries(json.historicalSeries);
          }
          if (Array.isArray(json.leagueRows)) {
            setServerLeagueRows(json.leagueRows);
          }
          if (json.commissionSummary) {
            setServerCommissionSummary(json.commissionSummary);
          }

          // Derive available billing months
          let sortedMonths: string[] = [];
          if (Array.isArray(json.availableMonths) && json.availableMonths.length > 0) {
            sortedMonths = json.availableMonths;
          } else {
            const monthSet = new Set<string>();
            validBills.forEach((b) => {
              if (b.billingMonth && /^\d{4}-\d{2}$/.test(b.billingMonth)) {
                monthSet.add(b.billingMonth);
              }
            });
            sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
          }
          setAvailableMonths(sortedMonths);

          // Default selected month to the latest available month if not already selected
          setSelectedMonth((prev) => {
            if (prev && (prev === 'all' || sortedMonths.includes(prev))) {
              return prev;
            }
            return sortedMonths[0] || 'all';
          });
        } else if (!json.success) {
          throw new Error(json.error || 'Failed to retrieve bills data');
        }
      } catch (err: any) {
        console.error('[FranchiseeCommission] Error loading bills:', err);
        // Auto-retry up to 2 times (handles dev server initial compilation / hot reload)
        if (retryCountRef.current < 2) {
          retryCountRef.current += 1;
          setTimeout(() => {
            loadBillsData(false, monthOverride, franOverride);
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
      }
    },
    [isFranchiseeView, userFranchiseeId, selectedFranchisee, selectedMonth]
  );

  useEffect(() => {
    if (!authLoading) {
      loadBillsData(false);
    }
  }, [authLoading, loadBillsData]);

  // If franchisee view, lock selectedFranchisee
  useEffect(() => {
    if (isFranchiseeView && userFranchiseeId) {
      setSelectedFranchisee(String(userFranchiseeId));
    }
  }, [isFranchiseeView, userFranchiseeId]);

  // Compute metrics for the active month and filter
  const currentSummary = useMemo(() => {
    if (serverCommissionSummary && serverCommissionSummary.month === selectedMonth) {
      return serverCommissionSummary;
    }
    return computeMonthlyCommissionSummary(allBills, selectedMonth, effectiveFranchiseeFilter);
  }, [serverCommissionSummary, allBills, selectedMonth, effectiveFranchiseeFilter]);

  // Compute historical MoM series
  const historicalSeries = useMemo(() => {
    if (serverHistoricalSeries.length > 0) {
      return serverHistoricalSeries;
    }
    return buildHistoricalMoMSeries(allBills, effectiveFranchiseeFilter);
  }, [serverHistoricalSeries, allBills, effectiveFranchiseeFilter]);

  // Compute Franchisee League rows (for Finance Managers)
  const leagueRows = useMemo(() => {
    if (serverLeagueRows.length > 0) {
      return serverLeagueRows;
    }
    return buildFranchiseeLeagueRows(allBills, selectedMonth);
  }, [serverLeagueRows, allBills, selectedMonth]);

  // Filter bills for the itemized bills table
  const filteredBills = useMemo(() => {
    return allBills.filter((b) => {
      if (b.status === 'Voided') return false;
      if (selectedMonth !== 'all' && b.billingMonth !== selectedMonth) return false;
      if (effectiveFranchiseeFilter !== 'all') {
        const match =
          String(b.franchiseeId || '').trim() === effectiveFranchiseeFilter ||
          String(b.franchiseeName || '').trim().toLowerCase() ===
            effectiveFranchiseeFilter.trim().toLowerCase();
        if (!match) return false;
      }
      return true;
    });
  }, [allBills, selectedMonth, effectiveFranchiseeFilter]);

  // Selected franchisee name label
  const selectedFranchiseeLabel = useMemo(() => {
    if (effectiveFranchiseeFilter === 'all') return 'All Franchisees (Network)';
    const match = allBills.find(
      (b) =>
        String(b.franchiseeId) === effectiveFranchiseeFilter ||
        String(b.franchiseeName).toLowerCase() === effectiveFranchiseeFilter.toLowerCase()
    );
    return match?.franchiseeName || userFranchiseeName || effectiveFranchiseeFilter;
  }, [effectiveFranchiseeFilter, allBills, userFranchiseeName]);

  const handleSelectFranchiseeFromLeague = (franId: string) => {
    setSelectedFranchisee(franId);
    setActiveTab('bills');
    loadBillsData(false, selectedMonth, franId);
  };

  if (authLoading || loading) {
    return <FullScreenLoader />;
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Top Banner: Finance Staff Link to Accounting */}
      {isFinanceStaff && !isFranchiseeView && (
        <div className="bg-white/90 backdrop-blur-xs rounded-2xl border border-slate-200/80 p-3.5 px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs shadow-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <span className="h-2 w-2 rounded-full bg-[#095c7b] shrink-0" />
            <span>
              <strong>Franchisee Commission</strong> is dedicated to month-on-month commission reporting and remittance.
            </span>
          </div>
          <Link
            href="/admin/financial-dashboard"
            className="inline-flex items-center gap-1.5 font-semibold text-[#095c7b] hover:text-[#07475f] transition-colors shrink-0"
          >
            <span>Go to General Ledger &amp; Accounting</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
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
              loadBillsData(true);
            }}
            className="h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry Connection
          </Button>
        </div>
      )}

      {/* Hero Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="h-12 w-12 rounded-2xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
            <Receipt className="h-6 w-6 text-[#095c7b]" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                Franchisee Commission
              </h1>
              <Badge
                variant="outline"
                className="bg-[#095c7b]/5 text-[#095c7b] border-[#095c7b]/20 text-xs font-semibold"
              >
                {isFranchiseeView ? 'Franchisee Remittance Statement' : 'Network Payout & Margins'}
              </Badge>
              {isFranchiseeView && (
                <Badge
                  variant="outline"
                  className="bg-emerald-50 text-emerald-800 border-emerald-300 text-xs font-semibold"
                >
                  {userFranchiseeName}
                </Badge>
              )}
            </div>
            <p className="text-sm text-slate-600 mt-1 max-w-3xl">
              {isFranchiseeView
                ? 'Month-on-month breakdown of your franchisee commission earnings, settled cash disbursements, pipeline customer invoices, and remittance statements.'
                : 'Month-on-month reporting of franchise network commissions, cash realization velocity, customer sales, and MailPlus retained margins.'}
            </p>
          </div>
        </div>

        {/* Global Header Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              exportItemizedBillsCsv(
                filteredBills,
                formatBillingMonth(selectedMonth),
                selectedFranchiseeLabel
              )
            }
            className="h-9 bg-white border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold gap-1.5 shadow-xs cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-[#095c7b]" />
            Export Statement CSV
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => loadBillsData(true)}
            disabled={isRefreshing || loading}
            className="h-9 bg-white border-slate-200 text-slate-700 hover:bg-slate-50 text-xs gap-1.5 shadow-xs cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                isRefreshing ? 'animate-spin text-[#095c7b]' : 'text-slate-500'
              }`}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Persistent Filter & Period Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          {/* Segmented Pill Navigation */}
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/90 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Overview &amp; MoM Trends</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('bills')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                activeTab === 'bills'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Itemized Customer Bills</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  activeTab === 'bills'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {filteredBills.length}
              </span>
            </button>

            {!isFranchiseeView && (
              <button
                type="button"
                onClick={() => setActiveTab('league')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                  activeTab === 'league'
                    ? 'bg-[#095c7b] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>Franchise Network League</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                    activeTab === 'league'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {leagueRows.length}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
            <span>Period:</span>
            <span className="font-bold text-slate-800">
              {formatBillingMonth(selectedMonth)}
            </span>
          </div>
        </div>

        {/* Filter Controls Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {/* Month Selector */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="h-3 w-3 text-[#095c7b]" />
              Billing Month
            </label>
            <Select
              value={selectedMonth}
              onValueChange={(m) => {
                setSelectedMonth(m);
                loadBillsData(false, m, effectiveFranchiseeFilter);
              }}
            >
              <SelectTrigger className="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white">
                <SelectValue placeholder="Select Month..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Billing Months (Cumulative)</SelectItem>
                {availableMonths.map((m) => (
                  <SelectItem key={m} value={m}>
                    {formatBillingMonth(m)} ({m})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Franchisee Selector */}
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
              <Building2 className="h-3 w-3 text-[#095c7b]" />
              Franchise Territory
            </label>
            {isFranchiseeView ? (
              <div className="h-9 px-3 text-xs bg-slate-100 border border-slate-200 rounded-md flex items-center justify-between text-slate-800 font-semibold">
                <span>{userFranchiseeName}</span>
                <span className="text-[10px] font-mono text-slate-500">
                  ID: {userFranchiseeId || 'Scoped'}
                </span>
              </div>
            ) : (
              <FranchiseeSelect
                value={selectedFranchisee}
                onValueChange={(f) => {
                  setSelectedFranchisee(f);
                  loadBillsData(false, selectedMonth, f);
                }}
                includeAllOption={true}
                allOptionLabel="All Franchisees (Network-Wide)"
                allOptionValue="all"
                triggerClassName="h-9 text-xs bg-slate-50/80 border-slate-200 focus:bg-white"
              />
            )}
          </div>

          {/* Quick Scope Reset */}
          <div className="flex items-end">
            {selectedFranchisee !== 'all' && !isFranchiseeView && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectedFranchisee('all');
                  loadBillsData(false, selectedMonth, 'all');
                }}
                className="h-9 text-xs text-slate-600 hover:text-slate-900"
              >
                Reset to All Franchisees
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Cards Section */}
      <CommissionKpiCards
        summary={currentSummary}
        isFranchiseeView={isFranchiseeView}
        selectedMonth={selectedMonth}
        franchiseeName={selectedFranchiseeLabel}
      />

      {/* Active Tab View */}
      {activeTab === 'overview' && (
        <MonthOnMonthTrend
          series={historicalSeries}
          selectedMonth={selectedMonth}
          onSelectMonth={(m) => {
            setSelectedMonth(m);
            loadBillsData(false, m, effectiveFranchiseeFilter);
          }}
          isFranchiseeView={isFranchiseeView}
        />
      )}

      {activeTab === 'bills' && (
        <ItemizedBillsTable
          bills={filteredBills}
          selectedMonthLabel={formatBillingMonth(selectedMonth)}
          franchiseeName={selectedFranchiseeLabel}
          isFranchiseeView={isFranchiseeView}
          isCapped={isCapped}
          totalMatchingBills={totalMatchingBills}
        />
      )}

      {activeTab === 'league' && !isFranchiseeView && (
        <FranchiseeLeagueTable
          rows={leagueRows}
          selectedMonth={selectedMonth}
          selectedMonthLabel={formatBillingMonth(selectedMonth)}
          onSelectFranchisee={handleSelectFranchiseeFromLeague}
        />
      )}
    </div>
  );
}

