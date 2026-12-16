import { CommissionModelType, FranchiseeServiceCommissionOverride } from './services-types';
import { getInvoiceLineItems } from './utils';
import { isNonCustomerLineItem, matchNonCustomerItem } from './non-customer-items-types';

export type GLAccountType = 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense';

export type NormalBalanceSide = 'Debit' | 'Credit';

export interface ChartOfAccountDoc {
  code: string; // e.g. '1100', '1200', '2100', '4100', '5100'
  name: string; // e.g. 'Accounts Receivable (Trade Debtors)'
  type: GLAccountType;
  normalBalance: NormalBalanceSide;
  category: string; // e.g. 'Current Asset', 'Current Liability', 'Operating Revenue', 'Direct Cost (COGS)'
  description: string;
  isSystemDefault?: boolean;
  isActive: boolean;
  updatedAt?: string;
}

export const DEFAULT_CHART_OF_ACCOUNTS: ChartOfAccountDoc[] = [
  {
    code: '1100',
    name: 'Operating Bank / MAAP Clearing',
    type: 'Asset',
    normalBalance: 'Debit',
    category: 'Cash & Bank',
    description: 'Cash collected from customer invoice payments via MAAP or EFT.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '1110',
    name: 'Franchisee Payout Clearing',
    type: 'Asset',
    normalBalance: 'Credit',
    category: 'Cash & Bank',
    description: 'Cash disbursed to franchisees when linked commission bills are settled.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '1200',
    name: 'Accounts Receivable (Trade Debtors)',
    type: 'Asset',
    normalBalance: 'Debit',
    category: 'Current Asset',
    description: 'Amounts owed by customers for raised invoices.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '2100',
    name: 'Accounts Payable – Franchisee Bills',
    type: 'Liability',
    normalBalance: 'Credit',
    category: 'Current Liability',
    description: 'Franchisee commission bills payable upon customer invoice settlement.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '2200',
    name: 'GST Collected (Output Tax)',
    type: 'Liability',
    normalBalance: 'Credit',
    category: 'Tax Liability',
    description: '10% GST collected on customer invoices.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '2210',
    name: 'GST Paid / Input Tax Credit (ITC)',
    type: 'Liability',
    normalBalance: 'Debit',
    category: 'Tax Asset / Offset',
    description: '10% GST input tax credit on franchisee commission bills (RCTI).',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4100',
    name: 'Postal Services Revenue',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: 'Gross revenue from AMPO, PMPO, DX Service, PO Box, and mail runs.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4200',
    name: 'Banking Services Revenue',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: 'Gross revenue from Counter Banking and Petty Cash services.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4300',
    name: 'Parcels & Delivery Revenue',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: 'Gross revenue from Hand to Hand, LocalMile, and parcel delivery services.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4400',
    name: 'Account Administration Fee Revenue',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: 'Gross revenue from Account Administration Fees (100% retained by Franchisor).',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4500',
    name: 'Fuel Surcharge Revenue',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: 'Gross revenue from invoice Fuel Surcharge line items.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4600',
    name: 'Franchise Territory Income – On Charges',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Franchise Territory Income',
    description: 'Non-customer franchise territory on-charges (NetSuite 42110), including Resource line items. No franchisee commission.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '4900',
    name: 'Ancillary & Extra Services Revenue',
    type: 'Revenue',
    normalBalance: 'Credit',
    category: 'Operating Revenue',
    description: 'Gross revenue from custom, bundled, or ad-hoc extra services.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '5100',
    name: 'Franchisee Service Commissions',
    type: 'Expense',
    normalBalance: 'Debit',
    category: 'Direct Cost (COGS)',
    description: 'Franchisee commission expense calculated from service commission structures.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '5110',
    name: 'Franchisee Fuel Surcharge Share',
    type: 'Expense',
    normalBalance: 'Debit',
    category: 'Direct Cost (COGS)',
    description: 'Franchisee share of fuel surcharge where applicable.',
    isSystemDefault: true,
    isActive: true,
  },
  {
    code: '5200',
    name: 'Approved Credits for Customer Goods (COGS)',
    type: 'Expense',
    normalBalance: 'Debit',
    category: 'Direct Cost (COGS)',
    description: 'Non-customer COGS credit memo adjustments (NetSuite 31133 COGs). Excluded from Financial Management and carries no franchisee commission.',
    isSystemDefault: true,
    isActive: true,
  },
];

export type FranchiseeBillStatus =
  | 'Awaiting Customer Payment'
  | 'Partially Paid'
  | 'Paid'
  | 'Credited'
  | 'Voided';

export type FranchiseeBillSource =
  | 'csv_bulk_import'
  | 'csv_import'
  | 'csv'
  | 'prospectplus_app'
  | 'legacy_cascade';

export interface FranchiseeBillLineItem {
  lineNumber: number;
  itemId: string;
  itemCode: string;
  itemName: string;
  itemDetails?: string;
  qty: number;
  customerUnitRate: number;
  customerLineTotalExGst: number; // e.g. $100.00
  customerLineGstAmount: number; // e.g. $10.00
  customerLineTotalIncGst: number; // e.g. $110.00
  commissionModel: CommissionModelType; // e.g. 'Percentage of Sales - Franchisee Defined'
  commissionRateApplied: number; // e.g. 70 (meaning 70%) or fixed $ unit rate
  commissionPercentageEffective: number; // e.g. 70
  billUnitRate: number; // e.g. $70.00
  billLineTotalExGst: number; // e.g. $70.00
  gstApplicable: 'Yes' | 'No';
  billLineGstAmount: number; // e.g. $7.00
  billLineTotalIncGst: number; // e.g. $77.00
  franchisorRetainedExGst: number; // e.g. $30.00 ($100.00 - $70.00)
  revenueAccountCode: string; // e.g. '4100'
  revenueAccountName: string; // e.g. 'Postal Services Revenue'
  commissionAccountCode: string; // e.g. '5100'
  commissionAccountName: string; // e.g. 'Franchisee Service Commissions'
  partnerCommissionAccount: string; // e.g. 'Franchise Commissions'
  ruleExplanation: string; // e.g. '70% Franchisee Defined on $100.00'
}

