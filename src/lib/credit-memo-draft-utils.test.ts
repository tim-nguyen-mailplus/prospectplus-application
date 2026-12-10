import { describe, it, expect } from 'vitest';
import {
  applyFuelSurchargeRateToLines,
  buildCreditLineDrafts,
  computeCreditSummary,
  computeSelectedNonFuelExGst,
  getDuplicateSelectedItemIds,
  resolveHistoricalSurchargeForInvoice,
  round2,
  validateAndBuildCreditPayloadLines,
} from './credit-memo-draft-utils';

describe('credit-memo-draft-utils', () => {
  it('rounds numbers to 2 decimal places safely', () => {
    expect(round2(10.005)).toBe(10.01);
    expect(round2(Number.NaN)).toBe(0);
  });

  it('builds drafts, auto-selects unique NetSuite itemIds, and skips duplicate itemIds', () => {
    const invoice = {
      id: 'INV100',
      totalAmountIncGst: 330,
      lineItems: [
        { itemId: '27', service: 'Daily Mail Collection', qty: 10, rate: 20, taxItem: 'GST' },
        { itemId: '27', service: 'Daily Mail Collection (Extra)', qty: 2, rate: 20, taxItem: 'GST' },
        { itemId: '', service: 'Unmapped Legacy Line', qty: 1, rate: 60, gstApplicable: 'No' },
      ],
    };

    const drafts = buildCreditLineDrafts(invoice);
    expect(drafts).toHaveLength(3);
    const byName = (name: string) => drafts.find((d) => d.itemName === name)!;
    expect(byName('Daily Mail Collection').selected).toBe(true);
    expect(byName('Daily Mail Collection (Extra)').selected).toBe(false);
    expect(byName('Unmapped Legacy Line').selected).toBe(false);
    expect(byName('Unmapped Legacy Line').gstApplicable).toBe('No');
  });

  it('computes Ex-GST, GST, Inc-GST, and Full vs Partial credit type', () => {
    const drafts = buildCreditLineDrafts({
      id: 'INV200',
      totalAmountIncGst: 220,
      lineItems: [
        { itemId: '27', service: 'Mail Run', qty: 10, rate: 20, taxItem: 'GST' },
      ],
    });

    const fullSummary = computeCreditSummary(drafts, 220);
    expect(fullSummary).toEqual({
      exGst: 200,
      gst: 20,
      incGst: 220,
      selectedCount: 1,
      creditType: 'Full',
    });

    const partialDrafts = [{ ...drafts[0], qty: '5' }];
    const partialSummary = computeCreditSummary(partialDrafts, 220);
    expect(partialSummary).toEqual({
      exGst: 100,
      gst: 10,
      incGst: 110,
      selectedCount: 1,
      creditType: 'Partial',
    });
  });

  it('flags duplicate selected itemIds and validates payload lines', () => {
    const drafts = buildCreditLineDrafts({
      id: 'INV300',
      totalAmountIncGst: 110,
      lineItems: [
        { itemId: '27', service: 'Item A', qty: 2, rate: 25, taxItem: 'GST' },
        { itemId: '27', service: 'Item B', qty: 2, rate: 25, taxItem: 'GST' },
      ],
    });

    // Force-select second line with duplicate itemId
    drafts[1].selected = true;
    const dups = getDuplicateSelectedItemIds(drafts);
    expect(dups.has('27')).toBe(true);

    const validation = validateAndBuildCreditPayloadLines(drafts, dups);
    expect(validation.ok).toBe(false);
  });

  it('resolves historical surcharge rate from customer timeline for invoice month', () => {
    const resolved = resolveHistoricalSurchargeForInvoice({
      invoice: {
        id: 'INV400',
        startDate: '2026-09-01',
        invoiceDate: '2026-10-01',
      },
      timeline: [
        {
          monthKey: '2026-10',
          monthLabel: 'October 2026',
          mode: 'mailplus_standard',
          rate: 32.8,
          rateSource: 'mailplus_website',
        },
        {
          monthKey: '2026-09',
          monthLabel: 'September 2026',
          mode: 'mailplus_standard',
          rate: 28.6,
          rateSource: 'mailplus_website',
        },
      ],
      current: { mode: 'custom', customRate: 25 },
    });

    expect(resolved.rate).toBe(28.6);
    expect(resolved.monthKey).toBe('2026-09');
    expect(resolved.source).toBe('mailplus_website');
    expect(resolved.sourceLabel).toContain('September 2026');
  });

  it('resolves custom override and exempt rates from historical timeline', () => {
    const customResolved = resolveHistoricalSurchargeForInvoice({
      invoice: { id: 'INV401', invoiceDate: '2026-08-15' },
      timeline: [
        {
          monthKey: '2026-08',
          monthLabel: 'August 2026',
          mode: 'custom',
          rate: 19.5,
          rateSource: 'custom_override',
        },
      ],
      current: { mode: 'mailplus_standard', customRate: null },
    });
    expect(customResolved.rate).toBe(19.5);
    expect(customResolved.source).toBe('custom_override');

    const exemptResolved = resolveHistoricalSurchargeForInvoice({
      invoice: { id: 'INV402', invoiceDate: '2026-08-15' },
      timeline: [
        {
          monthKey: '2026-08',
          monthLabel: 'August 2026',
          mode: 'exempt',
          rate: 0,
          rateSource: 'exempt',
        },
      ],
      current: { mode: 'mailplus_standard', customRate: null },
    });
    expect(exemptResolved.rate).toBe(0);
    expect(exemptResolved.source).toBe('exempt');
  });

  it('recalculates Fuel Surcharge line when rate or non-fuel lines change without mutating non-fuel lines', () => {
    const drafts = buildCreditLineDrafts({
      id: 'INV500',
      totalAmountIncGst: 282.92,
      lineItems: [
        { itemId: '27', service: 'Daily Mail Collection', qty: 10, rate: 20, taxItem: 'GST' },
        { itemId: '10909', service: 'Fuel Surcharge', qty: 1, rate: 57.2, taxItem: 'GST' },
      ],
    });

    // Partial credit: qty 5 -> $100 ex GST non-fuel
    const partial = drafts.map((d) =>
      d.itemId === '27' ? { ...d, qty: '5' } : d
    );
    expect(computeSelectedNonFuelExGst(partial)).toBe(100);

    const updated = applyFuelSurchargeRateToLines(partial, 28.6);
    const fuelLine = updated.find((d) => d.itemName === 'Fuel Surcharge')!;
    expect(fuelLine.rate).toBe('28.60');
    expect(fuelLine.selected).toBe(true);

    // Override to 0% -> deselects fuel surcharge line
    const zeroed = applyFuelSurchargeRateToLines(partial, 0);
    const zeroFuel = zeroed.find((d) => d.itemName === 'Fuel Surcharge')!;
    expect(zeroFuel.rate).toBe('0.00');
    expect(zeroFuel.selected).toBe(false);
  });

  it('maps fuel_surcharge text itemId to NetSuite internal ID 10909', () => {
    const drafts = buildCreditLineDrafts({
      id: 'INV600',
      totalAmountIncGst: 191.37,
      lineItems: [
        { itemId: '30', service: 'Counter Banking', qty: 4, rate: 30, taxItem: 'GST' },
        { itemId: 'fuel_surcharge', service: 'Fuel Surcharge', qty: 1, rate: 42.97, taxItem: 'GST' },
      ],
    });

    const fuelLine = drafts.find((d) => d.itemName === 'Fuel Surcharge')!;
    expect(fuelLine.itemId).toBe('10909');
    expect(fuelLine.selected).toBe(true);

    const validation = validateAndBuildCreditPayloadLines(drafts, getDuplicateSelectedItemIds(drafts));
    expect(validation.ok).toBe(true);
    if (validation.ok) {
      const payloadFuel = validation.payloadLines.find((l) => l.itemName === 'Fuel Surcharge')!;
      expect(payloadFuel.itemId).toBe('10909');
    }
  });
});
