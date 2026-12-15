'use client';

import React from 'react';
import { Building2, DollarSign, CalendarCheck2, AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react';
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
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>Accounts in View</span>
          <Building2 className="h-4 w-4 text-[#095c7b]" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {isLoading ? '—' : summary.totalCustomers.toLocaleString('en-AU')}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          {summary.totalCustomers - summary.totalResells} new signups · {summary.totalResells} resells
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>3+ Mo Qualified MRR</span>
          <DollarSign className="h-4 w-4 text-[#10b981]" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-[#095c7b] tabular-nums">
          {isLoading ? '—' : currencyFmt.format(summary.qualified3mMrr)}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          {summary.qualified3mCount} qualified (3+ mo) · {summary.building1to2mCount} in 1–2 mo window
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>1st Invoice Timing</span>
          <CalendarCheck2 className="h-4 w-4 text-[#095c7b]" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
          {isLoading ? '—' : `${summary.startMonthCount} / ${summary.nextMonthCarryoverCount}`}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          {summary.startMonthCount} start · {summary.nextMonthCarryoverCount} +1 mo · {summary.delayedInvoiceCount} +2+ mo · {summary.notEligibleCount - summary.delayedInvoiceCount} none
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-3.5 shadow-sm">
        <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
          <span>Finance Approved</span>
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
        </div>
        <div className="mt-1.5 text-2xl font-bold tracking-tight text-emerald-700 tabular-nums">
          {isLoading ? '—' : currencyFmt.format(summary.financeApprovedMrr)}
        </div>
        <p className="mt-1 text-xs text-slate-500 tabular-nums">
          {summary.financeApprovedCount} approved · {summary.financePendingCount} pending · {summary.smConfirmedCount} SM confirmed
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
