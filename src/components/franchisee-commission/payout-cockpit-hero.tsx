'use client';

import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileMinus2,
  ShieldCheck,
} from 'lucide-react';
import { FranchiseeBill } from '@/lib/accounting-types';
import type { AllTimeOutstandingSummary } from '@/lib/commission-server';
import {
  formatBillingMonth,
  formatCurrency,
  getEffectiveBillPayableExGst,
  getEffectiveBillPayableIncGst,
  isBillCredited,
  isBillPaid,
  isBillVoided,
  MonthlyCommissionSummary,
} from './commission-utils';

export interface PayoutCockpitHeroProps {
  summary: MonthlyCommissionSummary;
  allTimeOutstanding: AllTimeOutstandingSummary | null;
  bills: FranchiseeBill[];
  selectedMonth: string;
  gstMode: 'ex' | 'inc';
  isFranchiseeView: boolean;
  isLoading?: boolean;
  isLoadingBills?: boolean;
  creditAdjustmentsCount: number;
  onViewUnpaidBills: (allTime?: boolean) => void;
  onInspectBlockerCustomer: (customerName: string) => void;
  onViewCredits: () => void;
}

interface BlockerItem {
  id: string;
  customerName: string;
  invoiceRef: string;
  franchiseeName: string;
  amount: number;
  overdueDays: number;
  dueDateLabel: string;
}

