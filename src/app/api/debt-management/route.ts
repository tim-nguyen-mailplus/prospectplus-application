import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { differenceInCalendarDays, parseISO, isValid, subMonths, format } from 'date-fns';
import {
  loadOverdueDebtAccounts,
  loadSingleDebtAccountFast,
  getCachedDebtAccounts,
  invalidateDebtAccountsCache,
  computeDebtSummary,
  distributeAccountsEvenly,
  recordDebtCallNote,
  applyCustomerPricingAdjustment,
  updateCustomerInvoicePortalSettings,
  escalateDebtCancellationRequest,
  toggleInvoicePaymentWatch,
  notifyInvoicePaymentWatchers,
  fetchOpenTicketsForCompany,
  resolveCompanyPhoneNumber,
  confirmContactsVerified,
  flagContactNeedsUpdate,
  upsertDebtContact,
  normalizeDateString,
  resolveInvoiceDueDate,
  getMaapPaymentsData,
  normalizeAndMergePaymentRecords,
  normalizeAndMergeCreditMemoRecords,
} from '@/lib/debt-management-server';
import { sendOverdueInvoicesEmail } from '@/lib/debt-management-email';
import { buildDebtInvoicePdfDataUri, buildDebtStatementPdfDataUri, resolveCompanyAddressForPdf } from '@/lib/debt-invoice-pdf';
import {
  DebtManagementPostRequest,
  DebtAssignedUser,
  DebtAccount,
  TimelineHistoryItem,
  LinkedDebtAccountRef,
  PaidInvoiceHistoryItem,
  CustomerPaymentStats,
  CompanyInvoicingRules,
  resolveNextAssignedAccount,
  resolvePrevAssignedAccount,
} from '@/lib/debt-management-types';
import { canManageDebtAllocations, canAccessDebtManagement, canFranchiseeAccessLead, isFranchiseeRole } from '@/lib/lead-permissions';
import { isDebtManagementUser } from '@/lib/debt-management/debt-overview-metrics';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function toIsoTimestamp(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') {
    const d = new Date(val);
    return isNaN(d.getTime()) ? val : d.toISOString();
  }
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    try {
      return val.toDate().toISOString();
    } catch {
      return '';
    }
  }
  if (typeof val === 'object') {
    const sec = val._seconds ?? val.seconds;
    if (typeof sec === 'number' && !isNaN(sec)) {
      return new Date(sec * 1000).toISOString();
    }
  }
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val.toISOString();
  }
  return '';
}

