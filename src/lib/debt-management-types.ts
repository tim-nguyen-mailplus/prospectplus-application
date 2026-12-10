export type DebtStatus =
  | 'Pending Call'
  | 'Callback Scheduled'
  | 'Promise to Pay'
  | 'Disputed'
  | 'Escalated to CS'
  | 'Resolved';

export type DebtAgingBucket = '1-15' | '16-30' | '31-60' | '60+';

export type DebtCallOutcome =
  | 'Spoke - Payment Promised'
  | 'Spoke - Payment Disputed'
  | 'Spoke - Customer Hardship'
  | 'Left Voicemail'
  | 'Sent Email / SMS'
  | 'No Answer'
  | 'Contact Left / Wrong Number'
  | 'Escalated to CS'
  | 'Fee Concession Applied'
  | 'General Note';

export type DebtContactMethod = 'call' | 'email' | 'note' | 'other';

export interface DebtContactActor {
  uid?: string;
  name: string;
  email?: string;
}

export interface DebtAssignedUser {
  uid: string;
  name: string;
  email: string;
  assignedAt?: string;
  assignedBy?: string;
}

export type CollectorAvailabilityStatus = 'active' | 'on_leave' | 'offboarded';

export type DebtDistributionStrategy =
  | 'even_count'
  | 'weighted_balance'
  | 'weighted_invoices';

export interface DebtCoverMetadata {
  coveredForUid: string;
  coveredForName: string;
  reason?: string;
  coveredAt: string;
  coveredBy?: string;
}

export interface DebtCollectorTargetConfig {
  uid: string;
  name: string;
  email: string;
  status: CollectorAvailabilityStatus;
  targetSharePct: number;
  maxAccounts?: number | null;
  maxBalance?: number | null;
  updatedAt?: string;
  updatedBy?: string;
}

export interface DebtAllocationLogEntry {
  id: string;
  action:
    | 'bulk_move'
    | 'bulk_distribute'
    | 'transfer_portfolio'
    | 'restore_cover'
    | 'save_targets';
  reason: string;
  actorUid: string;
  actorName: string;
  fromUid?: string | null;
  fromName?: string | null;
  toUid?: string | null;
  toName?: string | null;
  customersCount: number;
  invoicesCount: number;
  totalBalance: number;
  createdAt: string;
}

export interface DebtPaymentWatcher {
  uid: string;
  name: string;
  email: string;
  taggedAt: string;
}

export interface DebtOpenTicket {
  id: string;
  ticketNumber: string;
  status: string;
  priority?: string;
  enquiryType?: string[] | string;
  issueDescription?: string;
  createdAt?: string;
  updatedAt?: string;
  assignedUser?: string;
  customerCompany?: string;
  customerAccountNumber?: string;
}

export type ContactVerificationStatus = 'verified' | 'needs_update' | 'unverified';

export interface DebtContact {
  id?: string;
  name: string;
  firstName?: string;
  lastName?: string;
  title?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  isPrimary?: boolean;
  isAccountsPayable?: boolean;
  isInactive?: boolean;
  inactiveReason?: string;
  inactiveAt?: string;
  inactiveBy?: string;
  verifiedAt?: string;
}

export interface DebtInvoice {
  id: string;
  invoiceDocumentID: string;
  invoiceDate: string;
  dueDate: string;
  daysOverdue: number;
  invoiceTotal: number;
  subtotalExGst?: number;
  gstTotal?: number;
  status: string;
  invoiceStatus?: string;
  companyId?: string;
  companyName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  includeFuelSurcharge?: boolean;
  fuelSurchargePercent?: number;
  fuelSurchargeAmount?: number;
  includeAdminFee?: boolean;
  adminFeeRows?: Array<{ qty: string | number; rate: string | number }>;
  paymentWatchers?: DebtPaymentWatcher[];
  isTaggedByCurrentUser?: boolean;
  isWithinTerms?: boolean;
}

export interface DebtCallNote {
  id: string;
  companyId: string;
  note: string;
  outcome: DebtCallOutcome;
  nextCallbackDate?: string | null;
  promiseToPayDate?: string | null;
  promisedAmount?: number | null;
  authorUid: string;
  authorName: string;
  authorEmail: string;
  createdAt: string;
}