export function PayoutCockpitHero({
  summary,
  allTimeOutstanding,
  bills,
  selectedMonth,
  gstMode,
  isFranchiseeView,
  isLoading = false,
  isLoadingBills = false,
  creditAdjustmentsCount,
  onViewUnpaidBills,
  onInspectBlockerCustomer,
  onViewCredits,
}: PayoutCockpitHeroProps) {
  const paidPct = useMemo(() => {
    if (summary.totalCommissionIncGst <= 0) return summary.billsCount > 0 && summary.awaitingBillsCount === 0 ? 100 : 0;
    return Math.min(100, Math.max(0, Math.round((summary.paidCommissionIncGst / summary.totalCommissionIncGst) * 100)));
  }, [summary.totalCommissionIncGst, summary.paidCommissionIncGst, summary.billsCount, summary.awaitingBillsCount]);

  const awaitingPct = Math.max(0, 100 - paidPct);

  // Compute exact cleared & awaiting amounts (exact from bills when loaded, proportional from summary otherwise)
  const { clearedAmount, awaitingAmount } = useMemo(() => {
    if (gstMode === 'inc') {
      return {
        clearedAmount: summary.paidCommissionIncGst,
        awaitingAmount: summary.awaitingCommissionIncGst,
      };
    }

    if (bills.length > 0) {
      let paidEx = 0;
      let awaitingEx = 0;
      for (const b of bills) {
        if (isBillVoided(b) || isBillCredited(b)) continue;
        const val = getEffectiveBillPayableExGst(b);
        if (isBillPaid(b)) {
          paidEx += val;
        } else {
          awaitingEx += val;
        }
      }
      return {
        clearedAmount: Number(paidEx.toFixed(2)),
        awaitingAmount: Number(awaitingEx.toFixed(2)),
      };
    }

    return {
      clearedAmount: Number((summary.totalCommissionExGst * (paidPct / 100)).toFixed(2)),
      awaitingAmount: Number((summary.totalCommissionExGst * (awaitingPct / 100)).toFixed(2)),
    };
  }, [gstMode, summary, bills, paidPct, awaitingPct]);

  const allTimeRemaining =
    gstMode === 'ex'
      ? allTimeOutstanding?.totalRemainingExGst || 0
      : allTimeOutstanding?.totalRemainingIncGst || 0;
  const allTimeUnpaidCount = allTimeOutstanding?.unpaidBillsCount || 0;
  const allTimeSettled = allTimeOutstanding ? allTimeUnpaidCount === 0 && allTimeRemaining <= 0 : false;

  const billCreditsTotal =
    gstMode === 'inc'
      ? Number(summary.totalBillCreditsIncGst || 0)
      : Number(summary.totalBillCreditsExGst || 0);

  // Extract top 3 unpaid / overdue customer blockers holding up commission
  const { topBlockers, totalBlockersCount } = useMemo(() => {
    const nowMs = Date.now();
    const candidates: BlockerItem[] = [];

    for (const b of bills) {
      if (isBillVoided(b) || isBillPaid(b) || isBillCredited(b)) continue;
      const amt = gstMode === 'inc' ? getEffectiveBillPayableIncGst(b) : getEffectiveBillPayableExGst(b);
      if (amt <= 0.01) continue;

      let overdueDays = 0;
      let dueDateLabel = 'Pending customer payment';
      const rawDue = b.dueDate || b.invoiceDate || b.billDate;
      if (rawDue) {
        const parsed = new Date(rawDue);
        if (!Number.isNaN(parsed.getTime())) {
          const diffDays = Math.floor((nowMs - parsed.getTime()) / 86_400_000);
          if (b.dueDate && diffDays > 0) {
            overdueDays = diffDays;
            dueDateLabel = `${diffDays}d overdue`;
          } else {
            dueDateLabel = b.dueDate
              ? `Due ${parsed.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`
              : `Invoiced ${parsed.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`;
          }
        }
      }

      candidates.push({
        id: b.id,
        customerName: b.customerName || 'Unknown Customer',
        invoiceRef: String(b.linkedInvoiceDocumentId || b.linkedInvoiceId || b.billNumber || b.id),
        franchiseeName: b.franchiseeName || '',
        amount: amt,
        overdueDays,
        dueDateLabel,
      });
    }

    candidates.sort((a, b) => {
      if (a.overdueDays > 0 && b.overdueDays === 0) return -1;
      if (b.overdueDays > 0 && a.overdueDays === 0) return 1;
      if (a.overdueDays !== b.overdueDays) return b.overdueDays - a.overdueDays;
      return b.amount - a.amount;
    });

    return {
      topBlockers: candidates.slice(0, 3),
      totalBlockersCount: candidates.length,
    };
  }, [bills, gstMode]);

  const periodLabel = formatBillingMonth(selectedMonth);
  const gstLabel = gstMode === 'inc' ? 'inc GST' : 'ex GST';

  return (
    <section
      aria-label="Cash Position and Payout Blockers"
      className={`grid grid-cols-1 lg:grid-cols-12 gap-4 transition-opacity duration-200 ${
        isLoading ? 'opacity-65' : 'opacity-100'
      }`}
    >
      {/* Left Zone: Cash Position & Settlement Runway */}
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6 flex flex-col justify-between gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 text-[#095c7b] shrink-0" />
              <span>
                {isFranchiseeView
                  ? `Cash & Payout Position — ${periodLabel}`
                  : `Network Cash & Clearance — ${periodLabel}`}
              </span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {isFranchiseeView
                ? 'What has cleared into your account vs. earned commission waiting on customer payment.'
                : 'National franchisee disbursements cleared vs. liabilities awaiting customer settlement.'}
            </p>
          </div>

          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold tabular-nums bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            {paidPct}% Cleared
          </span>
        </div>

        {/* Three Primary Cash Figures */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5 pt-1">
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>Cleared &amp; Paid</span>
            </div>
            <div className="mt-1.5 text-2xl font-extrabold tabular-nums tracking-tight text-emerald-700 leading-none">
              {formatCurrency(clearedAmount)}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-emerald-800/80 tabular-nums">
              {summary.paidBillsCount} {summary.paidBillsCount === 1 ? 'invoice' : 'invoices'} settled ({gstLabel})
            </div>
          </div>

          <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              <span>Awaiting Customer</span>
            </div>
            <div className="mt-1.5 text-2xl font-extrabold tabular-nums tracking-tight text-amber-700 leading-none">
              {formatCurrency(awaitingAmount)}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-amber-800/80 tabular-nums">
              {summary.awaitingBillsCount} {summary.awaitingBillsCount === 1 ? 'invoice' : 'invoices'} pending ({gstLabel})
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/90 p-3.5">
            <div className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-700">
              <span>All-Time Remaining</span>
            </div>
            <div
              className={`mt-1.5 text-2xl font-extrabold tabular-nums tracking-tight leading-none ${
                allTimeSettled ? 'text-emerald-700' : 'text-slate-900'
              }`}
            >
              {formatCurrency(allTimeRemaining)}
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-slate-600 tabular-nums">
              {allTimeSettled
                ? 'All periods settled'
                : `${allTimeUnpaidCount} unpaid across ${allTimeOutstanding?.unpaidMonthsCount || 0} mo (${gstLabel})`}
            </div>
          </div>
        </div>

        {/* Settlement Bar + Direct Action */}
        <div className="space-y-2 pt-1">
          <div
            className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex"
            role="progressbar"
            aria-valuenow={paidPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Commission settlement progress: ${paidPct}% cleared`}
          >
            <div
              style={{ width: `${paidPct}%` }}
              className="bg-emerald-500 transition-all duration-300"
            />
            <div
              style={{ width: `${awaitingPct}%` }}
              className="bg-amber-400 transition-all duration-300"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 tabular-nums">
              {summary.paidBillsCount} of {summary.billsCount} period bills settled
            </span>

            <div className="flex items-center gap-3">
              {summary.awaitingBillsCount > 0 && (
                <button
                  type="button"
                  onClick={() => onViewUnpaidBills(false)}
                  className="inline-flex items-center gap-1 font-semibold text-[#095c7b] hover:text-[#07475f] transition-colors cursor-pointer"
                >
                  <span>View {summary.awaitingBillsCount} period unpaid</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              {!allTimeSettled && allTimeUnpaidCount > 0 && (
                <button
                  type="button"
                  onClick={() => onViewUnpaidBills(true)}
                  className="inline-flex items-center gap-1 font-semibold text-amber-800 hover:text-amber-950 transition-colors cursor-pointer"
                >
                  <span>View all-time unpaid ({allTimeUnpaidCount})</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right Zone: Payout Blockers & Adjustments */}
      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6 flex flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <AlertCircle
                className={`h-4.5 w-4.5 shrink-0 ${
                  topBlockers.length > 0 ? 'text-amber-600' : 'text-emerald-600'
                }`}
              />
              <span>
                {isFranchiseeView
                  ? "What's Holding Up Your Payout"
                  : 'Top Collection Blockers & Credits'}
              </span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {isFranchiseeView
                ? 'Unpaid customer invoices and credit adjustments affecting this period.'
                : 'Largest pending customer receivables and active bill credit deductions.'}
            </p>
          </div>
        </div>

        {/* Blocker List / Skeleton / All Clear */}
        <div className="space-y-2 flex-1 flex flex-col justify-center">
          {isLoadingBills && bills.length === 0 ? (
            <div className="space-y-2 py-1" aria-busy="true" aria-label="Loading payout blockers">
              <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-12 rounded-xl bg-slate-100 animate-pulse" />
            </div>
          ) : topBlockers.length > 0 ? (
            <>
              {topBlockers.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onInspectBlockerCustomer(item.customerName)}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/70 border border-amber-200/80 transition-colors flex items-center justify-between gap-3 cursor-pointer group"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate group-hover:text-[#095c7b] transition-colors">
                      {item.customerName}
                    </div>
                    <div className="text-[11px] text-amber-900/80 flex items-center gap-1.5 mt-0.5 tabular-nums">
                      <span>{item.invoiceRef}</span>
                      <span>·</span>
                      <span className={item.overdueDays > 0 ? 'font-semibold text-rose-700' : ''}>
                        {item.dueDateLabel}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold tabular-nums text-amber-800">
                      {formatCurrency(item.amount)}
                    </div>
                    <div className="text-[10px] font-medium text-amber-800/70">held</div>
                  </div>
                </button>
              ))}

              {totalBlockersCount > 3 && (
                <button
                  type="button"
                  onClick={() => onViewUnpaidBills(false)}
                  className="w-full text-center text-xs font-semibold text-[#095c7b] hover:text-[#07475f] py-1 cursor-pointer"
                >
                  + {totalBlockersCount - 3} more unpaid {totalBlockersCount - 3 === 1 ? 'invoice' : 'invoices'} in Itemized Bills →
                </button>
              )}
            </>
          ) : !isFranchiseeView && summary.awaitingBillsCount > 0 && bills.length === 0 ? (
            <button
              type="button"
              onClick={() => onViewUnpaidBills(false)}
              className="w-full text-left px-4 py-3.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/70 border border-amber-200/80 transition-colors flex items-center justify-between gap-3 cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-amber-950">
                  {summary.awaitingBillsCount} invoices awaiting customer payment
                </div>
                <div className="text-[11px] text-amber-800 mt-0.5">
                  Click to load itemized blockers across the national ledger.
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-amber-700 shrink-0" />
            </button>
          ) : (
            <div className="px-4 py-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-xs font-bold text-emerald-950">
                  All period customer invoices settled
                </div>
                <div className="text-[11px] text-emerald-800 mt-0.5">
                  No unpaid customer invoices are holding up this period&apos;s payout.
                </div>
              </div>
            </div>
          )}

          {/* Active Bill Credits / Clawbacks Row */}
          {(billCreditsTotal > 0 || creditAdjustmentsCount > 0) && (
            <button
              type="button"
              onClick={onViewCredits}
              className="w-full text-left px-3.5 py-2.5 rounded-xl bg-rose-50/70 hover:bg-rose-100/70 border border-rose-200/80 transition-colors flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <FileMinus2 className="h-4 w-4 text-rose-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-rose-950">
                    Bill Credits &amp; Clawbacks
                  </div>
                  <div className="text-[11px] text-rose-800/85 tabular-nums">
                    {creditAdjustmentsCount} {creditAdjustmentsCount === 1 ? 'adjustment' : 'adjustments'} in ledger
                  </div>
                </div>
              </div>
              <div className="text-sm font-extrabold tabular-nums text-rose-700 shrink-0">
                {billCreditsTotal > 0 ? `-${formatCurrency(billCreditsTotal)}` : 'View'}
              </div>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
