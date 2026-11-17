import {
  AccountsEnquiry,
  AccountsEnquiryColor,
  AccountsEnquiryOwner,
  AccountsEnquiryStatus,
  AccountsEnquiryType,
  StraightToSarahReason,
  WeeklyEnquiryReportMetrics,
} from './accounts-enquiry-types';

export const DEFAULT_OFFERED_FUEL_SURCHARGE_RATE = 22.8;
export const DEFAULT_CURRENT_FUEL_SURCHARGE_RATE = 32.8;
export const HIGH_VALUE_THRESHOLD_MONTHLY_SPEND = 500;

export const ENQUIRY_TYPE_LABELS: Record<AccountsEnquiryType, string> = {
  fuel_surcharge: 'Fuel Surcharge',
  invoicing_general: 'General Invoicing',
  rate_dispute: 'Rate Dispute',
  short_pay: 'Short-Pay',
  terms_enquiry: 'Payment Terms',
  other: 'Other Invoicing',
};

export const STRAIGHT_TO_SARAH_LABELS: Record<StraightToSarahReason, string> = {
  request_cancellation: 'Request Cancellation',
  request_service_change: 'Request Service Change',
  cancelling: 'Cancelling Service',
  competitor: 'Competitor Mentioned',
  terms: 'Payment Terms Issue',
  short_pay: 'Short-Paying Invoice',
  high_value_500_plus: '$500+ Account',
};

export interface StatusMetadata {
  label: string;
  owner: AccountsEnquiryOwner;
  colorCode: AccountsEnquiryColor;
  badgeClass: string;
  rowClass: string;
}

export const STATUS_METADATA_MAP: Record<AccountsEnquiryStatus, StatusMetadata> = {
  logged_explaining: {
    label: 'Logged / Explaining',
    owner: 'Accounts',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40 border-l-4 border-l-amber-400',
  },
  resolved_full_rate: {
    label: 'Resolved at Full Rate',
    owner: 'Accounts',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rowClass: 'bg-emerald-50/60 border-l-4 border-l-emerald-500',
  },
  offer_sent: {
    label: '22.8% Offer Sent',
    owner: 'Accounts',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40 border-l-4 border-l-amber-400',
  },
  offer_applied: {
    label: '22.8% Offer Applied',
    owner: 'Accounts',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rowClass: 'bg-emerald-50/60 border-l-4 border-l-emerald-500',
  },
  sarah_followup: {
    label: 'Sarah Follow-up',
    owner: 'Sarah',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40 border-l-4 border-l-amber-400',
  },
  franchisee_followup: {
    label: 'Franchisee Asks',
    owner: 'Franchisee',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40 border-l-4 border-l-amber-400',
  },
  sarah_cancellation_risk: {
    label: 'Cancellation Risk (Sarah)',
    owner: 'Sarah',
    colorCode: 'red',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    rowClass: 'bg-rose-50/70 border-l-4 border-l-rose-500',
  },
  saved: {
    label: 'Saved',
    owner: 'Sarah',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rowClass: 'bg-emerald-50/60 border-l-4 border-l-emerald-500',
  },
  cancelled: {
    label: 'Cancelled',
    owner: 'Sarah',
    colorCode: 'red',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    rowClass: 'bg-rose-50/70 border-l-4 border-l-rose-500',
  },
};

export function getStatusMetadata(
  status: AccountsEnquiryStatus,
  sarahAttemptCount = 0
): StatusMetadata {
  const base = STATUS_METADATA_MAP[status] || STATUS_METADATA_MAP.logged_explaining;
  if (status === 'sarah_followup' && sarahAttemptCount > 0) {
    return {
      ...base,
      label: `Sarah Follow-up (${Math.min(sarahAttemptCount, 3)}/3)`,
    };
  }
  return base;
}

/**
 * Evaluates whether an enquiry must skip Accounts explanation/offer
 * and go straight to Sarah based on workflow rules:
 * Cancelling, Competitor, Terms, Short-pay, or $500+ account.
 */
export function evaluateStraightToSarah(input: {
  monthlySpend?: number;
  enquiryType?: AccountsEnquiryType;
  explicitReasons?: StraightToSarahReason[];
}): {
  isStraightToSarah: boolean;
  isHighValue500Plus: boolean;
  reasons: StraightToSarahReason[];
} {
  const reasons = new Set<StraightToSarahReason>(input.explicitReasons || []);
  const monthlySpend = Number(input.monthlySpend || 0);
  const isHighValue500Plus = monthlySpend >= HIGH_VALUE_THRESHOLD_MONTHLY_SPEND;

  if (isHighValue500Plus) {
    reasons.add('high_value_500_plus');
  }
  if (input.enquiryType === 'short_pay') {
    reasons.add('short_pay');
  }
  if (input.enquiryType === 'terms_enquiry') {
    reasons.add('terms');
  }

  const reasonList = Array.from(reasons);
  return {
    isStraightToSarah: reasonList.length > 0,
    isHighValue500Plus,
    reasons: reasonList,
  };
}

/**
 * Estimates monthly dollar concession when a customer moves from their current
 * fuel surcharge rate (e.g. 32.8%) to the offered rate (e.g. 22.8%).
 */
