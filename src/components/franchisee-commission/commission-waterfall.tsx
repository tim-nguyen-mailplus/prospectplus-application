'use client';

import React from 'react';
import { CheckCircle2, Clock, ShieldCheck, ArrowRight, DollarSign } from 'lucide-react';
import { formatCurrency, MonthlyCommissionSummary } from './commission-utils';

interface CommissionWaterfallProps {
  summary: MonthlyCommissionSummary;
  isFranchiseeView: boolean;
  gstMode?: 'ex' | 'inc';
}

export function CommissionWaterfall({
  summary,
  isFranchiseeView,
  gstMode = 'ex',
}: CommissionWaterfallProps) {
  const totalInvoiced = summary.customerInvoicedExGst;
  const paidCommission =
    gstMode === 'inc' ? summary.paidCommissionIncGst : summary.totalCommissionExGst * (summary.billsCount > 0 ? (summary.paidBillsCount / summary.billsCount) : 0);
  const awaitingCommission =
    gstMode === 'inc' ? summary.awaitingCommissionIncGst : summary.totalCommissionExGst * (summary.billsCount > 0 ? (summary.awaitingBillsCount / summary.billsCount) : 0);
  const retainedMargin = summary.franchisorRetainedExGst;

  const paidPct =
    summary.totalCommissionIncGst > 0
      ? Math.round((summary.paidCommissionIncGst / summary.totalCommissionIncGst) * 100)
      : 0;
  const awaitingPct = 100 - paidPct;

  const totalCommDisplay =
    gstMode === 'inc' ? summary.totalCommissionIncGst : summary.totalCommissionExGst;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#095c7b]" />
            {isFranchiseeView
              ? 'Commission Settlement Pipeline'
              : 'Network Revenue Realization & Margin Flow'}
          </h2>
          <p className="text-xs text-slate-500">
            {isFranchiseeView
              ? 'Real-time reconciliation of earned commissions disbursed into your account vs held pending customer payment.'
              : 'Realization velocity of gross customer receivables converted into franchisee disbursements and franchisor margin.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold text-slate-600">Settlement Clearance:</span>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
            {paidPct}% Cleared
          </span>
        </div>
      </div>

      {/* Visual Horizontal Segmented Bar */}
      <div className="space-y-1.5">
        <div className="h-3 w-full bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
          <div
            style={{ width: `${Math.max(2, paidPct)}%` }}
            className="bg-emerald-500 hover:bg-emerald-600 transition-all duration-300"
            title={`Cleared to Franchisee: ${paidPct}%`}
          />
          <div
            style={{ width: `${Math.max(0, awaitingPct)}%` }}
            className="bg-amber-400 hover:bg-amber-500 transition-all duration-300"
            title={`Awaiting Customer Payment: ${awaitingPct}%`}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
          <span>0%</span>
          <span>{summary.paidBillsCount} of {summary.billsCount} invoices settled</span>
          <span>100%</span>
        </div>
      </div>

      {/* Metric Pills */}
      <div
        className={`grid grid-cols-1 gap-3 pt-1 ${
          Number(summary.totalBillCreditsIncGst || 0) > 0
            ? 'sm:grid-cols-2 lg:grid-cols-4'
            : 'sm:grid-cols-3'
        }`}
      >
        {/* Step 1: Cleared Cash */}
        <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>Cleared &amp; Disbursed</span>
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
              {formatCurrency(gstMode === 'inc' ? summary.paidCommissionIncGst : (summary.totalCommissionExGst * (paidPct / 100)))}
            </div>
            <div className="text-[11px] text-emerald-800/80 mt-0.5">
              {summary.paidBillsCount} customer invoices settled
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
            {paidPct}%
          </span>
        </div>

        {/* Step 2: Awaiting Customer Pay */}
        <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <span>Awaiting Customer Pay</span>
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-1">
              {formatCurrency(gstMode === 'inc' ? summary.awaitingCommissionIncGst : (summary.totalCommissionExGst * (awaitingPct / 100)))}
            </div>
            <div className="text-[11px] text-amber-800/80 mt-0.5">
              {summary.awaitingBillsCount} invoices pending collection
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md">
            {awaitingPct}%
          </span>
        </div>

        {/* Step 2b: Bill Credits (Red Negative Deduction) */}
        {Number(summary.totalBillCreditsIncGst || 0) > 0 && (
          <div className="p-3 rounded-xl bg-rose-50/80 border border-rose-200 flex items-start justify-between">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-900">
                <span>Bill Credits Deducted</span>
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-rose-600 mt-1">
                -
                {formatCurrency(
                  gstMode === 'inc'
                    ? Number(summary.totalBillCreditsIncGst || 0)
                    : Number(summary.totalBillCreditsExGst || 0)
                )}
              </div>
              <div className="text-[11px] text-rose-700/90 mt-0.5">
                {Number(summary.creditedBillsCount || 0)} fully credited &bull; Net{' '}
                {formatCurrency(
                  gstMode === 'inc'
                    ? Number(summary.netCommissionPayableIncGst ?? summary.totalCommissionIncGst)
                    : Number(summary.netCommissionPayableExGst ?? summary.totalCommissionExGst)
                )}
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md">
              -Credit
            </span>
          </div>
        )}

        {/* Step 3: Retained Franchisor Margin / Total Invoiced */}
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <DollarSign className="h-3.5 w-3.5 text-[#095c7b] shrink-0" />
              <span>
                {isFranchiseeView ? 'Customer Billings Volume' : 'MailPlus Retained Margin'}
              </span>
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatCurrency(isFranchiseeView ? summary.customerInvoicedExGst : summary.franchisorRetainedExGst)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {isFranchiseeView
                ? `Territory Gross Sales (ex GST)`
                : `${summary.retainedMarginPercent}% Network Margin Share`}
            </div>
          </div>
          <span className="text-xs font-mono font-bold text-[#095c7b] bg-[#095c7b]/10 px-2 py-0.5 rounded-md">
            {isFranchiseeView ? `${summary.averageCommissionRate}% Split` : `${summary.retainedMarginPercent}%`}
          </span>
        </div>
      </div>
    </div>
  );
}
