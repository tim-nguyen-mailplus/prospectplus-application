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
  UserAiTrainingConfig
} from '@/lib/ask/query-spec';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { resolveImpersonatedUid } from '@/lib/api-auth';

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
  'transcripts'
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
    'companyName', 'invoiceDocumentID', 'invoiceDate', 'invoiceTotal',
    'invoiceStatus', 'invoiceType', 'franchisee', 'syncedWithNetSuite'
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
    const { question, conversationHistory, previousSpec } = body;
    if (!question || typeof question !== 'string') {
      return NextResponse.json({ error: 'Question is required' }, { status: 400 });
    }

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
        }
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
          'leads',
          'companies',
          'users',
          'tickets',
          'visitnotes',
          'visits',
          'cancellations',
          'cs_requests'
        ].includes(spec.collection)
      ) {
        spec.filters = spec.filters.filter((f) => f.field !== 'franchisee');
        spec.filters.push({ field: 'franchisee', op: franOp, value: franValue });
      }
    }

    if (spec.collection === 'users' && !isPrivileged && !isFranchisee) {
      spec.filters = [{ field: 'email', op: '==', value: userProfile.email }];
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
      if (isSubcollectionGroup && ['companyName', 'franchisee', 'leadId'].includes(filter.field)) {
        // Parent-derived fields on subcollections must be filtered after parent enrichment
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

    let snap: FirebaseFirestore.QuerySnapshot;
    try {
      snap = await query.limit(fetchLimit).get();
    } catch (err: any) {
      // Fallback if a composite index is missing: run with primary filter and apply remaining in memory
      console.warn('[Ask Query Fallback] Composite index error, falling back to in-memory filter:', err?.message);
      let fallbackQuery: FirebaseFirestore.Query =
        spec.collection === 'buckethistory' || spec.collection === 'leadhistory'
          ? db.collectionGroup('bucket_history')
          : isSubcollectionGroup
          ? db.collectionGroup(spec.collection)
          : spec.collection === 'campaigns'
          ? db.collection('marketing_campaigns')
          : spec.collection === 'checkins'
          ? db.collection('visits')
          : db.collection(spec.collection);

      if (firestoreFilters.length > 0) {
        const primary = firestoreFilters[0];
        fallbackQuery = fallbackQuery.where(primary.field, primary.op as any, primary.value);
        memoryFilters.push(...firestoreFilters.slice(1));
      }
      snap = await fallbackQuery.limit(2500).get();
    }

    let rows: any[];
    if (isSubcollectionGroup) {
      rows = await enrichSubcollectionDocsWithParents(snap.docs, db);
    } else {
      rows = snap.docs.map((doc) => {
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
    const sliced = rows.slice(0, limitVal);
    const columns = selectOrderedColumns(spec.collection, sliced);

    return NextResponse.json({
      spec,
      humanSummary: `${spec.humanSummary} — Showing ${sliced.length} result(s)`,
      insights:
        spec.insights ||
        `Retrieved ${sliced.length} record(s) from ${spec.collection}. Click any row to inspect the full profile.`,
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
