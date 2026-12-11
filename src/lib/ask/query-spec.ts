import { z } from 'zod';

export const ALLOWED_COLLECTIONS = [
  'leads',
  'companies',
  'users',
  'franchisees',
  'tickets',
  'packages',
  'appointments',
  'activity',
  'tasks',
  'visitnotes',
  'visits',
  'contacts',
  'cancellations',
  'cs_requests',
  'onboardingRequests',
  'routes',
  'daily_area_logs',
  'field_sales_schedules',
  'scfs',
  'campaigns',
  'marketing_campaigns',
  'campaign_deliveries',
  'checkins',
  'invoices',
  'services',
  'products',
  'buckethistory',
  'leadhistory',
  'lpo_leads',
  'partner_locations',
  'operators',
  'franchise_prospects',
  'franchisee_presales',
  'app_tickets',
  'operations_tickets',
  'it_tickets',
  'unassigned_calls',
  'dialingSessions',
  'daily_call_audits',
  'daily_sales_snapshots',
  'enrichment_jobs',
  'lead_export_batches',
  'notes',
  'emails',
  'transcripts',
  'accounts_enquiries',
  'customer_credit_memos',
  'customer_payments',
  'franchisee_bills',
  'franchisee_bill_credits',
  'franchisee_commission_summaries',
  'franchisee_invoicing_completions',
  'invoice_rate_changes',
  'surcharges_and_fees',
  'debt_notes',
  'debt_allocation_logs',
  'surveys',
  'survey_responses',
  'exportRequests',
  'company_identity_change_requests',
  'run_schedules',
  'training_sessions',
  'invoice_templates',
  'localMileJobs',
  'shipMateJobs',
  'staffNotes',
  'scorecards',
  'addresses',
  'address_book',
  'journey_states',
  'creditMemos'
] as const;

