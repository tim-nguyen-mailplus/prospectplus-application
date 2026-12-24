import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyRiskTier,
  computeCompanyChurnSignals,
  isEligibleForChurnMonitoring,
  scoreChurnSignals,
} from './churn-risk-signals';

describe('churn-risk-signals', () => {
  it('returns Low risk when account has zero drop-off, no tickets, and no overdue invoices', () => {
    const result = scoreChurnSignals({
      companyId: 'c1',
      companyName: 'Healthy Co',
      franchisee: 'Sydney CBD',
      customerStatus: 'Won',
      currentMrr: 650,
      recentScanCount: 40,
      priorScanCount: 38,
      openTicketCount: 0,
      negativeTicketCount: 0,
      overdueInvoiceCount: 0,
      overdueAmount: 0,
    });

    assert.equal(result.riskScore, 0);
    assert.equal(result.riskTier, 'Low');
    assert.equal(result.scanDropPct, 0);
    assert.equal(result.signalReasons.length, 0);
  });

  it('flags Critical risk when scan stop compounds with negative tickets and overdue invoices', () => {
    const result = scoreChurnSignals({
      companyId: 'c2',
      companyName: 'At Risk Logistics',
      franchisee: 'Melbourne North',
      customerStatus: 'Won',
      currentMrr: 1200,
      recentScanCount: 0,
      priorScanCount: 25,
      openTicketCount: 3,
      negativeTicketCount: 2,
      overdueInvoiceCount: 2,
      overdueAmount: 840,
    });

    assert.equal(result.riskScore, 100);
    assert.equal(result.riskTier, 'Critical');
    assert.ok(result.signalReasons.length >= 3);
  });

  it('excludes already cancelled or lost customers and sorts highest risk first', () => {
    const ranked = computeCompanyChurnSignals([
      {
        companyId: 'lost-1',
        companyName: 'Cancelled Co',
        customerStatus: 'Cancelled',
        recentScanCount: 0,
        priorScanCount: 30,
        openTicketCount: 2,
        negativeTicketCount: 2,
        overdueInvoiceCount: 2,
        overdueAmount: 900,
      },
      {
        companyId: 'med-1',
        companyName: 'Medium Co',
        customerStatus: 'Won',
        currentMrr: 300,
        recentScanCount: 10,
        priorScanCount: 20,
        openTicketCount: 1,
        negativeTicketCount: 0,
        overdueInvoiceCount: 0,
        overdueAmount: 0,
      },
      {
        companyId: 'high-1',
        companyName: 'High Co',
        customerStatus: 'Won',
        currentMrr: 900,
        recentScanCount: 4,
        priorScanCount: 20,
        openTicketCount: 2,
        negativeTicketCount: 1,
        overdueInvoiceCount: 1,
        overdueAmount: 350,
      },
    ]);

    assert.deepEqual(
      ranked.map((r) => r.companyId),
      ['high-1', 'med-1']
    );
    assert.equal(isEligibleForChurnMonitoring('Lost Customer'), false);
    assert.equal(classifyRiskTier(70), 'Critical');
    assert.equal(classifyRiskTier(45), 'High');
    assert.equal(classifyRiskTier(25), 'Medium');
  });
});
