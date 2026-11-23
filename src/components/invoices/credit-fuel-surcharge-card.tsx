'use client';

import React from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Fuel, Loader2, RotateCcw } from 'lucide-react';
import type { ResolvedInvoiceSurchargeRate } from '@/lib/credit-memo-draft-utils';

interface CreditFuelSurchargeCardProps {
  loading: boolean;
  hasFuelLine: boolean;
  resolvedRate: ResolvedInvoiceSurchargeRate | null;
  appliedRateInput: string;
  isOverridden: boolean;
  nonFuelExGst: number;
  fuelAmountExGst: number;
  disabled?: boolean;
  onRateInputChange: (nextValue: string) => void;
  onResetToHistorical: () => void;
}

function getSourceBadgeClass(
  source: ResolvedInvoiceSurchargeRate['source'],
  isOverridden: boolean
): string {
  if (isOverridden) {
    return 'bg-amber-50 text-amber-800 border-amber-200';
  }
  switch (source) {
    case 'mailplus_website':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'custom_override':
    case 'current_fallback':
      return 'bg-blue-50 text-blue-800 border-blue-200';
    case 'invoice_snapshot':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'exempt':
    case 'unavailable':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export function CreditFuelSurchargeCard({
  loading,
  hasFuelLine,
  resolvedRate,
  appliedRateInput,
  isOverridden,
  nonFuelExGst,
  fuelAmountExGst,
  disabled = false,
  onRateInputChange,
  onResetToHistorical,
}: CreditFuelSurchargeCardProps) {
  const fuelIncGst = Number((fuelAmountExGst * 1.1).toFixed(2));

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <Fuel className="h-3.5 w-3.5 text-[#095c7b]" />
          <span>Fuel Surcharge Rate</span>
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#095c7b]" />}
        </div>

        {resolvedRate && (
          <Badge
            variant="outline"
            className={`text-[10px] font-medium ${getSourceBadgeClass(
              resolvedRate.source,
              isOverridden
            )}`}
          >
            {isOverridden
              ? 'Custom Rate (This Credit Only)'
              : resolvedRate.sourceLabel}
          </Badge>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label
            htmlFor="credit-fuel-surcharge-rate"
            className="text-[11px] text-slate-600 font-medium"
          >
            Applied Rate:
          </label>
          <div className="relative flex items-center">
            <Input
              id="credit-fuel-surcharge-rate"
              type="number"
              min="0"
              max="100"
              step="0.01"
              disabled={disabled || loading}
              value={appliedRateInput}
              onChange={(e) => onRateInputChange(e.target.value)}
              className="h-7 w-24 pr-6 text-xs text-right font-mono bg-white"
            />
            <span className="absolute right-2 text-[11px] text-slate-500 pointer-events-none">
              %
            </span>
          </div>

          {isOverridden && resolvedRate && (
            <button
              type="button"
              disabled={disabled}
              onClick={onResetToHistorical}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#095c7b] hover:underline cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" />
              Reset ({resolvedRate.rate.toFixed(2)}%)
            </button>
          )}
        </div>

        <div className="text-right text-xs tabular-nums">
          {hasFuelLine ? (
            <div>
              <span className="font-semibold text-slate-900">
                ${fuelAmountExGst.toFixed(2)}
              </span>{' '}
              <span className="text-[11px] text-slate-500">
                ex GST (${fuelIncGst.toFixed(2)} inc)
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-slate-500 italic">
              No Fuel Surcharge line on this invoice
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
        <span>
          {hasFuelLine
            ? `Calculated on $${nonFuelExGst.toFixed(2)} ex GST selected services`
            : 'Rate shown for reference'}
        </span>
        <span>
          Credit-only override — does not change customer&apos;s service fuel surcharge rate.
        </span>
      </div>
    </div>
  );
}
