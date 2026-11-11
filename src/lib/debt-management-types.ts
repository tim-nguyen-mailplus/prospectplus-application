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
  | 'Escalated to CS'
  | 'Fee Concession Applied'
  | 'General Note';

export interface DebtAssignedUser {
  uid: string;
  name: string;
  email: string;
  assignedAt?: string;
  assignedBy?: string;
}

export interface DebtPaymentWatcher {
  uid: string;
  name: string;
  email: string;
  taggedAt: string;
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
  accountNumber: string;
  phone: string;
  email: string;
  contactName: string;
  abn?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  serviceFuelSurcharge?: string;
  serviceFuelSurchargeValue?: number | string;
  accountAdminFee?: string;
  accountAdminFeeNotApplicable?: string;
  assignedTo: DebtAssignedUser | null;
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
  lastNoteSnippet: string | null;
  cancellationRequested: boolean;
  cancellationRequestId?: string;
  invoices: DebtInvoice[];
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
}

export interface AssignSingleRequest {
  action: 'assign_single';
  companyId: string;
  assignedTo: DebtAssignedUser | null;
}

export interface LogCallNoteRequest {
  action: 'log_call_note';
  companyId: string;
  note: string;
  outcome: DebtCallOutcome;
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
  totalOverdueBalance?: number;
  maapBankAcctNo?: string;
}

export type DebtManagementPostRequest =
  | AssignEvenSplitRequest
  | AssignSingleRequest
  | LogCallNoteRequest
  | AdjustPricingRequest
  | SendCancellationEscalationRequest
  | ToggleInvoicePaymentWatchRequest
  | MarkInvoicePaidRequest
  | SendInvoicesEmailRequest;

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
