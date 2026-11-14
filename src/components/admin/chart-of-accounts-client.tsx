'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import {
  RefreshCw,
  BookOpen,
  Receipt,
  Package,
  Search,
  Plus,
  Download,
  Layers,
  Loader2,
  CheckCircle2,
  DollarSign,
  X,
  FileText,
  ChevronRight,
  TrendingUp,
  Landmark,
  ShieldCheck,
  Building2,
  Filter,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useStagedFilters } from '@/hooks/use-staged-filters';
import { ApplyFiltersButton, onFilterKeyDown } from '@/components/ui/apply-filters-button';
import { FullScreenLoader } from '@/components/ui/loader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { SearchableSelect, SearchableSelectItem } from '@/components/ui/searchable-select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

async function parseJsonResponse(res: Response, fallbackError: string): Promise<any> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    const snippet = text.trim().slice(0, 160);
    throw new Error(
      snippet
        ? `Server returned ${res.status || 'error'}: ${snippet}`
        : `${fallbackError} (HTTP ${res.status})`
    );
  }
}
import {
  type GLJournalEntry,
  type ChartOfAccountDoc,
  type GLAccountType,
  type NormalBalanceSide,
  DEFAULT_CHART_OF_ACCOUNTS,
} from '@/lib/accounting-types';

interface AccountBalanceRow extends ChartOfAccountDoc {
  totalDebit: number;
  totalCredit: number;
  netBalance: number;
  transactionCount: number;
}

const INITIAL_ACCOUNT_ROWS: AccountBalanceRow[] = DEFAULT_CHART_OF_ACCOUNTS.map((acc) => ({
  ...acc,
  totalDebit: 0,
  totalCredit: 0,
  netBalance: 0,
  transactionCount: 0,
}));

interface GLSummary {
  totalDebits: number;
  totalCredits: number;
  trialBalanceVariance: number;
  isBalanced: boolean;
  totalAssets: number;
  totalLiabilities: number;
  totalRevenue: number;
  totalExpenses: number;
  netOperatingIncome: number;
  totalJournalEntriesCount: number;
  activeAccountsCount: number;
}

