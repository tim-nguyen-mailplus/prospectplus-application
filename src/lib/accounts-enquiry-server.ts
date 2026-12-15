import { randomUUID } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import { sendCompanyCustomerUpdateToNetSuite, sendContactToNetSuite } from '@/services/netsuite';
import { syncRecordNoteToNetSuite } from '@/lib/netsuite-note-sync';
import { recordCustomerFuelSurchargeChange } from '@/lib/fuel-surcharge-history-server';
import { batchResolveVerifiedMultiCustomerInfo, resolveVerifiedMultiCustomerInfo } from '@/lib/multi-customer-server';
import { getFranchiseeInfoForLead } from '@/lib/cancellation-franchisee-email';
import { evaluateInvoiceUnpaid } from '@/lib/debt-management-server';
import { getInvoiceLineItems } from '@/lib/utils';
import type { SearchableInvoiceItem } from '@/app/api/invoices/search/route';
import type { InvoiceCreditMemoSummary } from '@/lib/accounting-types';
import {
  AccountsEnquiry,
  AccountsEnquiryCallLog,
  AccountsEnquiryChannel,
  AccountsEnquiryEmailLog,
  AccountsEnquiryProofAttachment,
  AccountsEnquiryStatus,
  AccountsEnquiryTimelineEntry,
  AccountsEnquiryType,
  AccountsEnquiryTypeConfig,
  AccountsEnquiryTypeDefaultTrack,
  AmTrackState,
  CsTrackState,
  FinanceFranchiseeTrackState,
  FranchiseeChaseLog,
  QueriedInvoiceLineItem,
  SarahFollowUpAttempt,
  SarahFollowUpOutcome,
  StraightToSarahReason,
} from './accounts-enquiry-types';
import {
  calculateWeeklyEnquiryMetrics,
  calculateWorkingDaysBetween,
  compileEnquiryEmailContent,
  DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
  DEFAULT_ENQUIRY_TYPE_CONFIGS,
  DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
  deriveAveInvValueExFuelGst,
  deriveSurchargeBilledEst,
  ENQUIRY_TYPE_LABELS,
  evaluateParallelTracks,
  evaluateStraightToSarah,
  FINAL_CLOSED_STATUSES,
  getEnquiryTypeLabel,
  getEnquiryTypes,
  getStatusMetadata,
  isEligibleForThreeDayReminder,
  isOpenEnquiry,
} from './accounts-enquiry-helper';
import {
  buildCustomEnquiryEmailHtml,
  buildFranchiseeChaseEmailHtml,
  buildItTeamRateUpdateEmailHtml,
  buildOffer228EmailHtml,
  buildOfferAcceptedConfirmationEmailHtml,
  buildStaffRateUpdatedEmailHtml,
  buildStandardExplanationEmailHtml,
  getDefaultEmailSubject,
} from './accounts-enquiry-email';

const COLLECTION = 'accounts_enquiries';
const UNPROCESSED_CS_REQUEST_STATUSES = new Set([
  'Pending',
  'In Progress',
  'Escalated to AM',
  'Save Stage',
]);

function isCsRequestStillPending(status: unknown): boolean {
  if (typeof status !== 'string' || !status.trim()) return true;
  return UNPROCESSED_CS_REQUEST_STATUSES.has(status.trim());
}

async function isLinkedCsRequestPending(csRequestDocId?: string): Promise<boolean> {
  if (!csRequestDocId) return false;
  try {
    const snap = await adminDb.collection('cs_requests').doc(csRequestDocId).get();
    if (!snap.exists) return false;
    return isCsRequestStillPending(snap.data()?.status);
  } catch {
    return false;
  }
}
const TYPES_COLLECTION = 'accounts_enquiry_types';
const ACCOUNTS_STAFF_EMAIL = 'accounts@mailplus.com.au';
const IT_TEAM_EMAIL = 'mailplusit@mailplus.com.au';
const SARAH_EMAIL = 'sarah.hart@mailplus.com.au';
const ALEX_EMAIL = 'alexandra.bathman@mailplus.com.au';

function resolveSenderFromEmail(fromEmail?: string, actor?: string): string {
  const candidates = [fromEmail, actor];
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    const angleMatch = trimmed.match(/<([^>]+)>/);
    const emailPart = (angleMatch ? angleMatch[1] : trimmed).trim().toLowerCase();
    if (emailPart.endsWith('@mailplus.com.au') && emailPart.includes('@')) {
      return trimmed;
    }
  }
  return ACCOUNTS_STAFF_EMAIL;
}

interface CustomerResolutionEmailOptions {
  template?: string;
  marketingTemplateId?: string;
  to?: string;
  cc?: string;
  subject?: string;
  customMessage?: string;
  attachments?: Array<{ name: string; url: string }>;
}

async function sendEnquiryCustomerResolutionEmail(params: {
  enquiry: AccountsEnquiry;
  to: string;
  actor: string;
  fromEmail?: string;
  rateForEmail: number;
  nowIso: string;
  defaultTemplate?: string;
  defaultSubject?: string;
  options?: CustomerResolutionEmailOptions;
}): Promise<AccountsEnquiryEmailLog> {
  const { enquiry, to, actor, fromEmail, rateForEmail, nowIso, options } = params;
  const customerTemplate =
    options?.template || params.defaultTemplate || 'offer_accepted_confirmation';
  const isCustom = customerTemplate === 'custom' && !options?.marketingTemplateId;
  const isBuiltinCustomerTpl =
    BUILTIN_ENQUIRY_TEMPLATES.has(customerTemplate) && !options?.marketingTemplateId;
  const customerMarketingTplId =
    options?.marketingTemplateId ||
    (!isBuiltinCustomerTpl && !isCustom ? customerTemplate : undefined);

  const emailParams = {
    companyName: enquiry.companyName,
    contactName: enquiry.contactName,
    currentRate: enquiry.currentFuelSurchargeRate,
    offeredRate: rateForEmail,
    invoiceNumber: enquiry.invoiceNumber,
    customMessage: options?.customMessage?.trim(),
    senderName: actor,
  };

  let html = '';
  let compiledTplName = '';
  let compiledTplSubject = '';

  if (customerMarketingTplId) {
    const compiled = await compileMarketingTemplateForEnquiry(
      customerMarketingTplId,
      {
        ...emailParams,
        contactEmail: enquiry.contactEmail,
        franchisee: enquiry.franchisee,
        accountManagerName: enquiry.accountManager,
        accountManagerEmail: enquiry.accountManagerEmail,
        leadId: enquiry.leadId,
      }
    );
    html = compiled.html;
    compiledTplName = compiled.name;
    compiledTplSubject = compiled.subject;
  } else if (isCustom) {
    html = buildCustomEnquiryEmailHtml({
      bodyText: options?.customMessage?.trim() || '',
      senderName: actor,
    });
  } else if (customerTemplate === 'standard_explanation') {
    html = buildStandardExplanationEmailHtml(emailParams);
  } else if (customerTemplate === 'offer_22_8') {
    html = buildOffer228EmailHtml(emailParams);
  } else {
    html = buildOfferAcceptedConfirmationEmailHtml(emailParams);
  }

  const rawCustomSubject = options?.subject?.trim();
  const compiledCustomSubject = rawCustomSubject
    ? compileEnquiryEmailContent({
        subject: rawCustomSubject,
        companyName: enquiry.companyName,
        contactName: enquiry.contactName,
        contactEmail: enquiry.contactEmail,
        franchisee: enquiry.franchisee,
        currentRate: enquiry.currentFuelSurchargeRate,
        offeredRate: rateForEmail,
        invoiceNumber: enquiry.invoiceNumber,
        customMessage: options?.customMessage?.trim(),
        senderName: actor,
        accountManagerName: enquiry.accountManager,
        accountManagerEmail: enquiry.accountManagerEmail,
        leadId: enquiry.leadId,
      }).subject
    : '';

  const subject =
    compiledCustomSubject ||
    compiledTplSubject ||
    params.defaultSubject ||
    getDefaultEmailSubject(
      (isBuiltinCustomerTpl ? customerTemplate : 'offer_accepted_confirmation') as
        | 'standard_explanation'
        | 'offer_22_8'
        | 'offer_accepted_confirmation',
      enquiry.companyName,
      rateForEmail
    );

  const sendRes = await sendPhysicalEmail({
    to,
    cc: options?.cc?.trim() || undefined,
    subject,
    html,
    leadId: enquiry.leadId,
    customFrom: resolveSenderFromEmail(fromEmail, actor),
    attachments: options?.attachments,
    campaignId: 'fuel_surcharge_templates',
    campaignName: 'Fuel Surcharge Templates',
    trackingCategory: 'accounts_enquiry',
  });

  if (!sendRes.success) {
    throw new Error(sendRes.error || 'Failed to send customer email');
  }

  return {
    id: `${Date.now()}-confirm`,
    template: customerTemplate,
    ...(customerMarketingTplId ? { marketingTemplateId: customerMarketingTplId } : {}),
    templateLabel:
      compiledTplName ||
      (isCustom
        ? 'Custom Email'
        : customerTemplate === 'standard_explanation'
          ? 'Standard Explanation'
          : customerTemplate === 'offer_22_8'
            ? `Reduced Rate Offer (${rateForEmail}%)`
            : 'Offer Accepted Confirmation'),
    campaignName: 'Fuel Surcharge Templates',
    to,
    subject,
    sentAt: nowIso,
    sentBy: actor,
  };
}

function createTimelineEntry(
  action: string,
  actor: string,
  details?: string
): AccountsEnquiryTimelineEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    action,
    actor,
    ...(details ? { details } : {}),
  };
}

function parseMonthlySpend(data: Record<string, any> | undefined): number {
  if (!data) return 0;
  const candidates = [
    data.monthlySpend,
    data.mrr,
    data.totalMonthlySpend,
    data.estimatedMonthlySpend,
    data.lastInvoiceTotal,
  ];
  for (const val of candidates) {
    const num = Number(val);
    if (!Number.isNaN(num) && num > 0) return num;
  }
  return 0;
}

function isServiceInvoiceDoc(inv: Record<string, any>): boolean {
  const rawType = String(inv.invoiceType || inv.type || inv.invoice_type || '')
    .trim()
    .toLowerCase();
  if (!rawType) return true;
  if (
    rawType.includes('mp product') ||
    rawType.includes('mp shop') ||
    rawType.includes('product') ||
    rawType.includes('consumable') ||
    rawType.includes('shop')
  ) {
    return false;
  }
  return (
    rawType.includes('service') ||
    rawType === 'monthly' ||
    rawType === 'recurring'
  );
}

function parseInvoiceDateMs(inv: Record<string, any>): number {
  const raw = inv.tranDate ?? inv.invoiceDate ?? inv.date ?? inv.createdAt;
  if (!raw) return NaN;
  if (typeof raw === 'string') return Date.parse(raw);
  if (typeof raw?.toDate === 'function') return raw.toDate().getTime();
  return NaN;
}

/**
 * Calculates average monthly spend from the last 3 months of customer invoices.
 * For Fuel Surcharge enquiries, only Service invoices are included.
 */
function computeThreeMonthMonthlySpendFromInvoiceDocs(
  invoiceDocs: Array<Record<string, any>>,
  options: { isFuelSurcharge: boolean; referenceDateIso?: string }
): number {
  if (!invoiceDocs || invoiceDocs.length === 0) return 0;

  const refDate = options.referenceDateIso ? new Date(options.referenceDateIso) : new Date();
  const refMs = Number.isNaN(refDate.getTime()) ? Date.now() : refDate.getTime();
  const cutoff = new Date(refMs);
  cutoff.setMonth(cutoff.getMonth() - 3);
  const cutoffMs = cutoff.getTime();

  let total = 0;
  const billingMonths = new Set<string>();

  for (const inv of invoiceDocs) {
    const statusStr = String(inv.status || inv.invoiceStatus || '').toLowerCase();
    if (
      statusStr.includes('void') ||
      statusStr.includes('cancel') ||
      statusStr.includes('deleted')
    ) {
      continue;
    }
    if (options.isFuelSurcharge && !isServiceInvoiceDoc(inv)) {
      continue;
    }

    const amount = Number(inv.total ?? inv.invoiceTotal ?? inv.amount ?? 0);
    if (Number.isNaN(amount) || amount <= 0) continue;

    const invMs = parseInvoiceDateMs(inv);
    if (Number.isNaN(invMs) || invMs < cutoffMs || invMs > refMs) continue;

    const d = new Date(invMs);
    const monthKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    billingMonths.add(monthKey);
    total += amount;
  }

  if (total <= 0 || billingMonths.size === 0) return 0;
  return Number((total / billingMonths.size).toFixed(2));
}

async function fetchThreeMonthMonthlySpend(input: {
  targetCollection?: string;
  leadId?: string;
  isFuelSurcharge: boolean;
  referenceDateIso?: string;
}): Promise<number> {
  if (!input.leadId) return 0;
  const cols = input.targetCollection
    ? [input.targetCollection]
    : ['companies', 'leads'];

  for (const col of cols) {
    try {
      const snap = await adminDb
        .collection(col)
        .doc(input.leadId)
        .collection('invoices')
        .get();
      if (!snap.empty) {
        const docs = snap.docs.map((d) => d.data() || {});
        const avg = computeThreeMonthMonthlySpendFromInvoiceDocs(docs, {
          isFuelSurcharge: input.isFuelSurcharge,
          referenceDateIso: input.referenceDateIso,
        });
        if (avg > 0) return avg;
      }
    } catch {
      // ignore
    }
  }
  return 0;
}

function parseFuelSurchargeRate(data: Record<string, any> | undefined): number {
  if (!data) return DEFAULT_CURRENT_FUEL_SURCHARGE_RATE;
  const raw =
    data.serviceFuelSurchargeValue ??
    data.fuelSurchargePercent ??
    data.serviceFuelSurcharge;
  if (typeof raw === 'number' && !Number.isNaN(raw) && raw > 0) return raw;
  if (typeof raw === 'string') {
    const parsed = parseFloat(raw.replace('%', '').trim());
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_CURRENT_FUEL_SURCHARGE_RATE;
}

async function resolveCustomerRecord(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  contactEmail?: string;
}): Promise<{
  leadId?: string;
  targetCollection?: 'companies' | 'leads';
  data?: Record<string, any>;
}> {
  if (input.leadId) {
    const compSnap = await adminDb.collection('companies').doc(input.leadId).get();
    if (compSnap.exists) {
      return { leadId: compSnap.id, targetCollection: 'companies', data: compSnap.data() };
    }
    const leadSnap = await adminDb.collection('leads').doc(input.leadId).get();
    if (leadSnap.exists) {
      return { leadId: leadSnap.id, targetCollection: 'leads', data: leadSnap.data() };
    }
  }

  if (input.netsuiteId) {
    const compQ = await adminDb
      .collection('companies')
      .where('netsuiteId', '==', input.netsuiteId)
      .limit(1)
      .get();
    if (!compQ.empty) {
      const doc = compQ.docs[0];
      return { leadId: doc.id, targetCollection: 'companies', data: doc.data() };
    }
    const leadQ = await adminDb
      .collection('leads')
      .where('netsuiteId', '==', input.netsuiteId)
      .limit(1)
      .get();
    if (!leadQ.empty) {
      const doc = leadQ.docs[0];
      return { leadId: doc.id, targetCollection: 'leads', data: doc.data() };
    }
  }

  if (input.companyName) {
    const compQ = await adminDb
      .collection('companies')
      .where('companyName', '==', input.companyName)
      .limit(1)
      .get();
    if (!compQ.empty) {
      const doc = compQ.docs[0];
      return { leadId: doc.id, targetCollection: 'companies', data: doc.data() };
    }
  }

  if (input.contactEmail) {
    const compQ = await adminDb
      .collection('companies')
      .where('customerServiceEmail', '==', input.contactEmail)
      .limit(1)
      .get();
    if (!compQ.empty) {
      const doc = compQ.docs[0];
      return { leadId: doc.id, targetCollection: 'companies', data: doc.data() };
    }
  }

  return {};
}

async function appendLeadActivity(
  leadId: string | undefined,
  notes: string,
  author: string,
  options?: {
    type?: 'Call' | 'Email' | 'Note' | 'Update';
    targetCollection?: 'companies' | 'leads';
    extra?: Record<string, any>;
    noteTitle?: string;
    userEmail?: string;
  }
) {
  if (!leadId) return;
  try {
    let colName: 'companies' | 'leads' | undefined = options?.targetCollection;
    if (!colName) {
      const compSnap = await adminDb.collection('companies').doc(leadId).get().catch(() => null);
      colName = compSnap?.exists ? 'companies' : 'leads';
    }
    const nowIso = new Date().toISOString();
    await adminDb
      .collection(colName)
      .doc(leadId)
      .collection('activity')
      .add({
        type: options?.type || 'Update',
        date: nowIso,
        notes,
        author,
        ...(options?.extra || {}),
      });

    if (options?.type !== 'Email' && notes?.trim()) {
      const resolvedTitle = options?.noteTitle || `Accounts Enquiry Note - ${author || 'User'}`;
      await adminDb
        .collection(colName)
        .doc(leadId)
        .collection('notes')
        .add({
          content: notes.trim(),
          author: author || 'Accounts Enquiry',
          date: nowIso,
          title: resolvedTitle,
          source: 'accounts_enquiry',
          syncedWithNetSuite: true,
          createdAt: FieldValue.serverTimestamp(),
          ...(options?.extra || {}),
        });

      const resolvedUserEmail =
        options?.userEmail || (author && author.includes('@') ? author.trim() : undefined);
      await syncRecordNoteToNetSuite({
        db: adminDb,
        collectionName: colName,
        recordId: leadId,
        noteTitle: resolvedTitle,
        noteBody: notes.trim(),
        userEmail: resolvedUserEmail,
      });
    }
  } catch (err) {
    console.warn('[AccountsEnquiry] Failed to log customer activity:', err);
  }
}

export async function listAccountsEnquiries(): Promise<AccountsEnquiry[]> {
  const snap = await adminDb
    .collection(COLLECTION)
    .orderBy('createdAt', 'desc')
    .limit(500)
    .get();

  const enquiries: AccountsEnquiry[] = snap.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() as Omit<AccountsEnquiry, 'id'>),
  }));

  const reconciled = await reconcilePendingCsEnquiries(enquiries);
  await enrichInvoiceStatusForEnquiries(reconciled);
  await enrichMultiCustomerForEnquiries(reconciled);
  return reconciled;
}

async function enrichMultiCustomerForEnquiries(
  enquiries: AccountsEnquiry[]
): Promise<void> {
  const withLeadId = enquiries.filter((e) => Boolean(e.leadId));
  for (const item of enquiries) {
    if (!item.leadId) {
      item.isMultiCustomer = false;
      item.multiCustomerRole = undefined;
      item.parentCompanyId = undefined;
      item.parentCompanyName = undefined;
    }
  }
  if (withLeadId.length === 0) return;

  try {
    // Prioritize open enquiries first so all active open enquiries are always verified
    const ordered = [
      ...withLeadId.filter((e) => isOpenEnquiry(e)),
      ...withLeadId.filter((e) => !isOpenEnquiry(e)),
    ];
    const uniqueLeadIds = Array.from(
      new Set(ordered.map((e) => String(e.leadId).trim()).filter(Boolean))
    ).slice(0, 120);

    const infoById = await batchResolveVerifiedMultiCustomerInfo(uniqueLeadIds);

    for (const item of withLeadId) {
      const lId = String(item.leadId || '').trim();
      const info = lId ? infoById.get(lId) : undefined;
      if (info) {
        item.isMultiCustomer = info.isMultiCustomer;
        if (info.isMultiCustomer) {
          item.multiCustomerRole = info.role;
          item.parentCompanyId = info.parentCompanyId;
          item.parentCompanyName = info.parentCompanyName;
        } else {
          item.multiCustomerRole = undefined;
          item.parentCompanyId = undefined;
          item.parentCompanyName = undefined;
        }
      }
    }
  } catch (err) {
    console.warn('[accounts-enquiry-server] Multi-customer enrichment failed:', err);
  }
}