export const COLLECTION_FIELDS = {
  leads: [
    'customerStatus', 'status', 'statusReason', 'bucket', 'dialerAssigned',
    'accountManagerAssigned', 'salesRepAssigned', 'fieldRepAssigned',
    'customerSuccessAssigned', 'debtManagementAssigned', 'franchisee', 'franchiseeName', 'franchisee_id',
    'companyName', 'leadType', 'accountType', 'specialCustomerType',
    'totalScore', 'aiScore', 'behavioralScore', 'velocityScore', 'demographicScore',
    'dateLeadEntered', 'lastProspected', 'lastContactedDate', 'lastActivityDate',
    'followUpDate', 'quoteSentAt', 'signedUpAt', 'scfAcceptedAt', 'trialStartedAt',
    'cancellationdate', 'cancellationDate', 'customerSource', 'leadSource', 'source',
    'marketingChannel', 'campaign', 'customerCampaign', 'cancellationRequested',
    'serviceChangeRequested', 'state', 'city', 'zip', 'street',
    'industryCategory', 'industrySubCategory', 'industry', 'abn',
    'prospectPlusId', 'customerEntityId', 'entityId', 'internalid', 'salesRecordInternalId',
    'lpoPlusOpportunity', 'lpoPlusStatus', 'localMileTermsAccepted',
    'hasCreatedJob', 'jobCount', 'localMileNudgeCount', 'hasShipMateJob', 'shipMateJobCount',
    'cancellationTheme', 'cancellationReason', 'cancellationCategory',
    'attemptCount', 'totalCalls', 'csCalled', 'csCallCount', 'lastCsOutcome',
    'isAiEnriched', 'enrichedAt', 'enrichedBy', 'shopifyDetected', 'ecommercePlatform',
    'xeroDetected', 'hasParcelShipping', 'hasMultipleBranches', 'totalBranchCount',
    'isDuplicate', 'isPriority', 'fieldSales', 'isExported', 'exportedToCompany',
    'createdBy', 'createdByName', 'importedByName', 'mpexInvoicingCycle', 'rate'
  ],
  companies: [
    'companyName', 'customerStatus', 'status', 'bucket', 'franchisee', 'franchisee_id',
    'dialerAssigned', 'accountManagerAssigned', 'salesRepAssigned', 'fieldRepAssigned',
    'customerSuccessAssigned', 'debtManagementAssigned', 'customerSalesRep', 'entityId', 'customerEntityId',
    'internalid', 'netsuiteId', 'salesRecordInternalId', 'prospectPlusId', 'abn',
    'industryCategory', 'industrySubCategory', 'customerIndustryCategory', 'industry',
    'accountType', 'specialCustomerType', 'state', 'city', 'zip', 'street',
    'customerSource', 'customerCampaign', 'dateLeadEntered', 'updatedAt',
    'hasCreatedJob', 'firstJobCreatedAt', 'hasShipMateJob', 'shipMateJobCount',
    'lastShipMateJobCreatedAt', 'lastShipMateJobScheduledDate', 'mpexInvoicingCycle',
    'partnerLocationId', 'partnerLocationName', 'parentLeadId',
    'lpoPlusOpportunity', 'cancellationRequested', 'netsuiteLeadStatus',
    'customerServiceEmail', 'customerEmail', 'customerPhone', 'websiteUrl'
  ],
  users: [
    'activeRole', 'defaultRole', 'assignedRoles', 'email', 'personalEmail',
    'firstName', 'lastName', 'displayName', 'name', 'franchisee', 'franchiseeId',
    'franchiseeInternalId', 'franchiseeRole', 'typeOfOwner', 'disabled',
    'mobileNumber', 'phoneNumber', 'mobileVerified', 'contactDetailsConfirmed',
    'linkedSalesRep', 'linkedBDR', 'lastLoginDateStr', 'createdAt'
  ],
  franchisees: [
    'name', 'territory', 'territoryRaw', 'internalId', 'mainContact', 'email',
    'personalEmail', 'mobile', 'isCompanyOwned', 'commissionRate', 'salesRepAssigned',
    'mpExpressActivated', 'mpStarTrackActivated', 'nominatedPostOffice',
    'nominatedPostOfficeText', 'activeProjects', 'linkedUserEmail', 'currentOwnerUserId',
    'adminFee', 'headOfficeFee', 'marketingFee', 'updatedAt'
  ],
  tickets: [
    'ticketNumber', 'trackingIdentifier', 'connoteNumber', 'customerCompany',
    'customerName', 'customerEmail', 'customerPhone', 'customerAccountNumber',
    'customerTier', 'enquiryType', 'issueCategory', 'status', 'currentStatus',
    'priority', 'assignee', 'assignedUser', 'franchisee', 'raisedBy', 'source',
    'isMasterCase', 'freightSafeEligible', 'followUpDate', 'createdViaWebsiteApi',
    'createdAt', 'updatedAt'
  ],
  packages: [
    'code', 'order_number', 'sync_date', 'latest_scan_at', 'order_date', 'manifested_at',
    'customer_name', 'customerInternalId', 'franchisee_name', 'real_time_status.status',
    'is_delivered', 'delivery_speed', 'sendle_service_product', 'connote_number',
    'connote_numbers', 'invoiceId', 'invoiceNumber', 'package_price', 'order_total_price',
    'order_total_startrack_price', 'weight', 'length', 'width', 'height', 'updated_at'
  ],
  appointments: [
    'duedate', 'starttime', 'endtime', 'assignedTo', 'appointmentDate', 'appointmentStatus',
    'revisit', 'leadId', 'dialerAssigned', 'amId', 'amName', 'type', 'createdAt',
    'companyName', 'franchisee', 'franchiseeName', 'userName', 'internalid'
  ],
  activity: [
    'type', 'date', 'duration', 'notes', 'author', 'email', 'aircallStatus',
    'telephonyProvider', 'direction', 'event', 'leadId', 'companyName',
    'franchisee', 'isCustomerSuccess', 'syncedWithNetSuite'
  ],
  tasks: [
    'title', 'dueDate', 'isCompleted', 'createdAt', 'completedAt', 'author',
    'dialerAssigned', 'durationMinutes', 'leadId', 'companyName', 'franchisee'
  ],
  visitnotes: [
    'content', 'capturedBy', 'capturedByUid', 'createdAt', 'status', 'leadId',
    'companyName', 'franchisee', 'scheduledDate', 'scheduledTime', 'websiteUrl'
  ],
  visits: [
    'companyName', 'businessType', 'capturedBy', 'capturedByUid', 'contactPerson',
    'decisionMaker', 'franchisee', 'note', 'outcome', 'scheduledDate', 'scheduledTime',
    'status', 'createdAt'
  ],
  contacts: [
    'name', 'firstName', 'lastName', 'title', 'email', 'phone', 'isPrimary',
    'isAccountsPayable', 'accessToLocalMile', 'accessToShipMate', 'shipmateStatus',
    'accountActivated', 'createPasswordEmailSent', 'syncedWithNetSuite',
    'companyName', 'leadId', 'franchisee'
  ],
  cancellations: [
    'companyName', 'leadId', 'prospectPlusId', 'netsuiteId', 'cancellationReason',
    'cancellationTheme', 'cancellationCategory', 'cancellationWhy', 'status',
    'saveStrategy', 'requestedDate', 'cancellationDate', 'trueServiceCancellationDate',
    'serviceCancelledOnDate', 'serviceCancelledBy', 'processedBy', 'processedAt',
    'requestedBy', 'capturedBy', 'franchisee', 'isSignedCustomer',
    'originalMRR', 'avg3MonthInvoiceMRR', 'source', 'createdAt'
  ],
  cs_requests: [
    'companyName', 'leadId', 'prospectPlusId', 'netsuiteId', 'requestType',
    'status', 'franchisee', 'cancellationType', 'cancellationTheme',
    'cancellationCategory', 'cancellationReason', 'cancellationWhy',
    'cancellationDate', 'trueServiceCancellationDate', 'effectiveDate',
    'saveStrategy', 'savedDate', 'serviceChangeCategories', 'originalMRR',
    'newMRR', 'savedMRR', 'mrrDelta', 'serviceAdded', 'serviceDeleted',
    'serviceFrequencyChanged', 'serviceRateChanged', 'cancelledByFranchisee',
    'isFranchiseeCancelled', 'isScheduledFuture', 'requestedBy', 'capturedBy',
    'processedBy', 'requestedDate', 'processedAt', 'createdAt', 'callsCount', 'source'
  ],
  onboardingRequests: [
    'companyName', 'leadId', 'companyId', 'contactName', 'contactEmail', 'contactPhone',
    'status', 'priority', 'assignedToName', 'assignedToUid', 'requestedByName',
    'requestedByUid', 'requestedAt', 'completedAt', 'completedByName', 'cancelledAt',
    'cancellationReason', 'isLpoPlus', 'preferredTimeframe', 'createdAt', 'updatedAt'
  ],
  routes: [
    'userName', 'userId', 'name', 'scheduledDate', 'status', 'totalDistance',
    'totalDuration', 'startPoint', 'endPoint', 'travelMode', 'createdAt'
  ],
  daily_area_logs: [
    'userName', 'userId', 'area', 'date', 'startTime', 'createdAt'
  ],
  field_sales_schedules: [
    'userName', 'userId', 'weekStarting', 'startTime', 'endTime', 'updatedAt', 'notes'
  ],
  scfs: [
    'leadId', 'companyName', 'franchisee', 'contactId', 'status', 'accountType',
    'acceptanceType', 'startDate', 'effectiveDate', 'createdAt', 'acceptedAt',
    'updatedAt', 'createdBy', 'createdByName', 'createdByEmail', 'signerName',
    'signerEmail', 'isManualScf', 'isRetention', 'retentionStrategy',
    'termsAccepted', 'bankLocationName'
  ],
  campaigns: [
    'name', 'status', 'campaignType', 'subject', 'subjectLine', 'recipient',
    'sender', 'senderEmail', 'senderName', 'sentAt', 'scheduledAt', 'createdAt', 'campaignId'
  ],
  marketing_campaigns: [
    'name', 'status', 'campaignType', 'subjectLine', 'senderEmail', 'senderName',
    'senderType', 'schedulingType', 'sentAt', 'scheduledAt', 'dispatchStartedAt',
    'createdAt', 'updatedAt', 'templateId'
  ],
  campaign_deliveries: [
    'campaignId', 'campaignName', 'companyName', 'leadId', 'leadName', 'leadEmail',
    'leadPhone', 'status', 'subject', 'type', 'trackingCategory', 'isNurture',
    'sentAt', 'openedAt', 'clickedAt', 'notifyUserEmail'
  ],
  checkins: [
    'leadId', 'userId', 'timestamp', 'eventType', 'companyName', 'repName',
    'capturedBy', 'franchisee', 'status', 'scheduledDate', 'createdAt'
  ],
  invoices: [
    'invoiceDate', 'invoiceTotal', 'invoiceType', 'invoiceStatus', 'status',
    'companyName', 'leadId', 'companyId', 'franchisee', 'documentId',
    'invoiceDocumentID', 'invoiceInternalID', 'syncedWithNetSuite', 'createdAt', 'updatedAt'
  ],
  services: [
    'name', 'netsuiteItemName', 'code', 'netsuiteItemId', 'isActive', 'rate',
    'basePrice', 'category', 'gstApplicable', 'partnerCommissionAccount',
    'partnerCommissionModel', 'partnerCommissionRate', 'description', 'type', 'updatedAt'
  ],
  products: [
    'name', 'code', 'carrier', 'productType', 'productWeight', 'pricePlan',
    'deliverySpeed', 'isActive', 'rate', 'salesPriceExcGst', 'salesPriceIncGst',
    'purchasePriceExcGst', 'partnerCommissionRate', 'category', 'type', 'lastUpdatedAt'
  ],
  buckethistory: [
    'oldBucket', 'newBucket', 'date', 'author', 'leadId', 'companyName', 'reason', 'franchisee'
  ],
  leadhistory: [
    'oldBucket', 'newBucket', 'date', 'author', 'leadId', 'companyName', 'reason', 'franchisee'
  ],
  lpo_leads: [
    'lpoName', 'lpoOwnerName', 'prospectPlusId', 'lpoInternalId', 'email', 'phone',
    'lpoContactName', 'lpoContactEmail', 'lpoContactPhone', 'city', 'state', 'postcode',
    'status', 'source', 'lpoTier', 'poLevelTier', 'salesRep', 'leadGenerator',
    'linkStatus', 'isConverted', 'conversionStep', 'convertedAt', 'inactive',
    'acceptedTerms', 'operatesCollectionDelivery', 'inductedByKerry',
    'linkedFranchiseeName', 'linkedLeadId', 'linkedLeadCompanyName',
    'linkedPartnerLocationId', 'linkedPartnerLocationName', 'companyNameFranchise',
    'ampoRate', 'pmpoRate', 'packageRate', 'additionalBagRate', 'createdAt', 'updatedAt'
  ],
  partner_locations: [
    'name', 'internalId', 'locationType', 'suburb', 'state', 'postCode',
    'address1', 'phone', 'siteAccessCode', 'updatedAt'
  ],
  operators: [
    'givenNames', 'surname', 'title', 'operatorStatus', 'employment',
    'contactEmail', 'contactPhone', 'internalId', 'mainFranchiseeId'
  ],
  franchise_prospects: [
    'fullName', 'firstName', 'lastName', 'email', 'phone', 'status',
    'preferredState', 'preferredTerritory', 'interest', 'experience', 'employment',
    'vehicle', 'brochureSent', 'brochureSentAt', 'linkedFranchiseeId',
    'linkedFranchiseeName', 'presaleListingId', 'sourceApp', 'submittedAt'
  ],
  franchisee_presales: [
    'franchiseeName', 'franchiseeId', 'status', 'step1Status', 'step2Status',
    'step3Status', 'step4Status', 'createdAt', 'updatedAt'
  ],
  app_tickets: [
    'title', 'description', 'type', 'status', 'platform', 'createdByName',
    'createdByEmail', 'assignedToName', 'assignedToEmail', 'githubIssue',
    'branchName', 'createdAt', 'updatedAt'
  ],
  operations_tickets: [
    'ticketId', 'type', 'status', 'depot', 'assignee', 'raised',
    'linkedTrackingTicket', 'description', 'createdAt'
  ],
  it_tickets: [
    'ticketId', 'type', 'status', 'priority', 'raised',
    'linkedTrackingTicket', 'description', 'createdAt'
  ],
  unassigned_calls: [
    'author', 'email', 'phoneNumber', 'direction', 'duration', 'type',
    'aircallStatus', 'event', 'callId', 'date', 'notes'
  ],
  dialingSessions: [
    'userDisplayName', 'userId', 'status', 'leadsVisitedCount', 'totalLeadsCount',
    'duration', 'startTime', 'endTime'
  ],
  daily_call_audits: [
    'dateString', 'dateFormatted', 'callsCount', 'generatedAt', 'pdfFileName', 'docxFileName'
  ],
  daily_sales_snapshots: [
    'date', 'leadsCreated', 'totalActivities', 'totalAppointments', 'updatedAt'
  ],
  enrichment_jobs: [
    'status', 'requestorName', 'requestorEmail', 'isInbound', 'totalLeads',
    'processedCount', 'successCount', 'failureCount', 'createdAt', 'completedAt'
  ],
  lead_export_batches: [
    'batchId', 'exportedToCompany', 'exportedBy', 'leadCount', 'exportedAt', 'notes'
  ],
  notes: [
    'author', 'content', 'date', 'syncedWithNetSuite', 'leadId', 'companyName', 'franchisee'
  ],
  emails: [
    'subject', 'sender', 'recipient', 'status', 'sentAt', 'leadId', 'companyName', 'franchisee'
  ],
  transcripts: [
    'author', 'phoneNumber', 'callId', 'date', 'content', 'leadId', 'companyName'
  ],
  accounts_enquiries: [
    'companyName', 'franchisee', 'contactName', 'contactEmail', 'enquiryType', 'channel',
    'invoiceNumber', 'summary', 'monthlySpend', 'isHighValue500Plus',
    'currentFuelSurchargeRate', 'offeredFuelSurchargeRate', 'discountPercentagePoints',
    'status', 'owner', 'isStraightToSarah', 'offerDecision', 'accountManager', 'createdAt', 'updatedAt'
  ],
  customer_credit_memos: [
    'creditMemoNumber', 'creditDate', 'creditMonth', 'invoiceDocumentNumber', 'companyName',
    'franchiseeId', 'franchiseeName', 'amountExGst', 'gstAmount', 'amountIncGst',
    'creditType', 'fuelSurchargePercent', 'source', 'memo', 'createdAt'
  ],
  customer_payments: [
    'paymentNumber', 'paymentDate', 'paymentMonth', 'paymentMethod', 'amountPaid',
    'companyName', 'customerName', 'franchiseeName', 'franchiseeId', 'invoiceNumber',
    'invoiceDocumentNumber', 'status', 'createdAt'
  ],
  franchisee_bills: [
    'billNumber', 'billDocumentNumber', 'linkedInvoiceDocumentId', 'customerName',
    'franchiseeId', 'franchiseeName', 'billingMonth', 'billDate', 'dueDate',
    'customerInvoiceSubtotalExGst', 'customerInvoiceTotalIncGst',
    'billSubtotalExGst', 'billTotalIncGst', 'franchisorRetainedExGst',
    'commissionRatePercent', 'status', 'customerInvoiceStatus', 'amountPaidExGst'
  ],
  franchisee_bill_credits: [
    'creditNumber', 'creditDate', 'creditMonth', 'franchiseeId', 'franchiseeName',
    'customerName', 'companyName', 'linkedCreditMemoNumber', 'amountExGst', 'amountIncGst', 'status', 'createdAt'
  ],
  franchisee_commission_summaries: [
    'franchiseeId', 'franchiseeName', 'billingMonth', 'totalInvoicedExGst',
    'totalCommissionExGst', 'totalRetainedExGst', 'billCount', 'status', 'updatedAt'
  ],
  franchisee_invoicing_completions: [
    'franchiseeId', 'franchiseeName', 'billingMonth', 'status', 'completedAt',
    'completedByName', 'invoiceCount', 'totalAmount', 'updatedAt'
  ],
  invoice_rate_changes: [
    'companyName', 'companyId', 'invoiceNumber', 'serviceName', 'oldRate', 'newRate',
    'changedBy', 'changedAt', 'reason'
  ],
  surcharges_and_fees: [
    'name', 'type', 'rate', 'percent', 'effectiveFrom', 'effectiveTo', 'isActive', 'updatedAt'
  ],
  debt_notes: [
    'companyName', 'leadId', 'author', 'note', 'content', 'outcome', 'followUpDate', 'createdAt', 'franchisee'
  ],
  debt_allocation_logs: [
    'companyName', 'assignedTo', 'previousAssignee', 'allocatedBy', 'reason', 'createdAt'
  ],
  surveys: [
    'title', 'type', 'recipientType', 'status', 'createdByName', 'createdAt', 'updatedAt'
  ],
  survey_responses: [
    'surveyId', 'surveyTitle', 'recipientType', 'companyName', 'franchiseeName',
    'score', 'npsCategory', 'feedback', 'submittedAt'
  ],
  exportRequests: [
    'requestedByName', 'requestedByEmail', 'exportType', 'module', 'status',
    'recordCount', 'reviewedByName', 'requestedAt', 'reviewedAt'
  ],
  company_identity_change_requests: [
    'companyName', 'requestedName', 'abn', 'status', 'requestedByName', 'reviewedByName', 'createdAt'
  ],
  run_schedules: [
    'franchiseeId', 'franchiseeName', 'runName', 'driverName', 'dayOfWeek', 'status', 'updatedAt'
  ],
  training_sessions: [
    'title', 'trainerName', 'attendeeName', 'franchiseeName', 'status', 'scheduledDate', 'completedAt'
  ],
  invoice_templates: [
    'companyName', 'leadId', 'franchisee', 'invoicingCycle', 'includeFuelSurcharge',
    'fuelSurchargePercent', 'isActive', 'updatedAt', 'createdAt'
  ],
  localMileJobs: [
    'jobId', 'companyName', 'leadId', 'franchisee', 'status', 'pickupSuburb',
    'deliverySuburb', 'createdAt', 'scheduledDate'
  ],
  shipMateJobs: [
    'jobId', 'companyName', 'leadId', 'franchisee', 'status', 'carrier',
    'serviceName', 'trackingNumber', 'createdAt', 'scheduledDate'
  ],
  staffNotes: [
    'author', 'content', 'timestamp', 'ticketId', 'companyName'
  ],
  scorecards: [
    'score', 'totalScore', 'evaluator', 'agentName', 'callId', 'companyName', 'leadId', 'createdAt'
  ],
  addresses: [
    'street', 'city', 'state', 'zip', 'country', 'addressType', 'companyName', 'leadId'
  ],
  address_book: [
    'name', 'companyName', 'street', 'city', 'state', 'zip', 'phone', 'email', 'leadId'
  ],
  journey_states: [
    'journeyId', 'journeyName', 'leadId', 'companyName', 'status', 'currentStep', 'updatedAt', 'createdAt'
  ],
  creditMemos: [
    'creditMemoNumber', 'creditDate', 'amountExGst', 'amountIncGst', 'companyName', 'franchisee', 'invoiceNumber', 'createdAt'
  ]
} as const;

