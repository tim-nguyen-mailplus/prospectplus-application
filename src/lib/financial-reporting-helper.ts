/**
 * Financial Management Reporting helper module.
 * Provides data aggregation, dimensional grouping, and executive metrics calculations
 * for management reporting.
 */
import { getAustralianPublicHolidays, type HolidayDetail, type AustralianState } from '@/lib/australian-state-holidays';
import type { ManualJournalEntry } from '@/lib/accounting-types';
import { isNonCustomerLineItem } from '@/lib/non-customer-items-types';

const fastNumericCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export interface RawInvoiceData {
  id?: string;
  invoiceDocumentID?: string;
  documentId?: string;
  invoiceDate?: string;
  invoiceTotal?: number | string;
  subtotalExGst?: number | string;
  subtotal?: number | string;
  gstTotal?: number | string;
  gst?: number | string;
  totalIncGst?: number | string;
  invoiceType?: string;
  invoiceStatus?: string;
  status?: string;
  customerId?: string;
  companyId?: string;
  customerEntityId?: string;
  companyDocumentId?: string;
  customerName?: string;
  companyName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  billingAddress?: { state?: string; suburb?: string; postcode?: string };
  companyAddress?: { state?: string; suburb?: string; postcode?: string };
  state?: string;
  linkedBillId?: string;
  linkedBillSubtotalExGst?: number;
  linkedBillTotalIncGst?: number;
  franchisorRetainedExGst?: number;
  commissionRate?: number;
  partnerChannel?: CustomerPartnerChannel;
  companyStatus?: string;
  hasScheduledCancellation?: boolean;
  scheduledCancellationDate?: string;
  cancellationDate?: string;
  includeFuelSurcharge?: boolean;
  fuelSurchargePercent?: number;
  fuelSurchargeAmount?: number;
  items?: Array<{
    service?: string;
    item?: string;
    itemName?: string;
    itemId?: string;
    itemCode?: string;
    description?: string;
    rate?: number;
    qty?: number;
    quantity?: number;
    totalAmount?: number;
    amount?: number;
  }>;
}

export interface RawFranchiseeBillData {
  id: string;
  billNumber?: string;
  linkedInvoiceId?: string;
  linkedInvoiceDocId?: string;
  linkedInvoiceDocumentId?: string;
  linkedCompanyId?: string;
  customerId?: string;
  customerName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  franchiseeDefaultCommissionRate?: number;
  commissionRatePercent?: number;
  billingMonth?: string;
  billDate?: string;
  customerInvoiceSubtotalExGst?: number;
  customerInvoiceGstTotal?: number;
  customerInvoiceTotalIncGst?: number;
  billSubtotalExGst?: number;
  billGstTotal?: number;
  billTotalIncGst?: number;
  franchisorRetainedExGst?: number;
  franchisorEffectiveMarginPercent?: number;
  status?: string;
  customerInvoiceStatus?: string;
  lines?: Array<{
    itemId?: string;
    itemCode?: string;
    itemName?: string;
    service?: string;
    item?: string;
    qty?: number;
    quantity?: number;
    rate?: number;
    amount?: number;
    customerUnitRate?: number;
    customerLineTotalExGst?: number;
    customerAmountExGst?: number;
    billUnitRate?: number;
    billLineTotalExGst?: number;
    franchisorRetainedExGst?: number;
    revenueAccountName?: string;
  }>;
  lineItems?: Array<Record<string, any>>;
}

export interface FuelSurchargeMetrics {
  totalFuelSurchargeExGst: number;
  totalFuelSurchargeGst: number;
  totalFuelSurchargeIncGst: number;
  serviceRevenueWithFuelExGst: number;
  serviceRevenueWithFuelIncGst: number;
  serviceRevenueWithoutFuelExGst: number;
  serviceRevenueWithoutFuelIncGst: number;
  fuelSurchargeEffectiveRatePercent: number;
  serviceInvoicesWithFuelCount: number;
  totalServiceInvoicesCount: number;
}

export interface FinancialSummaryKPIs {
  totalInvoicedExGst: number;
  totalInvoicedGst: number;
  totalInvoicedIncGst: number;
  grossInvoicedExGst?: number;
  totalCreditMemosExGst?: number;
  totalCreditMemosIncGst?: number;
  totalCommissionExGst: number;
  totalCommissionGst: number;
  totalCommissionIncGst: number;
  grossCommissionExGst?: number;
  totalBillCreditsExGst?: number;
  totalBillCreditsIncGst?: number;
  franchisorRetainedExGst: number;
  franchisorEffectiveMarginPercent: number;
  averageInvoiceValueExGst: number;
  totalInvoicesCount: number;
  paidInvoicesCount: number;
  awaitingInvoicesCount: number;
  collectionRatePercent: number;
  debtorDays?: number | null;
  outstandingDebtIncGst?: number;
  rolling12MonthsRevenueIncGst?: number;
  fuelSurcharge?: FuelSurchargeMetrics;
  topFranchisee: {
    id: string;
    name: string;
    totalInvoicedExGst: number;
    totalCommissionExGst: number;
    shareOfTotalPercent: number;
    invoicesCount: number;
  } | null;
}

export interface FranchiseeBreakdownRow {
  franchiseeId: string;
  franchiseeName: string;
  state: string;
  invoicesCount: number;
  uniqueCompaniesCount: number;
  customerInvoicedExGst: number;
  customerInvoicedIncGst: number;
  commissionExGst: number;
  commissionIncGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  averageCommissionRatePercent: number;
  shareOfTotalPercent: number;
}

export interface StateBreakdownRow {
  state: string;
  invoicesCount: number;
  uniqueCompaniesCount: number;
  customerInvoicedExGst: number;
  commissionExGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  shareOfTotalPercent: number;
}

export interface ServiceLineBreakdownRow {
  serviceName: string;
  category: string;
  quantity: number;
  uniqueCompaniesCount: number;
  averageUnitRate: number;
  totalBilledExGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
}

export interface InvoiceTypeBreakdownRow {
  invoiceType: string;
  invoicesCount: number;
  totalInvoicedExGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
}

export type CustomerPartnerChannel = 'Secure Cash' | 'NeoPost' | 'Iron Mountain' | 'Dashback' | 'Standard (BAU)';

export interface PartnerChannelBreakdownRow {
  channel: CustomerPartnerChannel;
  customersCount: number;
  invoicesCount: number;
  totalInvoicedExGst: number;
  totalInvoicedIncGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
}

export interface CustomerLedgerInvoiceRow {
  id: string;
  documentId: string;
  invoiceDate: string; // normalized YYYY-MM-DD when parseable, else raw string
  invoiceType: string;
  status: string;
  isPaid: boolean;
  subtotalExGst: number;
  gstAmount: number;
  totalIncGst: number;
  commissionExGst: number;
  retainedExGst: number;
  franchiseeName: string;
}

export interface CustomerBreakdownRow {
  customerId: string;
  customerEntityId?: string;
  companyDocumentId?: string;
  customerName: string;
  partnerChannel: CustomerPartnerChannel;
  companyStatus?: string;
  hasScheduledCancellation?: boolean;
  scheduledCancellationDate?: string;
  cancellationDate?: string;
  lastInvoiceDate?: string;
  state: string;
  franchiseeName: string;
  invoicesCount: number;
  totalInvoicedExGst: number;
  totalCommissionExGst: number;
  franchisorRetainedExGst: number;
  marginPercent: number;
  shareOfTotalPercent: number;
  debtorDays?: number | null;
  outstandingDebtIncGst?: number;
  rolling12MonthsRevenueIncGst?: number;
  invoices: CustomerLedgerInvoiceRow[];
}

export interface RawCreditMemoData {
  id: string;
  creditMemoInternalId?: string;
  creditMemoNumber: string;
  creditDate: string; // YYYY-MM-DD
  creditMonth?: string;
  invoiceInternalId?: string;
  invoiceDocumentNumber?: string;
  linkedInvoiceId?: string;
  linkedCompanyId?: string;
  customerInternalId?: string;
  companyName?: string;
  franchiseeId?: string;
  franchiseeName?: string;
  state?: string;
  partnerChannel?: CustomerPartnerChannel;
  companyStatus?: string;
  hasScheduledCancellation?: boolean;
  commissionRate?: number;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  creditType?: 'Full' | 'Partial' | string;
  lines?: Array<{
    lineNumber?: number;
    itemName?: string;
    itemRate?: number;
    quantity?: number;
    amountExGst?: number;
    taxItem?: string;
    gstAmount?: number;
    amountIncGst?: number;
  }>;
  linkedBillCreditIds?: string[];
  source?: string;
}

export interface PnLLedgerTotals {
  invoicesCount: number;
  creditMemosCount: number;
  journalsCount?: number;
  grossSubtotalExGst: number;
  grossGstAmount: number;
  grossTotalIncGst: number;
  grossCommissionExGst: number;
  grossRetainedExGst: number;
  creditMemosExGst: number;
  creditMemosGstAmount: number;
  creditMemosIncGst: number;
  creditMemosCommissionExGst: number;
  creditMemosRetainedExGst: number;
  journalsNetExGst?: number;
  subtotalExGst: number;
  gstAmount: number;
  totalIncGst: number;
  commissionExGst: number;
  retainedExGst: number;
  lineItemsCount: number;
}

export interface PnLLedgerResult {
  selectedMonth: string;
  rows: InvoiceLedgerRow[];
  totals: PnLLedgerTotals;
}

export interface InvoiceLineItemDetail {
  itemName: string;
  itemCode?: string;
  category: string;
  qty: number;
  unitRateExGst: number;
  lineTotalExGst: number;
  commissionTotalExGst: number;
  retainedExGst: number;
  isCreditMemo?: boolean;
  isJournal?: boolean;
  debit?: number;
  credit?: number;
  memo?: string;
}

export interface InvoiceLedgerRow {
  entryType?: 'invoice' | 'credit_memo' | 'journal';
  linkedInvoiceId?: string;
  linkedInvoiceDocumentId?: string;
  journalMemo?: string;
  totalDebit?: number;
  totalCredit?: number;
  id: string;
  documentId: string;
  invoiceDate: string; // normalized YYYY-MM-DD when parseable, else raw string (or creditDate for credit memos)
  customerId: string;
  customerName: string;
  state: string;
  franchiseeName: string;
  invoiceType: string;
  status: string;
  isPaid: boolean;
  subtotalExGst: number;
  gstAmount: number;
  totalIncGst: number;
  commissionExGst: number;
  retainedExGst: number;
  marginPercent: number;
  lineItemsCount: number;
  lineItems: InvoiceLineItemDetail[];
}

export interface CustomerPortfolioSummary {
  totalCustomersCount: number;
  top10ConcentrationPercent: number; // percentage of total revenue held by top 10 accounts
  top20ConcentrationPercent: number;
  averageSpendPerCustomerExGst: number;
  medianSpendPerCustomerExGst: number;
  singleInvoiceCustomersCount: number;
  recurringCustomersCount: number;
  recurringPercentage: number;
}

export interface VarianceMetric {
  current: number;
  prior: number;
  delta: number;
  percentDelta: number;
  favorable: boolean;
}

export interface AccountMovementItem {
  customerId: string;
  customerName: string;
  partnerChannel: CustomerPartnerChannel;
  state: string;
  currentInvoicedExGst: number;
  priorInvoicedExGst: number;
  deltaExGst: number;
  percentDelta: number;
  status: 'new' | 'expanding' | 'contracting' | 'churned' | 'stable';
}

export interface PeriodComparisonReport {
  mode: 'mom' | 'qoq' | 'yoy';
  baselinePeriodLabel: string;
  currentPeriodLabel: string;
  revenueExGst: VarianceMetric;
  revenueIncGst: VarianceMetric;
  commissionsExGst: VarianceMetric;
  retainedMarginExGst: VarianceMetric;
  effectiveMarginPercent: {
    current: number;
    prior: number;
    deltaBps: number; // basis points delta
    favorable: boolean;
  };
  invoicesCount: VarianceMetric;
  activeCustomersCount: VarianceMetric;
  averageInvoiceValueExGst: VarianceMetric;
  topExpandingAccounts: AccountMovementItem[];
  topContractingAccounts: AccountMovementItem[];
}

export interface QuarterlyTrendRow {
  quarter: string; // e.g. '2026-Q4'
  label: string; // e.g. 'Q4 2026'
  invoicedExGst: number;
  commissionExGst: number;
  retainedExGst: number;
  marginPercent: number;
  invoicesCount: number;
  customersCount: number;
  qoqGrowthPercent: number;
}

export interface YearlyTrendRow {
  year: string; // e.g. '2026'
  label: string; // e.g. 'FY 2026'
  invoicedExGst: number;
  commissionExGst: number;
  retainedExGst: number;
  marginPercent: number;
  invoicesCount: number;
  yoyGrowthPercent: number;
}

export interface MonthlyTrendRow {
  month: string;
  label: string;
  invoicedExGst: number;
  commissionExGst: number;
  retainedExGst: number;
  marginPercent: number;
  invoicesCount: number;
}

export interface StateWorkingDaysSummary {
  state: string; // 'NSW', 'VIC', 'QLD', etc.
  invoicesCount: number;
  customersCount: number;
  totalInvoicedExGst: number;
  totalInvoicedIncGst: number;
  commissionExGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  calendarDays: number;
  workingDays: number;
  publicHolidaysCount: number;
  publicHolidays: Array<{ date: string; name: string }>;
  avgDailyRevenueExGst: number;
  avgDailyRevenueIncGst: number;
  avgDailyRevenuePerCustomerExGst: number;
  avgDailyRevenuePerCustomerIncGst: number;
  avgDailyCommissionExGst: number;
  avgDailyRetainedExGst: number;
}

export interface CustomerDailyAverageSummary {
  customerId: string;
  customerName: string;
  state: string;
  invoicesCount: number;
  totalInvoicedExGst: number;
  totalInvoicedIncGst: number;
  commissionExGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  workingDays: number;
  avgDailyRevenueExGst: number;
  avgDailyRevenueIncGst: number;
  avgDailyRevenuePerCustomerExGst: number;
  avgDailyRevenuePerCustomerIncGst: number;
  avgDailyCommissionExGst: number;
  avgDailyRetainedExGst: number;
}

export interface DailyRevenueRow {
  date: string; // 'YYYY-MM-DD'
  dayLabel: string; // e.g. 'Sat, 31 Oct'
  dayOfWeek: string; // 'Monday', 'Tuesday', etc.
  isWeekend: boolean;
  isWorkingDay: boolean;
  isPublicHoliday: boolean;
  publicHolidayNames?: string[];
  publicHolidayStates?: string[];
  invoicesCount: number;
  customersCount: number;
  customerInvoicedExGst: number;
  customerInvoicedGst: number;
  customerInvoicedIncGst: number;
  commissionExGst: number;
  franchisorRetainedExGst: number;
  effectiveMarginPercent: number;
  shareOfPeriodPercent: number;
}

export interface DailyRevenueSummary {
  totalCalendarDays: number;
  totalWorkingDays: number;
  totalDaysWithRevenue: number;
  totalCustomersCount: number;
  averageDailyRevenueExGst: number;
  averageDailyRevenueIncGst: number;
  averageDailyRevenuePerCustomerExGst: number;
  averageDailyRevenuePerCustomerIncGst: number;
  averageDailyCommissionExGst: number;
  averageDailyRetainedExGst: number;
  averageDailyEffectiveMarginPercent: number;
  peakDay: {
    date: string;
    dayLabel: string;
    invoicedExGst: number;
    invoicesCount: number;
  } | null;
  lowestDay: {
    date: string;
    dayLabel: string;
    invoicedExGst: number;
    invoicesCount: number;
  } | null;
  weekdayRevenueExGst: number;
  weekendRevenueExGst: number;
  weekdayPercentage: number;
  stateWorkingDays: StateWorkingDaysSummary[];
  customerDailyAverages: CustomerDailyAverageSummary[];
}

export interface FranchiseeOption {
  franchiseeId: string;
  franchiseeName: string;
  state: string;
  invoicesCount?: number;
}

export interface FinancialReportPayload {
  selectedMonth: string;
  availableMonths: string[];
  availableFranchisees: FranchiseeOption[];
  availableCompanyStatuses?: string[];
  hasUnknownCompanyStatus?: boolean;
  availableCustomers?: Array<{ customerId: string; customerName: string }>;
  availableInvoiceTypes?: string[];
  kpis: FinancialSummaryKPIs;
  periodComparison?: PeriodComparisonReport | null;
  fuelSurchargeMetrics: FuelSurchargeMetrics;
  fuelSurchargeMode: 'with_fuel' | 'without_fuel';
  byFranchisee: FranchiseeBreakdownRow[];
  byState: StateBreakdownRow[];
  byService: ServiceLineBreakdownRow[];
  byInvoiceType: InvoiceTypeBreakdownRow[];
  byCustomer: CustomerBreakdownRow[]; // FULL list of all customers without 50 truncation
  invoicesLedger: InvoiceLedgerRow[];
  customerPortfolio: CustomerPortfolioSummary;
  byPartnerChannel: PartnerChannelBreakdownRow[];
  dailyRevenue: DailyRevenueRow[];
  dailyRevenueSummary: DailyRevenueSummary;
  monthlyTrends: MonthlyTrendRow[];
  quarterlyTrends: QuarterlyTrendRow[];
  yearlyTrends: YearlyTrendRow[];
  executiveCommentary: string[];
  pnlSummary?: PnLLedgerResult['totals'];
  generatedAt: string;
}

export interface FilterOptions {
  month?: string; // 'YYYY-MM', comma-separated 'YYYY-MM,YYYY-MM', or 'all'
  months?: string[]; // explicit multi-select months ['2026-09', '2026-10']
  startDate?: string; // custom date range start ('YYYY-MM-DD')
  endDate?: string; // custom date range end ('YYYY-MM-DD')
  state?: string | string[]; // 'all' or 'NSW' or ['NSW', 'VIC'] or 'NSW,VIC'
  franchiseeId?: string | string[]; // 'all' or id/name or ['FRAN-1', 'FRAN-2'] or 'FRAN-1,FRAN-2'
  customerId?: string | string[]; // 'all' or specific customerId(s) / name(s)
  invoiceType?: string | string[]; // 'all' or 'Service', 'MP Products', etc.
  status?: string | string[]; // 'all', 'paid', 'awaiting'
  partnerChannel?: string | string[]; // 'all' or 'Secure Cash', 'NeoPost', 'Iron Mountain', 'Dashback', 'Standard (BAU)'
  companyStatus?: string | string[]; // 'all', '__unknown__', or specific company status(es)
  scheduledCancellation?: string | string[]; // 'all', 'scheduled', 'none'
  comparisonMode?: 'none' | 'mom' | 'qoq' | 'yoy'; // comparison mode for variance analysis
  fuelSurchargeMode?: 'with_fuel' | 'without_fuel';
  trendMonths?: string[]; // optional explicit list of YYYY-MM months to zero-fill in monthlyTrends
  includeInvoices?: boolean; // when false, omits raw invoicesLedger & byCustomer[].invoices for lean overview payloads
  servicesCatalog?: any[]; // optional catalog of services, surcharges & fees, and non-customer items for commission model lookup
}

/**
 * Parses a single or multi-select filter value into a lowercase Set of matched strings.
 * Returns null if the filter represents 'all', empty, or unset (meaning no filtering applied).
 */
export function parseMultiSelectSet(value?: string | string[]): Set<string> | null {
  if (!value) return null;
  const items = Array.isArray(value) ? value : value.split(',');
  const normalized = new Set<string>();
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase() === 'all') {
      return null;
    }
    normalized.add(trimmed.toLowerCase());
  }
  return normalized.size > 0 ? normalized : null;
}

/**
 * Normalizes Australian state strings to standard codes.
 */
export function normalizeState(rawState?: string): string {
  if (!rawState) return 'Other / National';
  const s = rawState.trim().toUpperCase();
  if (['NSW', 'NEW SOUTH WALES'].includes(s)) return 'NSW';
  if (['VIC', 'VICTORIA'].includes(s)) return 'VIC';
  if (['QLD', 'QUEENSLAND'].includes(s)) return 'QLD';
  if (['WA', 'WESTERN AUSTRALIA'].includes(s)) return 'WA';
  if (['SA', 'SOUTH AUSTRALIA'].includes(s)) return 'SA';
  if (['TAS', 'TASMANIA'].includes(s)) return 'TAS';
  if (['ACT', 'AUSTRALIAN CAPITAL TERRITORY'].includes(s)) return 'ACT';
  if (['NT', 'NORTHERN TERRITORY'].includes(s)) return 'NT';
  return s.length <= 4 ? s : 'Other';
}

/**
 * Normalizes invoice type string.
 */
export function normalizeInvoiceType(raw?: string): string {
  const t = String(raw || '').trim().toLowerCase();
  if (t.includes('product') || t.includes('consumable') || t.includes('satchel')) {
    return 'MP Products';
  }
  if (t.includes('service') || t === 'express' || t === 'postal') {
    return 'Service';
  }
  if (t === 'standard' || t === 'default') {
    return 'Standard';
  }
  return raw && raw !== '- None -' ? raw.trim() : 'Service';
}

export interface BillLookup {
  byId: Map<string, RawFranchiseeBillData>;
  byInvoiceKey: Map<string, RawFranchiseeBillData>;
}