function parseTermsDays(termsStr?: string): number | null {
  if (!termsStr) return null;
  const lower = termsStr.toLowerCase();
  if (lower.includes('due on receipt') || lower.includes('cod') || lower.includes('immediate')) {
    return 0;
  }
  const match = termsStr.match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function buildCustomerPaymentStats(
  compData: any,
  invoiceDocs: any[],
  cutoffDateStr?: string
): CustomerPaymentStats {
  const configuredTerms =
    compData?.customerInvoiceTerms || compData?.invoiceTerms || 'Net 15 Days';
  const configuredTermsDays = parseTermsDays(configuredTerms);

  const previousInvoices: PaidInvoiceHistoryItem[] = [];

  for (const inv of invoiceDocs) {
    if (inv?.isDeleted === true) continue;
    const invoiceDate =
      normalizeDateString(inv.invoiceDate || inv.date || inv.periodEndDate || inv.createdAt) || '';
    if (cutoffDateStr && invoiceDate && invoiceDate < cutoffDateStr) continue;

    const statusLabel = String(inv.status || inv.invoiceStatus || '').trim();
    const rawStatus = statusLabel.toLowerCase();
    const isExplicitlyUnpaid = rawStatus === 'unpaid' || rawStatus.includes('unpaid');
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

    const rawPaidAt =
      inv.paidAt || inv.paidDate || inv.datePaid || inv.paymentDate || null;

    const isPaid =
      isPaidStatus ||
      Boolean(rawPaidAt) ||
      inv.isPaid === true ||
      inv.isPaid === 'yes' ||
      inv.isPaid === 'Yes' ||
      inv.accountingPaid === true;

    if (!isPaid) continue;

    const dueDate = resolveInvoiceDueDate(inv) || '';
    const paidDate =
      normalizeDateString(rawPaidAt || inv.updatedAt || inv.lastModifiedAt) || '';

    let daysToPay: number | null = null;
    if (invoiceDate && paidDate) {
      const dInv = parseISO(invoiceDate);
      const dPaid = parseISO(paidDate);
      if (isValid(dInv) && isValid(dPaid)) {
        const diff = differenceInCalendarDays(dPaid, dInv);
        daysToPay = diff >= 0 ? diff : 0;
      }
    }

    let daysFromDue: number | null = null;
    if (dueDate && paidDate) {
      const dDue = parseISO(dueDate);
      const dPaid = parseISO(paidDate);
      if (isValid(dDue) && isValid(dPaid)) {
        daysFromDue = differenceInCalendarDays(dPaid, dDue);
      }
    }

    const total = Number(
      inv.invoiceTotal ?? inv.totalIncGst ?? inv.totalAmountIncGst ?? inv.amount ?? inv.total ?? 0
    );

    previousInvoices.push({
      id: inv.id,
      invoiceDocumentID:
        String(inv.invoiceDocumentID || inv.documentId || inv.invoiceNum || inv.id),
      invoiceDate,
      dueDate,
      paidDate,
      invoiceTotal: total,
      daysToPay,
      daysFromDue,
      status: statusLabel || 'Paid',
    });
  }

  previousInvoices.sort((a, b) => (b.invoiceDate || '').localeCompare(a.invoiceDate || ''));

  const validDays = previousInvoices
    .map((p) => p.daysToPay)
    .filter((d): d is number => d !== null);

  const avgDaysToPay =
    validDays.length > 0
      ? Math.round(validDays.reduce((s, d) => s + d, 0) / validDays.length)
      : null;

  let medianDaysToPay: number | null = null;
  if (validDays.length > 0) {
    const sorted = [...validDays].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    medianDaysToPay =
      sorted.length % 2 !== 0
        ? sorted[mid]
        : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }

  const withDueComparison = previousInvoices.filter((p) => p.daysFromDue !== null);
  const onTimeCount = withDueComparison.filter((p) => (p.daysFromDue ?? 0) <= 0).length;
  const onTimeRate =
    withDueComparison.length > 0
      ? Math.round((onTimeCount / withDueComparison.length) * 100)
      : null;

  return {
    configuredTerms,
    configuredTermsDays,
    avgDaysToPay,
    medianDaysToPay,
    paidInvoicesCount: previousInvoices.length,
    onTimeCount,
    onTimeRate,
    previousInvoices: previousInvoices.slice(0, 50),
  };
}

async function resolveLinkedAccountFamily(
  firestoreDb: FirebaseFirestore.Firestore,
  companyId: string
): Promise<LinkedDebtAccountRef[]> {
  const currentDoc = await firestoreDb.collection('companies').doc(companyId).get().catch(() => null);
  const currentData = currentDoc && currentDoc.exists ? currentDoc.data() || {} : {};
  const currentName = currentData.companyName || currentData.name || companyId;
  const currentAccNum = currentData.accountNumber || currentData.customerEntityId || currentData.netsuiteId || '';

  const familyMap = new Map<string, LinkedDebtAccountRef>();
  familyMap.set(companyId, {
    companyId,
    companyName: currentName,
    accountNumber: currentAccNum,
    role: 'current',
  });

  // Check if current company has a parent
  const candidateParentId =
    currentData.parentCompanyId ||
    currentData.parentLeadId ||
    currentData.createdParentLeadId ||
    currentData.ausPostParentLpoId ||
    null;

  let rootParentId: string = companyId;
  let rootParentData: any = currentData;

  if (candidateParentId && String(candidateParentId).trim() !== companyId) {
    const pIdStr = String(candidateParentId).trim();
    let parentDoc = await firestoreDb.collection('companies').doc(pIdStr).get().catch(() => null);
    if (!parentDoc || !parentDoc.exists) {
      const byInternal = await firestoreDb
        .collection('companies')
        .where('internalId', '==', pIdStr)
        .limit(1)
        .get()
        .catch(() => null);
      if (byInternal && !byInternal.empty) parentDoc = byInternal.docs[0] as any;
    }
    if (parentDoc && parentDoc.exists) {
      rootParentId = parentDoc.id;
      rootParentData = parentDoc.data() || {};
      familyMap.set(parentDoc.id, {
        companyId: parentDoc.id,
        companyName: rootParentData.companyName || rootParentData.name || parentDoc.id,
        accountNumber: rootParentData.accountNumber || rootParentData.customerEntityId || rootParentData.netsuiteId || '',
        role: 'parent',
      });
    }
  }

  // Collect all candidate IDs for the root parent to discover all sub-accounts
  const parentMatchIds = Array.from(
    new Set(
      [
        rootParentId,
        rootParentData?.internalId,
        rootParentData?.prospectPlusId,
        rootParentData?.lpoLeadId,
        rootParentData?.ausPostParentLpoId,
      ]
        .filter(Boolean)
        .map((v) => String(v).trim())
    )
  );

  const subAccountQueries: Promise<any>[] = [];
  for (const pId of parentMatchIds) {
    subAccountQueries.push(
      firestoreDb.collection('companies').where('parentCompanyId', '==', pId).limit(40).get().catch(() => ({ docs: [] })),
      firestoreDb.collection('companies').where('parentLeadId', '==', pId).limit(40).get().catch(() => ({ docs: [] })),
      firestoreDb.collection('companies').where('createdParentLeadId', '==', pId).limit(40).get().catch(() => ({ docs: [] })),
      firestoreDb.collection('companies').where('ausPostParentLpoId', '==', pId).limit(40).get().catch(() => ({ docs: [] }))
    );
  }

  const subSnaps = await Promise.all(subAccountQueries);
  for (const snap of subSnaps) {
    for (const d of snap.docs || []) {
      if (familyMap.has(d.id)) continue;
      const dData = d.data() || {};
      familyMap.set(d.id, {
        companyId: d.id,
        companyName: dData.companyName || dData.name || d.id,
        accountNumber: dData.accountNumber || dData.customerEntityId || dData.netsuiteId || '',
        role: 'subaccount',
      });
    }
  }

  // Sort: parent first, then current, then subaccounts alphabetically
  const roleOrder = { parent: 0, current: 1, subaccount: 2 };
  return Array.from(familyMap.values()).sort((a, b) => {
    if (roleOrder[a.role] !== roleOrder[b.role]) return roleOrder[a.role] - roleOrder[b.role];
    return a.companyName.localeCompare(b.companyName);
  });
}

async function fetchCompanyTimelineItems(
  firestoreDb: FirebaseFirestore.Firestore,
  ref: LinkedDebtAccountRef,
  perCollectionLimit: number
): Promise<{ notes: any[]; timeline: TimelineHistoryItem[]; hasMore: boolean }> {
  const [debtNotesSnap, companyNotesSnap, activitySnap] = await Promise.all([
    firestoreDb
      .collection('companies')
      .doc(ref.companyId)
      .collection('debt_notes')
      .orderBy('createdAt', 'desc')
      .limit(perCollectionLimit)
      .get()
      .catch(() => ({ docs: [] } as any)),
    firestoreDb
      .collection('companies')
      .doc(ref.companyId)
      .collection('notes')
      .orderBy('date', 'desc')
      .limit(perCollectionLimit)
      .get()
      .catch(async () =>
        firestoreDb
          .collection('companies')
          .doc(ref.companyId)
          .collection('notes')
          .limit(Math.max(perCollectionLimit, 150))
          .get()
          .catch(() => ({ docs: [] } as any))
      ),
    firestoreDb
      .collection('companies')
      .doc(ref.companyId)
      .collection('activity')
      .orderBy('date', 'desc')
      .limit(perCollectionLimit)
      .get()
      .catch(async () =>
        firestoreDb
          .collection('companies')
          .doc(ref.companyId)
          .collection('activity')
          .limit(Math.max(perCollectionLimit, 150))
          .get()
          .catch(() => ({ docs: [] } as any))
      ),
  ]);

  const hasMore =
    debtNotesSnap.docs.length >= perCollectionLimit ||
    companyNotesSnap.docs.length >= perCollectionLimit ||
    activitySnap.docs.length >= perCollectionLimit;

  const notes = debtNotesSnap.docs.map((d: any) => ({
    id: d.id,
    ...d.data(),
  }));

  const debtNoteSignatures = new Set<string>();
  const timeline: TimelineHistoryItem[] = [];

  for (const n of notes) {
    const createdAt = toIsoTimestamp(n.createdAt) || new Date().toISOString();
    const sig = `${(n.note || '').trim().slice(0, 80)}|${createdAt.slice(0, 13)}`;
    debtNoteSignatures.add(sig);
    timeline.push({
      id: `debt_${ref.companyId}_${n.id}`,
      source: 'debt_note',
      authorName: n.authorName || 'Debt Staff',
      createdAt,
      content: n.note || '',
      companyId: ref.companyId,
      companyName: ref.companyName,
      accountRole: ref.role,
      outcome: n.outcome || undefined,
      contactMethod: n.contactMethod || undefined,
      promiseToPayDate: n.promiseToPayDate || null,
      promisedAmount: n.promisedAmount ?? null,
      nextCallbackDate: n.nextCallbackDate || null,
    });
  }

  for (const d of companyNotesSnap.docs) {
    const data = d.data() || {};
    const content = (data.content || data.note || data.text || '').trim();
    if (!content) continue;
    const createdAt =
      toIsoTimestamp(data.date || data.createdAt || data.timestamp) ||
      new Date().toISOString();

    if (data.source === 'debt_management') {
      const sig = `${content.slice(0, 80)}|${createdAt.slice(0, 13)}`;
      if (debtNoteSignatures.has(sig)) continue;
    }

    timeline.push({
      id: `note_${ref.companyId}_${d.id}`,
      source: 'company_note',
      authorName: data.author || data.authorName || data.createdBy || 'Staff',
      createdAt,
      content,
      companyId: ref.companyId,
      companyName: ref.companyName,
      accountRole: ref.role,
      title: data.title || 'Customer Note',
    });
  }

  for (const d of activitySnap.docs) {
    const data = d.data() || {};
    const createdAt =
      toIsoTimestamp(data.date || data.timestamp || data.createdAt) ||
      new Date().toISOString();
    const actType = String(data.type || 'activity');
    const notesText = (data.notes || data.description || data.summary || data.message || data.title || '').trim();
    const fallbackLabel =
      actType === 'call'
        ? `${data.direction === 'inbound' ? 'Inbound' : 'Outbound'} call${data.duration ? ` (${data.duration})` : ''}`
        : `Activity: ${actType}`;

    timeline.push({
      id: `act_${ref.companyId}_${d.id}`,
      source: 'activity',
      authorName: data.performedBy || data.author || data.authorName || data.userName || 'System',
      createdAt,
      content: notesText || fallbackLabel,
      companyId: ref.companyId,
      companyName: ref.companyName,
      accountRole: ref.role,
      title: data.title || undefined,
      activityType: actType,
      direction: data.direction || undefined,
      duration: data.duration ? String(data.duration) : undefined,
    });
  }

  return { notes, timeline, hasMore };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const notesForCompany = (searchParams.get('notesForCompany') || '').trim();

    // Caller identity and permissions check
    const callerUid = (req.headers.get('x-user-uid') || searchParams.get('userUid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || searchParams.get('userRole') || '').trim();
    const callerEmail = (req.headers.get('x-user-email') || '').trim().toLowerCase();

    let uData: any = null;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      uData = userDoc && userDoc.exists ? userDoc.data() : null;
    }
    const resolvedProfile = uData || { role: callerRole as any, activeRole: callerRole, email: callerEmail, uid: callerUid };
    const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);

    // If caller wants specific notes for a company:
    if (notesForCompany) {
      // Permission check: Admins, Superadmins, Finance, and Finance Managers can view all notes.
      // Franchisees can view notes ONLY if the company belongs to their linked franchise territory.
      const isDebtStaff = canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid);

      if (!isDebtStaff) {
        const isFran = isFranchiseeRole(resolvedProfile);
        if (isFran) {
          const compDoc = await db.collection('companies').doc(notesForCompany).get().catch(() => null);
          if (!compDoc || !compDoc.exists) {
            return NextResponse.json({ success: false, error: 'Company not found' }, { status: 404 });
          }
          const compData = compDoc.data();
          const canAccess = canFranchiseeAccessLead(compData as any, resolvedProfile);
          if (!canAccess) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: You do not have access to debt collection notes for this company.' },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Unauthorized access to debt collection notes.' },
            { status: 403 }
          );
        }
      }

      const perCollectionLimit = Math.min(200, Math.max(15, Number(searchParams.get('limit')) || 30));
      const includeLinked = searchParams.get('includeLinked') === '1';

      const [linkedAccounts, metaSnap] = await Promise.all([
        resolveLinkedAccountFamily(db, notesForCompany),
        db
          .collection('debt_metadata')
          .doc(notesForCompany)
          .get()
          .catch(() => null),
      ]);

      const targetsToFetch = includeLinked
        ? linkedAccounts
        : linkedAccounts.filter((a) => a.companyId === notesForCompany);

      const results = await Promise.all(
        targetsToFetch.map((ref) =>
          fetchCompanyTimelineItems(
            db,
            ref,
            ref.companyId === notesForCompany ? perCollectionLimit : Math.min(perCollectionLimit, 25)
          )
        )
      );

      const currentIdx = targetsToFetch.findIndex((a) => a.companyId === notesForCompany);
      const notes = currentIdx >= 0 ? results[currentIdx].notes : [];
      const hasMore = results.some((r) => r.hasMore);
      const timeline = results.flatMap((r) => r.timeline);

      timeline.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      const metaData = metaSnap && metaSnap.exists ? metaSnap.data() || {} : {};

      return NextResponse.json({
        success: true,
        notes,
        timeline,
        linkedAccounts,
        hasMore,
        lastContactedAt: metaData.lastContactedAt || null,
        lastContactOutcome: metaData.lastContactOutcome || null,
        lastContactedBy: metaData.lastContactedBy || null,
        lastContactMethod: metaData.lastContactMethod || null,
      });
    }

    // If caller wants open tickets for a company:
    const ticketsForCompany = (searchParams.get('ticketsForCompany') || '').trim();
    if (ticketsForCompany) {
      const isDebtStaff = canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid);
      if (!isDebtStaff) {
        const isFran = isFranchiseeRole(resolvedProfile);
        if (isFran) {
          const compDoc = await db.collection('companies').doc(ticketsForCompany).get().catch(() => null);
          if (!compDoc || !compDoc.exists) {
            return NextResponse.json({ success: false, error: 'Company not found' }, { status: 404 });
          }
          const compData = compDoc.data();
          const canAccess = canFranchiseeAccessLead(compData as any, resolvedProfile);
          if (!canAccess) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: You do not have access to tickets for this company.' },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Unauthorized access to customer tickets.' },
            { status: 403 }
          );
        }
      }

      const accNum = (searchParams.get('accountNumber') || '').trim();
      const compName = (searchParams.get('companyName') || '').trim();
      const tickets = await fetchOpenTicketsForCompany(db, ticketsForCompany, accNum, compName);
      return NextResponse.json({ success: true, tickets });
    }

    // If caller wants live company details (latest phone, contacts, info):
    const companyDetails = (searchParams.get('companyDetails') || '').trim();
    if (companyDetails) {
      const isDebtStaff = canAccessDebtManagement(resolvedProfile, isSuperAdmin, callerUid);
      let compDoc = await db.collection('companies').doc(companyDetails).get().catch(() => null);
      if (!compDoc || !compDoc.exists) {
        compDoc = await db.collection('leads').doc(companyDetails).get().catch(() => null);
      }

      // If still not found by doc id, search secondary fields
      if (!compDoc || !compDoc.exists) {
        const byEntity = await db
          .collection('companies')
          .where('customerEntityId', '==', companyDetails)
          .limit(1)
          .get()
          .catch(() => null);
        if (byEntity && !byEntity.empty) {
          compDoc = byEntity.docs[0] as any;
        }
      }

      if (!compDoc || !compDoc.exists) {
        return NextResponse.json({ success: false, error: 'Company not found' }, { status: 404 });
      }

      const compData = compDoc.data() || {};
      if (!isDebtStaff) {
        const isFran = isFranchiseeRole(resolvedProfile);
        if (isFran) {
          const canAccess = canFranchiseeAccessLead(compData as any, resolvedProfile);
          if (!canAccess) {
            return NextResponse.json(
              { success: false, error: 'Forbidden: You do not have access to this company.' },
              { status: 403 }
            );
          }
        } else {
          return NextResponse.json(
            { success: false, error: 'Forbidden: Unauthorized access.' },
            { status: 403 }
          );
        }
      }

      const phone = resolveCompanyPhoneNumber(compData);
      const contacts = Array.isArray(compData.contacts) ? compData.contacts : [];
      const sixMonthsAgoStr = format(subMonths(new Date(), 6), 'yyyy-MM-dd');
      const INVOICE_STATS_SELECT = [
        'invoiceDate',
        'date',
        'periodEndDate',
        'createdAt',
        'dueDate',
        'paymentDueDate',
        'due_date',
        'invoiceDueDate',
        'paidAt',
        'paidDate',
        'datePaid',
        'paymentDate',
        'updatedAt',
        'lastModifiedAt',
        'status',
        'invoiceStatus',
        'isPaid',
        'accountingPaid',
        'isDeleted',
        'invoiceTotal',
        'totalIncGst',
        'totalAmountIncGst',
        'amount',
        'total',
        'invoiceDocumentID',
        'documentId',
        'invoiceNum',
        'payments',
        'creditMemos',
        'amountPaid',
        'paymentMethod',
        'paymentReference',
      ];

      const [metaSnap, invoicesSnap, paymentsSnap, canonicalCmSnap, legacyCmSnap] = await Promise.all([
        db.collection('debt_metadata').doc(compDoc.id).get().catch(() => null),
        db
          .collection('companies')
          .doc(compDoc.id)
          .collection('invoices')
          .where('invoiceDate', '>=', sixMonthsAgoStr)
          .orderBy('invoiceDate', 'desc')
          .select(...INVOICE_STATS_SELECT)
          .limit(60)
          .get()
          .catch(async () =>
            db
              .collection('companies')
              .doc(compDoc.id)
              .collection('invoices')
              .select(...INVOICE_STATS_SELECT)
              .limit(60)
              .get()
              .catch(() => ({ docs: [] } as any))
          ),
        db
          .collection('customer_payments')
          .where('companyId', '==', compDoc.id)
          .limit(200)
          .get()
          .catch(() => ({ docs: [] } as any)),
        db
          .collection('customer_credit_memos')
          .where('linkedCompanyId', '==', compDoc.id)
          .limit(200)
          .get()
          .catch(() => ({ docs: [] } as any)),
        db
          .collection('creditMemos')
          .where('companyId', '==', compDoc.id)
          .limit(200)
          .get()
          .catch(() => ({ docs: [] } as any)),
      ]);
      const metaData = metaSnap && metaSnap.exists ? metaSnap.data() || {} : {};
      const invoiceDocs = invoicesSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
      const paymentRecords = normalizeAndMergePaymentRecords(
        (paymentsSnap?.docs || []).map((d: any) => ({ id: d.id, ...d.data() })),
        invoiceDocs
      );
      const creditMemoRecords = normalizeAndMergeCreditMemoRecords(
        (canonicalCmSnap?.docs || []).map((d: any) => ({ id: d.id, ...d.data() })),
        (legacyCmSnap?.docs || []).map((d: any) => ({ id: d.id, ...d.data() })),
        invoiceDocs
      );

      const invoicingRules: CompanyInvoicingRules = {
        accountAdminFeeNotApplicable: compData.accountAdminFeeNotApplicable || 'No',
        customerInvoiceTerms: compData.customerInvoiceTerms || 'Net 15 Days (Default)',
        invoiceTerms: compData.invoiceTerms || '-',
        serviceFuelSurcharge: compData.serviceFuelSurcharge || 'Yes',
        serviceFuelSurchargeValue:
          compData.serviceFuelSurchargeValue !== undefined &&
          compData.serviceFuelSurchargeValue !== null &&
          String(compData.serviceFuelSurchargeValue).trim() !== ''
            ? compData.serviceFuelSurchargeValue
            : null,
        maapBankAcctNo:
          compData.maapBankAcctNo ||
          compData.maap_bank_acct_no ||
          compData.maapBankAccountNo ||
          '',
        customerPO:
          compData.customerPO ||
          compData.customerPo ||
          compData.poNumber ||
          compData.purchaseOrderNumber ||
          '',
        requiresPortalInvoiceSubmission: Boolean(compData.requiresPortalInvoiceSubmission),
        invoicePortalUrl: compData.invoicePortalUrl || '',
        rtaDisplayName: compData.rtaDisplayName || '',
        updateInvoiceDate: Boolean(compData.updateInvoiceDate),
        invoiceMethod: compData.invoiceMethod || '',
        invoiceConsolidationMethod: compData.invoiceConsolidationMethod || '',
        invoiceByEmail: Boolean(compData.invoiceByEmail),
        excludeFromBatchPrinting: Boolean(compData.excludeFromBatchPrinting),
        excludeFromDebtorCampaign: Boolean(compData.excludeFromDebtorCampaign),
        consolidatedInvoices: Boolean(compData.consolidatedInvoices),
        nationalAccounts: Boolean(compData.nationalAccounts),
        useHosName: Boolean(compData.useHosName),
      };

      const paymentStats = buildCustomerPaymentStats(compData, invoiceDocs, sixMonthsAgoStr);

      const rawCompanyPhoneFields: Array<{ label: string; value: any }> = [
        { label: 'Main Phone', value: compData.phone },
        { label: 'Customer Phone', value: compData.customerPhone },
        { label: 'Company Phone', value: compData.companyPhone },
        { label: 'Billing Phone', value: compData.billingPhone },
        { label: 'Accounts Phone', value: compData.accountsPhone },
        { label: 'Direct Phone', value: compData.directPhone },
        { label: 'Mobile', value: compData.mobile },
        { label: 'Telephone', value: compData.telephone },
        { label: 'Main Line', value: compData.mainPhone },
        { label: 'Contact Phone', value: compData.contactPhone },
      ];
      const seenPhoneDigits = new Set<string>();
      const companyPhones: Array<{ label: string; number: string }> = [];
      for (const field of rawCompanyPhoneFields) {
        const str = typeof field.value === 'string' || typeof field.value === 'number'
          ? String(field.value).trim()
          : '';
        if (!str) continue;
        const digits = str.replace(/[^\d+]/g, '');
        if (!digits || digits.length < 4 || seenPhoneDigits.has(digits)) continue;
        seenPhoneDigits.add(digits);
        companyPhones.push({ label: field.label, number: str });
      }

      return NextResponse.json({
        success: true,
        company: {
          id: compDoc.id,
          phone,
          customerPhone: compData.customerPhone || phone,
          companyPhones,
          contacts,
          companyName: compData.companyName || compData.name || '',
          accountNumber: compData.accountNumber || compData.customerEntityId || compData.netsuiteId || compDoc.id,
          email: compData.email || compData.billingEmail || compData.accountsEmail || '',
          requiresPortalInvoiceSubmission: Boolean(compData.requiresPortalInvoiceSubmission),
          invoicePortalUrl: compData.invoicePortalUrl || '',
          contactsLastVerifiedAt: metaData.contactsLastVerifiedAt || null,
          contactsLastVerifiedBy: metaData.contactsLastVerifiedBy || null,
          contactVerificationStatus: metaData.contactVerificationStatus || (metaData.contactsLastVerifiedAt ? 'verified' : 'unverified'),
          contactNeedsUpdateReason: metaData.contactNeedsUpdateReason || null,
          invoicingRules,
          paymentStats,
          paymentRecords,
          creditMemoRecords,
        },
      });
    }

    const singleCompanyId = (searchParams.get('companyId') || '').trim();
    if (singleCompanyId) {
      let isManager = false;
      if (callerUid) {
        isManager = canManageDebtAllocations(resolvedProfile, isSuperAdmin, callerUid);
      } else if (callerRole) {
        isManager = canManageDebtAllocations({ role: callerRole as any, email: callerEmail }, false);
      }

      const [fastAccount, usersSnap] = await Promise.all([
        loadSingleDebtAccountFast(db, singleCompanyId, searchParams.get('asOfDate') || undefined),
        db
          .collection('users')
          .select('firstName', 'lastName', 'displayName', 'email', 'role', 'activeRole', 'defaultRole', 'assignedRoles', 'disabled')
          .get()
          .catch(() => ({ docs: [] } as any)),
      ]);

      if (!fastAccount) {
        return NextResponse.json({ success: false, message: 'Account not found.' }, { status: 404 });
      }

      const teamMembers: DebtAssignedUser[] = [];
      usersSnap.docs.forEach((d: any) => {
        const u = d.data() || {};
        if (u.disabled === true || !isDebtManagementUser(u)) return;
        const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.displayName || u.email || 'Team Member';
        const email = u.email || '';
        const lowerEmail = email.toLowerCase();
        if (email && !lowerEmail.includes('test') && !lowerEmail.includes('bot')) {
          teamMembers.push({ uid: d.id, name, email });
        }
      });
      teamMembers.sort((a, b) => a.name.localeCompare(b.name));

      const targetAccount: DebtAccount =
        callerUid && fastAccount.invoices.length > 0
          ? {
              ...fastAccount,
              invoices: fastAccount.invoices.map((inv) => ({
                ...inv,
                isTaggedByCurrentUser: Boolean(inv.paymentWatchers?.some((w) => w.uid === callerUid)),
              })),
            }
          : fastAccount;

      const cachedAll = getCachedDebtAccounts(searchParams.get('asOfDate') || undefined);
      const prevAcc = cachedAll
        ? resolvePrevAssignedAccount(cachedAll, targetAccount, callerUid, callerEmail)
        : null;
      const nextAcc = cachedAll
        ? resolveNextAssignedAccount(cachedAll, targetAccount, callerUid, callerEmail)
        : null;

      return NextResponse.json({
        success: true,
        account: targetAccount,
        teamMembers,
        canManageAllocations: isManager,
        prevCompanyId: prevAcc?.companyId || null,
        nextCompanyId: nextAcc?.companyId || null,
      });
    }

    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const assignedTo = (searchParams.get('assignedTo') || 'all').trim();
    const agingBucket = (searchParams.get('agingBucket') || 'all').trim();
    const debtStatus = (searchParams.get('status') || 'all').trim();
    const asOfDate = searchParams.get('asOfDate') || undefined;
    const forceRefresh = searchParams.get('refresh') === '1';

    let isManager = false;
    if (callerUid) {
      isManager = canManageDebtAllocations(
        resolvedProfile,
        isSuperAdmin,
        callerUid
      );
    } else if (callerRole) {
      isManager = canManageDebtAllocations({ role: callerRole as any, email: callerEmail }, false);
    }

    const includeWithinTerms = searchParams.get('includeWithinTerms') === 'true';

    // 1. Load all overdue accounts & active staff/team members in parallel
    const [loadedAccounts, usersSnap] = await Promise.all([
      loadOverdueDebtAccounts(db, asOfDate, { forceRefresh, includeWithinTerms }),
      db
        .collection('users')
        .select('firstName', 'lastName', 'displayName', 'email', 'role', 'activeRole', 'defaultRole', 'assignedRoles', 'disabled')
        .get()
        .catch(() => ({ docs: [] } as any)),
    ]);

    let allAccounts = loadedAccounts;

    // 2. Compute overall summary based on visible accounts
    const summary = computeDebtSummary(allAccounts, asOfDate);

    // 3. Format active staff/team members who can handle debt collections
    const teamMembers: DebtAssignedUser[] = [];
    usersSnap.docs.forEach((d: any) => {
      const u = d.data() || {};
      if (u.disabled === true) return;
      if (!isDebtManagementUser(u)) return;

      const name = `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.displayName || u.email || 'Team Member';
      const email = u.email || '';
      const lowerEmail = email.toLowerCase();
      if (email && !lowerEmail.includes('test') && !lowerEmail.includes('bot')) {
        teamMembers.push({
          uid: d.id,
          name,
          email,
        });
      }
    });

    // Sort team members alphabetically
    teamMembers.sort((a, b) => a.name.localeCompare(b.name));

    // 4. Apply filters for the response list
    let filtered = allAccounts;

    if (search) {
      filtered = filtered.filter(
        (acc) =>
          acc.companyName.toLowerCase().includes(search) ||
          acc.accountNumber.toLowerCase().includes(search) ||
          acc.companyId.toLowerCase().includes(search) ||
          acc.invoices.some((inv) => inv.invoiceDocumentID.toLowerCase().includes(search)) ||
          (acc.withinTermsInvoices || []).some((inv) => inv.invoiceDocumentID.toLowerCase().includes(search))
      );
    }

    if (assignedTo !== 'all') {
      if (assignedTo === 'unassigned') {
        filtered = filtered.filter((acc) => !acc.assignedTo);
      } else {
        filtered = filtered.filter((acc) => acc.assignedTo?.uid === assignedTo);
      }
    }

    if (agingBucket !== 'all') {
      filtered = filtered.filter((acc) => acc.agingBucket === agingBucket);
    }

    if (debtStatus !== 'all') {
      filtered = filtered.filter((acc) => acc.debtStatus === debtStatus);
    }

    // Mark isTaggedByCurrentUser on each invoice
    if (callerUid) {
      filtered = filtered.map((acc) => ({
        ...acc,
        invoices: acc.invoices.map((inv) => ({
          ...inv,
          isTaggedByCurrentUser: Boolean(
            inv.paymentWatchers?.some((w) => w.uid === callerUid)
          ),
        })),
      }));
    }

    const { metadata: maapMetadata } = await getMaapPaymentsData(db).catch(() => ({
      metadata: null,
    }));

    return NextResponse.json({
      success: true,
      accounts: filtered,
      summary,
      teamMembers,
      maapMetadata,
    });
  } catch (error: any) {
    console.error('[GET /api/debt-management] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load debt collection accounts.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as DebtManagementPostRequest;
    if (!body || !body.action) {
      return NextResponse.json(
        { success: false, message: 'Missing required action parameter.' },
        { status: 400 }
      );
    }

    // Extract caller identity from header or fallback
    const callerName = req.headers.get('x-user-name') || 'Debt Team Specialist';
    const callerEmail = (req.headers.get('x-user-email') || 'finance@mailplus.com.au').trim().toLowerCase();
    const callerUid = (req.headers.get('x-user-uid') || '').trim();
    const callerRole = (req.headers.get('x-user-role') || '').trim();
    const author = { uid: callerUid || 'system-finance-user', name: callerName, email: callerEmail };

    let isManager = false;
    let canAccessDebt = false;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      const uData = userDoc && userDoc.exists ? userDoc.data() : null;
      const profile = uData || { role: callerRole as any, email: callerEmail };
      isManager = canManageDebtAllocations(profile, false, callerUid);
      canAccessDebt = canAccessDebtManagement(profile, false, callerUid);
    } else if (callerRole) {
      const profile = { role: callerRole as any, email: callerEmail };
      isManager = canManageDebtAllocations(profile, false);
      canAccessDebt = canAccessDebtManagement(profile, false);
    }

    invalidateDebtAccountsCache();

    switch (body.action) {
      case 'assign_even_split': {
        if (!isManager) {
          return NextResponse.json(
            {
              success: false,
              message: 'Forbidden. Only Admins, Superadmins, and Finance Managers can allocate or reassign debt accounts.',
            },
            { status: 403 }
          );
        }

        const { teamMembers, companyIds, strategy } = body;
        if (!teamMembers || !teamMembers.length) {
          return NextResponse.json(
            { success: false, message: 'Please select at least one team member.' },
            { status: 400 }
          );
        }

        let targetIds = companyIds || [];
        let allAccountsCache: Awaited<ReturnType<typeof loadOverdueDebtAccounts>> | null = null;
        if (!targetIds.length || (strategy && strategy !== 'even_count')) {
          allAccountsCache = await loadOverdueDebtAccounts(db);
        }
        if (!targetIds.length && allAccountsCache) {
          targetIds = allAccountsCache.filter((a) => !a.assignedTo).map((a) => a.companyId);
        }

        if (!targetIds.length) {
          return NextResponse.json({
            success: true,
            message: 'No unassigned accounts found to distribute.',
            assignedCount: 0,
          });
        }

        let assignments: Array<{ companyId: string; assignedTo: DebtAssignedUser }>;
        if (strategy && strategy !== 'even_count' && allAccountsCache) {
          const { distributeAccountsByQuota } = await import('@/lib/debt-management/allocation-engine');
          const idSet = new Set(targetIds);
          const targetAccounts = allAccountsCache.filter((a) => idSet.has(a.companyId));
          const targetsSnap = await db.doc('debt_allocation_settings/team_targets').get().catch(() => null);
          const savedTargets = targetsSnap?.exists ? targetsSnap.data()?.targets || [] : [];
          const tMap = new Map<string, any>(savedTargets.map((t: any) => [t.uid, t]));
          const pool = teamMembers.map((m: any) => {
            const t = tMap.get(m.uid);
            return {
              uid: m.uid,
              name: m.name,
              email: m.email,
              status: 'active' as const,
              targetSharePct: t?.targetSharePct ?? 0,
              maxAccounts: t?.maxAccounts ?? null,
              maxBalance: t?.maxBalance ?? null,
            };
          });
          assignments = distributeAccountsByQuota(targetAccounts, allAccountsCache, pool, strategy, author.name);
        } else {
          assignments = distributeAccountsEvenly(targetIds, teamMembers);
        }

        const batch = db.batch();
        const nowIso = new Date().toISOString();

        for (const item of assignments) {
          const metaRef = db.collection('debt_metadata').doc(item.companyId);
          batch.set(
            metaRef,
            {
              companyId: item.companyId,
              assignedTo: {
                ...item.assignedTo,
                assignedBy: author.name,
              },
              coveredFor: null,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }

        await batch.commit();

        return NextResponse.json({
          success: true,
          message: `Evenly distributed ${assignments.length} accounts across ${teamMembers.length} team members.`,
          assignedCount: assignments.length,
        });
      }

      case 'assign_single': {
        if (!isManager) {
          return NextResponse.json(
            {
              success: false,
              message: 'Forbidden. Only Admins, Superadmins, and Finance Managers can allocate or reassign debt accounts.',
            },
            { status: 403 }
          );
        }

        const { companyId, assignedTo } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const metaRef = db.collection('debt_metadata').doc(companyId);
        await metaRef.set(
          {
            companyId,
            assignedTo: assignedTo
              ? {
                ...assignedTo,
                assignedAt: new Date().toISOString(),
                assignedBy: author.name,
              }
              : null,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        );

        return NextResponse.json({
          success: true,
          message: assignedTo
            ? `Assigned account to ${assignedTo.name}.`
            : 'Unassigned account successfully.',
        });
      }

      case 'add_to_my_list': {
        if ((callerUid || callerRole) && !canAccessDebt) {
          return NextResponse.json(
            {
              success: false,
              message: 'Forbidden. You are not authorized to manage debt accounts.',
            },
            { status: 403 }
          );
        }

        const { companyId } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }
        if (!callerUid) {
          return NextResponse.json(
            { success: false, message: 'Sign in required to add an account to your list.' },
            { status: 401 }
          );
        }

        const nowIso = new Date().toISOString();
        const selfAssignee: DebtAssignedUser = {
          uid: callerUid,
          name: author.name,
          email: author.email || callerEmail,
          assignedAt: nowIso,
          assignedBy: author.name,
        };

        const metaRef = db.collection('debt_metadata').doc(companyId);
        await metaRef.set(
          {
            companyId,
            assignedTo: selfAssignee,
            updatedAt: nowIso,
          },
          { merge: true }
        );

        return NextResponse.json({
          success: true,
          message: 'Added account to your list.',
          assignedTo: selfAssignee,
        });
      }

      case 'log_call_note': {
        const { companyId, note, outcome } = body;
        if (!companyId || !note || !outcome) {
          return NextResponse.json(
            { success: false, message: 'Missing required note or call outcome.' },
            { status: 400 }
          );
        }

        const createdNote = await recordDebtCallNote(db, body, author);
        return NextResponse.json({
          success: true,
          message: 'Call note logged successfully.',
          note: createdNote,
        });
      }

      case 'adjust_pricing': {
        const { companyId } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await applyCustomerPricingAdjustment(db, body, author);
        return NextResponse.json({
          success: true,
          message: 'Pricing concession applied successfully.',
          changes: res.changes,
        });
      }

      case 'update_invoice_portal': {
        const { companyId, requiresPortalInvoiceSubmission, invoicePortalUrl } = body as any;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await updateCustomerInvoicePortalSettings(
          db,
          {
            companyId,
            requiresPortalInvoiceSubmission: Boolean(requiresPortalInvoiceSubmission),
            invoicePortalUrl: typeof invoicePortalUrl === 'string' ? invoicePortalUrl : '',
          },
          author
        );
        return NextResponse.json({
          success: true,
          message: 'Invoice portal settings updated on company & lead records.',
          requiresPortalInvoiceSubmission: res.requiresPortalInvoiceSubmission,
          invoicePortalUrl: res.invoicePortalUrl,
        });
      }

      case 'send_cancellation_request': {
        const { companyId, cancellationReason } = body;
        if (!companyId || !cancellationReason) {
          return NextResponse.json(
            { success: false, message: 'Missing cancellation reason.' },
            { status: 400 }
          );
        }

        const res = await escalateDebtCancellationRequest(db, body, author);
        return NextResponse.json({
          success: true,
          message: 'Cancellation escalation sent to Sarah Hart in Customer Success.',
          cancellationId: res.cancellationId,
        });
      }

      case 'toggle_invoice_payment_watch': {
        const { companyId, invoiceId, invoiceDocumentID, watch } = body;
        if (!invoiceId) {
          return NextResponse.json(
            { success: false, message: 'Missing invoiceId.' },
            { status: 400 }
          );
        }

        const res = await toggleInvoicePaymentWatch(db, {
          companyId,
          invoiceId,
          invoiceDocumentID,
          watcher: author,
          explicitWatch: watch,
        });

        return NextResponse.json({
          success: true,
          isWatching: res.isWatching,
          watchers: res.watchers,
          message: res.isWatching
            ? `Tagged! You will be notified via email & in-app as soon as this invoice is paid.`
            : 'Payment alert untagged.',
        });
      }

      case 'send_invoices_email': {
        const {
          companyId,
          companyName,
          accountNumber,
          contactName,
          recipientEmails,
          ccEmails,
          subject,
          customMessage,
          invoices = [],
          statementItems,
          attachments,
          totalOverdueBalance,
          sendMode = 'statement',
        } = body as any;

        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        if (!recipientEmails || !Array.isArray(recipientEmails) || recipientEmails.length === 0) {
          return NextResponse.json(
            { success: false, message: 'Please provide at least one recipient email address.' },
            { status: 400 }
          );
        }

        const hasStatementItems = Array.isArray(statementItems) && statementItems.length > 0;
        const hasInvoices = Array.isArray(invoices) && invoices.length > 0;

        if (!hasStatementItems && !hasInvoices) {
          return NextResponse.json(
            { success: false, message: 'Please include at least one statement item or invoice.' },
            { status: 400 }
          );
        }

        // Lookup MAAP account number, ABN, address, franchisee, and terms from company doc
        let maapBankAcctNo = (body as any).maapBankAcctNo;
        let compAbn = '';
        let compAddress: any = '';
        let compFranchiseeName = '';
        let compTerms = '';
        const compDoc = await db.collection('companies').doc(companyId).get().catch(() => null);
        if (compDoc && compDoc.exists) {
          const cData = compDoc.data() || {};
          if (!maapBankAcctNo) {
            maapBankAcctNo = cData?.maapBankAcctNo || cData?.maap_bank_acct_no || cData?.accountNumber;
          }
          compAbn = cData?.abn || cData?.companyAbn || '';
          compAddress = resolveCompanyAddressForPdf(cData);
          compFranchiseeName = cData?.franchiseeName || cData?.franchisee || cData?.assignedFranchisee || '';
          compTerms = cData?.customerInvoiceTerms || cData?.invoiceTerms || '';
        }

        const calculatedTotal =
          totalOverdueBalance ??
          (hasStatementItems
            ? statementItems.reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0)
            : invoices.reduce((sum: number, inv: any) => sum + (Number(inv.invoiceTotal) || 0), 0));

        const itemRefsList = hasStatementItems
          ? statementItems.map((item: any) => item.reference || item.id).join(', ')
          : invoices.map((inv: any) => inv.invoiceDocumentID || inv.id).join(', ');
        const itemCount = hasStatementItems ? statementItems.length : invoices.length;

        const effectiveSubject =
          subject ||
          `Overdue Invoices Statement - ${companyName || 'MailPlus Customer'} (${itemCount} item(s))`;

        const validAttachments: Array<{ name: string; url: string }> = Array.isArray(attachments)
          ? attachments.filter((a: any) => a && typeof a.name === 'string' && typeof a.url === 'string')
          : [];

        // Attach Account Statement as PDF when sendMode is 'statement' or 'both'
        if (sendMode === 'statement' || sendMode === 'both') {
          const statementPdf = buildDebtStatementPdfDataUri({
            companyName: companyName || 'Valued Customer',
            accountNumber: accountNumber || '',
            abn: compAbn,
            invoices,
            statementItems: hasStatementItems ? statementItems : undefined,
          });
          validAttachments.push(statementPdf);
        }

        // Attach selected invoices as PDF files when sendMode is 'invoices' or 'both'
        if ((sendMode === 'invoices' || sendMode === 'both') && hasInvoices) {
          const fullInvDocs = await Promise.all(
            invoices.map((inv: any) =>
              db
                .collection('companies')
                .doc(companyId)
                .collection('invoices')
                .doc(String(inv.id))
                .get()
                .catch(() => null)
            )
          );

          invoices.forEach((inv: any, idx: number) => {
            const fullData = fullInvDocs[idx]?.exists ? fullInvDocs[idx]!.data() || {} : {};
            const pdfAtt = buildDebtInvoicePdfDataUri(
              {
                ...fullData,
                ...inv,
                lines: fullData.lines || inv.lines,
                customerPO: fullData.customerPO || fullData.customerPo || fullData.poNumber || inv.customerPO,
                subtotalExGst: inv.subtotalExGst ?? fullData.subtotalExGst,
                gstTotal: inv.gstTotal ?? fullData.gstTotal,
                franchiseeName: fullData.franchiseeName || fullData.franchisee || inv.franchiseeName || compFranchiseeName,
                billingAddress: fullData.billingAddress || fullData.companyAddress,
                periodStartDate: fullData.periodStartDate || fullData.startDate,
                periodEndDate: fullData.periodEndDate || fullData.endDate,
                invoiceTerms: fullData.customerInvoiceTerms || fullData.invoiceTerms || fullData.terms || compTerms,
              },
              {
                companyName: companyName || 'Valued Customer',
                accountNumber: accountNumber || '',
                abn: compAbn,
                address: compAddress,
                maapBankAcctNo,
                franchiseeName: compFranchiseeName,
                customerInvoiceTerms: compTerms,
              }
            );
            validAttachments.push(pdfAtt);
          });
        }

        // Dispatch Email
        const dispatchRes = await sendOverdueInvoicesEmail({
          companyName: companyName || 'Valued Customer',
          accountNumber: accountNumber || '',
          contactName: contactName || '',
          recipientEmails,
          ccEmails,
          subject: effectiveSubject,
          customMessage,
          invoices,
          statementItems: hasStatementItems ? statementItems : undefined,
          attachments: validAttachments.length > 0 ? validAttachments : undefined,
          totalOverdueBalance: calculatedTotal,
          collectorName: author.name || 'MailPlus Credit Management',
          collectorEmail: author.email || 'accounts@mailplus.com.au',
          maapBankAcctNo,
          sendMode,
        });

        // Record a DebtCallNote in the audit trail
        const attachmentNote =
          validAttachments.length > 0
            ? ` | Attachments (${validAttachments.length}): ${validAttachments.map((a) => a.name).join(', ')}`
            : '';
        const modeLabel =
          sendMode === 'invoices'
            ? 'selected invoice(s)'
            : sendMode === 'both'
            ? 'statement & selected invoice(s)'
            : 'statement';
        const noteText = `Emailed ${modeLabel} with ${itemCount} item(s) [${itemRefsList}] totaling $${calculatedTotal.toFixed(
          2
        )} to ${recipientEmails.join(', ')}${ccEmails?.length ? ` (CC: ${ccEmails.join(', ')})` : ''}${attachmentNote}.${customMessage ? `\n\nNotes: "${customMessage}"` : ''
          }`;

        await recordDebtCallNote(
          db,
          {
            action: 'log_call_note',
            companyId,
            note: noteText,
            outcome: 'Sent Email / SMS',
          },
          author,
          { updateLastContacted: true, contactMethod: 'email' }
        );

        return NextResponse.json({
          success: true,
          message: `Statement email with ${itemCount} item(s) sent successfully to ${recipientEmails.join(
            ', '
          )}.`,
          simulated: dispatchRes.simulated,
        });
      }

      case 'mark_invoice_paid': {
        return NextResponse.json(
          {
            success: false,
            message: 'Manual marking of invoices as paid is disabled in Debt Management.',
          },
          { status: 403 }
        );
      }

      case 'set_rta_customer_status': {
        const { companyId, rtaAction, nsId, reason } = body;
        if (!companyId || (rtaAction !== 'deactivate' && rtaAction !== 'activate')) {
          return NextResponse.json(
            { success: false, message: 'Missing or invalid companyId / rtaAction.' },
            { status: 400 }
          );
        }

        const {
          deactivateMailPlusCustomerOnServer,
          activateMailPlusCustomerOnServer,
        } = await import('@/services/mailplus-customer-deactivation-server');

        const apiResult =
          rtaAction === 'deactivate'
            ? await deactivateMailPlusCustomerOnServer({
                leadId: companyId,
                nsId,
                triggeredBy: author.name,
              })
            : await activateMailPlusCustomerOnServer({
                leadId: companyId,
                nsId,
                triggeredBy: author.name,
              });

        if (!apiResult.success) {
          return NextResponse.json(
            { success: false, message: apiResult.message || 'RTA (ShipMate) API call failed.' },
            { status: 502 }
          );
        }

        const actionVerb = rtaAction === 'deactivate' ? 'deactivated' : 'reactivated';
        const auditNote = `RTA (ShipMate) customer account ${actionVerb} (ns_id: ${apiResult.nsId || companyId}) via Debt Management by ${author.name}.${reason ? ` Reason: ${reason}` : ''}`;

        await recordDebtCallNote(
          db,
          {
            action: 'log_call_note',
            companyId,
            note: auditNote,
            outcome: 'General Note',
          },
          author,
          { updateLastContacted: false }
        );

        invalidateDebtAccountsCache();

        return NextResponse.json({
          success: true,
          nsId: apiResult.nsId,
          mailplusCustomerDeactivated: rtaAction === 'deactivate',
          message: apiResult.message,
        });
      }

      case 'confirm_contacts_verified': {
        const { companyId, note } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await confirmContactsVerified(db, companyId, author, note);
        return NextResponse.json({
          success: true,
          message: 'Customer contact details confirmed as up-to-date.',
          contactsLastVerifiedAt: res.contactsLastVerifiedAt,
        });
      }

      case 'flag_contact_needs_update': {
        const { companyId, contactId, contactName, reason } = body;
        if (!companyId) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId.' },
            { status: 400 }
          );
        }

        const res = await flagContactNeedsUpdate(
          db,
          {
            companyId,
            contactId,
            contactName,
            reason: reason || 'Contact no longer at company / wrong number',
          },
          author
        );
        return NextResponse.json({
          success: true,
          message: 'Contact flagged for update.',
          contactFlaggedAt: res.contactFlaggedAt,
          contacts: res.contacts,
        });
      }

      case 'upsert_debt_contact': {
        const { companyId, contact } = body;
        if (!companyId || !contact || (!contact.firstName && !contact.name)) {
          return NextResponse.json(
            { success: false, message: 'Missing companyId or contact name.' },
            { status: 400 }
          );
        }

        const res = await upsertDebtContact(db, { action: 'upsert_debt_contact', companyId, contact }, author);
        return NextResponse.json({
          success: true,
          message: `Contact ${res.contact.name} saved and marked verified.`,
          contact: res.contact,
          contacts: res.contacts,
          contactsLastVerifiedAt: res.contactsLastVerifiedAt,
        });
      }

      default:
        return NextResponse.json(
          { success: false, message: `Unsupported action "${(body as any).action}".` },
          { status: 400 }
        );
    }
  } catch (error: any) {
    console.error('[POST /api/debt-management] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Operation failed.' },
      { status: 500 }
    );
  }
}