async function enrichInvoiceStatusForEnquiries(
  enquiries: AccountsEnquiry[]
): Promise<void> {
  const candidates = enquiries.filter(
    (e) => Boolean(e.leadId) && Boolean(e.invoiceNumber)
  );
  if (candidates.length === 0) return;

  try {
    const uniqueLeadCols = Array.from(
      new Set(
        candidates.map((e) => `${e.targetCollection || 'companies'}:${e.leadId}`)
      )
    ).slice(0, 60);

    const statusByLead = new Map<string, Map<string, { status: string; paidIso?: string }>>();

    await Promise.all(
      uniqueLeadCols.map(async (key) => {
        const [col, lId] = key.split(':');
        try {
          const snap = await adminDb.collection(col).doc(lId).collection('invoices').get();
          const byNum = new Map<string, { status: string; paidIso?: string }>();
          snap.docs.forEach((d) => {
            const data = d.data() || {};
            const evalRes = evaluateInvoiceUnpaid(data);
            const rawStatus = String(
              data.status || data.invoiceStatus || evalRes.status || ''
            ).trim();
            if (!rawStatus) return;

            const isPaid = rawStatus.toLowerCase().includes('paid');
            let paidIso: string | undefined;
            if (isPaid) {
              const paidDate =
                data.datePaid || data.paidAt || data.lastModifiedDate || data.updatedAt || '';
              paidIso =
                typeof paidDate === 'string' && paidDate
                  ? paidDate
                  : paidDate?.toDate
                  ? paidDate.toDate().toISOString()
                  : undefined;
            }

            [d.id, data.invoiceDocumentID, data.documentId, data.tranId, data.invoiceNum]
              .filter(Boolean)
              .forEach((num) => {
                byNum.set(String(num).replace(/^#/, '').trim().toUpperCase(), {
                  status: rawStatus,
                  paidIso,
                });
              });
          });
          statusByLead.set(key, byNum);
        } catch {
          // ignore
        }
      })
    );

    for (const item of candidates) {
      const key = `${item.targetCollection || 'companies'}:${item.leadId}`;
      const invKey = String(item.invoiceNumber || '').replace(/^#/, '').trim().toUpperCase();
      const matched = statusByLead.get(key)?.get(invKey);
      if (matched) {
        item.invoiceStatus = matched.status;
        if (!item.dateInvoicePaid && matched.paidIso) {
          item.dateInvoicePaid = matched.paidIso;
        }
      }
    }
  } catch (err) {
    console.warn('[AccountsEnquiry] Failed to enrich invoice statuses:', err);
  }
}

/**
 * Ensures any Accounts Enquiry closed while its linked CS Request is still Pending
 * is reopened back to CS Escalated (Pending) so queue and reporting stay accurate.
 */
async function reconcilePendingCsEnquiries(
  enquiries: AccountsEnquiry[]
): Promise<AccountsEnquiry[]> {
  const candidates = enquiries.filter(
    (e) =>
      Boolean(e.csRequestDocId) &&
      FINAL_CLOSED_STATUSES.includes(e.status) &&
      e.status !== 'closed_no_change' &&
      e.status !== 'closed_credit_issued'
  );
  if (candidates.length === 0) return enquiries;

  try {
    const uniqueIds = Array.from(
      new Set(candidates.map((e) => e.csRequestDocId as string))
    );
    const pendingCsIds = new Set<string>();

    for (let i = 0; i < uniqueIds.length; i += 100) {
      const chunk = uniqueIds.slice(i, i + 100);
      const refs = chunk.map((id) => adminDb.collection('cs_requests').doc(id));
      const snaps = await adminDb.getAll(...refs);
      snaps.forEach((s) => {
        if (s.exists && isCsRequestStillPending(s.data()?.status)) {
          pendingCsIds.add(s.id);
        }
      });
    }

    if (pendingCsIds.size === 0) return enquiries;

    const nowIso = new Date().toISOString();
    const toReopen = candidates.filter((e) => pendingCsIds.has(e.csRequestDocId as string));

    await Promise.all(
      toReopen.map(async (enquiry) => {
        const meta = getStatusMetadata(
          'sarah_cancellation_risk',
          enquiry.sarahFollowUpAttempts?.length || 0
        );
        const nextCsTrack: CsTrackState | undefined = enquiry.csTrack
          ? {
              ...enquiry.csTrack,
              enabled: true,
              status: 'in_progress',
              outcome: undefined,
              resolvedAt: undefined,
              resolvedBy: undefined,
            }
          : undefined;
        const finOpen = Boolean(
          enquiry.financeFranchiseeTrack?.enabled &&
            enquiry.financeFranchiseeTrack.status !== 'resolved'
        );
        const reopenedEntry = createTimelineEntry(
          'Reopened: linked CS Request is still Pending',
          'System Reconciliation',
          `Reverted premature ${enquiry.status} status because CS Request ${enquiry.csRequestDocId} has not been processed yet.`
        );
        const nextTimeline = [...(enquiry.timeline || []), reopenedEntry];
        const nextHandler = enquiry.assignedCsUserName || 'Sarah Hart';

        try {
          await adminDb
            .collection(COLLECTION)
            .doc(enquiry.id)
            .update({
              status: 'sarah_cancellation_risk',
              owner: meta.owner,
              colorCode: meta.colorCode,
              currentHandler: nextHandler,
              isParallelOwnership: finOpen,
              ...(nextCsTrack
                ? {
                    csTrack: {
                      enabled: nextCsTrack.enabled,
                      status: nextCsTrack.status,
                      ...(nextCsTrack.assignedToName ? { assignedToName: nextCsTrack.assignedToName } : {}),
                      ...(nextCsTrack.assignedToEmail ? { assignedToEmail: nextCsTrack.assignedToEmail } : {}),
                      ...(nextCsTrack.reasons ? { reasons: nextCsTrack.reasons } : {}),
                      ...(nextCsTrack.notes ? { notes: nextCsTrack.notes } : {}),
                    },
                  }
                : {}),
              closedAt: FieldValue.delete(),
              closedBy: FieldValue.delete(),
              resolvedAt: FieldValue.delete(),
              updatedAt: nowIso,
              timeline: nextTimeline,
            });
        } catch (err) {
          console.warn(`[AccountsEnquiry] Failed to reopen premature closed enquiry ${enquiry.id}:`, err);
        }

        enquiry.status = 'sarah_cancellation_risk';
        enquiry.owner = meta.owner;
        enquiry.colorCode = meta.colorCode;
        enquiry.currentHandler = nextHandler;
        enquiry.isParallelOwnership = finOpen;
        if (nextCsTrack) enquiry.csTrack = nextCsTrack;
        delete enquiry.closedAt;
        delete enquiry.closedBy;
        delete enquiry.resolvedAt;
        enquiry.updatedAt = nowIso;
        enquiry.timeline = nextTimeline;
      })
    );
  } catch (err) {
    console.warn('[AccountsEnquiry] Error reconciling pending CS enquiries:', err);
  }

  return enquiries;
}

export async function getAccountsEnquiryById(id: string): Promise<AccountsEnquiry | null> {
  const snap = await adminDb.collection(COLLECTION).doc(id).get();
  if (!snap.exists) return null;
  const enquiry: AccountsEnquiry = {
    id: snap.id,
    ...(snap.data() as Omit<AccountsEnquiry, 'id'>),
  };
  await enrichMultiCustomerForEnquiries([enquiry]);
  return enquiry;
}

export interface CustomerContactOption {
  id?: string;
  email: string;
  name?: string;
  phone?: string;
  role?: string;
  isPrimary?: boolean;
  source?: 'subcollection' | 'company_field';
}

export async function getCustomerContactsForEnquiry(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
}): Promise<CustomerContactOption[]> {
  const resolved = await resolveCustomerRecord(input);
  const data = resolved.data;
  if (!data) return [];

  const byKey = new Map<string, CustomerContactOption>();
  const addContact = (opts: {
    id?: string;
    email?: unknown;
    name?: unknown;
    phone?: unknown;
    role?: unknown;
    isPrimary?: boolean;
    source?: 'subcollection' | 'company_field';
  }) => {
    const email = typeof opts.email === 'string' ? opts.email.trim() : '';
    const name = typeof opts.name === 'string' && opts.name.trim() ? opts.name.trim() : undefined;
    const phone = typeof opts.phone === 'string' && opts.phone.trim() ? opts.phone.trim() : undefined;
    const role = typeof opts.role === 'string' && opts.role.trim() ? opts.role.trim() : undefined;

    if (!email && !name) return;
    const dedupeKey = email && email.includes('@')
      ? `email:${email.toLowerCase()}`
      : `name:${(name || '').toLowerCase()}:${(phone || '').toLowerCase()}`;

    const existing = byKey.get(dedupeKey);
    if (!existing) {
      byKey.set(dedupeKey, {
        ...(opts.id ? { id: opts.id } : {}),
        email,
        ...(name ? { name } : {}),
        ...(phone ? { phone } : {}),
        ...(role ? { role } : {}),
        ...(opts.isPrimary ? { isPrimary: true } : {}),
        ...(opts.source ? { source: opts.source } : {}),
      });
    } else {
      // Enrich missing fields if subcollection or another source has more detail
      byKey.set(dedupeKey, {
        ...existing,
        id: existing.id || opts.id,
        name: existing.name || name,
        phone: existing.phone || phone,
        role: existing.role || role,
        isPrimary: existing.isPrimary || opts.isPrimary,
      });
    }
  };

  // 1. Subcollection contacts (companies/{id}/contacts or leads/{id}/contacts)
  if (resolved.leadId && resolved.targetCollection) {
    try {
      const subSnap = await adminDb
        .collection(resolved.targetCollection)
        .doc(resolved.leadId)
        .collection('contacts')
        .get();
      for (const docSnap of subSnap.docs) {
        const c = docSnap.data();
        addContact({
          id: docSnap.id,
          email: c?.email,
          name: c?.name || [c?.firstName, c?.lastName].filter(Boolean).join(' '),
          phone: c?.phone,
          role: c?.title || c?.role || (c?.isPrimary ? 'Primary' : 'Contact'),
          isPrimary: Boolean(c?.isPrimary),
          source: 'subcollection',
        });
      }
    } catch {
      // ignore subcollection read errors
    }
  }

  // 2. Parent document contact fields
  addContact({
    email: data.customerEmail,
    role: 'Accounts Email',
    source: 'company_field',
  });
  addContact({
    email: data.accountsEmail,
    role: 'Accounts Email',
    source: 'company_field',
  });
  addContact({
    email: data.customerServiceEmail,
    name: data.contactName,
    phone: data.customerPhone || data.phone,
    role: 'Customer Service / Accounts',
    source: 'company_field',
  });
  addContact({
    email: data.billingEmail,
    role: 'Billing',
    source: 'company_field',
  });
  addContact({
    email: data.email,
    role: 'Primary',
    source: 'company_field',
  });

  if (Array.isArray(data.contacts)) {
    for (const c of data.contacts) {
      addContact({
        id: c?.id,
        email: c?.email,
        name: c?.name,
        phone: c?.phone,
        role: c?.title || c?.role || 'Contact',
        isPrimary: Boolean(c?.isPrimary),
        source: 'company_field',
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isPrimary && !b.isPrimary) return -1;
    if (!a.isPrimary && b.isPrimary) return 1;
    return (a.name || a.email).localeCompare(b.name || b.email);
  });
}

export async function addCustomerContactForEnquiry(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  name: string;
  email?: string;
  phone?: string;
  title?: string;
  actor?: string;
}): Promise<CustomerContactOption> {
  const resolved = await resolveCustomerRecord({
    leadId: input.leadId,
    netsuiteId: input.netsuiteId,
    companyName: input.companyName,
  });

  if (!resolved.leadId || !resolved.targetCollection) {
    throw new Error('Could not locate the selected company profile to save this contact.');
  }

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Contact name is required.');
  }

  const nameParts = trimmedName.split(/\s+/);
  const firstName = nameParts[0] || trimmedName;
  const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
  const trimmedEmail = (input.email || '').trim();
  const trimmedPhone = (input.phone || '').trim();
  const trimmedTitle = (input.title || '').trim() || 'Accounts Contact';
  const nowIso = new Date().toISOString();

  const parentRef = adminDb.collection(resolved.targetCollection).doc(resolved.leadId);
  let createdContactId: string | undefined;

  if (trimmedEmail) {
    try {
      const nsRes = await sendContactToNetSuite({
        leadId: resolved.leadId,
        collectionName: resolved.targetCollection,
        contact: {
          name: trimmedName,
          firstName,
          lastName,
          title: trimmedTitle,
          email: trimmedEmail,
          phone: trimmedPhone,
          isPrimary: false,
        },
      });
      if (nsRes.success && nsRes.contactId) {
        createdContactId = nsRes.contactId;
        await parentRef.collection('contacts').doc(createdContactId).set(
          {
            syncedWithNetSuite: true,
            createdAt: nowIso,
            createdBy: input.actor || 'accounts@mailplus.com.au',
          },
          { merge: true }
        );
      }
    } catch (nsErr) {
      console.warn('[addCustomerContactForEnquiry] NetSuite contact creation failed, falling back to local Firestore:', nsErr);
    }
  }

  if (!createdContactId) {
    const contactDocRef = await parentRef.collection('contacts').add({
      name: trimmedName,
      firstName,
      lastName,
      title: trimmedTitle,
      email: trimmedEmail,
      phone: trimmedPhone,
      isPrimary: false,
      syncedWithNetSuite: false,
      createdAt: nowIso,
      createdBy: input.actor || 'accounts@mailplus.com.au',
    });
    createdContactId = contactDocRef.id;

    await parentRef
      .update({
        contactCount: FieldValue.increment(1),
      })
      .catch(() => {});
  }

  await parentRef
    .collection('activity')
    .add({
      type: 'Update',
      notes: `New contact added: ${trimmedName}${trimmedTitle ? ` (${trimmedTitle})` : ''} via Accounts Enquiry`,
      author: input.actor || 'accounts@mailplus.com.au',
      timestamp: nowIso,
    })
    .catch(() => {});

  return {
    id: createdContactId,
    name: trimmedName,
    email: trimmedEmail,
    ...(trimmedPhone ? { phone: trimmedPhone } : {}),
    role: trimmedTitle,
    isPrimary: false,
    source: 'subcollection',
  };
}

export interface CustomerOpenInvoiceLineItem {
  lineIndex: number;
  itemId?: string;
  service: string;
  itemDetails?: string;
  qty: number;
  rate: number;
  totalAmount: number;
}

export interface CustomerOpenInvoiceOption {
  id: string;
  invoiceNumber: string;
  total: number;
  balance: number;
  status: string;
  invoiceDate?: string;
  dueDate?: string;
  lineItems?: CustomerOpenInvoiceLineItem[];
}

