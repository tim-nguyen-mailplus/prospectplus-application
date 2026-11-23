import { describe, it, expect } from 'vitest';
import {
  buildCreditLineDrafts,
  computeCreditSummary,
  getDuplicateSelectedItemIds,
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
});