export interface FranchiseeBill {
  id: string; // Deterministic: "BILL-{invoiceId}"
  billNumber: string; // Display: "BILL-{invoiceId}"
  lpoInvoiceId?: string | null; // NetSuite linked LPO/Bill ID if returned
  linkedInvoiceId: string; // Customer Invoice ID
  linkedInvoiceDocumentId?: string;
  linkedCompanyId: string;
  customerId: string;
  customerName: string;
  franchiseeId: string;
  franchiseeName: string;
  franchiseeDefaultCommissionRate: number; // e.g. 0.70 (70%)
  commissionRatePercent?: number; // e.g. 70
  billDocumentNumber?: string;
  invoiceDate?: string;
  billingMonth: string; // "YYYY-MM"
  billDate: string;
  dueDate: string | null;
  periodStartDate: string;
  periodEndDate: string;
  // Customer Invoice Totals
  customerInvoiceSubtotalExGst: number;
  customerInvoiceGstTotal: number;
  customerInvoiceTotalIncGst: number;
  // Franchisee Bill Totals (Commission)
  billSubtotalExGst: number;
  billGstTotal: number;
  billTotalIncGst: number;
  // MailPlus / Franchisor Net Margin
  franchisorRetainedExGst: number;
  franchisorEffectiveMarginPercent: number;
  // Status & Payment Cascade
  status: FranchiseeBillStatus;
  customerInvoiceStatus: 'Open' | 'Partially Paid' | 'Paid' | 'Credited' | 'Partially Credited' | 'Voided';
  amountPaidExGst: number;
  amountPaidIncGst: number;
  amountOutstandingIncGst: number;
  paidAt?: string | null;
  paymentDate?: string | null;
  paymentReference?: string | null;
  paymentNotes?: string | null;
  // Bill Credits & Net Payable
  billCredits?: FranchiseeBillCreditSummary[];
  billCreditTotalExGst?: number;
  billCreditGstTotal?: number;
  billCreditTotalIncGst?: number;
  netBillPayableExGst?: number;
  netBillPayableIncGst?: number;
  hasPartialBillCredit?: boolean;
  // Post-Transfer Clawback Tracking
  postTransferClawbackIncGst?: number;
  clawbackStatus?: 'Pending Offset' | 'Offset Settled' | null;
  // Thursday Bank Transfer Tracking
  bankTransferStatus?: 'Pending Customer Pay' | 'Ready for Transfer' | 'Transferred';
  bankTransferDate?: string | null;
  bankTransferWeekKey?: string | null;
  bankTransferMonth?: string | null;
  bankTransferBatchId?: string | null;
  bankTransferReference?: string | null;
  bankTransferredAmountIncGst?: number;
  bankTransferredBy?: string | null;
  bankTransferredAt?: string | null;
  // Accounting Codes
  arAccountCode: string; // '1200'
  apAccountCode: string; // '2100'
  lines: FranchiseeBillLineItem[];
  lineItems?: any[];
  source?: FranchiseeBillSource;
  importedFromCsv?: boolean;
  createdFromApp?: boolean;
  billSchemaVersion?: number;
  createdAt: string;
  updatedAt: string;
}

export type GLEventType =
  | 'INVOICE_AND_BILL_RAISED'
  | 'CUSTOMER_PAYMENT_AND_BILL_SETTLED'
  | 'CREDIT_MEMO_APPLIED'
  | 'BILL_CREDIT_APPLIED';

export interface CustomerCreditMemoLine {
  lineNumber: number;
  itemName: string;
  itemRate: number;
  quantity: number;
  amountExGst: number;
  taxItem: string;
  gstAmount: number;
  amountIncGst: number;
  revenueAccountCode?: string;
  revenueAccountName?: string;
}

export interface InvoiceCreditMemoSummary {
  creditMemoId: string;
  creditMemoInternalId: string;
  creditMemoNumber: string;
  creditDate: string;
  creditMonth: string;
  memo?: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  creditType: 'Full' | 'Partial';
  lines?: CustomerCreditMemoLine[];
}

export interface CustomerCreditMemo {
  id: string; // Deterministic: "CM-{creditMemoInternalId}-{invoiceInternalId || cleanInvoiceId}"
  internalId: string;
  creditMemoInternalId: string;
  creditMemoNumber: string; // e.g. "CM20104"
  creditDate: string; // YYYY-MM-DD
  creditMonth: string; // YYYY-MM
  memo?: string;
  invoiceInternalId: string;
  invoiceDocumentNumber: string; // e.g. "INV1321256"
  linkedInvoiceId: string;
  linkedCompanyId: string;
  linkedInvoicePath: string;
  customerInternalId: string;
  companyName: string;
  franchiseeId: string;
  franchiseeName: string;
  linkedFranchiseeInternalId?: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  creditType: 'Full' | 'Partial';
  lines: CustomerCreditMemoLine[];
  fuelSurchargePercent?: number;
  fuelSurchargeSource?: string;
  linkedBillCreditIds: string[];
  linkedJournalEntryId?: string;
  source: 'csv_credit_memo_import' | 'prospectplus_app';
  importedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FranchiseeBillCreditLine {
  lineNumber: number;
  rawMemo: string;
  itemName: string;
  quantity: number;
  customerUnitRateExGst: number;
  customerLineCreditExGst: number;
  billLineCreditExGst: number;
  effectiveCommissionPercent: number;
  taxItem: string;
  gstAmount: number;
  billLineCreditIncGst: number;
}

export interface FranchiseeBillCreditSummary {
  billCreditId: string;
  billCreditInternalId: string;
  billCreditNumber: string;
  creditDate: string;
  creditMonth: string;
  linkedCreditMemoInternalId?: string;
  linkedCreditMemoNumber?: string;
  linkedCreditMemoDocId?: string | null;
  linkedFranchiseeInternalId?: string;
  memo?: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  creditType: 'Full' | 'Partial';
  lines?: FranchiseeBillCreditLine[];
}

export interface FranchiseeBillCredit {
  id: string; // Deterministic: "BC-{billCreditInternalId}-{cleanBillId}"
  internalId: string;
  billCreditInternalId: string;
  billCreditNumber: string;
  creditDate: string; // YYYY-MM-DD
  creditMonth: string; // YYYY-MM
  linkedBillId: string;
  linkedBillPath: string;
  invoiceInternalId: string;
  invoiceDocumentNumber: string;
  linkedCreditMemoInternalId: string;
  linkedCreditMemoNumber: string;
  linkedCreditMemoDocId: string | null;
  linkedCreditMemoPath: string | null;
  franchiseeId: string;
  franchiseeName: string;
  linkedFranchiseeInternalId?: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  creditType: 'Full' | 'Partial';
  lines: FranchiseeBillCreditLine[];
  linkedJournalEntryId?: string;
  source: 'csv_bill_credit_import' | 'prospectplus_app';
  importedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GLJournalLine {
  lineNumber: number;
  accountCode: string;
  accountName: string;
  accountType: GLAccountType;
  debit: number;
  credit: number;
  memo: string;
  companyId?: string;
  customerName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  serviceCode?: string;
}

export interface GLJournalEntry {
  id: string; // Deterministic: "JE-INV-{invoiceId}" or "JE-PAY-{invoiceId}"
  entryNumber: string;
  eventType: GLEventType;
  entryDate: string;
  billingMonth: string; // "YYYY-MM"
  linkedInvoiceId: string;
  linkedBillId: string;
  companyId: string;
  customerId: string;
  customerName: string;
  franchiseeId: string;
  franchiseeName: string;
  description: string;
  status: 'Posted' | 'Voided';
  totalDebit: number;
  totalCredit: number;
  lines: GLJournalLine[];
  createdAt: string;
  updatedAt: string;
}

export interface ManualJournalLine {
  lineNumber: number;
  lineInternalId?: string;
  account: string;
  accountCode: string;
  accountName: string;
  accountClass: GLAccountType | 'Other';
  memo: string;
  journalMapping?: string;
  debit: number;
  credit: number;
  netImpact: number; // credit - debit (positive = Credit/Revenue, negative = Debit/Expense)
}

export interface ManualJournalEntry {
  id: string; // Deterministic: "JNL-{internalId}" or "JNL-{documentNumber}"
  internalId: string;
  documentNumber: string; // e.g. "JNL30370"
  entryDate: string; // "YYYY-MM-DD"
  entryMonth: string; // "YYYY-MM"
  status: string; // e.g. "Approved for Posting"
  headerMemo: string;
  journalMapping?: string;
  totalDebit: number;
  totalCredit: number;
  netImpact: number; // totalCredit - totalDebit
  lineCount: number;
  lines: ManualJournalLine[];
  hiddenFromFranchisees: true;
  source: 'csv_journal_import';
  importedBy?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Resolves the Revenue GL Account Code and Commission GL Account Code for a service line item.
 */
export function resolveServiceAccountingCodes(params: {
  serviceDoc?: any;
  itemName?: string;
  itemCode?: string;
  itemId?: string;
  category?: string;
}): {
  revenueAccountCode: string;
  revenueAccountName: string;
  commissionAccountCode: string;
  commissionAccountName: string;
} {
  const { serviceDoc, itemName = '', itemCode = '', itemId = '', category = '' } = params;
  const lowerName = `${itemName} ${itemCode} ${itemId}`.toLowerCase();
  const lowerCat = String(serviceDoc?.category || category || '').toLowerCase();

  // Check explicit override on serviceDoc first
  let revCode = String(serviceDoc?.revenueAccountCode || '').trim();

  if (!revCode) {
    const matchedNonCustomer = matchNonCustomerItem(itemName || itemCode || itemId);
    if (matchedNonCustomer) {
      revCode = matchedNonCustomer.glAccountCode;
    } else if (
      itemId === '10909' ||
      lowerName.includes('administration fee') ||
      lowerName.includes('admin fee')
    ) {
      revCode = '4400';
    } else if (
      itemId === 'fuel_surcharge' ||
      lowerName.includes('fuel_surcharge') ||
      lowerName.includes('fuel surcharge')
    ) {
      revCode = '4500';
    } else if (
      lowerCat.includes('bank') ||
      lowerName.includes('counter banking') ||
      lowerName.includes('petty cash') ||
      lowerName.includes('cb')
    ) {
      revCode = '4200';
    } else if (
      lowerCat.includes('parcel') ||
      lowerCat.includes('hand to hand') ||
      lowerCat.includes('delivery') ||
      lowerName.includes('localmile') ||
      lowerName.includes('parcel') ||
      lowerName.includes('satchel')
    ) {
      revCode = '4300';
    } else if (
      lowerCat.includes('postal') ||
      lowerName.includes('ampo') ||
      lowerName.includes('pmpo') ||
      lowerName.includes('dx') ||
      lowerName.includes('po box') ||
      lowerName.includes('pick up') ||
      lowerName.includes('lodge')
    ) {
      revCode = '4100';
    } else if (lowerCat.includes('extra') || lowerCat.includes('ancillary') || lowerCat.includes('custom')) {
      revCode = '4900';
    } else {
      revCode = '4100';
    }
  }

  let commCode = String(serviceDoc?.commissionAccountCode || '').trim();
  if (!commCode) {
    if (revCode === '4500') {
      commCode = '5110';
    } else {
      commCode = '5100';
    }
  }

  const coaRev = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === revCode);
  const coaComm = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === commCode);

