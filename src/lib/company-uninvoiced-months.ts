import type { RawCompletionDoc, ReconciliationCustomerItem } from '@/lib/invoicing-completion-utils';

export type UninvoicedReasonCategory =
  | 'No Services'
  | 'Accounts Assistance'
  | 'Sales Follow-Up'
  | 'Cancellation Requested';

export interface CompanyUninvoicedMonthReason {
  billingMonth: string;
  billingMonthLabel: string;
  reasonCategory: UninvoicedReasonCategory;
  reasonDetail: string;
  notes: string;
  franchiseeName: string;
  submittedByName: string;
  completedAt: string | null;
  cancellationTheme?: string | null;
  cancellationDate?: string | null;
  otherInvoiceTypes: string[];
}

function formatBillingMonthLabel(billingMonth: string, explicitLabel?: string | null): string {
  const trimmed = String(explicitLabel || '').trim();
  if (trimmed) return trimmed;
  const match = /^(\d{4})-(\d{2})$/.exec(billingMonth.trim());
  if (!match) return billingMonth;
  const yr = Number(match[1]);
  const mo = Number(match[2]);
  if (!yr || mo < 1 || mo > 12) return billingMonth;
  return new Date(yr, mo - 1, 1).toLocaleString('en-AU', {
    month: 'long',
    year: 'numeric',
  });
}

