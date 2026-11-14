'use client';

import React, { useState, useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import {
  TrendingUp,
  TrendingDown,
  Calendar,
  BarChart2,
  BarChart3,
  Layers,
  Activity,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  DollarSign,
  Percent,
} from 'lucide-react';
import {
  MonthlyCommissionSummary,
  formatCurrency,
} from './commission-utils';

interface MonthOnMonthTrendProps {
  series: MonthlyCommissionSummary[];
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  isFranchiseeView: boolean;
  isFiltering?: boolean;
}

type ChartViewMode = 'trajectory' | 'split' | 'cashflow';

export function MonthOnMonthTrend({
  series,
  selectedMonth,
  onSelectMonth,
  isFranchiseeView,
  isFiltering = false,
}: MonthOnMonthTrendProps) {
  const [viewMode, setViewMode] = useState<ChartViewMode>('trajectory');

  // Format data for charts
  const chartData = useMemo(() => {
    return series.map((s) => ({
      rawMonth: s.month,
      name: s.formattedMonth,
      totalCommEx: s.totalCommissionExGst,
      totalCommInc: s.totalCommissionIncGst,
      paidCommInc: s.paidCommissionIncGst,
      awaitingCommInc: s.awaitingCommissionIncGst,
      invoicedEx: s.customerInvoicedExGst,
      retainedEx: s.franchisorRetainedExGst,
      retainedMarginPercent: s.retainedMarginPercent,
      billsCount: s.billsCount,
      paidBillsCount: s.paidBillsCount,
      awaitingBillsCount: s.awaitingBillsCount,
      settlementRate:
        s.totalCommissionIncGst > 0
          ? Number(((s.paidCommissionIncGst / s.totalCommissionIncGst) * 100).toFixed(1))
          : 0,
      isSelected: s.month === selectedMonth,
    }));
  }, [series, selectedMonth]);

  // Calculate series benchmarks (average monthly commission)
  const averageMonthlyCommission = useMemo(() => {
    if (series.length === 0) return 0;
    const sum = series.reduce((acc, curr) => acc + (curr.totalCommissionExGst || 0), 0);
    return Math.round(sum / series.length);
  }, [series]);

  // Aggregate period totals for Persona Insights strip
  const aggregatePeriodStats = useMemo(() => {
    let totalInvoiced = 0;
    let totalCommissionEx = 0;
    let totalCommissionInc = 0;
    let totalPaidInc = 0;
    let totalAwaitingInc = 0;
    let totalRetainedEx = 0;
    let totalBills = 0;

    for (const s of series) {
      totalInvoiced += s.customerInvoicedExGst || 0;
      totalCommissionEx += s.totalCommissionExGst || 0;
      totalCommissionInc += s.totalCommissionIncGst || 0;
      totalPaidInc += s.paidCommissionIncGst || 0;
      totalAwaitingInc += s.awaitingCommissionIncGst || 0;
      totalRetainedEx += s.franchisorRetainedExGst || 0;
      totalBills += s.billsCount || 0;
    }

    const overallSettlementRate =
      totalCommissionInc > 0
        ? Math.round((totalPaidInc / totalCommissionInc) * 100)
        : 0;

    const overallMarginPercent =
      totalInvoiced > 0
        ? Number(((totalRetainedEx / totalInvoiced) * 100).toFixed(1))
        : 0;

    const avgPayoutPerBill = totalBills > 0 ? totalCommissionEx / totalBills : 0;

    return {
      totalInvoiced,
      totalCommissionEx,
      totalCommissionInc,
      totalPaidInc,
      totalAwaitingInc,
      totalRetainedEx,
      totalBills,
      overallSettlementRate,
      overallMarginPercent,
      avgPayoutPerBill,
    };
  }, [series]);

  // Custom high-contrast tooltip
  const customTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || !payload.length) return null;
    const data = payload[0].payload;
    return (
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-lg text-xs space-y-2 font-sans min-w-[240px]">
        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-[#095c7b]" />
            {label}
          </span>
          <span className="text-[10px] font-mono text-slate-500 font-normal">
            {data.rawMonth}
          </span>
        </div>

        {viewMode === 'trajectory' && (
          <>
            <div className="flex justify-between items-center text-slate-700">
              <span className="font-medium">Total Commission (Ex GST):</span>
              <span className="font-mono font-bold text-[#095c7b]">
                {formatCurrency(data.totalCommEx)}
              </span>
            </div>
            <div className="flex justify-between items-center text-emerald-700">
              <span>Paid Disbursed (Inc GST):</span>
              <span className="font-mono font-semibold">
                {formatCurrency(data.paidCommInc)}
              </span>
            </div>
            <div className="flex justify-between items-center text-amber-700">
              <span>Awaiting Customer Pay:</span>
              <span className="font-mono font-semibold">
                {formatCurrency(data.awaitingCommInc)}
              </span>
            </div>
          </>
        )}

        {viewMode === 'split' && (
          <>
            <div className="flex justify-between items-center text-slate-700">
              <span>Gross Customer Sales:</span>
              <span className="font-mono font-semibold">
                {formatCurrency(data.invoicedEx)}
              </span>
            </div>
            <div className="flex justify-between items-center text-[#095c7b]">
              <span>Franchisee Commission:</span>
              <span className="font-mono font-bold">
                {formatCurrency(data.totalCommEx)}
              </span>
            </div>
            {!isFranchiseeView && (
              <div className="flex justify-between items-center text-emerald-700 pt-1 border-t border-slate-100">
                <span>MailPlus Margin (Ex GST):</span>
                <span className="font-mono font-bold">
                  {formatCurrency(data.retainedEx)} ({data.retainedMarginPercent}%)
                </span>
              </div>
            )}
          </>
        )}

        {viewMode === 'cashflow' && (
          <>
            <div className="flex justify-between items-center text-emerald-700">
              <span>Paid Disbursed:</span>
              <span className="font-mono font-bold">
                {formatCurrency(data.paidCommInc)}
              </span>
            </div>
            <div className="flex justify-between items-center text-amber-700">
              <span>Awaiting Payment:</span>
              <span className="font-mono font-bold">
                {formatCurrency(data.awaitingCommInc)}
              </span>
            </div>
            <div className="flex justify-between items-center text-slate-700 pt-1 border-t border-slate-100">
              <span>Settlement Rate:</span>
              <span className="font-mono font-bold text-emerald-600">
                {data.settlementRate}% ({data.paidBillsCount}/{data.billsCount} bills)
              </span>
            </div>
          </>
        )}

        <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>Invoices processed:</span>
          <span className="font-mono font-semibold text-slate-800">{data.billsCount} bills</span>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`space-y-6 relative transition-opacity duration-200 ${
        isFiltering ? 'opacity-70 pointer-events-none' : 'opacity-100'
      }`}
      aria-busy={isFiltering}
    >
      {/* Persona Context Highlights Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {isFranchiseeView ? (
          <>
            {/* Franchisee Persona Metric 1 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Cash Realization Velocity
                </div>
                <div className="text-xl font-bold font-mono text-emerald-700 tabular-nums">
                  {aggregatePeriodStats.overallSettlementRate}%
                </div>
                <div className="text-xs text-slate-600">
                  {formatCurrency(aggregatePeriodStats.totalPaidInc)} cleared in account
                </div>
              </div>
              <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>

            {/* Franchisee Persona Metric 2 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Historical Monthly Average
                </div>
                <div className="text-xl font-bold font-mono text-[#095c7b] tabular-nums">
                  {formatCurrency(averageMonthlyCommission)}
                </div>
                <div className="text-xs text-slate-600">
                  Baseline across {series.length} recorded months
                </div>
              </div>
              <div className="h-10 w-10 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center text-[#095c7b]">
                <Activity className="h-5 w-5" />
              </div>
            </div>

            {/* Franchisee Persona Metric 3 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Average Payout Per Bill
                </div>
                <div className="text-xl font-bold font-mono text-slate-800 tabular-nums">
                  {formatCurrency(aggregatePeriodStats.avgPayoutPerBill)}
                </div>
                <div className="text-xs text-slate-600">
                  Across {aggregatePeriodStats.totalBills.toLocaleString()} customer invoices
                </div>
              </div>
              <div className="h-10 w-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                <DollarSign className="h-5 w-5" />
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Finance Manager Metric 1 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Network Retained Margin
                </div>
                <div className="text-xl font-bold font-mono text-[#095c7b] tabular-nums">
                  {formatCurrency(aggregatePeriodStats.totalRetainedEx)}
                </div>
                <div className="text-xs text-slate-600 flex items-center gap-1.5">
                  <span className="font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded text-[11px]">
                    {aggregatePeriodStats.overallMarginPercent}% Share
                  </span>
                  <span>retained by MailPlus</span>
                </div>
              </div>
              <div className="h-10 w-10 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center text-[#095c7b]">
                <Percent className="h-5 w-5" />
              </div>
            </div>

            {/* Finance Manager Metric 2 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Network Payout Settlement
                </div>
                <div className="text-xl font-bold font-mono text-emerald-700 tabular-nums">
                  {aggregatePeriodStats.overallSettlementRate}%
                </div>
                <div className="text-xs text-slate-600">
                  {formatCurrency(aggregatePeriodStats.totalPaidInc)} paid to franchisees
                </div>
              </div>
              <div className="h-10 w-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="h-5 w-5" />
              </div>
            </div>

            {/* Finance Manager Metric 3 */}
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Total Customer Invoicing
                </div>
                <div className="text-xl font-bold font-mono text-slate-900 tabular-nums">
                  {formatCurrency(aggregatePeriodStats.totalInvoiced)}
                </div>
                <div className="text-xs text-slate-600">
                  {aggregatePeriodStats.totalBills.toLocaleString()} total network bills
                </div>
              </div>
              <div className="h-10 w-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                <BarChart3 className="h-5 w-5" />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Main Analytics Chart Card */}
      <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <CardHeader className="pb-3 border-b border-slate-100">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <BarChart2 className="h-4 w-4 text-[#095c7b]" />
                {viewMode === 'trajectory' && 'Commission Earnings Trajectory'}
                {viewMode === 'split' &&
                  (isFranchiseeView
                    ? 'Customer Sales Billed vs Franchisee Commission'
                    : 'Gross Customer Sales vs Franchisee Commission & Retained Margin')}
                {viewMode === 'cashflow' && 'Settlement Realization & Cashflow Velocity'}
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                {isFranchiseeView
                  ? 'Click any data point or bar to inspect that specific month’s statement.'
                  : 'Multi-month financial analytics. Click any month column to jump to that billing cycle.'}
              </CardDescription>
            </div>

            {/* Segmented View Mode Controls */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl self-start md:self-auto border border-slate-200/80">
              <button
                type="button"
                onClick={() => setViewMode('trajectory')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  viewMode === 'trajectory'
                    ? 'bg-white text-[#095c7b] shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Trajectory</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  viewMode === 'split'
                    ? 'bg-white text-[#095c7b] shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{isFranchiseeView ? 'Sales vs Commission' : 'Sales & Margin'}</span>
              </button>

              <button
                type="button"
                onClick={() => setViewMode('cashflow')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                  viewMode === 'cashflow'
                    ? 'bg-white text-[#095c7b] shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Settlement Flow</span>
              </button>
            </div>
          </div>

          {/* Chart Legend Strip */}
          <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-slate-600">
            {viewMode === 'trajectory' && (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  <span>Paid Disbursed (Inc GST)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span>Awaiting Customer Pay</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-500">
                  <span className="h-0.5 w-4 bg-slate-400 border-dashed" />
                  <span>Avg Baseline ({formatCurrency(averageMonthlyCommission)})</span>
                </div>
              </>
            )}

            {viewMode === 'split' && (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />
                  <span>Gross Sales Billed (Ex GST)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#095c7b]" />
                  <span>Franchisee Commission (Ex GST)</span>
                </div>
                {!isFranchiseeView && (
                  <div className="flex items-center gap-1.5 text-emerald-700 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    <span>Retained Margin % (Right Axis)</span>
                  </div>
                )}
              </>
            )}

            {viewMode === 'cashflow' && (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                  <span>Paid Settled Invoices</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
                  <span>Pending Customer Payment</span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-500">
                  <span className="h-2 w-2 rounded-full bg-[#095c7b]" />
                  <span>Settlement Rate %</span>
                </div>
              </>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-4">
          <div className="h-[320px] w-full">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No historical billing data available for this selection.
              </div>
            ) : viewMode === 'trajectory' ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartData}
                  margin={{ top: 10, right: 15, left: -5, bottom: 0 }}
                  onClick={(e: any) => {
                    if (e && e.activePayload && e.activePayload[0]) {
                      onSelectMonth(e.activePayload[0].payload.rawMonth);
                    }
                  }}
                >
                  <defs>
                    <linearGradient id="paidGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="awaitingGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
                  <XAxis
                    dataKey="name"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`}
                  />
                  <Tooltip content={customTooltip} />
                  <ReferenceLine
                    y={averageMonthlyCommission}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Avg',
                      position: 'insideTopRight',
                      fill: '#64748b',
                      fontSize: 10,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="paidCommInc"
                    name="Paid Inc GST"
                    stroke="#10b981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#paidGradient)"
                    stackId="1"
                  />
                  <Area
                    type="monotone"
                    dataKey="awaitingCommInc"
                    name="Awaiting Inc GST"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#awaitingGradient)"
                    stackId="1"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : viewMode === 'split' ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 10, right: 20, left: -5, bottom: 0 }}
                  onClick={(e: any) => {
                    if (e && e.activePayload && e.activePayload[0]) {
                      onSelectMonth(e.activePayload[0].payload.rawMonth);
                    }
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
                  <XAxis
                    dataKey="name"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    yAxisId="left"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`}
                  />
                  {!isFranchiseeView && (
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      fontSize={11}
                      tickLine={false}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tickFormatter={(val) => `${val}%`}
                      domain={[0, 100]}
                    />
                  )}
                  <Tooltip content={customTooltip} />
                  <Bar
                    yAxisId="left"
                    dataKey="invoicedEx"
                    name="Customer Sales Billed"
                    fill="#94a3b8"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="totalCommEx"
                    name="Franchisee Commission"
                    fill="#095c7b"
                    radius={[4, 4, 0, 0]}
                  />
                  {!isFranchiseeView && (
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="retainedMarginPercent"
                      name="Retained Margin %"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      dot={{ fill: '#10b981', r: 3 }}
                    />
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 10, right: 20, left: -5, bottom: 0 }}
                  onClick={(e: any) => {
                    if (e && e.activePayload && e.activePayload[0]) {
                      onSelectMonth(e.activePayload[0].payload.rawMonth);
                    }
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
                  <XAxis
                    dataKey="name"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                  />
                  <YAxis
                    yAxisId="left"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickFormatter={(val) => `${val}%`}
                    domain={[0, 100]}
                  />
                  <Tooltip content={customTooltip} />
                  <Bar
                    yAxisId="left"
                    dataKey="paidCommInc"
                    name="Paid Inc GST"
                    stackId="a"
                    fill="#10b981"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="awaitingCommInc"
                    name="Awaiting Inc GST"
                    stackId="a"
                    fill="#f59e0b"
                    radius={[4, 4, 0, 0]}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="settlementRate"
                    name="Settlement Rate %"
                    stroke="#095c7b"
                    strokeWidth={2}
                    dot={{ fill: '#095c7b', r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </CardContent>
      </Card>

      {/* MoM Comparative Data Table */}
      <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <CardHeader className="pb-3 border-b border-slate-100">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#095c7b]" />
                Month-on-Month Performance Ledger
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Click any row to instantly jump into that specific billing cycle.
              </CardDescription>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              {series.length} Billing Months
            </span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-600 font-semibold">
                  <th className="py-3 px-4">Billing Month</th>
                  <th className="py-3 px-3 text-right">Customer Sales (Ex GST)</th>
                  <th className="py-3 px-3 text-right text-[#095c7b]">
                    Commission (Ex GST)
                  </th>
                  <th className="py-3 px-3 text-right">Commission (Inc GST)</th>
                  <th className="py-3 px-3 text-right text-emerald-700">Paid Disbursed</th>
                  <th className="py-3 px-3 text-right text-amber-700">Awaiting Pay</th>
                  {!isFranchiseeView && (
                    <th className="py-3 px-3 text-right text-slate-700">
                      MailPlus Margin
                    </th>
                  )}
                  <th className="py-3 px-3 text-center">Settlement %</th>
                  <th className="py-3 px-3 text-center">Bills</th>
                  <th className="py-3 px-4 text-right">MoM Growth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...series].reverse().map((row) => {
                  const isSelected = selectedMonth === row.month;
                  const mom = row.momDeltaCommissionExGst;
                  const settlementPct =
                    row.totalCommissionIncGst > 0
                      ? Math.round((row.paidCommissionIncGst / row.totalCommissionIncGst) * 100)
                      : 0;

                  return (
                    <tr
                      key={row.month}
                      onClick={() => onSelectMonth(row.month)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#095c7b]/10 hover:bg-[#095c7b]/15 font-semibold'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {row.formattedMonth}
                          </span>
                          {isSelected && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#095c7b] text-white font-mono font-medium shadow-xs">
                              Selected
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {row.month}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.customerInvoicedExGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#095c7b] bg-[#095c7b]/5">
                        {formatCurrency(row.totalCommissionExGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(row.totalCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {formatCurrency(row.paidCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 font-semibold">
                        {formatCurrency(row.awaitingCommissionIncGst)}
                      </td>
                      {!isFranchiseeView && (
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          <div>{formatCurrency(row.franchisorRetainedExGst)}</div>
                          <div className="text-[10px] text-slate-400">
                            {row.retainedMarginPercent}%
                          </div>
                        </td>
                      )}
                      <td className="py-3 px-3 text-center font-mono">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            settlementPct >= 90
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : settlementPct >= 50
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {settlementPct}%
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-slate-600">
                        {row.billsCount}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {mom ? (
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold ${
                              mom.isPositive ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {mom.isPositive ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : (
                              <TrendingDown className="h-3 w-3" />
                            )}
                            {mom.formattedPercent}
                          </span>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {series.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-slate-50/90 font-bold text-slate-900">
                    <td className="py-3.5 px-4">
                      <div>Total ({series.length} {series.length === 1 ? 'Month' : 'Months'})</div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(aggregatePeriodStats.totalInvoiced)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#095c7b] bg-[#095c7b]/5">
                      {formatCurrency(aggregatePeriodStats.totalCommissionEx)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(aggregatePeriodStats.totalCommissionInc)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(aggregatePeriodStats.totalPaidInc)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-amber-700">
                      {formatCurrency(aggregatePeriodStats.totalAwaitingInc)}
                    </td>
                    {!isFranchiseeView && (
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900">
                        <div>{formatCurrency(aggregatePeriodStats.totalRetainedEx)}</div>
                        <div className="text-[10px] font-normal text-slate-500">
                          {aggregatePeriodStats.overallMarginPercent}%
                        </div>
                      </td>
                    )}
                    <td className="py-3.5 px-3 text-center font-mono tabular-nums">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          aggregatePeriodStats.overallSettlementRate >= 90
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : aggregatePeriodStats.overallSettlementRate >= 50
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {aggregatePeriodStats.overallSettlementRate}%
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono tabular-nums text-slate-900">
                      {aggregatePeriodStats.totalBills}
                    </td>
                    <td className="py-3.5 px-4 text-right text-slate-400 font-mono text-[11px]">
                      —
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
