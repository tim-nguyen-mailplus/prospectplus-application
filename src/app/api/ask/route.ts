import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { askQueryFlow } from '@/ai/flows/ask-query-flow';
import {
  validateQuerySpec,
  isQuerySpecSafe,
  getSydneyDateBoundaries,
  buildSearchDiagnostic,
  QuerySpec,
  UserAiTrainingConfig,
  AskPageContext
} from '@/lib/ask/query-spec';
import {
  resolvePageContext,
  executeAssistantTool,
  preparePendingAction
} from '@/lib/ask/assistant-tools';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { resolveImpersonatedUid } from '@/lib/api-auth';
import {
  getInvoiceLineItems,
  isFuelSurchargeLineItem,
  isAccountAdminFeeLineItem
} from '@/lib/utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const SUBCOLLECTION_GROUPS = new Set([
  'activity',
  'tasks',
  'appointments',
  'contacts',
  'scfs',
  'routes',
  'invoices',
  'buckethistory',
  'leadhistory',
  'notes',
  'emails',
  'transcripts',
  'debt_notes',
  'invoice_templates',
  'localMileJobs',
  'shipMateJobs',
  'staffNotes',
  'scorecards',
  'addresses',
  'address_book',
  'journey_states',
  'creditMemos'
]);

const FIELD_ALIASES: Record<string, Record<string, string>> = {
  franchisees: {
    territory: 'territoryRaw'
  },
  tickets: {
    assignee: 'assignedUser',
    company: 'customerCompany',
    companyName: 'customerCompany',
    customer: 'customerCompany',
    accountNumber: 'customerAccountNumber',
    barcode: 'trackingIdentifier'
  },
  services: {
    name: 'netsuiteItemName',
    rate: 'basePrice'
  },
  products: {
    rate: 'salesPriceExcGst',
    category: 'carrier',
    type: 'productType'
  },
  leads: {
    industry: 'industryCategory'
  },
  companies: {
    industry: 'industryCategory'
  }
};

const PRIORITY_COLUMNS: Record<string, string[]> = {
  leads: [
    'companyName', 'customerStatus', 'bucket', 'franchisee', 'state',
    'totalScore', 'accountManagerAssigned', 'dialerAssigned', 'dateLeadEntered', 'followUpDate'
  ],
  companies: [
    'companyName', 'customerStatus', 'accountType', 'franchisee', 'state',
    'accountManagerAssigned', 'salesRepAssigned', 'mpexInvoicingCycle', 'hasShipMateJob', 'shipMateJobCount'
  ],
  lpo_leads: [
    'lpoName', 'lpoOwnerName', 'status', 'lpoTier', 'state',
    'postcode', 'linkStatus', 'isConverted', 'linkedFranchiseeName', 'salesRep'
  ],
  invoices: [
    'companyName', 'invoiceDocumentID', 'invoiceDate', 'services', 'serviceRate',
    'serviceAmount', 'fuelSurchargeAmount', 'fuelSurchargePercent', 'invoiceTotal',
    'invoiceStatus', 'franchisee'
  ],
  cs_requests: [
    'companyName', 'requestType', 'status', 'franchisee', 'cancellationTheme',
    'originalMRR', 'savedMRR', 'mrrDelta', 'effectiveDate', 'requestedDate'
  ],
  cancellations: [
    'companyName', 'status', 'cancellationTheme', 'cancellationReason',
    'saveStrategy', 'originalMRR', 'franchisee', 'requestedDate', 'cancellationDate'
  ],
  onboardingRequests: [
    'companyName', 'contactName', 'status', 'priority', 'assignedToName',
    'requestedByName', 'isLpoPlus', 'requestedAt', 'completedAt'
  ],
  tickets: [
    'ticketNumber', 'customerCompany', 'customerAccountNumber', 'trackingIdentifier', 'status',
    'priority', 'enquiryType', 'description', 'notes', 'staffNotes', 'assignedUser', 'franchisee', 'createdAt'
  ],
  packages: [
    'code', 'customer_name', 'franchisee_name', 'delivery_speed',
    'is_delivered', 'package_price', 'order_number', 'latest_scan_at'
  ],
  services: [
    'netsuiteItemName', 'code', 'category', 'basePrice', 'gstApplicable',
    'partnerCommissionRate', 'isActive'
  ],
  products: [
    'name', 'carrier', 'productType', 'pricePlan', 'deliverySpeed',
    'salesPriceExcGst', 'salesPriceIncGst', 'isActive'
  ],
  franchisees: [
    'name', 'territoryRaw', 'mainContact', 'email', 'mobile',
    'isCompanyOwned', 'mpExpressActivated', 'mpStarTrackActivated', 'salesRepAssigned'
  ],
  appointments: [
    'companyName', 'duedate', 'starttime', 'appointmentStatus',
    'assignedTo', 'amName', 'dialerAssigned', 'franchisee'
  ],
  tasks: [
    'title', 'companyName', 'dueDate', 'isCompleted', 'author', 'dialerAssigned', 'createdAt'
  ],
  activity: [
    'companyName', 'type', 'author', 'date', 'duration', 'notes', 'syncedWithNetSuite'
  ],
  scfs: [
    'companyName', 'status', 'accountType', 'startDate', 'createdByName',
    'signerName', 'acceptedAt', 'createdAt', 'franchisee'
  ],
  buckethistory: [
    'companyName', 'oldBucket', 'newBucket', 'author', 'date', 'franchisee'
  ],
  leadhistory: [
    'companyName', 'oldBucket', 'newBucket', 'author', 'date', 'franchisee'
  ],
  marketing_campaigns: [
    'name', 'status', 'campaignType', 'subjectLine', 'senderName', 'sentAt', 'scheduledAt'
  ],
  campaign_deliveries: [
    'campaignName', 'companyName', 'leadEmail', 'status', 'subject', 'sentAt', 'openedAt', 'clickedAt'
  ],
  franchise_prospects: [
    'fullName', 'status', 'preferredState', 'preferredTerritory', 'email', 'phone', 'submittedAt'
  ],
  franchisee_presales: [
    'franchiseeName', 'status', 'step1Status', 'step2Status', 'step3Status', 'step4Status', 'createdAt'
  ],
  partner_locations: [
    'name', 'locationType', 'suburb', 'state', 'postCode', 'phone', 'internalId'
  ],
  operators: [
    'givenNames', 'surname', 'operatorStatus', 'employment', 'contactPhone', 'contactEmail', 'mainFranchiseeId'
  ],
  accounts_enquiries: [
    'companyName', 'enquiryType', 'status', 'owner', 'monthlySpend', 'currentFuelSurchargeRate', 'offeredFuelSurchargeRate', 'franchisee', 'createdAt'
  ],
  customer_credit_memos: [
    'creditMemoNumber', 'creditDate', 'companyName', 'invoiceDocumentNumber', 'amountIncGst', 'creditType', 'franchiseeName'
  ],
  customer_payments: [
    'paymentNumber', 'paymentDate', 'companyName', 'invoiceDocumentNumber', 'amountPaid', 'paymentMethod', 'franchiseeName'
  ],
  franchisee_bills: [
    'billNumber', 'billingMonth', 'franchiseeName', 'customerName', 'billTotalIncGst', 'franchisorRetainedExGst', 'status'
  ],
  franchisee_bill_credits: [
    'creditNumber', 'creditDate', 'franchiseeName', 'customerName', 'amountIncGst', 'status'
  ],
  franchisee_commission_summaries: [
    'billingMonth', 'franchiseeName', 'totalInvoicedExGst', 'totalCommissionExGst', 'totalRetainedExGst', 'billCount', 'status'
  ],
  franchisee_invoicing_completions: [
    'billingMonth', 'franchiseeName', 'status', 'invoiceCount', 'totalAmount', 'completedAt', 'completedByName'
  ],
  invoice_rate_changes: [
    'companyName', 'invoiceNumber', 'serviceName', 'oldRate', 'newRate', 'changedBy', 'changedAt'
  ],
  surcharges_and_fees: [
    'name', 'type', 'rate', 'percent', 'effectiveFrom', 'effectiveTo', 'isActive'
  ],
  debt_notes: [
    'companyName', 'author', 'outcome', 'note', 'followUpDate', 'createdAt', 'franchisee'
  ],
  debt_allocation_logs: [
    'companyName', 'assignedTo', 'previousAssignee', 'allocatedBy', 'reason', 'createdAt'
  ],
  surveys: [
    'title', 'type', 'recipientType', 'status', 'createdByName', 'createdAt'
  ],
  survey_responses: [
    'surveyTitle', 'recipientType', 'companyName', 'franchiseeName', 'score', 'npsCategory', 'submittedAt'
  ],
  exportRequests: [
    'requestedByName', 'exportType', 'module', 'status', 'recordCount', 'requestedAt', 'reviewedByName'
  ],
  company_identity_change_requests: [
    'companyName', 'requestedName', 'abn', 'status', 'requestedByName', 'createdAt'
  ],
  run_schedules: [
    'franchiseeName', 'runName', 'driverName', 'dayOfWeek', 'status'
  ],
  training_sessions: [
    'title', 'trainerName', 'attendeeName', 'franchiseeName', 'status', 'scheduledDate'
  ],
  invoice_templates: [
    'companyName', 'franchisee', 'invoicingCycle', 'includeFuelSurcharge', 'fuelSurchargePercent', 'isActive', 'updatedAt'
  ],
  localMileJobs: [
    'jobId', 'companyName', 'status', 'pickupSuburb', 'deliverySuburb', 'franchisee', 'createdAt'
  ],
  shipMateJobs: [
    'jobId', 'companyName', 'status', 'carrier', 'serviceName', 'trackingNumber', 'franchisee', 'createdAt'
  ],
  staffNotes: [
    'author', 'content', 'timestamp', 'ticketId'
  ],
  scorecards: [
    'companyName', 'agentName', 'score', 'totalScore', 'evaluator', 'createdAt'
  ],
  addresses: [
    'companyName', 'street', 'city', 'state', 'zip', 'addressType'
  ],
  address_book: [
    'companyName', 'name', 'street', 'city', 'state', 'zip', 'phone'
  ],
  journey_states: [
    'journeyName', 'companyName', 'status', 'currentStep', 'updatedAt'
  ],
  creditMemos: [
    'creditMemoNumber', 'creditDate', 'companyName', 'invoiceNumber', 'amountIncGst', 'franchisee'
  ]
};