function itemMatchesCompany(
  item: ReconciliationCustomerItem | Record<string, any>,
  candidateIds: Set<string>
): boolean {
  const ids = [
    item?.companyId,
    item?.entityId,
    item?.prospectPlusId,
    item?.netsuiteId,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  return ids.some((id) => candidateIds.has(id));
}

function buildReasonFromItem(
  item: ReconciliationCustomerItem,
  category: UninvoicedReasonCategory,
  doc: RawCompletionDoc,
  billingMonth: string,
  billingMonthLabel: string,
  otherInvoiceTypes: string[]
): CompanyUninvoicedMonthReason {
  let reasonDetail = '';
  if (category === 'No Services') {
    reasonDetail = 'No services rendered for this billing month';
  } else if (category === 'Accounts Assistance') {
    reasonDetail =
      String(item.issueReason || '').trim() ||
      (item.isMissingCustomer
        ? 'Customer not listed in Invoicing Portal'
        : 'Unable to raise invoice due to a system or billing issue');
  } else if (category === 'Sales Follow-Up') {
    reasonDetail =
      String(item.issueReason || '').trim() ||
      'Service has not yet started — flagged for Sales follow-up';
  } else if (category === 'Cancellation Requested') {
    reasonDetail =
      String(item.cancellationReason || '').trim() ||
      'Marked for cancellation during monthly invoicing';
  }

  const rawNotes = String(item.notes || '').trim();
  const normalizedDefaultNoSvc = `No services rendered for ${billingMonthLabel}`.toLowerCase();
  const notes =
    rawNotes &&
    rawNotes.toLowerCase() !== reasonDetail.toLowerCase() &&
    !(category === 'No Services' && rawNotes.toLowerCase() === normalizedDefaultNoSvc)
      ? rawNotes
      : '';

  return {
    billingMonth,
    billingMonthLabel,
    reasonCategory: category,
    reasonDetail,
    notes,
    franchiseeName: String(doc.franchiseeName || '').trim(),
    submittedByName: String(doc.submittedByName || '').trim(),
    completedAt: doc.completedAt ? String(doc.completedAt) : null,
    cancellationTheme: item.cancellationTheme ? String(item.cancellationTheme).trim() : null,
    cancellationDate: item.cancellationDate ? String(item.cancellationDate).trim() : null,
    otherInvoiceTypes,
  };
}

function extractInvoiceYearMonth(inv: Record<string, any>): string | null {
  const explicit = String(inv?.billingMonth || '').trim();
  if (/^\d{4}-\d{2}$/.test(explicit)) return explicit;

  const rawDate = String(inv?.invoiceDate || '').trim();
  if (!rawDate) return null;

  // DD/MM/YYYY
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(rawDate);
  if (dmy) {
    const mo = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mo}`;
  }

  // YYYY-MM-DD
  const ymd = /^(\d{4})-(\d{2})/.exec(rawDate);
  if (ymd) {
    return `${ymd[1]}-${ymd[2]}`;
  }

  return null;
}

function isVoidedInvoice(inv: Record<string, any>): boolean {
  const status = String(inv?.invoiceStatus || inv?.status || '').trim().toLowerCase();
  return status === 'void' || status === 'voided' || status === 'cancelled' || status === 'deleted';
}

export function extractCompanyUninvoicedMonths(params: {
  candidateIds: Set<string>;
  completionDocs: RawCompletionDoc[];
  companyInvoices?: Array<Record<string, any>>;
}): CompanyUninvoicedMonthReason[] {
  const { candidateIds, completionDocs, companyInvoices = [] } = params;
  if (candidateIds.size === 0 || completionDocs.length === 0) return [];

  // Map billingMonth -> set of non-voided invoice types that exist for this company
  const invoiceTypesByMonth = new Map<string, Set<string>>();
  for (const inv of companyInvoices) {
    if (isVoidedInvoice(inv)) continue;
    const ym = extractInvoiceYearMonth(inv);
    if (!ym) continue;
    const invType = String(inv?.invoiceType || inv?.type || inv?.invoice_type || 'Invoice').trim();
    if (!invoiceTypesByMonth.has(ym)) {
      invoiceTypesByMonth.set(ym, new Set());
    }
    invoiceTypesByMonth.get(ym)!.add(invType);
  }

  const byMonth = new Map<string, CompanyUninvoicedMonthReason>();

  for (const doc of completionDocs) {
    const billingMonth = String(doc.billingMonth || '').trim();
    if (!/^\d{4}-\d{2}$/.test(billingMonth)) continue;
    if (byMonth.has(billingMonth)) continue;

    const billingMonthLabel = formatBillingMonthLabel(billingMonth, doc.billingMonthLabel);
    const otherInvoiceTypes = Array.from(invoiceTypesByMonth.get(billingMonth) || []);

    const categoryLists: Array<{
      items: ReconciliationCustomerItem[] | undefined;
      category: UninvoicedReasonCategory;
    }> = [
      { items: doc.noServicesCustomers, category: 'No Services' },
      { items: doc.accountsAssistanceCustomers, category: 'Accounts Assistance' },
      { items: doc.salesFollowupCustomers, category: 'Sales Follow-Up' },
      { items: doc.cancelledCustomers, category: 'Cancellation Requested' },
    ];

    let matched: CompanyUninvoicedMonthReason | null = null;
    for (const { items, category } of categoryLists) {
      if (!Array.isArray(items)) continue;
      const found = items.find((item) => itemMatchesCompany(item, candidateIds));
      if (found) {
        matched = buildReasonFromItem(
          found,
          category,
          doc,
          billingMonth,
          billingMonthLabel,
          otherInvoiceTypes
        );
        break;
      }
    }

    // Fallback to raw reconciliations array if not found in the typed arrays
    if (!matched && Array.isArray(doc.reconciliations)) {
      const found = doc.reconciliations.find((item) => itemMatchesCompany(item, candidateIds));
      if (found) {
        const category: UninvoicedReasonCategory =
          found.action === 'accounts_assistance'
            ? 'Accounts Assistance'
            : found.action === 'sales_followup'
              ? 'Sales Follow-Up'
              : found.action === 'cancel'
                ? 'Cancellation Requested'
                : 'No Services';
        matched = buildReasonFromItem(
          found,
          category,
          doc,
          billingMonth,
          billingMonthLabel,
          otherInvoiceTypes
        );
      }
    }

    if (matched) {
      byMonth.set(billingMonth, matched);
    }
  }

  return Array.from(byMonth.values()).sort((a, b) =>
    b.billingMonth.localeCompare(a.billingMonth)
  );
}