function formatCurrency(val: number | undefined | null): string {
  const num = Number(val || 0);
  return `$${num.toLocaleString('en-AU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const COA_CACHE_STORAGE_KEY = 'prospectplus_coa_cache_v2';

export default function ChartOfAccountsClient() {
  const { toast } = useToast();
  const { user } = useAuth();

  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isFetchingJournals, setIsFetchingJournals] = useState<boolean>(false);
  const [isSyncingBackfill, setIsSyncingBackfill] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');

  // Active view: 'coa' (Chart of Accounts & Trial Balance) or 'gl' (General Ledger Journal Entries)
  const [activeTab, setActiveTab] = useState<'coa' | 'gl'>('coa');

  // Staged Filters
  const {
    draftFilters,
    appliedFilters,
    updateDraftFilter,
    applyFilters,
    resetFilters,
    hasUnappliedFilters,
    hasActiveFilters: hasStagedActiveFilters,
  } = useStagedFilters({
    selectedMonth: 'all',
    selectedClassification: 'all',
    searchQuery: '',
    selectedGlAccountFilter: 'all',
  });
  const {
    selectedMonth,
    selectedClassification,
    searchQuery,
    selectedGlAccountFilter,
  } = appliedFilters;

  // Data state
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [accountBalances, setAccountBalances] = useState<AccountBalanceRow[]>(INITIAL_ACCOUNT_ROWS);
  const [journalEntries, setJournalEntries] = useState<GLJournalEntry[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [glSummary, setGlSummary] = useState<GLSummary>({
    totalDebits: 0,
    totalCredits: 0,
    trialBalanceVariance: 0,
    isBalanced: true,
    totalAssets: 0,
    totalLiabilities: 0,
    totalRevenue: 0,
    totalExpenses: 0,
    netOperatingIncome: 0,
    totalJournalEntriesCount: 0,
    activeAccountsCount: 0,
  });

  // Add Custom Account Modal
  const [isAccountModalOpen, setIsAccountModalOpen] = useState<boolean>(false);
  const [newAccountForm, setNewAccountForm] = useState<{
    code: string;
    name: string;
    type: GLAccountType;
    normalBalance: NormalBalanceSide;
    category: string;
    description: string;
  }>({
    code: '',
    name: '',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: '',
  });
  const [isSavingAccount, setIsSavingAccount] = useState<boolean>(false);

  const loadAccountingData = useCallback(
    async (silent = false, fetchJournals = false) => {
      if (silent) setIsRefreshing(true);
      else setLoading(true);
      if (fetchJournals) setIsFetchingJournals(true);
      setLoadError(null);

      try {
        const shouldIncludeJournals = fetchJournals || activeTab === 'gl';
        const params = new URLSearchParams({
          month: selectedMonth,
          franchiseeId: 'all',
          status: 'all',
          includeBills: 'false',
          mode: 'coa',
          includeJournals: shouldIncludeJournals ? 'true' : 'false',
        });
        if (silent) {
          params.set('refresh', '1');
        }
        const res = await fetch(`/api/accounting/overview?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = await parseJsonResponse(res, 'Failed to load accounting data');
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load accounting data');
        }

        setAvailableMonths(data.availableMonths || []);
        if (Array.isArray(data.accountBalances) && data.accountBalances.length > 0) {
          setAccountBalances(data.accountBalances);
        }
        if (shouldIncludeJournals && Array.isArray(data.journalEntries)) {
          setJournalEntries(data.journalEntries);
        }

        if (data.glSummary) {
          setGlSummary(data.glSummary);
        } else {
          // Fallback calculation from accountBalances
          const balances: AccountBalanceRow[] = data.accountBalances || [];
          const drSum = balances.reduce((sum, a) => sum + (a.totalDebit || 0), 0);
          const crSum = balances.reduce((sum, a) => sum + (a.totalCredit || 0), 0);
          const variance = Math.abs(drSum - crSum);

          let assets = 0;
          let liabilities = 0;
          let revenue = 0;
          let expenses = 0;

          balances.forEach((a) => {
            if (a.type === 'Asset') assets += a.netBalance;
            else if (a.type === 'Liability') liabilities += a.netBalance;
            else if (a.type === 'Revenue') revenue += a.netBalance;
            else if (a.type === 'Expense') expenses += a.netBalance;
          });

          setGlSummary({
            totalDebits: Number(drSum.toFixed(2)),
            totalCredits: Number(crSum.toFixed(2)),
            trialBalanceVariance: Number(variance.toFixed(2)),
            isBalanced: variance < 0.05,
            totalAssets: Number(assets.toFixed(2)),
            totalLiabilities: Number(liabilities.toFixed(2)),
            totalRevenue: Number(revenue.toFixed(2)),
            totalExpenses: Number(expenses.toFixed(2)),
            netOperatingIncome: Number((revenue - expenses).toFixed(2)),
            totalJournalEntriesCount: (data.journalEntries || []).length,
            activeAccountsCount: balances.filter((a) => a.transactionCount > 0).length,
          });
        }

        // Cache in sessionStorage for instant return visits
        try {
          sessionStorage.setItem(
            COA_CACHE_STORAGE_KEY,
            JSON.stringify({
              timestamp: Date.now(),
              accountBalances: data.accountBalances,
              glSummary: data.glSummary,
              availableMonths: data.availableMonths,
              journalEntries: shouldIncludeJournals ? data.journalEntries : undefined,
            })
          );
        } catch { }

        const now = new Date();
        const formatTime = now.toLocaleTimeString('en-AU', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        });
        const formatDate = `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`;
        setLastUpdated(`${formatDate} at ${formatTime.toLowerCase()}`);
      } catch (err: any) {
        console.error('Failed to load accounting overview:', err);
        setLoadError(err?.message || 'Could not fetch accounting data from server.');
        toast({
          variant: 'destructive',
          title: 'Failed to load General Ledger',
          description: err?.message || 'Could not fetch accounting data.',
        });
      } finally {
        setLoading(false);
        setIsRefreshing(false);
        setIsFetchingJournals(false);
      }
    },
    [selectedMonth, activeTab, toast]
  );

  const hasHydratedRef = React.useRef(false);

  useEffect(() => {
    if (!hasHydratedRef.current && selectedMonth === 'all') {
      hasHydratedRef.current = true;
      try {
        const cachedRaw = sessionStorage.getItem(COA_CACHE_STORAGE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached && Array.isArray(cached.accountBalances) && cached.accountBalances.length > 0) {
            setAccountBalances(cached.accountBalances);
            if (cached.glSummary) setGlSummary(cached.glSummary);
            if (Array.isArray(cached.availableMonths)) setAvailableMonths(cached.availableMonths);
            if (Array.isArray(cached.journalEntries)) setJournalEntries(cached.journalEntries);
            setLoading(false);
            // Silent background revalidation without blocking UI
            loadAccountingData(true, false);
            return;
          }
        }
      } catch { }
    }
    loadAccountingData(false, false);
  }, [selectedMonth, loadAccountingData]);

  // Search & Type-filtered Account Balances
  const filteredAccountBalances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accountBalances.filter((a) => {
      if (selectedClassification !== 'all' && a.type !== selectedClassification) {
        return false;
      }
      if (!q) return true;
      return (
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.type.toLowerCase().includes(q) ||
        (a.description && a.description.toLowerCase().includes(q))
      );
    });
  }, [accountBalances, searchQuery, selectedClassification]);

  // Search & Account-filtered Journal Entries
  const filteredJournalEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return journalEntries.filter((je) => {
      if (selectedGlAccountFilter !== 'all') {
        const hasAccount = (je.lines || []).some(
          (l) => l.accountCode === selectedGlAccountFilter
        );
        if (!hasAccount) return false;
      }
      if (!q) return true;
      return (
        je.entryNumber?.toLowerCase().includes(q) ||
        je.linkedInvoiceId?.toLowerCase().includes(q) ||
        je.linkedBillId?.toLowerCase().includes(q) ||
        je.customerName?.toLowerCase().includes(q) ||
        je.franchiseeName?.toLowerCase().includes(q) ||
        je.description?.toLowerCase().includes(q) ||
        (je.lines || []).some(
          (l) =>
            l.accountCode.toLowerCase().includes(q) ||
            l.accountName.toLowerCase().includes(q) ||
            l.memo?.toLowerCase().includes(q)
        )
      );
    });
  }, [journalEntries, selectedGlAccountFilter, searchQuery]);

  const handleSyncBackfill = async () => {
    setIsSyncingBackfill(true);
    try {
      const res = await fetch('/api/accounting/backfill', {
        method: 'POST',
      });
      const data = await parseJsonResponse(res, 'Sync failed');
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Sync failed');
      }
      toast({
        title: 'General Ledger Synchronized',
        description: data.message || 'GL journal transactions and trial balances successfully synchronized.',
      });
      await loadAccountingData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Synchronization Failed',
        description: err?.message || 'Could not synchronize General Ledger.',
      });
    } finally {
      setIsSyncingBackfill(false);
    }
  };

  const handleSaveAccountCode = async () => {
    if (!newAccountForm.code.trim() || !newAccountForm.name.trim()) {
      toast({
        variant: 'destructive',
        title: 'Missing Fields',
        description: 'Account Code and Account Name are required.',
      });
      return;
    }
    setIsSavingAccount(true);
    try {
      const res = await fetch('/api/accounting/chart-of-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newAccountForm),
      });
      const data = await parseJsonResponse(res, 'Failed to save account');
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save account');
      }
      toast({
        title: 'Account Code Saved',
        description: `Account ${newAccountForm.code} - ${newAccountForm.name} added to Chart of Accounts.`,
      });
      setIsAccountModalOpen(false);
      setNewAccountForm({
        code: '',
        name: '',
        type: 'Revenue',
        normalBalance: 'Credit',
        category: 'Operating Revenue',
        description: '',
      });
      await loadAccountingData(true);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Failed to Save Account',
        description: err?.message || 'Could not save account code.',
      });
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handleExportCsv = () => {
    if (activeTab === 'coa') {
      const headers = [
        'Account Code',
        'Account Name',
        'Type',
        'Category',
        'Normal Balance',
        'Total Debits DR ($)',
        'Total Credits CR ($)',
        'Net Balance ($)',
        'Journal Entries Count',
      ];
      const rows = filteredAccountBalances.map((a) => [
        `"${a.code}"`,
        `"${(a.name || '').replace(/"/g, '""')}"`,
        `"${a.type}"`,
        `"${a.category}"`,
        `"${a.normalBalance}"`,
        a.totalDebit.toFixed(2),
        a.totalCredit.toFixed(2),
        a.netBalance.toFixed(2),
        a.transactionCount,
      ]);
      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mailplus-chart-of-accounts-${selectedMonth}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const headers = [
        'Entry Number',
        'Date',
        'Billing Month',
        'Event Type',
        'Description',
        'Account Code',
        'Account Name',
        'Line Memo',
        'Debit DR ($)',
        'Credit CR ($)',
      ];
      const rows: string[][] = [];
      filteredJournalEntries.forEach((je) => {
        (je.lines || []).forEach((line) => {
          rows.push([
            `"${je.entryNumber}"`,
            `"${je.entryDate}"`,
            `"${je.billingMonth}"`,
            `"${je.eventType}"`,
            `"${(je.description || '').replace(/"/g, '""')}"`,
            `"${line.accountCode}"`,
            `"${(line.accountName || '').replace(/"/g, '""')}"`,
            `"${(line.memo || '').replace(/"/g, '""')}"`,
            (line.debit || 0).toFixed(2),
            (line.credit || 0).toFixed(2),
          ]);
        });
      });
      const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mailplus-general-ledger-journal-entries-${selectedMonth}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const hasActiveFilters = hasStagedActiveFilters;

  const handleResetFilters = () => {
    resetFilters();
  };

  const handleDrilldownAccount = (code: string) => {
    applyFilters((prev) => ({ ...prev, selectedGlAccountFilter: code }));
    setActiveTab('gl');
    if (journalEntries.length === 0) {
      loadAccountingData(true, true);
    }
  };

  const getTypeBadgeStyle = (type: string) => {
    switch (type) {
      case 'Asset':
        return 'bg-sky-50 text-sky-800 border-sky-200/80';
      case 'Liability':
        return 'bg-amber-50 text-amber-800 border-amber-200/80';
      case 'Equity':
        return 'bg-slate-100 text-slate-800 border-slate-200/80';
      case 'Revenue':
        return 'bg-emerald-50 text-emerald-800 border-emerald-200/80';
      case 'Expense':
        return 'bg-rose-50 text-rose-800 border-rose-200/80';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  if (loading) {
    return (
      <FullScreenLoader
        message="Loading Chart of Accounts & General Ledger..."
        steps={[
          'Verifying security & permissions',
          'Connecting to Cloud Firestore',
          'Loading Chart of Accounts & General Ledger',
        ]}
      />
    );
  }

  if (loadError && journalEntries.length === 0 && glSummary.totalDebits === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[65vh] p-6 bg-[#d0dfcd]">
        <div className="bg-white rounded-2xl border border-rose-200 shadow-md p-8 sm:p-12 max-w-md w-full text-center space-y-5">
          <div className="h-16 w-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
            <AlertTriangle className="h-8 w-8" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-900">
              Failed to Load General Ledger
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {loadError}
            </p>
          </div>
          <div className="pt-2">
            <Button
              onClick={() => loadAccountingData()}
              className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-semibold px-5 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 mr-2" />
              Retry Loading
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 w-full max-w-7xl mx-auto pb-16 bg-[#d0dfcd]">
      {/* Top Hero Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6 space-y-4">
        {/* Hero Title & Actions */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 flex-1 min-w-0">
            <div className="h-12 w-12 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center shrink-0 mt-0.5">
              <BookOpen className="h-6 w-6 text-[#095c7b]" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
                  Chart of Accounts &amp; General Ledger
                </h1>
                <Badge
                  variant="outline"
                  className="bg-emerald-50 text-emerald-800 border-emerald-200 text-xs font-semibold px-2.5 py-0.5 rounded-full"
                >
                  <ShieldCheck className="w-3.5 h-3.5 mr-1 text-emerald-600 inline" />
                  Double-Entry Ledger
                </Badge>
                {lastUpdated && (
                  <span className="text-[11px] text-slate-500 font-mono hidden sm:inline">
                    &bull; Synced {lastUpdated}
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-1.5 max-w-3xl leading-relaxed">
                Official double-entry trial balance, account classifications, and journal audit ledger for MailPlus Australia.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadAccountingData(true, activeTab === 'gl')}
              disabled={isRefreshing || loading}
              className="h-9 bg-white border-slate-200 text-slate-700 hover:bg-slate-50 text-xs gap-1.5 cursor-pointer font-medium"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#095c7b]' : 'text-slate-500'
                  }`}
              />
              Refresh
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncBackfill}
              disabled={isSyncingBackfill}
              className="h-9 bg-white border-[#095c7b]/30 text-[#095c7b] hover:bg-[#095c7b]/5 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              {isSyncingBackfill ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5" />
              )}
              Sync &amp; Rebuild GL
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAccountModalOpen(true)}
              className="h-9 bg-white border-slate-200 text-slate-800 hover:bg-slate-50 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[#095c7b]" />
              Add Account Code
            </Button>

            <Button
              size="sm"
              onClick={handleExportCsv}
              className="h-9 bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-semibold gap-1.5 shadow-xs cursor-pointer px-3.5"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        </div>
      </div>

      {/* Error Banner with Retry */}
      {loadError && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between text-xs text-rose-800 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <div>
              <span className="font-semibold">Unable to refresh live ledger: </span>
              <span>{loadError}</span>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadAccountingData()}
            className="h-8 text-xs bg-white text-rose-900 border-rose-300 hover:bg-rose-100 font-semibold cursor-pointer shrink-0 ml-3"
          >
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Retry
          </Button>
        </div>
      )}

      {/* Row 1: General Ledger Financial Telemetry KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Total Assets (DR) */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-sky-800">
              Total Assets (DR 1000s)
            </span>
            <div className="h-8 w-8 rounded-lg bg-sky-50 border border-sky-200/60 flex items-center justify-center">
              <Landmark className="h-4 w-4 text-sky-700" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 tabular-nums">
              {formatCurrency(glSummary.totalAssets)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Bank, Clearing &amp; Accounts Receivable
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Operating Accounts:</span>
            <span className="font-mono font-bold text-sky-700">1100 / 1110 / 1200</span>
          </div>
        </div>

        {/* KPI 2: Total Operating Revenue (CR) */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-emerald-800">
              Operating Revenue (CR 4000s)
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 border border-emerald-200/60 flex items-center justify-center">
              <TrendingUp className="h-4 w-4 text-emerald-700" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight text-emerald-700 tabular-nums">
              {formatCurrency(glSummary.totalRevenue)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Postal, Delivery &amp; Service Logistics
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Revenue Classification:</span>
            <span className="font-mono font-bold text-emerald-700">4100..4900</span>
          </div>
        </div>

        {/* KPI 3: Franchisee Direct Cost (DR) */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-amber-900">
              Franchisee Commissions (DR 5000s)
            </span>
            <div className="h-8 w-8 rounded-lg bg-amber-50 border border-amber-200/60 flex items-center justify-center">
              <Receipt className="h-4 w-4 text-amber-700" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tracking-tight text-slate-900 tabular-nums">
              {formatCurrency(glSummary.totalExpenses)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Direct Franchisee Service Commissions (COGS)
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Net Operating Margin:</span>
            <span className="font-mono font-bold text-[#095c7b]">
              {formatCurrency(glSummary.netOperatingIncome)}
            </span>
          </div>
        </div>

        {/* KPI 4: Trial Balance Status */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider uppercase text-slate-600">
              Trial Balance Status
            </span>
            <div
              className={`h-8 w-8 rounded-lg flex items-center justify-center ${glSummary.isBalanced
                  ? 'bg-emerald-50 border border-emerald-200/60 text-emerald-700'
                  : 'bg-rose-50 border border-rose-200/60 text-rose-700'
                }`}
            >
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3">
            <div className="flex items-center gap-2">
              <div
                className={`text-2xl font-bold font-mono tracking-tight tabular-nums ${glSummary.isBalanced ? 'text-emerald-700' : 'text-rose-700'
                  }`}
              >
                {glSummary.isBalanced ? 'Balanced' : 'Out of Balance'}
              </div>
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono">
              DR {formatCurrency(glSummary.totalDebits)} &bull; CR {formatCurrency(glSummary.totalCredits)}
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-3 pt-2.5 border-t border-slate-100 flex justify-between items-center">
            <span>Trial Balance Variance:</span>
            <span
              className={`font-mono font-bold ${glSummary.isBalanced ? 'text-emerald-700' : 'text-rose-700'
                }`}
            >
              {formatCurrency(glSummary.trialBalanceVariance)}
            </span>
          </div>
        </div>
      </div>

      {/* Segmented View Switcher & Filter Toolbar Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('coa')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'coa'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Chart of Accounts &amp; Trial Balance</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeTab === 'coa'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-700'
                  }`}
              >
                {filteredAccountBalances.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('gl');
                if (journalEntries.length === 0) {
                  loadAccountingData(true, true);
                }
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${activeTab === 'gl'
                  ? 'bg-[#095c7b] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>General Ledger Journal Entries</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeTab === 'gl'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 text-slate-700'
                  }`}
              >
                {filteredJournalEntries.length}
              </span>
            </button>
          </div>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetFilters}
              className="h-8 text-xs text-slate-600 hover:text-slate-900 gap-1 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear Filters
            </Button>
          )}
        </div>

        {/* Filter Controls Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <Input
              placeholder="Search Account #, Name, Memo, Reference..."
              value={draftFilters.searchQuery}
              onChange={(e) => updateDraftFilter('searchQuery', e.target.value)}
              onKeyDown={(e) => onFilterKeyDown(e, () => applyFilters())}
              className="pl-9 h-9 text-xs bg-slate-50/60 border-slate-200 focus:bg-white"
            />
          </div>

          <SearchableSelect
            value={draftFilters.selectedMonth}
            onValueChange={(val) => updateDraftFilter('selectedMonth', val)}
            placeholder="All Billing Months"
            searchPlaceholder="Search billing month..."
            triggerClassName="h-9 text-xs bg-slate-50/60 border-slate-200"
          >
            <SearchableSelectItem value="all">All Billing Months (Cumulative)</SearchableSelectItem>
            {availableMonths.map((m) => (
              <SearchableSelectItem key={m} value={m}>
                {m}
              </SearchableSelectItem>
            ))}
          </SearchableSelect>

          <SearchableSelect
            value={draftFilters.selectedClassification}
            onValueChange={(val) => updateDraftFilter('selectedClassification', val)}
            placeholder="All Account Types"
            searchPlaceholder="Search classification..."
            triggerClassName="h-9 text-xs bg-slate-50/60 border-slate-200"
          >
            <SearchableSelectItem value="all">All Classifications</SearchableSelectItem>
            <SearchableSelectItem value="Asset">Assets (1000s)</SearchableSelectItem>
            <SearchableSelectItem value="Liability">Liabilities (2000s)</SearchableSelectItem>
            <SearchableSelectItem value="Revenue">Revenue (4000s)</SearchableSelectItem>
            <SearchableSelectItem value="Expense">Expenses (5000s)</SearchableSelectItem>
            <SearchableSelectItem value="Equity">Equity (3000s)</SearchableSelectItem>
          </SearchableSelect>

          <div className="flex justify-end">
            <ApplyFiltersButton
              onApply={() => applyFilters()}
              onReset={handleResetFilters}
              hasUnappliedFilters={hasUnappliedFilters}
              hasActiveFilters={hasActiveFilters}
              isLoading={loading || isRefreshing}
              showPendingHint
            />
          </div>
        </div>
      </div>

      {/* Main View 1: Chart of Accounts & Trial Balance */}
      {activeTab === 'coa' && (
        <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-bold text-slate-900">
                Chart of Accounts &amp; Trial Balance Directory
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Lining trial balance showing exactly where revenue is recognized (<code className="font-mono text-[#095c7b]">4100–4900</code>),
                liabilities and payables (<code className="font-mono text-[#095c7b]">2100..2210</code>), receivables (<code className="font-mono text-[#095c7b]">1200</code>),
                and direct commission expenses (<code className="font-mono text-[#095c7b]">5100</code>). Click any row to drill down into its journal entries.
              </CardDescription>
            </div>
            <div className="text-xs text-slate-500 font-mono shrink-0">
              Showing {filteredAccountBalances.length} Accounts
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                    <th className="py-3 px-4 w-28">Account #</th>
                    <th className="py-3 px-4 min-w-[220px]">Account Name</th>
                    <th className="py-3 px-4">Classification</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-3 text-center">Normal Side</th>
                    <th className="py-3 px-4 text-right font-mono">Total Debits (DR)</th>
                    <th className="py-3 px-4 text-right font-mono">Total Credits (CR)</th>
                    <th className="py-3 px-4 text-right font-mono">Net Balance</th>
                    <th className="py-3 px-3 text-center">Entries</th>
                    <th className="py-3 px-4 text-center">Drilldown</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && accountBalances.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-16 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2.5">
                          <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" />
                          <span className="text-xs font-semibold text-slate-700">
                            Loading Chart of Accounts &amp; General Ledger...
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Reconciling double-entry postings, trial balances, and account classifications
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : filteredAccountBalances.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-500">
                        No accounts match the current search or classification filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAccountBalances.map((acc) => {
                      const isDrilldown = selectedGlAccountFilter === acc.code;
                      return (
                        <tr
                          key={acc.code}
                          onClick={() => handleDrilldownAccount(acc.code)}
                          className={`cursor-pointer transition-colors group ${isDrilldown
                              ? 'bg-[#095c7b]/10 font-semibold'
                              : 'hover:bg-slate-50/80'
                            }`}
                        >
                          <td className="py-3 px-4 font-mono font-bold text-[#095c7b]">
                            {acc.code}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900 group-hover:text-[#095c7b] transition-colors">
                              {acc.name}
                            </div>
                            {acc.description && (
                              <div className="text-[11px] text-slate-500 line-clamp-1">
                                {acc.description}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <Badge
                              variant="outline"
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${getTypeBadgeStyle(
                                acc.type
                              )}`}
                            >
                              {acc.type}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-slate-600">{acc.category}</td>
                          <td className="py-3 px-3 text-center">
                            <span className="font-mono text-[11px] font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                              {acc.normalBalance === 'Debit' ? 'DR' : 'CR'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                            {formatCurrency(acc.totalDebit)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                            {formatCurrency(acc.totalCredit)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                            {formatCurrency(acc.netBalance)}
                          </td>
                          <td className="py-3 px-3 text-center font-mono">
                            <span className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-slate-100 text-slate-700">
                              {acc.transactionCount}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDrilldownAccount(acc.code);
                              }}
                              className="h-7 px-2 text-xs text-[#095c7b] hover:text-[#07475f] hover:bg-[#095c7b]/10 gap-1"
                            >
                              <span>View GL</span>
                              <ChevronRight className="h-3 w-3" />
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-100/90 font-bold text-slate-900">
                    <td colSpan={5} className="py-3.5 px-4 text-xs uppercase tracking-wider text-slate-700">
                      Total Trial Balance (Sum across all {accountBalances.length} Accounts)
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#095c7b]">
                      {formatCurrency(glSummary.totalDebits)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#095c7b]">
                      {formatCurrency(glSummary.totalCredits)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs ${glSummary.isBalanced
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                          }`}
                      >
                        {glSummary.isBalanced ? 'Balanced ($0.00 Variance)' : `$${glSummary.trialBalanceVariance.toFixed(2)} Variance`}
                      </span>
                    </td>
                    <td colSpan={2}></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main View 2: General Ledger Journal Entries (Double-Entry Audit Ledger) */}
      {activeTab === 'gl' && (
        <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-[#095c7b]/10 flex items-center justify-center shrink-0">
                <BookOpen className="h-4 w-4 text-[#095c7b]" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-slate-900">
                  Double-Entry General Ledger Journal Entries
                  {selectedGlAccountFilter !== 'all'
                    ? ` — Filtered by Account #${selectedGlAccountFilter}`
                    : ''}
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Audit trail of all double-entry Debit and Credit postings across Customer Invoices,
                  Vendor Bills, and Payment Settlements.
                </CardDescription>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {selectedGlAccountFilter !== 'all' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => applyFilters((prev) => ({ ...prev, selectedGlAccountFilter: 'all' }))}
                  className="text-xs h-8 bg-white border-slate-200 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5 mr-1 text-slate-500" />
                  Clear Account Filter (#{selectedGlAccountFilter})
                </Button>
              )}
              <span className="text-xs font-mono text-slate-500">
                {filteredJournalEntries.length} Vouchers
              </span>
            </div>
          </CardHeader>

          <CardContent className="p-4 space-y-4">
            {(loading || isFetchingJournals) && journalEntries.length === 0 ? (
              <div className="py-16 text-center flex flex-col items-center justify-center gap-2.5">
                <Loader2 className="h-6 w-6 animate-spin text-[#095c7b]" />
                <span className="text-xs font-semibold text-slate-700">
                  Loading General Ledger Journal Entries...
                </span>
                <span className="text-[11px] text-slate-400">
                  Retrieving double-entry accrual vouchers and cash settlement postings
                </span>
              </div>
            ) : filteredJournalEntries.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No journal entries match the current filter criteria.
              </div>
            ) : (
              filteredJournalEntries.slice(0, 100).map((je) => (
                <div
                  key={je.id}
                  className="border border-slate-200/90 rounded-xl overflow-hidden bg-white shadow-2xs"
                >
                  {/* Voucher Header */}
                  <div className="bg-slate-50/90 px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono font-bold text-[#095c7b]">
                        {je.entryNumber}
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          je.eventType === 'CUSTOMER_PAYMENT_AND_BILL_SETTLED'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-semibold'
                            : 'bg-sky-50 text-sky-800 border-sky-200 text-[10px] font-semibold'
                        }
                      >
                        {je.eventType === 'CUSTOMER_PAYMENT_AND_BILL_SETTLED'
                          ? 'Settlement & Realized Margin'
                          : 'Invoice & Commission Accrual'}
                      </Badge>
                      <span className="text-slate-800 font-medium">
                        {je.description}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono">
                      <span>Date: {je.entryDate || je.billingMonth}</span>
                      <span>&bull;</span>
                      <span>Period: {je.billingMonth}</span>
                      <span>&bull;</span>
                      <span className="font-semibold text-slate-800">
                        Balanced: {formatCurrency(je.totalDebit)}
                      </span>
                    </div>
                  </div>

                  {/* Voucher Double-Entry Lines Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-500 text-[11px] bg-slate-50/40">
                          <th className="py-2 px-4 w-28">Account #</th>
                          <th className="py-2 px-4 min-w-[200px]">Account Name</th>
                          <th className="py-2 px-4">Line Memo / Narration</th>
                          <th className="py-2 px-4 text-right w-36 font-mono">Debit DR ($)</th>
                          <th className="py-2 px-4 text-right w-36 font-mono">Credit CR ($)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(je.lines || []).map((line, idx) => {
                          const isHighlighted = selectedGlAccountFilter === line.accountCode;
                          return (
                            <tr
                              key={idx}
                              className={`transition-colors ${isHighlighted
                                  ? 'bg-[#095c7b]/10 font-semibold'
                                  : 'hover:bg-slate-50/60'
                                }`}
                            >
                              <td className="py-2 px-4 font-mono font-bold text-[#095c7b]">
                                <button
                                  type="button"
                                  onClick={() => applyFilters((prev) => ({ ...prev, selectedGlAccountFilter: line.accountCode }))}
                                  className="hover:underline cursor-pointer"
                                  title="Filter by this account"
                                >
                                  {line.accountCode}
                                </button>
                              </td>
                              <td className="py-2 px-4 text-slate-900">
                                {line.accountName}
                              </td>
                              <td className="py-2 px-4 text-slate-600 text-[11px]">
                                {line.memo || '—'}
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                                {Number(line.debit || 0) > 0 ? formatCurrency(line.debit) : '—'}
                              </td>
                              <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 font-medium">
                                {Number(line.credit || 0) > 0 ? formatCurrency(line.credit) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Add Chart of Account Modal */}
      <Dialog open={isAccountModalOpen} onOpenChange={setIsAccountModalOpen}>
        <DialogContent className="sm:max-w-md bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Add New Account Code to Chart of Accounts
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="acc-code" className="text-xs font-semibold text-slate-700">
                  Account Number (#)
                </Label>
                <Input
                  id="acc-code"
                  placeholder="e.g. 4600"
                  value={newAccountForm.code}
                  onChange={(e) =>
                    setNewAccountForm({ ...newAccountForm, code: e.target.value.trim() })
                  }
                  className="mt-1 font-mono text-xs"
                />
              </div>
              <div>
                <Label htmlFor="acc-type" className="text-xs font-semibold text-slate-700">
                  Classification
                </Label>
                <select
                  id="acc-type"
                  value={newAccountForm.type}
                  onChange={(e) => {
                    const newType = e.target.value as GLAccountType;
                    const defaultNormal: NormalBalanceSide =
                      newType === 'Asset' || newType === 'Expense' ? 'Debit' : 'Credit';
                    setNewAccountForm({
                      ...newAccountForm,
                      type: newType,
                      normalBalance: defaultNormal,
                    });
                  }}
                  className="mt-1 w-full h-9 rounded-md border border-slate-200 bg-white px-3 py-1 text-xs text-slate-900"
                >
                  <option value="Asset">Asset (1000s)</option>
                  <option value="Liability">Liability (2000s)</option>
                  <option value="Equity">Equity (3000s)</option>
                  <option value="Revenue">Revenue (4000s)</option>
                  <option value="Expense">Expense (5000s)</option>
                </select>
              </div>
            </div>

            <div>
              <Label htmlFor="acc-name" className="text-xs font-semibold text-slate-700">
                Account Name
              </Label>
              <Input
                id="acc-name"
                placeholder="e.g. Freight Fuel Surcharge Revenue"
                value={newAccountForm.name}
                onChange={(e) =>
                  setNewAccountForm({ ...newAccountForm, name: e.target.value })
                }
                className="mt-1 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="acc-cat" className="text-xs font-semibold text-slate-700">
                  Category
                </Label>
                <Input
                  id="acc-cat"
                  placeholder="e.g. Operating Revenue"
                  value={newAccountForm.category}
                  onChange={(e) =>
                    setNewAccountForm({ ...newAccountForm, category: e.target.value })
                  }
                  className="mt-1 text-xs"
                />
              </div>
              <div>
                <Label htmlFor="acc-normal" className="text-xs font-semibold text-slate-700">
                  Normal Balance Side
                </Label>
                <select
                  id="acc-normal"
                  value={newAccountForm.normalBalance}
                  onChange={(e) =>
                    setNewAccountForm({
                      ...newAccountForm,
                      normalBalance: e.target.value as NormalBalanceSide,
                    })
                  }
                  className="mt-1 w-full h-9 rounded-md border border-slate-200 bg-white px-3 py-1 text-xs text-slate-900"
                >
                  <option value="Debit">Debit (DR)</option>
                  <option value="Credit">Credit (CR)</option>
                </select>
              </div>
            </div>

            <div>
              <Label htmlFor="acc-desc" className="text-xs font-semibold text-slate-700">
                Description / Purpose
              </Label>
              <Input
                id="acc-desc"
                placeholder="Accounting purpose or NetSuite integration notes..."
                value={newAccountForm.description}
                onChange={(e) =>
                  setNewAccountForm({ ...newAccountForm, description: e.target.value })
                }
                className="mt-1 text-xs"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsAccountModalOpen(false)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSaveAccountCode}
              disabled={isSavingAccount}
              className="bg-[#095c7b] hover:bg-[#074760] text-white text-xs font-semibold"
            >
              {isSavingAccount ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  Saving...
                </>
              ) : (
                'Save Account Code'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
