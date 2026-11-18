export type AccountsEnquiryType =
  | 'fuel_surcharge'
  | 'invoicing_general'
  | 'rate_dispute'
  | 'short_pay'
  | 'terms_enquiry'
  | 'other';

export type AccountsEnquiryChannel = 'phone' | 'email';

export type AccountsEnquiryStatus =
  | 'logged_not_actioned'
  | 'logged_explaining'
  | 'resolved_full_rate'
  | 'offer_sent'
  | 'offer_applied'
  | 'sarah_followup'
  | 'franchisee_followup'
  | 'sarah_cancellation_risk'
  | 'saved'
  | 'saved_service_change'
  | 'service_change_completed'
  | 'cancelled';

export type AccountsEnquiryOwner = 'Accounts' | 'Sarah' | 'Franchisee';

export type AccountsEnquiryColor =
  | 'green'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'red'
  | 'amber'
  | 'slate';

export type StraightToSarahReason =
  | 'request_cancellation'
  | 'request_service_change'
  | 'cancelling'
  | 'competitor'
  | 'terms'
  | 'short_pay'
  | 'high_value_500_plus';

export type SarahFollowUpOutcome =
  | 'no_answer'
  | 'voicemail'
  | 'accepted'
  | 'declined'
  | 'callback_requested';

export interface SarahFollowUpAttempt {
  attemptNumber: 1 | 2 | 3;
  attemptedAt: string;
  method: 'phone' | 'email';
  outcome: SarahFollowUpOutcome;
  notes?: string;
  loggedBy: string;
}

export interface AccountsEnquiryEmailLog {
  id: string;
  template:
    | 'standard_explanation'
    | 'offer_22_8'
    | 'offer_accepted_confirmation'
    | 'staff_rate_updated'
    | 'cs_escalation'
    | (string & {});
  marketingTemplateId?: string;
  templateLabel: string;
  campaignName?: string;
  to: string;
  subject: string;
  sentAt: string;
  sentBy: string;
}

export interface AccountsEnquiryCallLog {
  id: string;
  callerName: string;
  callerRole: string;
  calledAt: string;
  notes?: string;
  source: 'activity' | 'followup';
}

export interface AccountsEnquiryTimelineEntry {
  id: string;
  timestamp: string;
  action: string;
  actor: string;
  details?: string;
}

export interface AccountsEnquiry {
  id: string;
  leadId?: string;
  targetCollection?: 'companies' | 'leads';
  netsuiteId?: string;
  companyName: string;
  franchisee: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  accountManager?: string;
  accountManagerEmail?: string;

  enquiryType: AccountsEnquiryType;
  channel: AccountsEnquiryChannel;
  invoiceNumber?: string;
  summary: string;

  monthlySpend: number;
  isHighValue500Plus: boolean;
  currentFuelSurchargeRate: number;
  offeredFuelSurchargeRate: number; // Default 22.8%
  discountPercentagePoints: number; // e.g., 10% reduction from ~32.8% -> 22.8%

  status: AccountsEnquiryStatus;
  owner: AccountsEnquiryOwner;
  colorCode: AccountsEnquiryColor;

  straightToSarahReasons: StraightToSarahReason[];
  isStraightToSarah: boolean;

  standardTemplateSentAt?: string;
  offerSentAt?: string;
  offerResponseToken?: string;
  offerDecision?: 'accepted' | 'declined';
  offerRespondedAt?: string;
  offerAcceptedAt?: string;
  offerDeclinedAt?: string;
  offerAcceptedMethod?: 'email_yes' | 'phone' | 'franchisee_honoured';
  offerAcceptedNotes?: string;
  rateUpdatedAt?: string;
  staffNotifiedAt?: string;

  sarahFollowUpAttempts: SarahFollowUpAttempt[];
  franchiseeEscalatedAt?: string;
  franchiseeOutcome?: 'pending' | 'offer_honoured' | 'declined';
  franchiseeNotes?: string;

  cancellationDocId?: string;
  csRequestDocId?: string;
  assignedCsUserName?: string;
  assignedCsUserEmail?: string;
  cancellationRaisedAt?: string;
  resolvedAt?: string;

  currentHandler?: string;
  closedBy?: string;
  closedAt?: string;
  serviceChangeDetails?: {
    previousMrr?: number;
    newMrr?: number;
    summary?: string;
  };

  loggedBy: string;
  loggedByUid?: string;
  loggedByEmail?: string;
  initialEmailSentAt?: string;
  threeDayReminderSentAt?: string;
  createdAt: string;
  updatedAt: string;
  emailsSent?: AccountsEnquiryEmailLog[];
  timeline: AccountsEnquiryTimelineEntry[];
}

export interface WeeklyEnquiryReportMetrics {
  periodStart: string;
  periodEnd: string;
  totalReceived: number;
  byChannel: {
    phone: number;
    email: number;
  };
  byType: {
    fuelSurcharge: number;
    otherInvoicing: number;
  };
  resolvedAtFullRate: {
    count: number;
    monthlyRevenueRetained: number;
  };
  conceded: {
    count: number;
    estimatedMonthlyConcession: number;
    accounts: Array<{
      id: string;
      companyName: string;
      franchisee: string;
      monthlySpend: number;
      previousRate: number;
      appliedRate: number;
      estimatedMonthlyConcession: number;
      offerAcceptedAt?: string;
    }>;
  };
  atRisk: {
    count: number;
    totalMonthlySpendAtRisk: number;
    straightToSarahCount: number;
    sarahFollowUpCount: number;
    franchiseeFollowUpCount: number;
    cancellationRiskCount: number;
    accounts: Array<{
      id: string;
      companyName: string;
      franchisee: string;
      monthlySpend: number;
      status: AccountsEnquiryStatus;
      owner: AccountsEnquiryOwner;
      reasons: StraightToSarahReason[];
      createdAt: string;
    }>;
  };
  outcomes: {
    savedCount: number;
    savedMonthlyRevenue: number;
    cancelledCount: number;
    cancelledMonthlyRevenue: number;
  };
  funnelCounts: {
    notActionedCount: number;
    openInProgressCount: number;
    closedCount: number;
    byOpenStage: {
      notActioned: number;
      explaining: number;
      offerSent: number;
      sarahFollowup: number;
      franchiseeFollowup: number;
      csPending: number;
    };
  };
  outcomeBreakdown: {
    savedSameRate: { count: number; mrr: number };
    savedLowerRate: { count: number; mrr: number };
    savedServiceChange: { count: number; mrr: number };
    changeOfService: { count: number; mrr: number };
    processedCancellation: { count: number; mrr: number };
  };
  byHandler: Array<{
    handler: string;
    openCount: number;
    mrrAtStake: number;
  }>;
  byCloser: Array<{
    closer: string;
    closedCount: number;
    savedCount: number;
    cancelledCount: number;
    saveRatePercent: number;
  }>;
  enquiryRows: Array<{
    id: string;
    companyName: string;
    franchisee: string;
    enquiryType: AccountsEnquiryType;
    channel: AccountsEnquiryChannel;
    status: AccountsEnquiryStatus;
    owner: AccountsEnquiryOwner;
    colorCode: AccountsEnquiryColor;
    currentHandler: string;
    closedBy?: string;
    monthlySpend: number;
    createdAt: string;
    closedAt?: string;
    serviceChangeSummary?: string;
    emailsSentCount: number;
    emailsSent: AccountsEnquiryEmailLog[];
    callsMadeCount: number;
    callsMade: AccountsEnquiryCallLog[];
  }>;
  totalEmailsSent: number;
  totalCallsMade: number;
}
