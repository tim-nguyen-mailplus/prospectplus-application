'use client';

import React from 'react';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatBillingMonth, formatCurrency } from './commission-utils';
import type { AllTimeOutstandingSummary } from '@/lib/commission-server';

interface AllTimeOutstandingCardProps {
  outstanding: AllTimeOutstandingSummary | null;
  gstMode?: 'ex' | 'inc';
  isFranchiseeView: boolean;
  isLoading?: boolean;
  onViewUnpaidBills?: () => void;
}

export function AllTimeOutstandingCard({
  outstanding,
  gstMode = 'inc',
  isFranchiseeView,
  isLoading = false,
  onViewUnpaidBills,
}: AllTimeOutstandingCardProps) {
  if (!outstanding && !isLoading) return null;

  const remainingPrimary =
    gstMode === 'ex'
      ? outstanding?.totalRemainingExGst || 0
      : outstanding?.totalRemainingIncGst || 0;
  const remainingSecondary =
    gstMode === 'ex'
      ? outstanding?.totalRemainingIncGst || 0
      : outstanding?.totalRemainingExGst || 0;

  const paidPrimary =
    gstMode === 'ex'
      ? outstanding?.totalPaidExGst || 0
      : outstanding?.totalPaidIncGst || 0;

  const unpaidCount = outstanding?.unpaidBillsCount || 0;
  const paidCount = outstanding?.paidBillsCount || 0;
  const totalCount = outstanding?.totalBillsCount || unpaidCount + paidCount;
  const totalVolume = remainingPrimary + paidPrimary;
  const settledPct = totalVolume > 0 ? Math.round((paidPrimary / totalVolume) * 100) : 100;

  const unpaidSpan =
    outstanding?.oldestUnpaidMonth && outstanding?.latestUnpaidMonth
      ? outstanding.oldestUnpaidMonth === outstanding.latestUnpaidMonth
        ? formatBillingMonth(outstanding.oldestUnpaidMonth)
        : `${formatBillingMonth(outstanding.oldestUnpaidMonth)} – ${formatBillingMonth(outstanding.latestUnpaidMonth)}`
      : null;

  const isSettled = unpaidCount === 0 && remainingPrimary <= 0;

  return (
    <section
      aria-label="Total Remaining To Be Paid Across All Time"
      className={`bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6 transition-opacity duration-200 ${
        isLoading ? 'opacity-60' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        {/* Left: Heading + All-Time Unpaid Balance */}
        <div className="flex items-start gap-4">
          <div
            className={`h-11 w-11 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
              isSettled
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-amber-50 border-amber-200 text-amber-700'
            }`}
          >
            {isSettled ? <CheckCircle2 className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {isFranchiseeView
                  ? 'Total Remaining To Be Paid (All Time)'
                  : 'Total Commission Remaining To Be Paid (All Time)'}
              </h2>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                Irrespective of Period
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span
                className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight ${
                  isSettled ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {formatCurrency(remainingPrimary)}
              </span>
              <span className="text-xs font-semibold text-slate-500">
                {gstMode === 'ex' ? 'ex GST' : 'inc GST'}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                ({formatCurrency(remainingSecondary)} {gstMode === 'ex' ? 'inc GST' : 'ex GST'})
              </span>
            </div>

            <p className="mt-1.5 text-xs text-slate-600">
              {isSettled ? (
                <span>All {totalCount} franchisee bills across all periods are settled.</span>
              ) : (
                <span>
                  <strong className="font-semibold text-slate-800 font-mono tabular-nums">
                    {unpaidCount}
                  </strong>{' '}
                  unpaid {unpaidCount === 1 ? 'bill' : 'bills'} across{' '}
                  <strong className="font-semibold text-slate-800 font-mono tabular-nums">
                    {outstanding?.unpaidMonthsCount || 0}
                  </strong>{' '}
                  {(outstanding?.unpaidMonthsCount || 0) === 1 ? 'month' : 'months'}
                  {unpaidSpan ? ` (${unpaidSpan})` : ''}.
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Right: All-Time Settlement Progress & Quick Action */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 lg:gap-6 lg:min-w-[360px] lg:justify-end">
          <div className="flex-1 sm:max-w-[240px]">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-500 font-medium">All-Time Settled</span>
              <span className="font-mono tabular-nums font-bold text-slate-800">
                {settledPct}% ({paidCount}/{totalCount})
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, settledPct))}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
              <span>Paid: {formatCurrency(paidPrimary)}</span>
              <span>{gstMode === 'ex' ? 'ex GST' : 'inc GST'}</span>
            </div>
          </div>

          {!isSettled && onViewUnpaidBills && (
            <Button
              type="button"
              size="sm"
              onClick={onViewUnpaidBills}
              className="h-9 px-3.5 rounded-xl bg-[#095c7b] hover:bg-[#07475f] text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              <span>View Unpaid Bills</span>
              <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
