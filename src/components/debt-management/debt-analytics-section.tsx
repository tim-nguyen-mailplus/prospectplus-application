'use client';

import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import {
  DebtAccount,
  DebtAgingBucket,
  DebtAgingSummary,
  DebtStatus,
  formatCurrencyRounded,
} from '@/lib/debt-management-types';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  PieChart as PieChartIcon,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';

interface DebtAnalyticsSectionProps {
  accounts: DebtAccount[];
  summary: DebtAgingSummary | null;
  canDistribute: boolean;
  activeTab: string;
  agingFilter: DebtAgingBucket | 'all';
  statusFilter: DebtStatus | 'all';
  assigneeFilter: string;
  showCharts: boolean;
  onSelectAgingBucket: (bucket: DebtAgingBucket | 'all') => void;
  onSelectStatus: (status: DebtStatus | 'all') => void;
  onSelectAssignee: (assigneeUid: string) => void;
  onSelectTab: (tab: 'all' | 'action_today' | 'my_accounts' | 'unassigned' | 'critical_60') => void;
  onOpenAccount: (account: DebtAccount) => void;
}

const AGING_META: Record<
  DebtAgingBucket,
  { label: string; shortLabel: string; color: string; pillBg: string; pillText: string }
> = {
  '1-15': {
    label: '1-15 Days',
    shortLabel: '1-15d',
    color: '#f59e0b',
    pillBg: 'bg-amber-50 border-amber-200',
    pillText: 'text-amber-800',
  },
  '16-30': {
    label: '16-30 Days',
    shortLabel: '16-30d',
    color: '#f97316',
    pillBg: 'bg-orange-50 border-orange-200',
    pillText: 'text-orange-800',
  },
  '31-60': {
    label: '31-60 Days',
    shortLabel: '31-60d',
    color: '#f43f5e',
    pillBg: 'bg-rose-50 border-rose-200',
    pillText: 'text-rose-800',
  },
  '60+': {
    label: '60+ Days',
    shortLabel: '60+d',
    color: '#dc2626',
    pillBg: 'bg-red-50 border-red-200',
    pillText: 'text-red-800',
  },
};

const STATUS_META: Array<{
  status: DebtStatus;
  label: string;
  color: string;
}> = [
  { status: 'Pending Call', label: 'Pending Call', color: '#64748b' },
  { status: 'Callback Scheduled', label: 'Callback Due', color: '#0284c7' },
  { status: 'Promise to Pay', label: 'Promise to Pay', color: '#10b981' },
  { status: 'Disputed', label: 'Disputed', color: '#f59e0b' },
  { status: 'Escalated to CS', label: 'Escalated to CS', color: '#e11d48' },
];

const agingChartConfig = {
  amount: { label: 'Overdue Balance', color: '#095c7b' },
  count: { label: 'Accounts', color: '#095c7b' },
} satisfies ChartConfig;

const statusChartConfig = {
  'Pending Call': { label: 'Pending Call', color: '#64748b' },
  'Callback Scheduled': { label: 'Callback Due', color: '#0284c7' },
  'Promise to Pay': { label: 'Promise to Pay', color: '#10b981' },
  Disputed: { label: 'Disputed', color: '#f59e0b' },
  'Escalated to CS': { label: 'Escalated to CS', color: '#e11d48' },
} satisfies ChartConfig;

function formatCompactCurrency(val: number): string {
  if (val >= 1000000) return `$${(val / 1000000).toFixed(1)}M`;
  if (val >= 1000) return `$${(val / 1000).toFixed(1)}k`;
  return `$${Math.round(val)}`;
}

