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
export const THREE_DAY_REMINDER_MS = 3 * 24 * 60 * 60 * 1000;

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
  logged_not_actioned: {
    label: 'Not Actioned',
    owner: 'Accounts',
    colorCode: 'slate',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    rowClass: 'bg-slate-50/70',
  },
  logged_explaining: {
    label: 'Logged / Explaining',
    owner: 'Accounts',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40',
  },
  resolved_full_rate: {
    label: 'Saved (Current Rate)',
    owner: 'Accounts',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    rowClass: 'bg-emerald-50/75 hover:bg-emerald-100/60',
  },
  offer_sent: {
    label: 'Offer Sent',
    owner: 'Accounts',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    rowClass: 'bg-amber-50/55 hover:bg-amber-100/50',
  },
  offer_applied: {
    label: 'Saved (Lower Rate)',
    owner: 'Accounts',
    colorCode: 'teal',
    badgeClass: 'bg-cyan-100 text-cyan-900 border-cyan-300',
    rowClass: 'bg-cyan-50/75 hover:bg-cyan-100/60',
  },
  sarah_followup: {
    label: 'CS Follow-up',
    owner: 'Sarah',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40',
  },
  franchisee_followup: {
    label: 'Franchisee Asks',
    owner: 'Franchisee',
    colorCode: 'amber',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    rowClass: 'bg-amber-50/40',
  },
  sarah_cancellation_risk: {
    label: 'CS Escalated (Pending)',
    owner: 'Sarah',
    colorCode: 'red',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    rowClass: 'bg-rose-50/85 hover:bg-rose-100/70',
  },
  saved: {
    label: 'Saved (Same Rate)',
    owner: 'Sarah',
    colorCode: 'green',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rowClass: 'bg-emerald-50/50',
  },
  saved_service_change: {
    label: 'Saved (Service Change)',
    owner: 'Sarah',
    colorCode: 'blue',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-200',
    rowClass: 'bg-sky-50/50',
  },
  service_change_completed: {
    label: 'Change of Service',
    owner: 'Sarah',
    colorCode: 'indigo',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    rowClass: 'bg-indigo-50/50',
  },
  cancelled: {
    label: 'Processed for Cancellation',
    owner: 'Sarah',
    colorCode: 'red',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    rowClass: 'bg-rose-50/60',
  },
};

export const FINAL_CLOSED_STATUSES: AccountsEnquiryStatus[] = [
  'resolved_full_rate',
  'offer_applied',
  'saved',
  'saved_service_change',
  'service_change_completed',
  'cancelled',
];

export function isOpenEnquiry(enquiry: Pick<AccountsEnquiry, 'status'>): boolean {
  return !FINAL_CLOSED_STATUSES.includes(enquiry.status);
}

/**
 * Returns true if an enquiry had an initial email sent while logging,
 * remains open in an Accounts/awaiting-response state, has had no subsequent
 * action for at least 3 days (72 hours), and has not yet received a reminder.
 */
export function isEligibleForThreeDayReminder(
  enquiry: Pick<
    AccountsEnquiry,
    | 'status'
    | 'createdAt'
    | 'updatedAt'
    | 'initialEmailSentAt'
    | 'standardTemplateSentAt'
    | 'offerSentAt'
    | 'offerDecision'
    | 'threeDayReminderSentAt'
    | 'sarahFollowUpAttempts'
    | 'emailsSent'
    | 'timeline'
  >,
  now: Date = new Date()
): boolean {
  if (enquiry.threeDayReminderSentAt) return false;
  if (!isOpenEnquiry(enquiry)) return false;

  // Already handed off to CS/Franchisee follow-up or cancellation risk
  if (
    enquiry.status === 'sarah_followup' ||
    enquiry.status === 'franchisee_followup' ||
    enquiry.status === 'sarah_cancellation_risk'
  ) {
    return false;
  }

  // Must have had an initial email sent while logging
  const createdMs = new Date(enquiry.createdAt).getTime();
  let initialEmailMs = enquiry.initialEmailSentAt
    ? new Date(enquiry.initialEmailSentAt).getTime()
    : NaN;

  if (Number.isNaN(initialEmailMs)) {
    const firstEmailAt =
      enquiry.emailsSent?.[0]?.sentAt ||
      enquiry.standardTemplateSentAt ||
      enquiry.offerSentAt;
    if (firstEmailAt && !Number.isNaN(createdMs)) {
      const firstMs = new Date(firstEmailAt).getTime();
      if (!Number.isNaN(firstMs) && Math.abs(firstMs - createdMs) <= 5 * 60 * 1000) {
        initialEmailMs = firstMs;
      }
    }
  }

  if (Number.isNaN(initialEmailMs)) return false;

  // Must have had NO subsequent action since the initial email
  if (enquiry.offerDecision) return false;
  if ((enquiry.sarahFollowUpAttempts?.length || 0) > 0) return false;
  if ((enquiry.emailsSent?.length || 0) > 1) return false;

  const timelineLatestMs = (enquiry.timeline || []).reduce((max, entry) => {
    const t = new Date(entry.timestamp).getTime();
    return !Number.isNaN(t) && t > max ? t : max;
  }, 0);
  const updatedMs = new Date(enquiry.updatedAt).getTime();
  const lastActivityMs = Math.max(
    initialEmailMs,
    Number.isNaN(updatedMs) ? 0 : updatedMs,
    timelineLatestMs
  );

  // If any activity occurred more than 5 minutes after the initial email, action was taken
  if (lastActivityMs - initialEmailMs > 5 * 60 * 1000) {
    return false;
  }

  return now.getTime() - initialEmailMs >= THREE_DAY_REMINDER_MS;
}

