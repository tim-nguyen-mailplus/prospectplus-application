'use client';

import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  CollectorPerformanceRow,
  DebtFunnelStage,
  DebtOutcomeBreakdownRow,
  DebtReportingKPIs,
  DebtReportingTrendPoint,
} from '@/lib/debt-reporting-types';
import { formatCurrencyRounded } from '@/lib/debt-management-types';
import {
  Activity,
  CheckCircle2,
  Filter,
  PieChart as PieChartIcon,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';

const trendChartConfig = {
  connectedCalls: { label: 'Connected Calls', color: '#095c7b' },
  unconnectedCalls: { label: 'Voicemail / No Answer', color: '#94a3b8' },
  postCallPaidAmount: { label: 'Collected Post-Call ($)', color: '#10b981' },
} satisfies ChartConfig;

const outcomeChartConfig = {
  count: { label: 'Logged Touches', color: '#095c7b' },
  convertedPaidInvoices: { label: 'Paid Post-Call', color: '#10b981' },
} satisfies ChartConfig;

const collectorChartConfig = {
  dollarsCollectedPostCall: { label: 'Collected Post-Call ($)', color: '#10b981' },
  phoneCalls: { label: 'Phone Calls Made', color: '#095c7b' },
} satisfies ChartConfig;

const ptpChartConfig = {
  Kept: { label: 'Promises Kept', color: '#10b981' },
  Broken: { label: 'Promises Broken', color: '#e11d48' },
  Pending: { label: 'Promises Pending', color: '#f59e0b' },
} satisfies ChartConfig;

const OUTCOME_COLORS: Record<string, string> = {
  'Spoke - Payment Promised': '#10b981',
  'Spoke - Payment Disputed': '#f59e0b',
  'Spoke - Customer Hardship': '#f97316',
  'Left Voicemail': '#64748b',
  'No Answer': '#94a3b8',
  'Sent Email / SMS': '#0284c7',
  'Escalated to CS': '#e11d48',
  'Fee Concession Applied': '#8b5cf6',
  'General Note': '#cbd5e1',
};

function formatCompactDollar(val: number): string {
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}k`;
  return `$${Math.round(val)}`;
}

interface DebtReportingChartsProps {
  kpis: DebtReportingKPIs;
  trends: DebtReportingTrendPoint[];
  outcomes: DebtOutcomeBreakdownRow[];
  funnel: DebtFunnelStage[];
  collectors: CollectorPerformanceRow[];
  attributionWindowDays: number;
}

export function DebtReportingCharts({
  kpis,
  trends,
  outcomes,
  funnel,
  collectors,
  attributionWindowDays,
}: DebtReportingChartsProps) {
  const ptpPieData = [
    { name: 'Kept', value: kpis.promisesKeptCount, fill: '#10b981' },
    { name: 'Broken', value: kpis.promisesBrokenCount, fill: '#e11d48' },
    { name: 'Pending', value: kpis.promisesPendingCount, fill: '#f59e0b' },
  ].filter((d) => d.value > 0);

  const topCollectors = collectors.slice(0, 8);
  const maxFunnelCount = Math.max(1, funnel[0]?.count || 1);

  return (
    <div className="space-y-5">
      {/* Row 1: Call Activity vs Post-Call Collections Trend (8 cols) + Collection Conversion Funnel (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-8 bg-white border-slate-200/90 shadow-sm rounded-xl">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#095c7b]" />
                  Daily Call Activity vs. Post-Call Collections ($)
                </CardTitle>
                <CardDescription className="text-xs text-slate-500 mt-0.5">
                  Stacked phone calls (connected vs. voicemail/no answer) overlaid with dollars paid within {attributionWindowDays} days of a call
                </CardDescription>
              </div>
              <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200 font-medium">
                {formatCurrencyRounded(kpis.dollarsCollectedPostCall)} Recovered
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-2">
            {trends.length === 0 ? (
              <div className="h-[280px] flex items-center justify-center text-sm text-slate-400">
                No call or payment activity recorded for this date range.
              </div>
            ) : (
              <ChartContainer config={trendChartConfig} className="h-[290px] w-full">
                <ComposedChart data={trends} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    minTickGap={18}
                  />
                  <YAxis
                    yAxisId="calls"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={36}
                    allowDecimals={false}
                  />
                  <YAxis
                    yAxisId="dollars"
                    orientation="right"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#10b981' }}
                    tickFormatter={(v) => formatCompactDollar(Number(v))}
                    width={52}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  <Bar
                    yAxisId="calls"
                    dataKey="connectedCalls"
                    stackId="calls"
                    fill="#095c7b"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={24}
                  />
                  <Bar
                    yAxisId="calls"
                    dataKey="unconnectedCalls"
                    stackId="calls"
                    fill="#94a3b8"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={24}
                  />
                  <Line
                    yAxisId="dollars"
                    type="monotone"
                    dataKey="postCallPaidAmount"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 2.5, fill: '#10b981' }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        {/* Collections Conversion Funnel */}
        <Card className="lg:col-span-4 bg-white border-slate-200/90 shadow-sm rounded-xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Filter className="h-4 w-4 text-[#095c7b]" />
              Collections Conversion Funnel
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Account progression from outreach to paid invoice
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-3 space-y-3.5">
            {funnel.map((stage, idx) => {
              const widthPct = Math.max(12, Math.round((stage.count / maxFunnelCount) * 100));
              const barColors = [
                'bg-[#095c7b]',
                'bg-[#0284c7]',
                'bg-amber-500',
                'bg-emerald-600',
              ];
              return (
                <div key={stage.stage} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">{stage.label}</span>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="font-bold text-slate-900">{stage.count}</span>
                      {idx > 0 && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] px-1.5 py-0 h-4 bg-slate-100 text-slate-700"
                        >
                          {stage.conversionFromPrevPercent}% step
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="w-full bg-slate-100 rounded-md h-6 overflow-hidden flex items-center">
                    <div
                      className={`h-full ${barColors[idx] || 'bg-[#095c7b]'} rounded-md transition-all duration-300 flex items-center px-2`}
                      style={{ width: `${widthPct}%` }}
                    >
                      <span className="text-[11px] font-semibold text-white tabular-nums truncate">
                        {stage.conversionFromTopPercent}%
                      </span>
                    </div>
                  </div>
                  {stage.amount !== undefined && stage.amount > 0 && (
                    <p className="text-[11px] text-emerald-700 font-medium text-right tabular-nums">
                      {formatCurrencyRounded(stage.amount)} collected
                    </p>
                  )}
                </div>
              );
            })}

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>Collector vs. Organic Split</span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatCurrencyRounded(kpis.dollarsCollectedPostCall)} vs.{' '}
                {formatCurrencyRounded(kpis.organicDollarsCollected)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Outcome Mix & Conversion (5 cols) + PTP Reliability (3 cols) + Collector Comparison (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Call Outcome Mix & Post-Call Conversion */}
        <Card className="lg:col-span-5 bg-white border-slate-200/90 shadow-sm rounded-xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#095c7b]" />
              Post-Call Outcomes & Conversion
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Volume by outcome and how many touches converted to a paid invoice
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            {outcomes.length === 0 ? (
              <div className="h-[260px] flex items-center justify-center text-sm text-slate-400">
                No call outcomes logged in this period.
              </div>
            ) : (
              <div className="space-y-3">
                <ChartContainer config={outcomeChartConfig} className="h-[220px] w-full">
                  <BarChart
                    data={outcomes}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} />
                    <YAxis
                      type="category"
                      dataKey="outcome"
                      width={150}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11, fill: '#334155' }}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={18}>
                      {outcomes.map((entry) => (
                        <Cell
                          key={entry.outcome}
                          fill={OUTCOME_COLORS[entry.outcome] || '#095c7b'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  {outcomes.slice(0, 4).map((o) => (
                    <div
                      key={o.outcome}
                      className="flex items-center justify-between text-xs bg-slate-50/80 rounded-lg px-2.5 py-1.5 border border-slate-100"
                    >
                      <span className="truncate text-slate-700 font-medium pr-2">{o.outcome}</span>
                      <span className="shrink-0 font-semibold text-emerald-700 tabular-nums">
                        {o.convertedPaidInvoices} paid ({o.conversionRatePercent}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Promise-to-Pay Reliability */}
        <Card className="lg:col-span-3 bg-white border-slate-200/90 shadow-sm rounded-xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Promise-to-Pay Reliability
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              {kpis.promisesMadeCount} promises ({formatCurrencyRounded(kpis.promisesMadeAmount)})
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2 flex flex-col items-center">
            {ptpPieData.length === 0 ? (
              <div className="h-[220px] flex items-center justify-center text-sm text-slate-400 text-center">
                No Promise-to-Pay commitments in this period.
              </div>
            ) : (
              <>
                <ChartContainer config={ptpChartConfig} className="h-[180px] w-full">
                  <PieChart>
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Pie
                      data={ptpPieData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      {ptpPieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Pie>
                  </PieChart>
                </ChartContainer>
                <div className="w-full space-y-1.5 mt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                      Kept On Time
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">
                      {kpis.promisesKeptCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                      Broken Promises
                    </span>
                    <span className="font-bold text-rose-700 tabular-nums">
                      {kpis.promisesBrokenCount}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                      Pending Due Date
                    </span>
                    <span className="font-bold text-amber-700 tabular-nums">
                      {kpis.promisesPendingCount}
                    </span>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Collector Performance Comparison */}
        <Card className="lg:col-span-4 bg-white border-slate-200/90 shadow-sm rounded-xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#095c7b]" />
              Recovered ($) by Collector
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Post-call dollars collected per debtor team member
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            {topCollectors.length === 0 ? (
              <div className="h-[250px] flex items-center justify-center text-sm text-slate-400">
                No collector activity in this period.
              </div>
            ) : (
              <ChartContainer config={collectorChartConfig} className="h-[250px] w-full">
                <BarChart
                  data={topCollectors}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                  <XAxis
                    type="number"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11 }}
                    tickFormatter={(v) => formatCompactDollar(Number(v))}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={110}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <ChartTooltip content={<ChartTooltipContent />} />
                  <Bar
                    dataKey="dollarsCollectedPostCall"
                    fill="#10b981"
                    radius={[0, 4, 4, 0]}
                    maxBarSize={20}
                  />
                </BarChart>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