const parseDateString = (dateVal: any): Date | null => {
  if (!dateVal) return null;
  if (dateVal instanceof Date) {
    const d = new Date(dateVal);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (typeof dateVal === 'object') {
    if (typeof dateVal.toDate === 'function') {
      const d = dateVal.toDate();
      d.setHours(0, 0, 0, 0);
      return d;
    }
    if ('seconds' in dateVal && 'nanoseconds' in dateVal) {
      const d = new Date(dateVal.seconds * 1000 + dateVal.nanoseconds / 1000000);
      d.setHours(0, 0, 0, 0);
      return d;
    }
    if ('_seconds' in dateVal) {
      const d = new Date(dateVal._seconds * 1000);
      d.setHours(0, 0, 0, 0);
      return d;
    }
  }
  let cleaned = String(dateVal).trim();
  cleaned = cleaned.replace(/\s*\([^)]*\)$/, '');
  const dateTimeParts = cleaned.split(' ');
  const datePart = dateTimeParts[0];
  const dateParts = datePart.split('/');
  if (dateParts.length === 3) {
    const [day, month, year] = dateParts.map(Number);
    if (!isNaN(day) && !isNaN(month) && !isNaN(year)) {
      const fullYear = year < 100 ? 2000 + year : year;
      return new Date(fullYear, month - 1, day, 0, 0, 0, 0);
    }
  }
  const date = new Date(cleaned);
  if (isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
};

function parseNumericValue(val: any): number {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9.-]/g, '');
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function getNestedValue(obj: any, path: string): any {
  if (!obj || !path) return undefined;
  if (path in obj) return obj[path];
  return path.split('.').reduce((acc, key) => (acc && acc[key] !== undefined ? acc[key] : undefined), obj);
}

function selectOrderedColumns(collection: string, rows: any[]): string[] {
  if (!rows || rows.length === 0) return [];
  const allKeys = new Set<string>();
  for (const row of rows.slice(0, 25)) {
    Object.keys(row).forEach((k) => {
      if (k !== 'id' && !k.startsWith('_') && typeof row[k] !== 'object') {
        allKeys.add(k);
      }
    });
  }

  const preferred = PRIORITY_COLUMNS[collection] || [];
  const ordered: string[] = [];

  for (const col of preferred) {
    if (allKeys.has(col)) {
      ordered.push(col);
      allKeys.delete(col);
    }
  }

  for (const remaining of Array.from(allKeys)) {
    ordered.push(remaining);
  }

  return ordered;
}

/**
 * Enriches subcollection group documents with parent company/lead metadata
 * (companyName, franchisee, leadId) when not already stored on the subdocument.
 */
function extractInvoiceChargeBreakdown(inv: Record<string, any>, docId: string) {
  const lineItems = getInvoiceLineItems(inv);
  const fuelLines = lineItems.filter((it) => isFuelSurchargeLineItem(it));
  const adminLines = lineItems.filter((it) => isAccountAdminFeeLineItem(it));
  const serviceLines = lineItems.filter(
    (it) => !isFuelSurchargeLineItem(it) && !isAccountAdminFeeLineItem(it)
  );

  const serviceAmount = Number(
    serviceLines
      .reduce((sum, it) => sum + Number(it.totalAmount ?? Number(it.rate || 0) * Number(it.qty || 1)), 0)
      .toFixed(2)
  );

  const services =
    serviceLines
      .map((it) => it.service || it.itemName || 'Service')
      .filter(Boolean)
      .join(', ') || '—';

  const serviceRate =
    serviceLines.length > 0
      ? serviceLines
          .map((it) => {
            const r = Number(it.rate || 0).toFixed(2);
            const q = Number(it.qty || 1);
            return q !== 1 ? `$${r} × ${q}` : `$${r}`;
          })
          .join(' | ')
      : '—';

  const fuelFromLines = fuelLines.reduce(
    (sum, it) => sum + Number(it.totalAmount ?? Number(it.rate || 0) * Number(it.qty || 1)),
    0
  );
  const fuelSurchargeAmount = Number(
    (fuelFromLines > 0 ? fuelFromLines : Number(inv.fuelSurchargeAmount || 0)).toFixed(2)
  );

  let fuelSurchargePercentNum: number | null = null;
  if (
    inv.fuelSurchargePercent !== undefined &&
    inv.fuelSurchargePercent !== null &&
    !Number.isNaN(Number(inv.fuelSurchargePercent))
  ) {
    fuelSurchargePercentNum = Number(Number(inv.fuelSurchargePercent).toFixed(2));
  } else if (fuelSurchargeAmount > 0 && serviceAmount > 0) {
    fuelSurchargePercentNum = Number(((fuelSurchargeAmount / serviceAmount) * 100).toFixed(2));
  }

  const fuelSurchargePercent =
    fuelSurchargePercentNum !== null ? `${fuelSurchargePercentNum.toFixed(2)}%` : '—';

  const adminFeeAmount = Number(
    adminLines
      .reduce((sum, it) => sum + Number(it.totalAmount ?? Number(it.rate || 0) * Number(it.qty || 1)), 0)
      .toFixed(2)
  );

  const invoiceTotal = Number(
    Number(
      inv.invoiceTotal ??
        inv.totalAmount ??
        inv.total ??
        serviceAmount + fuelSurchargeAmount + adminFeeAmount
    ).toFixed(2)
  );

  const invoiceNumber = String(
    inv.invoiceDocumentID || inv.invoiceNum || inv.tranId || inv.tranid || docId
  );

  return {
    invoiceNumber,
    services,
    serviceRate,
    serviceAmount,
    fuelSurchargeAmount,
    fuelSurchargePercent,
    fuelSurchargePercentNum,
    invoiceTotal
  };
}

async function enrichSubcollectionDocsWithParents(
  docs: FirebaseFirestore.QueryDocumentSnapshot[],
  db: FirebaseFirestore.Firestore
): Promise<any[]> {
  const parentRefsMap = new Map<string, FirebaseFirestore.DocumentReference>();
  const rawItems = docs.map((doc) => {
    const data = doc.data() || {};
    const parentDocRef = doc.ref.parent.parent;
    const parentId = parentDocRef?.id;
    const parentCol = parentDocRef?.parent?.id;
    if (
      parentDocRef &&
      (parentCol === 'companies' || parentCol === 'leads') &&
      (!data.companyName || !data.franchisee)
    ) {
      parentRefsMap.set(parentDocRef.path, parentDocRef);
    }
    return {
      id: doc.id,
      _parentPath: parentDocRef?.path,
      _parentId: parentId,
      _parentCol: parentCol,
      ...data
    };
  });

  const parentDataByPath = new Map<string, any>();
  const refsList = Array.from(parentRefsMap.values());

  // Fetch parents in chunks of 100 using db.getAll
  for (let i = 0; i < refsList.length; i += 100) {
    const chunk = refsList.slice(i, i + 100);
    if (chunk.length > 0) {
      try {
        const parentSnaps = await db.getAll(...chunk);
        for (const pSnap of parentSnaps) {
          if (pSnap.exists) {
            parentDataByPath.set(pSnap.ref.path, pSnap.data());
          }
        }
      } catch (err) {
        console.warn('[Ask Enrich Parents] Failed chunk fetch:', err);
      }
    }
  }

  return rawItems.map((item) => {
    const parentData = item._parentPath ? parentDataByPath.get(item._parentPath) : null;
    const enriched: any = { ...item };
    delete enriched._parentPath;
    delete enriched._parentId;
    delete enriched._parentCol;

    if (!enriched.leadId && item._parentId && (item._parentCol === 'companies' || item._parentCol === 'leads')) {
      enriched.leadId = item._parentId;
    }
    if (parentData) {
      if (!enriched.companyName) {
        enriched.companyName = parentData.companyName || parentData.name || parentData.customerName;
      }
      if (!enriched.franchisee) {
        enriched.franchisee = parentData.franchisee || parentData.franchiseeName;
      }
    }
    return enriched;
  });
}

/**
 * Helper to resolve franchisee name(s) for a user profile from all possible fields or Firestore lookup
 */
