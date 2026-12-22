export type CommissionEventType = 'new_signup' | 'resell';
export type MrrMatchStatus = 'matched' | 'higher' | 'lower' | 'no_invoices';
export type CommissionTiming = 'start_month' | 'next_month' | 'delayed_invoice' | 'not_invoiced';
export type CommissionQualification = 'qualified_3m' | 'building_1_2m' | 'not_invoiced';
export type FinanceCommissionStatus = 'pending' | 'approved' | 'on_hold' | 'ineligible';

export interface ServiceLineSummary {
  name: string;
  rate: number;
  rateType?: string;
  frequencyLabel: string;
}

export interface CompanyInvoiceSummary {
  totalInvoices: number;
  paidInvoices: number;
  unpaidInvoices: number;
  serviceInvoices: number;
  mpProductInvoices: number;
  startMonthInvoiceCount: number;
  nextMonthInvoiceCount: number;
  eligibleInvoiceCount: number;
  commissionEligible: boolean;
  commissionTiming: CommissionTiming;
  commissionQualification: CommissionQualification;
  commissionPayoutMonth: string | null;
  firstInvoiceDate: string | null;
  firstInvoiceMonth: string | null;
  monthsAfterServiceStart: number | null;
  invoicedMonths: string[];
  invoicedMonthsCount: number;
  totalInvoicedExGst: number;
  latestServiceInvoiceExGst: number | null;
  mrrMatchStatus: MrrMatchStatus;
  mrrVariance: number;
}

export interface SalesCommissionRecord {
  companyId: string;
  entityId: string;
  companyName: string;
  franchisee: string;
  state: string;
  customerSource: string;
  customerStatus: string;
  eventType: CommissionEventType;
  processResellCommission: boolean;
  signedDate: string | null;
  signedMonth: string | null; // YYYY-MM
  serviceStartDate: string | null;
  serviceStartMonth: string | null; // YYYY-MM
  /** Authoritative person credited with the commission (Quote / Signup / Resell) */
  signedUpAccountManager: string;
  /** When the quote/SCF was sent out */
  quoteSentDate: string | null;
  /** Who sent out the accepted/latest quote (SCF createdByName) */
  quoteSentBy: string;
  /** Who processed/sent the resell SCF if eventType === 'resell' */
  resellBy: string;
  currentAccountManager: string;
  salesRepAssigned: string;
  leadAccountManager: string;
  hasAmDiscrepancy: boolean;
  isAmLocked: boolean;
  commissionAttribution?: 'am_signed' | 'head_office' | null;
  smConfirmed: boolean;
  amConfirmedBy?: string | null;
  amConfirmedAt?: string | null;
  smReviewRequestedAt?: string | null;
  smReviewRequestedBy?: string | null;
  smReviewRequestedByUid?: string | null;
  smReviewRequestedNote?: string | null;
  smReviewTargetName?: string | null;
  financeCommissionStatus: FinanceCommissionStatus;
  financeCommissionUpdatedBy?: string | null;
  financeCommissionUpdatedAt?: string | null;
  financeCommissionNotes?: string | null;
  services: ServiceLineSummary[];
  serviceCount: number;
  mrr: number;
  invoiceSummary: CompanyInvoiceSummary;
}

export interface AmCommissionRollup {
  accountManager: string;
  customerCount: number;
  eligibleCount: number;
  resellCount: number;
  serviceCount: number;
  totalMrr: number;
  eligibleMrr: number;
  financeApprovedCount: number;
  financeApprovedMrr: number;
  discrepancyCount: number;
}

export interface SalesCommissionSummary {
  totalCustomers: number;
  eligibleCount: number;
  qualified3mCount: number;
  building1to2mCount: number;
  startMonthCount: number;
  nextMonthCarryoverCount: number;
  delayedInvoiceCount: number;
  notEligibleCount: number;
  totalResells: number;
  totalMrr: number;
  eligibleMrr: number;
  qualified3mMrr: number;
  totalServices: number;
  discrepancyCount: number;
  smConfirmedCount: number;
  notSmConfirmedCount: number;
  smReviewRequestedCount: number;
  financeApprovedCount: number;
  financeApprovedMrr: number;
  financePendingCount: number;
  financeOnHoldCount: number;
  financeIneligibleCount: number;
  byAccountManager: AmCommissionRollup[];
}

export interface SalesManagerOption {
  uid: string;
  name: string;
  email: string;
}

export interface SalesCommissionResponse {
  records: SalesCommissionRecord[];
  summary: SalesCommissionSummary;
  filterOptions: {
    months: string[];
    serviceStartMonths: string[];
    payoutMonths: string[];
    accountManagers: string[];
    salesManagers: SalesManagerOption[];
  };
  generatedAt: string;
}
