import React from 'react';
import {
  DollarSign,
  TrendingUp,
  TrendingDown,
  Clock,
  CheckCircle2,
  Percent,
  Receipt,
  Building2,
} from 'lucide-react';
import { MonthlyCommissionSummary, formatCurrency } from './commission-utils';

interface CommissionKpiCardsProps {
  summary: MonthlyCommissionSummary;
  isFranchiseeView: boolean;
  franchiseeName?: string;
  selectedMonth: string;
  isFiltering?: boolean;
}

export function CommissionKpiCards({
  summary,
  isFranchiseeView,
  selectedMonth,
  isFiltering = false,
}: CommissionKpiCardsProps) {
  const isAllMonths = !selectedMonth || selectedMonth === 'all';
  const momComm = summary.momDeltaCommissionExGst;
  const momRev = summary.momDeltaRevenueExGst;

  const realizedPayoutPct =
    summary.totalCommissionIncGst > 0
      ? Math.round((summary.paidCommissionIncGst / summary.totalCommissionIncGst) * 100)
      : 0;

  const avgCommPerBill =
    summary.billsCount > 0 ? summary.totalCommissionExGst / summary.billsCount : 0;

  if (isFranchiseeView) {
    return (
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative transition-all duration-200 ${
          isFiltering ? 'opacity-60 scale-[0.995]' : 'opacity-100 scale-100'
        }`}
        aria-busy={isFiltering}
      >
        {/* KPI 1: My Commission Earned */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Total Commission Earned
            </span>
            <div className="h-9 w-9 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center">
              <DollarSign className="h-4 w-4 text-[#095c7b]" />
            </div>
          </div>

          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900">
              {formatCurrency(summary.totalCommissionExGst)}{' '}
              <span className="text-xs font-normal text-slate-500">ex GST</span>
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {formatCurrency(summary.totalCommissionIncGst)} inc GST
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            {!isAllMonths && momComm ? (
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold font-mono tabular-nums ${
                    momComm.isPositive
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border border-amber-200'
                  }`}
                >
                  {momComm.isPositive ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {momComm.formattedPercent}
                </span>
                <span className="text-[11px] text-slate-500">vs prior month</span>
              </div>
            ) : (
              <span className="text-[11px] text-slate-500">All historical billing</span>
            )}
            <span className="text-[11px] font-mono font-medium text-slate-600">
              {summary.billsCount} bills
            </span>
          </div>
        </div>

        {/* KPI 2: Paid Cash Disbursed */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Paid Out to Me (Cash)
            </span>
            <div className="h-9 w-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </div>
          </div>

          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-emerald-700">
              {formatCurrency(summary.paidCommissionIncGst)}{' '}
              <span className="text-xs font-normal text-emerald-600">inc GST</span>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Customer invoice settled &amp; commission released
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500">Settled Invoices:</span>
            <span className="font-mono font-bold text-emerald-700">
              {summary.paidBillsCount} / {summary.billsCount} ({realizedPayoutPct}%)
            </span>
          </div>
        </div>

        {/* KPI 3: Awaiting Customer Payment */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Awaiting Customer Payment
            </span>
            <div className="h-9 w-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center">
              <Clock className="h-4 w-4 text-amber-600" />
            </div>
          </div>

          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-amber-700">
              {formatCurrency(summary.awaitingCommissionIncGst)}{' '}
              <span className="text-xs font-normal text-amber-600">inc GST</span>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Earned commission pending customer payment
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500">Pending Invoices:</span>
            <span className="font-mono font-bold text-amber-700">
              {summary.awaitingBillsCount} bills
            </span>
          </div>
        </div>

        {/* KPI 4: Commission Split Rate */}
        <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              Average Commission Rate
            </span>
            <div className="h-9 w-9 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center">
              <Percent className="h-4 w-4 text-[#095c7b]" />
            </div>
          </div>

          <div className="mt-3">
            <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-[#095c7b]">
              {summary.averageCommissionRate}%
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Contracted franchise commission split
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-[11px] text-slate-500">Avg / Invoice:</span>
            <span className="font-mono font-semibold text-slate-700">
              {formatCurrency(avgCommPerBill)} ex GST
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Finance Manager View
  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative transition-all duration-200 ${
        isFiltering ? 'opacity-60 scale-[0.995]' : 'opacity-100 scale-100'
      }`}
      aria-busy={isFiltering}
    >
      {/* KPI 1: Network Commission Liability */}
      <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            Network Commission Liability
          </span>
          <div className="h-9 w-9 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center">
            <Receipt className="h-4 w-4 text-[#095c7b]" />
          </div>
        </div>

        <div className="mt-3">
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900">
            {formatCurrency(summary.totalCommissionExGst)}{' '}
            <span className="text-xs font-normal text-slate-500">ex GST</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {formatCurrency(summary.totalCommissionIncGst)} inc GST payable
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          {!isAllMonths && momComm ? (
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold font-mono tabular-nums ${
                  momComm.isPositive
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {momComm.isPositive ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {momComm.formattedPercent}
              </span>
              <span className="text-[11px] text-slate-500">MoM growth</span>
            </div>
          ) : (
            <span className="text-[11px] text-slate-500">Total historical</span>
          )}
          <span className="text-[11px] font-mono font-medium text-slate-600">
            {summary.billsCount} bills
          </span>
        </div>
      </div>

      {/* KPI 2: Customer Sales Billed */}
      <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            Total Customer Sales Billed
          </span>
          <div className="h-9 w-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center">
            <Building2 className="h-4 w-4 text-slate-700" />
          </div>
        </div>

        <div className="mt-3">
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900">
            {formatCurrency(summary.customerInvoicedExGst)}{' '}
            <span className="text-xs font-normal text-slate-500">ex GST</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Gross invoiced network sales volume
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          {!isAllMonths && momRev ? (
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-semibold font-mono tabular-nums ${
                  momRev.isPositive
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {momRev.isPositive ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {momRev.formattedPercent}
              </span>
              <span className="text-[11px] text-slate-500">MoM revenue</span>
            </div>
          ) : (
            <span className="text-[11px] text-slate-500">All customer invoices</span>
          )}
          <span className="text-[11px] font-mono font-medium text-slate-600">
            Avg Rate: {summary.averageCommissionRate}%
          </span>
        </div>
      </div>

      {/* KPI 3: MailPlus Retained Margin */}
      <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            MailPlus Retained Margin
          </span>
          <div className="h-9 w-9 rounded-xl bg-[#095c7b]/10 border border-[#095c7b]/20 flex items-center justify-center">
            <TrendingUp className="h-4 w-4 text-[#095c7b]" />
          </div>
        </div>

        <div className="mt-3">
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-[#095c7b]">
            {formatCurrency(summary.franchisorRetainedExGst)}{' '}
            <span className="text-xs font-normal text-slate-500">ex GST</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Invoiced Subtotal minus Franchisee Commissions
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-[11px] text-slate-500">Retained Margin Share:</span>
          <span className="font-mono font-bold text-[#095c7b] bg-[#095c7b]/10 px-2 py-0.5 rounded-full text-[11px]">
            {summary.retainedMarginPercent}%
          </span>
        </div>
      </div>

      {/* KPI 4: Cash Realization Velocity */}
      <div className="rounded-2xl p-5 bg-white border border-slate-200/80 shadow-sm flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-700">
            Commission Settlement Flow
          </span>
          <div className="h-9 w-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
        </div>

        <div className="mt-3">
          <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-emerald-700">
            {formatCurrency(summary.paidCommissionIncGst)}{' '}
            <span className="text-xs font-normal text-slate-500">Paid inc GST</span>
          </div>
          <div className="text-xs text-amber-700 mt-1 font-mono tabular-nums">
            {formatCurrency(summary.awaitingCommissionIncGst)} awaiting customer pay
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-[11px] text-slate-500">Paid Settlement Rate:</span>
          <span className="font-mono font-bold text-emerald-700">
            {realizedPayoutPct}% ({summary.paidBillsCount}/{summary.billsCount})
          </span>
        </div>
      </div>
    </div>
  );
}

