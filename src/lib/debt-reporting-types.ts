import { DebtCallOutcome } from './debt-management-types';

export type DebtCallOutcomeCategory =
  | 'connected_call'
  | 'attempt_no_contact'
  | 'digital_outreach'
  | 'escalation'
  | 'concession'
  | 'internal_note';

export interface DebtReportingFilters {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  attributionWindowDays: 7 | 14 | 30;
  collectorUid: string; // 'all' or specific uid
  franchiseeId: string; // 'all' or specific franchiseeId
}

export interface DebtReportingKPIs {
  /** Total phone call attempts (Spoke - *, Left Voicemail, No Answer) */
  totalPhoneCalls: number;
  /** Connected calls where collector spoke with decision maker (Spoke - *) */
  connectedCalls: number;
  /** connectedCalls / totalPhoneCalls * 100 */
  contactRatePercent: number;
  /** Digital outreach logs (Sent Email / SMS) */
  digitalOutreachCount: number;
  /** Unique overdue customer accounts touched (calls + digital outreach) */
  uniqueAccountsTouched: number;
  /** Paid invoices in period attributed to a prior debtor call/outreach within window */
  invoicesPaidPostCallCount: number;
  /** Total $ recovered from invoices paid after a debtor call/outreach within window */
  dollarsCollectedPostCall: number;
  /** Paid invoices in period with no prior call within the attribution window */
  organicPaidInvoicesCount: number;
  /** Total $ from organic paid invoices in period */
  organicDollarsCollected: number;
  /** % of touched accounts that had at least one invoice paid post-call */
  postCallAccountConversionPercent: number;
  /** Average days between attributed call and invoice payment */
  avgDaysToPayAfterCall: number;
  /** Total Promise-to-Pay commitments logged in period */
  promisesMadeCount: number;
  /** Total $ promised in period */
  promisesMadeAmount: number;
  /** Promises fulfilled on time (+3 day grace) */
  promisesKeptCount: number;
  /** Promises whose due date passed without payment */
  promisesBrokenCount: number;
  /** Promises still pending (due date >= today) */
  promisesPendingCount: number;
  /** promisesKeptCount / (promisesKeptCount + promisesBrokenCount) * 100 */
  promiseKeptRatePercent: number;
}

export interface DebtReportingTrendPoint {
  date: string; // YYYY-MM-DD
  label: string; // e.g. '12 Nov'
  connectedCalls: number;
  unconnectedCalls: number;
  digitalOutreach: number;
  totalCalls: number;
  postCallPaidCount: number;
  postCallPaidAmount: number;
  organicPaidAmount: number;
}

export interface DebtOutcomeBreakdownRow {
  outcome: DebtCallOutcome;
  category: DebtCallOutcomeCategory;
  count: number;
  sharePercent: number;
  /** How many of these touches led to a paid invoice within the attribution window */
  convertedPaidInvoices: number;
  convertedDollars: number;
  conversionRatePercent: number;
}

export interface DebtFunnelStage {
  stage: string;
  label: string;
  count: number;
  conversionFromPrevPercent: number;
  conversionFromTopPercent: number;
  amount?: number;
}

export interface CollectorPerformanceRow {
  uid: string;
  name: string;
  email: string;
  phoneCalls: number;
  connectedCalls: number;
  contactRatePercent: number;
  digitalOutreach: number;
  uniqueAccountsTouched: number;
  promisesSecuredCount: number;
  promisesSecuredAmount: number;
  promisesKeptCount: number;
  promisesBrokenCount: number;
  invoicesPaidPostCallCount: number;
  dollarsCollectedPostCall: number;
  avgDaysToPayAfterCall: number;
  recoverySharePercent: number;
}

export interface PostCallPaidInvoiceRow {
  invoiceId: string;
  invoiceDocumentID: string;
  companyId: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  invoiceTotal: number;
  paidDate: string; // YYYY-MM-DD
  attributedCallDate: string; // YYYY-MM-DD
  daysToPayAfterCall: number;
  collectorUid: string;
  collectorName: string;
  callOutcome: DebtCallOutcome;
  noteSnippet: string;
}

export interface PromiseToPayRow {
  noteId: string;
  companyId: string;
  companyName: string;
  franchiseeName: string;
  collectorUid: string;
  collectorName: string;
  callDate: string; // YYYY-MM-DD
  promiseToPayDate: string; // YYYY-MM-DD
  promisedAmount: number;
  status: 'Kept' | 'Broken' | 'Pending';
  paidAmountInWindow: number;
  paidDate?: string | null;
}

export interface DebtReportingFilterOption {
  value: string;
  label: string;
}

export interface DebtReportingResponse {
  success: boolean;
  generatedAt: string;
  filters: DebtReportingFilters;
  kpis: DebtReportingKPIs;
  trends: DebtReportingTrendPoint[];
  outcomes: DebtOutcomeBreakdownRow[];
  funnel: DebtFunnelStage[];
  collectors: CollectorPerformanceRow[];
  postCallPaidInvoices: PostCallPaidInvoiceRow[];
  promises: PromiseToPayRow[];
  availableCollectors: DebtReportingFilterOption[];
  availableFranchisees: DebtReportingFilterOption[];
}