function normalizeInvoiceLookupKeys(raw: unknown): string[] {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  const keys = [s, s.toLowerCase()];
  if (/^inv/i.test(s)) {
    const stripped = s.replace(/^inv/i, '').trim();
    if (stripped) {
      keys.push(stripped, stripped.toLowerCase());
    }
  } else if (/^\d+$/.test(s)) {
    keys.push(`INV${s}`, `inv${s}`);
  }
  return keys;
}

/**
 * Indexes franchisee bills by their bill ID and all linked invoice identifiers
 * (linkedInvoiceDocId, linkedInvoiceId, linkedInvoiceDocumentId) for reliable lookup.
 */
export function buildBillLookup(bills: RawFranchiseeBillData[]): BillLookup {
  const byId = new Map<string, RawFranchiseeBillData>();
  const byInvoiceKey = new Map<string, RawFranchiseeBillData>();

  for (const b of bills) {
    if (b.id) {
      byId.set(String(b.id).trim(), b);
    }
    const rawKeys = [
      b.linkedInvoiceDocId,
      b.linkedInvoiceId,
      b.linkedInvoiceDocumentId,
    ];
    for (const rk of rawKeys) {
      for (const k of normalizeInvoiceLookupKeys(rk)) {
        if (!byInvoiceKey.has(k)) {
          byInvoiceKey.set(k, b);
        }
      }
    }
  }

  return { byId, byInvoiceKey };
}

/**
 * Finds the linked franchisee bill for an invoice, checking inv.linkedBillId first
 * and then matching inv.id, inv.invoiceDocumentID, or inv.documentId.
 */
export function findLinkedBillForInvoice(
  inv: RawInvoiceData,
  lookup: BillLookup
): RawFranchiseeBillData | undefined {
  if (inv.linkedBillId) {
    const byBillId = lookup.byId.get(String(inv.linkedBillId).trim());
    if (byBillId) return byBillId;
  }
  const candidates = [inv.id, inv.invoiceDocumentID, inv.documentId];
  for (const c of candidates) {
    for (const k of normalizeInvoiceLookupKeys(c)) {
      const match = lookup.byInvoiceKey.get(k);
      if (match) return match;
    }
  }
  return undefined;
}

function toFiniteNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Computes franchisee commission (ex GST) for a single invoice or credit memo line item
 * using the service catalog's `partnerCommissionModel` and `partnerCommissionRate`.
 */
export function computeLineCommissionFromCatalog(
  line: {
    itemId?: any;
    itemCode?: any;
    itemName?: any;
    service?: any;
    amountExGst?: any;
    totalAmount?: any;
    amount?: any;
    qty?: any;
    quantity?: any;
    rate?: any;
    itemRate?: any;
  },
  franchiseeDefaultRatio: number,
  servicesCatalog?: any[]
): number {
  const qty = Math.abs(Number(line.qty ?? line.quantity ?? 1)) || 1;
  const rawTotal =
    line.amountExGst !== undefined && line.amountExGst !== null
      ? Number(line.amountExGst)
      : line.totalAmount !== undefined && line.totalAmount !== null
        ? Number(line.totalAmount)
        : line.amount !== undefined && line.amount !== null
          ? Number(line.amount)
          : qty * Number(line.rate ?? line.itemRate ?? 0);
  const lineEx = Math.abs(isNaN(rawTotal) ? 0 : rawTotal);
  if (lineEx <= 0) return 0;

  const itemId = String(line.itemId || '').trim();
  const itemCode = String(line.itemCode || '').trim();
  const itemName = String(line.itemName || line.service || itemCode || '').trim();

  if (isNonCustomerLineItem(itemName) || isNonCustomerLineItem(itemCode)) {
    return 0;
  }

  if (!servicesCatalog || servicesCatalog.length === 0) {
    return Math.round(lineEx * franchiseeDefaultRatio * 100) / 100;
  }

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

  const model = String(matchedService?.partnerCommissionModel || '').trim();
  if (!model || model === '- New -') {
    return Math.round(lineEx * franchiseeDefaultRatio * 100) / 100;
  }

  switch (model) {
    case 'No Franchisee Commission':
      return 0;
    case '100% Franchisee Commission':
      return Math.round(lineEx * 100) / 100;
    case 'Unit Rate - Item Defined': {
      const unitDollar = Number(matchedService?.partnerCommissionRate ?? 0);
      const safeUnit = isNaN(unitDollar) ? 0 : Math.max(0, unitDollar);
      return Math.round(qty * safeUnit * 100) / 100;
    }
    case 'Percentage of Sales - Item Defined': {
      const rawPct = Number(matchedService?.partnerCommissionRate ?? 0);
      const pctDecimal =
        !isNaN(rawPct) && rawPct > 0
          ? rawPct > 1
            ? rawPct / 100
            : rawPct
          : franchiseeDefaultRatio;
      return Math.round(lineEx * pctDecimal * 100) / 100;
    }
    case 'Percentage of Sales - Franchisee Defined':
    default:
      return Math.round(lineEx * franchiseeDefaultRatio * 100) / 100;
  }
}

/**
 * Resolves customer invoice subtotal/GST/total and franchisee commission from the linked bill
 * (when present) or explicit invoice fields, falling back to catalog commission models
 * or 10% GST / 70% commission only if absent.
 */
export function resolveInvoiceAmounts(
  inv: RawInvoiceData,
  linkedBill?: RawFranchiseeBillData,
  servicesCatalog?: any[]
): {
  totalInc: number;
  subtotalEx: number;
  gstAmt: number;
  commEx: number;
  commInc: number;
  retainedEx: number;
} {
  const totalInc = Number(inv.invoiceTotal ?? inv.totalIncGst ?? 0);
  const explicitInvSubtotalEx = toFiniteNumber(inv.subtotalExGst) ?? toFiniteNumber(inv.subtotal);
  const explicitInvGst = toFiniteNumber(inv.gstTotal) ?? toFiniteNumber(inv.gst);

  const subtotalEx =
    explicitInvSubtotalEx ??
    toFiniteNumber(linkedBill?.customerInvoiceSubtotalExGst) ??
    (explicitInvGst !== undefined
      ? Math.max(0, totalInc - explicitInvGst)
      : totalInc > 0
        ? totalInc / 1.1
        : 0);

  const gstAmt =
    explicitInvGst ??
    toFiniteNumber(linkedBill?.customerInvoiceGstTotal) ??
    Math.max(0, totalInc - subtotalEx);

  let commEx = 0;
  const billSubEx = toFiniteNumber(linkedBill?.billSubtotalExGst);
  const invLinkedSubEx = toFiniteNumber(inv.linkedBillSubtotalExGst);

  if (billSubEx !== undefined) {
    commEx = billSubEx;
  } else if (invLinkedSubEx !== undefined) {
    commEx = invLinkedSubEx;
  } else {
    const rate =
      inv.commissionRate !== undefined && inv.commissionRate > 0
        ? inv.commissionRate > 1
          ? inv.commissionRate / 100
          : inv.commissionRate
        : 0.70;
    if (servicesCatalog && servicesCatalog.length > 0 && Array.isArray(inv.items) && inv.items.length > 0) {
      const itemsAreExGst = areInvoiceItemsExGst(inv);
      const rawLineSum = inv.items.reduce((sum, item) => {
        const lineComm = computeLineCommissionFromCatalog(item, rate, servicesCatalog);
        return sum + (itemsAreExGst ? lineComm : lineComm / 1.1);
      }, 0);
      commEx = Math.round(rawLineSum * 100) / 100;
    } else {
      commEx = Math.round(subtotalEx * rate * 100) / 100;
    }
  }

  const commInc = toFiniteNumber(linkedBill?.billTotalIncGst) ?? commEx * 1.1;
  const retainedEx =
    toFiniteNumber(linkedBill?.franchisorRetainedExGst) ?? Math.max(0, subtotalEx - commEx);

  return { totalInc, subtotalEx, gstAmt, commEx, commInc, retainedEx };
}

/**
 * Determines whether the line items in an invoice are priced Ex GST or Inc GST.
 * Compares the sum of items against invoiceTotal vs invoiceTotal / 1.1.
 */
export function areInvoiceItemsExGst(inv: RawInvoiceData): boolean {
  if (!Array.isArray(inv.items) || inv.items.length === 0) return true;
  const totalInc = Number(inv.invoiceTotal ?? inv.totalIncGst ?? 0);
  if (totalInc <= 0) return true;
  const explicitGst = toFiniteNumber(inv.gstTotal) ?? toFiniteNumber(inv.gst);
  if (explicitGst === 0) return true;
  const explicitSub = toFiniteNumber(inv.subtotalExGst) ?? toFiniteNumber(inv.subtotal);
  if (explicitSub !== undefined && Math.abs(explicitSub - totalInc) < 0.02) {
    return true;
  }
  const itemsSum = inv.items.reduce((acc, it) => acc + Number(it.totalAmount ?? it.amount ?? (Number(it.qty || 1) * Number(it.rate || 0))), 0);
  const subtotalEx = totalInc / 1.1;
  const diffFromInc = Math.abs(itemsSum - totalInc);
  const diffFromEx = Math.abs(itemsSum - subtotalEx);
  return diffFromEx < diffFromInc;
}

/**
 * Checks whether an invoice line item represents a Fuel Surcharge.
 */
export function isFuelSurchargeItem(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const id = String(item.itemId || item.id || '').toLowerCase().trim();
  const code = String(item.itemCode || item.code || '').toLowerCase().trim();
  const name = String(
    item.service ||
    item.itemName ||
    item.item ||
    item.name ||
    item.description ||
    item.memo ||
    item.serviceName ||
    ''
  )
    .toLowerCase()
    .trim();

  return (
    id === 'fuel_surcharge' ||
    id.includes('fuel_surcharge') ||
    code === 'fuel_surcharge' ||
    code.includes('fuel_surcharge') ||
    name.includes('fuel surcharge') ||
    name.includes('fuel levy') ||
    name.includes('fuel index')
  );
}

/**
 * Extracts and calculates the fuel surcharge components for an invoice.
 * Inspects line items first, falling back to header fields (fuelSurchargeAmount / fuelSurchargePercent).
 */
export function extractInvoiceFuelSurcharge(inv: RawInvoiceData): {
  hasFuelSurcharge: boolean;
  fuelSurchargeExGst: number;
  fuelSurchargeGst: number;
  fuelSurchargeIncGst: number;
  fuelSurchargePercent: number;
} {
  let fuelEx = 0;
  let fuelPct = Number(inv.fuelSurchargePercent || 0);
  const itemsAreEx = areInvoiceItemsExGst(inv);

  // 1. Inspect line items
  if (Array.isArray(inv.items) && inv.items.length > 0) {
    for (const it of inv.items) {
      if (isFuelSurchargeItem(it)) {
        const amt = Number(it.totalAmount ?? it.amount ?? (Number(it.qty || 1) * Number(it.rate || 0)));
        if (amt > 0) {
          fuelEx += itemsAreEx ? amt : (amt / 1.1);
        }
      }
    }
  }

  // 2. Fall back to header fields if not found in lines
  if (fuelEx === 0 && (inv.includeFuelSurcharge || Number(inv.fuelSurchargeAmount || 0) > 0)) {
    const headerAmt = Number(inv.fuelSurchargeAmount || 0);
    if (headerAmt > 0) {
      fuelEx = headerAmt;
    }
  }

  // Calculate effective rate % if missing and subtotal exists
  const totalInc = Number(inv.invoiceTotal || 0);
  const subtotal = totalInc > 0 ? totalInc / 1.1 : 0;
  if (fuelEx > 0 && fuelPct === 0 && subtotal > fuelEx) {
    fuelPct = Math.round((fuelEx / (subtotal - fuelEx)) * 10000) / 100;
  }

  const fuelGst = Math.round(fuelEx * 0.10 * 100) / 100;
  const fuelInc = Math.round((fuelEx + fuelGst) * 100) / 100;

  return {
    hasFuelSurcharge: fuelEx > 0,
    fuelSurchargeExGst: Math.round(fuelEx * 100) / 100,
    fuelSurchargeGst: fuelGst,
    fuelSurchargeIncGst: fuelInc,
    fuelSurchargePercent: fuelPct,
  };
}

/**
 * Categorizes a service line name.
 */
export function categorizeServiceLine(serviceName: string): string {
  const s = serviceName.toLowerCase();
  if (s.includes('fuel') || s.includes('surcharge') || s.includes('levy')) return 'Fuel Surcharge';
  if (s.includes('express') || s.includes('courier') || s.includes('air')) return 'Express Courier';
  if (s.includes('parcel') || s.includes('lodgement') || s.includes('drop')) return 'Parcel Logistics';
  if (s.includes('mail') || s.includes('postal') || s.includes('dx') || s.includes('po box')) return 'Mail Services';
  if (s.includes('freight') || s.includes('pallet') || s.includes('heavy')) return 'Freight';
  if (s.includes('satchel') || s.includes('box') || s.includes('tape') || s.includes('label')) return 'Products & Packaging';
  return 'Other Services';
}

const IRON_MOUNTAIN_COMPANY_IDS = new Set(['1868658']);

/**
 * Resolves the partner program / customer channel for an account or invoice:
 * - Secure Cash
 * - NeoPost
 * - Iron Mountain
 * - Dashback
 * - Standard (BAU)
 */
