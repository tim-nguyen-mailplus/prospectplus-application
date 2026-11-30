'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertTriangle,
  FileText,
  Layers,
  PieChart as PieChartIcon,
  RefreshCw,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { InvoicingReportingPayload } from '@/lib/invoicing-completion-reporting';

interface InvoicingCompletionReportingProps {
  report: InvoicingReportingPayload | null;
  isLoading: boolean;
  errorMsg: string | null;
  onRetry: () => void;
  billingMonthLabel: string;
  gstMode: 'inc' | 'ex';
}

const CHART_PALETTE = ['#095c7b', '#10b981', '#0ea5e9', '#f59e0b', '#64748b'];

function formatAud(amount: number): string {
  return new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

function formatCompactAud(amount: number): string {
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(0)}k`;
  return `$${amount.toFixed(0)}`;
}

export function InvoicingCompletionReporting({
  report,
  isLoading,
  errorMsg,
  onRetry,
  billingMonthLabel,
  gstMode,
}: InvoicingCompletionReportingProps) {
  if (errorMsg) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-sm space-y-3">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-900">Unable to load invoicing analytics</p>
          <p className="text-xs text-red-600">{errorMsg}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="border-slate-200 text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Retry
        </Button>
      </div>
    );
  }

  const totals = report?.totals;
  const partnerChartData = (report?.partnerPrograms || []).map((p) => ({
    name: p.partnerProgram,
    value: gstMode === 'inc' ? p.totalValueIncGst : p.totalValueExGst,
  }));

  const typeChartData = (report?.invoiceTypes || []).map((t) => ({
    name: t.invoiceType,
    value: gstMode === 'inc' ? t.totalValueIncGst : t.totalValueExGst,
  }));

  const invoicedCount = totals?.customersInvoiced || 0;
  const cancelCount = totals?.cancellationRequestedCount || 0;
  const uninvoicedOtherCount = totals?.customersNotInvoiced || 0;
  const outcomeTotal = invoicedCount + uninvoicedOtherCount + cancelCount;

  const invoicedPct = outcomeTotal > 0 ? ((invoicedCount / outcomeTotal) * 100).toFixed(1) : '0.0';

  const customerOutcomeData = [
    {
      name: 'Customers Invoiced',
      value: invoicedCount,
      color: '#10b981',
      pct: invoicedPct,
    },
    {
      name: 'Not Invoiced',
      value: uninvoicedOtherCount,
      color: '#94a3b8',
      pct: outcomeTotal > 0 ? ((uninvoicedOtherCount / outcomeTotal) * 100).toFixed(1) : '0.0',
    },
    {
      name: 'Requested to Cancel',
      value: cancelCount,
      color: '#ef4444',
      pct: outcomeTotal > 0 ? ((cancelCount / outcomeTotal) * 100).toFixed(1) : '0.0',
    },
  ];
  const nonZeroOutcomeData = customerOutcomeData.filter((d) => d.value > 0);

  return (
    <section
      aria-label={`Completed franchisees visual analytics for ${billingMonthLabel}`}
      className="grid grid-cols-1 lg:grid-cols-3 gap-6"
    >
      {/* 1. Customer Invoicing Outcomes Pie Chart */}
      <div className="rounded-xl border border-slate-200/90 bg-white shadow-sm overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/60">
          <div className="flex items-center gap-2">
            <PieChartIcon className="h-4 w-4 text-[#095c7b]" />
            <h2 className="text-sm font-semibold text-slate-800">Customer Outcomes</h2>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {isLoading ? '…' : `${outcomeTotal.toLocaleString()} completed-territory`}
          </span>
        </div>

        <div className="p-5 space-y-5 flex-1">
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-48 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : outcomeTotal === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-500">
              No completed franchisee customer data for {billingMonthLabel}.
            </div>
          ) : (
            <>
              <div className="relative h-52 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroOutcomeData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      startAngle={90}
                      endAngle={-270}
                      innerRadius={54}
                      outerRadius={82}
                      paddingAngle={2}
                      cornerRadius={3}
                      stroke="#ffffff"
                      strokeWidth={2}
                    >
                      {nonZeroOutcomeData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: any, name: any, item: any) => [
                        `${Number(val).toLocaleString()} customers (${item?.payload?.pct ?? '0.0'}%)`,
                        String(name),
                      ]}
                      contentStyle={{
                        borderRadius: '8px',
                        borderColor: '#e2e8f0',
                        fontSize: '12px',
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-xl font-bold tracking-tight text-slate-900 tabular-nums">
                    {invoicedPct}%
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">invoiced</span>
                </div>
              </div>

              <div className="overflow-x-auto border rounded-lg border-slate-200/80">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                      <TableHead className="text-xs font-semibold text-slate-700">Outcome</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Customers</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Share</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {customerOutcomeData.map((d) => (
                      <TableRow key={d.name} className="hover:bg-slate-50/60">
                        <TableCell className="text-xs font-medium text-slate-800">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: d.color }}
                            />
                            <span>{d.name}</span>
                          </div>
                          {d.name === 'Customers Invoiced' &&
                            (totals?.productOnlyNoServicesCount || 0) > 0 && (
                              <div className="mt-0.5 pl-4 text-[11px] font-normal text-emerald-700">
                                incl. {totals!.productOnlyNoServicesCount} product-only (marked No Services)
                              </div>
                            )}
                        </TableCell>
                        <TableCell className="text-xs text-right font-semibold tabular-nums text-slate-900">
                          {d.value.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-500">
                          {d.pct}%
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 2. Partner Programs */}
      <div className="rounded-xl border border-slate-200/90 bg-white shadow-sm overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/60">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#095c7b]" />
            <h2 className="text-sm font-semibold text-slate-800">By Partner Program</h2>
          </div>
          <span className="text-xs text-slate-500">
            {gstMode === 'inc' ? 'Inc GST' : 'Ex GST'}
          </span>
        </div>

        <div className="p-5 space-y-5 flex-1">
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-48 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : partnerChartData.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-500">
              No completed-franchisee invoices for {billingMonthLabel}.
            </div>
          ) : (
            <>
              <div className="h-52 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={partnerChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis
                      type="number"
                      tickFormatter={formatCompactAud}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={118}
                      tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val: any) => [formatAud(Number(val)), 'Invoiced Value']}
                      contentStyle={{
                        borderRadius: '8px',
                        borderColor: '#e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={24}>
                      {partnerChartData.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border rounded-lg border-slate-200/80">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                      <TableHead className="text-xs font-semibold text-slate-700">Program</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Cust.</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inv.</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Value</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Share</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report!.partnerPrograms.map((p, idx) => (
                      <TableRow key={p.partnerProgram} className="hover:bg-slate-50/60">
                        <TableCell className="text-xs font-medium text-slate-800 flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                          />
                          {p.partnerProgram}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-700">
                          {p.customersInvoiced.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-600">
                          {p.invoiceCount.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs text-right font-semibold tabular-nums text-slate-900">
                          {formatAud(gstMode === 'inc' ? p.totalValueIncGst : p.totalValueExGst)}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-500">
                          {p.sharePct.toFixed(1)}%
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 3. Invoice Types */}
      <div className="rounded-xl border border-slate-200/90 bg-white shadow-sm overflow-hidden flex flex-col">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50/60">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#095c7b]" />
            <h2 className="text-sm font-semibold text-slate-800">By Invoice Type</h2>
          </div>
          <span className="text-xs text-slate-500">
            {gstMode === 'inc' ? 'Inc GST' : 'Ex GST'}
          </span>
        </div>

        <div className="p-5 space-y-5 flex-1">
          {isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-48 w-full rounded-lg" />
              <Skeleton className="h-24 w-full rounded-lg" />
            </div>
          ) : typeChartData.length === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-500">
              No completed-franchisee invoices for {billingMonthLabel}.
            </div>
          ) : (
            <>
              <div className="h-52 w-full" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={typeChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis
                      type="number"
                      tickFormatter={formatCompactAud}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={118}
                      tick={{ fontSize: 11, fill: '#334155', fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val: any) => [formatAud(Number(val)), 'Invoiced Value']}
                      contentStyle={{
                        borderRadius: '8px',
                        borderColor: '#e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={24}>
                      {typeChartData.map((_, idx) => (
                        <Cell
                          key={idx}
                          fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto border rounded-lg border-slate-200/80">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                      <TableHead className="text-xs font-semibold text-slate-700">Type</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Cust.</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Inv.</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Value</TableHead>
                      <TableHead className="text-xs font-semibold text-slate-700 text-right">Share</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report!.invoiceTypes.map((t, idx) => (
                      <TableRow key={t.invoiceType} className="hover:bg-slate-50/60">
                        <TableCell className="text-xs font-medium text-slate-800 flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                          />
                          {t.invoiceType}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-700">
                          {t.customersInvoiced.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-600">
                          {t.invoiceCount.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs text-right font-semibold tabular-nums text-slate-900">
                          {formatAud(gstMode === 'inc' ? t.totalValueIncGst : t.totalValueExGst)}
                        </TableCell>
                        <TableCell className="text-xs text-right tabular-nums text-slate-500">
                          {t.sharePct.toFixed(1)}%
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
