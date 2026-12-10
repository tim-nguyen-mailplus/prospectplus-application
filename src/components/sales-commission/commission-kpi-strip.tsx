'use client';

import React from 'react';
import { Building2, DollarSign, Layers, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { SalesCommissionSummary } from '@/lib/sales-commission-types';
import { cn } from '@/lib/utils';

interface CommissionKpiStripProps {
  summary: SalesCommissionSummary;
  discrepanciesOnly: boolean;
  onToggleDiscrepancies: () => void;
  isLoading?: boolean;
}

const currencyFmt = new Intl.NumberFormat('en-AU', {
  style: 'currency',
  currency: 'AUD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function CommissionKpiStrip({
  summary,
  discrepanciesOnly,
  onToggleDiscrepancies,
  isLoading = false,
}: CommissionKpiStripProps) {
  const avgMrr =
    summary.totalCustomers > 0 ? summary.totalMrr / summary.totalCustomers : 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>Signed Companies</span>
          <Building2 className="h-4 w-4 text-[#095c7b]" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {isLoading ? '—' : summary.totalCustomers.toLocaleString('en-AU')}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          {summary.totalResells > 0
            ? `${summary.totalResells} resell${summary.totalResells === 1 ? '' : 's'} · Avg ${currencyFmt.format(avgMrr)} MRR`
            : `Avg ${currencyFmt.format(avgMrr)} MRR / account`}
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>Total Signed MRR (Ex-GST)</span>
          <DollarSign className="h-4 w-4 text-[#10b981]" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {isLoading ? '—' : currencyFmt.format(summary.totalMrr)}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          Across {summary.byAccountManager.length} account manager{summary.byAccountManager.length === 1 ? '' : 's'}
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>Services Signed Up</span>
          <Layers className="h-4 w-4 text-[#095c7b]" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {isLoading ? '—' : summary.totalServices.toLocaleString('en-AU')}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          {summary.totalCustomers > 0
            ? `${(summary.totalServices / summary.totalCustomers).toFixed(1)} services / customer`
            : 'No active services'}
        </p>
      </div>

      <button
        type="button"
        onClick={onToggleDiscrepancies}
        className={cn(
          'text-left bg-white rounded-xl border px-4 py-3.5 shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#095c7b]',
          discrepanciesOnly
            ? 'border-amber-400 bg-amber-50/70'
            : summary.discrepancyCount > 0
              ? 'border-amber-200 hover:border-amber-300'
              : 'border-slate-200/80 hover:border-slate-300'
        )}
      >
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>AM Attribution Audits</span>
          {summary.discrepancyCount > 0 ? (
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          )}
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {isLoading ? '—' : summary.discrepancyCount.toLocaleString('en-AU')}
        </div>
        <p className="mt-1 text-xs text-slate-600">
          {discrepanciesOnly
            ? 'Showing discrepancies only · Click to show all'
            : summary.discrepancyCount > 0
              ? 'Signup AM differs from current AM · Click to filter'
              : 'All signup AMs match current records'}
        </p>
      </button>
    </div>
  );
}
