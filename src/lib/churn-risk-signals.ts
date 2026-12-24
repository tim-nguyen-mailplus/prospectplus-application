import type { ChurnRiskTier, ChurnSignalSnapshot } from '@/lib/churn-risk-types';

export interface RawChurnSignalInput {
  companyId: string;
  companyName: string;
  franchisee?: string;
  customerStatus?: string;
  currentMrr?: number;
  recentScanCount: number;
  priorScanCount: number;
  openTicketCount: number;
  negativeTicketCount: number;
  overdueInvoiceCount: number;
  overdueAmount: number;
  hasShipMate?: boolean;
  hasLocalMile?: boolean;
  lastPlaybookAction?: ChurnSignalSnapshot['lastPlaybookAction'];
}

const EXCLUDED_CHURN_STATUSES = new Set([
  'cancelled',
  'lost',
  'lost customer',
  'unqualified',
  'out of territory',
]);

export function isEligibleForChurnMonitoring(customerStatus?: string): boolean {
  if (!customerStatus) return true;
  return !EXCLUDED_CHURN_STATUSES.has(customerStatus.trim().toLowerCase());
}

export function classifyRiskTier(riskScore: number): ChurnRiskTier {
  if (riskScore >= 70) return 'Critical';
  if (riskScore >= 45) return 'High';
  if (riskScore >= 25) return 'Medium';
  return 'Low';
}

export function scoreChurnSignals(input: RawChurnSignalInput): ChurnSignalSnapshot {
  const recent = Math.max(0, Math.round(input.recentScanCount || 0));
  const prior = Math.max(0, Math.round(input.priorScanCount || 0));
  const openTickets = Math.max(0, Math.round(input.openTicketCount || 0));
  const negativeTickets = Math.max(0, Math.round(input.negativeTicketCount || 0));
  const overdueCount = Math.max(0, Math.round(input.overdueInvoiceCount || 0));
  const overdueAmount = Math.max(0, Number(input.overdueAmount || 0));
  const currentMrr = Math.max(0, Number(input.currentMrr || 0));

  let scanDropPct = 0;
  if (prior > 0 && recent < prior) {
    scanDropPct = Math.round(((prior - recent) / prior) * 100);
  }

  let score = 0;
  const signalReasons: string[] = [];

  // 1. Parcel scan drop-off (up to 45 points)
  if (prior >= 5 && recent === 0) {
    score += 45;
    signalReasons.push(`Scans stopped completely (0 in last 30d vs ${prior} prior 30d)`);
  } else if (prior >= 5 && scanDropPct >= 60) {
    score += 38;
    signalReasons.push(`Scan volume dropped ${scanDropPct}% (${recent} vs ${prior})`);
  } else if (prior >= 5 && scanDropPct >= 40) {
    score += 26;
    signalReasons.push(`Scan volume dropped ${scanDropPct}% (${recent} vs ${prior})`);
  } else if (prior >= 5 && scanDropPct >= 25) {
    score += 14;
    signalReasons.push(`Scan volume down ${scanDropPct}% (${recent} vs ${prior})`);
  }

  // 2. Support ticket pressure (up to 35 points)
  if (negativeTickets >= 2) {
    score += 25;
    signalReasons.push(`${negativeTickets} high-friction service tickets (delay/damage/dispute)`);
  } else if (negativeTickets === 1) {
    score += 14;
    signalReasons.push('1 high-friction service ticket (delay/damage/dispute)');
  }

  if (openTickets >= 3) {
    score += 15;
    signalReasons.push(`${openTickets} open/active support tickets`);
  } else if (openTickets >= 1) {
    score += 6;
    signalReasons.push(`${openTickets} open support ticket${openTickets > 1 ? 's' : ''}`);
  }

  // 3. Overdue invoices / billing friction (up to 25 points)
  if (overdueCount >= 2 || overdueAmount >= 500) {
    score += 25;
    signalReasons.push(
      `${overdueCount} overdue invoice${overdueCount === 1 ? '' : 's'} ($${overdueAmount.toFixed(0)} overdue)`
    );
  } else if (overdueCount === 1 && overdueAmount > 0) {
    score += 12;
    signalReasons.push(`1 overdue invoice ($${overdueAmount.toFixed(0)} overdue)`);
  }

  const boundedScore = Math.min(100, Math.max(0, score));

  return {
    companyId: input.companyId,
    companyName: input.companyName || 'Unknown Company',
    franchisee: input.franchisee || 'Unassigned',
    customerStatus: input.customerStatus || 'Won',
    currentMrr,
    recentScanCount: recent,
    priorScanCount: prior,
    scanDropPct,
    openTicketCount: openTickets,
    negativeTicketCount: negativeTickets,
    overdueInvoiceCount: overdueCount,
    overdueAmount,
    hasShipMate: Boolean(input.hasShipMate),
    hasLocalMile: Boolean(input.hasLocalMile),
    riskScore: boundedScore,
    riskTier: classifyRiskTier(boundedScore),
    signalReasons,
    lastPlaybookAction: input.lastPlaybookAction ?? null,
  };
}

export function computeCompanyChurnSignals(
  inputs: RawChurnSignalInput[],
  minRiskScore = 25
): ChurnSignalSnapshot[] {
  return inputs
    .filter((item) => isEligibleForChurnMonitoring(item.customerStatus))
    .map((item) => scoreChurnSignals(item))
    .filter((snapshot) => snapshot.riskScore >= minRiskScore)
    .sort((a, b) => {
      if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
      return b.currentMrr - a.currentMrr;
    });
}