export const FilterOpSchema = z.enum([
  '==', '!=', '>', '>=', '<', '<=', 'in', 'array-contains'
]);

export const FilterSchema = z.object({
  field: z.string(),
  op: FilterOpSchema,
  value: z.any()
});

export const AskToolNameSchema = z.enum([
  'next_best_action',
  'generate_email_draft',
  'talking_points',
  'company_insights',
  'deep_lead_research',
]);
export type AskToolName = z.infer<typeof AskToolNameSchema>;

export const AskActionTypeSchema = z.enum([
  'add_debt_note',
  'add_cs_request_note',
  'add_record_note',
  'create_task',
]);
export type AskActionType = z.infer<typeof AskActionTypeSchema>;

export const AskToolRequestSchema = z.object({
  toolName: AskToolNameSchema,
  targetName: z.string().optional(),
  targetId: z.string().optional(),
  targetCollection: z.enum(['leads', 'companies']).optional(),
  websiteUrl: z.string().optional(),
  customInstruction: z.string().optional(),
});

export const AskActionRequestSchema = z.object({
  actionType: AskActionTypeSchema,
  targetCollection: z.enum(['companies', 'leads', 'cs_requests']).optional(),
  targetId: z.string().optional(),
  targetName: z.string().optional(),
  note: z.string().optional(),
  outcome: z.string().optional(),
  promiseToPayDate: z.string().optional(),
  nextCallbackDate: z.string().optional(),
  promisedAmount: z.number().optional(),
  taskTitle: z.string().optional(),
  dueDate: z.string().optional(),
});