  return {
    revenueAccountCode: revCode,
    revenueAccountName: coaRev?.name || 'Operating Services Revenue',
    commissionAccountCode: commCode,
    commissionAccountName: coaComm?.name || 'Franchisee Service Commissions',
  };
}

/**
 * Normalizes a franchisee's default commission rate into a decimal (e.g., 70 -> 0.70, 0.7 -> 0.70).
 * Defaults to 0.70 (70%) when not specified.
 */
export function normalizeFranchiseeCommissionDecimal(rawRate: any, fallback = 0.70): number {
  if (rawRate === undefined || rawRate === null || String(rawRate).trim() === '') {
    return fallback;
  }
  const num = Number(String(rawRate).replace(/%/g, '').trim());
  if (isNaN(num) || num <= 0) return fallback;
  return num > 1 ? num / 100 : num;
}

export function parseAccountingYearMonth(rawVal?: any): string {
  if (!rawVal) return '';
  const clean = String(rawVal).trim();
  if (!clean) return '';
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 7);
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      const m = parts[1].padStart(2, '0');
      const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
      if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
    }
  }
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }
  return '';
}

export function parseAccountingDateMs(rawVal?: any): number {
  if (!rawVal) return 0;
  if (rawVal instanceof Date) return isNaN(rawVal.getTime()) ? 0 : rawVal.getTime();
  if (typeof rawVal === 'object') {
    if (typeof rawVal.toDate === 'function') {
      const d = rawVal.toDate();
      return d instanceof Date && !isNaN(d.getTime()) ? d.getTime() : 0;
    }
    if ('seconds' in rawVal && typeof rawVal.seconds === 'number') {
      return rawVal.seconds * 1000;
    }
  }
  const clean = String(rawVal).trim();
  if (!clean) return 0;
  const slashMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (slashMatch) {
    const day = parseInt(slashMatch[1], 10);
    const month = parseInt(slashMatch[2], 10);
    const rawYear = parseInt(slashMatch[3], 10);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    const d = new Date(year, month - 1, day);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) return parsed.getTime();
  if (/^\d{4}-\d{2}$/.test(clean)) {
    const [y, m] = clean.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    if (!isNaN(d.getTime())) return d.getTime();
  }
  return 0;
}

export function compareFranchiseeBillsByInvoiceDateDesc(
  a: Pick<FranchiseeBill, 'billDate' | 'billingMonth' | 'linkedInvoiceId'>,
  b: Pick<FranchiseeBill, 'billDate' | 'billingMonth' | 'linkedInvoiceId'>
): number {
  const timeA = parseAccountingDateMs(a.billDate) || parseAccountingDateMs(a.billingMonth);
  const timeB = parseAccountingDateMs(b.billDate) || parseAccountingDateMs(b.billingMonth);
  if (timeB !== timeA) return timeB - timeA;
  const numA = parseInt(String(a.linkedInvoiceId || '').replace(/\D/g, ''), 10) || 0;
  const numB = parseInt(String(b.linkedInvoiceId || '').replace(/\D/g, ''), 10) || 0;
  if (numB !== numA) return numB - numA;
  return String(b.linkedInvoiceId || '').localeCompare(String(a.linkedInvoiceId || ''));
}

const EXCLUDED_PLACEHOLDER_LINE_NAMES = new Set([
  'resource',
  'resources',
  'service invoice',
  'serivce invoice',
  'standard service',
  'mailplus postal & logistics services',
]);

const COMPANY_OWNED_FRANCHISEE_KEYWORDS = ['byron bay', 'byronbay'];

/**
 * Determines whether a franchisee is company-owned (corporate) and therefore
 * excluded from franchisee commission bill generation.
 */