export interface DebtAccount {
  companyId: string;
  companyName: string;
  companyStatus?: string;
  accountNumber: string;
  phone: string;
  customerPhone?: string;
  email: string;
  contactName: string;
  contacts?: DebtContact[];
  openTicketsCount?: number;
  openTickets?: DebtOpenTicket[];
  abn?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  serviceFuelSurcharge?: string;
  serviceFuelSurchargeValue?: number | string;
  requiresPortalInvoiceSubmission?: boolean;
  invoicePortalUrl?: string;
  accountAdminFee?: string;
  accountAdminFeeNotApplicable?: string;
  assignedTo: DebtAssignedUser | null;
  coveredFor?: DebtCoverMetadata | null;
  debtStatus: DebtStatus;
  nextCallbackDate: string | null;
  promiseToPayDate: string | null;
  promisedAmount: number | null;
  totalOverdueBalance: number;
  overdueInvoicesCount: number;
  oldestDueDate: string;
  maxDaysOverdue: number;
  agingBucket: DebtAgingBucket;
  lastContactedAt: string | null;
  lastContactOutcome: DebtCallOutcome | null;
  lastContactedBy?: DebtContactActor | null;
  lastContactMethod?: DebtContactMethod | null;
  lastNoteSnippet: string | null;
  cancellationRequested: boolean;
  cancellationRequestId?: string;
  mailplusCustomerDeactivated?: boolean;
  mailplusCustomerDeactivatedAt?: string | null;
  mailplusCustomerActivatedAt?: string | null;
  invoiceTerms?: string;
  customerInvoiceTerms?: string;
  outstandingDebtIncGst?: number;
  past12MonthsRevenueIncGst?: number;
  debtorDays?: number | null;
  contactsLastVerifiedAt?: string | null;
  contactsLastVerifiedBy?: { uid: string; name: string; email?: string } | null;
  contactVerificationStatus?: ContactVerificationStatus;
  contactNeedsUpdateReason?: string | null;
  contactFlaggedAt?: string | null;
  contactFlaggedBy?: { uid: string; name: string } | null;
  maapBankAcctNo?: string;
  maapPaymentMatch?: DebtMaapPaymentSummary | null;
  invoices: DebtInvoice[];
  withinTermsInvoices?: DebtInvoice[];
  updatedAt?: string;
}

export interface DebtAgingSummary {
  totalOverdueAmount: number;
  totalOverdueAccounts: number;
  totalOverdueInvoices: number;
  bucket1to15: { count: number; amount: number };
  bucket16to30: { count: number; amount: number };
  bucket31to60: { count: number; amount: number };
  bucket60Plus: { count: number; amount: number };
  callbacksDueToday: number;
  promisesDueToday: number;
  brokenPromises: number;
}

export interface AssignEvenSplitRequest {
  action: 'assign_even_split';
  companyIds?: string[]; // If empty, applies to all unassigned overdue accounts
  teamMembers: Array<{ uid: string; name: string; email: string }>;
  strategy?: DebtDistributionStrategy;
}

export interface AssignSingleRequest {
  action: 'assign_single';
  companyId: string;
  assignedTo: DebtAssignedUser | null;
  coveredFor?: DebtCoverMetadata | null;
}

export interface LogCallNoteRequest {
  action: 'log_call_note';
  companyId: string;
  note: string;
  outcome: DebtCallOutcome;
  contactMethod?: DebtContactMethod;
  nextCallbackDate?: string | null;
  promiseToPayDate?: string | null;
  promisedAmount?: number | null;
}

export interface AdjustPricingRequest {
  action: 'adjust_pricing';
  companyId: string;
  reduceFuelSurcharge?: boolean;
  serviceFuelSurcharge?: 'Yes' | 'No';
  serviceFuelSurchargeValue?: number | string;
  waiveAdminFee?: boolean;
  accountAdminFeeNotApplicable?: 'Yes' | 'No';
  customAuditNote?: string;
}

export interface SendCancellationEscalationRequest {
  action: 'send_cancellation_request';
  companyId: string;
  cancellationReason: string;
  cancellationNotes?: string;
  requestedEffectiveDate?: string;
}

export interface ToggleInvoicePaymentWatchRequest {
  action: 'toggle_invoice_payment_watch';
  companyId: string;
  invoiceId: string;
  invoiceDocumentID?: string;
  watch?: boolean;
}