export interface AskPageContext {
  pathname: string;
  section?: 'lead' | 'company' | 'debt_management' | 'cs_request' | 'lpo_lead' | 'ticket' | 'general';
  entityType?: 'leads' | 'companies' | 'cs_requests' | 'lpo_leads' | 'tickets';
  entityId?: string;
  companyId?: string;
  leadId?: string;
  requestId?: string;
  recordTitle?: string;
}

export interface AskToolResult {
  toolName: AskToolName;
  targetName?: string;
  targetId?: string;
  targetCollection?: 'leads' | 'companies';
  data: Record<string, any>;
}

export interface AskPendingAction {
  actionType: AskActionType;
  targetCollection: 'companies' | 'leads' | 'cs_requests';
  targetId: string;
  targetName: string;
  note?: string;
  outcome?: string;
  promiseToPayDate?: string;
  nextCallbackDate?: string;
  promisedAmount?: number;
  taskTitle?: string;
  dueDate?: string;
  contextHint?: string;
}

export const QuerySpecSchema = z.object({
  intent: z.enum(['list', 'count', 'aggregate', 'tool', 'action']),
  collection: z.enum(ALLOWED_COLLECTIONS),
  filters: z.array(FilterSchema),
  sort: z.object({
    field: z.string(),
    direction: z.enum(['asc', 'desc'])
  }).optional(),
  limit: z.number().default(25),
  dateRange: z.object({
    field: z.string(),
    from: z.string().optional(), // ISO string or relative like "this_week", "last_30_days"
    to: z.string().optional()
  }).optional(),
  groupBy: z.string().optional(),
  aggregateOp: z.enum(['count', 'sum', 'avg', 'am_stage_breakdown', 'multisite_child_invoices']).optional(),
  aggregateField: z.string().optional(),
  chartType: z.enum(['bar', 'pie', 'line', 'table', 'none']).optional(),
  toolRequest: AskToolRequestSchema.optional(),
  actionRequest: AskActionRequestSchema.optional(),
  humanSummary: z.string(),
  insights: z.string().optional(),
  suggestedFollowUps: z.array(z.string()).optional()
});