export function isNotActionedEnquiry(
  enquiry: Pick<
    AccountsEnquiry,
    'status' | 'standardTemplateSentAt' | 'offerSentAt' | 'sarahFollowUpAttempts'
  >
): boolean {
  if (enquiry.status === 'logged_not_actioned') return true;
  if (
    enquiry.status === 'logged_explaining' &&
    !enquiry.standardTemplateSentAt &&
    !enquiry.offerSentAt &&
    (!enquiry.sarahFollowUpAttempts || enquiry.sarahFollowUpAttempts.length === 0)
  ) {
    return true;
  }
  return false;
}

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

  let notActionedCount = 0;
  let openInProgressCount = 0;
  let closedCount = 0;
  const byOpenStage = {
    notActioned: 0,
    explaining: 0,
    offerSent: 0,
    sarahFollowup: 0,
    franchiseeFollowup: 0,
    csPending: 0,
  };

  const outcomeBreakdown = {
    savedSameRate: { count: 0, mrr: 0 },
    savedLowerRate: { count: 0, mrr: 0 },
    savedServiceChange: { count: 0, mrr: 0 },
    changeOfService: { count: 0, mrr: 0 },
    processedCancellation: { count: 0, mrr: 0 },
  };

  const handlerMap = new Map<string, { openCount: number; mrrAtStake: number }>();
  const closerMap = new Map<
    string,
    { closedCount: number; savedCount: number; cancelledCount: number }
  >();
  const enquiryRows: WeeklyEnquiryReportMetrics['enquiryRows'] = [];
  let totalEmailsSent = 0;

  for (const item of inPeriod) {
    if (item.channel === 'phone') byChannel.phone += 1;
    else byChannel.email += 1;

    if (item.enquiryType === 'fuel_surcharge') byType.fuelSurcharge += 1;
    else byType.otherInvoicing += 1;

    const spend = Number(item.monthlySpend || 0);
    const currentHandler =
      item.currentHandler || item.assignedCsUserName || item.loggedBy || item.owner;

    if (isNotActionedEnquiry(item)) {
      notActionedCount += 1;
      byOpenStage.notActioned += 1;
    }

    if (isOpenEnquiry(item)) {
      openInProgressCount += 1;
      if (item.status === 'logged_explaining' && !isNotActionedEnquiry(item)) {
        byOpenStage.explaining += 1;
      } else if (item.status === 'offer_sent') {
        byOpenStage.offerSent += 1;
      } else if (item.status === 'sarah_followup') {
        byOpenStage.sarahFollowup += 1;
      } else if (item.status === 'franchisee_followup') {
        byOpenStage.franchiseeFollowup += 1;
      } else if (item.status === 'sarah_cancellation_risk') {
        byOpenStage.csPending += 1;
      }

      const existingHandler = handlerMap.get(currentHandler) || {
        openCount: 0,
        mrrAtStake: 0,
      };
      existingHandler.openCount += 1;
      existingHandler.mrrAtStake += spend;
      handlerMap.set(currentHandler, existingHandler);
    } else {
      closedCount += 1;
      const closer = item.closedBy || currentHandler || 'System';
      const existingCloser = closerMap.get(closer) || {
        closedCount: 0,
        savedCount: 0,
        cancelledCount: 0,
      };
      existingCloser.closedCount += 1;
      if (item.status === 'cancelled') {
        existingCloser.cancelledCount += 1;
      } else {
        existingCloser.savedCount += 1;
      }
      closerMap.set(closer, existingCloser);
    }

    if (item.status === 'resolved_full_rate') {
      resolvedFullCount += 1;
      resolvedFullMrr += spend;
      outcomeBreakdown.savedSameRate.count += 1;
      outcomeBreakdown.savedSameRate.mrr += spend;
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
      outcomeBreakdown.savedLowerRate.count += 1;
      outcomeBreakdown.savedLowerRate.mrr += spend;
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
      outcomeBreakdown.savedSameRate.count += 1;
      outcomeBreakdown.savedSameRate.mrr += spend;
    }

    if (item.status === 'saved_service_change') {
      savedCount += 1;
      savedMonthlyRevenue += spend;
      outcomeBreakdown.savedServiceChange.count += 1;
      outcomeBreakdown.savedServiceChange.mrr += spend;
    }

    if (item.status === 'service_change_completed') {
      outcomeBreakdown.changeOfService.count += 1;
      outcomeBreakdown.changeOfService.mrr += spend;
    }

    if (item.status === 'cancelled') {
      cancelledCount += 1;
      cancelledMonthlyRevenue += spend;
      outcomeBreakdown.processedCancellation.count += 1;
      outcomeBreakdown.processedCancellation.mrr += spend;
    }

    const meta = getStatusMetadata(item.status, item.sarahFollowUpAttempts?.length || 0);
    const rawEmails = Array.isArray(item.emailsSent) && item.emailsSent.length > 0
      ? item.emailsSent
      : [
          ...(item.standardTemplateSentAt
            ? [{
                id: 'legacy-std',
                template: 'standard_explanation' as const,
                templateLabel: 'Standard Explanation',
                campaignName: 'Fuel Surcharge Templates',
                to: item.contactEmail || '',
                subject: 'Fuel Surcharge & Invoicing Enquiry',
                sentAt: item.standardTemplateSentAt,
                sentBy: item.loggedBy,
              }]
            : []),
          ...(item.offerSentAt
            ? [{
                id: 'legacy-offer',
                template: 'offer_22_8' as const,
                templateLabel: `Reduced Rate Offer (${item.offeredFuelSurchargeRate}%)`,
                campaignName: 'Fuel Surcharge Templates',
                to: item.contactEmail || '',
                subject: 'Special Fuel Surcharge Rate Offer',
                sentAt: item.offerSentAt,
                sentBy: item.loggedBy,
              }]
            : []),
          ...(item.offerAcceptedAt && item.staffNotifiedAt
            ? [{
                id: 'legacy-confirm',
                template: 'offer_accepted_confirmation' as const,
                templateLabel: 'Offer Accepted Confirmation',
                campaignName: 'Fuel Surcharge Templates',
                to: item.contactEmail || '',
                subject: 'Fuel Surcharge Updated',
                sentAt: item.offerAcceptedAt,
                sentBy: item.closedBy || item.loggedBy,
              }]
            : []),
        ];
    // Report ONLY emails under the "Fuel Surcharge Templates" campaign
    const emailsSent = rawEmails.filter(
      (em) =>
        em.campaignName === 'Fuel Surcharge Templates' ||
        em.template === 'standard_explanation' ||
        em.template === 'offer_22_8' ||
        em.template === 'offer_accepted_confirmation'
    );
    totalEmailsSent += emailsSent.length;

    enquiryRows.push({
      id: item.id,
      companyName: item.companyName,
      franchisee: item.franchisee,
      enquiryType: item.enquiryType,
      channel: item.channel,
      status: item.status,
      owner: meta.owner,
      colorCode: meta.colorCode,
      currentHandler,
      closedBy: item.closedBy,
      monthlySpend: spend,
      createdAt: item.createdAt,
      closedAt: item.closedAt || item.resolvedAt,
      serviceChangeSummary: item.serviceChangeDetails?.summary,
      emailsSentCount: emailsSent.length,
      emailsSent,
      callsMadeCount: 0,
      callsMade: [],
    });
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
    funnelCounts: {
      notActionedCount,
      openInProgressCount,
      closedCount,
      byOpenStage,
    },
    outcomeBreakdown: {
      savedSameRate: {
        count: outcomeBreakdown.savedSameRate.count,
        mrr: Number(outcomeBreakdown.savedSameRate.mrr.toFixed(2)),
      },
      savedLowerRate: {
        count: outcomeBreakdown.savedLowerRate.count,
        mrr: Number(outcomeBreakdown.savedLowerRate.mrr.toFixed(2)),
      },
      savedServiceChange: {
        count: outcomeBreakdown.savedServiceChange.count,
        mrr: Number(outcomeBreakdown.savedServiceChange.mrr.toFixed(2)),
      },
      changeOfService: {
        count: outcomeBreakdown.changeOfService.count,
        mrr: Number(outcomeBreakdown.changeOfService.mrr.toFixed(2)),
      },
      processedCancellation: {
        count: outcomeBreakdown.processedCancellation.count,
        mrr: Number(outcomeBreakdown.processedCancellation.mrr.toFixed(2)),
      },
    },
    byHandler: Array.from(handlerMap.entries())
      .map(([handler, stats]) => ({
        handler,
        openCount: stats.openCount,
        mrrAtStake: Number(stats.mrrAtStake.toFixed(2)),
      }))
      .sort((a, b) => b.openCount - a.openCount),
    byCloser: Array.from(closerMap.entries())
      .map(([closer, stats]) => ({
        closer,
        closedCount: stats.closedCount,
        savedCount: stats.savedCount,
        cancelledCount: stats.cancelledCount,
        saveRatePercent:
          stats.closedCount > 0
            ? Math.round((stats.savedCount / stats.closedCount) * 100)
            : 0,
      }))
      .sort((a, b) => b.closedCount - a.closedCount),
    enquiryRows,
    totalEmailsSent,
    totalCallsMade: 0,
  };
}
