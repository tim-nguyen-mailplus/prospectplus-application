'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { format, startOfMonth, subDays, subMonths, endOfMonth } from 'date-fns';
import { useAuth } from '@/hooks/use-auth';
import { useExportAccess } from '@/hooks/use-export-access';
import { ExportRestrictedBanner, ExportRequestDialog } from '@/components/shared/export-request-dialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AnimatedMetric } from '@/components/ui/animated-number';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { FullScreenLoader, UnifiedLoaderCard } from '@/components/ui/loader';
import { DebtReportingCharts } from './debt-reporting-charts';
import {
  DebtReportingFilters,
  DebtReportingResponse,
} from '@/lib/debt-reporting-types';
import { formatCurrency, formatCurrencyRounded } from '@/lib/debt-management-types';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  FileSpreadsheet,
  Filter,
  Loader2,
  Maximize2,
  Minimize2,
  PhoneCall,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';

type DatePreset = '7d' | '30d' | 'this_month' | 'last_month' | '90d' | 'custom';

function getPresetDates(preset: Exclude<DatePreset, 'custom'>): { startDate: string; endDate: string } {
  const today = new Date();
  if (preset === '7d') {
    return { startDate: format(subDays(today, 6), 'yyyy-MM-dd'), endDate: format(today, 'yyyy-MM-dd') };
  }
  if (preset === '30d') {
    return { startDate: format(subDays(today, 29), 'yyyy-MM-dd'), endDate: format(today, 'yyyy-MM-dd') };
  }
  if (preset === 'this_month') {
    return { startDate: format(startOfMonth(today), 'yyyy-MM-dd'), endDate: format(today, 'yyyy-MM-dd') };
  }
  if (preset === 'last_month') {
    const prev = subMonths(today, 1);
    return {
      startDate: format(startOfMonth(prev), 'yyyy-MM-dd'),
      endDate: format(endOfMonth(prev), 'yyyy-MM-dd'),
    };
  }
  return { startDate: format(subDays(today, 89), 'yyyy-MM-dd'), endDate: format(today, 'yyyy-MM-dd') };
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function DebtReportingClient() {
  const { user, userProfile } = useAuth();
  const exportAccess = useExportAccess('finance_invoicing_debt', 'Debt Reporting');

  const initialDates = useMemo(() => getPresetDates('30d'), []);
  const [datePreset, setDatePreset] = useState<DatePreset>('30d');

  // Pending filter inputs (applied on explicit "Apply Filters" click)
  const [pendingFilters, setPendingFilters] = useState<DebtReportingFilters>({
    startDate: initialDates.startDate,
    endDate: initialDates.endDate,
    attributionWindowDays: 14,
    collectorUid: 'all',
    franchiseeId: 'all',
  });

  // Active filters used for fetching
  const [appliedFilters, setAppliedFilters] = useState<DebtReportingFilters>({
    startDate: initialDates.startDate,
    endDate: initialDates.endDate,
    attributionWindowDays: 14,
    collectorUid: 'all',
    franchiseeId: 'all',
  });

  const [report, setReport] = useState<DebtReportingResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [presentationMode, setPresentationMode] = useState<boolean>(false);
  const [tableSearch, setTableSearch] = useState<string>('');
  const [activeTab, setActiveTab] = useState<string>('collectors');

  const fetchReport = useCallback(
    async (filtersToUse: DebtReportingFilters, forceRefresh = false) => {
      if (!user?.uid) return;
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const params = new URLSearchParams({
          startDate: filtersToUse.startDate,
          endDate: filtersToUse.endDate,
          attributionWindowDays: String(filtersToUse.attributionWindowDays),
          collectorUid: filtersToUse.collectorUid,
          franchiseeId: filtersToUse.franchiseeId,
        });
        if (forceRefresh) params.set('refresh', '1');

        const res = await fetch(`/api/debt-reporting?${params.toString()}`, {
          headers: {
            'x-user-uid': user.uid,
            'x-user-role': String(userProfile?.activeRole || userProfile?.role || ''),
            'x-user-email': String(user.email || userProfile?.email || ''),
          },
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to load Debt & Collections Report.');
        }
        setReport(data);
      } catch (err: any) {
        setError(err?.message || 'Unable to load reporting data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user?.uid, user?.email, userProfile?.activeRole, userProfile?.role, userProfile?.email]
  );

  useEffect(() => {
    fetchReport(appliedFilters, false);
  }, [fetchReport, appliedFilters]);

  const handlePresetChange = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset !== 'custom') {
      const range = getPresetDates(preset);
      setPendingFilters((prev) => ({ ...prev, startDate: range.startDate, endDate: range.endDate }));
    }
  };

  const handleApplyFilters = () => {
    setAppliedFilters({ ...pendingFilters });
  };

  const collectorOptions = useMemo(() => {
    const base = [{ value: 'all', label: 'All Collectors' }];
    if (!report?.availableCollectors) return base;
    return [...base, ...report.availableCollectors];
  }, [report?.availableCollectors]);

  const franchiseeOptions = useMemo(() => {
    const base = [{ value: 'all', label: 'All Franchisees' }];
    if (!report?.availableFranchisees) return base;
    return [...base, ...report.availableFranchisees];
  }, [report?.availableFranchisees]);

  const filteredPaidInvoices = useMemo(() => {
    const list = report?.postCallPaidInvoices || [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.companyName.toLowerCase().includes(q) ||
        r.invoiceDocumentID.toLowerCase().includes(q) ||
        r.collectorName.toLowerCase().includes(q) ||
        r.franchiseeName.toLowerCase().includes(q)
    );
  }, [report?.postCallPaidInvoices, tableSearch]);

  const filteredPromises = useMemo(() => {
    const list = report?.promises || [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.companyName.toLowerCase().includes(q) ||
        r.collectorName.toLowerCase().includes(q) ||
        r.franchiseeName.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );
  }, [report?.promises, tableSearch]);

  const handleExportCsv = () => {
    if (!report) return;
    const exportType = activeTab === 'invoices' ? 'Debt Post-Call Paid Invoices CSV' : 'Debt Collector Performance CSV';
    const grant = exportAccess.getApprovedGrant(exportType);
    if (!exportAccess.canExport && !grant) {
      exportAccess.openExportRequest(exportType, `${appliedFilters.startDate} to ${appliedFilters.endDate}`);
      return;
    }
    if (activeTab === 'invoices') {
      downloadCsv(
        `debt-post-call-paid-invoices-${appliedFilters.startDate}-to-${appliedFilters.endDate}.csv`,
        [
          'Invoice #',
          'Customer',
          'Franchisee',
          'Paid Date',
          'Call Date',
          'Days to Pay',
          'Collector',
          'Call Outcome',
          'Amount Paid ($)',
        ],
        filteredPaidInvoices.map((r) => [
          r.invoiceDocumentID,
          r.companyName,
          r.franchiseeName,
          r.paidDate,
          r.attributedCallDate,
          r.daysToPayAfterCall,
          r.collectorName,
          r.callOutcome,
          r.invoiceTotal.toFixed(2),
        ])
      );
      return;
    }

    downloadCsv(
      `debt-collector-performance-${appliedFilters.startDate}-to-${appliedFilters.endDate}.csv`,
      [
        'Collector',
        'Phone Calls',
        'Connected Calls',
        'Contact Rate (%)',
        'Digital Outreach',
        'Accounts Touched',
        'Promises Secured',
        'Promises Kept',
        'Promises Broken',
        'Invoices Paid Post-Call',
        'Dollars Collected Post-Call ($)',
        'Avg Days to Pay',
        'Recovery Share (%)',
      ],
      report.collectors.map((c) => [
        c.name,
        c.phoneCalls,
        c.connectedCalls,
        c.contactRatePercent,
        c.digitalOutreach,
        c.uniqueAccountsTouched,
        c.promisesSecuredCount,
        c.promisesKeptCount,
        c.promisesBrokenCount,
        c.invoicesPaidPostCallCount,
        c.dollarsCollectedPostCall.toFixed(2),
        c.avgDaysToPayAfterCall,
        c.recoverySharePercent,
      ])
    );
    if (grant) {
      void exportAccess.consumeGrant(grant.id);
    }
  };

  const kpis = report?.kpis;

  if (loading && !report) {
    return (
      <FullScreenLoader message="Correlating debtor call logs with paid invoices..." />
    );
  }

  return (
    <div className="min-h-screen bg-[#d0dfcd] p-4 md:p-6 space-y-5 print:bg-white print:p-0">
      {/* Executive Header */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pt-1 pb-4 border-b border-[#1A3D33]/10">
        <div>
          <h1 className="text-3xl sm:text-4xl leading-tight font-normal tracking-[-0.02em] text-[#1A3D33]">
            Debt &amp; Collections Executive Report
          </h1>
          <p className="text-sm text-[#2A4E43] mt-1.5 max-w-2xl">
            Track debtor calls, recovered invoices, and promise-to-pay follow-ups.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden shrink-0">
          <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200 h-8 px-2.5">
            <Calendar className="h-3.5 w-3.5 mr-1.5 text-[#095c7b]" />
            {appliedFilters.startDate} to {appliedFilters.endDate}
          </Badge>
          <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 h-8 px-2.5">
            {appliedFilters.attributionWindowDays}-Day Attribution Window
          </Badge>

          <Button
            variant="outline"
            size="sm"
            className="h-8 bg-white cursor-pointer"
            onClick={() => setPresentationMode((v) => !v)}
          >
            {presentationMode ? (
              <>
                <Minimize2 className="h-3.5 w-3.5 mr-1.5" />
                Exit Presentation
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5 mr-1.5" />
                Presentation Mode
              </>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-8 bg-white cursor-pointer"
            onClick={() => window.print()}
          >
            <Printer className="h-3.5 w-3.5 mr-1.5" />
            Print / PDF
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-8 bg-white cursor-pointer"
            disabled={!report}
            onClick={handleExportCsv}
          >
            <Download className="h-3.5 w-3.5 mr-1.5" />
            {exportAccess.canExport || exportAccess.getApprovedGrant(activeTab === 'invoices' ? 'Debt Post-Call Paid Invoices CSV' : 'Debt Collector Performance CSV')
              ? 'Export CSV'
              : 'Request Export'}
          </Button>

          <Button
            size="sm"
            className="h-8 bg-[#095c7b] hover:bg-[#074a63] text-white cursor-pointer"
            disabled={refreshing || loading}
            onClick={() => fetchReport(appliedFilters, true)}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </header>

      {/* Searchable Filter Bar (hidden in Presentation Mode & Print) */}
      {!presentationMode && (
        <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl print:hidden">
          <CardContent className="p-4">
            <div className="flex flex-wrap gap-3 items-end">
              {/* Date Preset */}
              <div className="space-y-1 flex-1 min-w-[150px]">
                <label className="text-xs font-medium text-slate-600">Date Range</label>
                <SearchableSelect
                  value={datePreset}
                  onValueChange={(v) => handlePresetChange(v as DatePreset)}
                  sortAlphabetically={false}
                  options={[
                    { value: '7d', label: 'Last 7 Days' },
                    { value: '30d', label: 'Last 30 Days' },
                    { value: 'this_month', label: 'This Month' },
                    { value: 'last_month', label: 'Last Month' },
                    { value: '90d', label: 'Last 90 Days' },
                    { value: 'custom', label: 'Custom Range' },
                  ]}
                  triggerClassName="h-9 bg-white w-full"
                />
              </div>

              {/* Start & End Date */}
              <div className="space-y-1 flex-1 min-w-[145px]">
                <label className="text-xs font-medium text-slate-600">From Date</label>
                <Input
                  type="date"
                  value={pendingFilters.startDate}
                  onChange={(e) => {
                    setDatePreset('custom');
                    setPendingFilters((p) => ({ ...p, startDate: e.target.value }));
                  }}
                  className="h-9 bg-white w-full"
                />
              </div>

              <div className="space-y-1 flex-1 min-w-[145px]">
                <label className="text-xs font-medium text-slate-600">To Date</label>
                <Input
                  type="date"
                  value={pendingFilters.endDate}
                  onChange={(e) => {
                    setDatePreset('custom');
                    setPendingFilters((p) => ({ ...p, endDate: e.target.value }));
                  }}
                  className="h-9 bg-white w-full"
                />
              </div>

              {/* Attribution Window */}
              <div className="space-y-1 flex-1 min-w-[195px]">
                <label className="text-xs font-medium text-slate-600">Attribution Window</label>
                <SearchableSelect
                  value={String(pendingFilters.attributionWindowDays)}
                  onValueChange={(v) =>
                    setPendingFilters((p) => ({
                      ...p,
                      attributionWindowDays: Number(v) === 7 ? 7 : Number(v) === 30 ? 30 : 14,
                    }))
                  }
                  sortAlphabetically={false}
                  options={[
                    { value: '7', label: 'Paid within 7 days of call' },
                    { value: '14', label: 'Paid within 14 days of call' },
                    { value: '30', label: 'Paid within 30 days of call' },
                  ]}
                  triggerClassName="h-9 bg-white w-full"
                />
              </div>

              {/* Collector */}
              <div className="space-y-1 flex-1 min-w-[175px]">
                <label className="text-xs font-medium text-slate-600">Debtor / Collector</label>
                <SearchableSelect
                  value={pendingFilters.collectorUid}
                  onValueChange={(v) => setPendingFilters((p) => ({ ...p, collectorUid: v }))}
                  options={collectorOptions}
                  searchPlaceholder="Search collector..."
                  triggerClassName="h-9 bg-white w-full"
                />
              </div>

              {/* Franchisee */}
              <div className="space-y-1 flex-1 min-w-[185px]">
                <label className="text-xs font-medium text-slate-600">Franchisee</label>
                <SearchableSelect
                  value={pendingFilters.franchiseeId}
                  onValueChange={(v) => setPendingFilters((p) => ({ ...p, franchiseeId: v }))}
                  options={franchiseeOptions}
                  searchPlaceholder="Search franchisee..."
                  triggerClassName="h-9 bg-white w-full"
                />
              </div>

              {/* Apply Filters Button */}
              <div className="shrink-0">
                <Button
                  onClick={handleApplyFilters}
                  disabled={loading}
                  className="h-9 bg-[#095c7b] hover:bg-[#074a63] text-white shrink-0 cursor-pointer"
                >
                  <Filter className="h-3.5 w-3.5 mr-1.5" />
                  Apply Filters
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Loading / Error State */}
      {loading && !report ? (
        <UnifiedLoaderCard
          mode="inline"
          minHeight="min-h-[45vh]"
          message="Correlating debtor call logs with paid invoices..."
        />
      ) : error ? (
        <Card className="bg-white border-rose-200 shadow-sm rounded-xl">
          <CardContent className="p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-rose-700">{error}</p>
            <Button variant="outline" size="sm" onClick={() => fetchReport(appliedFilters, true)}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : report && kpis ? (
        <>
          {/* 6 Executive KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Phone Calls Made</span>
                  <PhoneCall className="h-4 w-4 text-[#095c7b]" />
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  <AnimatedMetric value={kpis.totalPhoneCalls} />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  +{kpis.digitalOutreachCount} email/SMS reminders
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Contact Rate</span>
                  <Users className="h-4 w-4 text-sky-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  <AnimatedMetric value={`${kpis.contactRatePercent}%`} />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {kpis.connectedCalls} connected across {kpis.uniqueAccountsTouched} accounts
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Invoices Paid Post-Call</span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                  <AnimatedMetric value={kpis.invoicesPaidPostCallCount} />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {kpis.postCallAccountConversionPercent}% of touched accounts paid
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Collected Post-Call</span>
                  <DollarSign className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                  <AnimatedMetric value={formatCurrencyRounded(kpis.dollarsCollectedPostCall)} />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {formatCurrencyRounded(kpis.organicDollarsCollected)} organic ({kpis.organicPaidInvoicesCount} inv)
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Avg Days to Pay</span>
                  <Clock className="h-4 w-4 text-amber-600" />
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  <AnimatedMetric value={kpis.avgDaysToPayAfterCall} />d
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  From debtor call to settlement
                </p>
              </CardContent>
            </Card>

            <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
              <CardContent className="p-4">
                <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                  <span>Promise Kept Rate</span>
                  <ShieldCheck className="h-4 w-4 text-[#095c7b]" />
                </div>
                <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                  <AnimatedMetric value={`${kpis.promiseKeptRatePercent}%`} />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {kpis.promisesKeptCount} kept / {kpis.promisesBrokenCount} broken
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Visual Charts Grid */}
          <DebtReportingCharts
            kpis={kpis}
            trends={report.trends}
            outcomes={report.outcomes}
            funnel={report.funnel}
            collectors={report.collectors}
            attributionWindowDays={appliedFilters.attributionWindowDays}
          />

          {/* Drill-Down Management Tables */}
          <Card className="bg-white border-slate-200/90 shadow-sm rounded-xl">
            <CardHeader className="pb-3">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <FileSpreadsheet className="h-4 w-4 text-[#095c7b]" />
                    Detailed Audit &amp; Performance Breakdown
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Drill into individual collector efficiency, attributed paid invoices, and Promise-to-Pay tracking
                  </CardDescription>
                </div>
                <div className="relative w-full md:w-72 print:hidden">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Filter customer, invoice, collector..."
                    className="pl-8 h-8 text-xs bg-white"
                  />
                </div>
              </div>
            </CardHeader>

            <CardContent>
              <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
                <TabsList className="bg-slate-100">
                  <TabsTrigger value="collectors" className="text-xs cursor-pointer">
                    Collector Leaderboard ({report.collectors.length})
                  </TabsTrigger>
                  <TabsTrigger value="invoices" className="text-xs cursor-pointer">
                    Post-Call Paid Invoices ({filteredPaidInvoices.length})
                  </TabsTrigger>
                  <TabsTrigger value="promises" className="text-xs cursor-pointer">
                    Promise-to-Pay Tracker ({filteredPromises.length})
                  </TabsTrigger>
                </TabsList>

                {/* Tab 1: Collector Leaderboard */}
                <TabsContent value="collectors" className="m-0">
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/90">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Collector</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Calls Made</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Connected</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Contact Rate</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Email/SMS</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Accounts</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Promises (Kept/Brk)</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Paid Post-Call</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Collected ($)</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Avg Days</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Share</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {report.collectors.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={11} className="text-center py-8 text-xs text-slate-400">
                              No collector activity found for the selected filters.
                            </TableCell>
                          </TableRow>
                        ) : (
                          report.collectors.map((c) => (
                            <TableRow key={c.uid} className="hover:bg-slate-50/70">
                              <TableCell className="font-medium text-xs text-slate-900">
                                {c.name}
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">{c.phoneCalls}</TableCell>
                              <TableCell className="text-right text-xs tabular-nums">{c.connectedCalls}</TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                <Badge variant="outline" className="bg-sky-50 text-sky-800 border-sky-200">
                                  {c.contactRatePercent}%
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">{c.digitalOutreach}</TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                {c.uniqueAccountsTouched}
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                {c.promisesSecuredCount}{' '}
                                <span className="text-slate-400">
                                  ({c.promisesKeptCount}/{c.promisesBrokenCount})
                                </span>
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-emerald-700 tabular-nums">
                                {c.invoicesPaidPostCallCount}
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-emerald-700 tabular-nums">
                                {formatCurrency(c.dollarsCollectedPostCall)}
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                {c.avgDaysToPayAfterCall}d
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                {c.recoverySharePercent}%
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </TabsContent>

                {/* Tab 2: Post-Call Paid Invoices */}
                <TabsContent value="invoices" className="m-0">
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/90">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Invoice #</TableHead>
                          <TableHead className="text-xs font-semibold">Customer</TableHead>
                          <TableHead className="text-xs font-semibold">Franchisee</TableHead>
                          <TableHead className="text-xs font-semibold">Collector</TableHead>
                          <TableHead className="text-xs font-semibold">Call Outcome</TableHead>
                          <TableHead className="text-xs font-semibold">Call Date</TableHead>
                          <TableHead className="text-xs font-semibold">Paid Date</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Days to Pay</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Amount Paid</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPaidInvoices.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={9} className="text-center py-8 text-xs text-slate-400">
                              No post-call paid invoices matched in this window.
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredPaidInvoices.slice(0, 150).map((row) => (
                            <TableRow key={`${row.companyId}-${row.invoiceId}`} className="hover:bg-slate-50/70">
                              <TableCell className="text-xs font-semibold text-[#095c7b]">
                                #{row.invoiceDocumentID}
                              </TableCell>
                              <TableCell className="text-xs font-medium text-slate-900">
                                {row.companyName}
                              </TableCell>
                              <TableCell className="text-xs text-slate-600">{row.franchiseeName}</TableCell>
                              <TableCell className="text-xs text-slate-800">{row.collectorName}</TableCell>
                              <TableCell className="text-xs">
                                <Badge variant="outline" className="bg-slate-50 text-slate-700 border-slate-200">
                                  {row.callOutcome}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs tabular-nums text-slate-600">
                                {row.attributedCallDate}
                              </TableCell>
                              <TableCell className="text-xs tabular-nums text-emerald-700 font-medium">
                                {row.paidDate}
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                {row.daysToPayAfterCall}d
                              </TableCell>
                              <TableCell className="text-right text-xs font-bold text-emerald-700 tabular-nums">
                                {formatCurrency(row.invoiceTotal)}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </TabsContent>

                {/* Tab 3: Promise-to-Pay Tracker */}
                <TabsContent value="promises" className="m-0">
                  <div className="rounded-lg border border-slate-200 overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-50/90">
                        <TableRow>
                          <TableHead className="text-xs font-semibold">Customer</TableHead>
                          <TableHead className="text-xs font-semibold">Franchisee</TableHead>
                          <TableHead className="text-xs font-semibold">Collector</TableHead>
                          <TableHead className="text-xs font-semibold">Call Date</TableHead>
                          <TableHead className="text-xs font-semibold">Promised Date</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Promised ($)</TableHead>
                          <TableHead className="text-xs font-semibold text-right">Paid ($)</TableHead>
                          <TableHead className="text-xs font-semibold">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredPromises.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={8} className="text-center py-8 text-xs text-slate-400">
                              No Promise-to-Pay logs found in this period.
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredPromises.slice(0, 150).map((p) => (
                            <TableRow key={p.noteId} className="hover:bg-slate-50/70">
                              <TableCell className="text-xs font-medium text-slate-900">
                                {p.companyName}
                              </TableCell>
                              <TableCell className="text-xs text-slate-600">{p.franchiseeName}</TableCell>
                              <TableCell className="text-xs text-slate-800">{p.collectorName}</TableCell>
                              <TableCell className="text-xs tabular-nums text-slate-600">{p.callDate}</TableCell>
                              <TableCell className="text-xs tabular-nums text-slate-800 font-medium">
                                {p.promiseToPayDate}
                              </TableCell>
                              <TableCell className="text-right text-xs tabular-nums">
                                {p.promisedAmount > 0 ? formatCurrency(p.promisedAmount) : '—'}
                              </TableCell>
                              <TableCell className="text-right text-xs font-semibold text-emerald-700 tabular-nums">
                                {p.paidAmountInWindow > 0 ? formatCurrency(p.paidAmountInWindow) : '—'}
                              </TableCell>
                              <TableCell className="text-xs">
                                {p.status === 'Kept' ? (
                                  <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200">
                                    Kept
                                  </Badge>
                                ) : p.status === 'Broken' ? (
                                  <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-rose-200">
                                    Broken
                                  </Badge>
                                ) : (
                                  <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200">
                                    Pending
                                  </Badge>
                                )}
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </>
      ) : null}
      <ExportRequestDialog {...exportAccess.dialogProps} />
    </div>
  );
}