export type QuerySpec = z.infer<typeof QuerySpecSchema>;

export const COLLECTION_LABELS: Record<string, string> = {
  leads: 'Leads & Pipeline Prospects',
  companies: 'Signed Customer Companies',
  lpo_leads: 'LPO+ Licensee Leads',
  cs_requests: 'CS Service Changes & Cancellations',
  cancellations: 'Cancellation & Retention Logs',
  onboardingRequests: 'Customer Onboarding Queue',
  invoices: 'Customer Billing Invoices',
  services: 'MailPlus Services Catalog',
  products: 'Shipping & Parcel Products Catalog',
  tickets: 'Customer Service Tracking Tickets',
  packages: 'Parcel & Barcode Scan Tracking',
  appointments: 'Sales & AM Appointments',
  activity: 'Call, Email & Meeting Activity Logs',
  tasks: 'CRM Follow-Up Tasks',
  visitnotes: 'Field Sales Visit Notes',
  visits: 'Field Check-Ins & Visits',
  contacts: 'Customer & Lead Contacts',
  scfs: 'Service Confirmation Forms (SCFs)',
  marketing_campaigns: 'Marketing Campaigns',
  campaign_deliveries: 'Campaign Email/SMS Deliveries',
  buckethistory: 'Pipeline Bucket History',
  leadhistory: 'Lead Transition History',
  franchisees: 'Franchisee Territories',
  partner_locations: 'Partner & LPO Locations',
  operators: 'Franchisee Drivers & Operators',
  franchise_prospects: 'Franchise Buyer Enquiries',
  franchisee_presales: 'Franchise Territory Presales',
  users: 'CRM Staff & User Profiles',
  app_tickets: 'Internal App Tickets',
  operations_tickets: 'Operations Depot Tickets',
  it_tickets: 'IT Support Tickets',
  unassigned_calls: 'Unassigned Aircall Logs',
  dialingSessions: 'Outbound Dialing Sessions',
  daily_call_audits: 'Daily Call Audits',
  daily_sales_snapshots: 'Daily Sales Snapshots',
  enrichment_jobs: 'AI Lead Enrichment Jobs',
  lead_export_batches: 'Lead Export Batches',
  routes: 'Field Sales Routes',
  daily_area_logs: 'Daily Field Area Logs',
  field_sales_schedules: 'Field Sales Schedules',
  notes: 'Account Notes',
  emails: 'Sent & Logged Emails',
  transcripts: 'Call Transcripts',
  accounts_enquiries: 'Accounts & Fuel Surcharge Enquiries',
  customer_credit_memos: 'Customer Credit Memos',
  customer_payments: 'Customer Invoice Payments',
  franchisee_bills: 'Franchisee Payout Bills',
  franchisee_bill_credits: 'Franchisee Bill Credits',
  franchisee_commission_summaries: 'Franchisee Commission Summaries',
  franchisee_invoicing_completions: 'Franchisee Invoicing Completions',
  invoice_rate_changes: 'Invoice Rate Change Logs',
  surcharges_and_fees: 'Surcharges & Fees Schedule',
  debt_notes: 'Debt Collection Notes',
  debt_allocation_logs: 'Debt Allocation Logs',
  surveys: 'Customer & Franchisee Surveys',
  survey_responses: 'Survey & NPS Responses',
  exportRequests: 'Data Export Approval Requests',
  company_identity_change_requests: 'Company Identity Change Requests',
  run_schedules: 'Courier Run Schedules',
  training_sessions: 'Training Sessions',
  invoice_templates: 'Recurring Invoice Templates',
  localMileJobs: 'LocalMile Job Bookings',
  shipMateJobs: 'ShipMate Job Bookings',
  staffNotes: 'Ticket Internal Staff Notes',
  scorecards: 'Call & Sales Scorecards',
  addresses: 'Customer & Lead Addresses',
  address_book: 'Customer Address Book',
  journey_states: 'Automation Journey States',
  creditMemos: 'Account Credit Memos'
};

export const KNOWN_FIELD_ENUMS: Record<string, string[]> = {
  customerStatus: [
    'New', 'Hot Lead', 'Priority Lead', 'Priority Field Lead', 'Contacted',
    'In Progress', 'Connected', 'High Touch', 'Trialing ShipMate', 'Trialing LocalMile',
    'LocalMile Pending', 'LocalMile Opportunity', 'Free Trial', 'Reschedule',
    'Qualified', 'Pre Qualified', 'Appointment Booked', 'Quote Sent', 'Quote Accepted',
    'Won', 'Lost', 'Lost Customer', 'LPO Review', 'LPO Opportunity', 'Unqualified',
    'Prospect Opportunity', 'Customer Opportunity', 'Email Brush Off', 'In Qualification',
    'Out of Territory', 'Future Follow-up', 'No Answer'
  ],
  status: [
    'New', 'Hot Lead', 'In Progress', 'Pending', 'Completed', 'Won', 'Lost',
    'Saved', 'Cancelled', 'Quote Sent', 'Accepted', 'Signed'
  ],
  bucket: [
    'outbound', 'field_sales', 'inbound', 'account_manager', 'customer_success',
    'nurture', 'marketing', 'lpo_plus', 'lpo_network', 'in_review', 'multisite',
    'secure_cash', 'neopost'
  ],
  accountType: ['BAU', 'J2', 'Corporate / Multisite', 'Secure Cash', 'NeoPost'],
  state: ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'],
  invoiceStatus: ['Paid In Full', 'Open', 'Pending', 'Overdue'],
  requestType: ['change_of_service', 'cancellation'],
};