export interface MarkInvoicePaidRequest {
  action: 'mark_invoice_paid';
  companyId: string;
  invoiceId: string;
  invoiceDocumentID?: string;
  paymentReference?: string;
  paymentDate?: string;
  paymentAmount?: number;
  paymentNotes?: string;
}

export type DebtStatementItemType =
  | 'invoice'
  | 'credit'
  | 'payment'
  | 'adjustment'
  | 'balance_forward';

export interface DebtStatementItem {
  id: string;
  type: DebtStatementItemType;
  reference: string;
  date: string;
  dueDate?: string;
  description?: string;
  daysOverdue?: number;
  taxTotal?: number;
  invoiceTotal?: number;
  subcustomer?: string;
  amount: number; // Positive for invoices/charges, negative for credits/payments
  isCustom?: boolean;
}

export interface SendInvoicesEmailRequest {
  action: 'send_invoices_email';
  companyId: string;
  companyName?: string;
  accountNumber?: string;
  contactName?: string;
  recipientEmails: string[];
  ccEmails?: string[];
  subject?: string;
  customMessage?: string;
  invoices: DebtInvoice[];
  statementItems?: DebtStatementItem[];
  attachments?: Array<{ name: string; url: string }>;
  templateId?: string;
  totalOverdueBalance?: number;
  maapBankAcctNo?: string;
}

export interface SetRtaCustomerStatusRequest {
  action: 'set_rta_customer_status';
  companyId: string;
  rtaAction: 'deactivate' | 'activate';
  nsId?: string;
  reason?: string;
}

export interface UpdateInvoicePortalRequest {
  action: 'update_invoice_portal';
  companyId: string;
  requiresPortalInvoiceSubmission: boolean;
  invoicePortalUrl?: string;
}

export interface ConfirmContactsVerifiedRequest {
  action: 'confirm_contacts_verified';
  companyId: string;
  note?: string;
}

export interface FlagContactNeedsUpdateRequest {
  action: 'flag_contact_needs_update';
  companyId: string;
  contactId?: string;
  contactName?: string;
  reason: string;
}

export interface UpsertDebtContactRequest {
  action: 'upsert_debt_contact';
  companyId: string;
  contact: {
    id?: string;
    firstName: string;
    lastName: string;
    name?: string;
    title?: string;
    email?: string;
    phone?: string;
    mobile?: string;
    isPrimary?: boolean;
    isAccountsPayable?: boolean;
  };
}

export interface AddToMyListRequest {
  action: 'add_to_my_list';
  companyId: string;
}

export type DebtManagementPostRequest =
  | AssignEvenSplitRequest
  | AssignSingleRequest
  | AddToMyListRequest
  | LogCallNoteRequest
  | AdjustPricingRequest
  | UpdateInvoicePortalRequest
  | SendCancellationEscalationRequest
  | ToggleInvoicePaymentWatchRequest
  | MarkInvoicePaidRequest
  | SendInvoicesEmailRequest
  | SetRtaCustomerStatusRequest
  | ConfirmContactsVerifiedRequest
  | FlagContactNeedsUpdateRequest
  | UpsertDebtContactRequest;

/**
 * Formats a financial amount as Australian currency with commas.
 * e.g. 34644.5 -> "$34,644.50"
 */
export function formatCurrency(
  val: number | string | undefined | null,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const num = Number(val);
  if (val === undefined || val === null || isNaN(num)) return '$0.00';
  const minDigits = options?.minimumFractionDigits ?? 2;
  const maxDigits = options?.maximumFractionDigits ?? 2;
  return (
    '$' +
    num.toLocaleString('en-AU', {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    })
  );
}

/**
 * Formats a financial amount rounded to whole dollars with commas.
 * e.g. 34644 -> "$34,644"
 */