export function isCompanyOwnedFranchisee(
  franchiseeData?: Record<string, any> | null,
  franchiseeName?: string | null
): boolean {
  if (franchiseeData && typeof franchiseeData === 'object') {
    if (franchiseeData.isCompanyOwned === true) return true;
    const ownership = String(
      franchiseeData.ownershipType || franchiseeData.ownership || ''
    )
      .trim()
      .toLowerCase();
    if (
      ownership === 'company owned' ||
      ownership === 'company_owned' ||
      ownership === 'corporate'
    ) {
      return true;
    }
  }

  const normalizedName = String(
    franchiseeName ||
      franchiseeData?.name ||
      franchiseeData?.franchiseeName ||
      ''
  )
    .trim()
    .toLowerCase();

  if (
    normalizedName &&
    COMPANY_OWNED_FRANCHISEE_KEYWORDS.some((kw) => normalizedName.includes(kw))
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether an invoice document was created from the ProspectPlus application
 * (or belongs to the active application invoicing franchisees such as Waterloo, Alexandria)
 * and has real service line items that generate a linked Franchisee Commission Bill.
 * Company-owned franchisees (e.g. Byron Bay) never generate franchisee bills.
 */
export function isValidApplicationInvoiceForBill(
  invData: any,
  resolvedFranchiseeName?: string,
  franchiseeData?: Record<string, any> | null
): boolean {
  if (!invData || typeof invData !== 'object') return false;

  const effectiveFranchiseeName =
    resolvedFranchiseeName ||
    invData.franchiseeName ||
    invData.franchisee ||
    franchiseeData?.name ||
    franchiseeData?.franchiseeName;

  if (
    invData.isCompanyOwned === true ||
    isCompanyOwnedFranchisee(franchiseeData, effectiveFranchiseeName)
  ) {
    return false;
  }

  const rawType = String(invData.invoiceType || invData.type || invData.invoice_type || '')
    .trim()
    .toLowerCase();
  if (
    rawType.includes('mp product') ||
    rawType.includes('product') ||
    rawType.includes('consumable')
  ) {
    return false;
  }

  const lines = getInvoiceLineItems(invData).filter((l) => {
    const code = String(l.itemCode || '').trim().toUpperCase();
    const name = String(l.itemName || l.service || '').trim().toLowerCase();
    if (code === 'MP-SERVICE') return false;
    if (EXCLUDED_PLACEHOLDER_LINE_NAMES.has(name)) return false;
    return true;
  });

  if (lines.length === 0) return false;

  const isCreatedFromProspectPlusApp = Boolean(
    invData.createdByUser ||
      invData.createdBy ||
      invData.source === 'prospectplus_app' ||
      invData.appCreated === true
  );

  return isCreatedFromProspectPlusApp;
}

/**
 * Checks whether a FranchiseeBill record is a genuine linked bill created from an application invoice
 * with real service line items and > $0 commission, or a valid CSV-imported vendor bill.
 */
export function hasValidLinkedFranchiseeBill(
  bill?: Partial<FranchiseeBill> | null
): boolean {
  if (!bill || typeof bill !== 'object') return false;

  const isCsvBill =
    bill.source === 'csv_bulk_import' ||
    bill.source === 'csv_import' ||
    bill.source === 'csv' ||
    (bill as any).importedFromCsv === true ||
    Boolean((bill as any).importedFromCsv);

  const isAppBill =
    bill.source === 'prospectplus_app' ||
    (bill as any).appCreated === true;

  // Strictly exclude any legacy auto-cascade bills
  if (bill.source === 'legacy_cascade') return false;

  // Only CSV-imported bills or ProspectPlus app-generated bills are valid!
  if (!isCsvBill && !isAppBill) return false;

  // Company-owned franchisees (e.g. Byron Bay) must not have app-generated commission bills
  if (!isCsvBill && (isCompanyOwnedFranchisee(null, bill.franchiseeName) || (bill as any).isCompanyOwned === true)) {
    return false;
  }

  // Franchisee check: must have a designated franchisee (not empty or UNASSIGNED)
  const effectiveFranchisee = String(bill.franchiseeId || bill.franchiseeName || '').trim();
  if (!effectiveFranchisee || effectiveFranchisee.toUpperCase() === 'UNASSIGNED') {
    return false;
  }

  // Must have a positive commission subtotal or positive total
  const subtotal = Number(bill.billSubtotalExGst || 0);
  const totalInc = Number(bill.billTotalIncGst || 0);
  if (subtotal <= 0 && totalInc <= 0) return false;

  const lines =
    Array.isArray(bill.lines) && bill.lines.length > 0
      ? bill.lines
      : Array.isArray((bill as any).lineItems) && (bill as any).lineItems.length > 0
      ? (bill as any).lineItems
      : [];

  // CSV-imported bills:
  // Many CSV imports provide high-level vendor bill summaries (Invoice #, Franchisee, Subtotal, GST, Total)
  // without detailed line item breakdowns. As long as the CSV bill has a positive subtotal and assigned franchisee,
  // it is valid. If lines ARE provided, we still ensure they are not placeholder lines.
  if (isCsvBill) {
    if (lines.length > 0) {
      const hasFakeLine = lines.some((l: any) => {
        const code = String(l?.itemCode || '').trim().toUpperCase();
        const name = String(l?.itemName || '').trim().toLowerCase();
        return code === 'MP-SERVICE' || EXCLUDED_PLACEHOLDER_LINE_NAMES.has(name);
      });
      if (hasFakeLine) return false;
    }
    return true;
  }

  // App-created bills:
  // Must have at least 1 real service line item with genuine commission
  if (lines.length === 0) return false;
  const hasFakeLine = lines.some((l: any) => {
    const code = String(l?.itemCode || '').trim().toUpperCase();
    const name = String(l?.itemName || '').trim().toLowerCase();
    return code === 'MP-SERVICE' || EXCLUDED_PLACEHOLDER_LINE_NAMES.has(name);
  });
  if (hasFakeLine) return false;
  if (subtotal <= 0) return false;

  return true;
}

function isPlaceholderCustomerName(val?: any): boolean {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'customer' || s === 'unknown company' || s === 'valued customer' || s === 'n/a';
}

function isPlaceholderFranchisee(val?: any): boolean {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'unassigned' || s === 'franchisee #unassigned' || s === 'n/a' || s === 'none';
}

/**
 * Pure calculation engine that builds a FranchiseeBill and GLJournalEntries from a Customer Invoice.
 */
export function calculateFranchiseeBillFromInvoice(params: {
  invoiceId: string;
  invoiceData: Record<string, any>;
  franchiseeData?: Record<string, any> | null;
  servicesCatalog?: any[];
  existingBill?: Partial<FranchiseeBill> | null;
}): {
  bill: FranchiseeBill;
  accrualJournalEntry: GLJournalEntry;
  paymentJournalEntry: GLJournalEntry | null;
} {
  const {
    invoiceId,
    invoiceData,
    franchiseeData,
    servicesCatalog = [],
    existingBill,
  } = params;

  const cleanInvoiceId = String(
    invoiceData.invoiceDocumentID ||
      invoiceData.documentId ||
      invoiceData.invoiceInternalID ||
      invoiceId
  )
    .trim()
    .replace(/^#/, '');

  const billId = `BILL-${cleanInvoiceId}`;

  const rawFranNameCandidates = [
    invoiceData.franchiseeName,
    invoiceData.franchisee,
    franchiseeData?.name,
    franchiseeData?.franchiseeName,
    existingBill?.franchiseeName,
  ];
  const validFranName =
    rawFranNameCandidates.find((c) => !isPlaceholderFranchisee(c)) || '';

  const rawFranIdCandidates = [
    invoiceData.franchiseeId,
    invoiceData.franchisee_id,
    franchiseeData?.internalId,
    franchiseeData?.id,
    existingBill?.franchiseeId,
  ];
  const validFranId =
    rawFranIdCandidates.find((c) => !isPlaceholderFranchisee(c)) || '';

  const franchiseeName = String(
    validFranName || (validFranId ? `Franchisee #${validFranId}` : 'Unassigned Franchisee')
  ).trim();

  const franchiseeId = String(
    validFranId || validFranName || 'UNASSIGNED'
  ).trim();

  const franchiseeDefaultRateDecimal = normalizeFranchiseeCommissionDecimal(
    franchiseeData?.commissionRate ?? existingBill?.franchiseeDefaultCommissionRate,
    0.70
  );
  const franchiseeDefaultPercent = Math.round(franchiseeDefaultRateDecimal * 100);

  const headerTotalRaw = parseFloat(
    String(invoiceData.invoiceTotal ?? invoiceData.totalIncGst ?? '0').replace(/[^0-9.-]/g, '')
  );
  const headerSubRaw = parseFloat(
    String(invoiceData.subtotalExGst ?? invoiceData.subtotal ?? '0').replace(/[^0-9.-]/g, '')
  );
  const headerFallbackExGst =
    !isNaN(headerSubRaw) && headerSubRaw > 0
      ? Number(headerSubRaw.toFixed(2))
      : !isNaN(headerTotalRaw) && headerTotalRaw > 0
        ? Number((headerTotalRaw / 1.1).toFixed(2))
        : 0;

  const normalizedLines = getInvoiceLineItems(invoiceData).filter((l) => {
    const code = String(l.itemCode || '').trim().toUpperCase();
    const name = String(l.itemName || l.service || '').trim().toLowerCase();
    if (code === 'MP-SERVICE') return false;
    if (EXCLUDED_PLACEHOLDER_LINE_NAMES.has(name)) return false;
    return true;
  });

  const rawItems: any[] = [
    ...(normalizedLines.length > 0
      ? normalizedLines
      : (Array.isArray(invoiceData.items)
          ? invoiceData.items
          : Array.isArray(invoiceData.lineItems)
            ? invoiceData.lineItems
            : Array.isArray(invoiceData.lines)
              ? invoiceData.lines
              : []
        ).filter((l: any) => {
          const code = String(l?.itemCode || l?.code || '').trim().toUpperCase();
          const name = String(l?.itemName || l?.service || l?.name || '').trim().toLowerCase();
          return code !== 'MP-SERVICE' && !EXCLUDED_PLACEHOLDER_LINE_NAMES.has(name);
        })),
  ];

  // Ensure header-level Fuel Surcharge is included if not already in line items
  const headerFuelAmt = parseFloat(String(invoiceData.fuelSurchargeAmount ?? '0'));
  const hasFuelLineAlready = rawItems.some((l: any) => {
    const id = String(l?.itemId || '').trim().toLowerCase();
    const code = String(l?.itemCode || l?.code || '').trim().toLowerCase();
    const name = String(l?.itemName || l?.service || l?.name || '').trim().toLowerCase();
    return (
      id === 'fuel_surcharge' ||
      code.includes('fuel_surcharge') ||
      code.includes('fuel surcharge') ||
      name.includes('fuel surcharge')
    );
  });

  if (
    !hasFuelLineAlready &&
    invoiceData.includeFuelSurcharge &&
    !isNaN(headerFuelAmt) &&
    headerFuelAmt > 0
  ) {
    const pct = parseFloat(String(invoiceData.fuelSurchargePercent ?? '0'));
    rawItems.push({
      itemId: 'fuel_surcharge',
      itemCode: 'Fuel Surcharge',
      itemName: 'Fuel Surcharge',
      service: 'Fuel Surcharge',
      qty: 1,
      rate: Number(headerFuelAmt.toFixed(2)),
      totalAmount: Number(headerFuelAmt.toFixed(2)),
      itemDetails: !isNaN(pct) && pct > 0 ? `${pct.toFixed(2)}% on invoice subtotal` : 'Fuel Surcharge',
      gstApplicable: 'Yes',
    });
  }

  const billLines: FranchiseeBillLineItem[] = [];

  rawItems.forEach((rawLine, idx) => {
    const itemName = String(
      rawLine.itemName || rawLine.service || rawLine.name || rawLine.description || 'Service'
    ).trim();
    const itemCode = String(rawLine.itemCode || rawLine.code || itemName).trim();
    const itemId = String(rawLine.itemId || '').trim();

    const qtyRaw = typeof rawLine.qty === 'number' ? rawLine.qty : parseFloat(String(rawLine.qty ?? rawLine.quantity ?? '1'));
    const qty = isNaN(qtyRaw) || qtyRaw < 0 ? 1 : qtyRaw;

    const rateRaw = typeof rawLine.rate === 'number' ? rawLine.rate : parseFloat(String(rawLine.rate ?? '0'));
    const customerUnitRate = isNaN(rateRaw) ? 0 : rateRaw;

    const totalRaw =
      rawLine.totalAmount !== undefined
        ? parseFloat(String(rawLine.totalAmount))
        : rawLine.amount !== undefined
          ? parseFloat(String(rawLine.amount))
          : NaN;

    const customerLineTotalExGst = Number(
      (!isNaN(totalRaw) ? totalRaw : qty * customerUnitRate).toFixed(2)
    );

    const isGst =
      rawLine.gstApplicable === 'No' ||
      rawLine.gstApplicable === 'no' ||
      rawLine.gstApplicable === false
        ? false
        : true;

    const customerLineGstAmount = isGst ? Number((customerLineTotalExGst * 0.1).toFixed(2)) : 0;
    const customerLineTotalIncGst = Number((customerLineTotalExGst + customerLineGstAmount).toFixed(2));

    // Match service in catalog
    const lowerCode = itemCode.toLowerCase();
    const lowerName = itemName.toLowerCase();
    const matchedService = servicesCatalog.find((srv) => {
      const sId = String(srv.netsuiteItemId || srv.id || srv.docId || '').trim();
      const sCode = String(srv.code || '').trim().toLowerCase();
      const sName = String(srv.netsuiteItemName || srv.name || '').trim().toLowerCase();
      if (itemId && sId && itemId === sId) return true;
      if (sCode && (sCode === lowerCode || sCode === lowerName)) return true;
      if (sName && (sName === lowerName || sName === lowerCode)) return true;
      return false;
    });

    const isAdminFee =
      itemId === '10909' ||
      lowerName.includes('account administration fee') ||
      lowerName.includes('admin fee') ||
      lowerCode === 'admin fee';

    const isFuelSurcharge =
      itemId === 'fuel_surcharge' ||
      lowerName.includes('fuel surcharge') ||
      lowerCode.includes('fuel_surcharge');

    // Determine commission override for this specific franchisee on this service
    const overridesMap: Record<string, FranchiseeServiceCommissionOverride> =
      matchedService?.franchiseeCommissions || {};
    const franOverride =
      overridesMap[franchiseeId] ||
      Object.values(overridesMap).find(
        (o) =>
          String(o.franchiseeId) === franchiseeId ||
          (o.franchiseeName && o.franchiseeName.toLowerCase() === franchiseeName.toLowerCase())
      );

    let effectiveModel: CommissionModelType = 'Percentage of Sales - Franchisee Defined';

    if (isNonCustomerLineItem(itemName) || isNonCustomerLineItem(itemCode)) {
      // Non-customer items (e.g. Resource, Approved Credits for Customer Goods) carry 0% franchisee commission
      effectiveModel = 'No Franchisee Commission';
    } else if (isAdminFee) {
      // Account Administration Fee defaults to No Franchisee Commission (100% Franchisor retained)
      effectiveModel =
        (matchedService?.partnerCommissionModel as CommissionModelType) || 'No Franchisee Commission';
    } else if (isFuelSurcharge) {
      // Fuel Surcharge follows the Franchisee Commission Defined distribution (e.g. 70% Franchisee / 30% MailPlus)
      effectiveModel =
        franOverride?.commissionModel && franOverride.commissionModel !== '- New -'
          ? franOverride.commissionModel
          : 'Percentage of Sales - Franchisee Defined';
    } else if (franOverride?.commissionModel && franOverride.commissionModel !== '- New -') {
      effectiveModel = franOverride.commissionModel;
    } else if (
      matchedService?.partnerCommissionModel &&
      matchedService.partnerCommissionModel !== '- New -'
    ) {
      effectiveModel = matchedService.partnerCommissionModel as CommissionModelType;
    } else if (rawLine.commissionModel) {
      effectiveModel = rawLine.commissionModel as CommissionModelType;
    }

    let billLineTotalExGst = 0;
    let commissionRateApplied = 0;
    let commissionPercentageEffective = 0;
    let ruleExplanation = '';

    switch (effectiveModel) {
      case '100% Franchisee Commission': {
        billLineTotalExGst = customerLineTotalExGst;
        commissionRateApplied = 100;
        commissionPercentageEffective = 100;
        ruleExplanation = `100% Franchisee Commission on $${customerLineTotalExGst.toFixed(2)}`;
        break;
      }
      case 'No Franchisee Commission': {
        billLineTotalExGst = 0;
        commissionRateApplied = 0;
        commissionPercentageEffective = 0;
        ruleExplanation = `No Franchisee Commission (100% MailPlus retained)`;
        break;
      }
      case 'Unit Rate - Item Defined': {
        const unitDollarRate = Number(
          franOverride?.commissionRate ?? matchedService?.partnerCommissionRate ?? 0
        );
        const safeUnitDollar = isNaN(unitDollarRate) ? 0 : Math.max(0, unitDollarRate);
        billLineTotalExGst = Number((qty * safeUnitDollar).toFixed(2));
        commissionRateApplied = safeUnitDollar;
        commissionPercentageEffective =
          customerLineTotalExGst > 0
            ? Number(((billLineTotalExGst / customerLineTotalExGst) * 100).toFixed(1))
            : 0;
        ruleExplanation = `$${safeUnitDollar.toFixed(2)}/unit × ${qty} units (Item Defined Unit Rate)`;
        break;
      }
      case 'Percentage of Sales - Item Defined': {
        const rawItemPct = Number(
          franOverride?.commissionRate ?? matchedService?.partnerCommissionRate ?? franchiseeDefaultPercent
        );
        const pctDecimal =
          !isNaN(rawItemPct) && rawItemPct > 0
            ? rawItemPct > 1
              ? rawItemPct / 100
              : rawItemPct
            : franchiseeDefaultRateDecimal;
        const pctDisplay = Number((pctDecimal * 100).toFixed(2));
        billLineTotalExGst = Number((customerLineTotalExGst * pctDecimal).toFixed(2));
        commissionRateApplied = pctDisplay;
        commissionPercentageEffective = pctDisplay;
        ruleExplanation = `${pctDisplay}% Item Defined on $${customerLineTotalExGst.toFixed(2)}`;
        break;
      }
      case 'Percentage of Sales - Franchisee Defined':
      default: {
        const overridePctRaw = franOverride?.commissionRate;
        const pctDecimal =
          overridePctRaw !== undefined && overridePctRaw !== null && !isNaN(Number(overridePctRaw)) && Number(overridePctRaw) > 0
            ? Number(overridePctRaw) > 1
              ? Number(overridePctRaw) / 100
              : Number(overridePctRaw)
            : franchiseeDefaultRateDecimal;
        const pctDisplay = Number((pctDecimal * 100).toFixed(2));
        billLineTotalExGst = Number((customerLineTotalExGst * pctDecimal).toFixed(2));
        commissionRateApplied = pctDisplay;
        commissionPercentageEffective = pctDisplay;
        ruleExplanation = `${pctDisplay}% Franchisee Defined on $${customerLineTotalExGst.toFixed(2)}`;
        break;
      }
    }

    const billUnitRate = qty > 0 ? Number((billLineTotalExGst / qty).toFixed(2)) : 0;
    const billLineGstAmount = isGst ? Number((billLineTotalExGst * 0.1).toFixed(2)) : 0;
    const billLineTotalIncGst = Number((billLineTotalExGst + billLineGstAmount).toFixed(2));
    const franchisorRetainedExGst = Number(
      Math.max(0, customerLineTotalExGst - billLineTotalExGst).toFixed(2)
    );

    const accountingCodes = resolveServiceAccountingCodes({
      serviceDoc: matchedService,
      itemName,
      itemCode,
      itemId,
      category: matchedService?.category,
    });

    billLines.push({
      lineNumber: idx + 1,
      itemId,
      itemCode,
      itemName,
      itemDetails: String(rawLine.itemDetails || ''),
      qty,
      customerUnitRate,
      customerLineTotalExGst,
      customerLineGstAmount,
      customerLineTotalIncGst,
      commissionModel: effectiveModel,
      commissionRateApplied,
      commissionPercentageEffective,
      billUnitRate,
      billLineTotalExGst,
      gstApplicable: isGst ? 'Yes' : 'No',
      billLineGstAmount,
      billLineTotalIncGst,
      franchisorRetainedExGst,
      revenueAccountCode: accountingCodes.revenueAccountCode,
      revenueAccountName: accountingCodes.revenueAccountName,
      commissionAccountCode: accountingCodes.commissionAccountCode,
      commissionAccountName: accountingCodes.commissionAccountName,
      partnerCommissionAccount:
        matchedService?.partnerCommissionAccount || 'Franchise Commissions',
      ruleExplanation,
    });
  });

  // Totals from lines (or fallback to invoice header if invoice had no parsed items)
  const calcCustomerSubtotalExGst = Number(
    billLines.reduce((sum, l) => sum + l.customerLineTotalExGst, 0).toFixed(2)
  );
  const calcCustomerGst = Number(
    billLines.reduce((sum, l) => sum + l.customerLineGstAmount, 0).toFixed(2)
  );
  const calcCustomerTotalIncGst = Number(
    (calcCustomerSubtotalExGst + calcCustomerGst).toFixed(2)
  );

  const customerInvoiceSubtotalExGst =
    calcCustomerSubtotalExGst > 0
      ? calcCustomerSubtotalExGst
      : !isNaN(headerSubRaw) && headerSubRaw > 0
        ? headerSubRaw
        : !isNaN(headerTotalRaw) && headerTotalRaw > 0
          ? Number((headerTotalRaw / 1.1).toFixed(2))
          : 0;

  const customerInvoiceGstTotal =
    calcCustomerSubtotalExGst > 0
      ? calcCustomerGst
      : Number((customerInvoiceSubtotalExGst * 0.1).toFixed(2));

  const customerInvoiceTotalIncGst = Number(
    (customerInvoiceSubtotalExGst + customerInvoiceGstTotal).toFixed(2)
  );

  const billSubtotalExGst = Number(
    billLines.reduce((sum, l) => sum + l.billLineTotalExGst, 0).toFixed(2)
  );
  const billGstTotal = Number(
    billLines.reduce((sum, l) => sum + l.billLineGstAmount, 0).toFixed(2)
  );
  const billTotalIncGst = Number((billSubtotalExGst + billGstTotal).toFixed(2));

  const franchisorRetainedExGst = Number(
    Math.max(0, customerInvoiceSubtotalExGst - billSubtotalExGst).toFixed(2)
  );
  const franchisorEffectiveMarginPercent =
    customerInvoiceSubtotalExGst > 0
      ? Number(((franchisorRetainedExGst / customerInvoiceSubtotalExGst) * 100).toFixed(1))
      : 0;

  // Determine Payment & Status Cascade from Customer Invoice Status
  // Note: Historical NetSuite-imported invoices defaulted to `invoiceStatus: "Paid In Full"` without a payment record (`paidAt`).
  // An invoice is only treated as Paid in the Accounting Cascade when explicitly marked `'Paid'` or when `paidAt` / `accountingPaid` is present.
  const rawInvStatus = String(
    invoiceData.invoiceStatus || invoiceData.status || 'Open'
  )
    .trim()
    .toLowerCase();

  const hasExplicitPaymentRecord =
    rawInvStatus !== 'open' &&
    Boolean(
      invoiceData.paidAt ||
        invoiceData.accountingPaid === true ||
        (existingBill?.paidAt &&
          existingBill?.paymentReference &&
          !String(existingBill.paymentReference).startsWith('AUTO-CASCADE-INV-'))
    );

  const isCustomerInvoicePaid =
    rawInvStatus === 'paid' || hasExplicitPaymentRecord;

  const isVoided = rawInvStatus === 'void' || rawInvStatus === 'voided' || rawInvStatus === 'cancelled';

  const customerInvoiceStatus: FranchiseeBill['customerInvoiceStatus'] = isVoided
    ? 'Voided'
    : isCustomerInvoicePaid
      ? 'Paid'
      : 'Open';

  // Automatic cascade: when customer pays the main invoice, the linked franchisee bill is also Paid!
  const billStatus: FranchiseeBillStatus = isVoided
    ? 'Voided'
    : isCustomerInvoicePaid
      ? 'Paid'
      : 'Awaiting Customer Payment';

  const amountPaidExGst = isCustomerInvoicePaid ? billSubtotalExGst : 0;
  const amountPaidIncGst = isCustomerInvoicePaid ? billTotalIncGst : 0;
  const amountOutstandingIncGst = isCustomerInvoicePaid ? 0 : billTotalIncGst;

  const nowIso = new Date().toISOString();
  const derivedYm =
    parseAccountingYearMonth(invoiceData.billingMonth) ||
    parseAccountingYearMonth(invoiceData.periodEndDate) ||
    parseAccountingYearMonth(invoiceData.periodStartDate) ||
    parseAccountingYearMonth(invoiceData.invoiceDate) ||
    parseAccountingYearMonth(invoiceData.tranDate) ||
    parseAccountingYearMonth(existingBill?.billingMonth);

  const billingMonth = String(derivedYm || nowIso.slice(0, 7)).trim();

  const billDate = String(
    invoiceData.invoiceDate ||
      invoiceData.tranDate ||
      invoiceData.periodEndDate ||
      nowIso.split('T')[0]
  ).trim();

  const linkedCompanyId = String(
    invoiceData.companyId || invoiceData.customerId || existingBill?.linkedCompanyId || ''
  ).trim();

  const customerId = String(
    invoiceData.customerId || invoiceData.companyId || existingBill?.customerId || ''
  ).trim();

  const rawCustomerNameCandidates = [
    invoiceData.companyName,
    invoiceData.customerName,
    invoiceData.company,
    invoiceData.name,
    invoiceData.billingAddress?.companyName,
    invoiceData.billingAddress?.name,
    invoiceData.companyAddress?.companyName,
    existingBill?.customerName,
  ];
  const validCustomerName =
    rawCustomerNameCandidates.find((c) => !isPlaceholderCustomerName(c)) || '';

  const customerName = String(
    validCustomerName || (customerId ? `Customer #${customerId}` : 'Customer')
  ).trim();

  const paidAt = isCustomerInvoicePaid
    ? invoiceData.paidAt || existingBill?.paidAt || nowIso
    : null;

  const paymentReference = isCustomerInvoicePaid
    ? invoiceData.paymentReference || existingBill?.paymentReference || `AUTO-CASCADE-INV-${cleanInvoiceId}`
    : null;

  const bill: FranchiseeBill = {
    id: billId,
    billNumber: billId,
    lpoInvoiceId: invoiceData.lpoInvoiceId || existingBill?.lpoInvoiceId || null,
    linkedInvoiceId: cleanInvoiceId,
    linkedInvoiceDocumentId: String(invoiceData.invoiceDocumentID || cleanInvoiceId),
    linkedCompanyId,
    customerId,
    customerName,
    franchiseeId,
    franchiseeName,
    franchiseeDefaultCommissionRate: franchiseeDefaultRateDecimal,
    billingMonth,
    billDate,
    dueDate: invoiceData.dueDate || invoiceData.invoiceDueDate || null,
    periodStartDate: String(invoiceData.periodStartDate || ''),
    periodEndDate: String(invoiceData.periodEndDate || ''),
    customerInvoiceSubtotalExGst,
    customerInvoiceGstTotal,
    customerInvoiceTotalIncGst,
    billSubtotalExGst,
    billGstTotal,
    billTotalIncGst,
    franchisorRetainedExGst,
    franchisorEffectiveMarginPercent,
    status: billStatus,
    customerInvoiceStatus,
    amountPaidExGst,
    amountPaidIncGst,
    amountOutstandingIncGst,
    paidAt,
    paymentReference,
    paymentNotes: isCustomerInvoicePaid
      ? existingBill?.paymentNotes || `Automatically paid upon settlement of Customer Invoice #${cleanInvoiceId}`
      : null,
    arAccountCode: '1200',
    apAccountCode: '2100',
    lines: billLines,
    source:
      (invoiceData.source as FranchiseeBillSource) ||
      (existingBill?.source as FranchiseeBillSource) ||
      (invoiceData.createdByUser || invoiceData.createdBy ? 'prospectplus_app' : 'legacy_cascade'),
    createdFromApp: Boolean(invoiceData.createdByUser || invoiceData.createdBy || invoiceData.source === 'prospectplus_app'),
    billSchemaVersion: 5,
    createdAt: existingBill?.createdAt || invoiceData.createdAt || nowIso,
    updatedAt: nowIso,
  };

  // Build Double-Entry General Ledger Journal Entries
  const accrualLines: GLJournalLine[] = [];
  let lineNum = 1;

  // 1. Debit Accounts Receivable (1200) for Customer Invoice Total (Inc GST)
  accrualLines.push({
    lineNumber: lineNum++,
    accountCode: '1200',
    accountName: 'Accounts Receivable (Trade Debtors)',
    accountType: 'Asset',
    debit: customerInvoiceTotalIncGst,
    credit: 0,
    memo: `Invoice #${cleanInvoiceId} raised for ${customerName}`,
    companyId: linkedCompanyId,
    customerName,
    franchiseeId,
    franchiseeName,
  });

  // 2. Credit Revenue Accounts (4100..4900) grouped by revenueAccountCode
  const revenueByAccount = new Map<string, { name: string; amount: number }>();
  for (const bl of billLines) {
    if (bl.customerLineTotalExGst <= 0) continue;
    const prev = revenueByAccount.get(bl.revenueAccountCode) || {
      name: bl.revenueAccountName,
      amount: 0,
    };
    prev.amount = Number((prev.amount + bl.customerLineTotalExGst).toFixed(2));
    revenueByAccount.set(bl.revenueAccountCode, prev);
  }
  if (revenueByAccount.size === 0 && customerInvoiceSubtotalExGst > 0) {
    revenueByAccount.set('4100', {
      name: 'Postal Services Revenue',
      amount: customerInvoiceSubtotalExGst,
    });
  }
  for (const [accCode, info] of revenueByAccount.entries()) {
    accrualLines.push({
      lineNumber: lineNum++,
      accountCode: accCode,
      accountName: info.name,
      accountType: 'Revenue',
      debit: 0,
      credit: info.amount,
      memo: `Service revenue on Invoice #${cleanInvoiceId} (${customerName})`,
      companyId: linkedCompanyId,
      customerName,
      franchiseeId,
      franchiseeName,
    });
  }

  // 3. Credit GST Collected (2200)
  if (customerInvoiceGstTotal > 0) {
    accrualLines.push({
      lineNumber: lineNum++,
      accountCode: '2200',
      accountName: 'GST Collected (Output Tax)',
      accountType: 'Liability',
      debit: 0,
      credit: customerInvoiceGstTotal,
      memo: `10% GST collected on Customer Invoice #${cleanInvoiceId}`,
      companyId: linkedCompanyId,
      customerName,
      franchiseeId,
      franchiseeName,
    });
  }

  // 4. Debit Franchisee Commission Expense (5100 / 5110) & GST Paid ITC (2210), Credit AP Franchisee Bills (2100)
  if (billTotalIncGst > 0) {
    const commByAccount = new Map<string, { name: string; amount: number }>();
    for (const bl of billLines) {
      if (bl.billLineTotalExGst <= 0) continue;
      const prev = commByAccount.get(bl.commissionAccountCode) || {
        name: bl.commissionAccountName,
        amount: 0,
      };
      prev.amount = Number((prev.amount + bl.billLineTotalExGst).toFixed(2));
      commByAccount.set(bl.commissionAccountCode, prev);
    }

    for (const [accCode, info] of commByAccount.entries()) {
      accrualLines.push({
        lineNumber: lineNum++,
        accountCode: accCode,
        accountName: info.name,
        accountType: 'Expense',
        debit: info.amount,
        credit: 0,
        memo: `Franchisee commission (${franchiseeName}) on Bill #${billId} for Invoice #${cleanInvoiceId}`,
        companyId: linkedCompanyId,
        customerName,
        franchiseeId,
        franchiseeName,
      });
    }

    if (billGstTotal > 0) {
      accrualLines.push({
        lineNumber: lineNum++,
        accountCode: '2210',
        accountName: 'GST Paid / Input Tax Credit (ITC)',
        accountType: 'Liability',
        debit: billGstTotal,
        credit: 0,
        memo: `10% GST Input Tax Credit on Franchisee Bill #${billId}`,
        companyId: linkedCompanyId,
        customerName,
        franchiseeId,
        franchiseeName,
      });
    }

    accrualLines.push({
      lineNumber: lineNum++,
      accountCode: '2100',
      accountName: 'Accounts Payable – Franchisee Bills',
      accountType: 'Liability',
      debit: 0,
      credit: billTotalIncGst,
      memo: `Linked Franchisee Bill #${billId} payable to ${franchiseeName}`,
      companyId: linkedCompanyId,
      customerName,
      franchiseeId,
      franchiseeName,
    });
  }

  const totalAccrualDebit = Number(
    accrualLines.reduce((s, l) => s + l.debit, 0).toFixed(2)
  );
  const totalAccrualCredit = Number(
    accrualLines.reduce((s, l) => s + l.credit, 0).toFixed(2)
  );

  const accrualJournalEntry: GLJournalEntry = {
    id: `JE-INV-${cleanInvoiceId}`,
    entryNumber: `JE-INV-${cleanInvoiceId}`,
    eventType: 'INVOICE_AND_BILL_RAISED',
    entryDate: billDate,
    billingMonth,
    linkedInvoiceId: cleanInvoiceId,
    linkedBillId: billId,
    companyId: linkedCompanyId,
    customerId,
    customerName,
    franchiseeId,
    franchiseeName,
    description: `Invoice #${cleanInvoiceId} ($${customerInvoiceSubtotalExGst.toFixed(2)} ex GST) & Linked Franchisee Bill #${billId} ($${billSubtotalExGst.toFixed(2)} ex GST to ${franchiseeName})`,
    status: isVoided ? 'Voided' : 'Posted',
    totalDebit: totalAccrualDebit,
    totalCredit: totalAccrualCredit,
    lines: accrualLines,
    createdAt: existingBill?.createdAt || invoiceData.createdAt || nowIso,
    updatedAt: nowIso,
  };

  // Build Payment & Settlement Journal Entry if Customer Invoice is Paid
  let paymentJournalEntry: GLJournalEntry | null = null;
  if (isCustomerInvoicePaid) {
    const payLines: GLJournalLine[] = [
      {
        lineNumber: 1,
        accountCode: '1100',
        accountName: 'Operating Bank / MAAP Clearing',
        accountType: 'Asset',
        debit: customerInvoiceTotalIncGst,
        credit: 0,
        memo: `Customer payment received for Invoice #${cleanInvoiceId} (${customerName})`,
        companyId: linkedCompanyId,
        customerName,
        franchiseeId,
        franchiseeName,
      },
      {
        lineNumber: 2,
        accountCode: '1200',
        accountName: 'Accounts Receivable (Trade Debtors)',
        accountType: 'Asset',
        debit: 0,
        credit: customerInvoiceTotalIncGst,
        memo: `Clear AR for paid Customer Invoice #${cleanInvoiceId}`,
        companyId: linkedCompanyId,
        customerName,
        franchiseeId,
        franchiseeName,
      },
    ];

    if (billTotalIncGst > 0) {
      payLines.push(
        {
          lineNumber: 3,
          accountCode: '2100',
          accountName: 'Accounts Payable – Franchisee Bills',
          accountType: 'Liability',
          debit: billTotalIncGst,
          credit: 0,
          memo: `Auto-settle Franchisee Bill #${billId} (${franchiseeName}) upon customer payment`,
          companyId: linkedCompanyId,
          customerName,
          franchiseeId,
          franchiseeName,
        },
        {
          lineNumber: 4,
          accountCode: '1110',
          accountName: 'Franchisee Payout Clearing',
          accountType: 'Asset',
          debit: 0,
          credit: billTotalIncGst,
          memo: `Commission payout to ${franchiseeName} for Bill #${billId}`,
          companyId: linkedCompanyId,
          customerName,
          franchiseeId,
          franchiseeName,
        }
      );
    }

    const totalPayDebit = Number(payLines.reduce((s, l) => s + l.debit, 0).toFixed(2));
    const totalPayCredit = Number(payLines.reduce((s, l) => s + l.credit, 0).toFixed(2));

    paymentJournalEntry = {
      id: `JE-PAY-${cleanInvoiceId}`,
      entryNumber: `JE-PAY-${cleanInvoiceId}`,
      eventType: 'CUSTOMER_PAYMENT_AND_BILL_SETTLED',
      entryDate: paidAt || nowIso,
      billingMonth,
      linkedInvoiceId: cleanInvoiceId,
      linkedBillId: billId,
      companyId: linkedCompanyId,
      customerId,
      customerName,
      franchiseeId,
      franchiseeName,
      description: `Payment received on Invoice #${cleanInvoiceId} ($${customerInvoiceTotalIncGst.toFixed(2)} inc GST) -> Auto-paid Franchisee Bill #${billId} ($${billTotalIncGst.toFixed(2)} inc GST to ${franchiseeName})`,
      status: 'Posted',
      totalDebit: totalPayDebit,
      totalCredit: totalPayCredit,
      lines: payLines,
      createdAt: paidAt || nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    bill,
    accrualJournalEntry,
    paymentJournalEntry,
  };
}