export interface AskSearchDiagnostic {
  searchedCollection: string;
  searchedCollectionLabel: string;
  appliedFiltersSummary: string[];
  zeroResultReasons: string[];
  alternativeQueries: {
    label: string;
    query: string;
  }[];
}

export interface VocabularyTrainingRule {
  phrase: string;
  meaning: string;
  targetCollection?: string;
  scope?: 'personal' | 'global';
  createdByName?: string;
  createdAt?: string;
}

export interface CorrectionTrainingRule {
  id: string;
  question: string;
  correction: string;
  targetCollection?: string;
  scope?: 'personal' | 'global';
  createdByName?: string;
  createdAt: string;
}

export interface UserAiTrainingConfig {
  userId?: string;
  customInstructions?: string;
  defaultChartType?: 'bar' | 'pie' | 'table';
  bookmarkedQueries?: {
    id: string;
    label: string;
    queryText: string;
    icon?: string;
    createdAt?: string;
  }[];
  customVocabulary?: VocabularyTrainingRule[];
  corrections?: CorrectionTrainingRule[];
  globalVocabulary?: VocabularyTrainingRule[];
  globalCorrections?: CorrectionTrainingRule[];
  canManageGlobalTraining?: boolean;
}

export interface AskChatMessage {
  id: string;
  sender: 'user' | 'bot';
  timestamp: string;
  text?: string;
  result?: {
    spec: QuerySpec;
    rows?: any[];
    columns?: string[];
    value?: any;
    chartType?: 'bar' | 'pie' | 'line' | 'table' | 'none';
    humanSummary: string;
    insights?: string;
    toolResult?: AskToolResult;
    pendingAction?: AskPendingAction;
    invoiceSummary?: {
      title: string;
      subtitle: string;
      serviceTotal: number;
      fuelTotal: number;
      avgFuelRatePercent: number | null;
      grandTotal: number;
      uniqueServices?: string[];
      anomalies?: string[];
      periodComparison?: {
        currentLabel: string;
        previousLabel: string;
        currentTotal: number;
        previousTotal: number;
        deltaPercent: number | null;
      };
      locations?: Array<{
        name: string;
        invoiceCount: number;
        servicesSummary?: string;
        serviceTotal: number;
        fuelTotal: number;
        avgFuelRatePercent: number | null;
        invoiceTotal: number;
        prevInvoiceTotal?: number | null;
        periodChangePercent?: number | null;
        anomalies?: string[];
      }>;
    };
    suggestedFollowUps?: string[];
    searchDiagnostic?: AskSearchDiagnostic;
    comparison?: {
      currentLabel: string;
      previousLabel: string;
      currentValue: number;
      previousValue: number;
      deltaPercentage: number;
      isPositive: boolean;
    };
  };
  error?: string;
  suggestions?: string[];
  searchDiagnostic?: AskSearchDiagnostic;
}

export interface AskChatSession {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessageSnippet?: string;
  messages: AskChatMessage[];
}

/**
 * Validates the spec against the allow-listed fields in code.
 */
export function validateQuerySpec(spec: QuerySpec): boolean {
  if (spec.intent === 'tool') {
    return Boolean(spec.toolRequest?.toolName);
  }
  if (spec.intent === 'action') {
    return Boolean(spec.actionRequest?.actionType);
  }

  const allowedFields = COLLECTION_FIELDS[spec.collection] as readonly string[];
  if (!allowedFields) return false;

  // Clamp limit
  if (spec.limit && (spec.limit < 1 || spec.limit > 1000)) {
    spec.limit = Math.min(Math.max(spec.limit, 1), 1000);
  }

  // Validate filters
  for (const filter of spec.filters) {
    if (!allowedFields.includes(filter.field)) {
      console.warn(`Field "${filter.field}" is not allowed in collection "${spec.collection}"`);
      return false;
    }
  }

  // Validate sort
  if (spec.sort && !allowedFields.includes(spec.sort.field)) {
    console.warn(`Sort field "${spec.sort.field}" is not allowed in collection "${spec.collection}"`);
    return false;
  }

  // Validate dateRange field
  if (spec.dateRange && !allowedFields.includes(spec.dateRange.field)) {
    console.warn(`dateRange field "${spec.dateRange.field}" is not allowed in collection "${spec.collection}"`);
    return false;
  }

  // Validate groupBy field
  if (spec.groupBy && !allowedFields.includes(spec.groupBy)) {
    console.warn(`groupBy field "${spec.groupBy}" is not allowed in collection "${spec.collection}"`);
    return false;
  }

  // Validate aggregateField if provided
  if (spec.aggregateField && !allowedFields.includes(spec.aggregateField)) {
    console.warn(`aggregateField "${spec.aggregateField}" is not allowed in collection "${spec.collection}"`);
    return false;
  }

  return true;
}

/**
 * Verifies if the query is safe by checking if it has a temporal, scoping, or indexed filter
 * or is a bounded count/aggregate query for the 'leads' collection.
 */
export function isQuerySpecSafe(spec: QuerySpec): boolean {
  if (spec.intent === 'tool' || spec.intent === 'action') return true;
  if (spec.collection !== 'leads') return true;

  // Count and aggregate queries are bounded in route.ts
  if (spec.intent === 'count' || spec.intent === 'aggregate') return true;

  // Safe if dateRange is defined
  if (spec.dateRange) return true;

  // Safe if any filter is present on leads (since list queries are also capped by limit <= 1000)
  if (spec.filters && spec.filters.length > 0) return true;

  // Even an unfiltered list query with a small limit (<= 100) is safe
  if (spec.limit && spec.limit <= 100) return true;

  return false;
}