export function estimateMonthlyConcessionDollars(
  monthlySpend: number,
  previousRatePercent: number,
  appliedRatePercent: number
): number {
  if (!monthlySpend || monthlySpend <= 0) return 0;
  const diffPoints = Math.max(0, previousRatePercent - appliedRatePercent);
  if (diffPoints <= 0) return 0;
  return Number(((monthlySpend * diffPoints) / 100).toFixed(2));
}

/**
 * Aggregates weekly metrics for the Accounts Enquiries report:
 * - Enquiries received (channel & type breakdown)
 * - Resolved at full rate
 * - What we have conceded (22.8% / 10% offers applied)
 * - What is at risk (Red cancellation risks + pending Sarah/Franchisee follow-ups)
 * - Saved vs Cancelled outcomes
 */
export function calculateWeeklyEnquiryMetrics(
  enquiries: AccountsEnquiry[],
  periodStart: string,
  periodEnd: string
): WeeklyEnquiryReportMetrics {
  const startMs = new Date(periodStart).getTime();
  const endMs = new Date(periodEnd).getTime();

  const inPeriod = enquiries.filter((item) => {
    const createdMs = new Date(item.createdAt).getTime();
    if (Number.isNaN(createdMs)) return false;
    return createdMs >= startMs && createdMs <= endMs;
  });

  const byChannel = { phone: 0, email: 0 };
  const byType = { fuelSurcharge: 0, otherInvoicing: 0 };

  let resolvedFullCount = 0;
  let resolvedFullMrr = 0;

  const concededAccounts: WeeklyEnquiryReportMetrics['conceded']['accounts'] = [];
  let concededTotal = 0;

  const atRiskAccounts: WeeklyEnquiryReportMetrics['atRisk']['accounts'] = [];
  let atRiskTotalMrr = 0;
  let straightToSarahCount = 0;
  let sarahFollowUpCount = 0;
  let franchiseeFollowUpCount = 0;
  let cancellationRiskCount = 0;

  let savedCount = 0;
  let savedMonthlyRevenue = 0;
  let cancelledCount = 0;
  let cancelledMonthlyRevenue = 0;

  for (const item of inPeriod) {
    if (item.channel === 'phone') byChannel.phone += 1;
    else byChannel.email += 1;

    if (item.enquiryType === 'fuel_surcharge') byType.fuelSurcharge += 1;
    else byType.otherInvoicing += 1;

    const spend = Number(item.monthlySpend || 0);

    if (item.status === 'resolved_full_rate') {
      resolvedFullCount += 1;
      resolvedFullMrr += spend;
    }

    if (item.status === 'offer_applied') {
      const prevRate = Number(
        item.currentFuelSurchargeRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
      );
      const appliedRate = Number(
        item.offeredFuelSurchargeRate || DEFAULT_OFFERED_FUEL_SURCHARGE_RATE
      );
      const concession = estimateMonthlyConcessionDollars(spend, prevRate, appliedRate);
      concededTotal += concession;
      concededAccounts.push({
        id: item.id,
        companyName: item.companyName,
        franchisee: item.franchisee,
        monthlySpend: spend,
        previousRate: prevRate,
        appliedRate,
        estimatedMonthlyConcession: concession,
        offerAcceptedAt: item.offerAcceptedAt,
      });
    }

    if (
      item.status === 'sarah_cancellation_risk' ||
      item.status === 'sarah_followup' ||
      item.status === 'franchisee_followup'
    ) {
      atRiskTotalMrr += spend;
      if (item.isStraightToSarah) straightToSarahCount += 1;
      if (item.status === 'sarah_followup') sarahFollowUpCount += 1;
      if (item.status === 'franchisee_followup') franchiseeFollowUpCount += 1;
      if (item.status === 'sarah_cancellation_risk') cancellationRiskCount += 1;

      atRiskAccounts.push({
        id: item.id,
        companyName: item.companyName,
        franchisee: item.franchisee,
        monthlySpend: spend,
        status: item.status,
        owner: item.owner,
        reasons: item.straightToSarahReasons || [],
        createdAt: item.createdAt,
      });
    }

    if (item.status === 'saved') {
      savedCount += 1;
      savedMonthlyRevenue += spend;
    }

    if (item.status === 'cancelled') {
      cancelledCount += 1;
      cancelledMonthlyRevenue += spend;
    }
  }

  return {
    periodStart,
    periodEnd,
    totalReceived: inPeriod.length,
    byChannel,
    byType,
    resolvedAtFullRate: {
      count: resolvedFullCount,
      monthlyRevenueRetained: Number(resolvedFullMrr.toFixed(2)),
    },
    conceded: {
      count: concededAccounts.length,
      estimatedMonthlyConcession: Number(concededTotal.toFixed(2)),
      accounts: concededAccounts,
    },
    atRisk: {
      count: atRiskAccounts.length,
      totalMonthlySpendAtRisk: Number(atRiskTotalMrr.toFixed(2)),
      straightToSarahCount,
      sarahFollowUpCount,
      franchiseeFollowUpCount,
      cancellationRiskCount,
      accounts: atRiskAccounts,
    },
    outcomes: {
      savedCount,
      savedMonthlyRevenue: Number(savedMonthlyRevenue.toFixed(2)),
      cancelledCount,
      cancelledMonthlyRevenue: Number(cancelledMonthlyRevenue.toFixed(2)),
    },
  };
}
