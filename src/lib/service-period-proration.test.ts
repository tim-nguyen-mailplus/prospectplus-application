import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveServiceBillingSegments } from './service-period-proration';
import type { ServiceSelection } from './types';

describe('service-period-proration', () => {
  it('splits a mid-month rate change into Previous Rate and New Rate segments, and retires old rate next month', () => {
    const oldServices: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 12 },
    ];
    const currentServices: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 15 },
    ];
    const serviceHistory = [
      {
        services: oldServices,
        effectiveDate: '2026-11-15',
        replacedAt: '2026-11-15T00:00:00.000Z',
      },
    ];

    // November 2026 invoice: both old and new rates shown
    const novSegments = resolveServiceBillingSegments({
      periodStart: '01/11/2026',
      periodEnd: '30/11/2026',
      currentServices,
      serviceHistory,
    });

    assert.equal(novSegments.length, 2);
    assert.equal(novSegments[0].segmentStartDate, '01/11/2026');
    assert.equal(novSegments[0].segmentEndDate, '14/11/2026');
    assert.equal(novSegments[0].service.rate, 12);
    assert.equal(novSegments[0].isHistoricalSegment, true);
    assert.equal(novSegments[0].segmentTag, 'previous_rate');

    assert.equal(novSegments[1].segmentStartDate, '15/11/2026');
    assert.equal(novSegments[1].segmentEndDate, '30/11/2026');
    assert.equal(novSegments[1].service.rate, 15);
    assert.equal(novSegments[1].isHistoricalSegment, false);
    assert.equal(novSegments[1].segmentTag, 'new_rate');

    // December 2026 invoice: old rate automatically retired/inactive
    const decSegments = resolveServiceBillingSegments({
      periodStart: '01/12/2026',
      periodEnd: '31/12/2026',
      currentServices,
      serviceHistory,
    });

    assert.equal(decSegments.length, 1);
    assert.equal(decSegments[0].segmentStartDate, '01/12/2026');
    assert.equal(decSegments[0].segmentEndDate, '31/12/2026');
    assert.equal(decSegments[0].service.rate, 15);
    assert.equal(decSegments[0].isHistoricalSegment, false);
    assert.equal(decSegments[0].isProratedSplit, false);
  });

  it('prorates a newly added service mid-month (without history) using startDate', () => {
    const currentServices: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 12 },
      { name: 'PMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 8, startDate: '2026-11-15' },
    ];

    const novSegments = resolveServiceBillingSegments({
      periodStart: '01/11/2026',
      periodEnd: '30/11/2026',
      currentServices,
    });

    assert.equal(novSegments.length, 2);
    const ampo = novSegments.find((s) => s.service.name === 'AMPO')!;
    const pmpo = novSegments.find((s) => s.service.name === 'PMPO')!;

    assert.equal(ampo.segmentStartDate, '01/11/2026');
    assert.equal(ampo.segmentEndDate, '30/11/2026');
    assert.equal(ampo.isProratedSplit, false);

    assert.equal(pmpo.segmentStartDate, '15/11/2026');
    assert.equal(pmpo.segmentEndDate, '30/11/2026');
    assert.equal(pmpo.isProratedSplit, true);
    assert.equal(pmpo.isHistoricalSegment, false);
    assert.equal(pmpo.segmentTag, 'added');
  });

  it('bills a mid-month deleted/cancelled service up to the day before cancellation and excludes it next month', () => {
    const oldServices: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 12 },
      { name: 'EB', frequency: ['Mon', 'Wed', 'Fri'], rate: 20 },
    ];
    const currentServices: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 12 },
    ];
    const serviceHistory = [
      {
        services: oldServices,
        effectiveDate: '2026-11-15',
        replacedAt: '2026-11-15T00:00:00.000Z',
      },
    ];

    // November: AMPO merged across full month (unchanged), EB billed 01/11 - 14/11
    const novSegments = resolveServiceBillingSegments({
      periodStart: '01/11/2026',
      periodEnd: '30/11/2026',
      currentServices,
      serviceHistory,
    });

    assert.equal(novSegments.length, 2);
    const ampo = novSegments.find((s) => s.service.name === 'AMPO')!;
    const eb = novSegments.find((s) => s.service.name === 'EB')!;

    assert.equal(ampo.segmentStartDate, '01/11/2026');
    assert.equal(ampo.segmentEndDate, '30/11/2026');
    assert.equal(ampo.isProratedSplit, false);

    assert.equal(eb.segmentStartDate, '01/11/2026');
    assert.equal(eb.segmentEndDate, '14/11/2026');
    assert.equal(eb.isHistoricalSegment, true);
    assert.equal(eb.segmentTag, 'cancelled');

    // December: EB is gone, only AMPO remains
    const decSegments = resolveServiceBillingSegments({
      periodStart: '01/12/2026',
      periodEnd: '31/12/2026',
      currentServices,
      serviceHistory,
    });

    assert.equal(decSegments.length, 1);
    assert.equal(decSegments[0].service.name, 'AMPO');
  });

  it('handles multiple changes in the same month and future scheduledServiceChange within the billing period', () => {
    const h1Services: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 10 },
    ];
    const currentServices: ServiceSelection[] = [
      { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 12 },
    ];
    const scheduledServiceChange = {
      effectiveDate: '2026-11-21',
      services: [
        { name: 'AMPO', frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], rate: 15 },
      ] as ServiceSelection[],
    };

    const novSegments = resolveServiceBillingSegments({
      periodStart: '01/11/2026',
      periodEnd: '30/11/2026',
      currentServices,
      serviceHistory: [{ services: h1Services, effectiveDate: '2026-11-10' }],
      scheduledServiceChange,
    });

    assert.equal(novSegments.length, 3);
    assert.deepEqual(
      novSegments.map((s) => [s.segmentStartDate, s.segmentEndDate, s.service.rate]),
      [
        ['01/11/2026', '09/11/2026', 10],
        ['10/11/2026', '20/11/2026', 12],
        ['21/11/2026', '30/11/2026', 15],
      ]
    );
    assert.equal(novSegments[0].isHistoricalSegment, true);
    assert.equal(novSegments[1].isHistoricalSegment, true);
    assert.equal(novSegments[2].isHistoricalSegment, false);
    assert.equal(novSegments[2].isFutureScheduled, true);
  });
});