export function resolveCustomerPartnerChannel(
  company: any = {},
  invoiceData: any = {}
): CustomerPartnerChannel {
  const candidateCompanyIds = [
    company.id,
    company.companyId,
    company.customerId,
    company.internalId,
    company.internalid,
    company.customerEntityId,
    company.entityId,
    invoiceData.companyId,
    invoiceData.customerId,
    invoiceData.parentCompanyId,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const isIronMountainCompanyId = candidateCompanyIds.some((id) =>
    IRON_MOUNTAIN_COMPANY_IDS.has(id)
  );
  const compName = String(
    company.companyName || company.name || invoiceData.companyName || invoiceData.customerName || ''
  )
    .toLowerCase()
    .trim();
  const invName = String(invoiceData.companyName || invoiceData.customerName || '')
    .toLowerCase()
    .trim();
  const rawType = String(company.accountType || invoiceData.accountType || '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  const specType = String(company.specialCustomerType || invoiceData.specialCustomerType || '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  const bucket = String(company.bucket || company.leadBucket || '')
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  const source = String(
    company.source || company.leadSource || invoiceData.source || invoiceData.leadSource || ''
  )
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  const campaign = String(
    company.campaign || company.campaignName || invoiceData.campaign || invoiceData.campaignName || ''
  )
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  const scfNumber = String(company.scfNumber || company.signedScfNumber || '').toLowerCase().trim();

  // Check invoice / credit memo items / services
  const items = invoiceData.items || invoiceData.lines || [];
  const hasCounterBankingItem = items.some((it: any) => {
    const s = String(it.service || it.item || it.itemName || it.description || '')
      .toLowerCase()
      .replace(/\s*:\s*/g, ':')
      .trim();
    return s.startsWith('counter banking');
  });
  const hasIronMountainService = items.some((it: any) => {
    const s = String(it.service || it.item || it.itemName || '').toLowerCase();
    return s.includes('iron mountain') || s.startsWith('im -') || s.startsWith('im-');
  });
  const hasNeopostPackageItem = items.some((it: any) => {
    const s = String(it.service || it.item || it.itemName || it.description || '')
      .toLowerCase()
      .trim();
    return s.startsWith('neopost package:');
  });

  // 1. Secure Cash Check
  // Only companies prefixed with "SC -" and invoices/credit memos with a Counter Banking line item
  // ("Counter Banking", "Counter Banking: Petty Cash", or "Counter Banking > 10 bags")
  if (compName.startsWith('sc -') && hasCounterBankingItem) {
    return 'Secure Cash';
  }

  // 2. NeoPost Check
  // Only companies prefixed with "NP -" and invoices with a line item starting with "Neopost Package:"
  if (compName.startsWith('np -') && hasNeopostPackageItem) {
    return 'NeoPost';
  }

  // 3. Iron Mountain Check
  if (
    isIronMountainCompanyId ||
    specType === 'iron mountain' ||
    rawType === 'iron mountain' ||
    rawType === 'ironmountain' ||
    rawType === 'im' ||
    bucket === 'iron_mountain' ||
    bucket === 'ironmountain' ||
    source.includes('iron mountain') ||
    source.includes('ironmountain') ||
    campaign.includes('iron mountain') ||
    campaign.includes('ironmountain') ||
    compName.startsWith('im -') ||
    compName.startsWith('im-') ||
    compName.startsWith('[im]') ||
    compName.includes('iron mountain') ||
    compName.includes('ironmountain') ||
    invName.startsWith('im -') ||
    invName.startsWith('im-') ||
    invName.startsWith('[im]') ||
    invName.includes('iron mountain') ||
    invName.includes('ironmountain') ||
    hasIronMountainService
  ) {
    return 'Iron Mountain';
  }

  // 4. Dashback Check
  if (
    specType === 'dashback' ||
    rawType === 'dashback' ||
    bucket === 'dashback' ||
    source.includes('dashback') ||
    campaign.includes('dashback') ||
    compName.startsWith('dashback -') ||
    compName.startsWith('dashback-') ||
    compName.startsWith('[dashback]')
  ) {
    return 'Dashback';
  }

  return 'Standard (BAU)';
}

/**
 * Normalizes a date string (YYYY-MM-DD, YYYY/MM/DD, DD/MM/YYYY, DD-MM-YYYY, or '10 Sept 2026')
 * into ISO 'YYYY-MM-DD' format for reliable chronological sorting and display.
 */
export function normalizeDateIso(dateStr?: string): string {
  if (!dateStr) return '';
  const trimmed = String(dateStr).trim();
  if (!trimmed) return '';

  // ISO: YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // AU: DD/MM/YYYY or DD-MM-YYYY
  const auMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (auMatch) {
    const d = Number(auMatch[1]);
    const m = Number(auMatch[2]);
    const y = Number(auMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Fallback for textual dates like '10 Sept 2026' or '23 Oct 2026'
  const normalizedText = trimmed.replace(/\bSept\b/i, 'Sep');
  const parsed = new Date(normalizedText);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return '';
}

/**
 * Determines whether an invoice is genuinely paid (e.g. 'Paid' or 'Paid In Full')
 * and NOT fully credited by linked credit memos.
 */
export function isPaidStatusWithoutFullCredit(
  inv: RawInvoiceData,
  linkedBill?: RawFranchiseeBillData
): boolean {
  const statuses = [
    inv.invoiceStatus,
    inv.status,
    linkedBill?.customerInvoiceStatus,
    linkedBill?.status,
  ]
    .map((s) => String(s || '').trim().toLowerCase())
    .filter(Boolean);

  if (statuses.some((s) => s === 'credited' || s === 'void' || s === 'voided')) {
    return false;
  }

  const totalInc = Number(inv.invoiceTotal || 0);
  const creditMemoInc = Number((inv as any).creditAmountTotalIncGst || 0);
  if (totalInc > 0 && creditMemoInc >= totalInc - 0.01) {
    return false;
  }

  if (statuses.some((s) => s === 'paid' || s === 'paid in full')) {
    return true;
  }

  if (
    Boolean((inv as any).accountingPaid) &&
    !statuses.some((s) => s === 'open' || s === 'awaiting payment' || s === 'unpaid')
  ) {
    return true;
  }

  return false;
}

/**
 * Extracts month 'YYYY-MM' from invoice or bill date.
 */
export function extractBillingMonth(dateStr?: string): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  // ISO: YYYY-MM-DD
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;

  // DD/MM/YYYY
  const auMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (auMatch) {
    const mm = auMatch[2].padStart(2, '0');
    return `${auMatch[3]}-${mm}`;
  }

  return '';
}

/**
472:  * Formats YYYY-MM into friendly month label (e.g. 'Oct 2026')
473:  */
export function formatMonthLabel(monthIso: string): string {
  if (!monthIso || monthIso === 'all') return 'All Available Periods';

  // Custom date range: 'YYYY-MM-DD..YYYY-MM-DD'
  if (monthIso.includes('..')) {
    const [rawStart, rawEnd] = monthIso.split('..');
    const fmtDate = (iso: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
      const [y, m, d] = iso.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-AU', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    };
    if (rawStart && rawEnd) return `${fmtDate(rawStart)} – ${fmtDate(rawEnd)}`;
    if (rawStart) return `From ${fmtDate(rawStart)}`;
    if (rawEnd) return `Until ${fmtDate(rawEnd)}`;
    return 'Custom Date Range';
  }

  // Multi-select months: '2026-09,2026-10'
  if (monthIso.includes(',')) {
    const parts = monthIso
      .split(',')
      .map((p) => p.trim())
      .filter((p) => /^\d{4}-\d{2}$/.test(p));
    if (parts.length === 0) return monthIso;
    if (parts.length <= 3) {
      return parts.map((p) => formatMonthLabel(p)).join(', ');
    }
    return `${parts.length} Months (${formatMonthLabel(parts[0])} – ${formatMonthLabel(parts[parts.length - 1])})`;
  }

  if (!/^\d{4}-\d{2}$/.test(monthIso)) return monthIso || 'All Available Periods';
  const [year, month] = monthIso.split('-');
  const date = new Date(parseInt(year, 10), parseInt(month, 10) - 1, 1);
  return date.toLocaleString('en-AU', { month: 'short', year: 'numeric' });
}

/**
 * Computes Quarterly rollups (Q1, Q2, Q3, Q4) and QoQ growth from monthly trends.
 */
export function computeQuarterlyTrends(monthlyTrends: MonthlyTrendRow[]): QuarterlyTrendRow[] {
  const qMap = new Map<string, {
    quarter: string;
    label: string;
    invoicedExGst: number;
    commissionExGst: number;
    retainedExGst: number;
    invoicesCount: number;
  }>();

  for (const m of monthlyTrends) {
    const [yearStr, monthStr] = m.month.split('-');
    if (!yearStr || !monthStr) continue;
    const year = parseInt(yearStr, 10);
    const monthNum = parseInt(monthStr, 10);
    const qNum = Math.ceil(monthNum / 3);
    const qKey = `${year}-Q${qNum}`;
    const qLabel = `Q${qNum} ${year}`;

    const curr = qMap.get(qKey) || {
      quarter: qKey,
      label: qLabel,
      invoicedExGst: 0,
      commissionExGst: 0,
      retainedExGst: 0,
      invoicesCount: 0,
    };
    curr.invoicedExGst += m.invoicedExGst;
    curr.commissionExGst += m.commissionExGst;
    curr.retainedExGst += m.retainedExGst;
    curr.invoicesCount += m.invoicesCount;
    qMap.set(qKey, curr);
  }

  const sortedQuarters = Array.from(qMap.values()).sort((a, b) => a.quarter.localeCompare(b.quarter));
  return sortedQuarters.map((q, idx) => {
    const retained = Math.max(0, q.invoicedExGst - q.commissionExGst);
    const marginPct = q.invoicedExGst > 0 ? Math.round((retained / q.invoicedExGst) * 1000) / 10 : 0;
    const prevQ = idx > 0 ? sortedQuarters[idx - 1] : null;
    let growth = 0;
    if (prevQ && prevQ.invoicedExGst > 0) {
      growth = Math.round(((q.invoicedExGst - prevQ.invoicedExGst) / prevQ.invoicedExGst) * 1000) / 10;
    }
    return {
      quarter: q.quarter,
      label: q.label,
      invoicedExGst: Math.round(q.invoicedExGst * 100) / 100,
      commissionExGst: Math.round(q.commissionExGst * 100) / 100,
      retainedExGst: Math.round(retained * 100) / 100,
      marginPercent: marginPct,
      invoicesCount: q.invoicesCount,
      customersCount: 0,
      qoqGrowthPercent: growth,
    };
  });
}

/**
 * Computes Yearly rollups and YoY growth from monthly trends.
 */
export function computeYearlyTrends(monthlyTrends: MonthlyTrendRow[]): YearlyTrendRow[] {
  const yMap = new Map<string, {
    year: string;
    label: string;
    invoicedExGst: number;
    commissionExGst: number;
    retainedExGst: number;
    invoicesCount: number;
  }>();

  for (const m of monthlyTrends) {
    const [yearStr] = m.month.split('-');
    if (!yearStr) continue;
    const yKey = yearStr;
    const yLabel = `FY ${yearStr}`;

    const curr = yMap.get(yKey) || {
      year: yKey,
      label: yLabel,
      invoicedExGst: 0,
      commissionExGst: 0,
      retainedExGst: 0,
      invoicesCount: 0,
    };
    curr.invoicedExGst += m.invoicedExGst;
    curr.commissionExGst += m.commissionExGst;
    curr.retainedExGst += m.retainedExGst;
    curr.invoicesCount += m.invoicesCount;
    yMap.set(yKey, curr);
  }

  const sortedYears = Array.from(yMap.values()).sort((a, b) => a.year.localeCompare(b.year));
  return sortedYears.map((y, idx) => {
    const retained = Math.max(0, y.invoicedExGst - y.commissionExGst);
    const marginPct = y.invoicedExGst > 0 ? Math.round((retained / y.invoicedExGst) * 1000) / 10 : 0;
    const prevY = idx > 0 ? sortedYears[idx - 1] : null;
    let growth = 0;
    if (prevY && prevY.invoicedExGst > 0) {
      growth = Math.round(((y.invoicedExGst - prevY.invoicedExGst) / prevY.invoicedExGst) * 1000) / 10;
    }
    return {
      year: y.year,
      label: y.label,
      invoicedExGst: Math.round(y.invoicedExGst * 100) / 100,
      commissionExGst: Math.round(y.commissionExGst * 100) / 100,
      retainedExGst: Math.round(retained * 100) / 100,
      marginPercent: marginPct,
      invoicesCount: y.invoicesCount,
      yoyGrowthPercent: growth,
    };
  });
}

function matchesCompanyAndCancellationFilters(
  inv: RawInvoiceData,
  companyStatus?: string | string[],
  scheduledCancellation?: string | string[]
): boolean {
  const companyStatusSet = parseMultiSelectSet(companyStatus);
  if (companyStatusSet) {
    const invStatus = String(inv.companyStatus || '').trim();
    if (!invStatus) {
      if (!companyStatusSet.has('__unknown__')) return false;
    } else if (!companyStatusSet.has(invStatus.toLowerCase())) {
      return false;
    }
  }
  const schedSet = parseMultiSelectSet(scheduledCancellation);
  if (schedSet) {
    const matchesScheduled = schedSet.has('scheduled') && Boolean(inv.hasScheduledCancellation);
    const matchesNone = schedSet.has('none') && !inv.hasScheduledCancellation;
    if (!matchesScheduled && !matchesNone) return false;
  }
  return true;
}

function parsePartnerChannelSet(value?: string | string[]): Set<string> | null {
  const rawSet = parseMultiSelectSet(value);
  if (!rawSet) return null;
  const normalized = new Set<string>();
  for (const v of rawSet) {
    normalized.add(v.replace(/[^a-z]/g, ''));
  }
  return normalized;
}

function matchesCustomerSet(inv: RawInvoiceData, selectedCustomersSet: Set<string> | null): boolean {
  if (!selectedCustomersSet) return true;
  const cid = String(inv.customerId || inv.companyId || '').trim().toLowerCase();
  const cname = String(inv.customerName || inv.companyName || '').trim().toLowerCase();
  if (cid && selectedCustomersSet.has(cid)) return true;
  if (cname && selectedCustomersSet.has(cname)) return true;
  for (const target of selectedCustomersSet) {
    if (cname && cname.includes(target)) return true;
  }
  return false;
}

function matchesPaymentStatusSet(isPaid: boolean, selectedStatusesSet: Set<string> | null): boolean {
  if (!selectedStatusesSet) return true;
  if (selectedStatusesSet.has('paid') && isPaid) return true;
  if (selectedStatusesSet.has('awaiting') && !isPaid) return true;
  return false;
}

/**
 * Computes period movement and variance analysis (MoM, QoQ, YoY).
 */
export function computePeriodComparison(
  rawInvoices: RawInvoiceData[],
  bills: RawFranchiseeBillData[],
  franchiseeStateMap: Map<string, string>,
  activeMonth: string,
  availableMonths: string[],
  mode: 'mom' | 'qoq' | 'yoy' = 'mom',
  options: FilterOptions = {}
): PeriodComparisonReport | null {
  const invoices = filterCustomerInvoices(rawInvoices);
  if (invoices.length === 0) return null;

  const billLookup = buildBillLookup(bills);

  // Anchor month determination
  const anchorMonth = (activeMonth && activeMonth !== 'all' && /^\d{4}-\d{2}$/.test(activeMonth))
    ? activeMonth
    : (availableMonths[0] || extractBillingMonth(invoices[0]?.invoiceDate) || '2026-10');

  const [anchorYearStr, anchorMonthStr] = anchorMonth.split('-');
  const anchorYear = parseInt(anchorYearStr, 10);
  const anchorMonthNum = parseInt(anchorMonthStr, 10);

  let currentMonths: string[] = [];
  let baselineMonths: string[] = [];
  let currentLabel = '';
  let baselineLabel = '';

  if (mode === 'mom') {
    currentMonths = [anchorMonth];
    currentLabel = formatMonthLabel(anchorMonth);
    // Prior month calculation
    const priorDate = new Date(anchorYear, anchorMonthNum - 2, 1);
    const priorY = priorDate.getFullYear();
    const priorM = String(priorDate.getMonth() + 1).padStart(2, '0');
    const priorMonthIso = `${priorY}-${priorM}`;
    baselineMonths = [priorMonthIso];
    baselineLabel = formatMonthLabel(priorMonthIso);
  } else if (mode === 'qoq') {
    const qNum = Math.ceil(anchorMonthNum / 3);
    const qStartMonth = (qNum - 1) * 3 + 1;
    currentMonths = [
      `${anchorYear}-${String(qStartMonth).padStart(2, '0')}`,
      `${anchorYear}-${String(qStartMonth + 1).padStart(2, '0')}`,
      `${anchorYear}-${String(qStartMonth + 2).padStart(2, '0')}`,
    ];
    currentLabel = `Q${qNum} ${anchorYear}`;

    const priorQNum = qNum === 1 ? 4 : qNum - 1;
    const priorQYear = qNum === 1 ? anchorYear - 1 : anchorYear;
    const priorQStartMonth = (priorQNum - 1) * 3 + 1;
    baselineMonths = [
      `${priorQYear}-${String(priorQStartMonth).padStart(2, '0')}`,
      `${priorQYear}-${String(priorQStartMonth + 1).padStart(2, '0')}`,
      `${priorQYear}-${String(priorQStartMonth + 2).padStart(2, '0')}`,
    ];
    baselineLabel = `Q${priorQNum} ${priorQYear}`;
  } else if (mode === 'yoy') {
    if (activeMonth === 'all') {
      currentMonths = availableMonths.filter((m) => m.startsWith(String(anchorYear)));
      baselineMonths = availableMonths.filter((m) => m.startsWith(String(anchorYear - 1)));
      currentLabel = `FY ${anchorYear}`;
      baselineLabel = `FY ${anchorYear - 1}`;
    } else {
      currentMonths = [anchorMonth];
      currentLabel = formatMonthLabel(anchorMonth);
      const priorYearMonth = `${anchorYear - 1}-${anchorMonthStr}`;
      baselineMonths = [priorYearMonth];
      baselineLabel = formatMonthLabel(priorYearMonth);
    }
  }

  const selectedStatesSet = parseMultiSelectSet(options.state);
  const selectedFransSet = parseMultiSelectSet(options.franchiseeId);
  const selectedCustomersSet = parseMultiSelectSet(options.customerId);
  const selectedInvoiceTypesSet = parseMultiSelectSet(options.invoiceType);
  const selectedPartnerChannelsSet = parsePartnerChannelSet(options.partnerChannel);
  const selectedStatusesSet = parseMultiSelectSet(options.status);

  const aggregateMonths = (targetMonths: string[]) => {
    const targetSet = new Set(targetMonths);
    let invoicedEx = 0;
    let invoicedInc = 0;
    let commissionEx = 0;
    let invoicesCount = 0;
    const customerMap = new Map<string, {
      customerId: string;
      customerName: string;
      partnerChannel: CustomerPartnerChannel;
      state: string;
      invoicedEx: number;
    }>();

    for (const inv of invoices) {
      const m = extractBillingMonth(inv.invoiceDate);
      if (!m || !targetSet.has(m)) continue;

      const franId = String(inv.franchiseeId || '').trim();
      const franName = String(inv.franchiseeName || '').trim();
      if (selectedFransSet && !selectedFransSet.has(franId.toLowerCase()) && !selectedFransSet.has(franName.toLowerCase())) {
        continue;
      }

      const resolvedState = normalizeState(
        inv.billingAddress?.state || inv.companyAddress?.state || inv.state || franchiseeStateMap.get(franId)
      );
      if (selectedStatesSet && !selectedStatesSet.has(resolvedState.toLowerCase())) {
        continue;
      }

      if (!matchesCustomerSet(inv, selectedCustomersSet)) {
        continue;
      }

      const normType = normalizeInvoiceType(inv.invoiceType);
      if (selectedInvoiceTypesSet && !selectedInvoiceTypesSet.has(normType.toLowerCase())) {
        continue;
      }

      const channel = inv.partnerChannel || 'Standard (BAU)';
      if (selectedPartnerChannelsSet) {
        const current = channel.toLowerCase().replace(/[^a-z]/g, '');
        if (!selectedPartnerChannelsSet.has(current)) continue;
      }

      if (!matchesCompanyAndCancellationFilters(inv, options.companyStatus, options.scheduledCancellation)) {
        continue;
      }

      const linkedBill = findLinkedBillForInvoice(inv, billLookup);
      const isPaid = isPaidStatusWithoutFullCredit(inv, linkedBill);
      if (!matchesPaymentStatusSet(isPaid, selectedStatusesSet)) continue;

      const { totalInc, subtotalEx, commEx } = resolveInvoiceAmounts(inv, linkedBill, options.servicesCatalog);

      const creditMemoEx = Number((inv as any).creditAmountTotalExGst || 0);
      const creditMemoInc = Number((inv as any).creditAmountTotalIncGst || 0);
      const billCreditEx = Number((linkedBill as any)?.billCreditTotalExGst || 0);

      let effectiveSubtotalEx = Math.max(0, subtotalEx - creditMemoEx);
      let effectiveTotalInc = Math.max(0, totalInc - creditMemoInc);
      let effectiveCommEx = Math.max(0, commEx - billCreditEx);

      if (options.fuelSurchargeMode === 'without_fuel') {
        const fuel = extractInvoiceFuelSurcharge(inv);
        if (fuel.hasFuelSurcharge) {
          effectiveSubtotalEx = Math.max(0, effectiveSubtotalEx - fuel.fuelSurchargeExGst);
          effectiveTotalInc = Math.max(0, effectiveTotalInc - fuel.fuelSurchargeIncGst);
          effectiveCommEx = subtotalEx > 0 ? Math.round(effectiveCommEx * (effectiveSubtotalEx / subtotalEx) * 100) / 100 : effectiveCommEx;
        }
      }

      invoicedEx += effectiveSubtotalEx;
      invoicedInc += effectiveTotalInc;
      commissionEx += effectiveCommEx;
      invoicesCount += 1;

      const cid = String(inv.customerId || inv.companyId || 'unassigned');
      const cname = String(inv.customerName || inv.companyName || 'Corporate Client').trim();
      const currCust = customerMap.get(cid) || {
        customerId: cid,
        customerName: cname,
        partnerChannel: (inv.partnerChannel as CustomerPartnerChannel) || 'Standard (BAU)',
        state: resolvedState,
        invoicedEx: 0,
      };
      currCust.invoicedEx += effectiveSubtotalEx;
      customerMap.set(cid, currCust);
    }

    const retainedEx = Math.max(0, invoicedEx - commissionEx);
    const marginPct = invoicedEx > 0 ? Math.round((retainedEx / invoicedEx) * 1000) / 10 : 0;
    const avgInvoiceVal = invoicesCount > 0 ? Math.round((invoicedEx / invoicesCount) * 100) / 100 : 0;

    return {
      invoicedEx: Math.round(invoicedEx * 100) / 100,
      invoicedInc: Math.round(invoicedInc * 100) / 100,
      commissionEx: Math.round(commissionEx * 100) / 100,
      retainedEx: Math.round(retainedEx * 100) / 100,
      marginPct,
      invoicesCount,
      customersCount: customerMap.size,
      avgInvoiceVal,
      customers: customerMap,
    };
  };

  const curr = aggregateMonths(currentMonths);
  const prior = aggregateMonths(baselineMonths);

  const buildMetric = (currVal: number, priorVal: number, isCost: boolean = false): VarianceMetric => {
    const delta = Math.round((currVal - priorVal) * 100) / 100;
    const percentDelta = priorVal > 0 ? Math.round((delta / priorVal) * 1000) / 10 : (currVal > 0 ? 100 : 0);
    const favorable = isCost ? delta <= 0 : delta >= 0;
    return {
      current: currVal,
      prior: priorVal,
      delta,
      percentDelta,
      favorable,
    };
  };

  const deltaBps = Math.round((curr.marginPct - prior.marginPct) * 100);

  // Compute Account Movements (Growth vs Churn Risk)
  const allCustIds = new Set([...Array.from(curr.customers.keys()), ...Array.from(prior.customers.keys())]);
  const accountMovements: AccountMovementItem[] = [];

  for (const cid of Array.from(allCustIds)) {
    const cData = curr.customers.get(cid);
    const pData = prior.customers.get(cid);
    const cEx = cData ? Math.round(cData.invoicedEx * 100) / 100 : 0;
    const pEx = pData ? Math.round(pData.invoicedEx * 100) / 100 : 0;
    const delta = Math.round((cEx - pEx) * 100) / 100;
    const pctDelta = pEx > 0 ? Math.round((delta / pEx) * 1000) / 10 : (cEx > 0 ? 100 : 0);

    let status: 'new' | 'expanding' | 'contracting' | 'churned' | 'stable' = 'stable';
    if (pEx === 0 && cEx > 0) status = 'new';
    else if (cEx === 0 && pEx > 0) status = 'churned';
    else if (delta > 0) status = 'expanding';
    else if (delta < 0) status = 'contracting';

    accountMovements.push({
      customerId: cid,
      customerName: cData?.customerName || pData?.customerName || cid,
      partnerChannel: cData?.partnerChannel || pData?.partnerChannel || 'Standard (BAU)',
      state: cData?.state || pData?.state || 'Other / National',
      currentInvoicedExGst: cEx,
      priorInvoicedExGst: pEx,
      deltaExGst: delta,
      percentDelta: pctDelta,
      status,
    });
  }

  const topExpandingAccounts = accountMovements
    .filter((a) => a.deltaExGst > 0)
    .sort((a, b) => b.deltaExGst - a.deltaExGst)
    .slice(0, 5);

  const topContractingAccounts = accountMovements
    .filter((a) => a.deltaExGst < 0)
    .sort((a, b) => a.deltaExGst - b.deltaExGst)
    .slice(0, 5);

  return {
    mode,
    baselinePeriodLabel: baselineLabel,
    currentPeriodLabel: currentLabel,
    revenueExGst: buildMetric(curr.invoicedEx, prior.invoicedEx),
    revenueIncGst: buildMetric(curr.invoicedInc, prior.invoicedInc),
    commissionsExGst: buildMetric(curr.commissionEx, prior.commissionEx, true),
    retainedMarginExGst: buildMetric(curr.retainedEx, prior.retainedEx),
    effectiveMarginPercent: {
      current: curr.marginPct,
      prior: prior.marginPct,
      deltaBps,
      favorable: deltaBps >= 0,
    },
    invoicesCount: buildMetric(curr.invoicesCount, prior.invoicesCount),
    activeCustomersCount: buildMetric(curr.customersCount, prior.customersCount),
    averageInvoiceValueExGst: buildMetric(curr.avgInvoiceVal, prior.avgInvoiceVal),
    topExpandingAccounts,
    topContractingAccounts,
  };
}

const STANDARD_AUSTRALIAN_STATES: AustralianState[] = ['NSW', 'VIC', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'];

interface StateMonthWorkingDaysInfo {
  state: string;
  year: number;
  month: number;
  monthStr: string;
  calendarDaysCount: number;
  workingDaysCount: number;
  workingDaysSet: Set<string>;
  publicHolidays: Array<{ date: string; name: string }>;
  holidayDatesSet: Set<string>;
}

function getOrComputeStateWorkingDays(
  monthStr: string,
  state: string,
  cache: Map<string, StateMonthWorkingDaysInfo>
): StateMonthWorkingDaysInfo {
  const normState = normalizeState(state);
  const cacheKey = `${monthStr}_${normState}`;
  if (cache.has(cacheKey)) {
    return cache.get(cacheKey)!;
  }

  const [yStr, mStr] = monthStr.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const calendarDaysCount = new Date(year, month, 0).getDate();

  // Fetch state public holidays for this year
  const allHolidays = getAustralianPublicHolidays(year, normState);
  const publicHolidays: Array<{ date: string; name: string }> = [];
  const holidayDatesSet = new Set<string>();

  for (const h of allHolidays) {
    if (h.date.startsWith(monthStr)) {
      publicHolidays.push({ date: h.date, name: h.name });
      holidayDatesSet.add(h.date);
    }
  }

  const workingDaysSet = new Set<string>();
  for (let day = 1; day <= calendarDaysCount; day++) {
    const dt = `${monthStr}-${String(day).padStart(2, '0')}`;
    const dObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const dow = dObj.getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    if (!isWeekend && !holidayDatesSet.has(dt)) {
      workingDaysSet.add(dt);
    }
  }

  const info: StateMonthWorkingDaysInfo = {
    state: normState,
    year,
    month,
    monthStr,
    calendarDaysCount,
    workingDaysCount: workingDaysSet.size,
    workingDaysSet,
    publicHolidays,
    holidayDatesSet,
  };

  cache.set(cacheKey, info);
  return info;
}

/**
 * Calculates daily revenue as an average based on monthly invoice value divided by
 * actual working days in the month, dynamically accounting for state-specific public holidays.
 */
export function computeDailyRevenue(
  filteredInvoices: Array<{
    inv: RawInvoiceData;
    subtotalExGst: number;
    gstAmount: number;
    totalIncGst: number;
    commissionExGst: number;
    retainedExGst: number;
    month?: string;
    state?: string;
  }>,
  activeMonth: string,
  totalInvoicedExGst: number,
  totalInvoicedIncGst: number = 0,
  totalCommissionExGst: number = 0,
  franchisorRetainedExGst: number = 0,
  selectedStatesSet?: Set<string> | null
): { dailyRevenue: DailyRevenueRow[]; dailyRevenueSummary: DailyRevenueSummary } {
  const stateWorkingDaysCache = new Map<string, StateMonthWorkingDaysInfo>();

  let monthsToProcess: string[] = [];
  if (activeMonth !== 'all' && /^\d{4}-\d{2}$/.test(activeMonth)) {
    monthsToProcess = [activeMonth];
  } else if (activeMonth.includes(',')) {
    monthsToProcess = activeMonth
      .split(',')
      .map((m) => m.trim())
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
      .sort();
  } else {
    const distinct = new Set<string>();
    for (const item of filteredInvoices) {
      const m = item.month || extractBillingMonth(item.inv.invoiceDate);
      if (m && /^\d{4}-\d{2}$/.test(m)) distinct.add(m);
    }
    monthsToProcess = Array.from(distinct).sort();
    if (monthsToProcess.length === 0) {
      monthsToProcess = ['2026-10'];
    }
  }

  interface DayAccumulator {
    date: string;
    invoicesSet: Set<string>;
    customersSet: Set<string>;
    activeStatesSet: Set<string>;
    invoicedEx: number;
    invoicedGst: number;
    invoicedInc: number;
    commissionEx: number;
    retainedEx: number;
  }

  const dailyAccumulatorMap = new Map<string, DayAccumulator>();
  const holidaysByDate = new Map<string, Array<{ state: string; name: string }>>();
  const allWorkingDays = new Set<string>();

  for (const mStr of monthsToProcess) {
    const [yStr, mmStr] = mStr.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mmStr, 10);
    const daysInMonth = new Date(y, m, 0).getDate();

    // Cache schedules for standard Australian states
    for (const st of STANDARD_AUSTRALIAN_STATES) {
      const sInfo = getOrComputeStateWorkingDays(mStr, st, stateWorkingDaysCache);
      for (const h of sInfo.publicHolidays) {
        const list = holidaysByDate.get(h.date) || [];
        list.push({ state: st, name: h.name });
        holidaysByDate.set(h.date, list);
      }
      for (const wDay of sInfo.workingDaysSet) {
        allWorkingDays.add(wDay);
      }
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dt = `${mStr}-${String(day).padStart(2, '0')}`;
      if (!dailyAccumulatorMap.has(dt)) {
        dailyAccumulatorMap.set(dt, {
          date: dt,
          invoicesSet: new Set<string>(),
          customersSet: new Set<string>(),
          activeStatesSet: new Set<string>(),
          invoicedEx: 0,
          invoicedGst: 0,
          invoicedInc: 0,
          commissionEx: 0,
          retainedEx: 0,
        });
      }
    }
  }

  // Allocate each invoice evenly across its state's working days in its billing month
  for (const item of filteredInvoices) {
    const invMonth =
      (activeMonth !== 'all' && /^\d{4}-\d{2}$/.test(activeMonth))
        ? activeMonth
        : (item.month || extractBillingMonth(item.inv.invoiceDate) || monthsToProcess[0]);

    const invState = normalizeState(
      item.state ||
      item.inv.billingAddress?.state ||
      item.inv.companyAddress?.state ||
      item.inv.state
    );

    const schedule = getOrComputeStateWorkingDays(invMonth, invState, stateWorkingDaysCache);
    const wDays = schedule.workingDaysSet;
    const wCount = wDays.size > 0 ? wDays.size : 22;

    const dailySubtotalEx = item.subtotalExGst / wCount;
    const dailyGstAmt = item.gstAmount / wCount;
    const dailyTotalInc = item.totalIncGst / wCount;
    const dailyCommEx = item.commissionExGst / wCount;
    const dailyRetainedEx = item.retainedExGst / wCount;

    const cid = String(item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.id || '').trim();
    const invId = String(item.inv.id || item.inv.documentId || cid || `inv-${Math.random()}`);

    for (const workingDate of wDays) {
      const acc = dailyAccumulatorMap.get(workingDate);
      if (acc) {
        acc.invoicedEx += dailySubtotalEx;
        acc.invoicedGst += dailyGstAmt;
        acc.invoicedInc += dailyTotalInc;
        acc.commissionEx += dailyCommEx;
        acc.retainedEx += dailyRetainedEx;
        if (cid) acc.customersSet.add(cid);
        acc.invoicesSet.add(invId);
        acc.activeStatesSet.add(invState);
      }
    }
  }

  // Compute state working days and daily average metrics
  const primaryMonth = monthsToProcess[0];
  const stateSummaryMap = new Map<string, {
    invoicesCount: number;
    customersSet: Set<string>;
    invoicedEx: number;
    invoicedInc: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const invState = normalizeState(
      item.state ||
      item.inv.billingAddress?.state ||
      item.inv.companyAddress?.state ||
      item.inv.state
    );
    const curr = stateSummaryMap.get(invState) || {
      invoicesCount: 0,
      customersSet: new Set<string>(),
      invoicedEx: 0,
      invoicedInc: 0,
      commissionEx: 0,
      retainedEx: 0,
    };
    curr.invoicesCount++;
    const cid = String(item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.id || '').trim();
    if (cid) curr.customersSet.add(cid);
    curr.invoicedEx += item.subtotalExGst;
    curr.invoicedInc += item.totalIncGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    stateSummaryMap.set(invState, curr);
  }

  const stateWorkingDays: StateWorkingDaysSummary[] = STANDARD_AUSTRALIAN_STATES
    .map((st) => {
      const schedule = getOrComputeStateWorkingDays(primaryMonth, st, stateWorkingDaysCache);
      const data = stateSummaryMap.get(st) || {
        invoicesCount: 0,
        customersSet: new Set<string>(),
        invoicedEx: 0,
        invoicedInc: 0,
        commissionEx: 0,
        retainedEx: 0,
      };

      const wCount = schedule.workingDaysCount;
      const calCount = schedule.calendarDaysCount;
      const marginPct = data.invoicedEx > 0 ? Math.round((data.retainedEx / data.invoicedEx) * 1000) / 10 : 0;

      const custCount = data.customersSet.size > 0 ? data.customersSet.size : (data.invoicesCount > 0 ? 1 : 0);
      const avgDailyRevEx = wCount > 0 ? Math.round((data.invoicedEx / wCount) * 100) / 100 : 0;
      const avgDailyRevInc = wCount > 0 ? Math.round((data.invoicedInc / wCount) * 100) / 100 : 0;
      const avgDailyRevPerCustEx = (wCount > 0 && custCount > 0)
        ? Math.round((data.invoicedEx / custCount / wCount) * 100) / 100
        : 0;
      const avgDailyRevPerCustInc = (wCount > 0 && custCount > 0)
        ? Math.round((data.invoicedInc / custCount / wCount) * 100) / 100
        : 0;
      const avgDailyCommEx = wCount > 0 ? Math.round((data.commissionEx / wCount) * 100) / 100 : 0;
      const avgDailyRetainedEx = wCount > 0 ? Math.round((data.retainedEx / wCount) * 100) / 100 : 0;

      return {
        state: st,
        invoicesCount: data.invoicesCount,
        customersCount: data.customersSet.size,
        totalInvoicedExGst: Math.round(data.invoicedEx * 100) / 100,
        totalInvoicedIncGst: Math.round(data.invoicedInc * 100) / 100,
        commissionExGst: Math.round(data.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(data.retainedEx * 100) / 100,
        effectiveMarginPercent: marginPct,
        calendarDays: calCount,
        workingDays: wCount,
        publicHolidaysCount: schedule.publicHolidays.length,
        publicHolidays: schedule.publicHolidays,
        avgDailyRevenueExGst: avgDailyRevEx,
        avgDailyRevenueIncGst: avgDailyRevInc,
        avgDailyRevenuePerCustomerExGst: avgDailyRevPerCustEx,
        avgDailyRevenuePerCustomerIncGst: avgDailyRevPerCustInc,
        avgDailyCommissionExGst: avgDailyCommEx,
        avgDailyRetainedExGst: avgDailyRetainedEx,
      };
    })
    .filter((s) => s.invoicesCount > 0 || (selectedStatesSet && selectedStatesSet.has(s.state.toLowerCase())))
    .sort((a, b) => b.totalInvoicedExGst - a.totalInvoicedExGst);

  // Customer-level daily average breakdown based on each customer's state working days in the month
  const customerSummaryMap = new Map<string, {
    customerId: string;
    customerName: string;
    state: string;
    invoicesCount: number;
    invoicedEx: number;
    invoicedInc: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const invState = normalizeState(
      item.state ||
      item.inv.billingAddress?.state ||
      item.inv.companyAddress?.state ||
      item.inv.state
    );
    const cid = String(item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.id || 'Unknown').trim();
    const cName = String(item.inv.customerName || item.inv.companyName || cid).trim();

    const existing = customerSummaryMap.get(cid) || {
      customerId: cid,
      customerName: cName,
      state: invState,
      invoicesCount: 0,
      invoicedEx: 0,
      invoicedInc: 0,
      commissionEx: 0,
      retainedEx: 0,
    };
    existing.invoicesCount++;
    existing.invoicedEx += item.subtotalExGst;
    existing.invoicedInc += item.totalIncGst;
    existing.commissionEx += item.commissionExGst;
    existing.retainedEx += item.retainedExGst;
    customerSummaryMap.set(cid, existing);
  }

  const customerDailyAverages: CustomerDailyAverageSummary[] = Array.from(customerSummaryMap.values()).map((c) => {
    const schedule = getOrComputeStateWorkingDays(primaryMonth, c.state, stateWorkingDaysCache);
    const wCount = schedule.workingDaysCount > 0 ? schedule.workingDaysCount : 22;
    const avgDailyRevEx = Math.round((c.invoicedEx / wCount) * 100) / 100;
    const avgDailyRevInc = Math.round((c.invoicedInc / wCount) * 100) / 100;
    const avgDailyCommEx = Math.round((c.commissionEx / wCount) * 100) / 100;
    const avgDailyRetainedEx = Math.round((c.retainedEx / wCount) * 100) / 100;
    const marginPct = c.invoicedEx > 0 ? Math.round((c.retainedEx / c.invoicedEx) * 1000) / 10 : 0;

    return {
      customerId: c.customerId,
      customerName: c.customerName,
      state: c.state,
      invoicesCount: c.invoicesCount,
      totalInvoicedExGst: Math.round(c.invoicedEx * 100) / 100,
      totalInvoicedIncGst: Math.round(c.invoicedInc * 100) / 100,
      commissionExGst: Math.round(c.commissionEx * 100) / 100,
      franchisorRetainedExGst: Math.round(c.retainedEx * 100) / 100,
      effectiveMarginPercent: marginPct,
      workingDays: wCount,
      avgDailyRevenueExGst: avgDailyRevEx,
      avgDailyRevenueIncGst: avgDailyRevInc,
      avgDailyRevenuePerCustomerExGst: avgDailyRevEx,
      avgDailyRevenuePerCustomerIncGst: avgDailyRevInc,
      avgDailyCommissionExGst: avgDailyCommEx,
      avgDailyRetainedExGst: avgDailyRetainedEx,
    };
  }).sort((a, b) => b.totalInvoicedExGst - a.totalInvoicedExGst);

  const daysAbbr = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const fullDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const monthsAbbr = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const sortedDailyEntries = Array.from(dailyAccumulatorMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  const dailyRevenue: DailyRevenueRow[] = sortedDailyEntries.map((curr) => {
    const [y, m, d] = curr.date.split('-').map(Number);
    const dObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const dayOfWeekIndex = dObj.getUTCDay();
    const isWeekend = dayOfWeekIndex === 0 || dayOfWeekIndex === 6;
    const dayOfWeek = fullDays[dayOfWeekIndex];
    const dayLabel = `${daysAbbr[dayOfWeekIndex]}, ${String(d).padStart(2, '0')} ${monthsAbbr[m - 1]}`;

    const holidaysOnThisDate = holidaysByDate.get(curr.date) || [];
    const isPublicHoliday = holidaysOnThisDate.length > 0;
    const publicHolidayNames = Array.from(new Set(holidaysOnThisDate.map((h) => `${h.name} (${h.state})`)));
    const publicHolidayStates = Array.from(new Set(holidaysOnThisDate.map((h) => h.state)));

    const invoicedEx = Math.round(curr.invoicedEx * 100) / 100;
    const invoicedGst = Math.round(curr.invoicedGst * 100) / 100;
    const invoicedInc = Math.round(curr.invoicedInc * 100) / 100;
    const commissionEx = Math.round(curr.commissionEx * 100) / 100;
    const retainedEx = Math.round(curr.retainedEx * 100) / 100;

    const isWorkingDay = !isWeekend && (invoicedEx > 0 || !isPublicHoliday);
    const marginPct = invoicedEx > 0 ? Math.round((retainedEx / invoicedEx) * 1000) / 10 : 0;
    const sharePct = totalInvoicedExGst > 0 ? Math.round((invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;

    return {
      date: curr.date,
      dayLabel,
      dayOfWeek,
      isWeekend,
      isWorkingDay,
      isPublicHoliday,
      publicHolidayNames: publicHolidayNames.length > 0 ? publicHolidayNames : undefined,
      publicHolidayStates: publicHolidayStates.length > 0 ? publicHolidayStates : undefined,
      invoicesCount: curr.invoicesSet.size,
      customersCount: curr.customersSet.size,
      customerInvoicedExGst: invoicedEx,
      customerInvoicedGst: invoicedGst,
      customerInvoicedIncGst: invoicedInc,
      commissionExGst: commissionEx,
      franchisorRetainedExGst: retainedEx,
      effectiveMarginPercent: marginPct,
      shareOfPeriodPercent: sharePct,
    };
  });

  let peakDay: DailyRevenueRow | null = null;
  let lowestBillingDay: DailyRevenueRow | null = null;

  for (const row of dailyRevenue) {
    if (row.customerInvoicedExGst > 0) {
      if (!peakDay || row.customerInvoicedExGst > peakDay.customerInvoicedExGst) {
        peakDay = row;
      }
      if (!lowestBillingDay || row.customerInvoicedExGst < lowestBillingDay.customerInvoicedExGst) {
        lowestBillingDay = row;
      }
    }
  }

  const activeDaysWithRevenue = dailyRevenue.filter((d) => d.customerInvoicedExGst > 0).length;

  const statesWithInvoices = Array.from(stateSummaryMap.keys()).filter(
    (st) => (stateSummaryMap.get(st)?.invoicesCount || 0) > 0
  );

  let effectiveWorkingDaysCount = 0;
  if (selectedStatesSet && selectedStatesSet.size === 1) {
    const singleState = Array.from(selectedStatesSet)[0];
    const sInfo = getOrComputeStateWorkingDays(primaryMonth, singleState, stateWorkingDaysCache);
    effectiveWorkingDaysCount = sInfo.workingDaysCount;
  } else if (selectedStatesSet && selectedStatesSet.size > 0) {
    const unionWorkingDays = new Set<string>();
    for (const st of selectedStatesSet) {
      const sInfo = getOrComputeStateWorkingDays(primaryMonth, st, stateWorkingDaysCache);
      for (const d of sInfo.workingDaysSet) unionWorkingDays.add(d);
    }
    effectiveWorkingDaysCount = unionWorkingDays.size;
  } else if (statesWithInvoices.length === 1) {
    const singleState = statesWithInvoices[0];
    const sInfo = getOrComputeStateWorkingDays(primaryMonth, singleState, stateWorkingDaysCache);
    effectiveWorkingDaysCount = sInfo.workingDaysCount;
  } else if (statesWithInvoices.length > 1) {
    const unionWorkingDays = new Set<string>();
    for (const st of statesWithInvoices) {
      const sInfo = getOrComputeStateWorkingDays(primaryMonth, st, stateWorkingDaysCache);
      for (const d of sInfo.workingDaysSet) unionWorkingDays.add(d);
    }
    effectiveWorkingDaysCount = unionWorkingDays.size;
  } else {
    effectiveWorkingDaysCount = allWorkingDays.size;
  }

  if (effectiveWorkingDaysCount === 0) {
    effectiveWorkingDaysCount = Math.max(1, activeDaysWithRevenue);
  }

  const avgDailyRevenueExGst = effectiveWorkingDaysCount > 0
    ? Math.round((totalInvoicedExGst / effectiveWorkingDaysCount) * 100) / 100
    : 0;
  const avgDailyRevenueIncGst = effectiveWorkingDaysCount > 0
    ? Math.round((totalInvoicedIncGst / effectiveWorkingDaysCount) * 100) / 100
    : 0;
  const avgDailyCommissionExGst = effectiveWorkingDaysCount > 0
    ? Math.round((totalCommissionExGst / effectiveWorkingDaysCount) * 100) / 100
    : 0;
  const avgDailyRetainedExGst = effectiveWorkingDaysCount > 0
    ? Math.round((franchisorRetainedExGst / effectiveWorkingDaysCount) * 100) / 100
    : 0;
  const avgDailyEffectiveMarginPercent = totalInvoicedExGst > 0
    ? Math.round((franchisorRetainedExGst / totalInvoicedExGst) * 1000) / 10
    : 0;

  const distinctTotalCustomers = new Set<string>();
  filteredInvoices.forEach((item) => {
    const cid = String(item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.id || '').trim();
    if (cid) distinctTotalCustomers.add(cid);
  });
  const totalCustomersCount = distinctTotalCustomers.size > 0 ? distinctTotalCustomers.size : (filteredInvoices.length > 0 ? 1 : 0);

  const avgDailyRevenuePerCustomerExGst = (effectiveWorkingDaysCount > 0 && totalCustomersCount > 0)
    ? Math.round((totalInvoicedExGst / totalCustomersCount / effectiveWorkingDaysCount) * 100) / 100
    : 0;
  const avgDailyRevenuePerCustomerIncGst = (effectiveWorkingDaysCount > 0 && totalCustomersCount > 0)
    ? Math.round((totalInvoicedIncGst / totalCustomersCount / effectiveWorkingDaysCount) * 100) / 100
    : 0;

  const dailyRevenueSummary: DailyRevenueSummary = {
    totalCalendarDays: dailyRevenue.length,
    totalWorkingDays: effectiveWorkingDaysCount,
    totalDaysWithRevenue: activeDaysWithRevenue,
    totalCustomersCount,
    averageDailyRevenueExGst: avgDailyRevenueExGst,
    averageDailyRevenueIncGst: avgDailyRevenueIncGst,
    averageDailyRevenuePerCustomerExGst: avgDailyRevenuePerCustomerExGst,
    averageDailyRevenuePerCustomerIncGst: avgDailyRevenuePerCustomerIncGst,
    averageDailyCommissionExGst: avgDailyCommissionExGst,
    averageDailyRetainedExGst: avgDailyRetainedExGst,
    averageDailyEffectiveMarginPercent: avgDailyEffectiveMarginPercent,
    peakDay: peakDay ? {
      date: peakDay.date,
      dayLabel: peakDay.dayLabel,
      invoicedExGst: peakDay.customerInvoicedExGst,
      invoicesCount: peakDay.invoicesCount,
    } : null,
    lowestDay: lowestBillingDay ? {
      date: lowestBillingDay.date,
      dayLabel: lowestBillingDay.dayLabel,
      invoicedExGst: lowestBillingDay.customerInvoicedExGst,
      invoicesCount: lowestBillingDay.invoicesCount,
    } : null,
    weekdayRevenueExGst: totalInvoicedExGst,
    weekendRevenueExGst: 0,
    weekdayPercentage: 100,
    stateWorkingDays,
    customerDailyAverages,
  };

  return { dailyRevenue, dailyRevenueSummary };
}

/**
 * Core calculation function that aggregates raw invoices and franchisee bills into
 * the complete management reporting payload.
 */
/**
 * Strips non-customer line items (e.g. "Resource", "Approved Credits for Customer Goods")
 * from invoices and embedded credit memos for Financial Management reporting.
 * Drops an invoice entirely if all of its line items are non-customer.
 */
export function filterCustomerInvoices(invoices: RawInvoiceData[]): RawInvoiceData[] {
  const result: RawInvoiceData[] = [];
  for (const inv of invoices) {
    let nextInv = inv;

    if (Array.isArray(inv.items) && inv.items.length > 0) {
      const keptItems: any[] = [];
      let removedCount = 0;
      for (const it of inv.items as any[]) {
        const name = it?.service || it?.itemName || it?.item || it?.description || it?.name || '';
        if (isNonCustomerLineItem(name)) {
          removedCount++;
        } else {
          keptItems.push(it);
        }
      }

      if (removedCount > 0) {
        if (keptItems.length === 0) {
          continue; // Entire invoice is non-customer
        }
        const keptSubEx = Number(
          keptItems
            .reduce((s: number, it: any) => {
              const amt = Number(it?.totalAmount ?? it?.amount ?? 0);
              return s + (Number.isFinite(amt) ? amt : 0);
            }, 0)
            .toFixed(2)
        );
        const keptGst = Number((keptSubEx * 0.1).toFixed(2));
        const keptInc = Number((keptSubEx + keptGst).toFixed(2));
        nextInv = {
          ...nextInv,
          items: keptItems,
          subtotalExGst: keptSubEx,
          subtotal: keptSubEx,
          gstTotal: keptGst,
          gst: keptGst,
          totalIncGst: keptInc,
          invoiceTotal: keptInc,
        };
      }
    }

    const rawCMs = (nextInv as any).creditMemos;
    if (Array.isArray(rawCMs) && rawCMs.length > 0) {
      const keptCMs: any[] = [];
      let cmChanged = false;
      for (const cm of rawCMs) {
        if (Array.isArray(cm?.lines) && cm.lines.length > 0) {
          const keptLines = cm.lines.filter((l: any) => !isNonCustomerLineItem(l?.itemName || l?.item || l?.service));
          if (keptLines.length !== cm.lines.length) {
            cmChanged = true;
            if (keptLines.length === 0) continue;
            const exGst = keptLines.reduce((s: number, l: any) => s + Number(l?.amountExGst || 0), 0);
            const gstAmt = keptLines.reduce((s: number, l: any) => s + Number(l?.gstAmount || 0), 0);
            const incGst = keptLines.reduce((s: number, l: any) => s + Number(l?.amountIncGst || 0), 0);
            keptCMs.push({ ...cm, lines: keptLines, amountExGst: exGst, gstAmount: gstAmt, amountIncGst: incGst });
            continue;
          }
        }
        keptCMs.push(cm);
      }
      if (cmChanged) {
        nextInv = { ...nextInv, creditMemos: keptCMs } as RawInvoiceData;
      }
    }

    result.push(nextInv);
  }
  return result;
}

/**
 * Strips non-customer line items (e.g. "Approved Credits for Customer Goods")
 * from customer_credit_memos for Financial Management reporting.
 * Drops a credit memo entirely if all of its lines are non-customer.
 */
export function filterCustomerCreditMemos(creditMemos: RawCreditMemoData[]): RawCreditMemoData[] {
  const result: RawCreditMemoData[] = [];
  for (const cm of creditMemos) {
    if (!Array.isArray(cm.lines) || cm.lines.length === 0) {
      result.push(cm);
      continue;
    }
    const keptLines = cm.lines.filter(
      (l: any) => !isNonCustomerLineItem(l?.itemName || l?.item || l?.service)
    );
    if (keptLines.length === cm.lines.length) {
      result.push(cm);
      continue;
    }
    if (keptLines.length === 0) {
      continue; // Entire credit memo is non-customer
    }
    const amountExGst = Number(keptLines.reduce((s: number, l: any) => s + Number(l?.amountExGst || 0), 0).toFixed(2));
    const gstAmount = Number(keptLines.reduce((s: number, l: any) => s + Number(l?.gstAmount || 0), 0).toFixed(2));
    const amountIncGst = Number(keptLines.reduce((s: number, l: any) => s + Number(l?.amountIncGst || 0), 0).toFixed(2));
    result.push({
      ...cm,
      lines: keptLines,
      amountExGst,
      gstAmount,
      amountIncGst,
    });
  }
  return result;
}

export function computeFinancialReport(
  rawInvoices: RawInvoiceData[],
  bills: RawFranchiseeBillData[],
  franchiseeStateMap: Map<string, string>,
  options: FilterOptions = {}
): FinancialReportPayload {
  const invoices = filterCustomerInvoices(rawInvoices);
  const selectedMonth = options.month && options.month !== 'all' ? options.month : 'all';
  const selectedStatesSet = parseMultiSelectSet(options.state);
  const selectedFransSet = parseMultiSelectSet(options.franchiseeId);
  const selectedInvoiceTypesSet = parseMultiSelectSet(options.invoiceType);
  const selectedStatusesSet = parseMultiSelectSet(options.status);
  const selectedPartnerChannelsSet = parsePartnerChannelSet(options.partnerChannel);
  const selectedCustomersSet = parseMultiSelectSet(options.customerId);
  const includeInvoices = options.includeInvoices !== false;

  // 1. Determine all available months & unique franchisees across dataset before filters
  const availableMonthsSet = new Set<string>();
  const availableFranchiseesMap = new Map<string, FranchiseeOption>();
  const availableCompanyStatusesSet = new Set<string>();
  let hasUnknownCompanyStatus = false;
  const availableCustomersMap = new Map<string, { customerId: string; customerName: string }>();
  const availableInvoiceTypesSet = new Set<string>();

  for (const b of bills) {
    const rawPeriod = (b as any).period || (b as any).date;
    const m = b.billingMonth || (rawPeriod && /^\d{4}-\d{2}/.test(String(rawPeriod)) ? String(rawPeriod).substring(0, 7) : '') || extractBillingMonth(b.billDate);
    if (m && /^\d{4}-\d{2}$/.test(m)) availableMonthsSet.add(m);

    const fid = String(b.franchiseeId || '').trim();
    const fname = String(b.franchiseeName || '').trim();
    if (fid || fname) {
      const resolvedFid = fid || fname;
      const resolvedFname = fname || fid;
      const key = resolvedFid.toLowerCase();
      if (!availableFranchiseesMap.has(key)) {
        availableFranchiseesMap.set(key, {
          franchiseeId: resolvedFid,
          franchiseeName: resolvedFname,
          state: franchiseeStateMap.get(fid) || 'NSW',
          invoicesCount: 0,
        });
      }
    }
  }

  for (const inv of invoices) {
    const m = extractBillingMonth(inv.invoiceDate);
    if (m && /^\d{4}-\d{2}$/.test(m)) availableMonthsSet.add(m);

    const compStatus = String(inv.companyStatus || '').trim();
    if (compStatus) {
      availableCompanyStatusesSet.add(compStatus);
    } else {
      hasUnknownCompanyStatus = true;
    }

    const cidRaw = String(inv.customerId || inv.companyId || '').trim();
    const cnameRaw = String(inv.customerName || inv.companyName || '').trim();
    if (cidRaw && cnameRaw && !availableCustomersMap.has(cidRaw)) {
      availableCustomersMap.set(cidRaw, { customerId: cidRaw, customerName: cnameRaw });
    }

    const normInvType = normalizeInvoiceType(inv.invoiceType);
    if (normInvType) {
      availableInvoiceTypesSet.add(normInvType);
    }

    const fid = String(inv.franchiseeId || '').trim();
    const fname = String(inv.franchiseeName || '').trim();
    if (fid || fname) {
      const resolvedFid = fid || fname;
      const resolvedFname = fname || fid;
      const resolvedState = normalizeState(
        inv.billingAddress?.state || inv.companyAddress?.state || inv.state || franchiseeStateMap.get(fid)
      );
      const key = resolvedFid.toLowerCase();
      const existing = availableFranchiseesMap.get(key);
      if (existing) {
        existing.invoicesCount = (existing.invoicesCount || 0) + 1;
      } else {
        availableFranchiseesMap.set(key, {
          franchiseeId: resolvedFid,
          franchiseeName: resolvedFname,
          state: resolvedState,
          invoicesCount: 1,
        });
      }
    }
  }

  const availableMonths = Array.from(availableMonthsSet).sort((a, b) => b.localeCompare(a));
  const availableFranchisees: FranchiseeOption[] = Array.from(availableFranchiseesMap.values())
    .sort((a, b) => a.franchiseeName.localeCompare(b.franchiseeName, undefined, { sensitivity: 'base' }));
  const availableCompanyStatuses = Array.from(availableCompanyStatusesSet)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const availableCustomers = Array.from(availableCustomersMap.values())
    .sort((a, b) => a.customerName.localeCompare(b.customerName, undefined, { numeric: true }));
  const availableInvoiceTypes = Array.from(availableInvoiceTypesSet)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  // Period resolution: custom date range (startDate/endDate) takes precedence over multi/single month selection.
  const startDate = normalizeDateIso(options.startDate);
  const endDate = normalizeDateIso(options.endDate);
  const hasCustomDateRange = Boolean(startDate || endDate);

  const rawMonthsList = Array.isArray(options.months) && options.months.length > 0
    ? options.months
    : selectedMonth && selectedMonth !== 'all'
      ? selectedMonth.split(',').map((m) => m.trim())
      : [];
  const selectedMonthsList = Array.from(
    new Set(rawMonthsList.filter((m) => /^\d{4}-\d{2}$/.test(m)))
  ).sort();
  const selectedMonthsSet =
    !hasCustomDateRange && selectedMonthsList.length > 0
      ? new Set<string>(selectedMonthsList)
      : null;

  const activeMonth = hasCustomDateRange
    ? `${startDate || ''}..${endDate || ''}`
    : selectedMonthsList.length > 1
      ? selectedMonthsList.join(',')
      : selectedMonthsList.length === 1
        ? selectedMonthsList[0]
        : 'all';

  const comparisonAnchorMonth = hasCustomDateRange
    ? (endDate ? endDate.slice(0, 7) : startDate.slice(0, 7)) || 'all'
    : selectedMonthsList.length > 0
      ? selectedMonthsList[selectedMonthsList.length - 1]
      : 'all';

  // Map bills by bill ID and linked invoice keys for fast lookup
  const billLookup = buildBillLookup(bills);

  // 2. Filter invoices & compute 12-month rolling trends (unfiltered by selectedMonth for historical context,
  //    but filtered by franchisee, state, invoiceType, partnerChannel, customer, status, and fuelSurchargeMode)
  const fuelSurchargeMode = options.fuelSurchargeMode === 'without_fuel' ? 'without_fuel' : 'with_fuel';

  const trendsMap = new Map<string, {
    invoicedExGst: number;
    commissionExGst: number;
    retainedExGst: number;
    invoicesCount: number;
  }>();

  if (Array.isArray(options.trendMonths)) {
    for (const tm of options.trendMonths) {
      if (tm && /^\d{4}-\d{2}$/.test(tm) && !trendsMap.has(tm)) {
        trendsMap.set(tm, { invoicedExGst: 0, commissionExGst: 0, retainedExGst: 0, invoicesCount: 0 });
      }
    }
  }

  const rolling12Set =
    Array.isArray(options.trendMonths) && options.trendMonths.length > 0
      ? new Set(options.trendMonths)
      : null;
  let rolling12RevenueIncGst = 0;
  let rolling12OutstandingDebtIncGst = 0;
  const customerRolling12Map = new Map<string, { revIncGst: number; debtIncGst: number }>();

  let totalFuelSurchargeExGst = 0;
  let totalFuelSurchargeGst = 0;
  let totalFuelSurchargeIncGst = 0;
  let serviceRevenueWithFuelExGst = 0;
  let serviceRevenueWithFuelIncGst = 0;
  let serviceRevenueWithoutFuelExGst = 0;
  let serviceRevenueWithoutFuelIncGst = 0;
  let serviceInvoicesWithFuelCount = 0;
  let totalServiceInvoicesCount = 0;

  const filteredInvoices: Array<{
    inv: RawInvoiceData;
    bill?: RawFranchiseeBillData;
    month: string;
    state: string;
    normalizedType: string;
    subtotalExGst: number;
    gstAmount: number;
    totalIncGst: number;
    commissionExGst: number;
    commissionIncGst: number;
    retainedExGst: number;
    isPaid: boolean;
  }> = [];

  for (const inv of invoices) {
    const m = extractBillingMonth(inv.invoiceDate);

    const franId = String(inv.franchiseeId || '').trim();
    const franName = String(inv.franchiseeName || '').trim();
    if (selectedFransSet && !selectedFransSet.has(franId.toLowerCase()) && !selectedFransSet.has(franName.toLowerCase())) {
      continue;
    }

    const resolvedState = normalizeState(
      inv.billingAddress?.state || inv.companyAddress?.state || inv.state || franchiseeStateMap.get(franId)
    );
    if (selectedStatesSet && !selectedStatesSet.has(resolvedState.toLowerCase())) {
      continue;
    }

    const normType = normalizeInvoiceType(inv.invoiceType);
    if (selectedInvoiceTypesSet && !selectedInvoiceTypesSet.has(normType.toLowerCase())) {
      continue;
    }

    const channel = inv.partnerChannel || 'Standard (BAU)';
    if (selectedPartnerChannelsSet) {
      const current = channel.toLowerCase().replace(/[^a-z]/g, '');
      if (!selectedPartnerChannelsSet.has(current)) continue;
    }

    if (!matchesCustomerSet(inv, selectedCustomersSet)) {
      continue;
    }

    if (!matchesCompanyAndCancellationFilters(inv, options.companyStatus, options.scheduledCancellation)) {
      continue;
    }

    const linkedBill = findLinkedBillForInvoice(inv, billLookup);
    const isPaid = isPaidStatusWithoutFullCredit(inv, linkedBill);
    if (!matchesPaymentStatusSet(isPaid, selectedStatusesSet)) continue;

    // Monetary amounts
    const {
      totalInc,
      subtotalEx,
      commEx,
      commInc,
    } = resolveInvoiceAmounts(inv, linkedBill, options.servicesCatalog);

    const fuel = extractInvoiceFuelSurcharge(inv);

    const creditMemoEx = Number((inv as any).creditAmountTotalExGst || 0);
    const creditMemoInc = Number((inv as any).creditAmountTotalIncGst || 0);
    const billCreditEx = Number((linkedBill as any)?.billCreditTotalExGst || 0);
    const billCreditInc = Number((linkedBill as any)?.billCreditTotalIncGst || 0);

    let effectiveSubtotalEx = Math.max(0, subtotalEx - creditMemoEx);
    let effectiveTotalInc = Math.max(0, totalInc - creditMemoInc);
    let effectiveGstAmt = Math.max(0, effectiveTotalInc - effectiveSubtotalEx);
    let effectiveCommEx = Math.max(0, commEx - billCreditEx);
    let effectiveCommInc = Math.max(0, commInc - billCreditInc);
    let effectiveRetainedEx = Math.max(0, effectiveSubtotalEx - effectiveCommEx);

    if (fuelSurchargeMode === 'without_fuel' && fuel.hasFuelSurcharge) {
      effectiveSubtotalEx = Math.max(0, effectiveSubtotalEx - fuel.fuelSurchargeExGst);
      effectiveTotalInc = Math.max(0, effectiveTotalInc - fuel.fuelSurchargeIncGst);
      effectiveGstAmt = Math.max(0, effectiveTotalInc - effectiveSubtotalEx);
      effectiveCommEx = subtotalEx > 0 ? Math.round(effectiveCommEx * (effectiveSubtotalEx / subtotalEx) * 100) / 100 : effectiveCommEx;
      effectiveCommInc = Math.round(effectiveCommEx * 1.1 * 100) / 100;
      effectiveRetainedEx = Math.max(0, effectiveSubtotalEx - effectiveCommEx);
    }

    if (m) {
      const curr = trendsMap.get(m) || { invoicedExGst: 0, commissionExGst: 0, retainedExGst: 0, invoicesCount: 0 };
      curr.invoicedExGst += effectiveSubtotalEx;
      curr.commissionExGst += effectiveCommEx;
      curr.retainedExGst += effectiveRetainedEx;
      curr.invoicesCount += 1;
      trendsMap.set(m, curr);
    }

    if (!rolling12Set || (m && rolling12Set.has(m))) {
      rolling12RevenueIncGst += effectiveTotalInc;
      if (!isPaid) {
        rolling12OutstandingDebtIncGst += effectiveTotalInc;
      }
      const cid12 = String(inv.customerId || inv.companyId || 'unassigned');
      const c12 = customerRolling12Map.get(cid12) || { revIncGst: 0, debtIncGst: 0 };
      c12.revIncGst += effectiveTotalInc;
      if (!isPaid) {
        c12.debtIncGst += effectiveTotalInc;
      }
      customerRolling12Map.set(cid12, c12);
    }

    if (hasCustomDateRange) {
      const invDateIso = normalizeDateIso(inv.invoiceDate);
      if (!invDateIso) continue;
      if (startDate && invDateIso < startDate) continue;
      if (endDate && invDateIso > endDate) continue;
    } else if (selectedMonthsSet) {
      if (!m || !selectedMonthsSet.has(m)) continue;
    }

    // Fuel surcharge extraction and accounting for service invoices in the active period
    const isService = normType === 'Service' || fuel.hasFuelSurcharge;

    if (isService) {
      totalServiceInvoicesCount++;
      serviceRevenueWithFuelExGst += subtotalEx;
      serviceRevenueWithFuelIncGst += totalInc;

      if (fuel.hasFuelSurcharge) {
        totalFuelSurchargeExGst += fuel.fuelSurchargeExGst;
        totalFuelSurchargeGst += fuel.fuelSurchargeGst;
        totalFuelSurchargeIncGst += fuel.fuelSurchargeIncGst;
        serviceInvoicesWithFuelCount++;

        const baseEx = Math.max(0, subtotalEx - fuel.fuelSurchargeExGst);
        const baseInc = Math.max(0, totalInc - fuel.fuelSurchargeIncGst);
        serviceRevenueWithoutFuelExGst += baseEx;
        serviceRevenueWithoutFuelIncGst += baseInc;
      } else {
        serviceRevenueWithoutFuelExGst += subtotalEx;
        serviceRevenueWithoutFuelIncGst += totalInc;
      }
    }

    filteredInvoices.push({
      inv,
      bill: linkedBill,
      month: m,
      state: resolvedState,
      normalizedType: normType,
      subtotalExGst: effectiveSubtotalEx,
      gstAmount: effectiveGstAmt,
      totalIncGst: effectiveTotalInc,
      commissionExGst: effectiveCommEx,
      commissionIncGst: effectiveCommInc,
      retainedExGst: effectiveRetainedEx,
      isPaid,
    });
  }

  const monthlyTrends: MonthlyTrendRow[] = Array.from(trendsMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12) // Last 12 months
    .map(([m, data]) => ({
      month: m,
      label: formatMonthLabel(m),
      invoicedExGst: Math.round(data.invoicedExGst * 100) / 100,
      commissionExGst: Math.round(data.commissionExGst * 100) / 100,
      retainedExGst: Math.round(data.retainedExGst * 100) / 100,
      marginPercent: data.invoicedExGst > 0 ? Math.round((data.retainedExGst / data.invoicedExGst) * 1000) / 10 : 0,
      invoicesCount: data.invoicesCount,
    }));

  // 4. Compute Executive KPIs
  let totalInvoicedExGst = 0;
  let totalInvoicedGst = 0;
  let totalInvoicedIncGst = 0;
  let totalCommissionExGst = 0;
  let totalCommissionGst = 0;
  let totalCommissionIncGst = 0;
  let franchisorRetainedExGst = 0;
  let totalCreditMemosExGst = 0;
  let totalCreditMemosIncGst = 0;
  let totalBillCreditsExGst = 0;
  let totalBillCreditsIncGst = 0;
  let paidCount = 0;
  let awaitingCount = 0;

  for (const item of filteredInvoices) {
    totalInvoicedExGst += item.subtotalExGst;
    totalInvoicedGst += item.gstAmount;
    totalInvoicedIncGst += item.totalIncGst;

    totalCreditMemosExGst += Number((item.inv as any).creditAmountTotalExGst || 0);
    totalCreditMemosIncGst += Number((item.inv as any).creditAmountTotalIncGst || 0);
    totalBillCreditsExGst += Number((item.bill as any)?.billCreditTotalExGst || 0);
    totalBillCreditsIncGst += Number((item.bill as any)?.billCreditTotalIncGst || 0);

    totalCommissionExGst += item.commissionExGst;
    totalCommissionGst += (item.commissionIncGst - item.commissionExGst);
    totalCommissionIncGst += item.commissionIncGst;

    franchisorRetainedExGst += item.retainedExGst;

    if (item.isPaid) paidCount++;
    else awaitingCount++;
  }

  const totalInvoicesCount = filteredInvoices.length;
  const effectiveMarginPercent = totalInvoicedExGst > 0
    ? Math.round((franchisorRetainedExGst / totalInvoicedExGst) * 1000) / 10
    : 0;
  const averageInvoiceValueExGst = totalInvoicesCount > 0
    ? Math.round((totalInvoicedExGst / totalInvoicesCount) * 100) / 100
    : 0;
  const collectionRatePercent = totalInvoicesCount > 0
    ? Math.round((paidCount / totalInvoicesCount) * 1000) / 10
    : 0;

  // 5. Group by Franchisee (Leaderboard)
  const franchiseeMap = new Map<string, {
    franchiseeId: string;
    franchiseeName: string;
    state: string;
    invoicesCount: number;
    customerIds: Set<string>;
    invoicedEx: number;
    invoicedInc: number;
    commissionEx: number;
    commissionInc: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const fid = String(item.inv.franchiseeId || 'unassigned');
    const fname = String(item.inv.franchiseeName || item.bill?.franchiseeName || 'MailPlus National').trim();
    const cid = String(
      item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.companyName || ''
    )
      .trim()
      .toLowerCase();
    const curr = franchiseeMap.get(fid) || {
      franchiseeId: fid,
      franchiseeName: fname,
      state: item.state,
      invoicesCount: 0,
      customerIds: new Set<string>(),
      invoicedEx: 0,
      invoicedInc: 0,
      commissionEx: 0,
      commissionInc: 0,
      retainedEx: 0,
    };
    curr.invoicesCount++;
    if (cid) curr.customerIds.add(cid);
    curr.invoicedEx += item.subtotalExGst;
    curr.invoicedInc += item.totalIncGst;
    curr.commissionEx += item.commissionExGst;
    curr.commissionInc += item.commissionIncGst;
    curr.retainedEx += item.retainedExGst;
    franchiseeMap.set(fid, curr);
  }

  const byFranchisee: FranchiseeBreakdownRow[] = Array.from(franchiseeMap.values())
    .map((f) => {
      const marginPct = f.invoicedEx > 0 ? Math.round((f.retainedEx / f.invoicedEx) * 1000) / 10 : 0;
      const commRatePct = f.invoicedEx > 0 ? Math.round((f.commissionEx / f.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((f.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        franchiseeId: f.franchiseeId,
        franchiseeName: f.franchiseeName,
        state: f.state,
        invoicesCount: f.invoicesCount,
        uniqueCompaniesCount: f.customerIds.size,
        customerInvoicedExGst: Math.round(f.invoicedEx * 100) / 100,
        customerInvoicedIncGst: Math.round(f.invoicedInc * 100) / 100,
        commissionExGst: Math.round(f.commissionEx * 100) / 100,
        commissionIncGst: Math.round(f.commissionInc * 100) / 100,
        franchisorRetainedExGst: Math.round(f.retainedEx * 100) / 100,
        effectiveMarginPercent: marginPct,
        averageCommissionRatePercent: commRatePct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.customerInvoicedExGst - a.customerInvoicedExGst);

  // Top franchisee identifier
  const topFranchisee = byFranchisee.length > 0 ? {
    id: byFranchisee[0].franchiseeId,
    name: byFranchisee[0].franchiseeName,
    totalInvoicedExGst: byFranchisee[0].customerInvoicedExGst,
    totalCommissionExGst: byFranchisee[0].commissionExGst,
    shareOfTotalPercent: byFranchisee[0].shareOfTotalPercent,
    invoicesCount: byFranchisee[0].invoicesCount,
  } : null;

  // 6. Group by State
  const stateMap = new Map<string, {
    invoicesCount: number;
    customerIds: Set<string>;
    invoicedEx: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const s = item.state;
    const cid = String(
      item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.companyName || ''
    )
      .trim()
      .toLowerCase();
    const curr = stateMap.get(s) || {
      invoicesCount: 0,
      customerIds: new Set<string>(),
      invoicedEx: 0,
      commissionEx: 0,
      retainedEx: 0,
    };
    curr.invoicesCount++;
    if (cid) curr.customerIds.add(cid);
    curr.invoicedEx += item.subtotalExGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    stateMap.set(s, curr);
  }

  const byState: StateBreakdownRow[] = Array.from(stateMap.entries())
    .map(([state, data]) => {
      const marginPct = data.invoicedEx > 0 ? Math.round((data.retainedEx / data.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((data.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        state,
        invoicesCount: data.invoicesCount,
        uniqueCompaniesCount: data.customerIds.size,
        customerInvoicedExGst: Math.round(data.invoicedEx * 100) / 100,
        commissionExGst: Math.round(data.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(data.retainedEx * 100) / 100,
        effectiveMarginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.customerInvoicedExGst - a.customerInvoicedExGst);

  // 7. Group by Service Line Item
  const serviceMap = new Map<string, {
    serviceName: string;
    category: string;
    quantity: number;
    customerIds: Set<string>;
    totalAmount: number;
    commissionAmount: number;
  }>();

  const recordServiceLine = (
    sName: string,
    cat: string,
    qty: number,
    amountEx: number,
    commEx: number,
    cid: string
  ) => {
    const curr = serviceMap.get(sName) || {
      serviceName: sName,
      category: cat,
      quantity: 0,
      customerIds: new Set<string>(),
      totalAmount: 0,
      commissionAmount: 0,
    };
    curr.quantity += qty;
    if (cid) curr.customerIds.add(cid);
    curr.totalAmount += amountEx;
    curr.commissionAmount += commEx;
    serviceMap.set(sName, curr);
  };

  for (const item of filteredInvoices) {
    const invItems = item.inv.items || [];
    const billLines =
      Array.isArray(item.bill?.lines) && item.bill.lines.length > 0
        ? item.bill.lines
        : Array.isArray(item.bill?.lineItems)
          ? item.bill.lineItems
          : [];
    const cid = String(
      item.inv.customerId || item.inv.companyId || item.inv.customerName || item.inv.companyName || ''
    )
      .trim()
      .toLowerCase();

    if (billLines.length > 0) {
      for (const bl of billLines) {
        if (fuelSurchargeMode === 'without_fuel' && isFuelSurchargeItem(bl)) {
          continue;
        }
        const sName = bl.itemName || bl.service || bl.item || bl.itemCode || 'General Postal Service';
        const cat = categorizeServiceLine(sName);
        const qty = Number(bl.qty ?? bl.quantity ?? 1);
        const lineTotalEx = Number(
          bl.customerLineTotalExGst ?? bl.customerAmountExGst ?? bl.amount ?? 0
        );
        const commLineEx = Number(bl.billLineTotalExGst ?? bl.amount ?? 0);
        recordServiceLine(sName, cat, qty, lineTotalEx, commLineEx, cid);
      }
    } else if (invItems.length > 0) {
      const itemsAreEx = areInvoiceItemsExGst(item.inv);
      const hasLinkedComm = Boolean(item.bill) || item.inv.linkedBillSubtotalExGst !== undefined;
      const effectiveRate =
        hasLinkedComm && item.subtotalExGst > 0
          ? item.commissionExGst / item.subtotalExGst
          : 0.70;
      for (const ii of invItems) {
        if (fuelSurchargeMode === 'without_fuel' && isFuelSurchargeItem(ii)) {
          continue;
        }
        const sName = ii.service || ii.item || ii.itemName || 'Standard Service';
        const cat = categorizeServiceLine(sName);
        const qty = Number(ii.qty || ii.quantity || 1);
        const amount = Number(ii.totalAmount || ii.amount || 0);
        const amountEx = itemsAreEx ? amount : (amount > 0 ? amount / 1.1 : 0);
        const comm = amountEx * effectiveRate;
        recordServiceLine(sName, cat, qty, amountEx, comm, cid);
      }

      // If fuel surcharge was defined at header level on invoice and not in items array,
      // and we are in with_fuel mode, ensure it's recorded in serviceMap
      if (fuelSurchargeMode === 'with_fuel') {
        const hasFuelInItems = invItems.some(isFuelSurchargeItem);
        if (!hasFuelInItems && (item.inv.includeFuelSurcharge || Number(item.inv.fuelSurchargeAmount || 0) > 0)) {
          const fuelAmt = Number(item.inv.fuelSurchargeAmount || 0);
          if (fuelAmt > 0) {
            recordServiceLine('Fuel Surcharge', 'Fuel Surcharge', 1, fuelAmt, fuelAmt * effectiveRate, cid);
          }
        }
      }
    } else {
      // Single line fallback
      const sName = item.normalizedType === 'MP Products' ? 'MailPlus Consumables' : 'Core Logistics Services';
      const cat = categorizeServiceLine(sName);
      recordServiceLine(sName, cat, 1, item.subtotalExGst, item.commissionExGst, cid);
    }
  }

  const byService: ServiceLineBreakdownRow[] = Array.from(serviceMap.values())
    .map((s) => {
      const retained = Math.max(0, s.totalAmount - s.commissionAmount);
      const marginPct = s.totalAmount > 0 ? Math.round((retained / s.totalAmount) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((s.totalAmount / totalInvoicedExGst) * 1000) / 10 : 0;
      const avgRate = s.quantity > 0 ? Math.round((s.totalAmount / s.quantity) * 100) / 100 : 0;
      return {
        serviceName: s.serviceName,
        category: s.category,
        quantity: s.quantity,
        uniqueCompaniesCount: s.customerIds.size,
        averageUnitRate: avgRate,
        totalBilledExGst: Math.round(s.totalAmount * 100) / 100,
        totalCommissionExGst: Math.round(s.commissionAmount * 100) / 100,
        franchisorRetainedExGst: Math.round(retained * 100) / 100,
        marginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.totalBilledExGst - a.totalBilledExGst);

  // 8. Group by Invoice Type
  const typeMap = new Map<string, {
    invoicesCount: number;
    invoicedEx: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  for (const item of filteredInvoices) {
    const t = item.normalizedType;
    const curr = typeMap.get(t) || { invoicesCount: 0, invoicedEx: 0, commissionEx: 0, retainedEx: 0 };
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    typeMap.set(t, curr);
  }

  const byInvoiceType: InvoiceTypeBreakdownRow[] = Array.from(typeMap.entries())
    .map(([invoiceType, data]) => {
      const retained = Math.max(0, data.invoicedEx - data.commissionEx);
      const marginPct = data.invoicedEx > 0 ? Math.round((retained / data.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((data.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      return {
        invoiceType,
        invoicesCount: data.invoicesCount,
        totalInvoicedExGst: Math.round(data.invoicedEx * 100) / 100,
        totalCommissionExGst: Math.round(data.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(retained * 100) / 100,
        marginPercent: marginPct,
        shareOfTotalPercent: sharePct,
      };
    })
    .sort((a, b) => b.totalInvoicedExGst - a.totalInvoicedExGst);

  // 9. Group by Customer (Top Client Concentration)
  const customerMap = new Map<string, {
    customerId: string;
    customerEntityId?: string;
    companyDocumentId?: string;
    customerName: string;
    partnerChannel: CustomerPartnerChannel;
    companyStatus?: string;
    hasScheduledCancellation?: boolean;
    scheduledCancellationDate?: string;
    cancellationDate?: string;
    lastInvoiceDate: string;
    state: string;
    franchiseeName: string;
    invoicesCount: number;
    invoicedEx: number;
    commissionEx: number;
    retainedEx: number;
    invoices: CustomerLedgerInvoiceRow[];
  }>();

  for (const item of filteredInvoices) {
    const cid = String(item.inv.customerId || item.inv.companyId || 'unassigned');
    const entityId = String(item.inv.customerEntityId || '').trim() || undefined;
    const compDocId = String(item.inv.companyDocumentId || item.inv.companyId || '').trim() || undefined;
    const cname = String(item.inv.customerName || item.inv.companyName || 'Corporate Client').trim();
    const fname = String(item.inv.franchiseeName || item.bill?.franchiseeName || 'MailPlus').trim();
    const ch = (item.inv.partnerChannel as CustomerPartnerChannel) || 'Standard (BAU)';
    const cstatus = String(item.inv.companyStatus || '').trim() || undefined;
    const hasSchedCancel = Boolean(item.inv.hasScheduledCancellation);
    const rawSchedCancelDate = String(item.inv.scheduledCancellationDate || '').trim();
    const schedCancelDate = rawSchedCancelDate
      ? normalizeDateIso(rawSchedCancelDate) || rawSchedCancelDate
      : undefined;
    const rawCancelDate = String(item.inv.cancellationDate || '').trim();
    const cancelDate = rawCancelDate
      ? normalizeDateIso(rawCancelDate) || rawCancelDate
      : undefined;
    const rawInvDate = String(item.inv.invoiceDate || '').trim();
    const invDateIso = normalizeDateIso(rawInvDate);

    const curr = customerMap.get(cid) || {
      customerId: cid,
      customerEntityId: entityId,
      companyDocumentId: compDocId,
      customerName: cname,
      partnerChannel: ch,
      companyStatus: cstatus,
      hasScheduledCancellation: hasSchedCancel,
      scheduledCancellationDate: schedCancelDate,
      cancellationDate: cancelDate,
      lastInvoiceDate: '',
      state: item.state,
      franchiseeName: fname,
      invoicesCount: 0,
      invoicedEx: 0,
      commissionEx: 0,
      retainedEx: 0,
      invoices: [],
    };
    if (!curr.customerEntityId && entityId) {
      curr.customerEntityId = entityId;
    }
    if (!curr.companyDocumentId && compDocId) {
      curr.companyDocumentId = compDocId;
    }
    if (!curr.companyStatus && cstatus) {
      curr.companyStatus = cstatus;
    }
    if (!curr.hasScheduledCancellation && hasSchedCancel) {
      curr.hasScheduledCancellation = true;
    }
    if (!curr.scheduledCancellationDate && schedCancelDate) {
      curr.scheduledCancellationDate = schedCancelDate;
    }
    if (!curr.cancellationDate && cancelDate) {
      curr.cancellationDate = cancelDate;
    }
    if (invDateIso && (!curr.lastInvoiceDate || invDateIso > curr.lastInvoiceDate)) {
      curr.lastInvoiceDate = invDateIso;
    }
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    if (includeInvoices) {
      curr.invoices.push({
        id: String(item.inv.id || '').trim(),
        documentId: String(item.inv.invoiceDocumentID || item.inv.documentId || '').trim(),
        invoiceDate: invDateIso || rawInvDate,
        invoiceType: item.normalizedType,
        status: item.isPaid
          ? String(item.inv.invoiceStatus || item.inv.status || 'Paid').trim()
          : String(item.inv.invoiceStatus || item.inv.status || 'Awaiting Payment').trim(),
        isPaid: item.isPaid,
        subtotalExGst: Math.round(item.subtotalExGst * 100) / 100,
        gstAmount: Math.round(item.gstAmount * 100) / 100,
        totalIncGst: Math.round(item.totalIncGst * 100) / 100,
        commissionExGst: Math.round(item.commissionExGst * 100) / 100,
        retainedExGst: Math.round(item.retainedExGst * 100) / 100,
        franchiseeName: fname,
      });
    }
    customerMap.set(cid, curr);
  }

  const byCustomer: CustomerBreakdownRow[] = Array.from(customerMap.values())
    .map((c) => {
      const marginPct = c.invoicedEx > 0 ? Math.round((c.retainedEx / c.invoicedEx) * 1000) / 10 : 0;
      const sharePct = totalInvoicedExGst > 0 ? Math.round((c.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
      const sortedInvoices = [...c.invoices].sort((a, b) => {
        const dateCmp = b.invoiceDate.localeCompare(a.invoiceDate);
        if (dateCmp !== 0) return dateCmp;
        return b.documentId.localeCompare(a.documentId, undefined, { numeric: true });
      });
      const c12 = customerRolling12Map.get(c.customerId);
      const cRev12 = c12 ? Math.round(c12.revIncGst * 100) / 100 : 0;
      const cDebt12 = c12 ? Math.round(c12.debtIncGst * 100) / 100 : 0;
      const cDebtorDays = cRev12 > 0
        ? Math.round(((cDebt12 / cRev12) * 365) * 10) / 10
        : null;
      return {
        customerId: c.customerId,
        customerEntityId: c.customerEntityId,
        companyDocumentId: c.companyDocumentId,
        customerName: c.customerName,
        partnerChannel: c.partnerChannel,
        companyStatus: c.companyStatus,
        hasScheduledCancellation: c.hasScheduledCancellation,
        scheduledCancellationDate: c.scheduledCancellationDate,
        cancellationDate: c.cancellationDate,
        lastInvoiceDate: c.lastInvoiceDate || undefined,
        state: c.state,
        franchiseeName: c.franchiseeName,
        invoicesCount: c.invoicesCount,
        totalInvoicedExGst: Math.round(c.invoicedEx * 100) / 100,
        totalCommissionExGst: Math.round(c.commissionEx * 100) / 100,
        franchisorRetainedExGst: Math.round(c.retainedEx * 100) / 100,
        marginPercent: marginPct,
        shareOfTotalPercent: sharePct,
        debtorDays: cDebtorDays,
        outstandingDebtIncGst: cDebt12,
        rolling12MonthsRevenueIncGst: cRev12,
        invoices: sortedInvoices,
      };
    })
    .sort((a, b) => b.totalInvoicedExGst - a.totalInvoicedExGst);
  // Full list of customers returned (no slice limit) for complete ledger audit

  // Compute Customer Portfolio Health & Concentration Metrics
  const totalCustomersCount = byCustomer.length;
  let top10InvoicedExGst = 0;
  let top20InvoicedExGst = 0;
  let singleInvoiceCount = 0;
  let recurringCount = 0;

  for (let i = 0; i < byCustomer.length; i++) {
    const c = byCustomer[i];
    if (i < 10) top10InvoicedExGst += c.totalInvoicedExGst;
    if (i < 20) top20InvoicedExGst += c.totalInvoicedExGst;
    if (c.invoicesCount === 1) {
      singleInvoiceCount++;
    } else {
      recurringCount++;
    }
  }

  const top10ConcentrationPercent = totalInvoicedExGst > 0
    ? Math.round((top10InvoicedExGst / totalInvoicedExGst) * 1000) / 10
    : 0;
  const top20ConcentrationPercent = totalInvoicedExGst > 0
    ? Math.round((top20InvoicedExGst / totalInvoicedExGst) * 1000) / 10
    : 0;
  const avgSpend = totalCustomersCount > 0
    ? Math.round((totalInvoicedExGst / totalCustomersCount) * 100) / 100
    : 0;

  const sortedSpends = byCustomer.map((c) => c.totalInvoicedExGst).sort((a, b) => a - b);
  const mid = Math.floor(sortedSpends.length / 2);
  const medianSpend = sortedSpends.length === 0
    ? 0
    : sortedSpends.length % 2 !== 0
      ? sortedSpends[mid]
      : Math.round(((sortedSpends[mid - 1] + sortedSpends[mid]) / 2) * 100) / 100;

  const customerPortfolio: CustomerPortfolioSummary = {
    totalCustomersCount,
    top10ConcentrationPercent,
    top20ConcentrationPercent,
    averageSpendPerCustomerExGst: avgSpend,
    medianSpendPerCustomerExGst: medianSpend,
    singleInvoiceCustomersCount: singleInvoiceCount,
    recurringCustomersCount: recurringCount,
    recurringPercentage: totalCustomersCount > 0 ? Math.round((recurringCount / totalCustomersCount) * 1000) / 10 : 0,
  };

  // 10. Compute Quarterly and Yearly Trends
  const quarterlyTrends = computeQuarterlyTrends(monthlyTrends);
  const yearlyTrends = computeYearlyTrends(monthlyTrends);

  // 11. Compute Period Comparison (MoM / QoQ / YoY Movement)
  const comparisonMode = options.comparisonMode && options.comparisonMode !== 'none'
    ? options.comparisonMode
    : 'mom';
  const periodComparison = computePeriodComparison(
    invoices,
    bills,
    franchiseeStateMap,
    comparisonAnchorMonth,
    availableMonths,
    comparisonMode,
    options
  );

  // 10. Group by Partner Channel (Secure Cash, NeoPost, Iron Mountain, Dashback, Standard BAU)
  const partnerChannelMap = new Map<CustomerPartnerChannel, {
    customers: Set<string>;
    invoicesCount: number;
    invoicedEx: number;
    invoicedInc: number;
    commissionEx: number;
    retainedEx: number;
  }>();

  const channels: CustomerPartnerChannel[] = ['Secure Cash', 'NeoPost', 'Iron Mountain', 'Dashback', 'Standard (BAU)'];
  for (const ch of channels) {
    partnerChannelMap.set(ch, {
      customers: new Set<string>(),
      invoicesCount: 0,
      invoicedEx: 0,
      invoicedInc: 0,
      commissionEx: 0,
      retainedEx: 0,
    });
  }

  for (const item of filteredInvoices) {
    const ch = (item.inv.partnerChannel as CustomerPartnerChannel) || 'Standard (BAU)';
    const curr = partnerChannelMap.get(ch) || {
      customers: new Set<string>(),
      invoicesCount: 0,
      invoicedEx: 0,
      invoicedInc: 0,
      commissionEx: 0,
      retainedEx: 0,
    };
    const custKey = item.inv.customerId || item.inv.companyId || item.inv.customerName || '';
    if (custKey) curr.customers.add(custKey);
    curr.invoicesCount++;
    curr.invoicedEx += item.subtotalExGst;
    curr.invoicedInc += item.totalIncGst;
    curr.commissionEx += item.commissionExGst;
    curr.retainedEx += item.retainedExGst;
    partnerChannelMap.set(ch, curr);
  }

  const byPartnerChannel: PartnerChannelBreakdownRow[] = channels.map((channel) => {
    const data = partnerChannelMap.get(channel)!;
    const marginPct = data.invoicedEx > 0 ? Math.round((data.retainedEx / data.invoicedEx) * 1000) / 10 : 0;
    const sharePct = totalInvoicedExGst > 0 ? Math.round((data.invoicedEx / totalInvoicedExGst) * 1000) / 10 : 0;
    return {
      channel,
      customersCount: data.customers.size,
      invoicesCount: data.invoicesCount,
      totalInvoicedExGst: Math.round(data.invoicedEx * 100) / 100,
      totalInvoicedIncGst: Math.round(data.invoicedInc * 100) / 100,
      totalCommissionExGst: Math.round(data.commissionEx * 100) / 100,
      franchisorRetainedExGst: Math.round(data.retainedEx * 100) / 100,
      marginPercent: marginPct,
      shareOfTotalPercent: sharePct,
    };
  });

  // 11. Generate Automated Executive Commentary
  const monthTitle = formatMonthLabel(activeMonth);
  const commentary: string[] = [];

  commentary.push(
    `Total gross customer invoicing for ${monthTitle} reached $${totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST ($${totalInvoicedIncGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} inc GST) across ${totalInvoicesCount} total invoices.`
  );

  commentary.push(
    `Franchisee commission billings totaled $${totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST, yielding a net Franchisor retained margin of $${franchisorRetainedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST (${effectiveMarginPercent}% effective margin).`
  );

  if (topFranchisee) {
    commentary.push(
      `Top performing franchisee was ${topFranchisee.name}, generating $${topFranchisee.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topFranchisee.shareOfTotalPercent}% of national billing) with $${topFranchisee.totalCommissionExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} in commission bills earned.`
    );
  }

  // Partner channel insights
  const partnerSummaries: string[] = [];
  byPartnerChannel.forEach((p) => {
    if (p.channel !== 'Standard (BAU)' && p.totalInvoicedExGst > 0) {
      partnerSummaries.push(
        `${p.channel}: $${p.totalInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} (${p.invoicesCount} invoices, ${p.customersCount} accounts)`
      );
    }
  });
  if (partnerSummaries.length > 0) {
    commentary.push(`Partner program billing breakdown: ${partnerSummaries.join(' • ')}.`);
  }

  if (byState.length > 0) {
    const topState = byState[0];
    commentary.push(
      `${topState.state} represented the largest geographic volume with $${topState.customerInvoicedExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topState.shareOfTotalPercent}% market share) across ${topState.invoicesCount} invoices.`
    );
  }

  if (byService.length > 0) {
    const topService = byService[0];
    commentary.push(
      `Leading revenue service line was "${topService.serviceName}" contributing $${topService.totalBilledExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${topService.shareOfTotalPercent}% share) with ${topService.quantity.toLocaleString()} billable units.`
    );
  }

  if (periodComparison && periodComparison.revenueExGst.prior > 0) {
    const sign = periodComparison.revenueExGst.delta >= 0 ? '+' : '';
    const modeLabel = periodComparison.mode.toUpperCase();
    commentary.splice(1, 0,
      `Movement vs ${periodComparison.baselinePeriodLabel} (${modeLabel}): Revenue changed by ${sign}$${Math.abs(periodComparison.revenueExGst.delta).toLocaleString('en-AU', { minimumFractionDigits: 2 })} (${sign}${periodComparison.revenueExGst.percentDelta}%), with retained franchisor margin shifting by ${periodComparison.effectiveMarginPercent.deltaBps >= 0 ? '+' : ''}${periodComparison.effectiveMarginPercent.deltaBps} bps.`
    );
  }

  // 12. Compute Daily Revenue as working day average accounting for state public holidays
  const { dailyRevenue, dailyRevenueSummary } = computeDailyRevenue(
    filteredInvoices,
    activeMonth,
    totalInvoicedExGst,
    totalInvoicedIncGst,
    totalCommissionExGst,
    franchisorRetainedExGst,
    selectedStatesSet
  );

  commentary.push(
    `Working day average revenue was $${dailyRevenueSummary.averageDailyRevenueExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST across ${dailyRevenueSummary.totalWorkingDays} working days in ${formatMonthLabel(activeMonth)}, adjusted for state-specific public holidays.`
  );

  const fuelSurchargeEffectiveRatePercent = serviceRevenueWithoutFuelExGst > 0
    ? Math.round((totalFuelSurchargeExGst / serviceRevenueWithoutFuelExGst) * 10000) / 100
    : 0;

  const fuelSurchargeMetrics: FuelSurchargeMetrics = {
    totalFuelSurchargeExGst: Math.round(totalFuelSurchargeExGst * 100) / 100,
    totalFuelSurchargeGst: Math.round(totalFuelSurchargeGst * 100) / 100,
    totalFuelSurchargeIncGst: Math.round(totalFuelSurchargeIncGst * 100) / 100,
    serviceRevenueWithFuelExGst: Math.round(serviceRevenueWithFuelExGst * 100) / 100,
    serviceRevenueWithFuelIncGst: Math.round(serviceRevenueWithFuelIncGst * 100) / 100,
    serviceRevenueWithoutFuelExGst: Math.round(serviceRevenueWithoutFuelExGst * 100) / 100,
    serviceRevenueWithoutFuelIncGst: Math.round(serviceRevenueWithoutFuelIncGst * 100) / 100,
    fuelSurchargeEffectiveRatePercent,
    serviceInvoicesWithFuelCount,
    totalServiceInvoicesCount,
  };

  if (fuelSurchargeMetrics.totalFuelSurchargeExGst > 0) {
    if (fuelSurchargeMode === 'without_fuel') {
      commentary.push(
        `Report viewed in Base Service Mode (Without Fuel Surcharge). Pure service billing totaled $${fuelSurchargeMetrics.serviceRevenueWithoutFuelExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} ex GST, with $${fuelSurchargeMetrics.totalFuelSurchargeExGst.toLocaleString('en-AU', { minimumFractionDigits: 2 })} in fuel surcharges excluded across ${fuelSurchargeMetrics.serviceInvoicesWithFuelCount} indexed service invoices.`
      );
    } else {
      commentary.push(
        `Service invoices included $${fuelSurchargeMetrics.totalFuelSurchargeExGst.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ex GST in fuel surcharges across ${fuelSurchargeMetrics.serviceInvoicesWithFuelCount} indexed invoices (an effective surcharge rate of ${fuelSurchargeMetrics.fuelSurchargeEffectiveRatePercent}% on base service delivery).`
      );
    }
  }

  const overallDebtorDays = rolling12RevenueIncGst > 0
    ? Math.round(((rolling12OutstandingDebtIncGst / rolling12RevenueIncGst) * 365) * 10) / 10
    : null;

  const kpis: FinancialSummaryKPIs = {
    totalInvoicedExGst: Math.round(totalInvoicedExGst * 100) / 100,
    totalInvoicedGst: Math.round(totalInvoicedGst * 100) / 100,
    totalInvoicedIncGst: Math.round(totalInvoicedIncGst * 100) / 100,
    grossInvoicedExGst: Math.round((totalInvoicedExGst + totalCreditMemosExGst) * 100) / 100,
    totalCreditMemosExGst: Math.round(totalCreditMemosExGst * 100) / 100,
    totalCreditMemosIncGst: Math.round(totalCreditMemosIncGst * 100) / 100,
    totalCommissionExGst: Math.round(totalCommissionExGst * 100) / 100,
    totalCommissionGst: Math.round(totalCommissionGst * 100) / 100,
    totalCommissionIncGst: Math.round(totalCommissionIncGst * 100) / 100,
    grossCommissionExGst: Math.round((totalCommissionExGst + totalBillCreditsExGst) * 100) / 100,
    totalBillCreditsExGst: Math.round(totalBillCreditsExGst * 100) / 100,
    totalBillCreditsIncGst: Math.round(totalBillCreditsIncGst * 100) / 100,
    franchisorRetainedExGst: Math.round(franchisorRetainedExGst * 100) / 100,
    franchisorEffectiveMarginPercent: effectiveMarginPercent,
    averageInvoiceValueExGst,
    totalInvoicesCount,
    paidInvoicesCount: paidCount,
    awaitingInvoicesCount: awaitingCount,
    collectionRatePercent,
    debtorDays: overallDebtorDays,
    outstandingDebtIncGst: Math.round(rolling12OutstandingDebtIncGst * 100) / 100,
    rolling12MonthsRevenueIncGst: Math.round(rolling12RevenueIncGst * 100) / 100,
    fuelSurcharge: fuelSurchargeMetrics,
    topFranchisee,
  };

  // 10. Invoice-Level Ledger with Line Items (newest-first, omitted when includeInvoices === false)
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const invoicesLedger: InvoiceLedgerRow[] = !includeInvoices
    ? []
    : filteredInvoices
      .map((item) => {
        const invItems = item.inv.items || [];
        const billLines =
          Array.isArray(item.bill?.lines) && item.bill.lines.length > 0
            ? item.bill.lines
            : Array.isArray(item.bill?.lineItems)
              ? item.bill.lineItems
              : [];
        const lineItems: InvoiceLineItemDetail[] = [];

        if (billLines.length > 0) {
          for (const bl of billLines) {
            if (fuelSurchargeMode === 'without_fuel' && isFuelSurchargeItem(bl)) {
              continue;
            }
            const itemName = bl.itemName || bl.service || bl.item || bl.itemCode || 'General Postal Service';
            const qty = Number(bl.qty ?? bl.quantity ?? 1);
            const lineTotalEx = Number(
              bl.customerLineTotalExGst ?? bl.customerAmountExGst ?? bl.amount ?? 0
            );
            const commTotalEx = Number(bl.billLineTotalExGst ?? bl.amount ?? 0);
            const unitRateEx =
              bl.customerUnitRate !== undefined && bl.customerUnitRate !== null
                ? Number(bl.customerUnitRate)
                : bl.rate !== undefined && bl.rate !== null
                  ? Number(bl.rate)
                  : qty > 0
                    ? lineTotalEx / qty
                    : lineTotalEx;
            const retainedEx =
              bl.franchisorRetainedExGst !== undefined && bl.franchisorRetainedExGst !== null
                ? Number(bl.franchisorRetainedExGst)
                : Math.max(0, lineTotalEx - commTotalEx);
            lineItems.push({
              itemName,
              itemCode: bl.itemCode,
              category: categorizeServiceLine(itemName),
              qty,
              unitRateExGst: round2(unitRateEx),
              lineTotalExGst: round2(lineTotalEx),
              commissionTotalExGst: round2(commTotalEx),
              retainedExGst: round2(retainedEx),
            });
          }
        } else if (invItems.length > 0) {
          const itemsAreEx = areInvoiceItemsExGst(item.inv);
          const hasLinkedComm = Boolean(item.bill) || item.inv.linkedBillSubtotalExGst !== undefined;
          const effectiveRate =
            hasLinkedComm && item.subtotalExGst > 0
              ? item.commissionExGst / item.subtotalExGst
              : 0.7;
          for (const ii of invItems) {
            if (fuelSurchargeMode === 'without_fuel' && isFuelSurchargeItem(ii)) {
              continue;
            }
            const itemName = ii.service || ii.item || ii.itemName || 'Standard Service';
            const qty = Number(ii.qty || ii.quantity || 1);
            const rawAmount = Number(ii.totalAmount || ii.amount || 0);
            const lineTotalEx = itemsAreEx ? rawAmount : rawAmount > 0 ? rawAmount / 1.1 : 0;
            const rawRate = ii.rate !== undefined && ii.rate !== null ? Number(ii.rate) : undefined;
            const unitRateEx =
              rawRate !== undefined
                ? itemsAreEx
                  ? rawRate
                  : rawRate > 0
                    ? rawRate / 1.1
                    : 0
                : qty > 0
                  ? lineTotalEx / qty
                  : lineTotalEx;
            const commTotalEx = lineTotalEx * effectiveRate;
            const retainedEx = Math.max(0, lineTotalEx - commTotalEx);
            lineItems.push({
              itemName,
              itemCode: ii.itemCode,
              category: categorizeServiceLine(itemName),
              qty,
              unitRateExGst: round2(unitRateEx),
              lineTotalExGst: round2(lineTotalEx),
              commissionTotalExGst: round2(commTotalEx),
              retainedExGst: round2(retainedEx),
            });
          }

          if (fuelSurchargeMode === 'with_fuel') {
            const hasFuelInItems = invItems.some(isFuelSurchargeItem);
            const fuelAmt = Number(item.inv.fuelSurchargeAmount || 0);
            if (!hasFuelInItems && (item.inv.includeFuelSurcharge || fuelAmt > 0) && fuelAmt > 0) {
              const commFuel = fuelAmt * effectiveRate;
              lineItems.push({
                itemName: 'Fuel Surcharge',
                category: 'Fuel Surcharge',
                qty: 1,
                unitRateExGst: round2(fuelAmt),
                lineTotalExGst: round2(fuelAmt),
                commissionTotalExGst: round2(commFuel),
                retainedExGst: round2(Math.max(0, fuelAmt - commFuel)),
              });
            }
          }
        } else {
          const fallbackName =
            item.normalizedType === 'MP Products'
              ? 'MailPlus Consumables'
              : 'Core Logistics Services';
          lineItems.push({
            itemName: fallbackName,
            category: categorizeServiceLine(fallbackName),
            qty: 1,
            unitRateExGst: round2(item.subtotalExGst),
            lineTotalExGst: round2(item.subtotalExGst),
            commissionTotalExGst: round2(item.commissionExGst),
            retainedExGst: round2(item.retainedExGst),
          });
        }

        // Append linked Credit Memos as separate negative line items so they subtract cleanly
        const rawCreditMemos = Array.isArray((item.inv as any).creditMemos)
          ? ((item.inv as any).creditMemos as Array<Record<string, any>>)
          : [];
        const totalCreditEx = Number((item.inv as any).creditAmountTotalExGst || 0);
        const totalBillCreditEx = Number((item.bill as any)?.billCreditTotalExGst || 0);

        if (rawCreditMemos.length > 0) {
          for (const cm of rawCreditMemos) {
            const cmEx =
              Number(cm.amountExGst ?? cm.creditAmountExGst ?? cm.subtotalExGst ?? 0) ||
              (Number(cm.amountIncGst ?? cm.creditAmountIncGst ?? cm.totalAmount ?? 0) / 1.1);
            if (!(cmEx > 0)) continue;
            const share = totalCreditEx > 0 ? cmEx / totalCreditEx : 1 / rawCreditMemos.length;
            const cmCommEx = totalBillCreditEx > 0 ? totalBillCreditEx * share : cmEx * 0.7;
            const cmRetainedEx = cmEx - cmCommEx;
            const cmNum = String(
              cm.documentNumber || cm.creditMemoNumber || cm.creditMemoId || cm.id || ''
            ).trim();
            const cmReason = String(cm.reason || cm.memo || cm.description || '').trim();
            lineItems.push({
              itemName: `Credit Memo${cmNum ? ` #${cmNum}` : ''}${cmReason ? ` — ${cmReason}` : ''}`,
              itemCode: cmNum || undefined,
              category: 'Credit Memo',
              qty: 1,
              unitRateExGst: -round2(cmEx),
              lineTotalExGst: -round2(cmEx),
              commissionTotalExGst: -round2(cmCommEx),
              retainedExGst: -round2(cmRetainedEx),
              isCreditMemo: true,
            });
          }
        } else if (totalCreditEx > 0) {
          const cmCommEx = totalBillCreditEx > 0 ? totalBillCreditEx : totalCreditEx * 0.7;
          const cmRetainedEx = totalCreditEx - cmCommEx;
          lineItems.push({
            itemName: 'Credit Memo Applied',
            category: 'Credit Memo',
            qty: 1,
            unitRateExGst: -round2(totalCreditEx),
            lineTotalExGst: -round2(totalCreditEx),
            commissionTotalExGst: -round2(cmCommEx),
            retainedExGst: -round2(cmRetainedEx),
            isCreditMemo: true,
          });
        }

        const rawInvDate = String(item.inv.invoiceDate || '').trim();
        const invDateIso = normalizeDateIso(rawInvDate) || rawInvDate;
        const docId = String(item.inv.invoiceDocumentID || item.inv.documentId || '').trim();
        const id = String(item.inv.id || '').trim();
        const cid = String(item.inv.customerId || item.inv.companyId || 'unassigned');
        const cname = String(item.inv.customerName || item.inv.companyName || 'Corporate Client').trim();
        const fname = String(item.inv.franchiseeName || item.bill?.franchiseeName || 'MailPlus').trim();
        const marginPct =
          item.subtotalExGst > 0
            ? Math.round((item.retainedExGst / item.subtotalExGst) * 1000) / 10
            : 0;

        return {
          id,
          documentId: docId,
          invoiceDate: invDateIso,
          customerId: cid,
          customerName: cname,
          state: item.state,
          franchiseeName: fname,
          invoiceType: item.normalizedType,
          status: item.isPaid
            ? String(item.inv.invoiceStatus || item.inv.status || 'Paid').trim()
            : String(item.inv.invoiceStatus || item.inv.status || 'Awaiting Payment').trim(),
          isPaid: item.isPaid,
          subtotalExGst: round2(item.subtotalExGst),
          gstAmount: round2(item.gstAmount),
          totalIncGst: round2(item.totalIncGst),
          commissionExGst: round2(item.commissionExGst),
          retainedExGst: round2(item.retainedExGst),
          marginPercent: marginPct,
          lineItemsCount: lineItems.length,
          lineItems,
        };
      })
      .sort((a, b) => {
        if (a.invoiceDate !== b.invoiceDate) {
          return a.invoiceDate > b.invoiceDate ? -1 : 1;
        }
        return fastNumericCollator.compare(b.documentId, a.documentId);
      });

  return {
    selectedMonth: activeMonth,
    availableMonths,
    availableFranchisees,
    availableCompanyStatuses,
    hasUnknownCompanyStatus,
    availableCustomers,
    availableInvoiceTypes,
    kpis,
    periodComparison,
    fuelSurchargeMetrics,
    fuelSurchargeMode,
    byFranchisee,
    byState,
    byService,
    byInvoiceType,
    byCustomer,
    invoicesLedger,
    customerPortfolio,
    byPartnerChannel,
    dailyRevenue,
    dailyRevenueSummary,
    monthlyTrends,
    quarterlyTrends,
    yearlyTrends,
    executiveCommentary: commentary,
    generatedAt: new Date().toISOString(),
  };
}

const FRANCHISEE_SALES_JOURNAL_PATTERN =
  /\bfranchisee?\s+sales?\b|\bfranchise\s+(?:territory\s+)?income\b/i;

/**
 * Returns true when a manual journal entry relates to franchisee/franchise sales
 * or franchise territory income (e.g. NetSuite 42110) and must be ignored in P&L.
 */
export function isFranchiseeSalesJournal(journal: ManualJournalEntry): boolean {
  const headerTexts = [journal.headerMemo, journal.journalMapping];
  if (headerTexts.some((t) => t && FRANCHISEE_SALES_JOURNAL_PATTERN.test(String(t)))) {
    return true;
  }

  const lines = Array.isArray(journal.lines) ? journal.lines : [];
  return lines.some((line) => {
    const code = String(line.accountCode || '').trim();
    if (code === '42110') return true;
    const lineTexts = [line.account, line.accountName, line.memo, line.journalMapping];
    return lineTexts.some((t) => t && FRANCHISEE_SALES_JOURNAL_PATTERN.test(String(t)));
  });
}

/**
 * Builds a Finance-Manager-grade P&L Ledger combining Gross Invoices (+) and
 * Credit Memos (-) as distinct chronological entries with zero double-counting.
 */
export function buildPnLLedger(
  rawInvoices: RawInvoiceData[],
  bills: RawFranchiseeBillData[],
  rawCreditMemos: RawCreditMemoData[],
  franchiseeStateMap: Map<string, string>,
  options: FilterOptions & {
    entryType?: 'all' | 'invoice' | 'credit_memo' | 'journal';
    journals?: ManualJournalEntry[];
    includeJournals?: boolean;
  } = {}
): PnLLedgerResult {
  const invoices = filterCustomerInvoices(rawInvoices);
  const creditMemos = filterCustomerCreditMemos(rawCreditMemos);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const fuelSurchargeMode = options.fuelSurchargeMode === 'without_fuel' ? 'without_fuel' : 'with_fuel';
  const entryTypeFilter = options.entryType || 'all';

  // Preserve original invoice status & map for credit memo cross-referencing
  const originalInvoiceById = new Map<string, RawInvoiceData>();
  const originalInvoiceByDocId = new Map<string, RawInvoiceData>();
  const grossInvoicesInput: RawInvoiceData[] = invoices.map((inv) => {
    if (inv.id) originalInvoiceById.set(String(inv.id), inv);
    const docId = String(inv.invoiceDocumentID || inv.documentId || '').trim();
    if (docId) originalInvoiceByDocId.set(docId.toUpperCase(), inv);
    return {
      ...inv,
      creditAmountTotalExGst: 0,
      creditAmountTotalIncGst: 0,
      creditMemos: undefined,
    } as RawInvoiceData;
  });

  const grossBillsInput: RawFranchiseeBillData[] = bills.map((b) => ({
    ...b,
    billCreditTotalExGst: 0,
    billCreditTotalIncGst: 0,
  }));

  const grossReport = computeFinancialReport(
    grossInvoicesInput,
    grossBillsInput,
    franchiseeStateMap,
    {
      ...options,
      includeInvoices: true,
    }
  );

  const invoiceRows: InvoiceLedgerRow[] = grossReport.invoicesLedger.map((row) => ({
    ...row,
    entryType: 'invoice',
  }));

  // Build filter sets for credit memos matching computeFinancialReport semantics
  const hasCustomDateRange = Boolean(
    (options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate)) ||
    (options.endDate && /^\d{4}-\d{2}-\d{2}$/.test(options.endDate))
  );
  const startDate = options.startDate?.trim() || '';
  const endDate = options.endDate?.trim() || '';

  const normalizeMultiFilter = (val?: string | string[]): string[] => {
    if (!val) return [];
    const arr = Array.isArray(val) ? val : val.split(',');
    return arr.map((v) => v.trim()).filter((v) => v && v.toLowerCase() !== 'all');
  };

  const explicitMonths = Array.isArray(options.months)
    ? options.months.map((m) => m.trim()).filter((m) => /^\d{4}-\d{2}$/.test(m))
    : normalizeMultiFilter(options.month).filter((m) => /^\d{4}-\d{2}$/.test(m));
  const selectedMonthsSet: Set<string> | null =
    !hasCustomDateRange && explicitMonths.length > 0 ? new Set(explicitMonths) : null;

  const statesList = normalizeMultiFilter(options.state).map((s) => s.toUpperCase());
  const selectedStatesSet = statesList.length > 0 ? new Set(statesList) : null;

  const franchiseesList = normalizeMultiFilter(options.franchiseeId);
  const selectedFranchiseesSet =
    franchiseesList.length > 0
      ? new Set(franchiseesList.map((f) => f.toLowerCase()))
      : null;

  const customersList = normalizeMultiFilter(options.customerId);
  const selectedCustomersSet = customersList.length > 0 ? new Set(customersList) : null;

  const invoiceTypesList = normalizeMultiFilter(options.invoiceType);
  const selectedInvoiceTypesSet =
    invoiceTypesList.length > 0 ? new Set(invoiceTypesList.map((t) => t.toLowerCase())) : null;

  const statusesList = normalizeMultiFilter(options.status).map((s) => s.toLowerCase());
  const selectedStatusesSet = statusesList.length > 0 ? new Set(statusesList) : null;

  const partnerChannelsList = normalizeMultiFilter(options.partnerChannel);
  const selectedPartnerChannelsSet =
    partnerChannelsList.length > 0 ? new Set(partnerChannelsList) : null;

  const companyStatusesList = normalizeMultiFilter(options.companyStatus);
  const selectedCompanyStatusesSet =
    companyStatusesList.length > 0 ? new Set(companyStatusesList) : null;

  const schedCancelList = normalizeMultiFilter(options.scheduledCancellation).map((s) =>
    s.toLowerCase()
  );
  const selectedSchedCancelSet = schedCancelList.length > 0 ? new Set(schedCancelList) : null;

  // Map bills by bill ID and linked invoice keys for accurate commission clawback lookup
  const billLookup = buildBillLookup(bills);

  const seenCmKeys = new Set<string>();
  const creditMemoRows: InvoiceLedgerRow[] = [];

  const pushCreditMemoRow = (cm: RawCreditMemoData, linkedInv?: RawInvoiceData) => {
    const cmDocNum = String(cm.creditMemoNumber || cm.id || '').trim();
    const dedupeKey = (cm.creditMemoInternalId || cmDocNum || cm.id || '').toUpperCase();
    if (dedupeKey && seenCmKeys.has(dedupeKey)) return;
    if (dedupeKey) seenCmKeys.add(dedupeKey);

    const cmDateIso = normalizeDateIso(cm.creditDate) || String(cm.creditDate || '').trim();
    const cmMonth =
      (cm.creditMonth && /^\d{4}-\d{2}$/.test(cm.creditMonth) ? cm.creditMonth : '') ||
      extractBillingMonth(cmDateIso);

    if (hasCustomDateRange) {
      if (!cmDateIso) return;
      if (startDate && cmDateIso < startDate) return;
      if (endDate && cmDateIso > endDate) return;
    } else if (selectedMonthsSet) {
      if (!cmMonth || !selectedMonthsSet.has(cmMonth)) return;
    }

    const franId = String(cm.franchiseeId || linkedInv?.franchiseeId || '').trim();
    const franName = String(cm.franchiseeName || linkedInv?.franchiseeName || 'MailPlus').trim();
    const resolvedState = normalizeState(
      cm.state ||
      linkedInv?.state ||
      (franId ? franchiseeStateMap.get(franId) : undefined) ||
      (franName ? franchiseeStateMap.get(franName.toLowerCase()) : undefined)
    );

    if (selectedStatesSet && !selectedStatesSet.has(resolvedState.toUpperCase())) return;
    if (selectedFranchiseesSet) {
      const fIdLow = franId.toLowerCase();
      const fNameLow = franName.toLowerCase();
      const matched =
        (fIdLow && selectedFranchiseesSet.has(fIdLow)) ||
        (fNameLow && selectedFranchiseesSet.has(fNameLow));
      if (!matched) return;
    }

    const cid = String(
      cm.linkedCompanyId || linkedInv?.customerId || linkedInv?.companyId || cm.customerInternalId || 'unassigned'
    );
    if (selectedCustomersSet) {
      const candidates = [
        cid,
        cm.linkedCompanyId,
        cm.customerInternalId,
        linkedInv?.customerId,
        linkedInv?.companyId,
        linkedInv?.customerEntityId,
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
      if (!candidates.some((c) => selectedCustomersSet.has(c))) return;
    }

    const partnerChannel =
      cm.partnerChannel || linkedInv?.partnerChannel || ('Standard (BAU)' as CustomerPartnerChannel);
    if (selectedPartnerChannelsSet && !selectedPartnerChannelsSet.has(partnerChannel)) return;

    const compStatus = cm.companyStatus ?? linkedInv?.companyStatus;
    const hasSchedCancel = cm.hasScheduledCancellation ?? linkedInv?.hasScheduledCancellation;
    if (
      !matchesCompanyAndCancellationFilters(
        { companyStatus: compStatus, hasScheduledCancellation: hasSchedCancel } as RawInvoiceData,
        options.companyStatus,
        options.scheduledCancellation
      )
    ) {
      return;
    }

    const linkedNormType = linkedInv
      ? normalizeInvoiceType(linkedInv.invoiceType)
      : 'Credit Memo';
    if (selectedInvoiceTypesSet) {
      const matchesLinked = selectedInvoiceTypesSet.has(linkedNormType.toLowerCase());
      const matchesCm = selectedInvoiceTypesSet.has('credit memo');
      if (!matchesLinked && !matchesCm) return;
    }

    if (selectedStatusesSet) {
      const wantsPaidOnly = selectedStatusesSet.has('paid') && !selectedStatusesSet.has('unpaid') && !selectedStatusesSet.has('credited');
      const wantsUnpaidOnly = selectedStatusesSet.has('unpaid') && !selectedStatusesSet.has('paid') && !selectedStatusesSet.has('credited');
      if (wantsPaidOnly || wantsUnpaidOnly) return;
    }

    const rawLines = Array.isArray(cm.lines) ? cm.lines : [];
    const filteredLines =
      fuelSurchargeMode === 'without_fuel'
        ? rawLines.filter((l) => !isFuelSurchargeItem({ itemName: l.itemName }))
        : rawLines;

    let cmEx = Number(cm.amountExGst || 0);
    let cmGst = Number(cm.gstAmount || 0);
    let cmInc = Number(cm.amountIncGst || 0);

    if (fuelSurchargeMode === 'without_fuel' && rawLines.length > 0 && filteredLines.length !== rawLines.length) {
      cmEx = filteredLines.reduce((s, l) => s + Math.abs(Number(l.amountExGst || 0)), 0);
      cmGst = filteredLines.reduce((s, l) => s + Math.abs(Number(l.gstAmount || 0)), 0);
      cmInc = filteredLines.reduce((s, l) => s + Math.abs(Number(l.amountIncGst || 0)), 0);
      if (cmInc === 0 && cmEx > 0) cmInc = cmEx + cmGst;
    } else {
      cmEx = Math.abs(cmEx);
      cmGst = Math.abs(cmGst);
      cmInc = Math.abs(cmInc);
      if (cmEx === 0 && cmInc > 0) {
        cmEx = cmInc / 1.1;
        cmGst = cmInc - cmEx;
      }
      if (cmInc === 0 && cmEx > 0) {
        cmInc = cmEx + cmGst;
      }
    }

    if (!(cmEx > 0) && !(cmInc > 0)) return;

    const linkedBill =
      (linkedInv ? findLinkedBillForInvoice(linkedInv, billLookup) : undefined) ||
      (cm.linkedInvoiceId
        ? normalizeInvoiceLookupKeys(cm.linkedInvoiceId)
          .map((k) => billLookup.byInvoiceKey.get(k))
          .find(Boolean)
        : undefined);
    const rawRate =
      cm.commissionRate ??
      linkedInv?.commissionRate ??
      (linkedBill && linkedBill.customerInvoiceSubtotalExGst && linkedBill.billSubtotalExGst
        ? (linkedBill.billSubtotalExGst / linkedBill.customerInvoiceSubtotalExGst) * 100
        : 70);
    const commRatio = rawRate > 1 ? rawRate / 100 : rawRate > 0 ? rawRate : 0.7;

    const totalBillCreditEx = Number((linkedBill as any)?.billCreditTotalExGst || 0);
    const totalInvCreditEx = Number((linkedInv as any)?.creditAmountTotalExGst || 0);
    const hasBillCreditLink = totalBillCreditEx > 0 && totalInvCreditEx > 0;
    const cmCommEx = hasBillCreditLink
      ? totalBillCreditEx * Math.min(1, cmEx / totalInvCreditEx)
      : options.servicesCatalog && options.servicesCatalog.length > 0 && filteredLines.length > 0
        ? round2(
            filteredLines.reduce(
              (sum, l) => sum + computeLineCommissionFromCatalog(l, commRatio, options.servicesCatalog),
              0
            )
          )
        : cmEx * commRatio;
    const cmRetainedEx = cmEx - cmCommEx;

    const lineItems: InvoiceLineItemDetail[] =
      filteredLines.length > 0
        ? filteredLines.map((l) => {
          const lineEx = Math.abs(Number(l.amountExGst || 0));
          const qty = Math.abs(Number(l.quantity || 1)) || 1;
          const unitEx =
            l.itemRate !== undefined && l.itemRate !== null
              ? Math.abs(Number(l.itemRate))
              : lineEx / qty;
          const lineComm = !hasBillCreditLink && options.servicesCatalog && options.servicesCatalog.length > 0
            ? computeLineCommissionFromCatalog(l, commRatio, options.servicesCatalog)
            : cmEx > 0
              ? cmCommEx * (lineEx / cmEx)
              : lineEx * commRatio;
          const lineRetained = lineEx - lineComm;
          return {
            itemName: l.itemName || 'Credit Memo Adjustment',
            category: 'Credit Memo',
            qty,
            unitRateExGst: -round2(unitEx),
            lineTotalExGst: -round2(lineEx),
            commissionTotalExGst: -round2(lineComm),
            retainedExGst: -round2(lineRetained),
            isCreditMemo: true,
          };
        })
        : [
          {
            itemName: `Credit Memo ${cmDocNum}${cm.invoiceDocumentNumber ? ` (Ref: ${cm.invoiceDocumentNumber})` : ''}`,
            itemCode: cmDocNum || undefined,
            category: 'Credit Memo',
            qty: 1,
            unitRateExGst: -round2(cmEx),
            lineTotalExGst: -round2(cmEx),
            commissionTotalExGst: -round2(cmCommEx),
            retainedExGst: -round2(cmRetainedEx),
            isCreditMemo: true,
          },
        ];

    const creditTypeLabel =
      cm.creditType === 'Full'
        ? 'Full Credit'
        : cm.creditType === 'Partial'
          ? 'Partial Credit'
          : 'Credit Memo';

    creditMemoRows.push({
      entryType: 'credit_memo',
      linkedInvoiceId: cm.linkedInvoiceId || linkedInv?.id,
      linkedInvoiceDocumentId:
        cm.invoiceDocumentNumber ||
        String(linkedInv?.invoiceDocumentID || linkedInv?.documentId || '').trim() ||
        undefined,
      id: cm.id || cmDocNum,
      documentId: cmDocNum,
      invoiceDate: cmDateIso,
      customerId: cid,
      customerName: String(cm.companyName || linkedInv?.customerName || linkedInv?.companyName || 'Corporate Client').trim(),
      state: resolvedState,
      franchiseeName: franName,
      invoiceType: creditTypeLabel,
      status: 'Credit Applied',
      isPaid: false,
      subtotalExGst: -round2(cmEx),
      gstAmount: -round2(cmGst),
      totalIncGst: -round2(cmInc),
      commissionExGst: -round2(cmCommEx),
      retainedExGst: -round2(cmRetainedEx),
      marginPercent: cmEx > 0 ? Math.round((cmRetainedEx / cmEx) * 1000) / 10 : 0,
      lineItemsCount: lineItems.length,
      lineItems,
    });
  };

  // 1. Add all standalone customer_credit_memos docs
  for (const cm of creditMemos) {
    const linkedInv =
      (cm.linkedInvoiceId ? originalInvoiceById.get(String(cm.linkedInvoiceId)) : undefined) ||
      (cm.invoiceDocumentNumber
        ? originalInvoiceByDocId.get(String(cm.invoiceDocumentNumber).trim().toUpperCase())
        : undefined);
    pushCreditMemoRow(cm, linkedInv);
  }

  // 2. Fallback: synthesize any embedded inv.creditMemos not already present in customer_credit_memos
  for (const inv of invoices) {
    const rawCMs = Array.isArray((inv as any).creditMemos)
      ? ((inv as any).creditMemos as Array<Record<string, any>>)
      : [];
    for (const rawCm of rawCMs) {
      const cmEx =
        Number(rawCm.amountExGst ?? rawCm.creditAmountExGst ?? rawCm.subtotalExGst ?? 0) ||
        Number(rawCm.amountIncGst ?? rawCm.creditAmountIncGst ?? rawCm.totalAmount ?? 0) / 1.1;
      const cmInc =
        Number(rawCm.amountIncGst ?? rawCm.creditAmountIncGst ?? rawCm.totalAmount ?? 0) ||
        cmEx * 1.1;
      const cmGst = Number(rawCm.gstAmount ?? Math.max(0, cmInc - cmEx));
      const cmNum = String(
        rawCm.creditMemoNumber || rawCm.documentNumber || rawCm.creditMemoId || rawCm.id || ''
      ).trim();
      if (!cmNum && !(cmEx > 0)) continue;
      pushCreditMemoRow(
        {
          id: String(rawCm.creditMemoId || rawCm.id || cmNum || `${inv.id}-CM`),
          creditMemoInternalId: rawCm.creditMemoInternalId,
          creditMemoNumber: cmNum || `CM-${inv.id}`,
          creditDate: String(rawCm.creditDate || inv.invoiceDate || ''),
          creditMonth: rawCm.creditMonth,
          linkedInvoiceId: inv.id,
          invoiceDocumentNumber: String(inv.invoiceDocumentID || inv.documentId || '').trim(),
          linkedCompanyId: inv.companyId || inv.customerId,
          companyName: inv.companyName || inv.customerName,
          franchiseeId: inv.franchiseeId,
          franchiseeName: inv.franchiseeName,
          state: inv.state,
          partnerChannel: inv.partnerChannel,
          companyStatus: inv.companyStatus,
          hasScheduledCancellation: inv.hasScheduledCancellation,
          commissionRate: inv.commissionRate,
          amountExGst: cmEx,
          gstAmount: cmGst,
          amountIncGst: cmInc,
          creditType: rawCm.creditType,
          lines: Array.isArray(rawCm.lines) ? rawCm.lines : undefined,
        },
        inv
      );
    }
  }

  // Build Manual Journal rows ONLY when explicitly permitted (never for franchisee users)
  const journalRows: InvoiceLedgerRow[] = [];
  const matchesPartnerChannelForJournals =
    !selectedPartnerChannelsSet ||
    Array.from(selectedPartnerChannelsSet).some((ch) => {
      const normalized = ch.replace(/[^a-z]/gi, '').toLowerCase();
      return ch === 'Standard (BAU)' || normalized === 'standardbau' || normalized === 'bau';
    });
  const shouldIncludeJournals =
    options.includeJournals === true &&
    Array.isArray(options.journals) &&
    options.journals.length > 0 &&
    !selectedFranchiseesSet &&
    !selectedCustomersSet &&
    !selectedStatesSet &&
    matchesPartnerChannelForJournals &&
    !selectedCompanyStatusesSet &&
    !selectedSchedCancelSet &&
    (!selectedInvoiceTypesSet || selectedInvoiceTypesSet.has('journal entry'));

  if (shouldIncludeJournals) {
    for (const j of options.journals!) {
      const jDateIso = normalizeDateIso(j.entryDate) || String(j.entryDate || '').trim();
      const jMonth =
        (j.entryMonth && /^\d{4}-\d{2}$/.test(j.entryMonth) ? j.entryMonth : '') ||
        extractBillingMonth(jDateIso);

      if (hasCustomDateRange) {
        if (!jDateIso) continue;
        if (startDate && jDateIso < startDate) continue;
        if (endDate && jDateIso > endDate) continue;
      } else if (selectedMonthsSet && (!jMonth || !selectedMonthsSet.has(jMonth))) {
        continue;
      }

      const jStatus = String(j.status || 'Posted').trim();
      if (selectedStatusesSet && !selectedStatusesSet.has(jStatus.toLowerCase())) {
        continue;
      }

      if (isFranchiseeSalesJournal(j)) {
        continue;
      }

      const lines = Array.isArray(j.lines) ? j.lines : [];
      const isRevenueLine = (line: { accountCode?: string; account?: string; accountClass?: string }) => {
        const code = String(line.accountCode || line.account || '').trim();
        return code.startsWith('4') || line.accountClass === 'Revenue';
      };
      const revenueLines = lines.filter(isRevenueLine);
      if (revenueLines.length === 0) {
        continue;
      }

      const revenueImpact = round2(
        revenueLines.reduce(
          (sum, line) => sum + (Number(line.credit || 0) - Number(line.debit || 0)),
          0
        )
      );

      const lineItems: InvoiceLineItemDetail[] = lines.map((line) => {
        const lineCredit = round2(Number(line.credit || 0));
        const lineDebit = round2(Number(line.debit || 0));
        const lineNet = round2(lineCredit - lineDebit);
        return {
          itemName: line.account || `${line.accountCode} ${line.accountName}`.trim(),
          itemCode: line.accountCode || undefined,
          category: line.accountClass || 'Other',
          qty: 1,
          unitRateExGst: lineNet,
          lineTotalExGst: lineNet,
          commissionTotalExGst: 0,
          retainedExGst: lineNet,
          isJournal: true,
          debit: lineDebit,
          credit: lineCredit,
          memo: line.memo || j.headerMemo || '',
        };
      });

      const netImpact = revenueImpact;

      journalRows.push({
        entryType: 'journal',
        journalMemo: j.headerMemo || '',
        totalDebit: round2(Number(j.totalDebit || 0)),
        totalCredit: round2(Number(j.totalCredit || 0)),
        id: j.id,
        documentId: j.documentNumber || j.id,
        invoiceDate: jDateIso || j.entryDate,
        customerId: '',
        customerName: j.headerMemo || 'Manual Journal Entry',
        state: 'HQ',
        franchiseeName: 'Head Office (GL)',
        invoiceType: 'Journal Entry',
        status: jStatus,
        isPaid: true,
        subtotalExGst: netImpact,
        gstAmount: 0,
        totalIncGst: netImpact,
        commissionExGst: 0,
        retainedExGst: netImpact,
        marginPercent: netImpact !== 0 ? 100 : 0,
        lineItemsCount: lineItems.length,
        lineItems,
      });
    }
  }

  // Compute P&L totals across Gross Invoices, Credit Memos, and Manual Journals
  const grossTotals = invoiceRows.reduce(
    (acc, r) => {
      acc.subtotalExGst += r.subtotalExGst;
      acc.gstAmount += r.gstAmount;
      acc.totalIncGst += r.totalIncGst;
      acc.commissionExGst += r.commissionExGst;
      acc.retainedExGst += r.retainedExGst;
      acc.lineItemsCount += r.lineItemsCount;
      return acc;
    },
    { subtotalExGst: 0, gstAmount: 0, totalIncGst: 0, commissionExGst: 0, retainedExGst: 0, lineItemsCount: 0 }
  );

  const cmTotals = creditMemoRows.reduce(
    (acc, r) => {
      acc.subtotalExGst += Math.abs(r.subtotalExGst);
      acc.gstAmount += Math.abs(r.gstAmount);
      acc.totalIncGst += Math.abs(r.totalIncGst);
      acc.commissionExGst += Math.abs(r.commissionExGst);
      acc.retainedExGst += Math.abs(r.retainedExGst);
      acc.lineItemsCount += r.lineItemsCount;
      return acc;
    },
    { subtotalExGst: 0, gstAmount: 0, totalIncGst: 0, commissionExGst: 0, retainedExGst: 0, lineItemsCount: 0 }
  );

  const journalTotals = journalRows.reduce(
    (acc, r) => {
      acc.subtotalExGst += r.subtotalExGst;
      acc.lineItemsCount += r.lineItemsCount;
      return acc;
    },
    { subtotalExGst: 0, lineItemsCount: 0 }
  );

  const combinedRows =
    entryTypeFilter === 'invoice'
      ? invoiceRows
      : entryTypeFilter === 'credit_memo'
        ? creditMemoRows
        : entryTypeFilter === 'journal'
          ? journalRows
          : [...invoiceRows, ...creditMemoRows, ...journalRows];

  combinedRows.sort((a, b) => {
    if (a.invoiceDate !== b.invoiceDate) {
      return a.invoiceDate > b.invoiceDate ? -1 : 1;
    }
    return fastNumericCollator.compare(b.documentId, a.documentId);
  });

  const activeLineItemsCount = combinedRows.reduce((s, r) => s + r.lineItemsCount, 0);

  return {
    selectedMonth: grossReport.selectedMonth,
    rows: combinedRows,
    totals: {
      invoicesCount: invoiceRows.length,
      creditMemosCount: creditMemoRows.length,
      journalsCount: journalRows.length,
      grossSubtotalExGst: round2(grossTotals.subtotalExGst),
      grossGstAmount: round2(grossTotals.gstAmount),
      grossTotalIncGst: round2(grossTotals.totalIncGst),
      grossCommissionExGst: round2(grossTotals.commissionExGst),
      grossRetainedExGst: round2(grossTotals.retainedExGst),
      creditMemosExGst: round2(cmTotals.subtotalExGst),
      creditMemosGstAmount: round2(cmTotals.gstAmount),
      creditMemosIncGst: round2(cmTotals.totalIncGst),
      creditMemosCommissionExGst: round2(cmTotals.commissionExGst),
      creditMemosRetainedExGst: round2(cmTotals.retainedExGst),
      journalsNetExGst: round2(journalTotals.subtotalExGst),
      subtotalExGst: round2(grossTotals.subtotalExGst - cmTotals.subtotalExGst + journalTotals.subtotalExGst),
      gstAmount: round2(grossTotals.gstAmount - cmTotals.gstAmount),
      totalIncGst: round2(grossTotals.totalIncGst - cmTotals.totalIncGst + journalTotals.subtotalExGst),
      commissionExGst: round2(grossTotals.commissionExGst - cmTotals.commissionExGst),
      retainedExGst: round2(grossTotals.retainedExGst - cmTotals.retainedExGst + journalTotals.subtotalExGst),
      lineItemsCount: activeLineItemsCount,
    },
  };
}
