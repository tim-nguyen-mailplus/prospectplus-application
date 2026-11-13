'use client';

import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { TrendingUp, TrendingDown, Calendar, BarChart2 } from 'lucide-react';
import {
  MonthlyCommissionSummary,
  formatCurrency,
} from './commission-utils';

interface MonthOnMonthTrendProps {
  series: MonthlyCommissionSummary[];
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  isFranchiseeView: boolean;
}

export function MonthOnMonthTrend({
  series,
  selectedMonth,
  onSelectMonth,
  isFranchiseeView,
}: MonthOnMonthTrendProps) {
  // Format data for chart
  const chartData = series.map((s) => ({
    rawMonth: s.month,
    name: s.formattedMonth,
    totalCommEx: s.totalCommissionExGst,
    paidCommInc: s.paidCommissionIncGst,
    awaitingCommInc: s.awaitingCommissionIncGst,
    invoicedEx: s.customerInvoicedExGst,
    retainedEx: s.franchisorRetainedExGst,
  }));

  const customTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || !payload.length) return null;
    const data = payload[0].payload;
    return (
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-md text-xs space-y-1.5 font-sans min-w-[220px]">
        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1 flex items-center justify-between">
          <span>{label}</span>
          <span className="text-[10px] font-mono text-slate-500 font-normal">
            {data.rawMonth}
          </span>
        </div>
        <div className="flex justify-between items-center text-slate-700">
          <span>Commission (Ex GST):</span>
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
        {!isFranchiseeView && (
          <div className="flex justify-between items-center text-slate-600 pt-1 border-t border-slate-100">
            <span>Customer Sales Billed:</span>
            <span className="font-mono">{formatCurrency(data.invoicedEx)}</span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Chart Card */}
      <Card className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        <CardHeader className="pb-2 border-b border-slate-100">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <CardTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
                <BarChart2 className="h-4 w-4 text-[#095c7b]" />
                Month-on-Month Commission Trajectory
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                {isFranchiseeView
                  ? 'Historical view of your commission earnings partitioned by settled cash vs awaiting customer payment.'
                  : 'Historical view of total franchise network commission liability and settlement cashflow.'}
              </CardDescription>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <span>Paid (Inc GST)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span>Awaiting Customer Pay</span>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="h-[280px] w-full">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No historical billing data available for this selection.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartData}
                  margin={{ top: 10, right: 15, left: -5, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="paidGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="awaitingGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.25} />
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
                Click any row to jump into that specific month&apos;s detailed commission statement.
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
                  <th className="py-3 px-3 text-center">Bills</th>
                  <th className="py-3 px-4 text-right">MoM Growth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...series].reverse().map((row) => {
                  const isSelected = selectedMonth === row.month;
                  const mom = row.momDeltaCommissionExGst;
                  return (
                    <tr
                      key={row.month}
                      onClick={() => onSelectMonth(row.month)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#095c7b]/5 hover:bg-[#095c7b]/10 font-semibold'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {row.formattedMonth}
                          </span>
                          {isSelected && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#095c7b] text-white font-mono">
                              Active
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
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 bg-emerald-50/40">
                        {formatCurrency(row.paidCommissionIncGst)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-amber-700 bg-amber-50/40">
                        {formatCurrency(row.awaitingCommissionIncGst)}
                      </td>
                      {!isFranchiseeView && (
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                          {formatCurrency(row.franchisorRetainedExGst)}{' '}
                          <span className="text-[10px] text-slate-400">
                            ({row.retainedMarginPercent}%)
                          </span>
                        </td>
                      )}
                      <td className="py-3 px-3 text-center font-mono tabular-nums text-slate-600">
                        {row.paidBillsCount} / {row.billsCount}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {mom && mom.delta !== 0 ? (
                          <div className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <span
                              className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[11px] font-semibold ${
                                mom.isPositive
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border border-amber-200'
                              }`}
                            >
                              {mom.isPositive ? (
                                <TrendingUp className="h-3 w-3" />
                              ) : (
                                <TrendingDown className="h-3 w-3" />
                              )}
                              {mom.formattedPercent}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400 font-mono text-[11px]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