async function resolveUserFranchisee(userProfile: any, db: FirebaseFirestore.Firestore): Promise<string | string[] | null> {
  if (typeof userProfile.franchisee === 'string' && userProfile.franchisee.trim()) {
    return userProfile.franchisee.trim();
  }
  if (typeof userProfile.franchiseeName === 'string' && userProfile.franchiseeName.trim()) {
    return userProfile.franchiseeName.trim();
  }
  if (Array.isArray(userProfile.linkedFranchisees) && userProfile.linkedFranchisees.length > 0) {
    const names = userProfile.linkedFranchisees
      .map((f: any) => (typeof f === 'string' ? f : (f?.franchiseeName || f?.name)))
      .filter((n: any): n is string => typeof n === 'string' && n.trim().length > 0);
    if (names.length === 1) return names[0].trim();
    if (names.length > 1) return Array.from(new Set(names.map((n: string) => n.trim())));
  }

  const possibleIds: string[] = [];
  if (userProfile.franchiseeId) possibleIds.push(String(userProfile.franchiseeId));
  if (userProfile.franchiseeInternalId) possibleIds.push(String(userProfile.franchiseeInternalId));
  if (Array.isArray(userProfile.linkedFranchiseeIds)) {
    userProfile.linkedFranchiseeIds.forEach((id: any) => {
      if (id) possibleIds.push(String(id));
    });
  }

  const uniqueIds = Array.from(new Set(possibleIds)).filter(Boolean);
  const names: string[] = [];

  for (const franId of uniqueIds) {
    try {
      const franDoc = await db.collection('franchisees').doc(franId).get();
      if (franDoc.exists) {
        const name = franDoc.data()?.name || franDoc.data()?.franchiseeName || franDoc.data()?.territoryRaw;
        if (name && typeof name === 'string' && name.trim()) {
          names.push(name.trim());
          continue;
        }
      }

      const qSnap = await db.collection('franchisees').where('internalId', '==', franId).limit(1).get();
      if (!qSnap.empty) {
        const name = qSnap.docs[0].data()?.name || qSnap.docs[0].data()?.franchiseeName || qSnap.docs[0].data()?.territoryRaw;
        if (name && typeof name === 'string' && name.trim()) {
          names.push(name.trim());
          continue;
        }
      }
    } catch (err) {
      console.warn(`[resolveUserFranchisee] Error searching franchisee ${franId}:`, err);
    }
  }

  if (names.length === 1) return names[0];
  if (names.length > 1) return Array.from(new Set(names));

  const userEmail = userProfile.email || userProfile.personalEmail;
  if (userEmail && typeof userEmail === 'string') {
    try {
      const emailSnap = await db.collection('franchisees').where('email', '==', userEmail).limit(1).get();
      if (!emailSnap.empty) {
        const name = emailSnap.docs[0].data()?.name || emailSnap.docs[0].data()?.franchiseeName || emailSnap.docs[0].data()?.territoryRaw;
        if (name && typeof name === 'string' && name.trim()) {
          return name.trim();
        }
      }
    } catch (err) {
      console.warn(`[resolveUserFranchisee] Error matching by email:`, err);
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  try {
    // 1. Authenticate user
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized: Missing Authorization header' }, { status: 401 });
    }

    const idToken = authHeader.substring(7);
    let decodedToken;
    try {
      decodedToken = await getAuth(adminApp).verifyIdToken(idToken);
    } catch (err) {
      console.error('ID Token verification failed:', err);
      return NextResponse.json({ error: 'Unauthorized: Invalid ID Token' }, { status: 401 });
    }

    const uid = await resolveImpersonatedUid(request, decodedToken.uid);

    // 2. Fetch User Profile, Personal Training Config & Global Shared Team Training Config
    const [userDoc, trainingDoc, globalTrainingDoc] = await Promise.all([
      db.collection('users').doc(uid).get(),
      db.collection('users').doc(uid).collection('ai_training').doc('preferences').get(),
      db.collection('settings').doc('ask_global_training').get()
    ]);

    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 403 });
    }
    const userProfile = userDoc.data() || {};
    const isSuperAdmin = SUPER_ADMIN_UIDS.includes(uid) || Boolean(userProfile.isSuperAdmin);

    // Strictly block Franchisees (including role-switched or impersonated Franchisee sessions)
    if (!canAccessAskProspectPlus({ uid, ...userProfile } as any, isSuperAdmin)) {
      return NextResponse.json(
        { error: 'Forbidden: Ask Prospect+ is not available for Franchisee accounts.' },
        { status: 403 }
      );
    }

    const trainingConfig: UserAiTrainingConfig = trainingDoc.exists ? (trainingDoc.data() as UserAiTrainingConfig) : {};
    const globalTrainingData = globalTrainingDoc.exists ? globalTrainingDoc.data() || {} : {};
    const mergedVocabulary = [
      ...(Array.isArray(trainingConfig.customVocabulary) ? trainingConfig.customVocabulary : []),
      ...(Array.isArray(globalTrainingData.customVocabulary) ? globalTrainingData.customVocabulary : [])
    ];
    const mergedCorrections = [
      ...(Array.isArray(trainingConfig.corrections) ? trainingConfig.corrections : []),
      ...(Array.isArray(globalTrainingData.corrections) ? globalTrainingData.corrections : [])
    ];

    const role = (
      userProfile.activeRole ||
      userProfile.role ||
      userProfile.defaultRole ||
      (Array.isArray(userProfile.assignedRoles) && userProfile.assignedRoles[0]) ||
      ''
    ).trim();

    const userAssignedRoles: string[] = Array.isArray(userProfile.assignedRoles)
      ? userProfile.assignedRoles.map((r: any) => String(r).toLowerCase())
      : [];

    const privilegedRoles = [
      'admin', 'outbound admin', 'super user', 'superadmin', 'sales manager',
      'lead gen admin', 'field sales admin', 'operations', 'data admin', 'finance', 'debt management', 'finance manager'
    ];

    const isPrivileged = privilegedRoles.includes(role.toLowerCase()) ||
      userAssignedRoles.some(r => privilegedRoles.includes(r));

    const resolvedFranchisee = await resolveUserFranchisee(userProfile, db);

    if (resolvedFranchisee && !userProfile.franchisee) {
      const primaryFranName = Array.isArray(resolvedFranchisee) ? resolvedFranchisee[0] : resolvedFranchisee;
      db.collection('users').doc(uid).update({ franchisee: primaryFranName }).catch(err => {
        console.warn('Failed to backfill franchisee on user doc:', err);
      });
    }

    const franchiseeStr = Array.isArray(resolvedFranchisee)
      ? resolvedFranchisee.join(', ')
      : (resolvedFranchisee || '');

    const userDisplayName = (
      userProfile.displayName ||
      userProfile.name ||
      [userProfile.firstName, userProfile.lastName].filter(Boolean).join(' ') ||
      ''
    ).trim();

    // 3. Parse Request Body
    const body = await request.json();
    const { question, conversationHistory, previousSpec, pageContext } = body as {
      question?: string;
      conversationHistory?: any[];
      previousSpec?: any;
      pageContext?: AskPageContext | null;
    };
    if (!question || typeof question !== 'string') {
      return NextResponse.json({ error: 'Question is required' }, { status: 400 });
    }

    const resolvedPageCtx = await resolvePageContext(db, pageContext);

    let spec: QuerySpec;
    try {
      spec = await askQueryFlow({
        question,
        userProfile: {
          uid,
          email: userProfile.email || '',
          displayName: userDisplayName,
          activeRole: role,
          franchisee: franchiseeStr,
        },
        conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
        previousSpec: previousSpec || null,
        userTrainingConfig: {
          customInstructions: trainingConfig.customInstructions || '',
          defaultChartType: trainingConfig.defaultChartType || 'bar',
          customVocabulary: mergedVocabulary,
          corrections: mergedCorrections
        },
        pageContextSummary: resolvedPageCtx?.summary || undefined,
      });
    } catch (flowErr: any) {
      console.error('Genkit askQueryFlow failed:', flowErr);
      return NextResponse.json({
        error: "I couldn't process this question. You can rephrase it or click 'Teach AI' below to train Ask Prospect+ on what this phrase means.",
        searchDiagnostic: buildSearchDiagnostic(question, previousSpec),
        suggestions: [
          'Show my hot leads',
          'Count leads by status',
          'Show LPO+ leads in NSW',
          'Show invoices from last month'
        ]
      }, { status: 200 });
    }

    // 4. Server-side validation of the QuerySpec
    if (!validateQuerySpec(spec)) {
      return NextResponse.json({
        error: "I couldn't translate that question into a valid database query. Click 'Teach AI' below to map this term to the right collection or field.",
        searchDiagnostic: buildSearchDiagnostic(question, spec),
        suggestions: [
          'Show my hot leads',
          'Count leads by status',
          'Quotes sent this week'
        ]
      }, { status: 200 });
    }

    if (!isQuerySpecSafe(spec)) {
      return NextResponse.json({
        error: "To run this query, please narrow your search by specifying a date range (e.g. 'this week', 'last month') or a status/territory filter.",
        suggestions: [
          'Show my hot leads this week',
          'Count leads by status in NSW',
          'Quotes sent this month'
        ]
      }, { status: 200 });
    }

    // 4b. Handle AI Assistant Tool Execution (`intent === 'tool'`)
    if (spec.intent === 'tool' && spec.toolRequest) {
      try {
        const toolResponse = await executeAssistantTool(db, spec, resolvedPageCtx);
        return NextResponse.json({
          spec,
          toolResult: toolResponse.toolResult,
          humanSummary: toolResponse.humanSummary,
          insights: toolResponse.insights,
          suggestedFollowUps: toolResponse.suggestedFollowUps,
          chartType: 'none',
        });
      } catch (toolErr: any) {
        return NextResponse.json(
          { error: toolErr?.message || 'Failed to run assistant tool.' },
          { status: 200 }
        );
      }
    }

    // 4c. Handle Confirmation-Gated CRM Actions (`intent === 'action'`) — never mutates here!
    if (spec.intent === 'action' && spec.actionRequest) {
      try {
        const prepared = await preparePendingAction(db, spec, resolvedPageCtx);
        return NextResponse.json({
          spec,
          pendingAction: prepared.pendingAction,
          humanSummary: prepared.humanSummary,
          insights: spec.insights,
          suggestedFollowUps: spec.suggestedFollowUps,
          chartType: 'none',
        });
      } catch (actionErr: any) {
        return NextResponse.json(
          { error: actionErr?.message || 'Could not prepare CRM action.' },
          { status: 200 }
        );
      }
    }

    // 5. Normalize field aliases on spec
    const colAliases = FIELD_ALIASES[spec.collection] || {};
    spec.filters = spec.filters.map((f) => ({
      ...f,
      field: colAliases[f.field] || f.field
    }));
    if (spec.sort && colAliases[spec.sort.field]) {
      spec.sort.field = colAliases[spec.sort.field];
    }
    if (spec.groupBy && colAliases[spec.groupBy]) {
      spec.groupBy = colAliases[spec.groupBy];
    }
    if (spec.dateRange && colAliases[spec.dateRange.field]) {
      spec.dateRange.field = colAliases[spec.dateRange.field];
    }
    if (spec.aggregateField && colAliases[spec.aggregateField]) {
      spec.aggregateField = colAliases[spec.aggregateField];
    }

    // Detect multi-stage Account Manager pipeline breakdown queries (Quote Sent + In Trial + Signed)
    const qLower = question.toLowerCase();
    const isAmMultiStageQuestion =
      spec.aggregateOp === 'am_stage_breakdown' ||
      (qLower.includes('account manager') &&
        qLower.includes('quote') &&
        qLower.includes('trial') &&
        (qLower.includes('signed') || qLower.includes('won')));

    if (isAmMultiStageQuestion) {
      spec.collection = 'leads';
      spec.intent = 'aggregate';
      spec.groupBy = 'accountManagerAssigned';
      spec.aggregateOp = 'am_stage_breakdown';
      // Remove any single-stage status filter so all 3 stages (Quote Sent, In Trial, Signed) are evaluated
      spec.filters = spec.filters.filter(
        (f) => f.field !== 'customerStatus' && f.field !== 'status'
      );
      if (!spec.dateRange) {
        spec.dateRange = { field: 'dateLeadEntered', from: 'this_month' };
      }
    }

    // If user is privileged (Admin/Manager) and AI mistakenly added a self-UID filter on a rep field when the user isn't a rep,
    // or if a rep is querying their own leads where some docs store UID and others store DisplayName:
    const repAssignmentFields = [
      'dialerAssigned',
      'accountManagerAssigned',
      'salesRepAssigned',
      'fieldRepAssigned',
      'customerSuccessAssigned'
    ];
    spec.filters = spec.filters.map((f) => {
      if (
        repAssignmentFields.includes(f.field) &&
        f.op === '==' &&
        (f.value === uid || (userDisplayName && f.value === userDisplayName))
      ) {
        const candidates = Array.from(new Set([uid, userDisplayName].filter(Boolean)));
        if (candidates.length > 1) {
          return { field: f.field, op: 'in' as const, value: candidates };
        }
      }
      return f;
    });

    // 6. Inject role-based scope restrictions
    const isFranchisee = role.toLowerCase() === 'franchisee' && !isPrivileged;
    const isSubcollectionGroup = SUBCOLLECTION_GROUPS.has(spec.collection);
    let postFetchFranchiseeFilter: string[] | null = null;

    if (isFranchisee) {
      if (!resolvedFranchisee) {
        return NextResponse.json({
          error: "Your account is set to the Franchisee role, but no assigned franchisee territory was found on your profile. Please contact an administrator to link your account.",
          suggestions: [
            'Show my hot leads',
            'Count leads by status',
            'Quotes sent this week'
          ]
        }, { status: 200 });
      }

      const franArray = Array.isArray(resolvedFranchisee) ? resolvedFranchisee : [resolvedFranchisee];
      const isArrayFran = franArray.length > 1;
      const franOp = isArrayFran ? 'in' : '==';
      const franValue = isArrayFran ? franArray : franArray[0];

      if (isSubcollectionGroup) {
        // Subcollection docs (like invoices, scfs, appointments, bucket_history) inherit franchisee from parent company/lead
        postFetchFranchiseeFilter = franArray.map((n) => n.toLowerCase());
        spec.filters = spec.filters.filter((f) => f.field !== 'franchisee');
      } else if (spec.collection === 'packages') {
        spec.filters = spec.filters.filter((f) => f.field !== 'franchisee_name');
        spec.filters.push({ field: 'franchisee_name', op: franOp, value: franValue });
      } else if (spec.collection === 'franchisees') {
        spec.filters = spec.filters.filter((f) => f.field !== 'name');
        spec.filters.push({ field: 'name', op: franOp, value: franValue });
      } else if (spec.collection === 'lpo_leads') {
        spec.filters = spec.filters.filter((f) => f.field !== 'linkedFranchiseeName');
        spec.filters.push({ field: 'linkedFranchiseeName', op: franOp, value: franValue });
      } else if (
        [
          'customer_credit_memos',
          'customer_payments',
          'franchisee_bills',
          'franchisee_bill_credits',
          'franchisee_commission_summaries',
          'franchisee_invoicing_completions',
          'survey_responses',
          'run_schedules',
          'training_sessions'
        ].includes(spec.collection)
      ) {
        spec.filters = spec.filters.filter((f) => f.field !== 'franchiseeName');
        spec.filters.push({ field: 'franchiseeName', op: franOp, value: franValue });
      } else if (
        [
          'leads',
          'companies',
          'users',
          'tickets',
          'visitnotes',
          'visits',
          'cancellations',
          'cs_requests',
          'accounts_enquiries'
        ].includes(spec.collection)
      ) {
        spec.filters = spec.filters.filter((f) => f.field !== 'franchisee');
        spec.filters.push({ field: 'franchisee', op: franOp, value: franValue });
      }
    }

    if (spec.collection === 'users' && !isPrivileged && !isFranchisee) {
      spec.filters = [{ field: 'email', op: '==', value: userProfile.email }];
    }

    // 6b. Special Multi-Site Child Location Invoices, Service Rate & Fuel Surcharge Handler
    const isMultisiteChildInvoiceQuestion =
      spec.aggregateOp === 'multisite_child_invoices' ||
      (spec.collection === 'invoices' &&
        (qLower.includes('child') ||
          qLower.includes('multi-site') ||
          qLower.includes('multisite') ||
          qLower.includes('linked location') ||
          qLower.includes('linked site') ||
          qLower.includes('branches')));

    if (isMultisiteChildInvoiceQuestion) {
      const parentCompanyFilter = spec.filters.find((f) => f.field === 'companyName');
      const targetParentName = parentCompanyFilter ? String(parentCompanyFilter.value || '').trim() : '';

      if (targetParentName) {
        // 1. Find parent company/lead doc(s)
        const targetLower = targetParentName.toLowerCase();
        const parentDocs: Array<{ id: string; data: Record<string, any> }> = [];

        const [exactCompSnap, exactLeadSnap] = await Promise.all([
          db.collection('companies').where('companyName', '==', targetParentName).get(),
          db.collection('leads').where('companyName', '==', targetParentName).get()
        ]);

        exactCompSnap.docs.forEach((d) => parentDocs.push({ id: d.id, data: d.data() || {} }));
        exactLeadSnap.docs.forEach((d) => parentDocs.push({ id: d.id, data: d.data() || {} }));

        // Case-insensitive / partial fallback if exact match returned nothing
        if (parentDocs.length === 0) {
          const [allCompSnap, allLeadSnap] = await Promise.all([
            db
              .collection('companies')
              .select(
                'companyName',
                'internalid',
                'internalId',
                'prospectPlusId',
                'lpoLeadId',
                'linkedLpoLeadId',
                'ausPostParentLpoId',
                'netsuiteId',
                'customerEntityId',
                'entityId'
              )
              .get(),
            db
              .collection('leads')
              .select(
                'companyName',
                'internalid',
                'internalId',
                'prospectPlusId',
                'lpoLeadId',
                'linkedLpoLeadId',
                'ausPostParentLpoId',
                'customerEntityId',
                'entityId'
              )
              .get()
          ]);
          const matchDoc = (d: FirebaseFirestore.QueryDocumentSnapshot) => {
            const data = d.data() || {};
            const name = String(data.companyName || '').trim().toLowerCase();
            if (name === targetLower || (name && (name.includes(targetLower) || targetLower.includes(name)))) {
              parentDocs.push({ id: d.id, data });
            }
          };
          allCompSnap.docs.forEach(matchDoc);
          if (parentDocs.length === 0) {
            allLeadSnap.docs.forEach(matchDoc);
          }
        }

        const parentIdSet = new Set<string>();
        const parentDocIds = new Set<string>();
        for (const p of parentDocs) {
          parentDocIds.add(p.id);
          parentIdSet.add(p.id);
          const d = p.data;
          [
            d.id,
            d.internalId,
            d.internalid,
            d.prospectPlusId,
            d.lpoLeadId,
            d.linkedLpoLeadId,
            d.ausPostParentLpoId,
            d.netsuiteId,
            d.customerEntityId,
            d.entityId
          ].forEach((val) => {
            if (val !== undefined && val !== null && String(val).trim() !== '') {
              parentIdSet.add(String(val).trim());
            }
          });
        }

        // 2. Query all child locations across companies & leads
        const childMap = new Map<string, { id: string; companyName: string; franchisee: string; state: string; city: string; invoiceCompanyIds: string[] }>();
        if (parentIdSet.size > 0) {
          const childQueries: Promise<FirebaseFirestore.QuerySnapshot>[] = [];
          const linkFields = [
            'parentLeadId',
            'parentCompanyId',
            'parentProspectPlusId',
            'createdParentLeadId',
            'ausPostParentLpoId'
          ];
          for (const pId of Array.from(parentIdSet)) {
            for (const field of linkFields) {
              childQueries.push(db.collection('companies').where(field, '==', pId).get());
              childQueries.push(db.collection('leads').where(field, '==', pId).get());
            }
          }
          const childSnaps = await Promise.all(childQueries.map((q) => q.catch(() => null)));
          for (const snap of childSnaps) {
            if (!snap) continue;
            for (const docSnap of snap.docs) {
              if (parentDocIds.has(docSnap.id)) continue;
              const d = docSnap.data() || {};
              const fran = String(d.franchisee || d.franchiseeName || '').trim();
              if (isFranchisee && resolvedFranchisee) {
                const allowedFrans = (Array.isArray(resolvedFranchisee) ? resolvedFranchisee : [resolvedFranchisee]).map((n) =>
                  n.toLowerCase()
                );
                if (!allowedFrans.includes(fran.toLowerCase())) continue;
              }
              const candidateInvIds = Array.from(
                new Set(
                  [docSnap.id, d.companyId, d.internalId, d.internalid, d.netsuiteId]
                    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
                    .map((v) => String(v).trim())
                )
              );
              const existing = childMap.get(docSnap.id);
              if (!existing) {
                childMap.set(docSnap.id, {
                  id: docSnap.id,
                  companyName: String(d.companyName || d.name || docSnap.id),
                  franchisee: fran || 'Unassigned',
                  state: String(d.state || ''),
                  city: String(d.city || ''),
                  invoiceCompanyIds: candidateInvIds
                });
              }
            }
          }
        }

        // 3. Fetch invoices directly from companies/{childId}/invoices for each child location
        const extraFilters = spec.filters.filter((f) => f.field !== 'companyName');
        const dateBounds = spec.dateRange
          ? getSydneyDateBoundaries(spec.dateRange.from, spec.dateRange.to)
          : null;
        const fromDateObj = dateBounds?.from ? new Date(dateBounds.from) : null;
        const toDateObj = dateBounds?.to ? new Date(dateBounds.to) : null;
        let prevFromDateObj: Date | null = null;
        let prevToDateObj: Date | null = null;
        if (fromDateObj && toDateObj && toDateObj > fromDateObj) {
          const spanMs = toDateObj.getTime() - fromDateObj.getTime();
          prevToDateObj = new Date(fromDateObj.getTime() - 1);
          prevFromDateObj = new Date(prevToDateObj.getTime() - spanMs);
        }

        const childList = Array.from(childMap.values());
        const invoiceRows: any[] = [];
        const seenInvIds = new Set<string>();
        const childStats = new Map<
          string,
          {
            invoiceCount: number;
            serviceTotal: number;
            fuelTotal: number;
            fuelPctSum: number;
            fuelPctCount: number;
            fuelPcts: number[];
            serviceRateSignatures: Set<string>;
            serviceRateLabels: Set<string>;
            invoiceTotal: number;
            prevInvoiceTotal: number;
          }
        >();

        const BATCH_SIZE = 15;
        for (let i = 0; i < childList.length; i += BATCH_SIZE) {
          const batch = childList.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async (child) => {
              const childInvDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
              for (const compId of child.invoiceCompanyIds) {
                try {
                  const invSnap = await db.collection('companies').doc(compId).collection('invoices').get();
                  if (!invSnap.empty) {
                    childInvDocs.push(...invSnap.docs);
                    break;
                  }
                } catch {
                  // ignore
                }
              }

              if (!childStats.has(child.companyName)) {
                childStats.set(child.companyName, {
                  invoiceCount: 0,
                  serviceTotal: 0,
                  fuelTotal: 0,
                  fuelPctSum: 0,
                  fuelPctCount: 0,
                  fuelPcts: [],
                  serviceRateSignatures: new Set<string>(),
                  serviceRateLabels: new Set<string>(),
                  invoiceTotal: 0,
                  prevInvoiceTotal: 0
                });
              }

              for (const invDoc of childInvDocs) {
                const uniqueKey = `${child.id}__${invDoc.id}`;
                if (seenInvIds.has(uniqueKey)) continue;
                seenInvIds.add(uniqueKey);

                const inv = invDoc.data() || {};
                const statusVal = String(inv.invoiceStatus || inv.status || 'Unknown');
                const invDateRaw = inv.invoiceDate || inv.createdAt || '';
                const invDateStr = typeof invDateRaw === 'string'
                  ? invDateRaw.slice(0, 10)
                  : invDateRaw?.toDate
                  ? invDateRaw.toDate().toISOString().slice(0, 10)
                  : '';

                // Apply optional extra filters (e.g. invoiceStatus)
                let matchesExtra = true;
                for (const ef of extraFilters) {
                  const actual = ef.field === 'status' || ef.field === 'invoiceStatus' ? statusVal : inv[ef.field];
                  if (ef.op === '==' && String(actual ?? '').toLowerCase() !== String(ef.value ?? '').toLowerCase()) {
                    matchesExtra = false;
                    break;
                  }
                  if (ef.op === '!=' && String(actual ?? '').toLowerCase() === String(ef.value ?? '').toLowerCase()) {
                    matchesExtra = false;
                    break;
                  }
                }
                if (!matchesExtra) continue;

                // Apply optional dateRange (and track previous period if dateRange is active)
                const st = childStats.get(child.companyName)!;
                if (fromDateObj || toDateObj) {
                  const parsed = parseDateString(invDateRaw);
                  if (!parsed) continue;
                  const inCurrent =
                    (!fromDateObj || parsed >= fromDateObj) &&
                    (!toDateObj || parsed <= toDateObj);
                  if (!inCurrent) {
                    if (
                      prevFromDateObj &&
                      prevToDateObj &&
                      parsed >= prevFromDateObj &&
                      parsed <= prevToDateObj
                    ) {
                      const prevBreakdown = extractInvoiceChargeBreakdown(inv, invDoc.id);
                      st.prevInvoiceTotal += prevBreakdown.invoiceTotal;
                    }
                    continue;
                  }
                }

                const breakdown = extractInvoiceChargeBreakdown(inv, invDoc.id);

                st.invoiceCount += 1;
                st.serviceTotal += breakdown.serviceAmount;
                st.fuelTotal += breakdown.fuelSurchargeAmount;
                if (breakdown.fuelSurchargePercentNum !== null) {
                  st.fuelPctSum += breakdown.fuelSurchargePercentNum;
                  st.fuelPctCount += 1;
                  st.fuelPcts.push(breakdown.fuelSurchargePercentNum);
                }
                if (breakdown.services !== '—') {
                  const sig = `${breakdown.services} (${breakdown.serviceRate})`;
                  st.serviceRateSignatures.add(sig);
                  // Store concise label (service + unit rate without qty multiplier if uniform, or full)
                  st.serviceRateLabels.add(`${breakdown.services}: ${breakdown.serviceRate}`);
                }
                st.invoiceTotal += breakdown.invoiceTotal;

                invoiceRows.push({
                  id: invDoc.id,
                  companyId: child.id,
                  childLocation: child.companyName,
                  invoiceNumber: breakdown.invoiceNumber,
                  invoiceDate: invDateStr,
                  invoiceStatus: statusVal,
                  services: breakdown.services,
                  serviceRate: breakdown.serviceRate,
                  serviceAmount: breakdown.serviceAmount,
                  fuelSurchargeAmount: breakdown.fuelSurchargeAmount,
                  fuelSurchargePercent: breakdown.fuelSurchargePercent,
                  fuelSurchargePercentNum: breakdown.fuelSurchargePercentNum,
                  invoiceTotal: breakdown.invoiceTotal,
                  franchisee: String(inv.franchisee || child.franchisee || 'Unassigned')
                });
              }
            })
          );
        }

        invoiceRows.sort(
          (a, b) =>
            a.childLocation.localeCompare(b.childLocation) ||
            String(b.invoiceDate || '').localeCompare(String(a.invoiceDate || ''))
        );

        const grandService = Number(invoiceRows.reduce((s, r) => s + r.serviceAmount, 0).toFixed(2));
        const grandFuel = Number(invoiceRows.reduce((s, r) => s + r.fuelSurchargeAmount, 0).toFixed(2));
        const grandTotal = Number(invoiceRows.reduce((s, r) => s + r.invoiceTotal, 0).toFixed(2));

        const fuelPctValues = invoiceRows
          .map((r) => r.fuelSurchargePercentNum)
          .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
        const avgFuelRatePercent =
          fuelPctValues.length > 0
            ? Number((fuelPctValues.reduce((s, v) => s + v, 0) / fuelPctValues.length).toFixed(2))
            : null;

        const uniqueServices = Array.from(
          new Set(
            invoiceRows
              .flatMap((r) => String(r.services || '').split(','))
              .map((s) => s.trim())
              .filter((s) => s && s !== '—')
          )
        );

        const globalAnomalies: string[] = [];
        const locationSummaries = Array.from(childStats.entries())
          .filter(([, st]) => st.invoiceCount > 0)
          .map(([name, st]) => {
            const locAvgFuel =
              st.fuelPctCount > 0 ? Number((st.fuelPctSum / st.fuelPctCount).toFixed(2)) : null;
            const locAnomalies: string[] = [];

            if (st.fuelPcts.length > 1) {
              const minFs = Math.min(...st.fuelPcts);
              const maxFs = Math.max(...st.fuelPcts);
              if (maxFs - minFs > 0.5) {
                const msg = `Fuel rate varied (${minFs.toFixed(2)}%–${maxFs.toFixed(2)}%)`;
                locAnomalies.push(msg);
                globalAnomalies.push(`${name}: ${msg}`);
              }
            }
            if (
              locAvgFuel !== null &&
              avgFuelRatePercent !== null &&
              Math.abs(locAvgFuel - avgFuelRatePercent) > 1.5
            ) {
              const msg = `Avg fuel rate (${locAvgFuel.toFixed(2)}%) differs from group avg (${avgFuelRatePercent.toFixed(2)}%)`;
              locAnomalies.push(msg);
              globalAnomalies.push(`${name}: ${msg}`);
            }
            if (st.serviceRateSignatures.size > 1) {
              const msg = `${st.serviceRateSignatures.size} distinct service/rate combinations billed`;
              locAnomalies.push(msg);
            }

            const prevTotal =
              prevFromDateObj && prevToDateObj ? Number(st.prevInvoiceTotal.toFixed(2)) : null;
            const periodChangePercent =
              prevTotal !== null && prevTotal > 0
                ? Number((((st.invoiceTotal - prevTotal) / prevTotal) * 100).toFixed(1))
                : null;

            return {
              name,
              invoiceCount: st.invoiceCount,
              servicesSummary: Array.from(st.serviceRateLabels).slice(0, 2).join('; ') || '—',
              serviceTotal: Number(st.serviceTotal.toFixed(2)),
              fuelTotal: Number(st.fuelTotal.toFixed(2)),
              avgFuelRatePercent: locAvgFuel,
              invoiceTotal: Number(st.invoiceTotal.toFixed(2)),
              prevInvoiceTotal: prevTotal,
              periodChangePercent,
              ...(locAnomalies.length > 0 ? { anomalies: locAnomalies } : {})
            };
          })
          .sort((a, b) => b.invoiceTotal - a.invoiceTotal);

        const prevGrandTotal =
          prevFromDateObj && prevToDateObj
            ? Number(
                Array.from(childStats.values())
                  .reduce((s, st) => s + st.prevInvoiceTotal, 0)
                  .toFixed(2)
              )
            : null;
        const periodComparison =
          prevGrandTotal !== null && prevGrandTotal > 0
            ? {
                currentLabel: spec.dateRange?.from?.replace(/_/g, ' ') || 'Current period',
                previousLabel: 'Previous equivalent period',
                currentTotal: grandTotal,
                previousTotal: prevGrandTotal,
                deltaPercent: Number((((grandTotal - prevGrandTotal) / prevGrandTotal) * 100).toFixed(1))
              }
            : undefined;

        const columns = [
          'childLocation',
          'invoiceNumber',
          'invoiceDate',
          'invoiceStatus',
          'services',
          'serviceRate',
          'serviceAmount',
          'fuelSurchargeAmount',
          'fuelSurchargePercent',
          'invoiceTotal',
          'franchisee'
        ];

        const formatMoney = (n: number) =>
          `$${n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        return NextResponse.json({
          spec,
          humanSummary:
            invoiceRows.length > 0
              ? `Found ${invoiceRows.length} invoices across ${locationSummaries.length} linked locations for ${targetParentName}.`
              : `Found ${childList.length} linked locations for ${targetParentName}, with no matching invoices.`,
          insights:
            invoiceRows.length > 0
              ? `Across ${locationSummaries.length} linked locations for ${targetParentName}, ${invoiceRows.length} invoices totaled ${formatMoney(grandTotal)}${avgFuelRatePercent !== null ? ` with an average fuel surcharge rate of ${avgFuelRatePercent.toFixed(2)}%` : ''}.`
              : `No matching invoices were found across the ${childList.length} linked locations for ${targetParentName}.`,
          invoiceSummary:
            invoiceRows.length > 0
              ? {
                  title: `${targetParentName} — Multi-Site Billing Summary`,
                  subtitle: `${invoiceRows.length} invoices across ${locationSummaries.length} linked locations`,
                  serviceTotal: grandService,
                  fuelTotal: grandFuel,
                  avgFuelRatePercent,
                  grandTotal,
                  uniqueServices,
                  ...(globalAnomalies.length > 0 ? { anomalies: globalAnomalies } : {}),
                  ...(periodComparison ? { periodComparison } : {}),
                  locations: locationSummaries
                }
              : undefined,
          chartType: 'table',
          suggestedFollowUps: [
            `Show open invoices for all child locations of ${targetParentName}`,
            `Show paid invoices for all child locations of ${targetParentName}`,
            'Export to CSV'
          ],
          rows: invoiceRows,
          columns,
          ...(invoiceRows.length === 0 && { searchDiagnostic: buildSearchDiagnostic(question, spec) })
        });
      }
    }

    // 7. Resolve actual Firestore collection or collectionGroup
    let query: FirebaseFirestore.Query;
    if (spec.collection === 'buckethistory' || spec.collection === 'leadhistory') {
      query = db.collectionGroup('bucket_history');
    } else if (isSubcollectionGroup) {
      query = db.collectionGroup(spec.collection);
    } else if (spec.collection === 'campaigns') {
      query = db.collection('marketing_campaigns');
    } else if (spec.collection === 'checkins') {
      query = db.collection('visits');
    } else {
      query = db.collection(spec.collection);
    }

    // Separate filters that can be pushed down to Firestore vs in-memory post-filters
    // (Firestore only allows 1 'in'/'array-contains' clause and requires composite indexes when mixing inequality/sort/collectionGroup)
    const firestoreFilters: typeof spec.filters = [];
    const memoryFilters: typeof spec.filters = [];
    let hasInClause = false;

    for (const filter of spec.filters) {
      if (isSubcollectionGroup) {
        // CollectionGroup queries require explicit COLLECTION_GROUP index exemptions per field in Firestore,
        // and parent-derived fields (companyName, franchisee, leadId) are only available after parent enrichment.
        // Evaluate subcollectionGroup filters in memory after fetching/enrichment to prevent FAILED_PRECONDITION errors.
        memoryFilters.push(filter);
        continue;
      }
      if ((spec.collection === 'leads' || spec.collection === 'companies') && (filter.field === 'status' || filter.field === 'customerStatus')) {
        // Some docs use customerStatus and some use status; if it's the only filter we can push customerStatus and fallback, or if combined with other filters evaluate in memory
        if (firestoreFilters.length === 0 && !hasInClause) {
          firestoreFilters.push({ ...filter, field: 'customerStatus' });
          if (filter.op === 'in' || filter.op === 'array-contains') hasInClause = true;
        } else {
          memoryFilters.push(filter);
        }
        continue;
      }
      if (filter.op === 'in' || filter.op === 'array-contains') {
        if (hasInClause) {
          memoryFilters.push(filter);
        } else {
          hasInClause = true;
          firestoreFilters.push(filter);
        }
      } else {
        firestoreFilters.push(filter);
      }
    }

    for (const filter of firestoreFilters) {
      query = query.where(filter.field, filter.op as any, filter.value);
    }

    const defaultChart =
      spec.chartType ||
      (spec.intent === 'aggregate'
        ? trainingConfig.defaultChartType || 'bar'
        : spec.intent === 'list'
        ? 'table'
        : 'none');

    const needsInMemoryProcessing =
      Boolean(spec.dateRange) ||
      Boolean(postFetchFranchiseeFilter) ||
      memoryFilters.length > 0 ||
      Boolean(spec.aggregateOp && spec.aggregateOp !== 'count') ||
      isSubcollectionGroup;

    // Helper to evaluate memoryFilters on a row
    const matchesMemoryFilters = (row: any): boolean => {
      for (const f of memoryFilters) {
        let actual = getNestedValue(row, f.field);
        if ((f.field === 'status' || f.field === 'customerStatus') && actual === undefined) {
          actual = row.customerStatus ?? row.status;
        }
        if ((f.field === 'invoiceStatus' || f.field === 'status') && spec.collection === 'invoices') {
          actual = row.invoiceStatus ?? row.status;
        }
        const target = f.value;
        switch (f.op) {
          case '==':
            if (typeof actual === 'string' && typeof target === 'string') {
              if (actual.toLowerCase() !== target.toLowerCase()) return false;
            } else if (actual !== target) {
              return false;
            }
            break;
          case '!=':
            if (actual === target) return false;
            break;
          case '>':
            if (!(actual > target)) return false;
            break;
          case '>=':
            if (!(actual >= target)) return false;
            break;
          case '<':
            if (!(actual < target)) return false;
            break;
          case '<=':
            if (!(actual <= target)) return false;
            break;
          case 'in':
            if (!Array.isArray(target) || !target.some((t) => String(t).toLowerCase() === String(actual).toLowerCase())) {
              return false;
            }
            break;
          case 'array-contains':
            if (!Array.isArray(actual) || !actual.includes(target)) return false;
            break;
        }
      }
      return true;
    };

    if (!needsInMemoryProcessing && spec.intent === 'count' && firestoreFilters.length <= 1) {
      const countSnap = await query.count().get();
      const count = countSnap.data().count;
      return NextResponse.json({
        spec,
        humanSummary: `${spec.humanSummary} — Total count: ${count.toLocaleString()}`,
        insights: spec.insights || `Found ${count.toLocaleString()} total records matching the criteria.`,
        chartType: 'none',
        suggestedFollowUps: spec.suggestedFollowUps || [
          'Show me the detailed list',
          'Break down by status',
          'Export to CSV'
        ],
        value: count,
        columns: ['Count'],
        rows: [{ count }],
        ...(count === 0 && { searchDiagnostic: buildSearchDiagnostic(question, spec) })
      });
    }

    const fetchLimit =
      spec.intent === 'list' && !spec.dateRange && memoryFilters.length === 0 && !postFetchFranchiseeFilter
        ? Math.min(spec.limit || 50, 1000)
        : 3000;

    let directSubDocs: FirebaseFirestore.QueryDocumentSnapshot[] | null = null;

    if (isSubcollectionGroup) {
      const companyFilter = memoryFilters.find(
        (f) => f.field === 'companyName' && (f.op === '==' || f.op === 'in')
      );
      const leadIdFilter = memoryFilters.find(
        (f) => f.field === 'leadId' && (f.op === '==' || f.op === 'in')
      );

      if (companyFilter || leadIdFilter) {
        const targetSubCol =
          spec.collection === 'buckethistory' || spec.collection === 'leadhistory'
            ? 'bucket_history'
            : spec.collection;
        const parentRefs: FirebaseFirestore.DocumentReference[] = [];
        const seenParentPaths = new Set<string>();

        const addParentRef = (ref: FirebaseFirestore.DocumentReference) => {
          if (!seenParentPaths.has(ref.path)) {
            seenParentPaths.add(ref.path);
            parentRefs.push(ref);
          }
        };

        if (leadIdFilter) {
          const ids = Array.isArray(leadIdFilter.value)
            ? leadIdFilter.value.map(String)
            : [String(leadIdFilter.value)];
          for (const id of ids) {
            const cleanId = id.trim();
            if (!cleanId) continue;
            addParentRef(db.collection('companies').doc(cleanId));
            addParentRef(db.collection('leads').doc(cleanId));
          }
        }

        if (companyFilter) {
          const names = (Array.isArray(companyFilter.value)
            ? companyFilter.value
            : [companyFilter.value]
          )
            .map((v) => String(v || '').trim())
            .filter(Boolean);

          for (const name of names) {
            const [compSnap, leadSnap] = await Promise.all([
              db.collection('companies').where('companyName', '==', name).get(),
              db.collection('leads').where('companyName', '==', name).get()
            ]);
            compSnap.docs.forEach((d) => addParentRef(d.ref));
            leadSnap.docs.forEach((d) => addParentRef(d.ref));

            // Case-insensitive fallback if exact match found nothing
            if (compSnap.empty && leadSnap.empty) {
              const nameLower = name.toLowerCase();
              const [allCompSnap, allLeadSnap] = await Promise.all([
                db.collection('companies').select('companyName').get(),
                db.collection('leads').select('companyName').get()
              ]);
              allCompSnap.docs.forEach((d) => {
                const cn = String(d.data()?.companyName || '').trim().toLowerCase();
                if (cn === nameLower) addParentRef(d.ref);
              });
              allLeadSnap.docs.forEach((d) => {
                const cn = String(d.data()?.companyName || '').trim().toLowerCase();
                if (cn === nameLower) addParentRef(d.ref);
              });
            }
          }
        }

        if (parentRefs.length > 0) {
          const collectedDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
          const SUB_BATCH = 20;
          for (let i = 0; i < parentRefs.length; i += SUB_BATCH) {
            const batch = parentRefs.slice(i, i + SUB_BATCH);
            const snaps = await Promise.all(
              batch.map((ref) =>
                ref
                  .collection(targetSubCol)
                  .get()
                  .catch(() => null)
              )
            );
            for (const s of snaps) {
              if (s && !s.empty) {
                collectedDocs.push(...s.docs);
              }
            }
          }
          directSubDocs = collectedDocs;
        } else {
          directSubDocs = [];
        }
      }
    }

    let snap: FirebaseFirestore.QuerySnapshot | null = null;
    if (directSubDocs === null) {
      try {
        const orderedQuery =
          spec.collection === 'invoices' && firestoreFilters.length === 0
            ? query.orderBy('invoiceDate', 'desc')
            : query;
        snap = await orderedQuery.limit(fetchLimit).get();
      } catch (err: any) {
        // Fallback if a composite index or collectionGroup index exemption is missing
        console.warn('[Ask Query Fallback] Index error, falling back to in-memory filter:', err?.message);
        const buildFallbackBaseQuery = (): FirebaseFirestore.Query =>
          spec.collection === 'buckethistory' || spec.collection === 'leadhistory'
            ? db.collectionGroup('bucket_history')
            : isSubcollectionGroup
            ? db.collectionGroup(spec.collection)
            : spec.collection === 'campaigns'
            ? db.collection('marketing_campaigns')
            : spec.collection === 'checkins'
            ? db.collection('visits')
            : db.collection(spec.collection);

        let fallbackQuery = buildFallbackBaseQuery();
        if (firestoreFilters.length > 0 && !isSubcollectionGroup) {
          const primary = firestoreFilters[0];
          fallbackQuery = fallbackQuery.where(primary.field, primary.op as any, primary.value);
          memoryFilters.push(...firestoreFilters.slice(1));
          try {
            snap = await fallbackQuery.limit(2500).get();
          } catch {
            memoryFilters.push(primary);
            snap = await buildFallbackBaseQuery().limit(2500).get();
          }
        } else {
          memoryFilters.push(...firestoreFilters);
          snap = await fallbackQuery.limit(2500).get();
        }
      }
    }

    const fetchedDocs = directSubDocs !== null ? directSubDocs : snap!.docs;

    let rows: any[];
    if (isSubcollectionGroup) {
      rows = await enrichSubcollectionDocsWithParents(fetchedDocs, db);
    } else {
      rows = fetchedDocs.map((doc) => {
        const data = doc.data() || {};
        // Normalize dual status fields for leads & companies
        if (spec.collection === 'leads' || spec.collection === 'companies') {
          const resolvedStatus = data.customerStatus || data.status;
          if (resolvedStatus) {
            data.customerStatus = resolvedStatus;
          }
        }
        return { id: doc.id, ...data };
      });

      // For tickets queries, enrich with latest internal staff notes
      if (spec.collection === 'tickets') {
        const topTicketRows = rows.slice(0, 30);
        await Promise.all(
          topTicketRows.map(async (row) => {
            try {
              const notesSnap = await db
                .collection('tickets')
                .doc(row.id)
                .collection('staffNotes')
                .orderBy('timestamp', 'desc')
                .limit(3)
                .get();
              if (!notesSnap.empty) {
                const notesList = notesSnap.docs
                  .map((d) => {
                    const dData = d.data();
                    return `[${dData.author || 'Staff'}]: ${dData.content}`;
                  })
                  .filter(Boolean);
                row.staffNotes = notesList.join(' | ');
              }
            } catch (e) {
              // non-blocking
            }
          })
        );
      }
    }

    // Apply Franchisee post-fetch filter for subcollections
    if (postFetchFranchiseeFilter) {
      rows = rows.filter((r) => {
        const fran = String(r.franchisee || r.franchiseeName || '').toLowerCase();
        return postFetchFranchiseeFilter!.includes(fran);
      });
    }

    // Apply in-memory filters
    if (memoryFilters.length > 0) {
      rows = rows.filter(matchesMemoryFilters);
    }

    // Apply dateRange filter (for standard queries; am_stage_breakdown evaluates dates per stage below)
    if (spec.dateRange && spec.aggregateOp !== 'am_stage_breakdown') {
      const boundaries = getSydneyDateBoundaries(spec.dateRange.from, spec.dateRange.to);
      const fromDate = boundaries.from ? new Date(boundaries.from) : null;
      const toDate = boundaries.to ? new Date(boundaries.to) : null;

      if (fromDate || toDate) {
        const targetDateField = spec.dateRange.field;
        rows = rows.filter((row: any) => {
          let dateVal = getNestedValue(row, targetDateField);
          const status = String(row.customerStatus || row.status || '');

          if (!dateVal) {
            if (targetDateField === 'quoteSentAt') {
              if (status === 'Quote Sent') {
                dateVal = row.dateQuoteSent ?? row.lastActivityDate ?? row.dateLeadEntered;
              }
            } else if (targetDateField === 'trialStartedAt') {
              if (
                [
                  'Trialing LocalMile',
                  'Trialing ShipMate',
                  'Free Trial',
                  'LocalMile Pending',
                  'LocalMile Opportunity'
                ].includes(status)
              ) {
                dateVal = row.lastActivityDate ?? row.dateLeadEntered;
              }
            } else if (targetDateField === 'signedUpAt' || targetDateField === 'scfAcceptedAt') {
              dateVal =
                row.signedUpAt ??
                row.scfAcceptedAt ??
                (['Won', 'Quote Accepted', 'Signed', 'Customer'].includes(status)
                  ? row.lastActivityDate ?? row.dateLeadEntered
                  : null);
            } else {
              dateVal = row.createdAt ?? row.date ?? row.dateLeadEntered;
            }
          }

          const parsedDate = parseDateString(dateVal);
          if (!parsedDate) return false;
          if (fromDate && parsedDate < fromDate) return false;
          if (toDate && parsedDate > toDate) return false;
          return true;
        });
      }
    }

    // Apply sorting
    if (spec.sort) {
      const { field, direction } = spec.sort;
      rows.sort((a: any, b: any) => {
        let valA = getNestedValue(a, field);
        let valB = getNestedValue(b, field);
        if (valA === undefined || valA === null) return 1;
        if (valB === undefined || valB === null) return -1;
        if (typeof valA === 'string') valA = valA.toLowerCase();
        if (typeof valB === 'string') valB = valB.toLowerCase();
        if (valA < valB) return direction === 'asc' ? -1 : 1;
        if (valA > valB) return direction === 'asc' ? 1 : -1;
        return 0;
      });
    }

    const aggOp = spec.aggregateOp || 'count';
    const aggField = spec.aggregateField;

    // Resolve rep UID -> DisplayName map when grouping by rep assignment fields
    const userUidToNameMap: Record<string, string> = {};
    if (
      spec.intent === 'aggregate' &&
      (spec.aggregateOp === 'am_stage_breakdown' ||
        (spec.groupBy && repAssignmentFields.includes(spec.groupBy)))
    ) {
      try {
        const usersSnap = await db.collection('users').limit(500).get();
        usersSnap.docs.forEach((uDoc) => {
          const uData = uDoc.data() || {};
          const dName = (
            uData.displayName ||
            uData.name ||
            [uData.firstName, uData.lastName].filter(Boolean).join(' ') ||
            ''
          ).trim();
          if (dName) {
            userUidToNameMap[uDoc.id] = dName;
            if (uData.uid) userUidToNameMap[String(uData.uid)] = dName;
          }
        });
      } catch (e) {
        console.warn('Failed to load users map for rep name resolution:', e);
      }
    }

    const resolveRepDisplayName = (raw: any): string => {
      if (raw === undefined || raw === null) return '';
      const str = Array.isArray(raw) ? raw.join(', ').trim() : String(raw).trim();
      if (!str) return '';
      return userUidToNameMap[str] || str;
    };

    // Intent: COUNT (or single numeric metric sum/avg)
    if (spec.intent === 'count') {
      if ((aggOp === 'sum' || aggOp === 'avg') && aggField) {
        const total = rows.reduce((sum, r) => sum + parseNumericValue(getNestedValue(r, aggField)), 0);
        const finalVal = aggOp === 'avg' ? (rows.length > 0 ? Number((total / rows.length).toFixed(2)) : 0) : Number(total.toFixed(2));
        const label = aggOp === 'avg' ? `Average ${aggField}` : `Total ${aggField}`;
        return NextResponse.json({
          spec,
          humanSummary: `${spec.humanSummary} — ${label}: ${finalVal.toLocaleString()}`,
          insights: spec.insights || `Computed ${aggOp} of ${aggField} across ${rows.length.toLocaleString()} matching records.`,
          chartType: 'none',
          suggestedFollowUps: spec.suggestedFollowUps || [
            'Show me the detailed list',
            'Break down by franchisee',
            'Export report to CSV'
          ],
          value: finalVal,
          columns: [label, 'Record Count'],
          rows: [{ [label]: finalVal, 'Record Count': rows.length }]
        });
      }

      const count = rows.length;
      return NextResponse.json({
        spec,
        humanSummary: `${spec.humanSummary} — Total count: ${count.toLocaleString()}`,
        insights: spec.insights || `Found ${count.toLocaleString()} total records matching the criteria.`,
        chartType: 'none',
        suggestedFollowUps: spec.suggestedFollowUps || [
          'Show me the detailed list',
          'Break down by status',
          'Export report to CSV'
        ],
        value: count,
        columns: ['Count'],
        rows: [{ count }],
        ...(count === 0 && { searchDiagnostic: buildSearchDiagnostic(question, spec) })
      });
    }

    // Special Multi-Stage Account Manager Pipeline Breakdown (Quote Sent, In Trial, Signed)
    if (spec.intent === 'aggregate' && aggOp === 'am_stage_breakdown') {
      const boundaries = getSydneyDateBoundaries(
        spec.dateRange?.from || 'this_month',
        spec.dateRange?.to
      );
      const fromDate = boundaries.from ? new Date(boundaries.from) : null;
      const toDate = boundaries.to ? new Date(boundaries.to) : null;

      const isDateInWindow = (dVal: any): boolean => {
        const parsed = parseDateString(dVal);
        if (!parsed) return false;
        if (fromDate && parsed < fromDate) return false;
        if (toDate && parsed > toDate) return false;
        return true;
      };

      const amMatrix: Record<string, { quoteSent: number; inTrial: number; signed: number; count: number }> = {};

      for (const row of rows) {
        const rawAm =
          row.accountManagerAssigned ||
          (row.bucket === 'account_manager' ? row.salesRepAssigned : '');
        const amName = resolveRepDisplayName(rawAm);
        if (!amName) continue;

        const status = String(row.customerStatus || row.status || '').trim();
        const fallbackDate = row.lastActivityDate || row.dateLeadEntered || row.createdAt;

        const isQuoteSent =
          isDateInWindow(row.quoteSentAt || row.dateQuoteSent) ||
          (status === 'Quote Sent' && isDateInWindow(fallbackDate));

        const isInTrial =
          isDateInWindow(row.trialStartedAt) ||
          ([
            'Trialing LocalMile',
            'Trialing ShipMate',
            'Free Trial',
            'LocalMile Pending',
            'LocalMile Opportunity'
          ].includes(status) &&
            isDateInWindow(fallbackDate));

        const isSigned =
          isDateInWindow(row.signedUpAt || row.scfAcceptedAt) ||
          (['Won', 'Quote Accepted', 'Signed', 'Customer'].includes(status) &&
            isDateInWindow(fallbackDate));

        if (!isQuoteSent && !isInTrial && !isSigned) continue;

        if (!amMatrix[amName]) {
          amMatrix[amName] = { quoteSent: 0, inTrial: 0, signed: 0, count: 0 };
        }
        if (isQuoteSent) amMatrix[amName].quoteSent += 1;
        if (isInTrial) amMatrix[amName].inTrial += 1;
        if (isSigned) amMatrix[amName].signed += 1;
        amMatrix[amName].count =
          amMatrix[amName].quoteSent + amMatrix[amName].inTrial + amMatrix[amName].signed;
      }

      const aggRows = Object.entries(amMatrix)
        .map(([group, stats]) => ({
          group,
          quoteSent: stats.quoteSent,
          inTrial: stats.inTrial,
          signed: stats.signed,
          count: stats.count
        }))
        .sort((a, b) => b.count - a.count || b.signed - a.signed);

      const totalQuotes = aggRows.reduce((s, r) => s + r.quoteSent, 0);
      const totalTrials = aggRows.reduce((s, r) => s + r.inTrial, 0);
      const totalSigned = aggRows.reduce((s, r) => s + r.signed, 0);

      const valueMap: Record<string, string> = {};
      aggRows.forEach((r) => {
        valueMap[r.group] = `Quote Sent: ${r.quoteSent} | In Trial: ${r.inTrial} | Signed: ${r.signed} (Total: ${r.count})`;
      });

      const periodLabel = spec.dateRange?.from
        ? spec.dateRange.from.replace(/_/g, ' ')
        : 'selected period';

      return NextResponse.json({
        spec,
        humanSummary: `${spec.humanSummary} — ${aggRows.length} Account Manager(s) (${periodLabel})`,
        insights:
          spec.insights ||
          `Across ${aggRows.length} Account Manager(s) (${periodLabel}): ${totalQuotes} Quote Sent, ${totalTrials} In Trial, and ${totalSigned} Signed.`,
        chartType: 'bar',
        suggestedFollowUps: spec.suggestedFollowUps || [
          'Show leads per account manager based on quote sent, in trial, and signed last month',
          'Show leads per account manager based on quote sent, in trial, and signed this week',
          'Quotes sent per account manager this month'
        ],
        value: valueMap,
        columns: ['group', 'quoteSent', 'inTrial', 'signed', 'count'],
        rows: aggRows
      });
    }

    // Intent: AGGREGATE (grouped breakdown by count, sum, or avg)
    if (spec.intent === 'aggregate' && spec.groupBy) {
      const groupTotals: Record<string, { count: number; sum: number }> = {};
      const isRepGroup = repAssignmentFields.includes(spec.groupBy);

      for (const row of rows) {
        let rawVal: any = getNestedValue(row, spec.groupBy);
        if ((spec.groupBy === 'customerStatus' || spec.groupBy === 'status') && !rawVal) {
          rawVal = row.customerStatus || row.status;
        }
        if (isRepGroup && rawVal) {
          rawVal = resolveRepDisplayName(rawVal);
        }
        const key = Array.isArray(rawVal)
          ? rawVal.join(', ')
          : rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== ''
          ? String(rawVal)
          : 'Unassigned / Blank';

        if (!groupTotals[key]) {
          groupTotals[key] = { count: 0, sum: 0 };
        }
        groupTotals[key].count += 1;
        if (aggField) {
          groupTotals[key].sum += parseNumericValue(getNestedValue(row, aggField));
        }
      }

      const aggRows = Object.entries(groupTotals)
        .map(([group, stats]) => {
          const metricVal =
            (aggOp === 'sum' || aggOp === 'avg') && aggField
              ? aggOp === 'avg'
                ? stats.count > 0
                  ? Number((stats.sum / stats.count).toFixed(2))
                  : 0
                : Number(stats.sum.toFixed(2))
              : stats.count;
          return { group, count: metricVal };
        })
        .sort((a, b) => b.count - a.count);

      const valueMap: Record<string, number> = {};
      aggRows.forEach((r) => {
        valueMap[r.group] = r.count;
      });

      const metricHeader =
        (aggOp === 'sum' || aggOp === 'avg') && aggField
          ? `${aggOp === 'avg' ? 'Avg' : 'Sum'} (${aggField})`
          : 'Count';

      return NextResponse.json({
        spec,
        humanSummary: `${spec.humanSummary} — Grouped by ${spec.groupBy}`,
        insights:
          spec.insights ||
          `Aggregated ${rows.length.toLocaleString()} records across ${aggRows.length} distinct ${spec.groupBy} groups.`,
        chartType: defaultChart,
        suggestedFollowUps: spec.suggestedFollowUps || [
          `Show records in top ${spec.groupBy}`,
          'Export as PDF Report',
          'Switch to table view'
        ],
        value: valueMap,
        columns: [spec.groupBy, metricHeader],
        rows: aggRows,
        ...(aggRows.length === 0 && { searchDiagnostic: buildSearchDiagnostic(question, spec) })
      });
    }

    // Intent: LIST
    const limitVal = spec.limit ? Math.min(spec.limit, 1000) : 25;
    let sliced = rows.slice(0, limitVal);
    let listHumanSummary = `${spec.humanSummary} — Showing ${sliced.length} result(s)`;
    let listInsights =
      spec.insights ||
      `Retrieved ${sliced.length} record(s) from ${spec.collection}. Click any row to inspect the full profile.`;
    let invoiceSummary: any = undefined;

    if (spec.collection === 'invoices' && sliced.length > 0) {
      sliced = sliced.map((row) => {
        const breakdown = extractInvoiceChargeBreakdown(row, String(row.id || ''));
        return {
          ...row,
          invoiceDocumentID: row.invoiceDocumentID || breakdown.invoiceNumber,
          services: breakdown.services,
          serviceRate: breakdown.serviceRate,
          serviceAmount: breakdown.serviceAmount,
          fuelSurchargeAmount: breakdown.fuelSurchargeAmount,
          fuelSurchargePercent: breakdown.fuelSurchargePercent,
          fuelSurchargePercentNum: breakdown.fuelSurchargePercentNum,
          invoiceTotal: breakdown.invoiceTotal
        };
      });

      const grandService = Number(sliced.reduce((s, r) => s + Number(r.serviceAmount || 0), 0).toFixed(2));
      const grandFuel = Number(sliced.reduce((s, r) => s + Number(r.fuelSurchargeAmount || 0), 0).toFixed(2));
      const grandTotal = Number(sliced.reduce((s, r) => s + Number(r.invoiceTotal || 0), 0).toFixed(2));
      const fuelPctValues = sliced
        .map((r) => r.fuelSurchargePercentNum)
        .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
      const avgFuelRatePercent =
        fuelPctValues.length > 0
          ? Number((fuelPctValues.reduce((s, v) => s + v, 0) / fuelPctValues.length).toFixed(2))
          : null;

      const uniqueServices = Array.from(
        new Set(
          sliced
            .flatMap((r) => String(r.services || '').split(','))
            .map((s) => s.trim())
            .filter((s) => s && s !== '—')
        )
      );

      const companyFilter = spec.filters.find((f) => f.field === 'companyName');
      const scopeLabel = companyFilter ? String(companyFilter.value) : 'Selected Invoices';
      const formatMoney = (n: number) =>
        `$${n.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      listHumanSummary = `Showing ${sliced.length} invoice${sliced.length === 1 ? '' : 's'} for ${scopeLabel}.`;
      listInsights = `${sliced.length} invoice${sliced.length === 1 ? '' : 's'} totaled ${formatMoney(grandTotal)}${avgFuelRatePercent !== null ? ` with an average fuel surcharge rate of ${avgFuelRatePercent.toFixed(2)}%` : ''}.`;
      invoiceSummary = {
        title: `${scopeLabel} — Billing Summary`,
        subtitle: `${sliced.length} invoice${sliced.length === 1 ? '' : 's'}`,
        serviceTotal: grandService,
        fuelTotal: grandFuel,
        avgFuelRatePercent,
        grandTotal,
        uniqueServices
      };
    }

    const columns = selectOrderedColumns(spec.collection, sliced);

    return NextResponse.json({
      spec,
      humanSummary: listHumanSummary,
      insights: listInsights,
      ...(invoiceSummary ? { invoiceSummary } : {}),
      chartType: 'table',
      suggestedFollowUps: spec.suggestedFollowUps || [
        'Group these results by status',
        'Export to CSV',
        'Create follow-up task'
      ],
      rows: sliced,
      columns,
      ...(sliced.length === 0 && { searchDiagnostic: buildSearchDiagnostic(question, spec) })
    });
  } catch (err: any) {
    console.error('Error handling /api/ask:', err);
    return NextResponse.json({ error: err?.message || 'Internal Server Error' }, { status: 500 });
  }
}
