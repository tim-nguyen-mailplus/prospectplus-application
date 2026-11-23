'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  applyFuelSurchargeRateToLines,
  computeSelectedNonFuelExGst,
  isCreditFuelSurchargeLine,
  round2,
  resolveHistoricalSurchargeForInvoice,
  type CreditLineDraft,
  type ResolvedInvoiceSurchargeRate,
} from '@/lib/credit-memo-draft-utils';

interface UseCreditFuelSurchargeParams {
  open: boolean;
  companyId?: string | null;
  invoice: Record<string, any> | null | undefined;
  lines: CreditLineDraft[];
  setLines: React.Dispatch<React.SetStateAction<CreditLineDraft[]>>;
  user: User | null | undefined;
}

export function useCreditFuelSurcharge({
  open,
  companyId,
  invoice,
  lines,
  setLines,
  user,
}: UseCreditFuelSurchargeParams) {
  const [loading, setLoading] = useState(false);
  const [resolvedRate, setResolvedRate] = useState<ResolvedInvoiceSurchargeRate | null>(null);
  const [appliedRateInput, setAppliedRateInput] = useState<string>('0.00');
  const [isOverridden, setIsOverridden] = useState(false);

  const appliedRateNum = useMemo(() => {
    const parsed = parseFloat(appliedRateInput);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }, [appliedRateInput]);

  const hasFuelLine = useMemo(
    () => lines.some((l) => isCreditFuelSurchargeLine(l)),
    [lines]
  );

  const nonFuelExGst = useMemo(
    () => computeSelectedNonFuelExGst(lines),
    [lines]
  );

  const fuelAmountExGst = useMemo(() => {
    const fuelLine = lines.find((l) => isCreditFuelSurchargeLine(l));
    if (!fuelLine || !fuelLine.selected) return 0;
    const qty = Number(fuelLine.qty) || 0;
    const rate = Number(fuelLine.rate) || 0;
    return round2(qty * rate);
  }, [lines]);

  useEffect(() => {
    if (!open || !invoice) return;

    let cancelled = false;
    setIsOverridden(false);

    const initialEstimate = resolveHistoricalSurchargeForInvoice({ invoice });
    setResolvedRate(initialEstimate);
    setAppliedRateInput(initialEstimate.rate.toFixed(2));
    setLines((prev) =>
      applyFuelSurchargeRateToLines(prev, initialEstimate.rate, {
        autoSelectFuelLine: true,
      })
    );

    if (!companyId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    (async () => {
      try {
        const token = user ? await user.getIdToken() : '';
        const res = await fetch(
          `/api/companies/${encodeURIComponent(companyId)}/fuel-surcharge-history`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !data?.success) return;

        const resolved = resolveHistoricalSurchargeForInvoice({
          invoice,
          timeline: data.timeline,
          surchargeRates: data.surchargeRates,
          current: data.current,
        });

        setResolvedRate(resolved);
        setAppliedRateInput(resolved.rate.toFixed(2));
        setIsOverridden(false);
        setLines((prev) =>
          applyFuelSurchargeRateToLines(prev, resolved.rate, {
            autoSelectFuelLine: true,
          })
        );
      } catch (err) {
        console.warn('[useCreditFuelSurcharge] Failed to load historical surcharge:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, companyId, invoice, user, setLines]);

  const handleRateInputChange = useCallback(
    (nextValue: string) => {
      setAppliedRateInput(nextValue);
      const parsed = parseFloat(nextValue);
      if (resolvedRate) {
        setIsOverridden(
          !Number.isFinite(parsed) || Math.abs(parsed - resolvedRate.rate) > 0.001
        );
      }
      if (Number.isFinite(parsed) && parsed >= 0) {
        setLines((prev) =>
          applyFuelSurchargeRateToLines(prev, parsed, {
            autoSelectFuelLine: true,
          })
        );
      }
    },
    [resolvedRate, setLines]
  );

  const handleResetToHistorical = useCallback(() => {
    if (!resolvedRate) return;
    setAppliedRateInput(resolvedRate.rate.toFixed(2));
    setIsOverridden(false);
    setLines((prev) =>
      applyFuelSurchargeRateToLines(prev, resolvedRate.rate, {
        autoSelectFuelLine: true,
      })
    );
  }, [resolvedRate, setLines]);

  const recalculateLines = useCallback(
    (nextLines: CreditLineDraft[]) =>
      applyFuelSurchargeRateToLines(nextLines, appliedRateNum, {
        autoSelectFuelLine: true,
      }),
    [appliedRateNum]
  );

  return {
    loading,
    resolvedRate,
    appliedRateInput,
    appliedRateNum,
    isOverridden,
    hasFuelLine,
    nonFuelExGst,
    fuelAmountExGst,
    handleRateInputChange,
    handleResetToHistorical,
    recalculateLines,
  };
}