export function formatCurrencyRounded(val: number | string | undefined | null): string {
  return formatCurrency(val, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

/**
 * Checks whether an account or any of its overdue invoices is assigned to or watched by a user.
 */
export function isAccountAssignedToUser(
  acc: DebtAccount | null | undefined,
  userUid?: string | null,
  userEmail?: string | null
): boolean {
  if (!acc) return false;
  const cleanEmail = userEmail?.trim().toLowerCase();

  // 1. Direct company / customer assignment
  if (acc.assignedTo) {
    if (userUid && acc.assignedTo.uid === userUid) return true;
    if (cleanEmail && acc.assignedTo.email && acc.assignedTo.email.toLowerCase() === cleanEmail) {
      return true;
    }
  }

  // 2. Invoices tagged or watched by user
  if (acc.invoices && acc.invoices.length > 0) {
    const hasWatchedInvoice = acc.invoices.some((inv) => {
      if (inv.isTaggedByCurrentUser) return true;
      if (inv.paymentWatchers && inv.paymentWatchers.length > 0) {
        return inv.paymentWatchers.some((w) => {
          if (userUid && w.uid === userUid) return true;
          if (cleanEmail && w.email && w.email.toLowerCase() === cleanEmail) return true;
          return false;
        });
      }
      return false;
    });
    if (hasWatchedInvoice) return true;
  }

  return false;
}

/**
 * Resolves the next account assigned to the user from the accounts queue.
 * For users that have customers/invoices assigned to them, clicking "Next Account"
 * takes them directly to the next account assigned to them.
 */
export function resolveNextAssignedAccount(
  accounts: DebtAccount[],
  currentAccount: DebtAccount | null,
  userUid?: string | null,
  userEmail?: string | null
): DebtAccount | null {
  if (!accounts || accounts.length === 0 || !currentAccount) return null;
  const assigned = accounts.filter((a) => isAccountAssignedToUser(a, userUid, userEmail));

  // If user has assigned accounts, navigate through assigned accounts
  if (assigned.length > 0) {
    const currentAssignedIdx = assigned.findIndex((a) => a.companyId === currentAccount.companyId);
    if (currentAssignedIdx >= 0) {
      return currentAssignedIdx < assigned.length - 1 ? assigned[currentAssignedIdx + 1] : null;
    }
    // If currently on an unassigned account, find next assigned account in the main list
    const currentGlobalIdx = accounts.findIndex((a) => a.companyId === currentAccount.companyId);
    if (currentGlobalIdx >= 0) {
      const nextAssigned = accounts.slice(currentGlobalIdx + 1).find((a) => isAccountAssignedToUser(a, userUid, userEmail));
      if (nextAssigned) return nextAssigned;
    }
    return assigned[0].companyId !== currentAccount.companyId ? assigned[0] : null;
  }

  // If user has no assigned accounts, follow standard queue order
  const globalIdx = accounts.findIndex((a) => a.companyId === currentAccount.companyId);
  return globalIdx >= 0 && globalIdx < accounts.length - 1 ? accounts[globalIdx + 1] : null;
}

/**
 * Resolves the previous account assigned to the user from the accounts queue.
 */
export function resolvePrevAssignedAccount(
  accounts: DebtAccount[],
  currentAccount: DebtAccount | null,
  userUid?: string | null,
  userEmail?: string | null
): DebtAccount | null {
  if (!accounts || accounts.length === 0 || !currentAccount) return null;
  const assigned = accounts.filter((a) => isAccountAssignedToUser(a, userUid, userEmail));

  // If user has assigned accounts, navigate backwards through assigned accounts
  if (assigned.length > 0) {
    const currentAssignedIdx = assigned.findIndex((a) => a.companyId === currentAccount.companyId);
    if (currentAssignedIdx > 0) {
      return assigned[currentAssignedIdx - 1];
    }
    if (currentAssignedIdx === 0) {
      return null;
    }
    // If currently on an unassigned account, find previous assigned account in the main list
    const currentGlobalIdx = accounts.findIndex((a) => a.companyId === currentAccount.companyId);
    if (currentGlobalIdx > 0) {
      const prevAssigned = accounts.slice(0, currentGlobalIdx).reverse().find((a) => isAccountAssignedToUser(a, userUid, userEmail));
      if (prevAssigned) return prevAssigned;
    }
    return null;
  }

  // If user has no assigned accounts, follow standard queue order
  const globalIdx = accounts.findIndex((a) => a.companyId === currentAccount.companyId);
  return globalIdx > 0 ? accounts[globalIdx - 1] : null;
}

export type DebtEmailSendMode = 'statement' | 'invoices' | 'both';

export type TimelineHistorySource = 'debt_note' | 'company_note' | 'activity';

export interface LinkedDebtAccountRef {
  companyId: string;
  companyName: string;
  accountNumber?: string;
  role: 'parent' | 'current' | 'subaccount';
}

export interface TimelineHistoryItem {
  id: string;
  source: TimelineHistorySource;
  authorName: string;
  createdAt: string;
  content: string;
  companyId?: string;
  companyName?: string;
  accountRole?: 'parent' | 'current' | 'subaccount';
  title?: string;
  outcome?: string;
  activityType?: string;
  direction?: string;
  duration?: string;
  contactMethod?: string;
  promiseToPayDate?: string | null;
  promisedAmount?: number | null;
  nextCallbackDate?: string | null;
}

export interface CompanyInvoicingRules {
  accountAdminFeeNotApplicable: string;
  customerInvoiceTerms: string;
  invoiceTerms: string;
  serviceFuelSurcharge: string;
  serviceFuelSurchargeValue: string | number | null;
  maapBankAcctNo: string;
  customerPO: string;
  requiresPortalInvoiceSubmission: boolean;
  invoicePortalUrl: string;
  rtaDisplayName?: string;
  updateInvoiceDate?: boolean;
  invoiceMethod?: string;
  invoiceConsolidationMethod?: string;
  invoiceByEmail?: boolean;
  excludeFromBatchPrinting?: boolean;
  excludeFromDebtorCampaign?: boolean;
  consolidatedInvoices?: boolean;
  nationalAccounts?: boolean;
  useHosName?: boolean;
}

export interface PaidInvoiceHistoryItem {
  id: string;
  invoiceDocumentID: string;
  invoiceDate: string;
  dueDate: string;
  paidDate: string;
  invoiceTotal: number;
  daysToPay: number | null;
  daysFromDue: number | null;
  status: string;
}

export interface DebtPaymentRecord {
  id: string;
  paymentNumber: string;
  paymentInternalId?: string;
  paymentDate: string;
  paymentMethod?: string;
  amountPaid: number;
  invoiceDocumentNumber?: string;
  invoiceDocId?: string;
  status?: string;
  source?: string;
}

export interface DebtCreditMemoRecord {
  id: string;
  creditMemoNumber: string;
  creditMemoInternalId?: string;
  creditDate: string;
  memo?: string;
  creditType?: string;
  amountExGst?: number;
  gstAmount?: number;
  amountIncGst: number;
  invoiceDocumentNumber?: string;
  linkedInvoiceId?: string;
  source?: string;
}

export interface CustomerPaymentStats {
  configuredTerms: string;
  configuredTermsDays: number | null;
  avgDaysToPay: number | null;
  medianDaysToPay: number | null;
  paidInvoicesCount: number;
  onTimeCount: number;
  onTimeRate: number | null;
  previousInvoices: PaidInvoiceHistoryItem[];
  paymentRecords?: DebtPaymentRecord[];
  creditMemoRecords?: DebtCreditMemoRecord[];
}

export interface DebtMaapPaymentRecord {
  id: string;
  period?: string | null;
  date?: string | null;
  documentNumber?: string | null;
  paymentCategory?: string | null;
  paymentType?: string | null;
  internalId?: string | null;
  type?: string | null;
  amount: number;
  proposedCustomerRaw?: string | null;
  proposedAccountNumber?: string | null;
  proposedCustomerName?: string | null;
  maapClientAccount?: string | null;
}

export type DebtMaapMatchBasis = 'maap_number' | 'proposed_customer' | 'both';

export interface DebtMaapPaymentSummary {
  hasPayment: true;
  totalAmount: number;
  paymentCount: number;
  latestPaymentDate: string | null;
  maapClientAccount: string | null;
  proposedCustomer: string | null;
  documentNumbers: string[];
  matchBasis: DebtMaapMatchBasis;
  payments: Array<{
    id: string;
    documentNumber: string | null;
    date: string | null;
    amount: number;
    paymentType: string | null;
    period: string | null;
    maapClientAccount: string | null;
    proposedCustomer: string | null;
  }>;
}

export interface DebtMaapUploadMetadata {
  fileName: string;
  uploadedAt: string;
  uploadedByUid?: string;
  uploadedByName?: string;
  uploadedByEmail?: string;
  recordCount: number;
  totalAmount: number;
}

