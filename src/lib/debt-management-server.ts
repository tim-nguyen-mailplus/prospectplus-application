import {
  DebtAccount,
  DebtInvoice,
  DebtAgingBucket,
  DebtAgingSummary,
  DebtAssignedUser,
  DebtCallNote,
  DebtStatus,
  DebtCallOutcome,
  DebtPaymentWatcher,
  DebtOpenTicket,
  DebtContact,
  DebtContactActor,
  DebtContactMethod,
  LogCallNoteRequest,
  AdjustPricingRequest,
  SendCancellationEscalationRequest,
  UpsertDebtContactRequest,
  DebtMaapPaymentRecord,
  DebtMaapUploadMetadata,
  DebtPaymentRecord,
  DebtCreditMemoRecord,
} from './debt-management-types';
import {
  buildMaapLookupIndex,
  matchAccountToMaapPayments,
} from './debt-management/maap-matching';
import { evaluateContactVerification } from './debt-management/contact-verification';
import {
  inferContactMethodFromOutcome,
  parseContactTimestampMs,
} from './debt-management/last-contact';
import { sendCancellationNotificationEmail } from './cancellation-email';
import { sendPhysicalEmail } from './email-dispatcher';
import { differenceInCalendarDays, parseISO, isValid, format } from 'date-fns';
import { FieldValue, Firestore } from 'firebase-admin/firestore';
import { recordCustomerFuelSurchargeChange } from '@/lib/fuel-surcharge-history-server';
import { syncRecordNoteToNetSuite } from '@/lib/netsuite-note-sync';

/**
 * Mirrors a Debt Management note into `companies/{companyId}/notes` with
 * `syncedWithNetSuite: true` and calls NetSuite 1900 `updateCustomer`.
 */
async function mirrorDebtNoteToCompanyAndNetSuite(
  db: Firestore,
  params: {
    companyId: string;
    noteBody: string;
    noteTitle: string;
    authorName?: string;
    authorEmail?: string;
    createdAt?: string;
  }
): Promise<void> {
  const { companyId, noteBody, noteTitle, authorName, authorEmail, createdAt } = params;
  if (!companyId || !noteBody?.trim()) return;

  try {
    await db
      .collection('companies')
      .doc(companyId)
      .collection('notes')
      .add({
        content: noteBody.trim(),
        author: authorName || 'Debt Management',
        date: createdAt || new Date().toISOString(),
        title: noteTitle,
        source: 'debt_management',
        syncedWithNetSuite: true,
        createdAt: FieldValue.serverTimestamp(),
      });
  } catch (err) {
    console.warn(`[DebtManagement] Failed to mirror note to companies/${companyId}/notes:`, err);
  }

  await syncRecordNoteToNetSuite({
    db,
    collectionName: 'companies',
    recordId: companyId,
    noteTitle,
    noteBody: noteBody.trim(),
    userEmail: authorEmail,
  });
}

/**
 * Standard date string format: YYYY-MM-DD
 */
export function getTodayDateString(date: Date = new Date()): string {
  return format(date, 'yyyy-MM-dd');
}

/**
 * Normalizes any date representation (ISO YYYY-MM-DD, Australian DD/MM/YYYY,
 * Firestore Timestamp, seconds timestamp, Date object) to standard YYYY-MM-DD string,
 * or null if unparseable.
 */
export function normalizeDateString(dateVal: any): string | null {
  if (!dateVal) return null;

  // 1. Firestore Timestamp or object with .toDate()
  if (typeof dateVal === 'object' && typeof dateVal.toDate === 'function') {
    try {
      const d = dateVal.toDate();
      if (isValid(d)) return format(d, 'yyyy-MM-dd');
    } catch {
      return null;
    }
  }

  // 2. Serialized timestamp with _seconds or seconds
  if (typeof dateVal === 'object') {
    const sec = dateVal._seconds ?? dateVal.seconds;
    if (typeof sec === 'number' && !isNaN(sec)) {
      const d = new Date(sec * 1000);
      if (isValid(d)) return format(d, 'yyyy-MM-dd');
    }
  }

  // 3. Date instance
  if (dateVal instanceof Date) {
    if (isValid(dateVal)) return format(dateVal, 'yyyy-MM-dd');
    return null;
  }

  // 4. String format parsing
  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    if (!trimmed) return null;

    // ISO: YYYY-MM-DD...
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }

    // Australian / UK: DD/MM/YYYY or D/M/YYYY
    if (trimmed.includes('/')) {
      const parts = trimmed.split('/');
      if (parts.length === 3) {
        const d = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        let y = parseInt(parts[2], 10);
        if (y < 100) y += 2000;
        if (!isNaN(d) && !isNaN(m) && !isNaN(y) && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
          return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
      }
    }

    // DD-MM-YYYY or D-M-YYYY
    if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(trimmed)) {
      const parts = trimmed.split('-');
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const y = parseInt(parts[2], 10);
      if (!isNaN(d) && !isNaN(m) && !isNaN(y) && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    // Fallback: standard Date parse
    const parsed = new Date(trimmed);
    if (isValid(parsed) && !isNaN(parsed.getTime())) {
      return format(parsed, 'yyyy-MM-dd');
    }
  }

  return null;
}

/**
 * Resolves the effective due date for an invoice.
 * Checks multiple aliases (dueDate, invoiceDueDate, due_date, paymentDueDate, due).
 * If missing, derives from invoiceDate / date / periodEndDate + terms (defaults to 14 days).
 */