/**
 * Resolves date boundaries in Australia/Sydney timezone for filtering.
 * Supports both relative range keywords AND explicit ISO dates.
 */
export function getSydneyDateBoundaries(
  fromInput?: string,
  toInput?: string
): { from?: string; to?: string } {
  const getSydneyNow = () => {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Australia/Sydney',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric'
    });
    return new Date(formatter.format(new Date()));
  };

  const now = getSydneyNow();
  const startOfDay = (d: Date) => {
    const copy = new Date(d);
    copy.setHours(0, 0, 0, 0);
    return copy;
  };
  const endOfDay = (d: Date) => {
    const copy = new Date(d);
    copy.setHours(23, 59, 59, 999);
    return copy;
  };

  const normalized = (fromInput || '').trim().toLowerCase().replace(/\s+/g, '_');

  switch (normalized) {
    case 'today': {
      return {
        from: startOfDay(now).toISOString(),
        to: endOfDay(now).toISOString()
      };
    }
    case 'yesterday': {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      return {
        from: startOfDay(yesterday).toISOString(),
        to: endOfDay(yesterday).toISOString()
      };
    }
    case 'this_week': {
      const copy = new Date(now);
      const day = copy.getDay();
      const diff = copy.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(copy.setDate(diff));
      const sunday = new Date(monday);
      sunday.setDate(sunday.getDate() + 6);
      return {
        from: startOfDay(monday).toISOString(),
        to: endOfDay(sunday).toISOString()
      };
    }
    case 'last_week': {
      const copy = new Date(now);
      const day = copy.getDay();
      const diff = copy.getDate() - day + (day === 0 ? -6 : 1) - 7;
      const monday = new Date(copy.setDate(diff));
      const sunday = new Date(monday);
      sunday.setDate(sunday.getDate() + 6);
      return {
        from: startOfDay(monday).toISOString(),
        to: endOfDay(sunday).toISOString()
      };
    }
    case 'last_7_days':
    case 'past_7_days': {
      const start = new Date(now);
      start.setDate(start.getDate() - 7);
      return {
        from: startOfDay(start).toISOString(),
        to: endOfDay(now).toISOString()
      };
    }
    case 'last_14_days':
    case 'past_14_days': {
      const start = new Date(now);
      start.setDate(start.getDate() - 14);
      return {
        from: startOfDay(start).toISOString(),
        to: endOfDay(now).toISOString()
      };
    }
    case 'last_30_days':
    case 'past_30_days': {
      const start = new Date(now);
      start.setDate(start.getDate() - 30);
      return {
        from: startOfDay(start).toISOString(),
        to: endOfDay(now).toISOString()
      };
    }
    case 'last_90_days':
    case 'past_90_days': {
      const start = new Date(now);
      start.setDate(start.getDate() - 90);
      return {
        from: startOfDay(start).toISOString(),
        to: endOfDay(now).toISOString()
      };
    }
    case 'this_month': {
      const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      return {
        from: startOfDay(firstDay).toISOString(),
        to: endOfDay(lastDay).toISOString()
      };
    }
    case 'last_month': {
      const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastDay = new Date(now.getFullYear(), now.getMonth(), 0);
      return {
        from: startOfDay(firstDay).toISOString(),
        to: endOfDay(lastDay).toISOString()
      };
    }
    case 'this_quarter': {
      const quarterMonth = Math.floor(now.getMonth() / 3) * 3;
      const firstDay = new Date(now.getFullYear(), quarterMonth, 1);
      const lastDay = new Date(now.getFullYear(), quarterMonth + 3, 0);
      return {
        from: startOfDay(firstDay).toISOString(),
        to: endOfDay(lastDay).toISOString()
      };
    }
    case 'last_quarter':
    case 'past_quarter': {
      const quarterMonth = Math.floor(now.getMonth() / 3) * 3 - 3;
      const firstDay = new Date(now.getFullYear(), quarterMonth, 1);
      const lastDay = new Date(now.getFullYear(), quarterMonth + 3, 0);
      return {
        from: startOfDay(firstDay).toISOString(),
        to: endOfDay(lastDay).toISOString()
      };
    }
    case 'this_year': {
      const firstDay = new Date(now.getFullYear(), 0, 1);
      const lastDay = new Date(now.getFullYear(), 11, 31);
      return {
        from: startOfDay(firstDay).toISOString(),
        to: endOfDay(lastDay).toISOString()
      };
    }
    case 'last_year': {
      const firstDay = new Date(now.getFullYear() - 1, 0, 1);
      const lastDay = new Date(now.getFullYear() - 1, 11, 31);
      return {
        from: startOfDay(firstDay).toISOString(),
        to: endOfDay(lastDay).toISOString()
      };
    }
    default: {
      const dynamicMatch = normalized.match(/^(?:last|past)_(\d+)_(days?|weeks?|months?|years?)$/);
      if (dynamicMatch) {
        const amount = parseInt(dynamicMatch[1], 10);
        const unit = dynamicMatch[2];
        const start = new Date(now);
        if (unit.startsWith('day')) {
          start.setDate(start.getDate() - amount);
        } else if (unit.startsWith('week')) {
          start.setDate(start.getDate() - amount * 7);
        } else if (unit.startsWith('month')) {
          start.setMonth(start.getMonth() - amount);
        } else if (unit.startsWith('year')) {
          start.setFullYear(start.getFullYear() - amount);
        }
        return {
          from: startOfDay(start).toISOString(),
          to: endOfDay(now).toISOString()
        };
      }

      // Named month support: e.g. "november", "nov", "november_2026", "nov_2026"
      const MONTH_INDEX: Record<string, number> = {
        jan: 0, january: 0,
        feb: 1, february: 1,
        mar: 2, march: 2,
        apr: 3, april: 3,
        may: 4,
        jun: 5, june: 5,
        jul: 6, july: 6,
        aug: 7, august: 7,
        sep: 8, sept: 8, september: 8,
        oct: 9, october: 9,
        nov: 10, november: 10,
        dec: 11, december: 11
      };
      const monthMatch = normalized.match(/^([a-z]+?)(?:_(\d{4}))?$/);
      if (monthMatch && monthMatch[1] in MONTH_INDEX) {
        const monthIdx = MONTH_INDEX[monthMatch[1]];
        let targetYear = monthMatch[2] ? parseInt(monthMatch[2], 10) : now.getFullYear();
        if (!monthMatch[2] && monthIdx > now.getMonth()) {
          targetYear -= 1;
        }
        const firstDay = new Date(targetYear, monthIdx, 1);
        const lastDay = new Date(targetYear, monthIdx + 1, 0);
        return {
          from: startOfDay(firstDay).toISOString(),
          to: endOfDay(lastDay).toISOString()
        };
      }

      const result: { from?: string; to?: string } = {};
      if (fromInput) {
        const parsedFrom = new Date(fromInput);
        if (!isNaN(parsedFrom.getTime())) {
          result.from = startOfDay(parsedFrom).toISOString();
        }
      }
      if (toInput) {
        const parsedTo = new Date(toInput);
        if (!isNaN(parsedTo.getTime())) {
          result.to = endOfDay(parsedTo).toISOString();
        }
      }
      return result;
    }
  }
}