export function DebtAnalyticsSection({
  accounts,
  summary,
  canDistribute,
  activeTab,
  agingFilter,
  statusFilter,
  assigneeFilter,
  showCharts,
  onSelectAgingBucket,
  onSelectStatus,
  onSelectAssignee,
  onSelectTab,
  onOpenAccount,
}: DebtAnalyticsSectionProps) {
  const [agingMetric, setAgingMetric] = useState<'amount' | 'count'>('amount');
  const [priorityMode, setPriorityMode] = useState<'top_debtors' | 'workload'>('top_debtors');

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Compute live metrics strictly from role-scoped visible accounts
  const analytics = useMemo(() => {
    const totalBalance = accounts.reduce((sum, a) => sum + a.totalOverdueBalance, 0);
    const totalInvoices = accounts.reduce((sum, a) => sum + a.overdueInvoicesCount, 0);

    const bucketTotals: Record<DebtAgingBucket, { count: number; amount: number }> = {
      '1-15': { count: 0, amount: 0 },
      '16-30': { count: 0, amount: 0 },
      '31-60': { count: 0, amount: 0 },
      '60+': { count: 0, amount: 0 },
    };

    const statusTotals: Record<string, { count: number; amount: number }> = {};
    STATUS_META.forEach((s) => {
      statusTotals[s.status] = { count: 0, amount: 0 };
    });

    let callbacksDueAmount = 0;
    let callbacksDueCount = 0;
    let promisesTotalAmount = 0;
    let promisesDueCount = 0;
    let brokenPromisesCount = 0;
    let brokenPromisesAmount = 0;
    let criticalAmount = 0;
    let criticalCount = 0;
    let unassignedCount = 0;
    let unassignedAmount = 0;
    let disputedEscalatedCount = 0;
    let disputedEscalatedAmount = 0;

    const collectorMap = new Map<
      string,
      { uid: string; name: string; count: number; amount: number }
    >();

    for (const acc of accounts) {
      // Aging bucket
      if (bucketTotals[acc.agingBucket]) {
        bucketTotals[acc.agingBucket].count += 1;
        bucketTotals[acc.agingBucket].amount += acc.totalOverdueBalance;
      }

      // Status
      if (!statusTotals[acc.debtStatus]) {
        statusTotals[acc.debtStatus] = { count: 0, amount: 0 };
      }
      statusTotals[acc.debtStatus].count += 1;
      statusTotals[acc.debtStatus].amount += acc.totalOverdueBalance;

      // Callbacks due today or overdue
      if (acc.nextCallbackDate && acc.nextCallbackDate <= todayStr) {
        callbacksDueCount += 1;
        callbacksDueAmount += acc.totalOverdueBalance;
      }

      // Promises
      if (acc.debtStatus === 'Promise to Pay') {
        promisesTotalAmount += acc.promisedAmount ?? acc.totalOverdueBalance;
      }
      if (acc.promiseToPayDate) {
        if (acc.promiseToPayDate === todayStr) {
          promisesDueCount += 1;
        } else if (acc.promiseToPayDate < todayStr && acc.debtStatus === 'Promise to Pay') {
          brokenPromisesCount += 1;
          brokenPromisesAmount += acc.totalOverdueBalance;
        }
      }

      // Critical 60+
      if (acc.maxDaysOverdue >= 60 || acc.cancellationRequested) {
        criticalCount += 1;
        criticalAmount += acc.totalOverdueBalance;
      }

      // Disputed / Escalated
      if (acc.debtStatus === 'Disputed' || acc.debtStatus === 'Escalated to CS') {
        disputedEscalatedCount += 1;
        disputedEscalatedAmount += acc.totalOverdueBalance;
      }

      // Collector workload
      if (!acc.assignedTo) {
        unassignedCount += 1;
        unassignedAmount += acc.totalOverdueBalance;
      } else {
        const existing = collectorMap.get(acc.assignedTo.uid);
        if (existing) {
          existing.count += 1;
          existing.amount += acc.totalOverdueBalance;
        } else {
          collectorMap.set(acc.assignedTo.uid, {
            uid: acc.assignedTo.uid,
            name: acc.assignedTo.name || 'Collector',
            count: 1,
            amount: acc.totalOverdueBalance,
          });
        }
      }
    }

    const agingData = (['1-15', '16-30', '31-60', '60+'] as DebtAgingBucket[]).map((bucket) => {
      const data = bucketTotals[bucket];
      const pct = totalBalance > 0 ? Math.round((data.amount / totalBalance) * 100) : 0;
      return {
        bucket,
        label: AGING_META[bucket].label,
        shortLabel: AGING_META[bucket].shortLabel,
        amount: Math.round(data.amount * 100) / 100,
        count: data.count,
        pct,
        color: AGING_META[bucket].color,
      };
    });

    const statusData = STATUS_META.map((meta) => {
      const data = statusTotals[meta.status] || { count: 0, amount: 0 };
      const pct = accounts.length > 0 ? Math.round((data.count / accounts.length) * 100) : 0;
      return {
        status: meta.status,
        label: meta.label,
        color: meta.color,
        count: data.count,
        amount: Math.round(data.amount * 100) / 100,
        pct,
      };
    }).filter((s) => s.count > 0 || s.status === 'Pending Call');

    const topDebtors = [...accounts]
      .sort((a, b) => b.totalOverdueBalance - a.totalOverdueBalance)
      .slice(0, 5);

    const workloadList = [
      ...(unassignedCount > 0
        ? [
            {
              uid: 'unassigned',
              name: 'Unassigned Pool',
              count: unassignedCount,
              amount: unassignedAmount,
            },
          ]
        : []),
      ...Array.from(collectorMap.values()).sort((a, b) => b.amount - a.amount),
    ].slice(0, 6);

    return {
      totalBalance: summary && canDistribute ? summary.totalOverdueAmount : totalBalance,
      totalAccounts: summary && canDistribute ? summary.totalOverdueAccounts : accounts.length,
      totalInvoices: summary && canDistribute ? summary.totalOverdueInvoices : totalInvoices,
      callbacksDueCount: summary && canDistribute ? summary.callbacksDueToday : callbacksDueCount,
      callbacksDueAmount,
      promisesDueCount: summary && canDistribute ? summary.promisesDueToday : promisesDueCount,
      promisesTotalAmount,
      brokenPromisesCount: summary && canDistribute ? summary.brokenPromises : brokenPromisesCount,
      brokenPromisesAmount,
      criticalCount,
      criticalAmount,
      unassignedCount,
      unassignedAmount,
      disputedEscalatedCount,
      disputedEscalatedAmount,
      agingData,
      statusData,
      topDebtors,
      workloadList,
    };
  }, [accounts, summary, canDistribute, todayStr]);

  const maxDebtorBalance = analytics.topDebtors[0]?.totalOverdueBalance || 1;
  const maxWorkloadAmount = Math.max(...analytics.workloadList.map((w) => w.amount), 1);

  return (
    <div className="space-y-4">
      {/* Row 1: Asymmetric Executive Summary Strip (Zero Empty Card Voids) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Primary Exposure + Concentration Bar (5 cols) */}
        <div
          onClick={() => {
            onSelectTab('all');
            onSelectAgingBucket('all');
            onSelectStatus('all');
          }}
          className={`lg:col-span-5 p-5 rounded-2xl bg-white shadow-xs border transition-all cursor-pointer hover:shadow-md flex flex-col justify-between ${
            activeTab === 'all' && agingFilter === 'all' && statusFilter === 'all'
              ? 'border-[#095c7b] ring-2 ring-[#095c7b]/20'
              : 'border-slate-200 hover:border-[#095c7b]/40'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Total Overdue Exposure
              </span>
              <div className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums tracking-tight mt-1">
                ${analytics.totalBalance.toLocaleString('en-AU', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="text-xs text-slate-600 font-medium mt-0.5 tabular-nums">
                {analytics.totalAccounts} overdue accounts · {analytics.totalInvoices} past-due invoices
              </div>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#095c7b]/10 text-[#095c7b] shrink-0">
              <TrendingUp className="w-3.5 h-3.5" />
              Live Ledger
            </span>
          </div>

          {/* Stacked Risk Concentration Bar */}
          <div className="mt-4 pt-3 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-1.5">
              <span>Risk Concentration by Aging Tier</span>
              <span className="text-slate-400">Click tier to filter</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex gap-0.5">
              {analytics.agingData.map((item) => {
                if (item.pct <= 0) return null;
                const isSelected = agingFilter === item.bucket;
                const isDimmed = agingFilter !== 'all' && !isSelected;
                return (
                  <button
                    key={item.bucket}
                    type="button"
                    title={`${item.label}: ${formatCurrencyRounded(item.amount)} (${item.pct}%)`}
                    onClick={() =>
                      onSelectAgingBucket(agingFilter === item.bucket ? 'all' : item.bucket)
                    }
                    style={{
                      width: `${Math.max(item.pct, 4)}%`,
                      backgroundColor: item.color,
                      opacity: isDimmed ? 0.3 : 1,
                    }}
                    className="h-full transition-all hover:brightness-110 cursor-pointer first:rounded-l-full last:rounded-r-full"
                  />
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {analytics.agingData.map((item) => {
                const isSelected = agingFilter === item.bucket;
                return (
                  <button
                    key={item.bucket}
                    type="button"
                    onClick={() =>
                      onSelectAgingBucket(agingFilter === item.bucket ? 'all' : item.bucket)
                    }
                    className={`inline-flex items-center gap-1.5 text-[11px] rounded-md px-1.5 py-0.5 transition-all cursor-pointer tabular-nums ${
                      isSelected
                        ? 'bg-slate-900 text-white font-bold'
                        : 'text-slate-600 hover:bg-slate-100 font-medium'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span>{item.shortLabel}</span>
                    <span className={isSelected ? 'text-white/90' : 'text-slate-900 font-bold'}>
                      {item.pct}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Today's Action & Commitments (4 cols) */}
        <div className="lg:col-span-4 p-5 rounded-2xl bg-white shadow-xs border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Today&apos;s Action &amp; Commitments
            </span>
            <Clock className="w-4 h-4 text-sky-600" />
          </div>

          <div className="grid grid-cols-2 gap-3 mt-3">
            <button
              type="button"
              onClick={() => {
                onSelectTab('action_today');
                onSelectAgingBucket('all');
              }}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                activeTab === 'action_today'
                  ? 'bg-sky-50 border-sky-400 ring-2 ring-sky-400/25'
                  : 'bg-slate-50/70 border-slate-200/80 hover:bg-sky-50/50 hover:border-sky-300'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600">Action Due Today</div>
              <div className="text-2xl font-black text-sky-700 tabular-nums mt-0.5">
                {analytics.callbacksDueCount}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {analytics.callbacksDueAmount > 0
                  ? `${formatCurrencyRounded(analytics.callbacksDueAmount)} at stake`
                  : 'Scheduled callbacks'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectStatus(statusFilter === 'Promise to Pay' ? 'all' : 'Promise to Pay');
                onSelectTab('all');
              }}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                statusFilter === 'Promise to Pay'
                  ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-400/25'
                  : 'bg-slate-50/70 border-slate-200/80 hover:bg-emerald-50/50 hover:border-emerald-300'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                <span>Promises Due</span>
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              </div>
              <div className="text-2xl font-black text-emerald-700 tabular-nums mt-0.5">
                {analytics.promisesDueCount}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                {analytics.brokenPromisesCount > 0 ? (
                  <span className="text-rose-600 font-bold">
                    {analytics.brokenPromisesCount} broken promises
                  </span>
                ) : (
                  `${formatCurrencyRounded(analytics.promisesTotalAmount)} pledged`
                )}
              </div>
            </button>
          </div>
        </div>

        {/* High-Risk & Allocation Pulse (3 cols) */}
        <div className="lg:col-span-3 p-5 rounded-2xl bg-white shadow-xs border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Priority Triage
            </span>
            <Flame className="w-4 h-4 text-rose-600" />
          </div>

          <div className="space-y-2.5 mt-3">
            <button
              type="button"
              onClick={() => onSelectTab(activeTab === 'critical_60' ? 'all' : 'critical_60')}
              className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                activeTab === 'critical_60'
                  ? 'bg-red-50 border-red-400 ring-2 ring-red-400/25'
                  : 'bg-red-50/40 border-red-200/80 hover:bg-red-50'
              }`}
            >
              <div className="text-left">
                <div className="text-[11px] font-bold text-red-900">Critical 60+ Days</div>
                <div className="text-[11px] text-red-700/80 tabular-nums">
                  {analytics.criticalCount} accounts
                </div>
              </div>
              <div className="text-sm font-black text-red-700 tabular-nums">
                {formatCurrencyRounded(analytics.criticalAmount)}
              </div>
            </button>

            {canDistribute && analytics.unassignedCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectTab(activeTab === 'unassigned' ? 'all' : 'unassigned')}
                className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                  activeTab === 'unassigned'
                    ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-400/25'
                    : 'bg-amber-50/40 border-amber-200/80 hover:bg-amber-50'
                }`}
              >
                <div className="text-left">
                  <div className="text-[11px] font-bold text-amber-900">Unallocated Pool</div>
                  <div className="text-[11px] text-amber-700/80 tabular-nums">
                    {analytics.unassignedCount} unassigned
                  </div>
                </div>
                <div className="text-sm font-black text-amber-800 tabular-nums">
                  {formatCurrencyRounded(analytics.unassignedAmount)}
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onSelectStatus(statusFilter === 'Disputed' ? 'all' : 'Disputed')
                }
                className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between transition-all cursor-pointer ${
                  statusFilter === 'Disputed'
                    ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-400/25'
                    : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100/80'
                }`}
              >
                <div className="text-left">
                  <div className="text-[11px] font-bold text-slate-800">Disputed / Escalated</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {analytics.disputedEscalatedCount} accounts
                  </div>
                </div>
                <div className="text-sm font-black text-slate-900 tabular-nums">
                  {formatCurrencyRounded(analytics.disputedEscalatedAmount)}
                </div>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Visual Analytics Bento Grid (3 Interactive Charts) */}
      {showCharts && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Chart 1: Aging Debt Exposure Bar Chart (5 cols) */}
          <div className="lg:col-span-5 p-5 rounded-2xl bg-white shadow-xs border border-slate-200 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-[#095c7b]/10 text-[#095c7b]">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Overdue Debt by Aging Tier</h2>
                  <p className="text-[11px] text-slate-500">
                    Click any bar to filter the call queue below
                  </p>
                </div>
              </div>

              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => setAgingMetric('amount')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                    agingMetric === 'amount'
                      ? 'bg-white text-[#095c7b] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Balance ($)
                </button>
                <button
                  type="button"
                  onClick={() => setAgingMetric('count')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                    agingMetric === 'count'
                      ? 'bg-white text-[#095c7b] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Accounts (#)
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-[210px]">
              <ChartContainer config={agingChartConfig} className="h-[210px] w-full aspect-auto">
                <BarChart
                  data={analytics.agingData}
                  margin={{ top: 24, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: '#475569', fontSize: 11, fontWeight: 600 }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    tickFormatter={(v) =>
                      agingMetric === 'amount' ? formatCompactCurrency(Number(v)) : String(v)
                    }
                  />
                  <ChartTooltip
                    cursor={{ fill: '#f1f5f9' }}
                    content={
                      <ChartTooltipContent
                        formatter={(value, _name, item) => {
                          const payload = item?.payload;
                          if (!payload) return String(value);
                          return (
                            <div className="flex flex-col gap-0.5 tabular-nums">
                              <span className="font-bold text-slate-900">
                                {formatCurrencyRounded(payload.amount)} ({payload.pct}%)
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {payload.count} overdue accounts
                              </span>
                            </div>
                          );
                        }}
                      />
                    }
                  />
                  <Bar
                    dataKey={agingMetric}
                    radius={[8, 8, 0, 0]}
                    maxBarSize={56}
                    className="cursor-pointer"
                    onClick={(data: any) => {
                      if (data?.bucket) {
                        onSelectAgingBucket(
                          agingFilter === data.bucket ? 'all' : data.bucket
                        );
                      }
                    }}
                  >
                    {analytics.agingData.map((entry) => {
                      const isDimmed = agingFilter !== 'all' && agingFilter !== entry.bucket;
                      return (
                        <Cell
                          key={entry.bucket}
                          fill={entry.color}
                          fillOpacity={isDimmed ? 0.25 : 0.92}
                          stroke={agingFilter === entry.bucket ? '#0f172a' : 'none'}
                          strokeWidth={agingFilter === entry.bucket ? 2 : 0}
                        />
                      );
                    })}
                    <LabelList
                      dataKey={agingMetric}
                      position="top"
                      formatter={(v: number) =>
                        agingMetric === 'amount' ? formatCompactCurrency(v) : `${v}`
                      }
                      style={{ fill: '#0f172a', fontSize: 11, fontWeight: 700 }}
                    />
                  </Bar>
                </BarChart>
              </ChartContainer>
            </div>
          </div>

          {/* Chart 2: Collection Pipeline by Status Donut (4 cols) */}
          <div className="lg:col-span-4 p-5 rounded-2xl bg-white shadow-xs border border-slate-200 flex flex-col">
            <div className="flex items-center gap-2 mb-3">
              <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                <PieChartIcon className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Collection Pipeline Status</h2>
                <p className="text-[11px] text-slate-500">
                  Where accounts sit in follow-up · Click to filter
                </p>
              </div>
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 items-center gap-3">
              <div className="sm:col-span-5 relative h-[175px] flex items-center justify-center">
                <ChartContainer config={statusChartConfig} className="h-[175px] w-full aspect-square">
                  <PieChart>
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          formatter={(value, _name, item) => {
                            const payload = item?.payload;
                            if (!payload) return String(value);
                            return (
                              <div className="flex flex-col gap-0.5 tabular-nums">
                                <span className="font-bold text-slate-900">
                                  {payload.count} accounts ({payload.pct}%)
                                </span>
                                <span className="text-[11px] text-slate-500">
                                  {formatCurrencyRounded(payload.amount)}
                                </span>
                              </div>
                            );
                          }}
                        />
                      }
                    />
                    <Pie
                      data={analytics.statusData}
                      dataKey="count"
                      nameKey="label"
                      innerRadius={46}
                      outerRadius={68}
                      paddingAngle={3}
                      strokeWidth={0}
                      className="cursor-pointer"
                      onClick={(data: any) => {
                        if (data?.status) {
                          onSelectStatus(statusFilter === data.status ? 'all' : data.status);
                        }
                      }}
                    >
                      {analytics.statusData.map((entry) => {
                        const isDimmed =
                          statusFilter !== 'all' && statusFilter !== entry.status;
                        return (
                          <Cell
                            key={entry.status}
                            fill={entry.color}
                            fillOpacity={isDimmed ? 0.25 : 0.92}
                          />
                        );
                      })}
                    </Pie>
                  </PieChart>
                </ChartContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-lg font-black text-slate-900 tabular-nums leading-none">
                    {accounts.length}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500 mt-0.5">
                    Accounts
                  </span>
                </div>
              </div>

              <div className="sm:col-span-7 space-y-1.5">
                {analytics.statusData.map((item) => {
                  const isSelected = statusFilter === item.status;
                  return (
                    <button
                      key={item.status}
                      type="button"
                      onClick={() =>
                        onSelectStatus(isSelected ? 'all' : item.status)
                      }
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50/70 border-slate-200/60 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-[11px] font-semibold truncate">{item.label}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span
                          className={`text-[11px] font-bold ${
                            isSelected ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {item.count}
                        </span>
                        <span
                          className={`text-[10px] ${
                            isSelected ? 'text-white/75' : 'text-slate-400'
                          }`}
                        >
                          {formatCompactCurrency(item.amount)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Chart 3: Top Debtors / Collector Workload (3 cols) */}
          <div className="lg:col-span-3 p-5 rounded-2xl bg-white shadow-xs border border-slate-200 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-1.5 rounded-lg bg-rose-50 text-rose-600 shrink-0">
                  {priorityMode === 'top_debtors' ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <Users className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 truncate">
                    {priorityMode === 'top_debtors' ? 'Top 5 Debtors' : 'Collector Load'}
                  </h2>
                  <p className="text-[11px] text-slate-500 truncate">
                    {priorityMode === 'top_debtors'
                      ? 'Click to open workbench'
                      : 'Click to filter queue'}
                  </p>
                </div>
              </div>

              {canDistribute && (
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200/80 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPriorityMode('top_debtors')}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-all cursor-pointer ${
                      priorityMode === 'top_debtors'
                        ? 'bg-white text-[#095c7b] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Debtors
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriorityMode('workload')}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-all cursor-pointer ${
                      priorityMode === 'workload'
                        ? 'bg-white text-[#095c7b] shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Team
                  </button>
                </div>
              )}
            </div>

            {priorityMode === 'top_debtors' ? (
              <div className="space-y-2.5 flex-1 flex flex-col justify-center">
                {analytics.topDebtors.length === 0 ? (
                  <div className="text-xs text-slate-400 text-center py-6">
                    No overdue accounts in view
                  </div>
                ) : (
                  analytics.topDebtors.map((acc) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((acc.totalOverdueBalance / maxDebtorBalance) * 100)
                    );
                    const barColor = AGING_META[acc.agingBucket]?.color || '#095c7b';
                    return (
                      <button
                        key={acc.companyId}
                        type="button"
                        onClick={() => onOpenAccount(acc)}
                        className="w-full text-left group cursor-pointer rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-800 truncate group-hover:text-[#095c7b] flex items-center gap-1">
                            <span className="truncate">{acc.companyName}</span>
                            <ArrowUpRight className="w-3 h-3 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
                          </span>
                          <span className="font-extrabold text-slate-900 tabular-nums shrink-0">
                            {formatCurrencyRounded(acc.totalOverdueBalance)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${widthPct}%`, backgroundColor: barColor }}
                            />
                          </div>
                          <span className="text-[10px] font-bold text-slate-500 tabular-nums shrink-0">
                            {acc.maxDaysOverdue}d
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="space-y-2.5 flex-1 flex flex-col justify-center">
                {analytics.workloadList.length === 0 ? (
                  <div className="text-xs text-slate-400 text-center py-6">
                    No collector allocations yet
                  </div>
                ) : (
                  analytics.workloadList.map((item) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((item.amount / maxWorkloadAmount) * 100)
                    );
                    const isSelected = assigneeFilter === item.uid;
                    return (
                      <button
                        key={item.uid}
                        type="button"
                        onClick={() =>
                          onSelectAssignee(isSelected ? 'all' : item.uid)
                        }
                        className={`w-full text-left cursor-pointer rounded-lg p-1.5 -mx-1.5 transition-colors ${
                          isSelected ? 'bg-[#095c7b]/10' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span
                            className={`font-semibold truncate ${
                              isSelected ? 'text-[#095c7b]' : 'text-slate-800'
                            }`}
                          >
                            {item.name}
                          </span>
                          <span className="font-bold text-slate-900 tabular-nums shrink-0">
                            {item.count} · {formatCompactCurrency(item.amount)}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${widthPct}%`,
                              backgroundColor:
                                item.uid === 'unassigned' ? '#f59e0b' : '#095c7b',
                            }}
                          />
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
