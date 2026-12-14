export type BuiltInAccountsEnquiryType =
  | 'fuel_surcharge'
  | 'admin_fee'
  | 'rate_dispute'
  | 'incorrect_quantity'
  | 'extra_charges'
  | 'missing_service_credit'
  | 'invoice_copy_billing_details'
  | 'payment_terms_arrangement'
  | 'short_pay'
  | 'duplicate_or_cancelled_billing'
  | 'invoicing_general'
  | 'terms_enquiry'
  | 'other';

export type AccountsEnquiryType = BuiltInAccountsEnquiryType | (string & {});

export type AccountsEnquiryTypeDefaultTrack =
  | 'accounts'
  | 'cs'
  | 'franchisee_chase'
  | 'dual';

export interface AccountsEnquiryTypeConfig {
  id: string;
  key: string;
  label: string;
  description?: string;
  defaultTrack: AccountsEnquiryTypeDefaultTrack;
  triggersSarahEscalation?: boolean;
  requiresFranchiseeChase?: boolean;
  active: boolean;
  isSystem?: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface CsTrackState {
  enabled: boolean;
  status: 'not_required' | 'pending' | 'in_progress' | 'resolved';
  assignedToName?: string;
  assignedToEmail?: string;
  reasons?: string[];
  outcome?: string;
  notes?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface FinanceFranchiseeTrackState {
  enabled: boolean;
  status:
    | 'not_required'
    | 'pending_chase'
    | 'chasing_franchisee'
    | 'awaiting_adjustment'
    | 'resolved';
  reasons?: string[];
  outcome?: string;
  notes?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface AmTrackState {
  enabled: boolean;
  status: 'not_required' | 'pending' | 'in_progress' | 'resolved';
  assignedToName?: string;
  assignedToEmail?: string;
  assignedToUid?: string;
  escalatedAt?: string;
  escalatedBy?: string;
  reasons?: string[];
  notes?: string;
  outcome?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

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
  | 'am_followup'
  | 'saved'
  | 'saved_service_change'
  | 'service_change_completed'
  | 'closed_credit_issued'
  | 'closed_no_change'
  | 'cancelled';

export type AccountsEnquiryOwner = 'Accounts' | 'Sarah' | 'AM' | 'Franchisee';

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

export interface FranchiseeChaseLog {
  id: string;
  chasedAt: string;
  method: 'phone' | 'email' | 'sms';
  notes?: string;
  chasedBy: string;
  fromEmail?: string;
  toEmail?: string;
  subject?: string;
}

export interface AccountsEnquiryTimelineEntry {
  id: string;
  timestamp: string;
  action: string;
  actor: string;
  details?: string;
}

export interface AccountsEnquiryProofAttachment {
  id: string;
  name: string;
  url: string;
  size?: number;
  type?: string;
  uploadedAt: string;
  uploadedBy?: string;
}

export type QueriedLineItemIssueType =
  | 'incorrect_rate'
  | 'incorrect_quantity'
  | 'both'
  | 'general_query';

export interface QueriedInvoiceLineItem {
  lineIndex: number;
  itemId?: string;
  service: string;
  itemDetails?: string;
  qty: number;
  rate: number;
  totalAmount: number;
  issueType: QueriedLineItemIssueType;
  expectedRate?: number;
  expectedQty?: number;
  notes?: string;
}

export type MultiCustomerRole = 'parent' | 'child' | 'multisite';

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
  isMultiCustomer?: boolean;
  multiCustomerRole?: MultiCustomerRole;
  parentCompanyId?: string;
  parentCompanyName?: string;

  enquiryType: AccountsEnquiryType;
  enquiryTypes?: AccountsEnquiryType[];
  enquiryTypeLabels?: string[];
  channel: AccountsEnquiryChannel;
  invoiceNumber?: string;
  queriedLineItems?: QueriedInvoiceLineItem[];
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
  franchiseeEmail?: string;
  franchiseeChaseLogs?: FranchiseeChaseLog[];
  franchiseeChaseCount?: number;
  lastFranchiseeChasedAt?: string;
  source?: 'accounts_dashboard' | 'customer_profile' | 'debt_management';

  csTrack?: CsTrackState;
  financeFranchiseeTrack?: FinanceFranchiseeTrackState;
  amTrack?: AmTrackState;
  isParallelOwnership?: boolean;
  previousState?: {
    status: AccountsEnquiryStatus;
    owner: AccountsEnquiryOwner;
    colorCode: AccountsEnquiryColor;
    currentHandler?: string;
    isParallelOwnership?: boolean;
    csTrack?: CsTrackState;
    financeFranchiseeTrack?: FinanceFranchiseeTrackState;
    amTrack?: AmTrackState;
    actionLabel: string;
    savedAt: string;
  };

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

  // Phase 51: Excel Master Report & Non-Fuel Financial Tracking Fields
  aveInvValueExFuelGst?: number;
  surchargeBilledEst?: number;
  firstCustomerContactAt?: string;
  firstAccountsReplyAt?: string;
  finalSurchargeRate?: number;
  otherMonthlyReduction?: number;
  creditIssuedAmount?: number;
  creditMemoNumber?: string;
  creditMemoId?: string;
  dateInvoicePaid?: string;
  invoiceStatus?: string;
  emailThreadUrl?: string;
  ppPic?: string;
  nextStepComments?: string;

  loggedBy: string;
  loggedByUid?: string;
  loggedByEmail?: string;
  initialEmailSentAt?: string;
  threeDayReminderSentAt?: string;
  createdAt: string;
  updatedAt: string;
  proofAttachments?: AccountsEnquiryProofAttachment[];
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
    amEscalatedCount?: number;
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
      amFollowup?: number;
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
    enquiryTypes?: AccountsEnquiryType[];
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
    franchiseeChaseCount: number;
    lastFranchiseeChasedAt?: string;
    source?: string;
    isParallelOwnership?: boolean;
    // Phase 51: Full Excel Master & Non-Fuel Columns
    isFuelSurcharge: boolean;
    netsuiteId?: string;
    contactName?: string;
    invoiceNumber?: string;
    invoiceStatus?: string;
    aveInvValueExFuelGst: number;
    surchargeBilledEst: number;
    isHighValue500Plus: boolean;
    firstCustomerContactAt: string;
    templateSentLabel?: string;
    firstAccountsReplyAt?: string;
    workingDaysToReply: number | null;
    offerSentAt?: string;
    customerResponseLabel?: string;
    dateEscalatedToSarah?: string;
    escalationReasonLabel?: string;
    sarahAttemptCount: number;
    sarahOutcomeLabel?: string;
    escalatedToAm?: boolean;
    dateEscalatedToAm?: string;
    assignedAmName?: string;
    amEscalationReasonLabel?: string;
    amOutcomeLabel?: string;
    escalationChainLabel?: string;
    finalSurchargeRate?: number;
    otherMonthlyReduction: number;
    creditIssuedAmount: number;
    fuelSurchargeConcededPerMonth: number;
    totalConcededPerMonth: number;
    latestCorrespondenceAt: string;
    emailThreadUrl?: string;
    dateInvoicePaid?: string;
    daysOpen: number | null;
    isFollowUpDue?: boolean;
    workingDaysSinceLastContact?: number | null;
    ppPic: string;
    nextStepComments?: string;
  }>;
  byEnquiryType: Array<{
    enquiryType: AccountsEnquiryType;
    label: string;
    count: number;
    mrr: number;
  }>;
  debtManagementSourcedCount: number;
  parallelOwnershipCount?: number;
  totalOneOffCreditsIssued?: number;
  totalOtherMonthlyReduction?: number;
  totalEmailsSent: number;
  totalCallsMade: number;
}