/**
 * Generates a structured search diagnostic when a query returns 0 records or fails to match,
 * explaining what the AI searched, why 0 records matched, and 1-click alternative queries.
 */
export function buildSearchDiagnostic(
  question: string,
  spec?: Partial<QuerySpec> | null
): AskSearchDiagnostic {
  const col = spec?.collection || 'leads';
  const colLabel = COLLECTION_LABELS[col] || col;
  const filters = Array.isArray(spec?.filters) ? spec!.filters : [];

  const appliedFiltersSummary: string[] = filters.map((f) => {
    const valStr = Array.isArray(f.value) ? f.value.join(' | ') : `"${String(f.value)}"`;
    return `${f.field} ${f.op} ${valStr}`;
  });

  if (spec?.dateRange?.field) {
    const rangeLabel = [spec.dateRange.from, spec.dateRange.to].filter(Boolean).join(' to ');
    appliedFiltersSummary.push(`${spec.dateRange.field} in [${rangeLabel || 'selected range'}]`);
  }

  const zeroResultReasons: string[] = [];
  const alternativeQueries: { label: string; query: string }[] = [];
  const qLower = question.toLowerCase();

  // 1. Check for status / customerStatus enum mismatches
  for (const f of filters) {
    if ((f.field === 'customerStatus' || f.field === 'status') && typeof f.value === 'string') {
      const valLower = f.value.toLowerCase().trim();
      if (valLower === 'active' || valLower === 'signed' || valLower === 'customer') {
        zeroResultReasons.push(
          `Filtered by ${f.field} == "${f.value}", whereas signed/active customer records typically use customerStatus == "Won" or live in Signed Customer Companies (companies).`
        );
        alternativeQueries.push({
          label: 'Search Signed Companies (Won)',
          query: 'Show companies where customerStatus is Won',
        });
      } else if (valLower === 'trial' || valLower === 'in trial' || valLower === 'trialing') {
        zeroResultReasons.push(
          `Filtered by ${f.field} == "${f.value}", whereas trial statuses are stored as "Trialing LocalMile", "Trialing ShipMate", or "Free Trial".`
        );
        alternativeQueries.push({
          label: 'Search all Trial statuses',
          query: 'Show leads where customerStatus is Trialing LocalMile, Trialing ShipMate, or Free Trial',
        });
      } else if (
        col === 'leads' &&
        !KNOWN_FIELD_ENUMS.customerStatus.some((s) => s.toLowerCase() === valLower)
      ) {
        zeroResultReasons.push(
          `"${f.value}" is not one of the standard lead status values (e.g. "Hot Lead", "Quote Sent", "Won", "In Progress").`
        );
      }
    }
  }

  // 2. Check cross-collection ambiguity (leads vs companies vs lpo_leads)
  if (col === 'leads') {
    if (qLower.includes('customer') || qLower.includes('signed') || qLower.includes('account')) {
      zeroResultReasons.push(
        `Searched in "${colLabel}" (leads), but signed customer accounts are also stored in "Signed Customer Companies" (companies).`
      );
      alternativeQueries.push({
        label: 'Check Signed Companies instead',
        query: question.replace(/\bleads?\b/gi, 'companies') + ' in companies',
      });
    }
    if (qLower.includes('lpo') || qLower.includes('post office') || qLower.includes('licensee')) {
      zeroResultReasons.push(
        `Searched in "${colLabel}" (leads), but Australia Post LPO+ records live in "LPO+ Licensee Leads" (lpo_leads).`
      );
      alternativeQueries.push({
        label: 'Search LPO+ Leads (lpo_leads)',
        query: 'Show lpo_leads by status',
      });
    }
  } else if (col === 'companies') {
    zeroResultReasons.push(
      `Searched in "Signed Customer Companies" (companies). If this is an unsigned prospect or pipeline opportunity, it may be in "Leads & Pipeline Prospects" (leads).`
    );
    alternativeQueries.push({
      label: 'Search in Leads pipeline instead',
      query: question.replace(/\bcompanies\b|\bcustomers?\b/gi, 'leads'),
    });
  }

  // 3. Check restrictive dateRange filter
  if (spec?.dateRange?.from) {
    zeroResultReasons.push(
      `Restricted to date range "${spec.dateRange.from.replace(/_/g, ' ')}" on field "${spec.dateRange.field}". Matching records may exist outside this time window.`
    );
    const strippedDateQ = question
      .replace(/\b(today|yesterday|this week|last week|this month|last month|this quarter|this year)\b/gi, '')
      .trim();
    if (strippedDateQ && strippedDateQ.length > 4) {
      alternativeQueries.push({
        label: 'Broaden search (all time)',
        query: `${strippedDateQ} from last 90 days`,
      });
    }
  }

  // 4. Default explanation if no specific mismatch was triggered
  if (zeroResultReasons.length === 0) {
    if (appliedFiltersSummary.length > 0) {
      zeroResultReasons.push(
        `No records in "${colLabel}" (${col}) matched all ${appliedFiltersSummary.length} applied filter(s): ${appliedFiltersSummary.join(', ')}.`
      );
    } else {
      zeroResultReasons.push(
        `No matching records were found in "${colLabel}" (${col}) for your phrasing.`
      );
    }
  }

  if (alternativeQueries.length === 0) {
    alternativeQueries.push(
      { label: `Count ${col} by status`, query: `Count ${col} by status` },
      { label: `Show recent ${col}`, query: `Show latest 25 ${col}` }
    );
  }

  return {
    searchedCollection: col,
    searchedCollectionLabel: colLabel,
    appliedFiltersSummary,
    zeroResultReasons,
    alternativeQueries: alternativeQueries.slice(0, 3),
  };
}