export async function getCustomerOpenInvoicesForEnquiry(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
}): Promise<CustomerOpenInvoiceOption[]> {
  const resolved = await resolveCustomerRecord(input);
  if (!resolved.leadId || !resolved.targetCollection) return [];

  const invSnap = await adminDb
    .collection(resolved.targetCollection)
    .doc(resolved.leadId)
    .collection('invoices')
    .get()
    .catch(() => null);

  if (!invSnap || invSnap.empty) return [];

  const openInvoices: CustomerOpenInvoiceOption[] = [];
  for (const docSnap of invSnap.docs) {
    const inv = docSnap.data() || {};
    const evalRes = evaluateInvoiceUnpaid(inv);
    if (!evalRes.unpaid) continue;

    const invoiceNumber = String(
      inv.invoiceDocumentID ||
        inv.documentId ||
        inv.tranId ||
        inv.invoiceNum ||
        docSnap.id
    )
      .trim()
      .replace(/^#/, '');

    if (!invoiceNumber) continue;

    const invoiceDate =
      typeof inv.tranDate === 'string'
        ? inv.tranDate
        : typeof inv.invoiceDate === 'string'
          ? inv.invoiceDate
          : typeof inv.date === 'string'
            ? inv.date
            : undefined;
    const dueDate = typeof inv.dueDate === 'string' ? inv.dueDate : undefined;

    const rawLineItems = getInvoiceLineItems(inv);
    const lineItems: CustomerOpenInvoiceLineItem[] = rawLineItems.map((li, idx) => ({
      lineIndex: idx,
      ...(li.itemId ? { itemId: String(li.itemId) } : {}),
      service: String(li.service || 'Line Item'),
      ...(li.itemDetails ? { itemDetails: String(li.itemDetails) } : {}),
      qty: Number(li.qty ?? 1),
      rate: Number(li.rate ?? 0),
      totalAmount: Number(li.totalAmount ?? Number(li.qty ?? 1) * Number(li.rate ?? 0)),
    }));

    openInvoices.push({
      id: docSnap.id,
      invoiceNumber,
      total: Number(evalRes.total.toFixed(2)),
      balance: Number(evalRes.balance.toFixed(2)),
      status: evalRes.status || 'Open',
      ...(invoiceDate ? { invoiceDate } : {}),
      ...(dueDate ? { dueDate } : {}),
      ...(lineItems.length > 0 ? { lineItems } : {}),
    });
  }

  return openInvoices
    .sort((a, b) => {
      const da = Date.parse(a.invoiceDate || a.dueDate || '') || 0;
      const db = Date.parse(b.invoiceDate || b.dueDate || '') || 0;
      return db - da;
    })
    .slice(0, 25);
}

export async function getCustomerCreditableInvoicesForEnquiry(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
}): Promise<SearchableInvoiceItem[]> {
  const resolved = await resolveCustomerRecord(input);
  if (!resolved.leadId || !resolved.targetCollection) return [];

  const parentRef = adminDb.collection(resolved.targetCollection).doc(resolved.leadId);
  const [compSnap, invSnap] = await Promise.all([
    parentRef.get().catch(() => null),
    parentRef.collection('invoices').get().catch(() => null),
  ]);

  if (!invSnap || invSnap.empty) return [];
  const comp = (compSnap?.exists ? compSnap.data() : {}) || {};

  const parseNum = (val: unknown): number => {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    if (typeof val === 'string') {
      const cleaned = val.replace(/[$,\s]/g, '').trim();
      const parsed = Number(cleaned);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  };

  const round2 = (n: number): number => Number((Number.isFinite(n) ? n : 0).toFixed(2));

  const toIso = (val: any): string => {
    if (!val) return '';
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
      const parsed = new Date(trimmed);
      return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
    }
    if (typeof val?.toDate === 'function') {
      return val.toDate().toISOString().slice(0, 10);
    }
    return '';
  };

  const items: SearchableInvoiceItem[] = [];
  for (const docSnap of invSnap.docs) {
    const data = docSnap.data() || {};
    const invoiceNumber = String(
      data.documentNumber ||
        data.invoiceDocumentID ||
        data.documentId ||
        data.tranId ||
        data.invoiceNumber ||
        data.invoiceNum ||
        docSnap.id
    )
      .trim()
      .replace(/^#/, '');

    if (!invoiceNumber) continue;

    const invoiceInternalId = String(
      data.invoiceId || data.netsuiteId || data.internalId || ''
    ).trim();
    const lineItems = getInvoiceLineItems(data as any);

    const totalAmountExGst = round2(
      parseNum(data.totalAmountExGst ?? data.amountExGst ?? data.subtotal ?? 0)
    );
    const parsedTax = round2(parseNum(data.gstAmount ?? data.taxTotal ?? 0));
    let totalAmountIncGst = round2(
      parseNum(
        data.totalAmountIncGst ??
          data.totalIncGst ??
          data.invoiceTotal ??
          data.totalAmount ??
          data.amountIncGst ??
          data.total ??
          (totalAmountExGst > 0 ? totalAmountExGst + parsedTax : 0)
      )
    );
    if (totalAmountIncGst <= 0 && lineItems.length > 0) {
      totalAmountIncGst = round2(
        lineItems.reduce((sum, item: any) => {
          const lineAmt = parseNum(
            item.totalAmount ?? Number(item.qty || 1) * Number(item.rate || 0)
          );
          const isTaxFree =
            item.gstApplicable === 'No' ||
            item.gstApplicable === false ||
            String(item.taxItem || '').toUpperCase() === 'GSTFR';
          return sum + (isTaxFree ? lineAmt : lineAmt * 1.1);
        }, 0)
      );
    }

    const gstAmount =
      parsedTax > 0 ? parsedTax : round2(Math.max(0, totalAmountIncGst - totalAmountExGst));
    const creditMemos: InvoiceCreditMemoSummary[] = Array.isArray(data.creditMemos)
      ? data.creditMemos
      : [];
    const creditedFromList = round2(
      creditMemos.reduce((sum, cm) => sum + parseNum(cm?.amountIncGst), 0)
    );
    const creditedAmount = round2(
      Math.max(parseNum(data.creditedAmount ?? data.creditAmountTotalIncGst ?? 0), creditedFromList)
    );
    const paidAmount = round2(
      parseNum(data.paidAmount ?? data.amountPaidTotal ?? data.amountPaid ?? 0)
    );

    const rawStatus = String(data.invoiceStatus || data.status || 'Open').toLowerCase().trim();
    const isPaidFlag = Boolean(data.isPaid || data.accountingPaid);
    let status: SearchableInvoiceItem['status'] = 'Open';
    if (rawStatus === 'voided' || rawStatus === 'void') {
      status = 'Voided';
    } else if (
      rawStatus === 'credited' ||
      (totalAmountIncGst > 0 && creditedAmount >= totalAmountIncGst - 0.01)
    ) {
      status = 'Credited';
    } else {
      const rem = Math.max(0, round2(totalAmountIncGst - creditedAmount));
      if (
        isPaidFlag ||
        rawStatus === 'paid' ||
        rawStatus === 'paid in full' ||
        (totalAmountIncGst > 0 && paidAmount >= rem - 0.01 && rem > 0)
      ) {
        status = 'Paid';
      } else if (creditedAmount > 0.01 || paidAmount > 0.01 || rawStatus.includes('partial')) {
        status = 'Partial';
      }
    }

    const explicitRemaining =
      data.amountRemaining !== undefined && data.amountRemaining !== null
        ? parseNum(data.amountRemaining)
        : null;
    const balanceDue =
      status === 'Paid' || status === 'Credited' || status === 'Voided'
        ? 0
        : explicitRemaining !== null && creditedAmount === 0 && paidAmount === 0
          ? round2(Math.max(0, explicitRemaining))
          : Math.max(0, round2(totalAmountIncGst - creditedAmount - paidAmount));

    const invoiceDate = toIso(
      data.invoiceDate || data.tranDate || data.trandate || data.createdAt
    );
    const dueDate = toIso(data.dueDate);
    const customerTerms = String(
      comp.customerInvoiceTerms || comp.invoiceTerms || comp.paymentTerms || ''
    ).trim();
    const invoiceTerms = String(
      data.invoiceTerms || data.paymentTerms || data.terms || ''
    ).trim();

    items.push({
      docId: docSnap.id,
      companyId: resolved.leadId,
      invoiceNumber,
      invoiceInternalId,
      companyName: String(
        comp.companyName || comp.name || data.companyName || input.companyName || ''
      ).trim(),
      accountNumber: String(comp.customerAccountNumber || comp.accountNumber || '').trim(),
      franchiseeId: String(data.franchiseeId || comp.franchiseeId || '').trim(),
      franchiseeName: String(data.franchiseeName || comp.franchisee || '').trim(),
      invoiceDate,
      dueDate,
      fuelSurchargePercent:
        data.fuelSurchargePercent !== undefined ? parseNum(data.fuelSurchargePercent) : undefined,
      effectiveTerms: customerTerms || invoiceTerms || 'Net 15 Days',
      termsSource: customerTerms ? 'customer' : invoiceTerms ? 'invoice' : 'default',
      daysOverdue: 0,
      totalAmountIncGst,
      totalAmountExGst,
      gstAmount,
      creditedAmount,
      paidAmount,
      balanceDue,
      status,
      creditMemos,
      lineItems,
    });
  }

  return items
    .sort((a, b) => {
      const da = Date.parse(a.invoiceDate || a.dueDate || '') || 0;
      const db = Date.parse(b.invoiceDate || b.dueDate || '') || 0;
      return db - da;
    })
    .slice(0, 30);
}

export interface CreateAccountsEnquiryInput {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  franchisee?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  enquiryType: AccountsEnquiryType;
  enquiryTypes?: AccountsEnquiryType[];
  enableFinanceChaseAlongsideCs?: boolean;
  channel: AccountsEnquiryChannel;
  invoiceNumber?: string;
  summary: string;
  monthlySpend?: number;
  currentFuelSurchargeRate?: number;
  offeredFuelSurchargeRate?: number;
  explicitStraightToSarahReasons?: StraightToSarahReason[];
  assignedCsUserName?: string;
  assignedCsUserEmail?: string;
  escalationNotes?: string;
  loggedBy: string;
  loggedByUid?: string;
  loggedByEmail?: string;
  source?: 'accounts_dashboard' | 'customer_profile' | 'debt_management';
  franchiseeEmail?: string;
  aveInvValueExFuelGst?: number;
  surchargeBilledEst?: number;
  firstCustomerContactAt?: string;
  ppPic?: string;
  nextStepComments?: string;
  emailThreadUrl?: string;
  proofAttachments?: AccountsEnquiryProofAttachment[];
  queriedLineItems?: QueriedInvoiceLineItem[];
  immediateAction?:
  | 'log_only'
  | 'send_standard'
  | 'resolved_full_rate'
  | 'send_offer'
  | 'apply_new_offer'
  | 'escalate_sarah';
  emailOptions?: {
    sendToCustomer?: boolean;
    template?: string;
    marketingTemplateId?: string;
    to?: string;
    cc?: string;
    subject?: string;
    customMessage?: string;
    attachments?: Array<{ name: string; url: string }>;
  };
}

export async function createAccountsEnquiry(
  input: CreateAccountsEnquiryInput
): Promise<AccountsEnquiry> {
  const resolved = await resolveCustomerRecord({
    leadId: input.leadId,
    netsuiteId: input.netsuiteId,
    companyName: input.companyName,
    contactEmail: input.contactEmail,
  });

  const customerData = resolved.data;
  const multiInfo = resolved.leadId
    ? await resolveVerifiedMultiCustomerInfo(resolved.leadId).catch(() => ({ isMultiCustomer: false as const, role: undefined, parentCompanyId: undefined, parentCompanyName: undefined }))
    : { isMultiCustomer: false as const, role: undefined, parentCompanyId: undefined, parentCompanyName: undefined };
  const primaryContact = Array.isArray(customerData?.contacts) ? customerData?.contacts[0] : undefined;

  const companyName = input.companyName?.trim() || customerData?.companyName || 'Unknown Customer';
  const franchisee =
    input.franchisee?.trim() ||
    customerData?.franchisee ||
    customerData?.franchiseeName ||
    'Unassigned';
  const contactName = input.contactName?.trim() || primaryContact?.name || '';
  const contactEmail =
    input.contactEmail?.trim() ||
    customerData?.customerServiceEmail ||
    primaryContact?.email ||
    '';
  const contactPhone =
    input.contactPhone?.trim() ||
    customerData?.customerPhone ||
    primaryContact?.phone ||
    '';

  const selectedTypes =
    Array.isArray(input.enquiryTypes) && input.enquiryTypes.length > 0
      ? Array.from(new Set(input.enquiryTypes.filter(Boolean)))
      : [input.enquiryType];
  const primaryEnquiryType = selectedTypes[0] || input.enquiryType;
  const isFuelSurchargeEnquiry =
    primaryEnquiryType === 'fuel_surcharge' || selectedTypes.includes('fuel_surcharge');

  const invoiceThreeMonthSpend =
    resolved.leadId
      ? await fetchThreeMonthMonthlySpend({
          targetCollection: resolved.targetCollection,
          leadId: resolved.leadId,
          isFuelSurcharge: isFuelSurchargeEnquiry,
        })
      : 0;

  const monthlySpend =
    invoiceThreeMonthSpend > 0
      ? invoiceThreeMonthSpend
      : input.monthlySpend !== undefined && input.monthlySpend > 0
      ? Number(input.monthlySpend)
      : parseMonthlySpend(customerData);

  const currentFuelSurchargeRate =
    input.currentFuelSurchargeRate !== undefined && input.currentFuelSurchargeRate > 0
      ? Number(input.currentFuelSurchargeRate)
      : parseFuelSurchargeRate(customerData);

  const offeredFuelSurchargeRate =
    input.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  let typeConfigs: AccountsEnquiryTypeConfig[] = [];
  try {
    typeConfigs = await listEnquiryTypes(true);
  } catch {
    // fallback to built-in defaults if collection read fails
  }

  const sarahEval = evaluateStraightToSarah({
    monthlySpend,
    enquiryType: primaryEnquiryType,
    enquiryTypes: selectedTypes,
    explicitReasons: input.explicitStraightToSarahReasons,
    typeConfigs,
  });

  const willEscalateToSarah =
    input.immediateAction === 'escalate_sarah' ||
    (!input.immediateAction && sarahEval.isStraightToSarah);
  const parallelEval = evaluateParallelTracks({
    enquiryTypes: selectedTypes,
    typeConfigs,
    isSarahEscalated: willEscalateToSarah,
    enableFinanceChaseAlongsideCs: input.enableFinanceChaseAlongsideCs,
  });

  const nowIso = new Date().toISOString();
  let initialStatus: AccountsEnquiryStatus =
    input.immediateAction === 'log_only' || !input.immediateAction
      ? 'logged_not_actioned'
      : 'logged_explaining';
  if (willEscalateToSarah) {
    initialStatus = 'sarah_cancellation_risk';
  } else if (input.immediateAction === 'resolved_full_rate') {
    initialStatus = 'resolved_full_rate';
  }

  const meta = getStatusMetadata(initialStatus);

  const timeline: AccountsEnquiryTimelineEntry[] = [
    createTimelineEntry(
      `Enquiry logged via ${input.channel.toUpperCase()}`,
      input.loggedBy,
      input.summary
    ),
  ];

  let resolvedFranchiseeEmail = input.franchiseeEmail?.trim() || '';
  if (!resolvedFranchiseeEmail && (resolved.leadId || customerData)) {
    try {
      const fInfo = await getFranchiseeInfoForLead(resolved.leadId || '', customerData);
      if (fInfo.franchiseeEmail) {
        resolvedFranchiseeEmail = fInfo.franchiseeEmail;
      }
    } catch {
      // ignore if franchisee email cannot be resolved at creation time
    }
  }

  const docPayload: Omit<AccountsEnquiry, 'id'> = {
    ...(resolved.leadId ? { leadId: resolved.leadId } : {}),
    ...(resolved.targetCollection ? { targetCollection: resolved.targetCollection } : {}),
    ...(input.netsuiteId || customerData?.netsuiteId
      ? { netsuiteId: input.netsuiteId || customerData?.netsuiteId }
      : {}),
    companyName,
    franchisee,
    ...(resolvedFranchiseeEmail ? { franchiseeEmail: resolvedFranchiseeEmail } : {}),
    contactName,
    contactEmail,
    contactPhone,
    ...(customerData?.accountManager ? { accountManager: customerData.accountManager } : {}),
    ...(customerData?.accountManagerEmail
      ? { accountManagerEmail: customerData.accountManagerEmail }
      : {}),
    ...(multiInfo.isMultiCustomer
      ? {
          isMultiCustomer: true,
          ...(multiInfo.role ? { multiCustomerRole: multiInfo.role } : {}),
          ...(multiInfo.parentCompanyId ? { parentCompanyId: multiInfo.parentCompanyId } : {}),
          ...(multiInfo.parentCompanyName ? { parentCompanyName: multiInfo.parentCompanyName } : {}),
        }
      : {}),
    enquiryType: primaryEnquiryType,
    enquiryTypes: selectedTypes,
    channel: input.channel,
    source: input.source || 'accounts_dashboard',
    ...(parallelEval.needsCsTrack
      ? {
          csTrack: {
            enabled: true,
            status: 'pending',
            assignedToName: input.assignedCsUserName || 'Sarah Hart',
            assignedToEmail: input.assignedCsUserEmail || SARAH_EMAIL,
            reasons: sarahEval.reasons,
          },
        }
      : {}),
    ...(parallelEval.needsFinanceFranchiseeTrack
      ? {
          financeFranchiseeTrack: {
            enabled: true,
            status: 'pending_chase',
            reasons: parallelEval.financeChaseReasons,
          },
        }
      : {}),
    isParallelOwnership: parallelEval.isParallelOwnership,
    ...(input.invoiceNumber ? { invoiceNumber: input.invoiceNumber } : {}),
    ...(Array.isArray(input.queriedLineItems) && input.queriedLineItems.length > 0
      ? { queriedLineItems: input.queriedLineItems }
      : {}),
    summary: input.summary,
    monthlySpend,
    aveInvValueExFuelGst:
      input.aveInvValueExFuelGst !== undefined
        ? Number(input.aveInvValueExFuelGst)
        : deriveAveInvValueExFuelGst(monthlySpend, currentFuelSurchargeRate),
    surchargeBilledEst:
      input.surchargeBilledEst !== undefined
        ? Number(input.surchargeBilledEst)
        : deriveSurchargeBilledEst(
            input.aveInvValueExFuelGst !== undefined
              ? Number(input.aveInvValueExFuelGst)
              : deriveAveInvValueExFuelGst(monthlySpend, currentFuelSurchargeRate),
            currentFuelSurchargeRate
          ),
    firstCustomerContactAt: input.firstCustomerContactAt || nowIso,
    ppPic: input.ppPic?.trim() || input.loggedBy,
    ...(input.nextStepComments?.trim()
      ? { nextStepComments: input.nextStepComments.trim() }
      : {}),
    ...(input.emailThreadUrl?.trim()
      ? { emailThreadUrl: input.emailThreadUrl.trim() }
      : {}),
    isHighValue500Plus: sarahEval.isHighValue500Plus,
    currentFuelSurchargeRate,
    offeredFuelSurchargeRate,
    discountPercentagePoints: Number(
      Math.max(0, currentFuelSurchargeRate - offeredFuelSurchargeRate).toFixed(1)
    ),
    status: initialStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    straightToSarahReasons: sarahEval.reasons,
    isStraightToSarah: sarahEval.isStraightToSarah,
    sarahFollowUpAttempts: [],
    currentHandler: input.loggedBy,
    ...(initialStatus === 'resolved_full_rate'
      ? { resolvedAt: nowIso, closedAt: nowIso, closedBy: input.loggedBy }
      : {}),
    loggedBy: input.loggedBy,
    ...(input.loggedByUid ? { loggedByUid: input.loggedByUid } : {}),
    ...(input.loggedByEmail ? { loggedByEmail: input.loggedByEmail } : {}),
    ...(Array.isArray(input.proofAttachments) && input.proofAttachments.length > 0
      ? { proofAttachments: input.proofAttachments }
      : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
    timeline,
  };

  const docRef = await adminDb.collection(COLLECTION).add(docPayload);
  let created: AccountsEnquiry = { id: docRef.id, ...docPayload };

  await appendLeadActivity(
    resolved.leadId,
    `Accounts Enquiry logged (${input.channel} / ${input.enquiryType}): ${input.summary}`,
    input.loggedBy
  );

  // Handle immediate workflow actions
  if (willEscalateToSarah) {
    created = await escalateEnquiryToSarah(docRef.id, {
      actor: input.loggedBy,
      reasons: sarahEval.reasons,
      notes: input.escalationNotes?.trim() || input.summary,
      assignedCsUserName: input.assignedCsUserName,
      assignedCsUserEmail: input.assignedCsUserEmail,
      keepFinanceFranchiseeChaseOpen: parallelEval.needsFinanceFranchiseeTrack,
      financeChaseReasons: parallelEval.financeChaseReasons,
    });
  } else if (input.immediateAction === 'apply_new_offer') {
    const shouldSendCustomerEmail =
      input.emailOptions?.sendToCustomer === true &&
      Boolean(input.emailOptions?.to?.trim());
    created = await acceptEnquiryOffer(docRef.id, {
      actor: input.loggedBy,
      method: input.channel === 'phone' ? 'phone' : 'email_yes',
      notes: input.summary,
      offeredRate: offeredFuelSurchargeRate,
      sendConfirmationToCustomer: shouldSendCustomerEmail,
      customerEmailOptions: shouldSendCustomerEmail ? input.emailOptions : undefined,
    });
  } else if (
    (input.immediateAction === 'send_standard' || input.immediateAction === 'send_offer') &&
    (input.emailOptions?.to?.trim() || contactEmail)
  ) {
    const resolvedTemplate =
      input.emailOptions?.template ||
      (input.immediateAction === 'send_offer' ? 'offer_22_8' : 'standard_explanation');
    created = await sendEnquiryTemplateEmail(docRef.id, {
      template: resolvedTemplate,
      marketingTemplateId: input.emailOptions?.marketingTemplateId,
      to: input.emailOptions?.to?.trim() || contactEmail,
      cc: input.emailOptions?.cc?.trim() || undefined,
      subject: input.emailOptions?.subject?.trim() || undefined,
      customMessage: input.emailOptions?.customMessage?.trim() || undefined,
      offeredRate: offeredFuelSurchargeRate,
      attachments: input.emailOptions?.attachments,
      actor: input.loggedBy,
    });
    const initialEmailSentAt = created.emailsSent?.[0]?.sentAt || new Date().toISOString();
    await adminDb.collection(COLLECTION).doc(docRef.id).update({ initialEmailSentAt });
    created = { ...created, initialEmailSentAt };
  }

  return created;
}

const BUILTIN_ENQUIRY_TEMPLATES = new Set([
  'standard_explanation',
  'offer_22_8',
  'offer_accepted_confirmation',
]);

async function compileMarketingTemplateForEnquiry(
  templateId: string,
  params: {
    companyName: string;
    contactName: string;
    contactEmail?: string;
    franchisee: string;
    currentRate: number;
    offeredRate: number;
    invoiceNumber?: string;
    invoiceMonth?: string;
    customMessage?: string;
    senderName: string;
    accountManagerName?: string;
    accountManagerEmail?: string;
    leadId?: string;
    acceptUrl?: string;
    declineUrl?: string;
  }
): Promise<{ name: string; subject: string; html: string }> {
  const docSnap = await adminDb.collection('marketing_templates').doc(templateId).get();
  if (!docSnap.exists) {
    throw new Error(`Email template not found in Fuel Surcharge Templates (${templateId})`);
  }
  const data = docSnap.data() || {};
  const rawName = String(data.name || 'Fuel Surcharge Template');
  const rawSubject = String(data.subject || `Fuel Surcharge Enquiry — ${params.companyName}`);
  const rawBody = String(data.body || data.html || data.htmlContent || '');

  const compiled = compileEnquiryEmailContent({
    subject: rawSubject,
    body: rawBody,
    companyName: params.companyName,
    contactName: params.contactName,
    contactEmail: params.contactEmail,
    franchisee: params.franchisee,
    currentRate: params.currentRate,
    offeredRate: params.offeredRate,
    invoiceNumber: params.invoiceNumber,
    invoiceMonth: params.invoiceMonth,
    customMessage: params.customMessage,
    senderName: params.senderName,
    accountManagerName: params.accountManagerName,
    accountManagerEmail: params.accountManagerEmail,
    leadId: params.leadId,
    acceptUrl: params.acceptUrl,
    declineUrl: params.declineUrl,
  });

  return {
    name: rawName,
    subject: compiled.subject,
    html: compiled.html,
  };
}

export async function sendEnquiryTemplateEmail(
  enquiryId: string,
  input: {
    template: string;
    marketingTemplateId?: string;
    to: string;
    cc?: string;
    subject?: string;
    customMessage?: string;
    offeredRate?: number;
    acceptButtonLabel?: string;
    declineButtonLabel?: string;
    attachments?: Array<{ name: string; url: string }>;
    actor: string;
    fromEmail?: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const isBuiltin = BUILTIN_ENQUIRY_TEMPLATES.has(input.template) && !input.marketingTemplateId;
  const campaignTemplateId = input.marketingTemplateId || (!isBuiltin ? input.template : undefined);

  if (input.template === 'offer_22_8' && enquiry.offerSentAt) {
    throw new Error('The reduced rate offer can only be sent once in writing.');
  }

  const effectiveOfferedRate =
    input.offeredRate !== undefined && !Number.isNaN(Number(input.offeredRate))
      ? Number(input.offeredRate)
      : enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  const offerResponseToken =
    enquiry.offerResponseToken ||
    (input.template === 'offer_22_8' || Boolean(campaignTemplateId)
      ? randomUUID()
      : undefined);

  const appBaseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'https://prospectplus.mailplus.com.au';

  const acceptUrl = offerResponseToken
    ? `${appBaseUrl.replace(/\/$/, '')}/surcharge-offer/${offerResponseToken}?decision=accept`
    : undefined;
  const declineUrl = offerResponseToken
    ? `${appBaseUrl.replace(/\/$/, '')}/surcharge-offer/${offerResponseToken}?decision=decline`
    : undefined;

  const emailParams = {
    companyName: enquiry.companyName,
    contactName: enquiry.contactName,
    currentRate: enquiry.currentFuelSurchargeRate,
    offeredRate: effectiveOfferedRate,
    invoiceNumber: enquiry.invoiceNumber,
    customMessage: input.customMessage,
    senderName: input.actor,
    acceptUrl,
    declineUrl,
    acceptButtonLabel: input.acceptButtonLabel,
    declineButtonLabel: input.declineButtonLabel,
  };

  let html = '';
  let compiledTemplateName = '';
  let compiledTemplateSubject = '';

  const refDate = enquiry.firstCustomerContactAt || enquiry.createdAt;
  const parsedRefDate = refDate ? new Date(refDate) : null;
  const invoiceMonth =
    parsedRefDate && !Number.isNaN(parsedRefDate.getTime())
      ? parsedRefDate.toLocaleDateString('en-AU', { month: 'long' })
      : undefined;

  if (campaignTemplateId) {
    const compiled = await compileMarketingTemplateForEnquiry(campaignTemplateId, {
      ...emailParams,
      contactEmail: enquiry.contactEmail,
      franchisee: enquiry.franchisee,
      invoiceMonth,
      accountManagerName: enquiry.accountManager,
      accountManagerEmail: enquiry.accountManagerEmail,
      leadId: enquiry.leadId,
    });
    html = compiled.html;
    compiledTemplateName = compiled.name;
    compiledTemplateSubject = compiled.subject;
  } else if (input.template === 'standard_explanation') {
    html = buildStandardExplanationEmailHtml(emailParams);
  } else if (input.template === 'offer_22_8') {
    html = buildOffer228EmailHtml(emailParams);
  } else {
    html = buildOfferAcceptedConfirmationEmailHtml(emailParams);
  }

  const rawCustomSubject = input.subject?.trim();
  const resolvedCustomSubject = rawCustomSubject
    ? compileEnquiryEmailContent({
        subject: rawCustomSubject,
        companyName: enquiry.companyName,
        contactName: enquiry.contactName,
        contactEmail: enquiry.contactEmail,
        franchisee: enquiry.franchisee,
        currentRate: enquiry.currentFuelSurchargeRate,
        offeredRate: effectiveOfferedRate,
        invoiceNumber: enquiry.invoiceNumber,
        customMessage: input.customMessage,
        senderName: input.actor,
        accountManagerName: enquiry.accountManager,
        accountManagerEmail: enquiry.accountManagerEmail,
        leadId: enquiry.leadId,
      }).subject
    : '';

  const subject =
    resolvedCustomSubject ||
    compiledTemplateSubject ||
    getDefaultEmailSubject(
      (isBuiltin ? input.template : 'standard_explanation') as
        | 'standard_explanation'
        | 'offer_22_8'
        | 'offer_accepted_confirmation',
      enquiry.companyName,
      effectiveOfferedRate
    );

  const sendRes = await sendPhysicalEmail({
    to: input.to,
    cc: input.cc,
    subject,
    html,
    leadId: enquiry.leadId,
    customFrom: resolveSenderFromEmail(input.fromEmail, input.actor),
    attachments: input.attachments,
    campaignId: 'fuel_surcharge_templates',
    campaignName: 'Fuel Surcharge Templates',
    trackingCategory: 'accounts_enquiry',
  });

  if (!sendRes.success) {
    throw new Error(sendRes.error || 'Failed to send email');
  }

  const nowIso = new Date().toISOString();
  const nextStatus: AccountsEnquiryStatus =
    input.template === 'offer_22_8'
      ? 'offer_sent'
      : input.template === 'offer_accepted_confirmation'
        ? 'offer_applied'
        : enquiry.status === 'logged_not_actioned'
          ? 'logged_explaining'
          : enquiry.status;

  const meta = getStatusMetadata(nextStatus, enquiry.sarahFollowUpAttempts.length);

  const templateLabel =
    compiledTemplateName ||
    (input.template === 'standard_explanation'
      ? 'Standard Explanation'
      : input.template === 'offer_22_8'
        ? `Reduced Rate Offer (${effectiveOfferedRate}%)`
        : 'Offer Accepted Confirmation');

  const newEmailLog: AccountsEnquiryEmailLog = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    template: input.template,
    ...(campaignTemplateId ? { marketingTemplateId: campaignTemplateId } : {}),
    templateLabel,
    campaignName: 'Fuel Surcharge Templates',
    to: input.to,
    subject,
    sentAt: nowIso,
    sentBy: input.actor,
  };

  const updates: Partial<AccountsEnquiry> = {
    status: nextStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    currentHandler: input.actor,
    ...(!enquiry.firstAccountsReplyAt ? { firstAccountsReplyAt: nowIso } : {}),
    offeredFuelSurchargeRate: effectiveOfferedRate,
    discountPercentagePoints: Number(
      Math.max(0, enquiry.currentFuelSurchargeRate - effectiveOfferedRate).toFixed(1)
    ),
    updatedAt: nowIso,
    emailsSent: [...(enquiry.emailsSent || []), newEmailLog],
    ...(input.template === 'standard_explanation' ? { standardTemplateSentAt: nowIso } : {}),
    ...(input.template === 'offer_22_8'
      ? { offerSentAt: nowIso, offerResponseToken }
      : offerResponseToken && offerResponseToken !== enquiry.offerResponseToken
        ? { offerResponseToken }
        : {}),
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Sent email template: ${input.template}`,
        input.actor,
        `To: ${input.to} | Subject: ${subject}`
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Accounts sent "${subject}" email to ${input.to}`,
    input.actor,
    {
      type: 'Email',
      targetCollection: enquiry.targetCollection,
      extra: {
        enquiryId,
        to: input.to,
        subject,
        template: input.template,
      },
    }
  );

  return { ...enquiry, ...updates };
}

export async function acceptEnquiryOffer(
  enquiryId: string,
  input: {
    actor: string;
    fromEmail?: string;
    method?: 'email_yes' | 'phone' | 'franchisee_honoured';
    notes?: string;
    offeredRate?: number;
    respondedAt?: string;
    sendConfirmationToCustomer?: boolean;
    customerEmailOptions?: CustomerResolutionEmailOptions;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = input.respondedAt || new Date().toISOString();
  const targetRate =
    input.offeredRate !== undefined && !Number.isNaN(Number(input.offeredRate))
      ? Number(input.offeredRate)
      : enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  // 1. Update company & lead fuel surcharge rate in Firestore (`companies` & `leads`)
  if (enquiry.leadId) {
    const rateUpdatePayload = {
      serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
      serviceFuelSurchargeValue: targetRate,
      fixedFuelSurcharge: targetRate > 0,
      fuelSurchargeUpdatedAt: nowIso,
      fuelSurchargeUpdatedBy: input.actor,
      fuelSurchargeOfferDecision: 'accepted',
      fuelSurchargeOfferRespondedAt: nowIso,
    };

    const compRef = adminDb.collection('companies').doc(enquiry.leadId);
    const leadRef = adminDb.collection('leads').doc(enquiry.leadId);
    const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

    await Promise.all([
      compSnap.exists ? compRef.update(rateUpdatePayload) : Promise.resolve(),
      leadSnap.exists ? leadRef.update(rateUpdatePayload) : Promise.resolve(),
    ]);

    if (compSnap.exists) {
      await recordCustomerFuelSurchargeChange({
        companyId: enquiry.leadId,
        serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
        serviceFuelSurchargeValue: targetRate,
        source: 'accounts_enquiry',
        reason: `Accounts enquiry ${enquiryId} (${input.method || 'accepted'})`,
        updatedBy: input.actor,
      });
    }

    // Update any matching invoice_templates doc
    const tplSnap = await adminDb
      .collection('invoice_templates')
      .where('companyId', '==', enquiry.leadId)
      .get();
    for (const tplDoc of tplSnap.docs) {
      await tplDoc.ref.update({
        fuelSurchargePercent: targetRate,
        updatedAt: nowIso,
      });
    }

    // Sync updated fuel surcharge to NetSuite (Script 1900)
    const customerRecord = compSnap.exists ? compSnap.data() : leadSnap.exists ? leadSnap.data() : undefined;
    try {
      await sendCompanyCustomerUpdateToNetSuite({
        internalId: customerRecord?.netsuiteId || enquiry.netsuiteId || enquiry.leadId,
        companyName: customerRecord?.companyName || enquiry.companyName,
        email: customerRecord?.customerServiceEmail || enquiry.contactEmail || '',
        serviceEmail: customerRecord?.customerServiceEmail || enquiry.contactEmail || '',
        accountsEmail: customerRecord?.customerEmail || '',
        phone: customerRecord?.customerPhone || enquiry.contactPhone || '',
        accountsPhone: customerRecord?.accountsPhone || '',
        website: customerRecord?.websiteUrl || '',
        industry: customerRecord?.industryCategory || '',
        franchiseeId: customerRecord?.franchisee_id || customerRecord?.franchiseeId || '',
        prospectPlusId: enquiry.leadId,
        abn: customerRecord?.abn || '',
        serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
        serviceFuelSurchargeValue: targetRate,
        userEmail: input.actor?.includes('@') ? input.actor : undefined,
      });
    } catch (nsErr) {
      console.warn('[AccountsEnquiry] Failed to sync fuel surcharge update to NetSuite 1900:', nsErr);
    }
  }

  const newEmailLogs: AccountsEnquiryEmailLog[] = [];

  // 2. Send confirmation email to customer if email exists & requested
  const customerTo = input.customerEmailOptions?.to?.trim() || enquiry.contactEmail;
  if (input.sendConfirmationToCustomer !== false && customerTo) {
    const emailLog = await sendEnquiryCustomerResolutionEmail({
      enquiry,
      to: customerTo,
      actor: input.actor,
      fromEmail: input.fromEmail,
      rateForEmail: targetRate,
      nowIso,
      defaultTemplate: 'offer_accepted_confirmation',
      options: input.customerEmailOptions,
    });
    newEmailLogs.push(emailLog);
  }

  // 3. Notify relevant staff (Accounts + Account Manager + Sarah if escalated)
  const staffRecipients = new Set<string>([ACCOUNTS_STAFF_EMAIL]);
  if (enquiry.accountManagerEmail) staffRecipients.add(enquiry.accountManagerEmail);
  if (enquiry.sarahFollowUpAttempts.length > 0 || enquiry.owner === 'Sarah') {
    staffRecipients.add(SARAH_EMAIL);
  }

  const updatedEnquiryForEmail: AccountsEnquiry = {
    ...enquiry,
    offeredFuelSurchargeRate: targetRate,
    discountPercentagePoints: Number(
      Math.max(0, enquiry.currentFuelSurchargeRate - targetRate).toFixed(1)
    ),
  };

  const staffSubject = `Rate Updated (${targetRate}%): ${enquiry.companyName}`;
  const staffTo = Array.from(staffRecipients).join(', ');
  await sendPhysicalEmail({
    to: staffTo,
    subject: staffSubject,
    html: buildStaffRateUpdatedEmailHtml(updatedEnquiryForEmail, input.actor),
    leadId: enquiry.leadId,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    skipTracking: true,
  });
  newEmailLogs.push({
    id: `${Date.now()}-staff`,
    template: 'staff_rate_updated',
    templateLabel: 'Staff Rate Updated Notification',
    to: staffTo,
    subject: staffSubject,
    sentAt: nowIso,
    sentBy: input.actor,
  });

  // 4. Notify IT Team (mailplusit@mailplus.com.au) CC'ing the confirming user to update rate in P+ company profile
  const appBaseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'https://prospectplus.mailplus.com.au';
  const companyProfileUrl = enquiry.leadId
    ? `${appBaseUrl.replace(/\/$/, '')}/companies/${enquiry.leadId}`
    : undefined;
  const senderFrom = resolveSenderFromEmail(input.fromEmail, input.actor);
  const angleMatch = senderFrom.match(/<([^>]+)>/);
  const confirmingUserEmail = (angleMatch ? angleMatch[1] : senderFrom).trim();
  const itCc =
    confirmingUserEmail && confirmingUserEmail.toLowerCase() !== IT_TEAM_EMAIL
      ? confirmingUserEmail
      : undefined;
  const itSubject = `P+ Company Profile Fuel Surcharge Update (${targetRate}%): ${enquiry.companyName}`;

  await sendPhysicalEmail({
    to: IT_TEAM_EMAIL,
    cc: itCc,
    subject: itSubject,
    html: buildItTeamRateUpdateEmailHtml({
      enquiry: updatedEnquiryForEmail,
      newRate: targetRate,
      confirmedBy: input.actor,
      companyProfileUrl,
    }),
    leadId: enquiry.leadId,
    customFrom: senderFrom,
    skipTracking: true,
  });
  newEmailLogs.push({
    id: `${Date.now()}-it-team`,
    template: 'it_team_rate_update',
    templateLabel: 'IT Team Rate Update Notification',
    to: IT_TEAM_EMAIL,
    subject: itSubject,
    sentAt: nowIso,
    sentBy: input.actor,
  });

  const meta = getStatusMetadata('offer_applied');
  const updates: Partial<AccountsEnquiry> = {
    status: 'offer_applied',
    owner: meta.owner,
    colorCode: meta.colorCode,
    currentHandler: input.actor,
    closedBy: input.actor,
    closedAt: nowIso,
    offeredFuelSurchargeRate: targetRate,
    finalSurchargeRate: targetRate,
    ...(!enquiry.firstAccountsReplyAt ? { firstAccountsReplyAt: nowIso } : {}),
    discountPercentagePoints: updatedEnquiryForEmail.discountPercentagePoints,
    offerDecision: 'accepted',
    offerRespondedAt: nowIso,
    offerAcceptedAt: nowIso,
    offerAcceptedMethod: input.method || 'email_yes',
    ...(input.notes ? { offerAcceptedNotes: input.notes } : {}),
    rateUpdatedAt: nowIso,
    staffNotifiedAt: nowIso,
    resolvedAt: nowIso,
    updatedAt: nowIso,
    emailsSent: [...(enquiry.emailsSent || []), ...newEmailLogs],
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Customer accepted ${targetRate}% offer — rate updated & staff notified`,
        input.actor,
        input.notes
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Fuel surcharge updated to ${targetRate}% after customer acceptance. Staff notified.`,
    input.actor
  );

  return { ...enquiry, ...updates };
}

export async function escalateEnquiryToSarah(
  enquiryId: string,
  input: {
    actor: string;
    reasons?: StraightToSarahReason[];
    notes?: string;
    assignedCsUserName?: string;
    assignedCsUserEmail?: string;
    respondedAt?: string;
    isDeclinedOffer?: boolean;
    keepFinanceFranchiseeChaseOpen?: boolean;
    financeChaseReasons?: string[];
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = input.respondedAt || new Date().toISOString();
  const cancellationDate = nowIso.split('T')[0];

  const mergedReasons = Array.from(
    new Set([...(enquiry.straightToSarahReasons || []), ...(input.reasons || [])])
  );

  const assignedCsUserName = input.assignedCsUserName?.trim() || 'Sarah Hart';
  const assignedCsUserEmail = input.assignedCsUserEmail?.trim().toLowerCase() || SARAH_EMAIL;

  const isServiceChangeOnly =
    mergedReasons.includes('request_service_change') &&
    !mergedReasons.includes('request_cancellation') &&
    !mergedReasons.includes('cancelling');
  const requestType: 'change_of_service' | 'cancellation' = isServiceChangeOnly
    ? 'change_of_service'
    : 'cancellation';

  // Update company/lead flags if linked
  let originalServices: any[] = [];
  if (enquiry.leadId) {
    const col = enquiry.targetCollection || 'companies';
    const ref = adminDb.collection(col).doc(enquiry.leadId);
    const snap = await ref.get();
    if (snap.exists) {
      originalServices = (snap.data()?.services as any[]) || [];
      if (requestType === 'cancellation') {
        await ref.update({
          bucket: 'customer_success',
          cancellationRequested: true,
          cancellationReason: 'Fuel Surcharge / Invoicing Enquiry',
          cancellationTheme: 'Pricing / Surcharge',
          cancellationNotes: input.notes || enquiry.summary,
          cancellationdate: cancellationDate,
          cancellationCategory: 'Accounts Escalation',
          ...(input.isDeclinedOffer
            ? {
              fuelSurchargeOfferDecision: 'declined',
              fuelSurchargeOfferRespondedAt: nowIso,
            }
            : {}),
        });
      } else {
        await ref.update({
          bucket: 'customer_success',
          serviceChangeRequested: true,
          lastServiceChangeRequestDate: nowIso,
          ...(input.isDeclinedOffer
            ? {
              fuelSurchargeOfferDecision: 'declined',
              fuelSurchargeOfferRespondedAt: nowIso,
            }
            : {}),
        });
      }
    }
  }

  const mappedProofAttachments = (enquiry.proofAttachments || []).map((att) => ({
    name: att.name,
    url: att.url,
    ...(att.size !== undefined ? { size: att.size } : {}),
    ...(att.type ? { type: att.type } : {}),
    uploadedAt: att.uploadedAt,
  }));

  // Feed directly into `cs_requests` collection (so it appears on the CS Requests page)
  let csRequestDocId = enquiry.csRequestDocId || '';
  if (!csRequestDocId) {
    const csMultiInfo = enquiry.leadId
      ? await resolveVerifiedMultiCustomerInfo(enquiry.leadId).catch(() => ({ isMultiCustomer: false as const, role: undefined, parentCompanyId: undefined, parentCompanyName: undefined }))
      : { isMultiCustomer: false as const, role: undefined, parentCompanyId: undefined, parentCompanyName: undefined };
    const csReqDoc = await adminDb.collection('cs_requests').add({
      source: 'accounts_enquiries',
      requestType,
      leadId: enquiry.leadId || '',
      franchisee: enquiry.franchisee || 'Unassigned',
      prospectPlusId: enquiry.leadId || '',
      netsuiteId: enquiry.netsuiteId || '',
      companyName: enquiry.companyName,
      ...(csMultiInfo.isMultiCustomer
        ? {
            isMultiCustomer: true,
            ...(csMultiInfo.role ? { multiCustomerRole: csMultiInfo.role } : {}),
            ...(csMultiInfo.parentCompanyId ? { parentCompanyId: csMultiInfo.parentCompanyId } : {}),
            ...(csMultiInfo.parentCompanyName ? { parentCompanyName: csMultiInfo.parentCompanyName } : {}),
          }
        : {}),
      contactName: enquiry.contactName || '',
      requestedBy: enquiry.contactName || 'Customer',
      capturedBy: input.actor,
      contactEmail: enquiry.contactEmail || '',
      contactPhone: enquiry.contactPhone || '',
      requestedDate: nowIso,
      ...(requestType === 'change_of_service'
        ? {
          serviceChangeCategories: ['Accounts / Fuel Surcharge Enquiry'],
          requestedServices: originalServices,
          effectiveDate: cancellationDate,
        }
        : {
          cancellationTheme: 'Pricing / Fuel Surcharge',
          cancellationWhy: mergedReasons.join(', ') || 'Declined surcharge offer',
          cancellationReason: 'Fuel Surcharge / Invoicing Dispute',
          cancellationDate,
          trueServiceCancellationDate: cancellationDate,
        }),
      attachments: mappedProofAttachments,
      notes: input.notes || enquiry.summary,
      status: 'Pending',
      originalServices,
      processedBy: input.actor,
      assignedTo: assignedCsUserName,
      assignedToEmail: assignedCsUserEmail,
      collectionName: enquiry.targetCollection || 'companies',
      sourceEnquiryId: enquiryId,
      createdAt: FieldValue.serverTimestamp(),
    });
    csRequestDocId = csReqDoc.id;
  } else if (mappedProofAttachments.length > 0) {
    try {
      await adminDb.collection('cs_requests').doc(csRequestDocId).update({
        attachments: mappedProofAttachments,
      });
    } catch {
      // ignore if cs_request doc was deleted
    }
  }

  // Mirror into `cancellations` collection if requestType === 'cancellation'
  let cancellationDocId = enquiry.cancellationDocId || '';
  if (requestType === 'cancellation' && !cancellationDocId) {
    if (enquiry.leadId) {
      const existing = await adminDb
        .collection('cancellations')
        .where('leadId', '==', enquiry.leadId)
        .where('status', '==', 'Pending')
        .limit(1)
        .get();
      if (!existing.empty) {
        cancellationDocId = existing.docs[0].id;
      }
    }

    if (!cancellationDocId) {
      const cancelDoc = await adminDb.collection('cancellations').add({
        source: 'accounts_enquiries',
        leadId: enquiry.leadId || '',
        franchisee: enquiry.franchisee || 'Unassigned',
        netsuiteId: enquiry.netsuiteId || '',
        companyName: enquiry.companyName,
        contactName: enquiry.contactName || '',
        requestedBy: enquiry.contactName || 'Customer',
        capturedBy: input.actor,
        contactEmail: enquiry.contactEmail || '',
        contactPhone: enquiry.contactPhone || '',
        requestedDate: nowIso,
        cancellationDate,
        trueServiceCancellationDate: cancellationDate,
        cancellationTheme: 'Pricing / Fuel Surcharge',
        cancellationWhy: mergedReasons.join(', ') || 'Declined surcharge offer',
        cancellationReason: 'Fuel Surcharge / Invoicing Dispute',
        cancellationNotes: input.notes || enquiry.summary,
        attachments: mappedProofAttachments,
        processedBy: input.actor,
        status: 'Pending',
        sourceEnquiryId: enquiryId,
        createdAt: FieldValue.serverTimestamp(),
      });
      cancellationDocId = cancelDoc.id;
    }
  }

  // Notify Sarah & Alex via existing CS Request notification email
  try {
    await sendCSRequestNotificationEmail({
      requestType,
      leadId: enquiry.leadId,
      prospectPlusId: enquiry.leadId,
      netsuiteId: enquiry.netsuiteId || '',
      companyName: enquiry.companyName,
      contactName: enquiry.contactName,
      requestedBy: enquiry.contactName || 'Customer',
      capturedBy: input.actor,
      contactEmail: enquiry.contactEmail,
      contactPhone: enquiry.contactPhone,
      ...(requestType === 'change_of_service'
        ? {
          serviceChangeCategories: ['Accounts / Fuel Surcharge Enquiry'],
          requestedServices: originalServices,
          effectiveDate: cancellationDate,
          notes: input.notes || enquiry.summary,
        }
        : {
          cancellationTheme: 'Pricing / Fuel Surcharge',
          cancellationWhy: mergedReasons.join(', ') || 'Escalated from Accounts Enquiries',
          cancellationReason: 'Fuel Surcharge / Invoicing Enquiry',
          cancellationNotes: input.notes || enquiry.summary,
          cancellationDate,
          trueServiceCancellationDate: cancellationDate,
        }),
      processedBy: input.actor,
      enquiryType: ENQUIRY_TYPE_LABELS[enquiry.enquiryType] || enquiry.enquiryType,
      subjectPrefix: '[Accounts Escalation]',
      to: assignedCsUserEmail,
    });
  } catch (err) {
    console.error('[AccountsEnquiry] Failed to send Customer Success email:', err);
  }

  const meta = getStatusMetadata('sarah_cancellation_risk');
  const nextCsTrack: CsTrackState = {
    enabled: true,
    status: enquiry.csTrack?.status === 'resolved' ? 'resolved' : 'pending',
    assignedToName: assignedCsUserName,
    assignedToEmail: assignedCsUserEmail,
    reasons: mergedReasons,
  };
  const existingFinanceTrack = enquiry.financeFranchiseeTrack;
  const shouldKeepFinanceOpen =
    Boolean(input.keepFinanceFranchiseeChaseOpen) ||
    Boolean(existingFinanceTrack?.enabled && existingFinanceTrack.status !== 'resolved');
  const nextFinanceTrack: FinanceFranchiseeTrackState | undefined = shouldKeepFinanceOpen
    ? {
        enabled: true,
        status:
          existingFinanceTrack?.status && existingFinanceTrack.status !== 'not_required'
            ? existingFinanceTrack.status
            : 'pending_chase',
        reasons:
          input.financeChaseReasons && input.financeChaseReasons.length > 0
            ? input.financeChaseReasons
            : existingFinanceTrack?.reasons || [],
        notes: existingFinanceTrack?.notes,
      }
    : existingFinanceTrack;

  const updates: Partial<AccountsEnquiry> = {
    status: 'sarah_cancellation_risk',
    owner: meta.owner,
    colorCode: meta.colorCode,
    straightToSarahReasons: mergedReasons,
    isStraightToSarah: enquiry.isStraightToSarah || mergedReasons.length > 0,
    csTrack: nextCsTrack,
    ...(nextFinanceTrack ? { financeFranchiseeTrack: nextFinanceTrack } : {}),
    isParallelOwnership:
      nextCsTrack.enabled &&
      nextCsTrack.status !== 'resolved' &&
      Boolean(nextFinanceTrack?.enabled && nextFinanceTrack.status !== 'resolved'),
    csRequestDocId,
    assignedCsUserName,
    assignedCsUserEmail,
    currentHandler: assignedCsUserName,
    previousState: {
      status: enquiry.status,
      owner: enquiry.owner,
      colorCode: enquiry.colorCode,
      ...(enquiry.currentHandler ? { currentHandler: enquiry.currentHandler } : {}),
      ...(enquiry.isParallelOwnership !== undefined
        ? { isParallelOwnership: enquiry.isParallelOwnership }
        : {}),
      ...(enquiry.csTrack ? { csTrack: enquiry.csTrack } : {}),
      ...(enquiry.financeFranchiseeTrack
        ? { financeFranchiseeTrack: enquiry.financeFranchiseeTrack }
        : {}),
      actionLabel: `Escalated to ${assignedCsUserName}`,
      savedAt: nowIso,
    },
    ...(input.isDeclinedOffer
      ? {
        offerDecision: 'declined' as const,
        offerRespondedAt: nowIso,
        offerDeclinedAt: nowIso,
      }
      : {}),
    ...(cancellationDocId ? { cancellationDocId } : {}),
    cancellationRaisedAt: nowIso,
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        requestType === 'change_of_service'
          ? `Service Change request raised to ${assignedCsUserName}`
          : `Cancellation request raised to ${assignedCsUserName}`,
        input.actor,
        input.notes || `Reasons: ${mergedReasons.join(', ') || 'Declined offer'}`
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Accounts enquiry escalated to Sarah (Cancellation Risk). Ticket ID: ${cancellationDocId}`,
    input.actor
  );

  return { ...enquiry, ...updates };
}

export async function recordEnquiryFollowUp(
  enquiryId: string,
  input: {
    stage: 'sarah' | 'franchisee' | 'franchisee_chase';
    method?: 'phone' | 'email' | 'sms';
    outcome?: SarahFollowUpOutcome | 'offer_honoured' | 'declined' | 'chased';
    notes?: string;
    actor: string;
    actorEmail?: string;
    phoneNumber?: string;
    telephonyProvider?: string;
    franchiseeId?: string;
    franchiseeName?: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();

  if (input.stage === 'franchisee_chase') {
    const method: 'phone' | 'email' | 'sms' = input.method || 'phone';
    const existingLogs = Array.isArray(enquiry.franchiseeChaseLogs)
      ? enquiry.franchiseeChaseLogs
      : [];
    const newLog: FranchiseeChaseLog = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      chasedAt: nowIso,
      chasedBy: input.actor,
      method,
      ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    };
    const updatedLogs = [...existingLogs, newLog];
    const nextFinanceTrack: FinanceFranchiseeTrackState | undefined =
      enquiry.financeFranchiseeTrack?.enabled && enquiry.financeFranchiseeTrack.status !== 'resolved'
        ? {
            ...enquiry.financeFranchiseeTrack,
            status: 'chasing_franchisee',
          }
        : enquiry.financeFranchiseeTrack;
    const updates: Partial<AccountsEnquiry> = {
      franchiseeChaseLogs: updatedLogs,
      franchiseeChaseCount: updatedLogs.length,
      lastFranchiseeChasedAt: nowIso,
      ...(nextFinanceTrack ? { financeFranchiseeTrack: nextFinanceTrack } : {}),
      updatedAt: nowIso,
      timeline: [
        ...enquiry.timeline,
        createTimelineEntry(
          `Franchisee chased via ${method.toUpperCase()} (#${updatedLogs.length})`,
          input.actor,
          input.notes?.trim()
        ),
      ],
    };
    await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
    await appendLeadActivity(
      enquiry.leadId,
      input.notes?.trim()
        ? `Franchisee (${input.franchiseeName || enquiry.franchisee}) chased via ${method.toUpperCase()}: ${input.notes.trim()}`
        : `Franchisee (${input.franchiseeName || enquiry.franchisee}) chased via ${method.toUpperCase()} for accounts enquiry`,
      input.actor,
      {
        type: method === 'phone' ? 'Call' : method === 'email' ? 'Email' : 'Note',
        targetCollection: enquiry.targetCollection,
        extra: {
          enquiryId,
          ...(input.actorEmail ? { email: input.actorEmail } : {}),
          ...(method === 'phone'
            ? {
                callTargetType: 'franchisee',
                ...(input.phoneNumber ? { phoneNumber: input.phoneNumber } : {}),
                ...(input.telephonyProvider
                  ? {
                      telephonyProvider: input.telephonyProvider,
                      telephonyStatus: 'initiated',
                      ...(input.telephonyProvider === 'aircall'
                        ? { aircallStatus: 'initiated' }
                        : {}),
                    }
                  : {}),
                ...(input.franchiseeId ? { franchiseeId: input.franchiseeId } : {}),
                ...(input.franchiseeName || enquiry.franchisee
                  ? { franchiseeName: input.franchiseeName || enquiry.franchisee }
                  : {}),
              }
            : {}),
        },
      }
    );
    return { ...enquiry, ...updates };
  }

  if (input.stage === 'franchisee') {
    if (input.outcome === 'offer_honoured') {
      return acceptEnquiryOffer(enquiryId, {
        actor: input.actor,
        method: 'franchisee_honoured',
        notes: input.notes || 'Offer honoured by customer at franchisee service visit',
      });
    }
    return escalateEnquiryToSarah(enquiryId, {
      actor: input.actor,
      notes: input.notes || 'Customer declined offer during franchisee follow-up',
    });
  }

  // Sarah's 3-attempt follow-up tracker
  if (input.outcome === 'accepted') {
    return acceptEnquiryOffer(enquiryId, {
      actor: input.actor,
      method: 'phone',
      notes: input.notes || 'Customer accepted 22.8% offer during Sarah follow-up',
    });
  }

  if (input.outcome === 'declined') {
    return escalateEnquiryToSarah(enquiryId, {
      actor: input.actor,
      notes: input.notes || 'Customer declined offer during Sarah follow-up',
    });
  }

  const nextAttemptNum = Math.min(enquiry.sarahFollowUpAttempts.length + 1, 3) as 1 | 2 | 3;
  const newAttempt: SarahFollowUpAttempt = {
    attemptNumber: nextAttemptNum,
    attemptedAt: nowIso,
    method: input.method === 'email' ? 'email' : 'phone',
    outcome: input.outcome as SarahFollowUpOutcome,
    ...(input.notes ? { notes: input.notes } : {}),
    loggedBy: input.actor,
  };

  const updatedAttempts = [...enquiry.sarahFollowUpAttempts, newAttempt];
  const moveToFranchisee = updatedAttempts.length >= 3;
  const nextStatus: AccountsEnquiryStatus = moveToFranchisee
    ? 'franchisee_followup'
    : 'sarah_followup';
  const meta = getStatusMetadata(nextStatus, updatedAttempts.length);

  const updates: Partial<AccountsEnquiry> = {
    sarahFollowUpAttempts: updatedAttempts,
    status: nextStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    ...(moveToFranchisee
      ? { franchiseeEscalatedAt: nowIso, franchiseeOutcome: 'pending' }
      : {}),
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Sarah follow-up attempt ${nextAttemptNum}/3 (${input.outcome})`,
        input.actor,
        input.notes
      ),
      ...(moveToFranchisee
        ? [
          createTimelineEntry(
            '3 attempts reached — escalated to Franchisee (raise at next service)',
            input.actor
          ),
        ]
        : []),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `CS follow-up attempt ${nextAttemptNum}/3 (${input.outcome})${input.notes?.trim() ? `: ${input.notes.trim()}` : ''}`,
    input.actor,
    {
      type: input.method === 'email' ? 'Email' : 'Call',
      targetCollection: enquiry.targetCollection,
      extra: { enquiryId },
    }
  );
  return { ...enquiry, ...updates };
}

export async function resolveFranchiseeEmailForEnquiry(
  enquiry: AccountsEnquiry
): Promise<{
  franchiseeEmail: string;
  franchiseeName: string;
  franchiseeContact: string;
  franchiseeMobile: string;
  franchiseeId: string;
}> {
  let franchiseeEmail = enquiry.franchiseeEmail?.trim() || '';
  let franchiseeName = enquiry.franchisee || 'Franchisee';
  let franchiseeContact = '';
  let franchiseeMobile = '';
  let franchiseeId = '';

  if (enquiry.leadId) {
    try {
      const info = await getFranchiseeInfoForLead(enquiry.leadId);
      if (!franchiseeEmail && info.franchiseeEmail) franchiseeEmail = info.franchiseeEmail;
      if (info.franchiseeName) franchiseeName = info.franchiseeName;
      if (info.franchiseeContact) franchiseeContact = info.franchiseeContact;
      if (info.franchiseeMobile) franchiseeMobile = info.franchiseeMobile;
      if (info.franchiseeId) franchiseeId = info.franchiseeId;
    } catch {
      // continue to fallback
    }
  }

  if (
    (!franchiseeEmail || !franchiseeMobile || !franchiseeContact) &&
    enquiry.franchisee &&
    enquiry.franchisee !== 'Unassigned'
  ) {
    const snap = await adminDb
      .collection('franchisees')
      .where('name', '==', enquiry.franchisee)
      .limit(1)
      .get();
    if (!snap.empty) {
      const docSnap = snap.docs[0];
      const data = docSnap.data();
      if (!franchiseeEmail) {
        franchiseeEmail = data?.email || data?.contactEmail || data?.franchiseeEmail || '';
      }
      if (!franchiseeContact) {
        franchiseeContact = data?.mainContact || data?.name || enquiry.franchisee;
      }
      if (!franchiseeMobile) {
        franchiseeMobile =
          data?.mobile || data?.phone || data?.contactNumber || data?.contactPhone || '';
      }
      if (!franchiseeId) {
        franchiseeId = data?.internalId || docSnap.id || '';
      }
    }
  }

  return {
    franchiseeEmail,
    franchiseeName,
    franchiseeContact: franchiseeContact || franchiseeName,
    franchiseeMobile,
    franchiseeId,
  };
}

export async function sendFranchiseeChaseEmail(
  enquiryId: string,
  input: {
    to?: string;
    fromEmail?: string;
    subject: string;
    bodyText: string;
    templateKey?: string;
    attachments?: Array<{ name: string; url: string }>;
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const resolved = await resolveFranchiseeEmailForEnquiry(enquiry);
  const toEmail = input.to?.trim() || resolved.franchiseeEmail;
  if (!toEmail) {
    throw new Error('No email address found for the linked franchisee. Please enter a recipient email.');
  }

  const fromEmail = input.fromEmail?.trim() || ACCOUNTS_STAFF_EMAIL;
  const html = buildFranchiseeChaseEmailHtml({
    franchiseeName: resolved.franchiseeName,
    companyName: enquiry.companyName,
    contactName: enquiry.contactName,
    offeredRate:
      enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
    bodyText: input.bodyText.trim(),
    senderName: input.actor,
  });

  await sendPhysicalEmail({
    to: toEmail,
    subject: input.subject.trim(),
    html,
    customFrom: fromEmail,
    leadId: enquiry.leadId,
    attachments: input.attachments,
    skipTracking: true,
    campaignId: 'accounts_enquiry_franchisee_chase',
    campaignName: 'Accounts Enquiry Franchisee Chase',
    trackingCategory: 'accounts_enquiry',
  });

  const nowIso = new Date().toISOString();
  const existingLogs = Array.isArray(enquiry.franchiseeChaseLogs)
    ? enquiry.franchiseeChaseLogs
    : [];
  const newLog: FranchiseeChaseLog = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    chasedAt: nowIso,
    chasedBy: input.actor,
    method: 'email',
    toEmail,
    fromEmail,
    subject: input.subject.trim(),
    notes: input.bodyText.trim().slice(0, 300),
  };
  const updatedLogs = [...existingLogs, newLog];
  const nextFinanceTrack: FinanceFranchiseeTrackState | undefined =
    enquiry.financeFranchiseeTrack?.enabled && enquiry.financeFranchiseeTrack.status !== 'resolved'
      ? {
          ...enquiry.financeFranchiseeTrack,
          status: 'chasing_franchisee',
        }
      : enquiry.financeFranchiseeTrack;

  const updates: Partial<AccountsEnquiry> = {
    franchiseeEmail: toEmail,
    franchiseeChaseLogs: updatedLogs,
    franchiseeChaseCount: updatedLogs.length,
    lastFranchiseeChasedAt: nowIso,
    ...(nextFinanceTrack ? { financeFranchiseeTrack: nextFinanceTrack } : {}),
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Chased franchisee via email (#${updatedLogs.length})`,
        input.actor,
        `To: ${toEmail} | From: ${fromEmail} | Subject: ${input.subject.trim()}`
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Chased franchisee (${resolved.franchiseeName}) via email (${toEmail}) from ${fromEmail}: "${input.subject.trim()}"`,
    input.actor,
    {
      type: 'Email',
      targetCollection: enquiry.targetCollection,
      extra: {
        enquiryId,
        to: toEmail,
        subject: input.subject.trim(),
        ...(resolved.franchiseeId ? { franchiseeId: resolved.franchiseeId } : {}),
        ...(resolved.franchiseeName ? { franchiseeName: resolved.franchiseeName } : {}),
      },
    }
  );

  return { ...enquiry, ...updates };
}

export async function updateAccountsEnquiryStatus(
  enquiryId: string,
  input: {
    status: AccountsEnquiryStatus;
    notes?: string;
    actor: string;
    fromEmail?: string;
    customerEmailOptions?: CustomerResolutionEmailOptions;
    creditMemoNumber?: string;
    creditMemoId?: string;
    creditIssuedAmount?: number;
    invoiceNumber?: string;
    finalSurchargeRate?: number;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  if (input.status === 'closed_no_change' && !input.notes?.trim()) {
    throw new Error('Notes are required when closing an enquiry without any change.');
  }
  if (input.status === 'closed_credit_issued' && !input.creditMemoNumber?.trim() && !input.notes?.trim()) {
    throw new Error('A credit memo number or resolution note is required when closing with a credit.');
  }

  const nowIso = new Date().toISOString();
  const meta = getStatusMetadata(input.status, enquiry.sarahFollowUpAttempts.length);
  const isFinal = FINAL_CLOSED_STATUSES.includes(input.status);

  if (isFinal && enquiry.csRequestDocId) {
    const csStillPending = await isLinkedCsRequestPending(enquiry.csRequestDocId);
    if (csStillPending) {
      throw new Error(
        'Cannot close this enquiry while its linked CS Request is still Pending. Sarah / Customer Success must process the CS Request first.'
      );
    }
  }

  const emailLogsToAdd: AccountsEnquiryEmailLog[] = [];
  const timelineEntries: AccountsEnquiryTimelineEntry[] = [
    createTimelineEntry(`Status updated to ${meta.label}`, input.actor, input.notes),
  ];

  const customerTo = input.customerEmailOptions?.to?.trim();
  if (customerTo) {
    const emailLog = await sendEnquiryCustomerResolutionEmail({
      enquiry,
      to: customerTo,
      actor: input.actor,
      fromEmail: input.fromEmail,
      rateForEmail: enquiry.currentFuelSurchargeRate ?? DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
      nowIso,
      defaultTemplate: 'standard_explanation',
      defaultSubject: `MailPlus Accounts Enquiry Update — ${enquiry.companyName}`,
      options: input.customerEmailOptions,
    });
    emailLogsToAdd.push(emailLog);
    timelineEntries.push(
      createTimelineEntry(
        `Sent "${emailLog.templateLabel}" email to ${customerTo}`,
        input.actor,
        input.customerEmailOptions?.cc?.trim()
          ? `CC: ${input.customerEmailOptions.cc.trim()} | Subject: ${emailLog.subject}`
          : `Subject: ${emailLog.subject}`
      )
    );
  }

  const updates: Partial<AccountsEnquiry> = {
    status: input.status,
    owner: meta.owner,
    colorCode: meta.colorCode,
    currentHandler: input.actor,
    ...(!enquiry.firstAccountsReplyAt ? { firstAccountsReplyAt: nowIso } : {}),
    ...((input.status === 'resolved_full_rate' ||
      input.status === 'saved' ||
      input.status === 'closed_no_change' ||
      input.status === 'closed_credit_issued') &&
    input.finalSurchargeRate === undefined &&
    enquiry.finalSurchargeRate === undefined &&
    (enquiry.enquiryType === 'fuel_surcharge' ||
      enquiry.enquiryTypes?.includes('fuel_surcharge'))
      ? {
          finalSurchargeRate:
            enquiry.currentFuelSurchargeRate ?? DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
        }
      : input.finalSurchargeRate !== undefined
      ? { finalSurchargeRate: Number(input.finalSurchargeRate) }
      : {}),
    ...(input.status === 'closed_no_change' || input.status === 'closed_credit_issued'
      ? { isParallelOwnership: false }
      : {}),
    ...(input.creditMemoNumber?.trim()
      ? { creditMemoNumber: input.creditMemoNumber.trim() }
      : {}),
    ...(input.creditMemoId?.trim()
      ? { creditMemoId: input.creditMemoId.trim() }
      : {}),
    ...(input.creditIssuedAmount !== undefined && !Number.isNaN(Number(input.creditIssuedAmount))
      ? { creditIssuedAmount: Number(input.creditIssuedAmount) }
      : {}),
    ...(input.invoiceNumber?.trim()
      ? { invoiceNumber: input.invoiceNumber.trim() }
      : {}),
    ...(emailLogsToAdd.length > 0
      ? { emailsSent: [...(enquiry.emailsSent || []), ...emailLogsToAdd] }
      : {}),
    previousState: {
      status: enquiry.status,
      owner: enquiry.owner,
      colorCode: enquiry.colorCode,
      ...(enquiry.currentHandler ? { currentHandler: enquiry.currentHandler } : {}),
      ...(enquiry.isParallelOwnership !== undefined
        ? { isParallelOwnership: enquiry.isParallelOwnership }
        : {}),
      ...(enquiry.csTrack ? { csTrack: enquiry.csTrack } : {}),
      ...(enquiry.financeFranchiseeTrack
        ? { financeFranchiseeTrack: enquiry.financeFranchiseeTrack }
        : {}),
      actionLabel: `Moved to ${meta.label}`,
      savedAt: nowIso,
    },
    ...(isFinal ? { resolvedAt: nowIso, closedAt: nowIso, closedBy: input.actor } : {}),
    updatedAt: nowIso,
    timeline: [...enquiry.timeline, ...timelineEntries],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);

  if (emailLogsToAdd.length > 0) {
    await appendLeadActivity(
      enquiry.leadId,
      `Accounts Enquiry email sent to ${emailLogsToAdd[0].to}: "${emailLogsToAdd[0].subject}"`,
      input.actor,
      {
        type: 'Email',
        targetCollection: enquiry.targetCollection,
        extra: {
          enquiryId,
          to: emailLogsToAdd[0].to,
          subject: emailLogsToAdd[0].subject,
        },
      }
    );
  }
  if (input.notes?.trim()) {
    await appendLeadActivity(
      enquiry.leadId,
      `Accounts Enquiry (${meta.label}): ${input.notes.trim()}`,
      input.actor,
      {
        type: 'Note',
        targetCollection: enquiry.targetCollection,
        extra: { enquiryId },
      }
    );
  }

  // Sync linked cancellation doc if Saved or Cancelled
  if (enquiry.cancellationDocId && (input.status === 'saved' || input.status === 'cancelled')) {
    try {
      await adminDb
        .collection('cancellations')
        .doc(enquiry.cancellationDocId)
        .update({
          status: input.status === 'saved' ? 'Saved' : 'Cancelled',
          updatedAt: FieldValue.serverTimestamp(),
        });
    } catch (err) {
      console.warn('[AccountsEnquiry] Failed to sync cancellation doc status:', err);
    }
  }

  return { ...enquiry, ...updates };
}

export async function deleteAccountsEnquiry(enquiryId: string): Promise<void> {
  const docRef = adminDb.collection(COLLECTION).doc(enquiryId);
  const snap = await docRef.get();
  if (!snap.exists) {
    throw new Error('Enquiry not found');
  }
  await docRef.delete();
}

export async function updateAccountsEnquiryDetails(
  enquiryId: string,
  input: {
    summary?: string;
    invoiceNumber?: string;
    enquiryTypes?: string[];
    note?: string;
    aveInvValueExFuelGst?: number;
    surchargeBilledEst?: number;
    firstCustomerContactAt?: string;
    firstAccountsReplyAt?: string;
    finalSurchargeRate?: number;
    otherMonthlyReduction?: number;
    creditIssuedAmount?: number;
    dateInvoicePaid?: string;
    emailThreadUrl?: string;
    ppPic?: string;
    nextStepComments?: string;
    proofAttachments?: AccountsEnquiryProofAttachment[];
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();
  const nextTypes =
    Array.isArray(input.enquiryTypes) && input.enquiryTypes.length > 0
      ? Array.from(new Set(input.enquiryTypes.map((t) => t.trim()).filter(Boolean)))
      : getEnquiryTypes(enquiry);
  const nextPrimaryType = nextTypes[0] || enquiry.enquiryType;

  let typeConfigs: AccountsEnquiryTypeConfig[] = [];
  try {
    typeConfigs = await listEnquiryTypes(true);
  } catch {
    // ignore
  }

  const csCurrentlyOpen =
    Boolean(enquiry.csTrack?.enabled && enquiry.csTrack.status !== 'resolved') ||
    ['sarah_cancellation_risk', 'sarah_followup'].includes(enquiry.status);
  const parallelEval = evaluateParallelTracks({
    enquiryTypes: nextTypes,
    typeConfigs,
    isSarahEscalated: csCurrentlyOpen,
    enableFinanceChaseAlongsideCs:
      enquiry.financeFranchiseeTrack?.enabled &&
      enquiry.financeFranchiseeTrack.status !== 'resolved',
  });

  const nextFinanceTrack: FinanceFranchiseeTrackState | undefined =
    parallelEval.needsFinanceFranchiseeTrack
      ? enquiry.financeFranchiseeTrack?.enabled
        ? enquiry.financeFranchiseeTrack
        : {
            enabled: true,
            status: 'pending_chase',
            reasons: parallelEval.financeChaseReasons,
          }
      : enquiry.financeFranchiseeTrack;

  const newTimelineEntries: AccountsEnquiryTimelineEntry[] = [];
  if (input.note?.trim()) {
    newTimelineEntries.push(
      createTimelineEntry('Note added', input.actor, input.note.trim())
    );
  }

  const changedFields: string[] = [];
  if (input.summary !== undefined && input.summary.trim() !== enquiry.summary) {
    changedFields.push('summary');
  }
  if (
    input.invoiceNumber !== undefined &&
    input.invoiceNumber.trim() !== (enquiry.invoiceNumber || '')
  ) {
    changedFields.push('invoice #');
  }
  if (
    Array.isArray(input.enquiryTypes) &&
    input.enquiryTypes.length > 0 &&
    JSON.stringify(nextTypes) !== JSON.stringify(getEnquiryTypes(enquiry))
  ) {
    changedFields.push('enquiry types');
  }
  if (Array.isArray(input.proofAttachments)) {
    changedFields.push('proof attachments');
  }
  if (changedFields.length > 0) {
    newTimelineEntries.push(
      createTimelineEntry(
        `Enquiry updated (${changedFields.join(', ')})`,
        input.actor
      )
    );
  }

  const updates: Partial<AccountsEnquiry> = {
    ...(input.summary !== undefined && input.summary.trim()
      ? { summary: input.summary.trim() }
      : {}),
    ...(input.invoiceNumber !== undefined
      ? { invoiceNumber: input.invoiceNumber.trim() }
      : {}),
    ...(input.aveInvValueExFuelGst !== undefined
      ? { aveInvValueExFuelGst: Number(input.aveInvValueExFuelGst) }
      : {}),
    ...(input.surchargeBilledEst !== undefined
      ? { surchargeBilledEst: Number(input.surchargeBilledEst) }
      : {}),
    ...(input.firstCustomerContactAt !== undefined
      ? { firstCustomerContactAt: input.firstCustomerContactAt }
      : {}),
    ...(input.firstAccountsReplyAt !== undefined
      ? { firstAccountsReplyAt: input.firstAccountsReplyAt }
      : {}),
    ...(input.finalSurchargeRate !== undefined
      ? { finalSurchargeRate: Number(input.finalSurchargeRate) }
      : {}),
    ...(input.otherMonthlyReduction !== undefined
      ? { otherMonthlyReduction: Number(input.otherMonthlyReduction) }
      : {}),
    ...(input.creditIssuedAmount !== undefined
      ? { creditIssuedAmount: Number(input.creditIssuedAmount) }
      : {}),
    ...(input.dateInvoicePaid !== undefined
      ? { dateInvoicePaid: input.dateInvoicePaid }
      : {}),
    ...(input.emailThreadUrl !== undefined
      ? { emailThreadUrl: input.emailThreadUrl.trim() }
      : {}),
    ...(input.ppPic !== undefined ? { ppPic: input.ppPic.trim() } : {}),
    ...(input.nextStepComments !== undefined
      ? { nextStepComments: input.nextStepComments.trim() }
      : {}),
    ...(Array.isArray(input.proofAttachments)
      ? { proofAttachments: input.proofAttachments }
      : {}),
    enquiryType: nextPrimaryType,
    enquiryTypes: nextTypes,
    ...(nextFinanceTrack ? { financeFranchiseeTrack: nextFinanceTrack } : {}),
    isParallelOwnership:
      csCurrentlyOpen &&
      Boolean(nextFinanceTrack?.enabled && nextFinanceTrack.status !== 'resolved'),
    updatedAt: nowIso,
    timeline: [...enquiry.timeline, ...newTimelineEntries],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);

  if (Array.isArray(input.proofAttachments)) {
    const syncedAttachments = input.proofAttachments.map((att) => ({
      name: att.name,
      url: att.url,
      ...(att.size !== undefined ? { size: att.size } : {}),
      ...(att.type ? { type: att.type } : {}),
      uploadedAt: att.uploadedAt,
    }));
    if (enquiry.csRequestDocId) {
      await adminDb
        .collection('cs_requests')
        .doc(enquiry.csRequestDocId)
        .update({ attachments: syncedAttachments })
        .catch(() => {});
    }
    if (enquiry.cancellationDocId) {
      await adminDb
        .collection('cancellations')
        .doc(enquiry.cancellationDocId)
        .update({ attachments: syncedAttachments })
        .catch(() => {});
    }
  }

  if (input.note?.trim()) {
    await appendLeadActivity(
      enquiry.leadId,
      `Accounts Enquiry note: ${input.note.trim()}`,
      input.actor,
      {
        type: 'Note',
        targetCollection: enquiry.targetCollection,
        extra: { enquiryId },
      }
    );
  }

  return { ...enquiry, ...updates };
}

/**
 * Syncs Customer Success outcomes (Cancellation, Saved, or Service Change)
 * back to any matching open Accounts Enquiry so reporting stays accurate.
 */
export async function syncCsOutcomeToAccountsEnquiry(input: {
  leadId?: string;
  csRequestDocId?: string;
  cancellationDocId?: string;
  outcome: 'cancelled' | 'saved' | 'service_change' | 'closed_no_change';
  actor: string;
  notes?: string;
  previousMrr?: number;
  newMrr?: number;
  serviceChangeSummary?: string;
  finalSurchargeRate?: number;
}) {
  try {
    const matchedDocs = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

    if (input.csRequestDocId) {
      const snap = await adminDb
        .collection(COLLECTION)
        .where('csRequestDocId', '==', input.csRequestDocId)
        .get();
      snap.docs.forEach((d) => matchedDocs.set(d.id, d));
    }

    if (input.cancellationDocId) {
      const snap = await adminDb
        .collection(COLLECTION)
        .where('cancellationDocId', '==', input.cancellationDocId)
        .get();
      snap.docs.forEach((d) => matchedDocs.set(d.id, d));
    }

    if (matchedDocs.size === 0 && input.leadId) {
      const snap = await adminDb
        .collection(COLLECTION)
        .where('leadId', '==', input.leadId)
        .get();
      snap.docs.forEach((d) => matchedDocs.set(d.id, d));
    }

    const nowIso = new Date().toISOString();

    for (const docSnap of matchedDocs.values()) {
      const enquiry = {
        id: docSnap.id,
        ...(docSnap.data() as Omit<AccountsEnquiry, 'id'>),
      };
      if (!isOpenEnquiry(enquiry)) continue;

      if (enquiry.csRequestDocId && (await isLinkedCsRequestPending(enquiry.csRequestDocId))) {
        continue;
      }

      let nextStatus: AccountsEnquiryStatus = 'saved';
      const isFuelEnquiry =
        enquiry.enquiryType === 'fuel_surcharge' ||
        enquiry.enquiryTypes?.includes('fuel_surcharge');
      const baselineRate =
        enquiry.currentFuelSurchargeRate ?? DEFAULT_CURRENT_FUEL_SURCHARGE_RATE;
      const resolvedFinalRate =
        input.finalSurchargeRate !== undefined
          ? Number(input.finalSurchargeRate)
          : isFuelEnquiry &&
            input.outcome !== 'cancelled' &&
            enquiry.finalSurchargeRate === undefined
          ? baselineRate
          : undefined;

      if (input.outcome === 'cancelled') {
        nextStatus = 'cancelled';
      } else if (input.outcome === 'closed_no_change') {
        nextStatus = 'closed_no_change';
      } else if (input.outcome === 'service_change') {
        const wasCancellationRisk =
          enquiry.straightToSarahReasons?.includes('request_cancellation') ||
          enquiry.straightToSarahReasons?.includes('cancelling') ||
          Boolean(enquiry.cancellationDocId);
        nextStatus = wasCancellationRisk
          ? 'saved_service_change'
          : 'service_change_completed';
      } else if (
        isFuelEnquiry &&
        resolvedFinalRate !== undefined &&
        resolvedFinalRate < baselineRate
      ) {
        nextStatus = 'offer_applied';
      } else {
        nextStatus = 'saved';
      }

      const meta = getStatusMetadata(nextStatus, enquiry.sarahFollowUpAttempts?.length || 0);
      const summaryText =
        input.serviceChangeSummary ||
        (input.previousMrr !== undefined && input.newMrr !== undefined
          ? `MRR $${input.previousMrr.toFixed(2)} -> $${input.newMrr.toFixed(2)}`
          : undefined);

      const nextCsTrack: CsTrackState | undefined = enquiry.csTrack?.enabled
        ? {
            ...enquiry.csTrack,
            status: 'resolved',
            outcome: nextStatus,
            notes: input.notes || enquiry.csTrack.notes,
            resolvedAt: nowIso,
            resolvedBy: input.actor,
          }
        : undefined;

      const nextAmTrack: AmTrackState | undefined = enquiry.amTrack?.enabled
        ? {
            ...enquiry.amTrack,
            status: 'resolved',
            outcome: nextStatus,
            resolvedAt: nowIso,
            resolvedBy: input.actor,
          }
        : undefined;

      const finOpen = Boolean(
        enquiry.financeFranchiseeTrack?.enabled &&
          enquiry.financeFranchiseeTrack.status !== 'resolved'
      );

      if (finOpen) {
        await docSnap.ref.update({
          status: 'franchisee_followup',
          owner: 'Accounts',
          colorCode: 'amber',
          currentHandler: enquiry.loggedBy || 'Accounts Team',
          isParallelOwnership: false,
          ...(nextCsTrack ? { csTrack: nextCsTrack } : {}),
          ...(nextAmTrack ? { amTrack: nextAmTrack } : {}),
          ...(resolvedFinalRate !== undefined
            ? { finalSurchargeRate: resolvedFinalRate }
            : {}),
          updatedAt: nowIso,
          ...(input.outcome === 'service_change'
            ? {
                serviceChangeDetails: {
                  ...(input.previousMrr !== undefined ? { previousMrr: input.previousMrr } : {}),
                  ...(input.newMrr !== undefined ? { newMrr: input.newMrr } : {}),
                  ...(summaryText ? { summary: summaryText } : {}),
                },
                ...(input.previousMrr !== undefined && input.newMrr !== undefined
                  ? { otherMonthlyReduction: Math.max(0, Number((input.previousMrr - input.newMrr).toFixed(2))) }
                  : {}),
              }
            : {}),
          timeline: [
            ...(enquiry.timeline || []),
            createTimelineEntry(
              `Customer Success outcome synced (${meta.label}) — Finance Franchisee Chase still open`,
              input.actor,
              input.notes || summaryText
            ),
          ],
        });
        continue;
      }

      await docSnap.ref.update({
        status: nextStatus,
        owner: meta.owner,
        colorCode: meta.colorCode,
        currentHandler: input.actor,
        isParallelOwnership: false,
        ...(nextCsTrack ? { csTrack: nextCsTrack } : {}),
        ...(nextAmTrack ? { amTrack: nextAmTrack } : {}),
        ...(resolvedFinalRate !== undefined
          ? { finalSurchargeRate: resolvedFinalRate }
          : {}),
        closedBy: input.actor,
        closedAt: nowIso,
        resolvedAt: nowIso,
        updatedAt: nowIso,
        ...(input.outcome === 'service_change'
          ? {
            serviceChangeDetails: {
              ...(input.previousMrr !== undefined ? { previousMrr: input.previousMrr } : {}),
              ...(input.newMrr !== undefined ? { newMrr: input.newMrr } : {}),
              ...(summaryText ? { summary: summaryText } : {}),
            },
            ...(input.previousMrr !== undefined && input.newMrr !== undefined
              ? { otherMonthlyReduction: Math.max(0, Number((input.previousMrr - input.newMrr).toFixed(2))) }
              : {}),
          }
          : {}),
        timeline: [
          ...(enquiry.timeline || []),
          createTimelineEntry(
            `Customer Success outcome synced: ${meta.label}`,
            input.actor,
            input.notes || summaryText
          ),
        ],
      });
    }
  } catch (err) {
    console.warn('[AccountsEnquiry] Failed to sync CS outcome:', err);
  }
}

export async function getWeeklyEnquiriesReport(
  periodStart?: string,
  periodEnd?: string
) {
  const end = periodEnd ? new Date(periodEnd) : new Date();
  const start = periodStart
    ? new Date(periodStart)
    : new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);

  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const startMs = start.getTime();
  const endMs = end.getTime();

  const [enquiries, fsDeliveriesSnap, usersSnap] = await Promise.all([
    listAccountsEnquiries(),
    adminDb
      .collection('campaign_deliveries')
      .where('campaignName', '==', 'Fuel Surcharge Templates')
      .get()
      .catch(() => null),
    adminDb
      .collection('users')
      .get()
      .catch(() => null),
  ]);

  // Fetch customer invoices once per unique lead in the report window to:
  // 1) compute 3-month average monthly spend (Service invoices only for Fuel Surcharge)
  // 2) auto-sync Date Invoice Paid when missing
  const periodEnquiries = enquiries.filter((e) => {
    const ms = new Date(e.createdAt).getTime();
    return !Number.isNaN(ms) && ms >= startMs && ms <= endMs && Boolean(e.leadId);
  });
  if (periodEnquiries.length > 0) {
    const uniqueLeadCols = Array.from(
      new Set(
        periodEnquiries.map((e) => `${e.targetCollection || 'companies'}:${e.leadId}`)
      )
    ).slice(0, 60);
    const invDocsByLead = new Map<string, Array<Record<string, any>>>();
    const invPaidByLead = new Map<string, Map<string, string>>();

    await Promise.all(
      uniqueLeadCols.map(async (key) => {
        const [col, lId] = key.split(':');
        try {
          const snap = await adminDb.collection(col).doc(lId).collection('invoices').get();
          const docs: Array<Record<string, any>> = [];
          const byNum = new Map<string, string>();
          snap.docs.forEach((d) => {
            const data = d.data() || {};
            docs.push(data);
            const statusStr = String(data.status || data.invoiceStatus || '').toLowerCase();
            if (statusStr.includes('paid')) {
              const paidDate =
                data.datePaid || data.paidAt || data.lastModifiedDate || data.updatedAt || '';
              const paidIso =
                typeof paidDate === 'string' && paidDate
                  ? paidDate
                  : paidDate?.toDate
                  ? paidDate.toDate().toISOString()
                  : '';
              if (paidIso) {
                [d.id, data.invoiceDocumentID, data.documentId, data.tranId]
                  .filter(Boolean)
                  .forEach((num) => {
                    byNum.set(String(num).replace(/^#/, '').trim().toUpperCase(), paidIso);
                  });
              }
            }
          });
          invDocsByLead.set(key, docs);
          invPaidByLead.set(key, byNum);
        } catch {
          // ignore
        }
      })
    );

    for (const item of periodEnquiries) {
      const key = `${item.targetCollection || 'companies'}:${item.leadId}`;
      const docs = invDocsByLead.get(key);
      if (docs && docs.length > 0) {
        const isFuel =
          item.enquiryType === 'fuel_surcharge' ||
          item.enquiryTypes?.includes('fuel_surcharge');
        const threeMonthAvg = computeThreeMonthMonthlySpendFromInvoiceDocs(docs, {
          isFuelSurcharge: Boolean(isFuel),
          referenceDateIso: item.createdAt,
        });
        if (threeMonthAvg > 0) {
          item.monthlySpend = threeMonthAvg;
          const prevRate = Number(
            item.currentFuelSurchargeRate || DEFAULT_CURRENT_FUEL_SURCHARGE_RATE
          );
          item.aveInvValueExFuelGst = deriveAveInvValueExFuelGst(threeMonthAvg, prevRate);
        }
      }

      if (!item.dateInvoicePaid && item.invoiceNumber) {
        const invKey = String(item.invoiceNumber || '').replace(/^#/, '').trim().toUpperCase();
        const matchedPaidIso = invPaidByLead.get(key)?.get(invKey);
        if (matchedPaidIso) {
          item.dateInvoicePaid = matchedPaidIso;
        }
      }
    }
  }

  // Enrich fuel surcharge rate, service-change reduction, and CS contact info from linked cs_requests
  const csDataById = new Map<string, Record<string, any>>();
  const csLinkedEnquiries = enquiries.filter((e) => Boolean(e.csRequestDocId));
  if (csLinkedEnquiries.length > 0) {
    try {
      const uniqueCsIds = Array.from(
        new Set(csLinkedEnquiries.map((e) => e.csRequestDocId as string))
      ).slice(0, 100);
      const csRefs = uniqueCsIds.map((id) => adminDb.collection('cs_requests').doc(id));
      const csSnaps = await adminDb.getAll(...csRefs);
      csSnaps.forEach((s) => {
        if (s.exists) csDataById.set(s.id, s.data() || {});
      });

      for (const item of csLinkedEnquiries) {
        const csData = csDataById.get(item.csRequestDocId as string);
        if (!csData) continue;
        if (
          item.finalSurchargeRate === undefined &&
          csData.newFuelSurchargeRate !== undefined &&
          !Number.isNaN(Number(csData.newFuelSurchargeRate))
        ) {
          item.finalSurchargeRate = Number(csData.newFuelSurchargeRate);
        }
        const origMrr =
          csData.originalMRR !== undefined ? Number(csData.originalMRR) : undefined;
        const newMrr = csData.newMRR !== undefined ? Number(csData.newMRR) : undefined;
        if (
          origMrr !== undefined &&
          newMrr !== undefined &&
          !Number.isNaN(origMrr) &&
          !Number.isNaN(newMrr)
        ) {
          if (!item.serviceChangeDetails) {
            item.serviceChangeDetails = {
              previousMrr: origMrr,
              newMrr,
              summary: `MRR $${origMrr.toFixed(2)} -> $${newMrr.toFixed(2)}`,
            };
          }
          if (item.otherMonthlyReduction === undefined) {
            item.otherMonthlyReduction = Math.max(
              0,
              Number((origMrr - newMrr).toFixed(2))
            );
          }
        }
      }
    } catch (err) {
      console.warn('[AccountsEnquiry] Failed to enrich report from cs_requests:', err);
    }
  }

  const metrics = calculateWeeklyEnquiryMetrics(enquiries, startIso, endIso);

  // Build lookup of Finance role + Sarah users
  const financeOrSarahIdentities = new Map<string, { name: string; roleLabel: string }>();
  financeOrSarahIdentities.set('sarah.hart@mailplus.com.au', {
    name: 'Sarah Hart',
    roleLabel: 'Sarah (CS)',
  });
  financeOrSarahIdentities.set('sarah hart', {
    name: 'Sarah Hart',
    roleLabel: 'Sarah (CS)',
  });

  if (usersSnap) {
    usersSnap.docs.forEach((doc) => {
      const u = doc.data() || {};
      const role = String(u.role || '').toLowerCase().trim();
      const activeRole = String(u.activeRole || '').toLowerCase().trim();
      const roles: string[] = Array.isArray(u.roles)
        ? u.roles.map((r: any) => String(r).toLowerCase().trim())
        : [];
      const email = String(u.email || '').toLowerCase().trim();
      const displayName = String(u.displayName || u.name || email).trim();

      const isFinance =
        role === 'finance' ||
        role === 'debt management' ||
        role === 'finance manager' ||
        role === 'finanace manager' ||
        activeRole === 'finance' ||
        activeRole === 'debt management' ||
        activeRole === 'finance manager' ||
        activeRole === 'finanace manager' ||
        roles.some((r) => r === 'finance' || r === 'debt management' || r === 'finance manager' || r === 'finanace manager');

      const isSarah =
        email === 'sarah.hart@mailplus.com.au' ||
        displayName.toLowerCase() === 'sarah hart';

      if (isFinance || isSarah) {
        const info = {
          name: displayName || email,
          roleLabel: isSarah ? 'Sarah (CS)' : 'Finance',
        };
        if (email) financeOrSarahIdentities.set(email, info);
        if (displayName) financeOrSarahIdentities.set(displayName.toLowerCase(), info);
        financeOrSarahIdentities.set(doc.id.toLowerCase(), info);
      }
    });
  }

  // Index "Fuel Surcharge Templates" campaign_deliveries by leadId & email
  const fsDeliveriesByLeadId = new Map<string, AccountsEnquiryEmailLog[]>();
  const fsDeliveriesByEmail = new Map<string, AccountsEnquiryEmailLog[]>();

  if (fsDeliveriesSnap) {
    fsDeliveriesSnap.docs.forEach((doc) => {
      const d = doc.data() || {};
      const sentAt = String(d.sentAt || '');
      const sentMs = new Date(sentAt).getTime();
      if (Number.isNaN(sentMs) || sentMs < startMs || sentMs > endMs) return;

      const logItem: AccountsEnquiryEmailLog = {
        id: doc.id,
        template: 'standard_explanation',
        templateLabel: String(d.subject || 'Fuel Surcharge Template'),
        campaignName: 'Fuel Surcharge Templates',
        to: String(d.leadEmail || ''),
        subject: String(d.subject || ''),
        sentAt,
        sentBy: String(d.customFrom || 'Accounts'),
      };

      if (d.leadId) {
        const list = fsDeliveriesByLeadId.get(String(d.leadId)) || [];
        list.push(logItem);
        fsDeliveriesByLeadId.set(String(d.leadId), list);
      }
      if (d.leadEmail) {
        const key = String(d.leadEmail).toLowerCase().trim();
        const list = fsDeliveriesByEmail.get(key) || [];
        list.push(logItem);
        fsDeliveriesByEmail.set(key, list);
      }
    });
  }

  const enquiryById = new Map(enquiries.map((e) => [e.id, e]));
  let totalEmailsSent = 0;
  let totalCallsMade = 0;

  await Promise.all(
    metrics.enquiryRows.map(async (row) => {
      const rawEnq = enquiryById.get(row.id);
      if (!rawEnq) return;

      const createdMs = new Date(rawEnq.createdAt).getTime();
      const closedTs = !isOpenEnquiry(rawEnq)
        ? rawEnq.closedAt || rawEnq.resolvedAt
        : undefined;
      const closedMs = closedTs ? new Date(closedTs).getTime() : NaN;

      const activeStartMs = Number.isNaN(createdMs) ? startMs : Math.max(startMs, createdMs);
      const activeEndMs = !Number.isNaN(closedMs) ? Math.min(endMs, closedMs) : endMs;

      // Filter already-logged emailsSent to the active enquiry window [activeStartMs, activeEndMs]
      row.emailsSent = row.emailsSent.filter((em) => {
        const ms = new Date(em.sentAt).getTime();
        return !Number.isNaN(ms) && ms >= activeStartMs && ms <= activeEndMs;
      });

      // 1. Merge Fuel Surcharge Templates campaign deliveries within the active window
      const seenEmailKeys = new Set(
        row.emailsSent.map((em) => `${em.subject}|${em.sentAt.slice(0, 16)}`)
      );
      const extraDeliveries = [
        ...(rawEnq.leadId ? fsDeliveriesByLeadId.get(rawEnq.leadId) || [] : []),
        ...(rawEnq.contactEmail
          ? fsDeliveriesByEmail.get(rawEnq.contactEmail.toLowerCase().trim()) || []
          : []),
      ];
      for (const del of extraDeliveries) {
        const delMs = new Date(del.sentAt).getTime();
        if (Number.isNaN(delMs) || delMs < activeStartMs || delMs > activeEndMs) continue;
        const key = `${del.subject}|${del.sentAt.slice(0, 16)}`;
        if (!seenEmailKeys.has(key)) {
          seenEmailKeys.add(key);
          row.emailsSent.push(del);
        }
      }
      row.emailsSentCount = row.emailsSent.length;

      // 2. Collect calls & CS/Finance contact from follow-ups, Company/Lead activity, and cs_requests
      const calls: AccountsEnquiryCallLog[] = [];
      const seenCallIds = new Set<string>();
      const csContactTimestamps: string[] = [];

      // From Sarah's follow-up attempts (phone & email)
      for (const att of rawEnq.sarahFollowUpAttempts || []) {
        const attMs = new Date(att.attemptedAt).getTime();
        if (Number.isNaN(attMs) || attMs < activeStartMs || attMs > activeEndMs) continue;
        csContactTimestamps.push(att.attemptedAt);
        if (att.method !== 'phone') continue;
        const callerKey = String(att.loggedBy || '').toLowerCase().trim();
        const matchedUser =
          financeOrSarahIdentities.get(callerKey) ||
          (callerKey.includes('sarah') ? { name: 'Sarah Hart', roleLabel: 'Sarah (CS)' } : null);
        if (!matchedUser) continue;

        const cid = `followup-${att.attemptNumber}-${att.attemptedAt}`;
        if (!seenCallIds.has(cid)) {
          seenCallIds.add(cid);
          calls.push({
            id: cid,
            callerName: matchedUser.name,
            callerRole: matchedUser.roleLabel,
            calledAt: att.attemptedAt,
            notes: att.notes || att.outcome,
            source: 'followup',
          });
        }
      }

      // From lead/company activity Call & Email/Contact logs
      if (rawEnq?.leadId) {
        const [leadActSnap, compActSnap] = await Promise.all([
          adminDb
            .collection('leads')
            .doc(rawEnq.leadId)
            .collection('activity')
            .get()
            .catch(() => null),
          adminDb
            .collection('companies')
            .doc(rawEnq.leadId)
            .collection('activity')
            .get()
            .catch(() => null),
        ]);

        const actDocs = [
          ...(leadActSnap ? leadActSnap.docs : []),
          ...(compActSnap ? compActSnap.docs : []),
        ];

        for (const actDoc of actDocs) {
          const act = actDoc.data() || {};
          const actDateStr = String(act.date || act.createdAt || '');
          const actMs = new Date(actDateStr).getTime();
          if (Number.isNaN(actMs) || actMs < activeStartMs || actMs > activeEndMs) continue;

          const authorKey = String(act.author || act.userEmail || act.userId || '')
            .toLowerCase()
            .trim();
          const matchedUser =
            financeOrSarahIdentities.get(authorKey) ||
            (authorKey.includes('sarah') ? { name: 'Sarah Hart', roleLabel: 'Sarah (CS)' } : null);
          if (!matchedUser) continue;

          const isCall =
            act.type === 'Call' ||
            Boolean(act.aircallCallId) ||
            Boolean(act.dialpadCallId);
          const isEmail = act.type === 'Email' || Boolean(act.emailId);

          if (isCall) {
            csContactTimestamps.push(actDateStr);
            if (!seenCallIds.has(actDoc.id)) {
              seenCallIds.add(actDoc.id);
              calls.push({
                id: actDoc.id,
                callerName: matchedUser.name,
                callerRole: matchedUser.roleLabel,
                calledAt: actDateStr,
                notes: act.notes ? String(act.notes).slice(0, 80) : undefined,
                source: 'activity',
              });
            }
          } else if (isEmail) {
            csContactTimestamps.push(actDateStr);
            const subject = String(act.subject || 'Company History Email');
            const key = `${subject}|${actDateStr.slice(0, 16)}`;
            if (!seenEmailKeys.has(key)) {
              seenEmailKeys.add(key);
              row.emailsSent.push({
                id: actDoc.id,
                template: 'custom',
                templateLabel: subject,
                to: String(act.to || rawEnq.contactEmail || ''),
                subject,
                sentAt: actDateStr,
                sentBy: matchedUser.name,
              });
            }
          } else if (
            matchedUser.roleLabel === 'Sarah (CS)' &&
            act.notes &&
            /\b(call|called|email|emailed|spoke|contacted|follow.?up)\b/i.test(String(act.notes))
          ) {
            csContactTimestamps.push(actDateStr);
          }
        }
      }

      // From linked cs_requests document (callsCount, lastContactDate, processedAt)
      const csData = rawEnq.csRequestDocId ? csDataById.get(rawEnq.csRequestDocId) : undefined;
      if (csData) {
        for (const rawTs of [csData.lastContactDate, csData.processedAt]) {
          if (typeof rawTs === 'string' && rawTs) {
            const ms = new Date(rawTs).getTime();
            if (!Number.isNaN(ms) && ms >= activeStartMs && ms <= activeEndMs) {
              csContactTimestamps.push(rawTs);
            }
          }
        }
      }

      row.emailsSentCount = row.emailsSent.length;
      totalEmailsSent += row.emailsSentCount;

      row.callsMade = calls;
      const csReqCallsCount = Number(csData?.callsCount || 0);
      row.callsMadeCount = Math.max(calls.length, csReqCallsCount);
      totalCallsMade += row.callsMadeCount;

      const sarahCallsCount = calls.filter((c) => c.callerRole === 'Sarah (CS)').length;
      const sarahEmailsCount = row.emailsSent.filter((em) =>
        String(em.sentBy || '').toLowerCase().includes('sarah')
      ).length;
      row.sarahAttemptCount = Math.max(
        row.sarahAttemptCount,
        sarahCallsCount + sarahEmailsCount,
        csReqCallsCount
      );

      // Update Response SLA (firstAccountsReplyAt & workingDaysToReply) & latestCorrespondenceAt
      const allReplyCandidates = [
        row.firstAccountsReplyAt,
        ...row.emailsSent.map((em) => em.sentAt),
        ...calls.map((c) => c.calledAt),
        ...csContactTimestamps,
      ]
        .filter((d): d is string => Boolean(d))
        .filter((d) => !Number.isNaN(new Date(d).getTime()))
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

      if (!row.firstAccountsReplyAt && allReplyCandidates.length > 0) {
        row.firstAccountsReplyAt = allReplyCandidates[0];
        row.workingDaysToReply = calculateWorkingDaysBetween(
          row.firstCustomerContactAt,
          row.firstAccountsReplyAt
        );
      }

      if (allReplyCandidates.length > 0) {
        const newestContact = allReplyCandidates[allReplyCandidates.length - 1];
        if (
          !row.latestCorrespondenceAt ||
          new Date(newestContact).getTime() > new Date(row.latestCorrespondenceAt).getTime()
        ) {
          row.latestCorrespondenceAt = newestContact;
        }
      }
    })
  );

  metrics.totalEmailsSent = totalEmailsSent;
  metrics.totalCallsMade = totalCallsMade;

  return metrics;
}

export async function sendWeeklyEnquiriesReportEmail(input: {
  recipients?: string[];
  periodStart?: string;
  periodEnd?: string;
}) {
  const metrics = await getWeeklyEnquiriesReport(input.periodStart, input.periodEnd);
  const startLabel = new Date(metrics.periodStart).toLocaleDateString('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  });
  const endLabel = new Date(metrics.periodEnd).toLocaleDateString('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const periodLabel = `${startLabel} – ${endLabel}`;

  const to = (
    input.recipients && input.recipients.length > 0
      ? input.recipients
      : [ACCOUNTS_STAFF_EMAIL, SARAH_EMAIL, ALEX_EMAIL]
  ).join(', ');

  const { buildWeeklyEnquiriesReportEmailHtml } = await import('./accounts-enquiry-email');
  const html = buildWeeklyEnquiriesReportEmailHtml(metrics, periodLabel);

  const res = await sendPhysicalEmail({
    to,
    subject: `Weekly Accounts Enquiries Report (${periodLabel})`,
    html,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    skipTracking: true,
  });

  return { ...res, metrics, periodLabel };
}

function buildThreeDayReminderEmailHtml(
  enquiry: AccountsEnquiry,
  enquiryUrl: string
): string {
  const typeLabel = ENQUIRY_TYPE_LABELS[enquiry.enquiryType] || enquiry.enquiryType;
  const meta = getStatusMetadata(enquiry.status, enquiry.sarahFollowUpAttempts?.length || 0);
  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>3-Day Follow-Up Reminder: ${enquiry.companyName}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 28px 24px; color: #1e293b; font-size: 14px; line-height: 1.6;">
              <h2 style="margin: 0 0 12px; font-size: 18px; font-weight: 700; color: #0f172a;">
                3-Day Follow-Up Reminder
              </h2>
              <p style="margin: 0 0 16px; color: #334155;">
                You logged an enquiry and sent an initial email for <strong>${enquiry.companyName}</strong> 3 days ago, and no further action has been recorded yet.
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 14px 16px; font-size: 13px; color: #334155;">
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Customer:</strong> ${enquiry.companyName}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Enquiry Type:</strong> ${typeLabel}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Status:</strong> ${meta.label}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Franchisee:</strong> ${enquiry.franchisee || 'Unassigned'}</p>
                    <p style="margin: 0 0 6px;"><strong style="color: #095c7b;">Monthly Spend:</strong> $${Number(enquiry.monthlySpend || 0).toFixed(2)}</p>
                    <p style="margin: 0;"><strong style="color: #095c7b;">Current / Offered Rate:</strong> ${enquiry.currentFuelSurchargeRate}% / ${enquiry.offeredFuelSurchargeRate}%</p>
                  </td>
                </tr>
              </table>
              <table border="0" cellpadding="0" cellspacing="0" style="margin: 0 0 12px;">
                <tr>
                  <td align="center" style="border-radius: 6px; background-color: #095c7b;">
                    <a href="${enquiryUrl}" target="_blank" style="display: inline-block; padding: 12px 24px; font-size: 14px; font-weight: 600; color: #ffffff; text-decoration: none; border-radius: 6px; background-color: #095c7b;">
                      Review &amp; Action Enquiry &rarr;
                    </a>
                  </td>
                </tr>
              </table>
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
                &copy; 2026 MailPlus. All rights reserved. <br />
                If you no longer wish to receive marketing communications, you can&nbsp;
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function processAccountsEnquiryThreeDayReminders(
  now: Date = new Date()
): Promise<{
  scanned: number;
  eligible: number;
  reminded: number;
  skipped: number;
  errors: Array<{ enquiryId: string; error: string }>;
}> {
  const snap = await adminDb
    .collection(COLLECTION)
    .where('status', 'in', ['logged_not_actioned', 'logged_explaining', 'offer_sent'])
    .get();

  const candidates: AccountsEnquiry[] = snap.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() as Omit<AccountsEnquiry, 'id'>),
  }));

  const eligibleItems = candidates.filter((item) =>
    isEligibleForThreeDayReminder(item, now)
  );

  // Load users once to resolve logger UID & email for legacy records
  const usersSnap = await adminDb.collection('users').get();
  const userByEmail = new Map<string, { uid: string; email: string }>();
  const userByName = new Map<string, { uid: string; email: string }>();
  for (const uDoc of usersSnap.docs) {
    const u = uDoc.data() || {};
    const email = String(u.email || '').trim().toLowerCase();
    const displayName = String(u.displayName || u.name || '').trim().toLowerCase();
    if (email) userByEmail.set(email, { uid: uDoc.id, email: String(u.email).trim() });
    if (displayName) userByName.set(displayName, { uid: uDoc.id, email: String(u.email || '').trim() });
  }

  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'https://prospect.mailplus.com.au'
  ).replace(/\/$/, '');

  let reminded = 0;
  let skipped = 0;
  const errors: Array<{ enquiryId: string; error: string }> = [];
  const nowIso = now.toISOString();

  for (const enquiry of eligibleItems) {
    try {
      const loggedByKey = String(enquiry.loggedBy || '').trim().toLowerCase();
      const matchedUser =
        (enquiry.loggedByEmail && userByEmail.get(enquiry.loggedByEmail.toLowerCase())) ||
        userByEmail.get(loggedByKey) ||
        userByName.get(loggedByKey);

      const targetUid = enquiry.loggedByUid || matchedUser?.uid;
      const targetEmail =
        enquiry.loggedByEmail ||
        matchedUser?.email ||
        (enquiry.loggedBy?.includes('@') ? enquiry.loggedBy : '');

      if (!targetUid && !targetEmail) {
        skipped += 1;
        continue;
      }

      const enquiryPath = `/admin/accounts-enquiries?enquiryId=${enquiry.id}`;
      const enquiryUrl = `${appBaseUrl}${enquiryPath}`;

      // 1. In-App Notification
      if (targetUid) {
        await adminDb
          .collection('users')
          .doc(targetUid)
          .collection('notifications')
          .add({
            title: `3-Day Follow-up Reminder: ${enquiry.companyName}`,
            message: `No action has been recorded for ${enquiry.companyName} since the initial email was sent 3 days ago.`,
            type: 'accounts_enquiry_reminder',
            link: enquiryPath,
            enquiryId: enquiry.id,
            createdAt: nowIso,
            isRead: false,
          });
      }

      // 2. Email Reminder
      if (targetEmail) {
        await sendPhysicalEmail({
          to: targetEmail,
          subject: `3-Day Follow-Up Reminder: ${enquiry.companyName} (No Action Recorded)`,
          html: buildThreeDayReminderEmailHtml(enquiry, enquiryUrl),
          leadId: enquiry.leadId,
          customFrom: ACCOUNTS_STAFF_EMAIL,
          skipTracking: true,
        });
      }

      // 3. Stamp & Audit
      await adminDb
        .collection(COLLECTION)
        .doc(enquiry.id)
        .update({
          threeDayReminderSentAt: nowIso,
          timeline: [
            ...(enquiry.timeline || []),
            createTimelineEntry(
              '3-day no-action reminder sent',
              'System',
              `Notified ${targetEmail || enquiry.loggedBy} (in-app & email)`
            ),
          ],
        });

      reminded += 1;
    } catch (err: any) {
      errors.push({
        enquiryId: enquiry.id,
        error: err?.message || 'Failed to send 3-day reminder',
      });
    }
  }

  return {
    scanned: candidates.length,
    eligible: eligibleItems.length,
    reminded,
    skipped,
    errors,
  };
}

export async function listEnquiryTypes(
  includeInactive = false
): Promise<AccountsEnquiryTypeConfig[]> {
  const snap = await adminDb.collection(TYPES_COLLECTION).get();
  const nowIso = new Date().toISOString();

  if (snap.empty) {
    const batch = adminDb.batch();
    const seeded: AccountsEnquiryTypeConfig[] = [];
    for (const def of DEFAULT_ENQUIRY_TYPE_CONFIGS) {
      const ref = adminDb.collection(TYPES_COLLECTION).doc(def.key);
      const docData: Omit<AccountsEnquiryTypeConfig, 'id'> = {
        ...def,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      batch.set(ref, docData);
      seeded.push({ id: def.key, ...docData });
    }
    await batch.commit();
    return seeded.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  const items = snap.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() as Omit<AccountsEnquiryTypeConfig, 'id'>),
  }));

  const existingKeys = new Set(items.map((item) => item.key || item.id));
  const missingDefaults = DEFAULT_ENQUIRY_TYPE_CONFIGS.filter(
    (def) => !existingKeys.has(def.key)
  );
  if (missingDefaults.length > 0) {
    const batch = adminDb.batch();
    for (const def of missingDefaults) {
      const ref = adminDb.collection(TYPES_COLLECTION).doc(def.key);
      const docData: Omit<AccountsEnquiryTypeConfig, 'id'> = {
        ...def,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      batch.set(ref, docData);
      items.push({ id: def.key, ...docData });
    }
    await batch.commit().catch(() => {});
  }

  return items
    .filter((item) => (includeInactive ? true : item.active !== false))
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.label.localeCompare(b.label));
}

export async function createEnquiryType(input: {
  label: string;
  description?: string;
  defaultTrack?: AccountsEnquiryTypeDefaultTrack;
  triggersSarahEscalation?: boolean;
  requiresFranchiseeChase?: boolean;
}): Promise<AccountsEnquiryTypeConfig> {
  const label = input.label.trim();
  if (!label) throw new Error('Enquiry type label is required');

  const existing = await listEnquiryTypes(true);
  const baseSlug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'custom_type';

  let key = baseSlug;
  let suffix = 2;
  while (existing.some((t) => t.key === key || t.id === key)) {
    key = `${baseSlug}_${suffix}`;
    suffix += 1;
  }

  const nowIso = new Date().toISOString();
  const defaultTrack: AccountsEnquiryTypeDefaultTrack = input.defaultTrack || 'accounts';
  const docData: Omit<AccountsEnquiryTypeConfig, 'id'> = {
    key,
    label,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    defaultTrack,
    triggersSarahEscalation:
      input.triggersSarahEscalation ??
      (defaultTrack === 'cs' || defaultTrack === 'dual'),
    requiresFranchiseeChase:
      input.requiresFranchiseeChase ??
      (defaultTrack === 'franchisee_chase' || defaultTrack === 'dual'),
    active: true,
    isSystem: false,
    sortOrder: existing.length + 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await adminDb.collection(TYPES_COLLECTION).doc(key).set(docData);
  return { id: key, ...docData };
}

export async function updateEnquiryType(
  typeId: string,
  input: {
    label?: string;
    description?: string;
    defaultTrack?: AccountsEnquiryTypeDefaultTrack;
    triggersSarahEscalation?: boolean;
    requiresFranchiseeChase?: boolean;
    active?: boolean;
  }
): Promise<AccountsEnquiryTypeConfig> {
  await listEnquiryTypes(true);
  const ref = adminDb.collection(TYPES_COLLECTION).doc(typeId);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new Error('Enquiry type not found');
  }
  const current = snap.data() as Omit<AccountsEnquiryTypeConfig, 'id'>;
  const nowIso = new Date().toISOString();
  const nextTrack = input.defaultTrack ?? current.defaultTrack;

  const updates: Partial<AccountsEnquiryTypeConfig> = {
    ...(input.label !== undefined && input.label.trim()
      ? { label: input.label.trim() }
      : {}),
    ...(input.description !== undefined
      ? { description: input.description.trim() }
      : {}),
    ...(input.defaultTrack !== undefined ? { defaultTrack: nextTrack } : {}),
    ...(input.triggersSarahEscalation !== undefined
      ? { triggersSarahEscalation: input.triggersSarahEscalation }
      : input.defaultTrack !== undefined
      ? { triggersSarahEscalation: nextTrack === 'cs' || nextTrack === 'dual' }
      : {}),
    ...(input.requiresFranchiseeChase !== undefined
      ? { requiresFranchiseeChase: input.requiresFranchiseeChase }
      : input.defaultTrack !== undefined
      ? {
          requiresFranchiseeChase:
            nextTrack === 'franchisee_chase' || nextTrack === 'dual',
        }
      : {}),
    ...(input.active !== undefined ? { active: input.active } : {}),
    updatedAt: nowIso,
  };

  await ref.update(updates);
  return { id: typeId, ...current, ...updates };
}

export async function updateEnquiryTrack(
  enquiryId: string,
  input: {
    action:
      | 'resolve_cs'
      | 'resolve_finance_chase'
      | 'enable_finance_chase'
      | 'reopen_cs'
      | 'reopen_finance_chase'
      | 'update_enquiry_types'
      | 'undo_last';
    outcome?: string;
    notes?: string;
    enquiryTypes?: string[];
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();

  if (input.action === 'undo_last') {
    const prev = enquiry.previousState;
    if (!prev) {
      throw new Error('Nothing to undo for this enquiry');
    }
    const undoActionLabel = `Undid: ${prev.actionLabel}`;
    const firestoreUpdates: Record<string, any> = {
      status: prev.status,
      owner: prev.owner,
      colorCode: prev.colorCode,
      currentHandler: prev.currentHandler || prev.owner,
      isParallelOwnership: Boolean(prev.isParallelOwnership),
      csTrack: prev.csTrack ?? FieldValue.delete(),
      financeFranchiseeTrack: prev.financeFranchiseeTrack ?? FieldValue.delete(),
      previousState: FieldValue.delete(),
      closedAt: FieldValue.delete(),
      closedBy: FieldValue.delete(),
      resolvedAt: FieldValue.delete(),
      updatedAt: nowIso,
      timeline: [
        ...enquiry.timeline,
        createTimelineEntry(undoActionLabel, input.actor),
      ],
    };
    await adminDb.collection(COLLECTION).doc(enquiryId).update(firestoreUpdates);
    await appendLeadActivity(enquiry.leadId, undoActionLabel, input.actor);
    const {
      previousState: _removedPrev,
      closedAt: _removedClosedAt,
      closedBy: _removedClosedBy,
      resolvedAt: _removedResolvedAt,
      ...rest
    } = enquiry;
    return {
      ...rest,
      status: prev.status,
      owner: prev.owner,
      colorCode: prev.colorCode,
      currentHandler: prev.currentHandler || prev.owner,
      isParallelOwnership: Boolean(prev.isParallelOwnership),
      ...(prev.csTrack ? { csTrack: prev.csTrack } : { csTrack: undefined }),
      ...(prev.financeFranchiseeTrack
        ? { financeFranchiseeTrack: prev.financeFranchiseeTrack }
        : { financeFranchiseeTrack: undefined }),
      updatedAt: nowIso,
      timeline: firestoreUpdates.timeline,
    };
  }
  let csTrack: CsTrackState | undefined = enquiry.csTrack
    ? { ...enquiry.csTrack }
    : undefined;
  let financeTrack: FinanceFranchiseeTrackState | undefined = enquiry.financeFranchiseeTrack
    ? { ...enquiry.financeFranchiseeTrack }
    : undefined;
  let nextEnquiryTypes = getEnquiryTypes(enquiry);
  let nextPrimaryType = enquiry.enquiryType;
  let actionLabel = '';

  if (input.action === 'update_enquiry_types') {
    const cleaned = Array.from(
      new Set((input.enquiryTypes || []).map((t) => t.trim()).filter(Boolean))
    );
    if (cleaned.length === 0) {
      throw new Error('At least one enquiry type is required');
    }
    nextEnquiryTypes = cleaned;
    nextPrimaryType = cleaned[0];
    actionLabel = `Enquiry types updated (${cleaned
      .map((t) => getEnquiryTypeLabel(t))
      .join(', ')})`;
  } else if (input.action === 'enable_finance_chase') {
    financeTrack = {
      enabled: true,
      status: 'pending_chase',
      reasons: financeTrack?.reasons || nextEnquiryTypes,
      notes: input.notes?.trim() || financeTrack?.notes,
    };
    actionLabel = 'Finance Franchisee Chase track enabled alongside CS';
  } else if (input.action === 'resolve_finance_chase') {
    financeTrack = {
      enabled: true,
      status: 'resolved',
      reasons: financeTrack?.reasons || [],
      outcome: input.outcome?.trim() || 'franchisee_chase_resolved',
      notes: input.notes?.trim(),
      resolvedAt: nowIso,
      resolvedBy: input.actor,
    };
    actionLabel = `Finance Franchisee Chase track resolved (${financeTrack.outcome})`;
  } else if (input.action === 'resolve_cs') {
    if (enquiry.csRequestDocId && (await isLinkedCsRequestPending(enquiry.csRequestDocId))) {
      throw new Error(
        'Cannot resolve the CS track while its linked CS Request is still Pending. Sarah / Customer Success must process the CS Request first.'
      );
    }
    csTrack = {
      enabled: true,
      status: 'resolved',
      assignedToName: csTrack?.assignedToName || enquiry.assignedCsUserName || 'Sarah Hart',
      assignedToEmail: csTrack?.assignedToEmail || enquiry.assignedCsUserEmail || SARAH_EMAIL,
      reasons: csTrack?.reasons || enquiry.straightToSarahReasons,
      outcome: input.outcome?.trim() || 'saved',
      notes: input.notes?.trim(),
      resolvedAt: nowIso,
      resolvedBy: input.actor,
    };
    actionLabel = `CS / Sarah track resolved (${csTrack.outcome})`;
  } else if (input.action === 'reopen_finance_chase') {
    financeTrack = {
      enabled: true,
      status: 'chasing_franchisee',
      reasons: financeTrack?.reasons || [],
      notes: input.notes?.trim(),
    };
    actionLabel = 'Finance Franchisee Chase track reopened';
  } else if (input.action === 'reopen_cs') {
    csTrack = {
      enabled: true,
      status: 'in_progress',
      assignedToName: csTrack?.assignedToName || enquiry.assignedCsUserName || 'Sarah Hart',
      assignedToEmail: csTrack?.assignedToEmail || enquiry.assignedCsUserEmail || SARAH_EMAIL,
      reasons: csTrack?.reasons || enquiry.straightToSarahReasons,
      notes: input.notes?.trim(),
    };
    actionLabel = 'CS / Sarah track reopened';
  }

  const csOpen = Boolean(csTrack?.enabled && csTrack.status !== 'resolved');
  const finOpen = Boolean(financeTrack?.enabled && financeTrack.status !== 'resolved');
  const isParallelOwnership = csOpen && finOpen;

  let nextStatus = enquiry.status;
  let nextOwner = enquiry.owner;
  let nextColor = enquiry.colorCode;
  let nextHandler = enquiry.currentHandler;
  let closedAt = enquiry.closedAt;
  let closedBy = enquiry.closedBy;
  let resolvedAt = enquiry.resolvedAt;

  if (input.action !== 'update_enquiry_types') {
    if (!csOpen && !finOpen && (csTrack?.enabled || financeTrack?.enabled)) {
      // All active tracks are now resolved — close the parent enquiry
      if (csTrack?.outcome === 'cancelled') {
        nextStatus = 'cancelled';
      } else if (csTrack?.outcome === 'saved_service_change') {
        nextStatus = 'saved_service_change';
      } else {
        nextStatus = 'saved';
      }
      const meta = getStatusMetadata(nextStatus);
      nextOwner = meta.owner;
      nextColor = meta.colorCode;
      closedAt = nowIso;
      closedBy = input.actor;
      resolvedAt = nowIso;
    } else if (finOpen && !csOpen) {
      nextOwner = 'Accounts';
      nextHandler = input.actor || enquiry.loggedBy || 'Accounts Team';
      if (enquiry.status === 'saved' || enquiry.status === 'cancelled') {
        nextStatus = 'franchisee_followup';
        nextColor = 'amber';
        closedAt = undefined;
        closedBy = undefined;
      }
    } else if (csOpen && !finOpen) {
      nextOwner = 'Sarah';
      nextHandler = csTrack?.assignedToName || 'Sarah Hart';
    }
  }

  const updates: Partial<AccountsEnquiry> = {
    enquiryType: nextPrimaryType,
    enquiryTypes: nextEnquiryTypes,
    ...(csTrack ? { csTrack } : {}),
    ...(financeTrack ? { financeFranchiseeTrack: financeTrack } : {}),
    isParallelOwnership,
    status: nextStatus,
    owner: nextOwner,
    colorCode: nextColor,
    currentHandler: nextHandler,
    ...(closedAt ? { closedAt, closedBy, resolvedAt } : {}),
    ...(input.action !== 'update_enquiry_types'
      ? {
          previousState: {
            status: enquiry.status,
            owner: enquiry.owner,
            colorCode: enquiry.colorCode,
            ...(enquiry.currentHandler ? { currentHandler: enquiry.currentHandler } : {}),
            ...(enquiry.isParallelOwnership !== undefined
              ? { isParallelOwnership: enquiry.isParallelOwnership }
              : {}),
            ...(enquiry.csTrack ? { csTrack: enquiry.csTrack } : {}),
            ...(enquiry.financeFranchiseeTrack
              ? { financeFranchiseeTrack: enquiry.financeFranchiseeTrack }
              : {}),
            actionLabel,
            savedAt: nowIso,
          },
        }
      : {}),
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(actionLabel, input.actor, input.notes?.trim()),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(enquiry.leadId, actionLabel, input.actor);
  return { ...enquiry, ...updates };
}