export function resolveInvoiceDueDate(invoice: any): string | null {
  if (!invoice) return null;

  // Direct due date fields
  const directDue =
    invoice.dueDate ||
    invoice.invoiceDueDate ||
    invoice.due_date ||
    invoice.paymentDueDate ||
    invoice.due;
  const normDirect = normalizeDateString(directDue);
  if (normDirect) return normDirect;

  // Derive from invoiceDate + payment terms
  const invoiceDateStr =
    invoice.invoiceDate ||
    invoice.date ||
    invoice.periodEndDate ||
    invoice.endDate ||
    invoice.createdAt;
  const normInvDate = normalizeDateString(invoiceDateStr);
  if (normInvDate) {
    let days = 14; // Default MailPlus credit terms
    const rawTerms = String(
      invoice.invoiceTerms ||
      invoice.terms ||
      invoice.paymentTerms ||
      invoice.customerInvoiceTerms ||
      ''
    ).toLowerCase();

    if (rawTerms.includes('receipt') || rawTerms.includes('immediate') || rawTerms.includes('cod')) {
      days = 0;
    } else {
      const match = rawTerms.match(/\d+/);
      if (match) {
        days = parseInt(match[0], 10);
      }
    }

    try {
      const invDateObj = parseISO(normInvDate);
      if (isValid(invDateObj)) {
        const derivedDue = new Date(invDateObj.getTime() + days * 86400000);
        return format(derivedDue, 'yyyy-MM-dd');
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Calculates days overdue relative to an as-of date (defaults to today).
 * Positive number = days past due date.
 * 0 or negative = not overdue yet.
 */
export function calculateDaysOverdue(dueDateStr: string, asOfDateStr?: string): number {
  const normDue = normalizeDateString(dueDateStr);
  if (!normDue) return 0;
  const asOf = asOfDateStr ? parseISO(asOfDateStr) : new Date();
  const due = parseISO(normDue);
  if (!isValid(due) || !isValid(asOf)) return 0;
  return differenceInCalendarDays(asOf, due);
}

/**
 * Determines aging bucket based on days overdue
 */
export function getAgingBucket(daysOverdue: number): DebtAgingBucket {
  if (daysOverdue <= 15) return '1-15';
  if (daysOverdue <= 30) return '16-30';
  if (daysOverdue <= 60) return '31-60';
  return '60+';
}

/**
 * Gate check: Is invoice unpaid and past its due date?
 * Rule: Unpaid invoices show on the debt collection list ONLY strictly after their due date.
 * If the invoice is paid in any system (NetSuite, Accounting, or Manual), it NEVER appears on the page.
 */
/**
 * Evaluates whether an invoice is unpaid (has an outstanding balance > $0.01 and is not paid/void/cancelled/credited).
 */
export function evaluateInvoiceUnpaid(invoice: any): {
  unpaid: boolean;
  total: number;
  balance: number;
  status: string;
} {
  if (!invoice) return { unpaid: false, total: 0, balance: 0, status: '' };

  const statusLabel = String(invoice.status || invoice.invoiceStatus || '').trim();
  const rawStatus = statusLabel.toLowerCase();

  // Guard: 'unpaid' contains the substring 'paid', so we must explicitly check for unpaid first!
  const isExplicitlyUnpaid = rawStatus === 'unpaid' || rawStatus.includes('unpaid');

  // Any paid status or payment indicator: 'paid', 'paid in full', 'fully paid', 'closed - paid', paidAt, isPaid, accountingPaid
  const isPaidStatus =
    !isExplicitlyUnpaid &&
    (rawStatus === 'paid' ||
      rawStatus === 'paid in full' ||
      rawStatus === 'fully paid' ||
      rawStatus === 'settled' ||
      rawStatus.startsWith('paid') ||
      rawStatus.endsWith('paid') ||
      rawStatus.includes('paid in full') ||
      rawStatus.includes('closed - paid'));

  if (
    isPaidStatus ||
    invoice.paidAt ||
    invoice.paidDate ||
    invoice.isPaid === true ||
    invoice.isPaid === 'yes' ||
    invoice.isPaid === 'Yes' ||
    invoice.accountingPaid === true
  ) {
    return { unpaid: false, total: 0, balance: 0, status: statusLabel };
  }

  // If status is voided, cancelled, or fully credited, exclude
  if (
    rawStatus === 'void' ||
    rawStatus === 'voided' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'credited'
  ) {
    return { unpaid: false, total: 0, balance: 0, status: statusLabel };
  }

  // Check if invoice has positive balance or total (exclude $0 drafts or credit notes)
  const total = Number(invoice.invoiceTotal ?? invoice.totalIncGst ?? invoice.totalAmountIncGst ?? invoice.amount ?? invoice.total ?? 0);
  const credited = Number(invoice.creditAmountTotalIncGst || 0);
  const paid = Number(invoice.amountPaidTotal || 0);
  const fallbackBalance = Math.max(0, total - paid - credited);
  const balance = Number(
    invoice.amountRemaining ?? invoice.balanceDue ?? invoice.balance ?? invoice.amountDue ?? fallbackBalance
  );
  if (total <= 0 || balance <= 0.01) {
    return { unpaid: false, total, balance, status: statusLabel };
  }

  // If explicitly marked with $0 balance remaining on an invoice with a positive total, it has been paid off
  const explicitZeroBalance =
    (invoice.balanceDue !== undefined && Number(invoice.balanceDue) === 0) ||
    (invoice.amountDue !== undefined && Number(invoice.amountDue) === 0) ||
    (invoice.balance !== undefined && Number(invoice.balance) === 0);

  if (explicitZeroBalance && total > 0) {
    return { unpaid: false, total, balance: 0, status: statusLabel };
  }

  return { unpaid: true, total, balance, status: statusLabel || 'Open' };
}

export function isInvoiceOverdue(invoice: any, asOfDateStr?: string): boolean {
  const { unpaid } = evaluateInvoiceUnpaid(invoice);
  if (!unpaid) return false;

  const normDue = resolveInvoiceDueDate(invoice);
  if (!normDue) return false;

  const asOf = asOfDateStr || getTodayDateString();
  // Strictly after due date: dueDate < asOf (i.e. due date has passed)
  return normDue < asOf;
}

/**
 * Round-robin distributes accounts evenly across selected team members.
 */
export function distributeAccountsEvenly(
  accountIds: string[],
  teamMembers: Array<{ uid: string; name: string; email: string }>
): Array<{ companyId: string; assignedTo: DebtAssignedUser }> {
  if (!accountIds.length || !teamMembers.length) return [];

  return accountIds.map((companyId, index) => {
    const member = teamMembers[index % teamMembers.length];
    return {
      companyId,
      assignedTo: {
        uid: member.uid,
        name: member.name,
        email: member.email,
        assignedAt: new Date().toISOString(),
      },
    };
  });
}

/**
 * Aggregates high-level KPIs across accounts for executive and team visibility.
 */
export function computeDebtSummary(accounts: DebtAccount[], asOfDateStr?: string): DebtAgingSummary {
  const today = asOfDateStr || getTodayDateString();

  const summary: DebtAgingSummary = {
    totalOverdueAmount: 0,
    totalOverdueAccounts: accounts.length,
    totalOverdueInvoices: 0,
    bucket1to15: { count: 0, amount: 0 },
    bucket16to30: { count: 0, amount: 0 },
    bucket31to60: { count: 0, amount: 0 },
    bucket60Plus: { count: 0, amount: 0 },
    callbacksDueToday: 0,
    promisesDueToday: 0,
    brokenPromises: 0,
  };

  for (const acc of accounts) {
    summary.totalOverdueAmount += acc.totalOverdueBalance;
    summary.totalOverdueInvoices += acc.overdueInvoicesCount;

    switch (acc.agingBucket) {
      case '1-15':
        summary.bucket1to15.count += 1;
        summary.bucket1to15.amount += acc.totalOverdueBalance;
        break;
      case '16-30':
        summary.bucket16to30.count += 1;
        summary.bucket16to30.amount += acc.totalOverdueBalance;
        break;
      case '31-60':
        summary.bucket31to60.count += 1;
        summary.bucket31to60.amount += acc.totalOverdueBalance;
        break;
      case '60+':
        summary.bucket60Plus.count += 1;
        summary.bucket60Plus.amount += acc.totalOverdueBalance;
        break;
    }

    if (acc.nextCallbackDate && acc.nextCallbackDate <= today) {
      summary.callbacksDueToday += 1;
    }

    if (acc.promiseToPayDate) {
      if (acc.promiseToPayDate === today) {
        summary.promisesDueToday += 1;
      } else if (acc.promiseToPayDate < today && acc.debtStatus !== 'Resolved') {
        summary.brokenPromises += 1;
      }
    }
  }

  summary.totalOverdueAmount = Number(summary.totalOverdueAmount.toFixed(2));
  summary.bucket1to15.amount = Number(summary.bucket1to15.amount.toFixed(2));
  summary.bucket16to30.amount = Number(summary.bucket16to30.amount.toFixed(2));
  summary.bucket31to60.amount = Number(summary.bucket31to60.amount.toFixed(2));
  summary.bucket60Plus.amount = Number(summary.bucket60Plus.amount.toFixed(2));

  return summary;
}

/**
 * Resolves a company's phone number across all potential database properties,
 * contacts array, and invoice-level fallbacks.
 */
export function resolveCompanyPhoneNumber(comp: any, rawInvoice?: any): string {
  if (!comp && !rawInvoice) return '';

  const candidates: any[] = [
    comp?.customerPhone,
    comp?.phone,
    comp?.companyPhone,
    comp?.billingPhone,
    comp?.mobile,
    comp?.telephone,
    comp?.mainPhone,
    comp?.directPhone,
    comp?.accountsPhone,
    comp?.contactPhone,
    // Accounts payable contact phone
    Array.isArray(comp?.contacts)
      ? comp.contacts.find((c: any) => c?.isAccountsPayable && (c?.phone || c?.mobile))?.phone ||
        comp.contacts.find((c: any) => c?.isAccountsPayable && (c?.phone || c?.mobile))?.mobile
      : null,
    // Primary contact phone
    Array.isArray(comp?.contacts)
      ? comp.contacts.find((c: any) => c?.isPrimary && (c?.phone || c?.mobile))?.phone ||
        comp.contacts.find((c: any) => c?.isPrimary && (c?.phone || c?.mobile))?.mobile
      : null,
    // First contact phone or mobile
    Array.isArray(comp?.contacts) && comp.contacts[0]?.phone ? comp.contacts[0].phone : null,
    Array.isArray(comp?.contacts) && comp.contacts[0]?.mobile ? comp.contacts[0].mobile : null,
    // Invoice level fallbacks
    rawInvoice?.customerPhone,
    rawInvoice?.phone,
    rawInvoice?.contactPhone,
    rawInvoice?.mobile,
  ];

  for (const cand of candidates) {
    if (cand && typeof cand === 'string' && cand.trim().length >= 6) {
      return cand.trim();
    }
  }
  return '';
}

/**
 * Fetches all open customer service, delivery, or dispute tickets for a company.
 * Filters out tickets with closed/resolved/cancelled/completed statuses.
 */
export async function fetchOpenTicketsForCompany(
  db: Firestore,
  companyId: string,
  accountNumber?: string,
  companyName?: string
): Promise<DebtOpenTicket[]> {
  if (!companyId && !accountNumber && !companyName) return [];

  const closedStatuses = new Set(['closed', 'resolved', 'cancelled', 'completed', 'declined']);
  const ticketMap = new Map<string, DebtOpenTicket>();

  const processDoc = (docSnap: any) => {
    if (!docSnap || !docSnap.exists) return;
    const data = docSnap.data() || {};
    const st = String(data.status || 'Open').toLowerCase().trim();
    if (closedStatuses.has(st)) return; // Skip closed

    const ticketNumber = String(data.ticketNumber || `MP-${docSnap.id.substring(0, 6)}`);
    ticketMap.set(docSnap.id, {
      id: docSnap.id,
      ticketNumber,
      status: String(data.status || 'Open'),
      priority: data.priority ? String(data.priority) : 'Standard',
      enquiryType: data.enquiryType || data.issueCategory || 'General Enquiry',
      issueDescription: data.issueDescription || data.description || data.notes || data.comments || '',
      createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : normalizeDateString(data.createdAt) || '',
      updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : normalizeDateString(data.updatedAt) || '',
      assignedUser: data.assignedUser || data.assignedTo || 'Unassigned',
      customerCompany: data.customerCompany || data.companyName || companyName || '',
      customerAccountNumber: data.customerAccountNumber || accountNumber || '',
    });
  };

  const queries: Promise<any>[] = [];

  // Query by customerAccountNumber
  if (accountNumber && accountNumber.trim().length >= 2) {
    queries.push(
      db.collection('tickets')
        .where('customerAccountNumber', '==', accountNumber.trim())
        .limit(30)
        .get()
        .catch(() => null)
    );
  }

  // Query by customerId or companyId or leadId
  if (companyId && companyId.trim() && companyId !== 'unassigned-company') {
    queries.push(
      db.collection('tickets')
        .where('customerId', '==', companyId.trim())
        .limit(30)
        .get()
        .catch(() => null)
    );
    queries.push(
      db.collection('tickets')
        .where('companyId', '==', companyId.trim())
        .limit(30)
        .get()
        .catch(() => null)
    );
    queries.push(
      db.collection('tickets')
        .where('leadId', '==', companyId.trim())
        .limit(30)
        .get()
        .catch(() => null)
    );
  }

  // Query by customerCompany if provided and not generic
  if (companyName && companyName.trim().length >= 4 && !companyName.startsWith('Customer #')) {
    queries.push(
      db.collection('tickets')
        .where('customerCompany', '==', companyName.trim())
        .limit(30)
        .get()
        .catch(() => null)
    );
  }

  const results = await Promise.all(queries);
  for (const snap of results) {
    if (snap && !snap.empty) {
      snap.docs.forEach(processDoc);
    }
  }

  // Sort by createdAt descending (newest first)
  const tickets = Array.from(ticketMap.values());
  tickets.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  return tickets;
}

/**
 * Server-side loader to fetch and organize all overdue accounts and overdue invoices.
 * Rule: Shows invoices strictly AFTER their due date.
 */
const DEBT_INVOICE_SELECT_FIELDS = [
  'invoiceDate',
  'date',
  'periodEndDate',
  'endDate',
  'createdAt',
  'dueDate',
  'paymentDueDate',
  'due_date',
  'invoiceDueDate',
  'invoiceTerms',
  'terms',
  'paymentTerms',
  'customerInvoiceTerms',
  'invoiceTotal',
  'totalIncGst',
  'totalAmountIncGst',
  'amountDue',
  'balanceDue',
  'balance',
  'amountRemaining',
  'amountPaidTotal',
  'creditAmountTotalIncGst',
  'subtotalExGst',
  'gstTotal',
  'total',
  'amount',
  'lines',
  'status',
  'invoiceStatus',
  'paidAt',
  'paidDate',
  'isPaid',
  'accountingPaid',
  'isDeleted',
  'invoiceDocumentID',
  'documentId',
  'invoiceNum',
  'companyId',
  'customerId',
  'leadId',
  'companyName',
  'customerName',
  'franchiseeId',
  'franchiseeName',
  'customerPO',
  'poNumber',
  'abn',
  'companyAbn',
  'email',
  'billingEmail',
  'phone',
  'customerPhone',
  'includeFuelSurcharge',
  'fuelSurchargePercent',
  'fuelSurchargeAmount',
  'includeAdminFee',
  'adminFeeRows',
  'paymentWatchers',
  'taggedCollectors',
];

const DEBT_CACHE_TTL_MS = 60_000;
const debtAccountsCache = new Map<string, { timestamp: number; accounts: DebtAccount[] }>();

export function invalidateDebtAccountsCache(): void {
  debtAccountsCache.clear();
}

export async function loadOverdueDebtAccounts(
  db: Firestore,
  asOfDateStr?: string,
  options?: { forceRefresh?: boolean; includeWithinTerms?: boolean }
): Promise<DebtAccount[]> {
  const today = asOfDateStr || getTodayDateString();
  const includeWithinTerms = Boolean(options?.includeWithinTerms);
  const cacheKey = includeWithinTerms ? `${today}::with_terms` : today;

  if (!options?.forceRefresh) {
    const cached = debtAccountsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < DEBT_CACHE_TTL_MS) {
      return cached.accounts;
    }
  }

  const invoiceDocsByPath = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

  const curr = parseISO(today);
  const baseDate = isValid(curr) ? curr : new Date();
  const twelveMonthsAgoDate = new Date(baseDate.getFullYear(), baseDate.getMonth() - 12, baseDate.getDate());
  const twelveMonthsAgoStr = format(twelveMonthsAgoDate, 'yyyy-MM-dd');

  // 1. Parallel Collection Group Queries (with field projection) + Watchers
  // Strategy A: Rolling 12 months (matches ISO 'YYYY-MM-DD' dates for both overdue & 12m revenue)
  const rolling12Query = db
    .collectionGroup('invoices')
    .where('invoiceDate', '>=', twelveMonthsAgoStr)
    .where('invoiceDate', '<=', today)
    .select(...DEBT_INVOICE_SELECT_FIELDS)
    .get()
    .catch(() => null);

  // Strategy B: Order by invoiceDate desc (up to 2500)
  const descQuery = db
    .collectionGroup('invoices')
    .orderBy('invoiceDate', 'desc')
    .limit(2500)
    .select(...DEBT_INVOICE_SELECT_FIELDS)
    .get()
    .catch(() => null);

  // Strategy C: Matches Australian string dates starting with DD/MM/YYYY (where 'invoiceDate' < '2000' in Firestore lexical order)
  const ddMmQuery = db
    .collectionGroup('invoices')
    .where('invoiceDate', '<', '2000')
    .limit(1500)
    .select(...DEBT_INVOICE_SELECT_FIELDS)
    .get()
    .catch(() => null);

  const watchersPromise = db.collection('invoice_payment_watchers').get().catch(() => null);
  const maapPromise = db.collection('debt_management_config').doc('maap_payments').get().catch(() => null);

  const [rolling12Snap, descSnap, ddMmSnap, watchersSnap, maapSnap] = await Promise.all([
    rolling12Query,
    descQuery,
    ddMmQuery,
    watchersPromise,
    maapPromise,
  ]);

  const maapRecords: DebtMaapPaymentRecord[] =
    maapSnap && maapSnap.exists && Array.isArray(maapSnap.data()?.records)
      ? maapSnap.data()!.records
      : [];
  const maapIndex = maapRecords.length > 0 ? buildMaapLookupIndex(maapRecords) : null;

  if (rolling12Snap && !rolling12Snap.empty) {
    for (const d of rolling12Snap.docs) {
      invoiceDocsByPath.set(d.ref.path, d);
    }
  }

  if (descSnap && !descSnap.empty) {
    for (const d of descSnap.docs) {
      invoiceDocsByPath.set(d.ref.path, d);
    }
  }

  if (ddMmSnap && !ddMmSnap.empty) {
    for (const d of ddMmSnap.docs) {
      invoiceDocsByPath.set(d.ref.path, d);
    }
  }

  // Fallback if collectionGroup index queries returned few docs
  if (invoiceDocsByPath.size < 50) {
    const fallbackSnap = await db
      .collectionGroup('invoices')
      .limit(2500)
      .get()
      .catch(() => null);
    if (fallbackSnap && !fallbackSnap.empty) {
      for (const d of fallbackSnap.docs) {
        invoiceDocsByPath.set(d.ref.path, d);
      }
    }
  }

  // 2. Direct subcollection queries from companies to guarantee zero missing invoices
  if (invoiceDocsByPath.size < 100) {
    try {
      const compSnap = await db.collection('companies').limit(300).get().catch(() => null);
      if (compSnap && !compSnap.empty) {
        const BATCH = 30;
        for (let i = 0; i < compSnap.docs.length; i += BATCH) {
          const chunk = compSnap.docs.slice(i, i + BATCH);
          await Promise.all(
            chunk.map(async (cDoc) => {
              const invs = await cDoc.ref.collection('invoices').get().catch(() => null);
              if (invs && !invs.empty) {
                for (const d of invs.docs) {
                  invoiceDocsByPath.set(d.ref.path, d);
                }
              }
            })
          );
        }
      }
    } catch (e) {
      console.warn('[loadOverdueDebtAccounts] direct company query fallback warning:', e);
    }
  }

  // 3. Filter strictly for overdue invoices & compute per-company 12m revenue + outstanding debt in memory
  const rawOverdueInvoices: any[] = [];
  const rawWithinTermsByCompany = new Map<string, any[]>();
  const companyDebtorMetricsMap = new Map<string, { outstandingDebtIncGst: number; past12MonthsRevenueIncGst: number }>();

  for (const docSnap of invoiceDocsByPath.values()) {
    const invData = docSnap.data() || {};
    const parentId = String(
      docSnap.ref.parent?.parent?.id ||
      invData.companyId ||
      invData.customerId ||
      invData.leadId ||
      ''
    ).trim();
    const compKey = parentId || 'unassigned-company';

    // Accumulate 12m revenue and total unpaid balance for Debtor Days
    const rawStatus = String(invData.status || invData.invoiceStatus || '').trim().toLowerCase();
    if (
      rawStatus !== 'void' &&
      rawStatus !== 'voided' &&
      rawStatus !== 'cancelled' &&
      rawStatus !== 'canceled' &&
      rawStatus !== 'draft' &&
      rawStatus !== 'deleted' &&
      invData.isDeleted !== true
    ) {
      let invTotal = Number(
        invData.invoiceTotal ?? invData.totalIncGst ?? invData.totalAmountIncGst ?? invData.total ?? invData.amount ?? 0
      );
      if ((isNaN(invTotal) || invTotal <= 0) && Array.isArray(invData.lines) && invData.lines.length > 0) {
        invTotal = invData.lines.reduce((sum: number, line: any) => {
          const lineAmt = Number(line.totalAmount ?? line.amount ?? (Number(line.qty || 1) * Number(line.rate || 0)));
          return sum + (isNaN(lineAmt) ? 0 : lineAmt);
        }, 0);
      }
      const credited = Number(invData.creditAmountTotalIncGst || 0);
      const effectiveTotalInc = Math.max(0, (isNaN(invTotal) ? 0 : invTotal) - (isNaN(credited) ? 0 : credited));

      const invDate = normalizeDateString(invData.invoiceDate || invData.date || invData.periodEndDate);
      const metrics = companyDebtorMetricsMap.get(compKey) || { outstandingDebtIncGst: 0, past12MonthsRevenueIncGst: 0 };
      if (invDate && invDate >= twelveMonthsAgoStr && invDate <= today) {
        metrics.past12MonthsRevenueIncGst += effectiveTotalInc;
      }
      const unpaidEval = evaluateInvoiceUnpaid(invData);
      if (unpaidEval.unpaid) {
        metrics.outstandingDebtIncGst += unpaidEval.balance;
      }
      companyDebtorMetricsMap.set(compKey, metrics);
    }

    if (isInvoiceOverdue(invData, today)) {
      rawOverdueInvoices.push({
        id: docSnap.id,
        refPath: docSnap.ref.path,
        companyRefId: compKey,
        ...invData,
      });
    } else if (invData.isDeleted !== true && evaluateInvoiceUnpaid(invData).unpaid) {
      if (!rawWithinTermsByCompany.has(compKey)) {
        rawWithinTermsByCompany.set(compKey, []);
      }
      rawWithinTermsByCompany.get(compKey)!.push({
        id: docSnap.id,
        refPath: docSnap.ref.path,
        companyRefId: compKey,
        ...invData,
      });
    }
  }

  if (!rawOverdueInvoices.length && (!includeWithinTerms || rawWithinTermsByCompany.size === 0)) {
    debtAccountsCache.set(cacheKey, { timestamp: Date.now(), accounts: [] });
    return [];
  }

  // Group invoices by company ID
  const companyInvoicesMap = new Map<string, any[]>();
  for (const inv of rawOverdueInvoices) {
    const compId = inv.companyRefId || inv.companyId || inv.customerId || inv.leadId || 'unassigned-company';
    if (!companyInvoicesMap.has(compId)) {
      companyInvoicesMap.set(compId, []);
    }
    companyInvoicesMap.get(compId)!.push(inv);
  }

  if (includeWithinTerms) {
    for (const compId of rawWithinTermsByCompany.keys()) {
      if (compId && compId !== 'unassigned-company' && !companyInvoicesMap.has(compId)) {
        companyInvoicesMap.set(compId, []);
      }
    }
  }

  const uniqueCompanyIds = Array.from(companyInvoicesMap.keys()).filter(
    (id) => id && id !== 'unassigned-company'
  );

  // 4. Fetch associated company and lead documents plus debt metadata in parallel batches
  const companyDataMap = new Map<string, any>();
  const debtMetaMap = new Map<string, any>();

  const CHUNK_SIZE = 40;
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueCompanyIds.length; i += CHUNK_SIZE) {
    chunks.push(uniqueCompanyIds.slice(i, i + CHUNK_SIZE));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const compRefs = chunk.map((id) => db.collection('companies').doc(id));
      const metaRefs = chunk.map((id) => db.collection('debt_metadata').doc(id));

      const [compDocs, metaDocs] = await Promise.all([
        db.getAll(...compRefs).catch(() => []),
        db.getAll(...metaRefs).catch(() => []),
      ]);

      const missingCompIds: string[] = [];
      compDocs.forEach((docSnap) => {
        if (docSnap.exists) {
          companyDataMap.set(docSnap.id, docSnap.data() || {});
        } else {
          missingCompIds.push(docSnap.id);
        }
      });

      metaDocs.forEach((docSnap) => {
        if (docSnap.exists) {
          debtMetaMap.set(docSnap.id, docSnap.data() || {});
        }
      });

      if (missingCompIds.length > 0) {
        const leadRefs = missingCompIds.map((id) => db.collection('leads').doc(id));
        const leadDocs = await db.getAll(...leadRefs).catch(() => []);
        leadDocs.forEach((docSnap) => {
          if (docSnap.exists) {
            companyDataMap.set(docSnap.id, docSnap.data() || {});
          }
        });

        const stillMissingIds = missingCompIds.filter((id) => !companyDataMap.has(id));
        if (stillMissingIds.length > 0) {
          await Promise.all(
            stillMissingIds.map(async (missingId) => {
              try {
                const byCustEntity = await db
                  .collection('companies')
                  .where('customerEntityId', '==', missingId)
                  .limit(1)
                  .get()
                  .catch(() => null);
                if (byCustEntity && !byCustEntity.empty) {
                  companyDataMap.set(missingId, byCustEntity.docs[0].data() || {});
                  return;
                }

                const byAccNum = await db
                  .collection('companies')
                  .where('accountNumber', '==', missingId)
                  .limit(1)
                  .get()
                  .catch(() => null);
                if (byAccNum && !byAccNum.empty) {
                  companyDataMap.set(missingId, byAccNum.docs[0].data() || {});
                  return;
                }

                const byNetsuite = await db
                  .collection('companies')
                  .where('netsuiteId', '==', missingId)
                  .limit(1)
                  .get()
                  .catch(() => null);
                if (byNetsuite && !byNetsuite.empty) {
                  companyDataMap.set(missingId, byNetsuite.docs[0].data() || {});
                  return;
                }

                const byInternalId = await db
                  .collection('companies')
                  .where('internalid', '==', missingId)
                  .limit(1)
                  .get()
                  .catch(() => null);
                if (byInternalId && !byInternalId.empty) {
                  companyDataMap.set(missingId, byInternalId.docs[0].data() || {});
                  return;
                }
              } catch {
                // Ignore secondary fallback errors
              }
            })
          );
        }
      }
    })
  );

  // 5. Assemble DebtAccount models
  const watchersByInvoiceId = new Map<string, DebtPaymentWatcher[]>();
  if (watchersSnap && !watchersSnap.empty) {
    watchersSnap.docs.forEach((d) => {
      const wData = d.data() || {};
      const cId = String(wData.invoiceDocumentID || wData.invoiceId || d.id).trim().replace(/^#/, '');
      if (cId && Array.isArray(wData.watchers)) {
        watchersByInvoiceId.set(cId, wData.watchers);
      }
    });
  }

  const accounts: DebtAccount[] = [];

  for (const [companyId, rawInvoices] of Array.from(companyInvoicesMap.entries())) {
    const comp = companyDataMap.get(companyId) || {};
    const meta = debtMetaMap.get(companyId) || {};

    let totalOverdue = 0;
    let oldestDue = rawInvoices.length > 0 ? today : '';
    let maxDays = 0;

    const invoices: DebtInvoice[] = rawInvoices.map((inv) => {
      // Calculate total: invoiceTotal, totalIncGst, amountDue, balanceDue, total, amount
      let invTotal = Number(
        inv.invoiceTotal ??
        inv.totalIncGst ??
        inv.amountDue ??
        inv.balanceDue ??
        inv.total ??
        inv.amount ??
        0
      );

      // If header total is 0 or NaN, sum line items if available
      if (isNaN(invTotal) || invTotal <= 0) {
        if (Array.isArray(inv.lines) && inv.lines.length > 0) {
          invTotal = inv.lines.reduce((sum: number, line: any) => {
            const lineAmt = Number(line.totalAmount ?? line.amount ?? (Number(line.qty || 1) * Number(line.rate || 0)));
            return sum + (isNaN(lineAmt) ? 0 : lineAmt);
          }, 0);
        }
      }

      totalOverdue += invTotal;

      const normDue = resolveInvoiceDueDate(inv) || today;
      const days = calculateDaysOverdue(normDue, today);

      if (normDue < oldestDue) {
        oldestDue = normDue;
      }
      if (days > maxDays) {
        maxDays = days;
      }

      const cleanDocId = String(inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id).trim().replace(/^#/, '');
      const watchersFromCollection = watchersByInvoiceId.get(cleanDocId) || [];
      const directWatchers = Array.isArray(inv.paymentWatchers)
        ? inv.paymentWatchers
        : Array.isArray(inv.taggedCollectors)
        ? inv.taggedCollectors
        : [];
      const watcherMap = new Map<string, DebtPaymentWatcher>();
      [...watchersFromCollection, ...directWatchers].forEach((w) => {
        if (w && w.uid) watcherMap.set(w.uid, w);
      });
      const paymentWatchers = Array.from(watcherMap.values());

      return {
        id: inv.id,
        invoiceDocumentID: inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id,
        invoiceDate: normalizeDateString(inv.invoiceDate || inv.date || inv.periodEndDate) || '',
        dueDate: normDue,
        daysOverdue: Math.max(1, days),
        invoiceTotal: Number(invTotal.toFixed(2)),
        subtotalExGst: inv.subtotalExGst ? Number(inv.subtotalExGst) : undefined,
        gstTotal: inv.gstTotal ? Number(inv.gstTotal) : undefined,
        status: inv.status || 'Unpaid',
        invoiceStatus: inv.invoiceStatus || 'Open',
        companyId,
        companyName:
          comp.companyName ||
          comp.company ||
          comp.customerName ||
          comp.name ||
          inv.companyName ||
          inv.customerName ||
          'Customer ' + companyId,
        franchiseeId: inv.franchiseeId || comp.franchiseeId || comp.franchisee_id,
        franchiseeName:
          inv.franchiseeName ||
          comp.franchiseeName ||
          comp.franchisee ||
          comp.assignedFranchisee,
        includeFuelSurcharge: inv.includeFuelSurcharge,
        fuelSurchargePercent: inv.fuelSurchargePercent,
        fuelSurchargeAmount: inv.fuelSurchargeAmount,
        includeAdminFee: inv.includeAdminFee,
        adminFeeRows: inv.adminFeeRows,
        paymentWatchers,
      };
    });

    // Sort overdue invoices by default: oldest first (earliest invoiceDate or earliest dueDate)
    invoices.sort((a, b) => {
      const dateA = a.invoiceDate || a.dueDate || '';
      const dateB = b.invoiceDate || b.dueDate || '';
      if (dateA && dateB && dateA !== dateB) {
        return dateA.localeCompare(dateB); // Ascending = oldest date first
      }
      return b.daysOverdue - a.daysOverdue; // Higher days overdue = older
    });

    const agingBucket = getAgingBucket(maxDays);

    const defaultDebtStatus: DebtStatus = meta.debtStatus || (
      meta.promiseToPayDate ? 'Promise to Pay' :
      meta.nextCallbackDate ? 'Callback Scheduled' :
      'Pending Call'
    );

    const resolvedCompanyName =
      comp.companyName ||
      comp.company ||
      comp.customerName ||
      comp.name ||
      rawInvoices[0]?.companyName ||
      rawInvoices[0]?.customerName ||
      (companyId !== 'unassigned-company' ? 'Customer #' + companyId : 'Unassigned Customer');

    const resolvedAccountNumber =
      comp.accountNumber ||
      comp.netsuiteId ||
      comp.customerEntityId ||
      comp.internalid ||
      comp.internalId ||
      comp.entityId ||
      rawInvoices[0]?.customerPO ||
      rawInvoices[0]?.poNumber ||
      companyId;

    const resolvedPhone = resolveCompanyPhoneNumber(comp, rawInvoices[0]);

    const resolvedEmail =
      comp.email ||
      comp.billingEmail ||
      comp.accountsEmail ||
      comp.customerEmail ||
      rawInvoices[0]?.email ||
      rawInvoices[0]?.billingEmail ||
      '';

    const resolvedContactName =
      comp.contactName ||
      comp.primaryContact ||
      comp.accountsContact ||
      rawInvoices[0]?.contactName ||
      '';

    const resolvedContacts: DebtContact[] = Array.isArray(comp.contacts)
      ? comp.contacts.map((c: any) => ({
          id: c.id || String(Math.random()),
          name: c.name || [c.firstName, c.lastName].filter(Boolean).join(' ') || 'Unnamed Contact',
          firstName: c.firstName,
          lastName: c.lastName,
          title: c.title || c.role || '',
          email: c.email || '',
          phone: c.phone || '',
          mobile: c.mobile || '',
          isPrimary: Boolean(c.isPrimary),
          isAccountsPayable: Boolean(c.isAccountsPayable),
          isInactive: Boolean(c.isInactive),
          inactiveReason: c.inactiveReason || undefined,
          inactiveAt: c.inactiveAt || undefined,
          inactiveBy: c.inactiveBy || undefined,
          verifiedAt: c.verifiedAt || undefined,
        }))
      : [];

    if (resolvedContacts.length === 0 && (resolvedContactName || resolvedPhone || resolvedEmail)) {
      resolvedContacts.push({
        name: resolvedContactName || 'Main Contact',
        title: 'Primary Contact',
        phone: resolvedPhone,
        email: resolvedEmail,
        isPrimary: true,
      });
    }

    const resolvedAbn =
      comp.abn ||
      comp.companyAbn ||
      rawInvoices[0]?.abn ||
      rawInvoices[0]?.companyAbn ||
      '';

    const resolvedCompanyStatus =
      String(comp.customerStatus || comp.status || '').trim() || undefined;

    const resolvedInvoiceTerms =
      String(
        comp.invoiceTerms ||
        rawInvoices.find((i) => i.invoiceTerms)?.invoiceTerms ||
        ''
      ).trim() || undefined;

    const resolvedCustomerInvoiceTerms =
      String(
        comp.customerInvoiceTerms ||
        rawInvoices.find((i) => i.customerInvoiceTerms)?.customerInvoiceTerms ||
        ''
      ).trim() || undefined;

    const debtorMetrics = companyDebtorMetricsMap.get(companyId);
    const outstandingDebtIncGst = Number(
      Math.max(debtorMetrics?.outstandingDebtIncGst ?? 0, totalOverdue).toFixed(2)
    );
    const past12MonthsRevenueIncGst = Number(
      (debtorMetrics?.past12MonthsRevenueIncGst ?? 0).toFixed(2)
    );
    const debtorDays =
      past12MonthsRevenueIncGst > 0
        ? Math.round(((outstandingDebtIncGst / past12MonthsRevenueIncGst) * 365) * 10) / 10
        : null;

    const resolvedMaapBankAcctNo = String(
      comp.maapBankAcctNo ||
        comp.maap_bank_acct_no ||
        comp.maapBankAccountNo ||
        rawInvoices[0]?.maapBankAcctNo ||
        rawInvoices[0]?.maap_bank_acct_no ||
        rawInvoices[0]?.maapBankAccountNo ||
        ''
    ).trim() || undefined;

    const maapPaymentMatch = maapIndex
      ? matchAccountToMaapPayments(
          {
            maapBankAcctNo: resolvedMaapBankAcctNo,
            accountNumber: resolvedAccountNumber,
            companyName: resolvedCompanyName,
          },
          maapIndex
        )
      : null;

    accounts.push({
      companyId,
      companyName: resolvedCompanyName,
      companyStatus: resolvedCompanyStatus,
      accountNumber: resolvedAccountNumber,
      maapBankAcctNo: resolvedMaapBankAcctNo,
      maapPaymentMatch,
      phone: resolvedPhone,
      customerPhone: comp.customerPhone || resolvedPhone,
      email: resolvedEmail,
      contactName: resolvedContactName,
      contacts: resolvedContacts,
      abn: resolvedAbn,
      franchiseeId: comp.franchiseeId || comp.franchisee_id || rawInvoices[0]?.franchiseeId,
      franchiseeName: comp.franchiseeName || comp.franchisee || comp.assignedFranchisee || rawInvoices[0]?.franchiseeName,
      serviceFuelSurcharge: comp.serviceFuelSurcharge || 'Yes',
      serviceFuelSurchargeValue: comp.serviceFuelSurchargeValue ?? '',
      requiresPortalInvoiceSubmission: Boolean(comp.requiresPortalInvoiceSubmission),
      invoicePortalUrl: comp.invoicePortalUrl || '',
      accountAdminFee: comp.accountAdminFee || 'Yes',
      accountAdminFeeNotApplicable: comp.accountAdminFeeNotApplicable || 'No',
      assignedTo: meta.assignedTo || null,
      coveredFor: meta.coveredFor || null,
      debtStatus: defaultDebtStatus,
      nextCallbackDate: normalizeDateString(meta.nextCallbackDate),
      promiseToPayDate: normalizeDateString(meta.promiseToPayDate),
      promisedAmount: meta.promisedAmount !== undefined && meta.promisedAmount !== null ? Number(meta.promisedAmount) : null,
      totalOverdueBalance: Number(totalOverdue.toFixed(2)),
      overdueInvoicesCount: invoices.length,
      oldestDueDate: oldestDue,
      maxDaysOverdue: maxDays,
      agingBucket,
      lastContactedAt: meta.lastContactedAt || null,
      lastContactOutcome: meta.lastContactOutcome || null,
      lastContactedBy: meta.lastContactedBy || null,
      lastContactMethod:
        meta.lastContactMethod ||
        (meta.lastContactOutcome ? inferContactMethodFromOutcome(meta.lastContactOutcome) : null),
      lastNoteSnippet: meta.lastNoteSnippet || null,
      cancellationRequested: Boolean(meta.cancellationRequested || comp.cancellationRequested),
      cancellationRequestId: meta.cancellationRequestId,
      mailplusCustomerDeactivated: Boolean(comp.mailplusCustomerDeactivated),
      mailplusCustomerDeactivatedAt: comp.mailplusCustomerDeactivatedAt || null,
      mailplusCustomerActivatedAt: comp.mailplusCustomerActivatedAt || null,
      invoiceTerms: resolvedInvoiceTerms,
      customerInvoiceTerms: resolvedCustomerInvoiceTerms,
      outstandingDebtIncGst,
      past12MonthsRevenueIncGst,
      debtorDays,
      contactsLastVerifiedAt: meta.contactsLastVerifiedAt || null,
      contactsLastVerifiedBy: meta.contactsLastVerifiedBy || null,
      contactVerificationStatus: meta.contactVerificationStatus || (meta.contactsLastVerifiedAt ? 'verified' : 'unverified'),
      contactNeedsUpdateReason: meta.contactNeedsUpdateReason || null,
      contactFlaggedAt: meta.contactFlaggedAt || null,
      contactFlaggedBy: meta.contactFlaggedBy || null,
      invoices,
      withinTermsInvoices: buildWithinTermsDebtInvoices(
        rawWithinTermsByCompany.get(companyId) || [],
        { companyId, companyName: resolvedCompanyName, comp, today }
      ),
      updatedAt: meta.updatedAt || comp.updatedAt,
    });
  }

  // Sort by highest overdue balance descending
  accounts.sort((a, b) => b.totalOverdueBalance - a.totalOverdueBalance);
  debtAccountsCache.set(cacheKey, { timestamp: Date.now(), accounts });
  return accounts;
}

/**
 * Returns cached overdue debt accounts if warm in memory, otherwise null.
 */
export function getCachedDebtAccounts(asOfDate?: string): DebtAccount[] | null {
  const today = asOfDate || getTodayDateString();
  const cached = debtAccountsCache.get(today);
  if (cached && Date.now() - cached.timestamp < DEBT_CACHE_TTL_MS) {
    return cached.accounts;
  }
  return null;
}

/**
 * Fast single-company loader for the Work Account page (/admin/debt-management/[companyId]).
 * Reads only the target company doc, its invoices subcollection (projected), and debt_metadata,
 * avoiding a full-database invoice scan.
 */
export async function loadSingleDebtAccountFast(
  db: Firestore,
  companyId: string,
  asOfDate?: string
): Promise<DebtAccount | null> {
  const today = asOfDate || getTodayDateString();

  // 1. Check warm in-memory cache first (<1ms)
  const cachedAll = getCachedDebtAccounts(today);
  if (cachedAll) {
    const found = cachedAll.find((a) => a.companyId === companyId);
    if (found) return found;
  }

  // 2. Otherwise read only this company's doc, invoices, and debt_metadata in parallel
  const [compDoc, invSnap, metaSnap] = await Promise.all([
    db.collection('companies').doc(companyId).get().catch(() => null),
    db
      .collection('companies')
      .doc(companyId)
      .collection('invoices')
      .select(...DEBT_INVOICE_SELECT_FIELDS)
      .limit(120)
      .get()
      .catch(() => ({ docs: [] } as any)),
    db.collection('debt_metadata').doc(companyId).get().catch(() => null),
  ]);

  if (!compDoc || !compDoc.exists) return null;
  const comp = compDoc.data() || {};
  const meta = metaSnap && metaSnap.exists ? metaSnap.data() || {} : {};

  const rawInvoices: any[] = [];
  const rawWithinTermsInvoices: any[] = [];
  for (const d of invSnap.docs || []) {
    const invData = d.data() || {};
    if (invData.isDeleted === true) continue;
    if (isInvoiceOverdue(invData, today)) {
      rawInvoices.push({ id: d.id, ...invData });
    } else if (evaluateInvoiceUnpaid(invData).unpaid) {
      rawWithinTermsInvoices.push({ id: d.id, ...invData });
    }
  }

  let totalOverdue = 0;
  let maxDays = 0;
  let oldestDue = rawInvoices.length > 0 ? '9999-12-31' : '';

  const invoices: DebtInvoice[] = rawInvoices.map((inv) => {
    const unpaidEval = evaluateInvoiceUnpaid(inv);
    const invTotal = unpaidEval.balance;
    totalOverdue += invTotal;

    const normDue = resolveInvoiceDueDate(inv) || today;
    const days = calculateDaysOverdue(normDue, today);
    if (days > maxDays) maxDays = days;
    if (normDue && (!oldestDue || normDue < oldestDue)) oldestDue = normDue;

    const watchersRaw: any[] = Array.isArray(inv.paymentWatchers) ? inv.paymentWatchers : [];
    const paymentWatchers: DebtPaymentWatcher[] = watchersRaw
      .filter((w) => w && w.uid)
      .map((w) => ({
        uid: String(w.uid),
        name: String(w.name || 'Staff'),
        email: String(w.email || ''),
        taggedAt: String(w.taggedAt || ''),
      }));

    return {
      id: inv.id,
      invoiceDocumentID: inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id,
      invoiceDate: normalizeDateString(inv.invoiceDate || inv.date || inv.periodEndDate) || '',
      dueDate: normDue,
      daysOverdue: Math.max(1, days),
      invoiceTotal: Number(invTotal.toFixed(2)),
      subtotalExGst: inv.subtotalExGst ? Number(inv.subtotalExGst) : undefined,
      gstTotal: inv.gstTotal ? Number(inv.gstTotal) : undefined,
      status: inv.status || 'Unpaid',
      invoiceStatus: inv.invoiceStatus || 'Open',
      companyId,
      companyName:
        comp.companyName || comp.company || comp.customerName || comp.name || 'Customer ' + companyId,
      franchiseeId: inv.franchiseeId || comp.franchiseeId || comp.franchisee_id,
      franchiseeName: inv.franchiseeName || comp.franchiseeName || comp.franchisee || comp.assignedFranchisee,
      includeFuelSurcharge: inv.includeFuelSurcharge,
      fuelSurchargePercent: inv.fuelSurchargePercent,
      fuelSurchargeAmount: inv.fuelSurchargeAmount,
      includeAdminFee: inv.includeAdminFee,
      adminFeeRows: inv.adminFeeRows,
      paymentWatchers,
    };
  });

  invoices.sort((a, b) => {
    const dateA = a.invoiceDate || a.dueDate || '';
    const dateB = b.invoiceDate || b.dueDate || '';
    if (dateA && dateB && dateA !== dateB) return dateA.localeCompare(dateB);
    return b.daysOverdue - a.daysOverdue;
  });

  const resolvedPhone = resolveCompanyPhoneNumber(comp, rawInvoices[0]);
  const resolvedEmail =
    comp.email || comp.billingEmail || comp.accountsEmail || comp.customerEmail || '';
  const resolvedContactName =
    comp.contactName || comp.primaryContact || comp.accountsContact || '';

  const resolvedContacts: DebtContact[] = Array.isArray(comp.contacts)
    ? comp.contacts.map((c: any) => ({
        id: c.id || String(Math.random()),
        name: c.name || [c.firstName, c.lastName].filter(Boolean).join(' ') || 'Unnamed Contact',
        firstName: c.firstName,
        lastName: c.lastName,
        title: c.title || c.role || '',
        email: c.email || '',
        phone: c.phone || c.phoneNumber || '',
        mobile: c.mobile || c.mobilePhone || '',
        isPrimary: Boolean(c.isPrimary),
        isAccountsPayable: Boolean(c.isAccountsPayable || (c.title || '').toLowerCase().includes('account')),
        isInactive: Boolean(c.isInactive),
        inactiveReason: c.inactiveReason || undefined,
      }))
    : [];

  if (resolvedContacts.length === 0 && (resolvedPhone || resolvedEmail || resolvedContactName)) {
    resolvedContacts.push({
      id: 'primary-fallback',
      name: resolvedContactName || 'Primary Contact',
      title: 'Primary Contact',
      phone: resolvedPhone,
      email: resolvedEmail,
      isPrimary: true,
    });
  }

  const defaultDebtStatus: DebtStatus =
    meta.debtStatus ||
    (meta.promiseToPayDate
      ? 'Promise to Pay'
      : meta.nextCallbackDate
      ? 'Callback Scheduled'
      : 'Pending Call');

  const resolvedSingleCompanyName =
    comp.companyName || comp.company || comp.customerName || comp.name || 'Customer #' + companyId;
  const resolvedSingleAccountNumber =
    comp.accountNumber || comp.netsuiteId || comp.customerEntityId || comp.internalId || companyId;
  const resolvedSingleMaapBankAcctNo = String(
    comp.maapBankAcctNo ||
      comp.maap_bank_acct_no ||
      comp.maapBankAccountNo ||
      rawInvoices[0]?.maapBankAcctNo ||
      rawInvoices[0]?.maap_bank_acct_no ||
      rawInvoices[0]?.maapBankAccountNo ||
      ''
  ).trim() || undefined;

  const maapSnapSingle = await db.collection('debt_management_config').doc('maap_payments').get().catch(() => null);
  const maapRecordsSingle: DebtMaapPaymentRecord[] =
    maapSnapSingle && maapSnapSingle.exists && Array.isArray(maapSnapSingle.data()?.records)
      ? maapSnapSingle.data()!.records
      : [];
  const singleMaapMatch =
    maapRecordsSingle.length > 0
      ? matchAccountToMaapPayments(
          {
            maapBankAcctNo: resolvedSingleMaapBankAcctNo,
            accountNumber: resolvedSingleAccountNumber,
            companyName: resolvedSingleCompanyName,
          },
          buildMaapLookupIndex(maapRecordsSingle)
        )
      : null;

  return {
    companyId,
    companyName: resolvedSingleCompanyName,
    companyStatus: String(comp.customerStatus || comp.status || '').trim() || undefined,
    accountNumber: resolvedSingleAccountNumber,
    maapBankAcctNo: resolvedSingleMaapBankAcctNo,
    maapPaymentMatch: singleMaapMatch,
    phone: resolvedPhone,
    customerPhone: comp.customerPhone || resolvedPhone,
    email: resolvedEmail,
    contactName: resolvedContactName,
    contacts: resolvedContacts,
    abn: comp.abn || comp.companyAbn || '',
    franchiseeId: comp.franchiseeId || comp.franchisee_id,
    franchiseeName: comp.franchiseeName || comp.franchisee || comp.assignedFranchisee,
    serviceFuelSurcharge: comp.serviceFuelSurcharge || 'Yes',
    serviceFuelSurchargeValue: comp.serviceFuelSurchargeValue ?? '',
    requiresPortalInvoiceSubmission: Boolean(comp.requiresPortalInvoiceSubmission),
    invoicePortalUrl: comp.invoicePortalUrl || '',
    accountAdminFee: comp.accountAdminFee || 'Yes',
    accountAdminFeeNotApplicable: comp.accountAdminFeeNotApplicable || 'No',
    assignedTo: meta.assignedTo || null,
    coveredFor: meta.coveredFor || null,
    debtStatus: defaultDebtStatus,
    nextCallbackDate: normalizeDateString(meta.nextCallbackDate),
    promiseToPayDate: normalizeDateString(meta.promiseToPayDate),
    promisedAmount:
      meta.promisedAmount !== undefined && meta.promisedAmount !== null
        ? Number(meta.promisedAmount)
        : null,
    totalOverdueBalance: Number(totalOverdue.toFixed(2)),
    overdueInvoicesCount: invoices.length,
    oldestDueDate: oldestDue === '9999-12-31' ? '' : oldestDue,
    maxDaysOverdue: maxDays,
    agingBucket: getAgingBucket(maxDays),
    lastContactedAt: meta.lastContactedAt || null,
    lastContactOutcome: meta.lastContactOutcome || null,
    lastContactedBy: meta.lastContactedBy || null,
    lastContactMethod:
      meta.lastContactMethod ||
      (meta.lastContactOutcome ? inferContactMethodFromOutcome(meta.lastContactOutcome) : null),
    lastNoteSnippet: meta.lastNoteSnippet || null,
    cancellationRequested: Boolean(meta.cancellationRequested || comp.cancellationRequested),
    cancellationRequestId: meta.cancellationRequestId,
    mailplusCustomerDeactivated: Boolean(comp.mailplusCustomerDeactivated),
    mailplusCustomerDeactivatedAt: comp.mailplusCustomerDeactivatedAt || null,
    mailplusCustomerActivatedAt: comp.mailplusCustomerActivatedAt || null,
    invoiceTerms: String(comp.invoiceTerms || '').trim() || undefined,
    customerInvoiceTerms: String(comp.customerInvoiceTerms || '').trim() || undefined,
    contactsLastVerifiedAt: meta.contactsLastVerifiedAt || null,
    contactsLastVerifiedBy: meta.contactsLastVerifiedBy || null,
    contactVerificationStatus:
      meta.contactVerificationStatus || (meta.contactsLastVerifiedAt ? 'verified' : 'unverified'),
    contactNeedsUpdateReason: meta.contactNeedsUpdateReason || null,
    contactFlaggedAt: meta.contactFlaggedAt || null,
    contactFlaggedBy: meta.contactFlaggedBy || null,
    invoices,
    withinTermsInvoices: buildWithinTermsDebtInvoices(rawWithinTermsInvoices, {
      companyId,
      companyName: resolvedSingleCompanyName,
      comp,
      today,
    }),
    updatedAt: meta.updatedAt || comp.updatedAt,
  };
}

/**
 * Logs a collection call attempt and updates customer debt metadata.
 */
export async function recordDebtCallNote(
  db: Firestore,
  request: LogCallNoteRequest,
  author: { uid: string; name: string; email: string },
  options?: {
    updateLastContacted?: boolean;
    contactMethod?: DebtContactMethod;
  }
): Promise<DebtCallNote> {
  const { companyId, note, outcome, contactMethod, nextCallbackDate, promiseToPayDate, promisedAmount } = request;
  const nowIso = new Date().toISOString();
  const shouldUpdateLastContacted = options?.updateLastContacted !== false;
  const resolvedContactMethod =
    options?.contactMethod ?? contactMethod ?? inferContactMethodFromOutcome(outcome);

  let derivedStatus: DebtStatus = 'Pending Call';
  if (outcome === 'Spoke - Payment Promised' || promiseToPayDate) {
    derivedStatus = 'Promise to Pay';
  } else if (outcome === 'Spoke - Payment Disputed') {
    derivedStatus = 'Disputed';
  } else if (outcome === 'Escalated to CS') {
    derivedStatus = 'Escalated to CS';
  } else if (nextCallbackDate) {
    derivedStatus = 'Callback Scheduled';
  }

  const noteRef = db.collection('companies').doc(companyId).collection('debt_notes').doc();
  const noteData: DebtCallNote = {
    id: noteRef.id,
    companyId,
    note: note.trim(),
    outcome,
    nextCallbackDate: normalizeDateString(nextCallbackDate),
    promiseToPayDate: normalizeDateString(promiseToPayDate),
    promisedAmount: promisedAmount != null ? Number(promisedAmount) : null,
    authorUid: author.uid,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: nowIso,
  };

  const metaRef = db.collection('debt_metadata').doc(companyId);

  const metaUpdates: Record<string, any> = {
    companyId,
    debtStatus: derivedStatus,
    lastNoteSnippet: note.slice(0, 150),
    ...(nextCallbackDate ? { nextCallbackDate: normalizeDateString(nextCallbackDate) } : {}),
    ...(promiseToPayDate ? { promiseToPayDate: normalizeDateString(promiseToPayDate) } : {}),
    ...(promisedAmount != null ? { promisedAmount: Number(promisedAmount) } : {}),
    updatedAt: nowIso,
  };

  if (shouldUpdateLastContacted) {
    metaUpdates.lastContactedAt = nowIso;
    metaUpdates.lastContactOutcome = outcome;
    metaUpdates.lastContactedBy = {
      uid: author.uid,
      name: author.name,
      email: author.email,
    } satisfies DebtContactActor;
    metaUpdates.lastContactMethod = resolvedContactMethod;
  }

  const batch = db.batch();
  batch.set(noteRef, noteData);
  batch.set(metaRef, metaUpdates, { merge: true });

  await batch.commit();

  await mirrorDebtNoteToCompanyAndNetSuite(db, {
    companyId,
    noteBody: note.trim(),
    noteTitle: `Debt Note (${outcome}) - ${author.name}`,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: nowIso,
  });

  return noteData;
}

/**
 * Updates `lastContactedAt` on `debt_metadata/{companyId}` when an external call/email
 * activity is recorded (e.g., AirCall webhook), only if the company has an active
 * `debt_metadata` record and the new timestamp is more recent than the stored one.
 */
export async function touchDebtLastContactedIfOverdue(
  db: Firestore,
  companyId: string,
  params: {
    contactedAt: string;
    contactedBy?: DebtContactActor | null;
    contactMethod?: DebtContactMethod;
    outcome?: DebtCallOutcome;
  }
): Promise<boolean> {
  if (!companyId || !params.contactedAt) return false;
  const newMs = parseContactTimestampMs(params.contactedAt);
  if (newMs === null) return false;

  const metaRef = db.collection('debt_metadata').doc(companyId);
  const metaSnap = await metaRef.get();
  if (!metaSnap.exists) return false;

  const existingData = metaSnap.data() || {};
  const existingMs = parseContactTimestampMs(existingData.lastContactedAt);
  if (existingMs !== null && existingMs >= newMs) {
    return false;
  }

  const updates: Record<string, any> = {
    lastContactedAt: params.contactedAt,
    lastContactMethod: params.contactMethod || 'call',
    updatedAt: new Date().toISOString(),
  };
  if (params.contactedBy) {
    updates.lastContactedBy = params.contactedBy;
  }
  if (params.outcome) {
    updates.lastContactOutcome = params.outcome;
  }

  await metaRef.set(updates, { merge: true });
  invalidateDebtAccountsCache();
  return true;
}

/**
 * Adjusts customer rates (Fuel Surcharge reduction / Admin Fee waiver) with automatic audit logging.
 */
export async function applyCustomerPricingAdjustment(
  db: Firestore,
  request: AdjustPricingRequest,
  author: { uid: string; name: string; email: string }
): Promise<{ success: boolean; changes: string[] }> {
  const {
    companyId,
    serviceFuelSurcharge,
    serviceFuelSurchargeValue,
    accountAdminFeeNotApplicable,
    customAuditNote,
  } = request;

  const compRef = db.collection('companies').doc(companyId);
  const compSnap = await compRef.get();
  const compData = compSnap.exists ? compSnap.data() || {} : {};

  const updates: Record<string, any> = {
    updatedAt: new Date().toISOString(),
  };
  const auditChanges: string[] = [];

  if (serviceFuelSurcharge !== undefined) {
    updates.serviceFuelSurcharge = serviceFuelSurcharge;
    auditChanges.push(`Service Fuel Surcharge set to "${serviceFuelSurcharge}"`);
  }

  if (serviceFuelSurchargeValue !== undefined) {
    updates.serviceFuelSurchargeValue = serviceFuelSurchargeValue;
    const numericVal = Number(String(serviceFuelSurchargeValue).replace('%', '').trim());
    updates.fixedFuelSurcharge =
      serviceFuelSurcharge !== 'No' && !isNaN(numericVal) && numericVal > 0;
    auditChanges.push(`Fuel Surcharge Rate set to ${serviceFuelSurchargeValue}%`);
  }

  if (accountAdminFeeNotApplicable !== undefined) {
    updates.accountAdminFeeNotApplicable = accountAdminFeeNotApplicable;
    auditChanges.push(
      accountAdminFeeNotApplicable === 'Yes'
        ? 'Account Admin Fee marked WAIVED (Not Applicable)'
        : 'Account Admin Fee marked APPLICABLE'
    );
  }

  const batch = db.batch();
  batch.set(compRef, updates, { merge: true });

  // Record audit note in collection timeline
  const noteRef = compRef.collection('debt_notes').doc();
  const auditText = [
    `[Pricing Concession Applied by ${author.name}]`,
    ...auditChanges,
    customAuditNote ? `Reason / Note: ${customAuditNote}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  batch.set(noteRef, {
    id: noteRef.id,
    companyId,
    note: auditText,
    outcome: 'Fee Concession Applied',
    authorUid: author.uid,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: new Date().toISOString(),
  });

  await batch.commit();

  await mirrorDebtNoteToCompanyAndNetSuite(db, {
    companyId,
    noteBody: auditText,
    noteTitle: `Debt Note (Fee Concession Applied) - ${author.name}`,
    authorName: author.name,
    authorEmail: author.email,
  });

  if (serviceFuelSurcharge !== undefined || serviceFuelSurchargeValue !== undefined) {
    await recordCustomerFuelSurchargeChange({
      companyId,
      serviceFuelSurcharge: serviceFuelSurcharge ?? compData.serviceFuelSurcharge,
      serviceFuelSurchargeValue:
        serviceFuelSurchargeValue !== undefined
          ? serviceFuelSurchargeValue
          : compData.serviceFuelSurchargeValue,
      source: 'debt_concession',
      reason: customAuditNote || 'Debt management pricing concession',
      updatedBy: author.name || author.email,
    });
  }

  if (accountAdminFeeNotApplicable === 'Yes') {
    const companyName = String(compData.companyName || compData.name || companyId);
    const accountNumber = String(compData.accountNumber || compData.netsuiteAccountNumber || '');
    const companyProfileUrl = `https://prospect.mailplus.com.au/companies/${encodeURIComponent(companyId)}`;
    const safeCompany = companyName.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeAccountNo = accountNumber.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeAuthor = (author.name || author.email || 'Debt Management').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeReason = (customAuditNote || 'Waived via Debt Management Concessions').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Admin Fee Disabled Notification</title>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table role="presentation" align="center" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 28px 24px; color: #1e293b; font-size: 14px; line-height: 1.6; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #095c7b;">Action Required: Disable Account Admin Fee</h2>
              <p style="margin: 0 0 16px;">The Account Admin Fee has been marked as <strong>Waived (Not Applicable)</strong> via Debt Management for the following customer:</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 18px;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 13px; color: #334155;">
                    <p style="margin: 0 0 6px;"><strong>Customer:</strong> ${safeCompany}</p>
                    ${safeAccountNo ? `<p style="margin: 0 0 6px;"><strong>Account #:</strong> ${safeAccountNo}</p>` : ''}
                    <p style="margin: 0 0 6px;"><strong>Actioned By:</strong> ${safeAuthor}</p>
                    <p style="margin: 0;"><strong>Reason:</strong> ${safeReason}</p>
                  </td>
                </tr>
              </table>
              <p style="margin: 0;">
                <a href="${companyProfileUrl}" style="display: inline-block; background-color: #095c7b; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 13px; padding: 10px 18px; border-radius: 8px;">View Company Profile</a>
              </p>
            </td>
          </tr>
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    await sendPhysicalEmail({
      to: 'mailplusit@mailplus.com.au',
      cc:
        author.email && author.email.trim().toLowerCase() !== 'mailplusit@mailplus.com.au'
          ? author.email.trim()
          : undefined,
      subject: `Action Required: Disable Account Admin Fee – ${companyName}`,
      html,
      customFrom: 'MailPlus Collections <finance@mailplus.com.au>',
    }).catch((err) => {
      console.error('[applyCustomerPricingAdjustment] Failed to email mailplusit@mailplus.com.au:', err);
    });
  }

  return { success: true, changes: auditChanges };
}

/**
 * Updates whether a customer requires portal invoice submission and its portal URL
 * directly on both `companies/{companyId}` and `leads/{companyId}` (if present),
 * with an audit note and cache invalidation.
 */
export async function updateCustomerInvoicePortalSettings(
  db: Firestore,
  params: {
    companyId: string;
    requiresPortalInvoiceSubmission: boolean;
    invoicePortalUrl?: string;
  },
  author: { uid: string; name: string; email: string }
): Promise<{
  success: boolean;
  requiresPortalInvoiceSubmission: boolean;
  invoicePortalUrl: string;
}> {
  const { companyId, requiresPortalInvoiceSubmission, invoicePortalUrl } = params;
  const cleanUrl = (invoicePortalUrl || '').trim();
  const nowIso = new Date().toISOString();

  const updates: Record<string, any> = {
    requiresPortalInvoiceSubmission: Boolean(requiresPortalInvoiceSubmission),
    invoicePortalUrl: cleanUrl,
    updatedAt: nowIso,
  };

  const compRef = db.collection('companies').doc(companyId);
  const leadRef = db.collection('leads').doc(companyId);
  const [compSnap, leadSnap] = await Promise.all([
    compRef.get().catch(() => null),
    leadRef.get().catch(() => null),
  ]);

  const batch = db.batch();
  if (compSnap?.exists) {
    batch.set(compRef, updates, { merge: true });
  } else {
    batch.set(compRef, { id: companyId, ...updates }, { merge: true });
  }
  if (leadSnap?.exists) {
    batch.set(leadRef, updates, { merge: true });
  }

  const noteRef = compRef.collection('debt_notes').doc();
  const statusText = requiresPortalInvoiceSubmission
    ? `Required${cleanUrl ? ` (${cleanUrl})` : ' (No URL set)'}`
    : 'Not Required';
  batch.set(noteRef, {
    id: noteRef.id,
    companyId,
    note: `[Invoice Portal Updated by ${author.name}]\nPortal Invoice Submission: ${statusText}`,
    outcome: 'General Note',
    authorUid: author.uid,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: nowIso,
  });

  await batch.commit();
  invalidateDebtAccountsCache();

  await mirrorDebtNoteToCompanyAndNetSuite(db, {
    companyId,
    noteBody: `[Invoice Portal Updated by ${author.name}]\nPortal Invoice Submission: ${statusText}`,
    noteTitle: `Debt Note (Invoice Portal Updated) - ${author.name}`,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: nowIso,
  });

  return {
    success: true,
    requiresPortalInvoiceSubmission: Boolean(requiresPortalInvoiceSubmission),
    invoicePortalUrl: cleanUrl,
  };
}

/**
 * Submits a high-priority Cancellation Request to Sarah Hart in Customer Success.
 */
export async function escalateDebtCancellationRequest(
  db: Firestore,
  request: SendCancellationEscalationRequest,
  author: { uid: string; name: string; email: string }
): Promise<{ success: boolean; cancellationId: string }> {
  const { companyId, cancellationReason, cancellationNotes, requestedEffectiveDate } = request;

  const compSnap = await db.collection('companies').doc(companyId).get();
  const compData = compSnap.exists ? compSnap.data() || {} : {};

  const cancelRef = db.collection('cancellations').doc();
  const cancelId = cancelRef.id;
  const nowIso = new Date().toISOString();

  const cancelDoc = {
    id: cancelId,
    companyId,
    leadId: companyId,
    companyName: compData.companyName || 'Customer ' + companyId,
    contactName: compData.contactName || compData.primaryContact || '',
    contactEmail: compData.email || compData.billingEmail || '',
    contactPhone: compData.phone || compData.companyPhone || '',
    franchisee: compData.franchiseeName || compData.franchisee || 'Unassigned',
    cancellationTheme: 'Debt Collection Escalation',
    cancellationWhy: 'Unpaid Overdue Invoices',
    cancellationReason: cancellationReason || 'Non-Payment / Long Overdue Debt',
    cancellationNotes: cancellationNotes || 'Escalated by Debt Management Team due to unpaid overdue balance.',
    cancellationDate: requestedEffectiveDate || getTodayDateString(),
    requestedBy: author.name,
    capturedBy: `Debt Team (${author.name})`,
    processedBy: author.email,
    status: 'Pending',
    source: 'Debt Management Workbench',
    createdAt: nowIso,
  };

  const batch = db.batch();
  batch.set(cancelRef, cancelDoc);

  // Update debt_metadata
  const metaRef = db.collection('debt_metadata').doc(companyId);
  batch.set(
    metaRef,
    {
      cancellationRequested: true,
      cancellationRequestId: cancelId,
      debtStatus: 'Escalated to CS',
      updatedAt: nowIso,
    },
    { merge: true }
  );

  // Log note in timeline
  const noteRef = db.collection('companies').doc(companyId).collection('debt_notes').doc();
  batch.set(noteRef, {
    id: noteRef.id,
    companyId,
    note: `[Cancellation Escalated to Sarah Hart (Customer Success)]\nReason: ${cancellationReason}\nEffective Date: ${requestedEffectiveDate || 'Immediate'}\nNotes: ${cancellationNotes || 'None'}`,
    outcome: 'Escalated to CS',
    authorUid: author.uid,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: nowIso,
  });

  await batch.commit();

  await mirrorDebtNoteToCompanyAndNetSuite(db, {
    companyId,
    noteBody: `[Cancellation Escalated to Sarah Hart (Customer Success)]\nReason: ${cancellationReason}\nEffective Date: ${requestedEffectiveDate || 'Immediate'}\nNotes: ${cancellationNotes || 'None'}`,
    noteTitle: `Debt Note (Escalated to CS) - ${author.name}`,
    authorName: author.name,
    authorEmail: author.email,
    createdAt: nowIso,
  });

  // Send formal email to Sarah Hart (sarah.hart@mailplus.com.au)
  try {
    await sendCancellationNotificationEmail({
      leadId: companyId,
      companyName: compData.companyName || 'Customer ' + companyId,
      contactName: compData.contactName || '',
      contactEmail: compData.email || '',
      contactPhone: compData.phone || '',
      cancellationTheme: 'Debt Collection Escalation',
      cancellationWhy: 'Unpaid Overdue Invoices',
      cancellationReason: cancellationReason || 'Unpaid Overdue Invoices',
      cancellationNotes: cancellationNotes || 'Escalated directly from the Debt Collection workbench by ' + author.name,
      cancellationDate: requestedEffectiveDate || getTodayDateString(),
      processedBy: `Debt Management Team (${author.name})`,
    });
  } catch (emailErr) {
    console.warn('[escalateDebtCancellationRequest] Email notification warning:', emailErr);
  }

  return { success: true, cancellationId: cancelId };
}

/**
 * Toggles or sets an invoice payment alert subscription for a debt collector.
 * When the invoice status transitions to 'Paid', all tagged collectors are notified via email and in-app alert.
 */
export async function toggleInvoicePaymentWatch(
  db: Firestore,
  params: {
    companyId: string;
    invoiceId: string;
    invoiceDocumentID?: string;
    watcher: { uid: string; name: string; email: string };
    explicitWatch?: boolean;
  }
): Promise<{ isWatching: boolean; watchers: DebtPaymentWatcher[] }> {
  const { companyId, invoiceId, invoiceDocumentID, watcher, explicitWatch } = params;
  const cleanId = String(invoiceDocumentID || invoiceId).trim().replace(/^#/, '');
  const nowIso = new Date().toISOString();

  const watcherDocRef = db.collection('invoice_payment_watchers').doc(cleanId);
  const snap = await watcherDocRef.get();
  const existingData = snap.exists ? snap.data() || {} : {};
  let currentWatchers: DebtPaymentWatcher[] = Array.isArray(existingData.watchers)
    ? existingData.watchers
    : [];

  const existingIndex = currentWatchers.findIndex((w) => w.uid === watcher.uid);
  const shouldWatch = explicitWatch !== undefined ? explicitWatch : existingIndex === -1;

  if (shouldWatch) {
    if (existingIndex === -1) {
      currentWatchers.push({
        uid: watcher.uid,
        name: watcher.name,
        email: watcher.email,
        taggedAt: nowIso,
      });
    }
  } else {
    if (existingIndex !== -1) {
      currentWatchers.splice(existingIndex, 1);
    }
  }

  await watcherDocRef.set(
    {
      invoiceId,
      invoiceDocumentID: cleanId,
      companyId: companyId || existingData.companyId || '',
      watchers: currentWatchers,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  // Also mirror on company invoice document if present
  if (companyId) {
    try {
      const invDocRef = db.collection('companies').doc(companyId).collection('invoices').doc(invoiceId);
      await invDocRef.set({ paymentWatchers: currentWatchers }, { merge: true });
    } catch {}
  }

  return {
    isWatching: shouldWatch,
    watchers: currentWatchers,
  };
}

/**
 * Notifies all tagged collectors via Email and In-App notification when an invoice status changes to 'Paid'.
 * Follows MailPlus Outbound Email Design Rules (table layout, navy blue banner, logo, legal footer).
 */
export async function notifyInvoicePaymentWatchers(
  db: Firestore,
  params: {
    invoiceId: string;
    invoiceDocumentID?: string;
    companyId?: string;
    companyName?: string;
    amountPaid?: number;
    paymentDate?: string;
    paymentReference?: string;
    recordedBy?: string;
  }
): Promise<{ notifiedCount: number; notifiedWatchers: string[] }> {
  const cleanId = String(params.invoiceDocumentID || params.invoiceId).trim().replace(/^#/, '');
  const watcherDocRef = db.collection('invoice_payment_watchers').doc(cleanId);
  const snap = await watcherDocRef.get();

  let watchers: DebtPaymentWatcher[] = [];
  let companyId = params.companyId;
  let companyName = params.companyName;

  if (snap.exists) {
    const data = snap.data() || {};
    watchers = Array.isArray(data.watchers) ? data.watchers : [];
    if (!companyId && data.companyId) companyId = data.companyId;
    if (!companyName && data.companyName) companyName = data.companyName;
  }

  // Also check direct invoice document in companies subcollection if companyId is known
  if (!watchers.length && companyId) {
    try {
      const invSnap = await db.collection('companies').doc(companyId).collection('invoices').doc(params.invoiceId).get();
      if (invSnap.exists) {
        const invData = invSnap.data() || {};
        watchers = Array.isArray(invData.paymentWatchers)
          ? invData.paymentWatchers
          : Array.isArray(invData.taggedCollectors)
          ? invData.taggedCollectors
          : [];
      }
    } catch {}
  }

  if (!watchers.length) {
    return { notifiedCount: 0, notifiedWatchers: [] };
  }

  // Resolve customer company name if still missing
  if (!companyName && companyId) {
    try {
      const compSnap = await db.collection('companies').doc(companyId).get();
      if (compSnap.exists) {
        const cData = compSnap.data() || {};
        companyName = cData.companyName || cData.company || cData.name;
      }
    } catch {}
  }
  const resolvedCustomer = companyName || 'Customer';

  const amountPaidStr = params.amountPaid !== undefined && !isNaN(params.amountPaid)
    ? `$${Number(params.amountPaid).toFixed(2)}`
    : 'Full Balance';
  const effectivePaymentDate = params.paymentDate || getTodayDateString();
  const paymentRef = params.paymentReference || 'Direct Remittance';
  const nowIso = new Date().toISOString();

  const notifiedEmails: string[] = [];

  for (const watcher of watchers) {
    // 1. In-App Notification (users/{uid}/notifications)
    try {
      await db.collection('users').doc(watcher.uid).collection('notifications').add({
        title: `Payment Received: Invoice #${cleanId}`,
        message: `Great news! Invoice #${cleanId} for ${resolvedCustomer} was just marked as PAID (${amountPaidStr}).`,
        type: 'invoice_paid',
        link: '/admin/debt-management',
        invoiceId: cleanId,
        companyId: companyId || '',
        createdAt: nowIso,
        isRead: false,
      });
    } catch (notifErr) {
      console.warn(`[notifyInvoicePaymentWatchers] Failed to write in-app notification for ${watcher.email}:`, notifErr);
    }

    // 2. Email Notification (Nodemailer via sendPhysicalEmail following brand rules)
    try {
      const emailHtml = `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MailPlus Payment Alert - Invoice Paid</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 30px 10px;">
    <tr>
      <td align="center">
        <table width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 12px rgba(0,0,0,0.05);">
          <!-- Brand Header Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Notification Title Banner -->
          <tr>
            <td style="background-color: #0d7297; padding: 14px 24px; text-align: center; border-bottom: 2px solid #084c66;">
              <span style="color: #ffffff; font-size: 13px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase;">
                Payment Confirmation Alert
              </span>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 32px 30px 24px 30px; color: #2d3748; line-height: 1.6;">
              <h2 style="margin: 0 0 12px; font-size: 20px; font-weight: 800; color: #095c7b;">
                Invoice #${cleanId} has been Paid!
              </h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568;">
                Hi <strong>${watcher.name}</strong>,
              </p>
              <p style="margin: 0 0 24px; font-size: 14px; color: #4a5568;">
                You tagged this invoice for payment tracking. We're pleased to confirm that payment has now been received and recorded in MailPlus. This invoice has been cleared from your overdue call down list.
              </p>

              <!-- Payment Summary Table Card -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 26px;">
                <tr>
                  <td style="padding: 18px 20px;">
                    <table width="100%" border="0" cellspacing="0" cellpadding="6">
                      <tr>
                        <td width="35%" style="font-size: 12px; font-weight: 700; color: #718096; text-transform: uppercase;">Customer:</td>
                        <td style="font-size: 14px; font-weight: 700; color: #1a202c;">${resolvedCustomer}</td>
                      </tr>
                      <tr>
                        <td style="font-size: 12px; font-weight: 700; color: #718096; text-transform: uppercase;">Invoice Number:</td>
                        <td style="font-size: 14px; font-weight: 800; font-family: monospace; color: #095c7b;">#${cleanId}</td>
                      </tr>
                      <tr>
                        <td style="font-size: 12px; font-weight: 700; color: #718096; text-transform: uppercase;">Amount Paid:</td>
                        <td style="font-size: 15px; font-weight: 800; color: #059669;">${amountPaidStr}</td>
                      </tr>
                      <tr>
                        <td style="font-size: 12px; font-weight: 700; color: #718096; text-transform: uppercase;">Payment Date:</td>
                        <td style="font-size: 13px; font-weight: 600; color: #4a5568;">${effectivePaymentDate}</td>
                      </tr>
                      <tr>
                        <td style="font-size: 12px; font-weight: 700; color: #718096; text-transform: uppercase;">Reference:</td>
                        <td style="font-size: 13px; font-mono font-weight: 600; color: #4a5568;">${paymentRef}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Action Link -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 15px;">
                <tr>
                  <td align="center">
                    <a href="https://prospectplus.com.au/admin/debt-management" style="display: inline-block; padding: 12px 28px; background-color: #095c7b; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 6px; box-shadow: 0 2px 4px rgba(9,92,123,0.2);">
                      Open Debt Management Workbench &rarr;
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Standard Brand Legal Footer -->
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 25px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 10px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved. <br />
                Automated debt collection payment notification sent to ${watcher.email}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `.trim();

      await sendPhysicalEmail({
        to: watcher.email,
        subject: `[Payment Alert] Invoice #${cleanId} for ${resolvedCustomer} has been Paid!`,
        html: emailHtml,
        customFrom: 'MailPlus Collections <finance@mailplus.com.au>',
      });
      notifiedEmails.push(watcher.email);
    } catch (emailErr) {
      console.warn(`[notifyInvoicePaymentWatchers] Failed to send email to ${watcher.email}:`, emailErr);
    }
  }

  // 3. Log an audit note in the company collection timeline
  if (companyId) {
    try {
      const paymentNoteBody = `[Payment Received & Alert Dispatched]\nInvoice #${cleanId} marked as Paid (${amountPaidStr}). Automatic email and in-app alerts sent to tagged collectors: ${watchers.map((w) => w.name).join(', ')}.`;
      await db.collection('companies').doc(companyId).collection('debt_notes').add({
        companyId,
        note: paymentNoteBody,
        outcome: 'General Note',
        authorUid: 'system',
        authorName: 'MailPlus Payment Sentinel',
        authorEmail: 'system@mailplus.com.au',
        createdAt: nowIso,
      });
      await mirrorDebtNoteToCompanyAndNetSuite(db, {
        companyId,
        noteBody: paymentNoteBody,
        noteTitle: 'Debt Note (Payment Received) - MailPlus Payment Sentinel',
        authorName: 'MailPlus Payment Sentinel',
        authorEmail: 'system@mailplus.com.au',
        createdAt: nowIso,
      });
    } catch {}
  }

  // Delete watcher doc so alerts don't re-trigger
  try {
    await watcherDocRef.delete();
  } catch {}

  return { notifiedCount: notifiedEmails.length, notifiedWatchers: notifiedEmails };
}

/**
 * Confirms that customer contact details on file for a company have been reviewed
 * and verified as up-to-date in Debt Management.
 */
export async function confirmContactsVerified(
  db: Firestore,
  companyId: string,
  author: { uid: string; name: string; email?: string },
  note?: string
): Promise<{ contactsLastVerifiedAt: string }> {
  const nowIso = new Date().toISOString();
  const metaRef = db.collection('debt_metadata').doc(companyId);

  await metaRef.set(
    {
      companyId,
      contactsLastVerifiedAt: nowIso,
      contactsLastVerifiedBy: {
        uid: author.uid,
        name: author.name,
        email: author.email || '',
      },
      contactVerificationStatus: 'verified',
      contactNeedsUpdateReason: null,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  if (note?.trim()) {
    const verifyNoteBody = `[Contact Verification Confirmed] ${note.trim()}`;
    await db.collection('companies').doc(companyId).collection('debt_notes').add({
      companyId,
      note: verifyNoteBody,
      outcome: 'General Note',
      authorUid: author.uid,
      authorName: author.name,
      authorEmail: author.email || '',
      createdAt: nowIso,
    });
    await mirrorDebtNoteToCompanyAndNetSuite(db, {
      companyId,
      noteBody: verifyNoteBody,
      noteTitle: `Debt Note (Contacts Verified) - ${author.name}`,
      authorName: author.name,
      authorEmail: author.email || undefined,
      createdAt: nowIso,
    });
  }

  invalidateDebtAccountsCache();
  return { contactsLastVerifiedAt: nowIso };
}

/**
 * Flags a company's contacts as needing update (e.g. contact left company or wrong number)
 * and optionally marks the specific contact inactive so collectors don't re-dial them.
 */
export async function flagContactNeedsUpdate(
  db: Firestore,
  params: {
    companyId: string;
    contactId?: string;
    contactName?: string;
    reason: string;
  },
  author: { uid: string; name: string; email?: string }
): Promise<{ contactFlaggedAt: string; contacts: DebtContact[] }> {
  const { companyId, contactId, contactName, reason } = params;
  const nowIso = new Date().toISOString();
  const cleanReason = reason.trim() || 'Contact no longer at company / wrong number';

  const compRef = db.collection('companies').doc(companyId);
  const compSnap = await compRef.get();
  let updatedContacts: DebtContact[] = [];

  if (compSnap.exists) {
    const compData = compSnap.data() || {};
    const existingContacts: any[] = Array.isArray(compData.contacts) ? compData.contacts : [];
    let matched = false;

    updatedContacts = existingContacts.map((c: any) => {
      const idMatches = contactId && c.id && String(c.id) === String(contactId);
      const nameMatches =
        !idMatches &&
        contactName &&
        String(c.name || '').trim().toLowerCase() === contactName.trim().toLowerCase();

      if (idMatches || nameMatches) {
        matched = true;
        return {
          ...c,
          isInactive: true,
          inactiveReason: cleanReason,
          inactiveAt: nowIso,
          inactiveBy: author.name,
          isPrimary: false,
        };
      }
      return c;
    });

    if (matched) {
      await compRef.set(
        {
          contacts: updatedContacts,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }
  }

  await db.collection('debt_metadata').doc(companyId).set(
    {
      companyId,
      contactVerificationStatus: 'needs_update',
      contactNeedsUpdateReason: cleanReason,
      contactFlaggedAt: nowIso,
      contactFlaggedBy: {
        uid: author.uid,
        name: author.name,
      },
      updatedAt: nowIso,
    },
    { merge: true }
  );

  const targetLabel = contactName ? ` (${contactName})` : '';
  const flaggedNoteBody = `[Contact Update Required]${targetLabel} Flagged by ${author.name}: ${cleanReason}`;
  await db.collection('companies').doc(companyId).collection('debt_notes').add({
    companyId,
    note: flaggedNoteBody,
    outcome: 'Contact Left / Wrong Number',
    authorUid: author.uid,
    authorName: author.name,
    authorEmail: author.email || '',
    createdAt: nowIso,
  });
  await mirrorDebtNoteToCompanyAndNetSuite(db, {
    companyId,
    noteBody: flaggedNoteBody,
    noteTitle: `Debt Note (Contact Update Required) - ${author.name}`,
    authorName: author.name,
    authorEmail: author.email || undefined,
    createdAt: nowIso,
  });

  invalidateDebtAccountsCache();
  return { contactFlaggedAt: nowIso, contacts: updatedContacts };
}

/**
 * Adds or updates a customer contact directly from Debt Management, syncing to the
 * company's contacts array (and subcollection if present) and marking contacts verified.
 */
export async function upsertDebtContact(
  db: Firestore,
  request: UpsertDebtContactRequest,
  author: { uid: string; name: string; email?: string }
): Promise<{ contact: DebtContact; contacts: DebtContact[]; contactsLastVerifiedAt: string }> {
  const { companyId, contact } = request;
  const nowIso = new Date().toISOString();

  const firstName = (contact.firstName || '').trim();
  const lastName = (contact.lastName || '').trim();
  const fullName = (contact.name || `${firstName} ${lastName}`).trim();
  const contactId = contact.id && !contact.id.startsWith('temp-')
    ? contact.id
    : `debt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const normalizedContact: DebtContact = {
    id: contactId,
    name: fullName,
    firstName: firstName || fullName.split(' ')[0] || '',
    lastName: lastName || fullName.split(' ').slice(1).join(' ') || '',
    title: (contact.title || '').trim(),
    email: (contact.email || '').trim(),
    phone: (contact.phone || '').trim(),
    mobile: (contact.mobile || '').trim(),
    isPrimary: Boolean(contact.isPrimary),
    isAccountsPayable: Boolean(contact.isAccountsPayable),
    isInactive: false,
    verifiedAt: nowIso,
  };

  const compRef = db.collection('companies').doc(companyId);
  const compSnap = await compRef.get();
  const compData = compSnap.exists ? compSnap.data() || {} : {};
  const existingContacts: any[] = Array.isArray(compData.contacts) ? compData.contacts : [];

  let found = false;
  let updatedContacts: DebtContact[] = existingContacts.map((c: any) => {
    const isMatch = c.id && String(c.id) === String(contactId);
    if (isMatch) {
      found = true;
      return {
        ...c,
        ...normalizedContact,
        inactiveReason: undefined,
        inactiveAt: undefined,
        inactiveBy: undefined,
      };
    }
    return normalizedContact.isPrimary ? { ...c, isPrimary: false } : c;
  });

  if (!found) {
    if (normalizedContact.isPrimary) {
      updatedContacts = updatedContacts.map((c) => ({ ...c, isPrimary: false }));
    }
    updatedContacts.push(normalizedContact);
  }

  const companyUpdates: Record<string, any> = {
    contacts: updatedContacts,
    updatedAt: nowIso,
  };
  if (normalizedContact.isPrimary || updatedContacts.length === 1) {
    if (normalizedContact.phone) companyUpdates.phone = normalizedContact.phone;
    if (normalizedContact.email) companyUpdates.email = normalizedContact.email;
    companyUpdates.contactName = normalizedContact.name;
  }

  await compRef.set(companyUpdates, { merge: true });

  // Best-effort sync to subcollection for parity with /leads/[id]
  try {
    await compRef.collection('contacts').doc(contactId).set(
      {
        ...normalizedContact,
        updatedAt: nowIso,
      },
      { merge: true }
    );
  } catch {}

  await db.collection('debt_metadata').doc(companyId).set(
    {
      companyId,
      contactsLastVerifiedAt: nowIso,
      contactsLastVerifiedBy: {
        uid: author.uid,
        name: author.name,
        email: author.email || '',
      },
      contactVerificationStatus: 'verified',
      contactNeedsUpdateReason: null,
      updatedAt: nowIso,
    },
    { merge: true }
  );

  const upsertNoteBody = `[Contact ${found ? 'Updated' : 'Added'}] ${normalizedContact.name}${normalizedContact.title ? ` (${normalizedContact.title})` : ''} — ${normalizedContact.phone || normalizedContact.mobile || normalizedContact.email || 'Details saved'}`;
  await compRef.collection('debt_notes').add({
    companyId,
    note: upsertNoteBody,
    outcome: 'General Note',
    authorUid: author.uid,
    authorName: author.name,
    authorEmail: author.email || '',
    createdAt: nowIso,
  });
  await mirrorDebtNoteToCompanyAndNetSuite(db, {
    companyId,
    noteBody: upsertNoteBody,
    noteTitle: `Debt Note (Contact ${found ? 'Updated' : 'Added'}) - ${author.name}`,
    authorName: author.name,
    authorEmail: author.email || undefined,
    createdAt: nowIso,
  });

  invalidateDebtAccountsCache();
  return {
    contact: normalizedContact,
    contacts: updatedContacts,
    contactsLastVerifiedAt: nowIso,
  };
}

/**
 * Sends periodic (weekly cooldown) in-app notifications to Debt Management collectors
 * who have assigned overdue accounts needing contact review or replacement.
 */
export async function dispatchPeriodicDebtContactReminders(
  db: Firestore,
  now: Date = new Date()
): Promise<{
  collectorsNotified: number;
  collectorsSkippedCooldown: number;
  totalAccountsFlagged: number;
}> {
  const accounts = await loadOverdueDebtAccounts(db, undefined, { forceRefresh: true });
  const byCollector = new Map<string, { name: string; needsUpdate: number; dueReview: number }>();

  for (const acc of accounts) {
    const uid = acc.assignedTo?.uid;
    if (!uid) continue;
    const evaluation = evaluateContactVerification(acc, now);
    if (!evaluation.isReminderDue) continue;

    const existing = byCollector.get(uid) || {
      name: acc.assignedTo?.name || 'Collector',
      needsUpdate: 0,
      dueReview: 0,
    };
    if (evaluation.state === 'needs_update') {
      existing.needsUpdate += 1;
    } else {
      existing.dueReview += 1;
    }
    byCollector.set(uid, existing);
  }

  let collectorsNotified = 0;
  let collectorsSkippedCooldown = 0;
  let totalAccountsFlagged = 0;
  const nowIso = now.toISOString();
  const sevenDaysMs = 7 * 86_400_000;

  for (const [uid, stats] of byCollector.entries()) {
    const totalForCollector = stats.needsUpdate + stats.dueReview;
    totalAccountsFlagged += totalForCollector;

    const stateRef = db.collection('debt_contact_reminder_state').doc(uid);
    const stateSnap = await stateRef.get().catch(() => null);
    const lastSentIso = stateSnap?.exists ? stateSnap.data()?.lastReminderSentAt : null;

    if (lastSentIso) {
      const lastSentMs = Date.parse(lastSentIso);
      if (!Number.isNaN(lastSentMs) && now.getTime() - lastSentMs < sevenDaysMs) {
        collectorsSkippedCooldown += 1;
        continue;
      }
    }

    const parts: string[] = [];
    if (stats.needsUpdate > 0) {
      parts.push(`${stats.needsUpdate} flagged as outdated/wrong contact`);
    }
    if (stats.dueReview > 0) {
      parts.push(`${stats.dueReview} due for 30-day contact check`);
    }

    await db.collection('users').doc(uid).collection('notifications').add({
      title: `Contact Review Reminder (${totalForCollector} Account${totalForCollector === 1 ? '' : 's'})`,
      message: `You have ${parts.join(' and ')}. Review and confirm customer contact details during your calls.`,
      type: 'debt_contact_verification_reminder',
      link: '/admin/debt-management?tab=contact_review',
      createdAt: nowIso,
      isRead: false,
    });

    await stateRef.set(
      {
        uid,
        lastReminderSentAt: nowIso,
        needsUpdateCount: stats.needsUpdate,
        dueReviewCount: stats.dueReview,
      },
      { merge: true }
    );
    collectorsNotified += 1;
  }

  return {
    collectorsNotified,
    collectorsSkippedCooldown,
    totalAccountsFlagged,
  };
}

const MAAP_PAYMENTS_COLLECTION = 'debt_management_config';
const MAAP_PAYMENTS_DOC_ID = 'maap_payments';

export async function getMaapPaymentsData(db: Firestore): Promise<{
  metadata: DebtMaapUploadMetadata | null;
  records: DebtMaapPaymentRecord[];
}> {
  const snap = await db.collection(MAAP_PAYMENTS_COLLECTION).doc(MAAP_PAYMENTS_DOC_ID).get();
  if (!snap.exists) {
    return { metadata: null, records: [] };
  }
  const data = snap.data() || {};
  const records: DebtMaapPaymentRecord[] = Array.isArray(data.records) ? data.records : [];
  const metadata: DebtMaapUploadMetadata | null = data.metadata || null;
  return { metadata, records };
}

export async function saveMaapPaymentsData(
  db: Firestore,
  params: {
    fileName: string;
    records: DebtMaapPaymentRecord[];
    uploadedByUid?: string;
    uploadedByName?: string;
    uploadedByEmail?: string;
  }
): Promise<DebtMaapUploadMetadata> {
  const totalAmount = Number(
    params.records.reduce((sum, r) => sum + (Number(r.amount) || 0), 0).toFixed(2)
  );
  const metadata: DebtMaapUploadMetadata = {
    fileName: params.fileName,
    uploadedAt: new Date().toISOString(),
    uploadedByUid: params.uploadedByUid,
    uploadedByName: params.uploadedByName,
    uploadedByEmail: params.uploadedByEmail,
    recordCount: params.records.length,
    totalAmount,
  };

  await db
    .collection(MAAP_PAYMENTS_COLLECTION)
    .doc(MAAP_PAYMENTS_DOC_ID)
    .set({
      metadata,
      records: params.records,
      updatedAt: metadata.uploadedAt,
    });

  invalidateDebtAccountsCache();
  return metadata;
}

export function buildWithinTermsDebtInvoices(
  rawInvoices: any[],
  opts: { companyId: string; companyName: string; comp: Record<string, any>; today: string }
): DebtInvoice[] {
  const mapped: DebtInvoice[] = rawInvoices.map((inv) => {
    const unpaidEval = evaluateInvoiceUnpaid(inv);
    const normDue = resolveInvoiceDueDate(inv) || '';
    const days = normDue ? calculateDaysOverdue(normDue, opts.today) : 0;
    const watchersRaw: any[] = Array.isArray(inv.paymentWatchers) ? inv.paymentWatchers : [];
    const paymentWatchers: DebtPaymentWatcher[] = watchersRaw
      .filter((w) => w && w.uid)
      .map((w) => ({
        uid: String(w.uid),
        name: String(w.name || 'Staff'),
        email: String(w.email || ''),
        taggedAt: String(w.taggedAt || ''),
      }));

    return {
      id: inv.id,
      invoiceDocumentID: inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id,
      invoiceDate: normalizeDateString(inv.invoiceDate || inv.date || inv.periodEndDate) || '',
      dueDate: normDue,
      daysOverdue: days,
      invoiceTotal: Number(unpaidEval.balance.toFixed(2)),
      subtotalExGst: inv.subtotalExGst ? Number(inv.subtotalExGst) : undefined,
      gstTotal: inv.gstTotal ? Number(inv.gstTotal) : undefined,
      status: inv.status || 'Unpaid',
      invoiceStatus: inv.invoiceStatus || 'Open',
      companyId: opts.companyId,
      companyName: opts.companyName,
      franchiseeId: inv.franchiseeId || opts.comp.franchiseeId || opts.comp.franchisee_id,
      franchiseeName:
        inv.franchiseeName || opts.comp.franchiseeName || opts.comp.franchisee || opts.comp.assignedFranchisee,
      includeFuelSurcharge: inv.includeFuelSurcharge,
      fuelSurchargePercent: inv.fuelSurchargePercent,
      fuelSurchargeAmount: inv.fuelSurchargeAmount,
      includeAdminFee: inv.includeAdminFee,
      adminFeeRows: inv.adminFeeRows,
      paymentWatchers,
      isWithinTerms: true,
    };
  });

  mapped.sort((a, b) => {
    const dateA = a.dueDate || a.invoiceDate || '';
    const dateB = b.dueDate || b.invoiceDate || '';
    return dateA.localeCompare(dateB);
  });

  return mapped;
}

export async function clearMaapPaymentsData(db: Firestore): Promise<void> {
  await db.collection(MAAP_PAYMENTS_COLLECTION).doc(MAAP_PAYMENTS_DOC_ID).delete();
  invalidateDebtAccountsCache();
}

/**
 * Normalizes and deduplicates customer payment records from `customer_payments`
 * and embedded `invoice.payments` arrays, sorted newest first.
 */
export function normalizeAndMergePaymentRecords(
  standalonePayments: Array<Record<string, any>>,
  invoiceDocs: Array<Record<string, any>>
): DebtPaymentRecord[] {
  const map = new Map<string, DebtPaymentRecord>();

  const addPayment = (raw: Record<string, any>, fallbackInvoiceNum?: string, fallbackInvoiceDocId?: string, fallbackId?: string) => {
    if (!raw || typeof raw !== 'object') return;
    const paymentInternalId = String(raw.paymentInternalId || raw.internalId || '').trim();
    const paymentNumber = String(raw.paymentNumber || raw.documentNumber || raw.paymentReference || '').trim();
    const id = String(raw.id || raw.paymentId || fallbackId || paymentInternalId || paymentNumber || '').trim();
    const invoiceDocumentNumber = String(
      raw.invoiceDocumentNumber || raw.invoiceNumber || raw.invoiceDocumentID || fallbackInvoiceNum || ''
    ).trim();
    const invoiceDocId = String(raw.invoiceDocId || fallbackInvoiceDocId || '').trim();

    const baseKey = (paymentInternalId || paymentNumber || id).toLowerCase();
    if (!baseKey) return;
    const invKey = invoiceDocumentNumber.replace(/^#/, '').toLowerCase();
    const dedupeKey = invKey ? `${baseKey}::${invKey}` : baseKey;

    const existing = map.get(dedupeKey);
    const amountPaid = Number(raw.amountPaid ?? raw.amount ?? existing?.amountPaid ?? 0);
    const paymentDate = String(raw.paymentDate || raw.tranDate || raw.date || existing?.paymentDate || '').trim();
    const paymentMethod = String(raw.paymentMethod || raw.method || existing?.paymentMethod || '').trim();
    const status = String(raw.status || existing?.status || '').trim();
    const source = String(raw.source || existing?.source || '').trim();

    map.set(dedupeKey, {
      id: existing?.id || id || dedupeKey,
      paymentNumber: paymentNumber || existing?.paymentNumber || paymentInternalId || id,
      ...(paymentInternalId || existing?.paymentInternalId
        ? { paymentInternalId: paymentInternalId || existing?.paymentInternalId }
        : {}),
      paymentDate,
      ...(paymentMethod ? { paymentMethod } : {}),
      amountPaid: Number.isFinite(amountPaid) ? Number(amountPaid.toFixed(2)) : 0,
      ...(invoiceDocumentNumber ? { invoiceDocumentNumber } : {}),
      ...(invoiceDocId ? { invoiceDocId } : {}),
      ...(status ? { status } : {}),
      ...(source ? { source } : {}),
    });
  };

  for (const doc of standalonePayments) {
    addPayment(doc, undefined, undefined, doc.id);
  }

  for (const inv of invoiceDocs) {
    if (!inv || inv.isDeleted === true) continue;
    const invNum = String(inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id || '').trim();
    if (Array.isArray(inv.payments)) {
      for (let i = 0; i < inv.payments.length; i++) {
        addPayment(inv.payments[i], invNum, inv.id, `${inv.id}-pay-${i}`);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = String(b.paymentDate || '').localeCompare(String(a.paymentDate || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.paymentNumber || '').localeCompare(String(a.paymentNumber || ''));
  });
}

/**
 * Normalizes and deduplicates customer credit memo records from `customer_credit_memos`,
 * legacy `creditMemos`, and embedded `invoice.creditMemos` arrays, sorted newest first.
 */
export function normalizeAndMergeCreditMemoRecords(
  canonicalCms: Array<Record<string, any>>,
  legacyCms: Array<Record<string, any>>,
  invoiceDocs: Array<Record<string, any>>
): DebtCreditMemoRecord[] {
  const map = new Map<string, DebtCreditMemoRecord>();

  const addCreditMemo = (raw: Record<string, any>, fallbackInvoiceNum?: string, fallbackInvoiceDocId?: string, fallbackId?: string) => {
    if (!raw || typeof raw !== 'object') return;
    const creditMemoInternalId = String(raw.creditMemoInternalId || raw.internalId || '').trim();
    const creditMemoNumber = String(raw.creditMemoNumber || raw.documentNumber || '').trim();
    const id = String(raw.id || raw.creditMemoId || fallbackId || creditMemoInternalId || creditMemoNumber || '').trim();
    const invoiceDocumentNumber = String(
      raw.invoiceDocumentNumber || raw.invoiceDocumentId || raw.invoiceId || fallbackInvoiceNum || ''
    ).trim();
    const linkedInvoiceId = String(raw.linkedInvoiceId || raw.invoiceDocId || fallbackInvoiceDocId || '').trim();

    const baseKey = (creditMemoInternalId || creditMemoNumber || id).toLowerCase();
    if (!baseKey) return;
    const invKey = invoiceDocumentNumber.replace(/^#/, '').toLowerCase();
    const dedupeKey = invKey ? `${baseKey}::${invKey}` : baseKey;

    const existing = map.get(dedupeKey);
    const amountIncGst = Number(raw.amountIncGst ?? raw.totalIncGst ?? raw.amount ?? existing?.amountIncGst ?? 0);
    const amountExGst = raw.amountExGst !== undefined ? Number(raw.amountExGst) : existing?.amountExGst;
    const gstAmount = raw.gstAmount !== undefined ? Number(raw.gstAmount) : existing?.gstAmount;
    const creditDate = String(raw.creditDate || raw.tranDate || raw.date || existing?.creditDate || '').trim();
    const memo = String(raw.memo || raw.reason || existing?.memo || '').trim();
    const creditType = String(raw.creditType || existing?.creditType || '').trim();
    const source = String(raw.source || existing?.source || '').trim();

    map.set(dedupeKey, {
      id: existing?.id || id || dedupeKey,
      creditMemoNumber: creditMemoNumber || existing?.creditMemoNumber || creditMemoInternalId || id,
      ...(creditMemoInternalId || existing?.creditMemoInternalId
        ? { creditMemoInternalId: creditMemoInternalId || existing?.creditMemoInternalId }
        : {}),
      creditDate,
      ...(memo ? { memo } : {}),
      ...(creditType ? { creditType } : {}),
      ...(amountExGst !== undefined && Number.isFinite(amountExGst) ? { amountExGst: Number(amountExGst.toFixed(2)) } : {}),
      ...(gstAmount !== undefined && Number.isFinite(gstAmount) ? { gstAmount: Number(gstAmount.toFixed(2)) } : {}),
      amountIncGst: Number.isFinite(amountIncGst) ? Number(amountIncGst.toFixed(2)) : 0,
      ...(invoiceDocumentNumber ? { invoiceDocumentNumber } : {}),
      ...(linkedInvoiceId ? { linkedInvoiceId } : {}),
      ...(source ? { source } : {}),
    });
  };

  for (const doc of canonicalCms) {
    addCreditMemo(doc, undefined, undefined, doc.id);
  }
  for (const doc of legacyCms) {
    addCreditMemo(doc, undefined, undefined, doc.id);
  }
  for (const inv of invoiceDocs) {
    if (!inv || inv.isDeleted === true) continue;
    const invNum = String(inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id || '').trim();
    if (Array.isArray(inv.creditMemos)) {
      for (let i = 0; i < inv.creditMemos.length; i++) {
        addCreditMemo(inv.creditMemos[i], invNum, inv.id, `${inv.id}-cm-${i}`);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const dateCmp = String(b.creditDate || '').localeCompare(String(a.creditDate || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.creditMemoNumber || '').localeCompare(String(a.creditMemoNumber || ''));
  });
}
