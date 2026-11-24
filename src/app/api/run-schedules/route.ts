import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { Lead, Operator, UserProfile } from '@/lib/types';
import {
  canFranchiseeAccessLead,
  canManageCustomerRunSchedule,
  canManageRunSchedules,
  isFranchiseeRole,
  isLostCustomerOrLead,
} from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { resolveImpersonatedUid } from '@/lib/api-auth';
import {
  CustomerRunScheduleSummary,
  CustomerScheduledVisit,
  DailyRunException,
  FranchiseeRunScheduleDoc,
} from '@/lib/run-schedule-types';
import {
  addMinutesToTime24,
  detectCustomerScheduleDrift,
  expandCustomerServicesToVisits,
} from '@/lib/run-schedule-engine';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function normalizeFranchiseeDocId(franchiseeId?: string, franchiseeName?: string): string {
  const raw = String(franchiseeId || franchiseeName || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_');
  return raw || 'default';
}

async function resolveAuthenticatedUser(
  req: NextRequest,
  bodyUid?: string
): Promise<{ userProfile: UserProfile | null; isSuperAdmin: boolean; error?: string }> {
  let uid = '';

  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await getAuth(adminApp).verifyIdToken(token);
        uid = await resolveImpersonatedUid(req, decoded.uid);
      } catch {
        // Fallback to header/query UID if token verification fails
      }
    }
  }

  if (!uid) {
    const { searchParams } = new URL(req.url);
    uid =
      req.headers.get('x-user-uid') ||
      searchParams.get('uid') ||
      bodyUid ||
      '';
  }

  uid = uid.trim();
  if (!uid) {
    return { userProfile: null, isSuperAdmin: false, error: 'Missing authenticated user UID.' };
  }

  const userDoc = await db.collection('users').doc(uid).get();
  if (!userDoc.exists) {
    return { userProfile: null, isSuperAdmin: false, error: 'User profile not found.' };
  }

  const data = userDoc.data() || {};
  const userProfile: UserProfile = {
    uid: userDoc.id,
    email: data.email || '',
    ...data,
  } as UserProfile;

  const isSuperAdmin = Boolean(
    SUPER_ADMIN_UIDS.includes(uid) ||
      (data as any).superAdmin ||
      (data as any).isSuperAdmin ||
      String(userProfile.activeRole || userProfile.role || '').toLowerCase() === 'superadmin'
  );

  return { userProfile, isSuperAdmin };
}

function isInternalOpsOrAdmin(userProfile: UserProfile, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true;
  const roleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  if (
    roleLower === 'admin' ||
    roleLower === 'superadmin' ||
    roleLower === 'super admin' ||
    roleLower === 'super user' ||
    roleLower === 'operations' ||
    roleLower === 'operations manager' ||
    roleLower.includes('operations')
  ) {
    return true;
  }

  const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
    String(r).toLowerCase().trim()
  );
  return assignedRoles.some(
    (r) =>
      r === 'admin' ||
      r === 'superadmin' ||
      r === 'operations' ||
      r === 'operations manager' ||
      r.includes('operations')
  );
}

function canUserAccessFranchiseeScope(
  userProfile: UserProfile,
  isSuperAdmin: boolean,
  targetFranchiseeId?: string,
  targetFranchiseeName?: string
): boolean {
  if (isInternalOpsOrAdmin(userProfile, isSuperAdmin)) {
    return true;
  }

  if (!isFranchiseeRole(userProfile)) {
    return false;
  }

  // Build synthetic lead with target franchisee to reuse canFranchiseeAccessLead
  const syntheticLead = {
    id: 'scope_check',
    companyName: 'Scope Check',
    status: 'Won',
    profile: '',
    franchisee: targetFranchiseeName || targetFranchiseeId || '',
    franchisee_id: targetFranchiseeId || targetFranchiseeName || '',
  } as Lead;

  return canFranchiseeAccessLead(syntheticLead, userProfile);
}

async function fetchOperatorsForFranchiseeAdmin(
  franchiseeId?: string,
  franchiseeName?: string
): Promise<Operator[]> {
  const operatorsMap = new Map<string, Operator>();
  const candidateIds = new Set<string>();
  if (franchiseeId) candidateIds.add(String(franchiseeId).trim());

  // Also resolve franchisee document to get internalId if only name was provided
  if (franchiseeName) {
    const fSnap = await db
      .collection('franchisees')
      .where('name', '==', franchiseeName)
      .limit(2)
      .get();
    fSnap.docs.forEach((d) => {
      candidateIds.add(d.id);
      const data = d.data();
      if (data?.internalId) candidateIds.add(String(data.internalId));
    });
  }

  for (const cid of candidateIds) {
    if (!cid) continue;
    const [mainSnap, linkedSnap] = await Promise.all([
      db.collection('operators').where('mainFranchiseeId', '==', cid).get(),
      db.collection('operators').where('linkedFranchiseeIds', 'array-contains', cid).get(),
    ]);
    mainSnap.docs.forEach((doc) => {
      operatorsMap.set(doc.id, { internalId: doc.id, ...(doc.data() as any) } as Operator);
    });
    linkedSnap.docs.forEach((doc) => {
      operatorsMap.set(doc.id, { internalId: doc.id, ...(doc.data() as any) } as Operator);
    });
  }

  return Array.from(operatorsMap.values());
}

async function fetchSignedCustomersForFranchiseeAdmin(
  franchiseeId?: string,
  franchiseeName?: string,
  userProfile?: UserProfile,
  isSuperAdmin: boolean = false
): Promise<Array<Lead & { id: string; companyName: string }>> {
  const customersMap = new Map<string, Lead & { id: string; companyName: string }>();

  const queries: Promise<FirebaseFirestore.QuerySnapshot>[] = [];
  if (franchiseeName) {
    queries.push(
      db.collection('companies').where('franchisee', '==', franchiseeName).get()
    );
  }
  if (franchiseeId) {
    queries.push(
      db.collection('companies').where('franchisee_id', '==', String(franchiseeId)).get()
    );
    if (!isNaN(Number(franchiseeId))) {
      queries.push(
        db.collection('companies').where('franchisee_id', '==', Number(franchiseeId)).get()
      );
    }
  }

  if (queries.length === 0) {
    return [];
  }

  const snaps = await Promise.all(queries);
  for (const snap of snaps) {
    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      const leadObj = {
        id: docSnap.id,
        isCompany: true,
        companyName:
          data.companyName || data.company || data.name || data.customerName || 'Unknown Customer',
        status: data.status || 'Won',
        customerStatus: data.customerStatus || data.status || 'Signed',
        franchisee: data.franchisee || franchiseeName || '',
        franchisee_id: String(
          data.franchisee_id || data.franchiseeInternalId || data.franchiseeId || franchiseeId || ''
        ),
        customerEntityId: data.customerEntityId || data.entityId || data.internalid,
        entityId: data.customerEntityId || data.entityId || data.internalid,
        services: Array.isArray(data.services) ? data.services : [],
        ampoRate: data.ampoRate,
        pmpoRate: data.pmpoRate,
        packageRate: data.packageRate,
        address: data.address || {
          address1: data.address1,
          street: data.street || '',
          city: data.city || '',
          state: data.state || '',
          zip: data.zip || '',
          country: data.country || 'Australia',
        },
        street: data.street,
        city: data.city,
        state: data.state,
        zip: data.zip,
        latitude: data.latitude != null ? Number(data.latitude) : undefined,
        longitude: data.longitude != null ? Number(data.longitude) : undefined,
        postalAddress: data.postalAddress,
        postalAddresses: data.postalAddresses || data.discoveryData?.postalAddresses || [],
        bankLocationId: data.bankLocationId,
        bankLocationName: data.bankLocationName,
        bankLocation: data.bankLocation,
        partnerLocationId: data.partnerLocationId,
        partnerLocationName: data.partnerLocationName,
        partnerLocation: data.partnerLocation,
        lpoName: data.lpoName,
        lpoLeadName: data.lpoLeadName,
        customerPhone: data.customerPhone,
        customerServiceEmail: data.customerServiceEmail,
        runSchedule: data.runSchedule,
      } as Lead & { id: string; companyName: string };

      if (isLostCustomerOrLead(leadObj)) continue;

      if (
        userProfile &&
        !isInternalOpsOrAdmin(userProfile, isSuperAdmin) &&
        !canFranchiseeAccessLead(leadObj, userProfile)
      ) {
        continue;
      }

      customersMap.set(docSnap.id, leadObj);
    }
  }

  return Array.from(customersMap.values()).sort((a, b) =>
    (a.companyName || '').localeCompare(b.companyName || '')
  );
}

async function getOrCreateFranchiseeScheduleDoc(
  franchiseeId?: string,
  franchiseeName?: string
): Promise<{
  docRef: FirebaseFirestore.DocumentReference;
  scheduleDoc: FranchiseeRunScheduleDoc;
}> {
  const primaryId = normalizeFranchiseeDocId(franchiseeId, franchiseeName);
  let docRef = db.collection('run_schedules').doc(primaryId);
  let snap = await docRef.get();

  if (!snap.exists && franchiseeName) {
    const byNameId = normalizeFranchiseeDocId(undefined, franchiseeName);
    if (byNameId !== primaryId) {
      const altRef = db.collection('run_schedules').doc(byNameId);
      const altSnap = await altRef.get();
      if (altSnap.exists) {
        docRef = altRef;
        snap = altSnap;
      }
    }
  }

  if (!snap.exists && franchiseeName) {
    const qSnap = await db
      .collection('run_schedules')
      .where('franchiseeName', '==', franchiseeName)
      .limit(1)
      .get();
    if (!qSnap.empty) {
      docRef = qSnap.docs[0].ref;
      snap = qSnap.docs[0];
    }
  }

  if (snap.exists) {
    const data = snap.data() as FranchiseeRunScheduleDoc;
    return {
      docRef,
      scheduleDoc: {
        ...data,
        id: snap.id,
        franchiseeId: data.franchiseeId || franchiseeId || snap.id,
        franchiseeName: data.franchiseeName || franchiseeName || snap.id,
        defaultAmStartTime: data.defaultAmStartTime || '08:30',
        defaultPmStartTime: data.defaultPmStartTime || '15:00',
        defaultStopDurationMinutes: data.defaultStopDurationMinutes || 10,
        visits: Array.isArray(data.visits) ? data.visits : [],
        exceptions: Array.isArray(data.exceptions) ? data.exceptions : [],
      },
    };
  }

  const nowIso = new Date().toISOString();
  const emptyDoc: FranchiseeRunScheduleDoc = {
    id: docRef.id,
    franchiseeId: franchiseeId || docRef.id,
    franchiseeName: franchiseeName || franchiseeId || 'Franchise',
    defaultAmStartTime: '08:30',
    defaultPmStartTime: '15:00',
    defaultStopDurationMinutes: 10,
    visits: [],
    exceptions: [],
    updatedAt: nowIso,
    updatedBy: 'system',
  };

  return { docRef, scheduleDoc: emptyDoc };
}

export async function GET(req: NextRequest) {
  try {
    const { userProfile, isSuperAdmin, error } = await resolveAuthenticatedUser(req);
    if (!userProfile) {
      return NextResponse.json({ success: false, message: error || 'Unauthorized' }, { status: 401 });
    }

    if (!canManageRunSchedules(userProfile, isSuperAdmin)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Your role does not have access to Run Schedules.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const customerId = searchParams.get('customerId')?.trim() || '';
    let franchiseeId = searchParams.get('franchiseeId')?.trim() || '';
    let franchiseeName = searchParams.get('franchiseeName')?.trim() || '';

    // Case 1: Single Customer Run Schedule lookup (used on CompanyProfile / LeadProfile)
    if (customerId) {
      let companySnap = await db.collection('companies').doc(customerId).get();
      if (!companySnap.exists) {
        companySnap = await db.collection('leads').doc(customerId).get();
      }
      if (!companySnap.exists) {
        return NextResponse.json(
          { success: false, message: 'Customer not found.' },
          { status: 404 }
        );
      }

      const cData = companySnap.data() || {};
      const customerLead: Lead = {
        id: companySnap.id,
        companyName: cData.companyName || cData.name || 'Customer',
        status: cData.status || 'Won',
        customerStatus: cData.customerStatus || 'Signed',
        profile: '',
        franchisee: cData.franchisee,
        franchisee_id: cData.franchisee_id || cData.franchiseeInternalId || cData.franchiseeId,
        customerEntityId: cData.customerEntityId || cData.entityId || cData.internalid,
        services: Array.isArray(cData.services) ? cData.services : [],
        ampoRate: cData.ampoRate,
        pmpoRate: cData.pmpoRate,
        packageRate: cData.packageRate,
        address: cData.address || {
          street: cData.street || '',
          city: cData.city || '',
          state: cData.state || '',
          zip: cData.zip || '',
          country: 'Australia',
        },
        customerPhone: cData.customerPhone,
        runSchedule: cData.runSchedule,
      };

      if (!canManageCustomerRunSchedule(customerLead, userProfile, isSuperAdmin)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Forbidden: You can only view or manage run schedules for your own customers.',
          },
          { status: 403 }
        );
      }

      const targetFranId = String(customerLead.franchisee_id || franchiseeId || '').trim();
      const targetFranName = String(customerLead.franchisee || franchiseeName || '').trim();

      const [{ scheduleDoc }, operators] = await Promise.all([
        getOrCreateFranchiseeScheduleDoc(targetFranId, targetFranName),
        fetchOperatorsForFranchiseeAdmin(targetFranId, targetFranName),
      ]);

      const visitsFromFranchiseDoc = scheduleDoc.visits.filter(
        (v) => v.customerId === customerLead.id
      );
      const savedCustomerVisits =
        visitsFromFranchiseDoc.length > 0
          ? visitsFromFranchiseDoc
          : Array.isArray(customerLead.runSchedule?.visits)
          ? customerLead.runSchedule!.visits
          : [];

      const suggestedVisits = expandCustomerServicesToVisits(
        customerLead,
        savedCustomerVisits,
        {
          defaultAmTime: scheduleDoc.defaultAmStartTime || '09:00',
          defaultPmTime: scheduleDoc.defaultPmStartTime || '15:30',
          defaultStopDurationMinutes: scheduleDoc.defaultStopDurationMinutes || 10,
          defaultOperatorId:
            customerLead.runSchedule?.defaultOperatorId || operators[0]?.internalId,
          defaultOperatorName:
            customerLead.runSchedule?.defaultOperatorName ||
            (operators[0]
              ? `${operators[0].givenNames || ''} ${operators[0].surname || ''}`.trim()
              : undefined),
        }
      );

      return NextResponse.json({
        success: true,
        customerId: customerLead.id,
        companyName: customerLead.companyName,
        franchiseeId: targetFranId,
        franchiseeName: targetFranName,
        hasSavedSchedule: Boolean(
          visitsFromFranchiseDoc.length > 0 || customerLead.runSchedule?.hasSchedule
        ),
        savedVisits: savedCustomerVisits,
        suggestedVisits,
        runScheduleSummary: customerLead.runSchedule || null,
        operators,
      });
    }

    // Case 2: Franchisee-wide Run Schedule Workbench lookup
    if (!franchiseeId && !franchiseeName && isFranchiseeRole(userProfile)) {
      franchiseeId = String(
        userProfile.activeFranchiseeId ||
          userProfile.franchiseeId ||
          userProfile.franchiseeInternalId ||
          ''
      ).trim();
      franchiseeName = String(userProfile.franchisee || '').trim();
    }

    if (!franchiseeId && !franchiseeName) {
      return NextResponse.json({
        success: true,
        scheduleDoc: null,
        customers: [],
        operators: [],
        driftItems: [],
      });
    }

    if (!canUserAccessFranchiseeScope(userProfile, isSuperAdmin, franchiseeId, franchiseeName)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Forbidden: Franchisees can only access run schedules for their own franchise.',
        },
        { status: 403 }
      );
    }

    const [{ scheduleDoc }, customers, operators] = await Promise.all([
      getOrCreateFranchiseeScheduleDoc(franchiseeId, franchiseeName),
      fetchSignedCustomersForFranchiseeAdmin(
        franchiseeId,
        franchiseeName,
        userProfile,
        isSuperAdmin
      ),
      fetchOperatorsForFranchiseeAdmin(franchiseeId, franchiseeName),
    ]);

    // Merge any customer-level saved runSchedule visits that aren't yet in scheduleDoc.visits
    const mergedVisitsMap = new Map<string, CustomerScheduledVisit>();
    for (const v of scheduleDoc.visits) {
      mergedVisitsMap.set(v.id, v);
    }
    for (const cust of customers) {
      if (Array.isArray(cust.runSchedule?.visits)) {
        for (const cv of cust.runSchedule!.visits) {
          if (!mergedVisitsMap.has(cv.id)) {
            mergedVisitsMap.set(cv.id, cv);
          }
        }
      }
    }

    const combinedVisits = Array.from(mergedVisitsMap.values());
    const driftItems = detectCustomerScheduleDrift(customers, combinedVisits);

    return NextResponse.json({
      success: true,
      scheduleDoc: {
        ...scheduleDoc,
        visits: combinedVisits,
      },
      customers,
      operators,
      driftItems,
    });
  } catch (err: any) {
    console.error('[API /run-schedules GET] Error:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { userProfile, isSuperAdmin, error } = await resolveAuthenticatedUser(req, body?.uid);
    if (!userProfile) {
      return NextResponse.json({ success: false, message: error || 'Unauthorized' }, { status: 401 });
    }

    if (!canManageRunSchedules(userProfile, isSuperAdmin)) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Your role cannot modify Run Schedules.' },
        { status: 403 }
      );
    }

    const action = body.action || 'upsert_customer_schedule';
    const nowIso = new Date().toISOString();
    const authorName =
      userProfile.displayName ||
      [userProfile.firstName, userProfile.lastName].filter(Boolean).join(' ') ||
      userProfile.email ||
      userProfile.uid;

    // Action A: Upsert a single customer's run schedule (from CompanyProfile or Workbench modal)
    if (action === 'upsert_customer_schedule') {
      const customerId = String(body.customerId || '').trim();
      if (!customerId) {
        return NextResponse.json(
          { success: false, message: 'Missing required customerId.' },
          { status: 400 }
        );
      }

      let companyRef = db.collection('companies').doc(customerId);
      let companySnap = await companyRef.get();
      if (!companySnap.exists) {
        companyRef = db.collection('leads').doc(customerId);
        companySnap = await companyRef.get();
      }
      if (!companySnap.exists) {
        return NextResponse.json(
          { success: false, message: 'Customer record not found.' },
          { status: 404 }
        );
      }

      const cData = companySnap.data() || {};
      const customerLead: Lead = {
        id: companySnap.id,
        companyName: cData.companyName || cData.name || 'Customer',
        status: cData.status || 'Won',
        customerStatus: cData.customerStatus || 'Signed',
        profile: '',
        franchisee: cData.franchisee || body.franchiseeName,
        franchisee_id:
          cData.franchisee_id ||
          cData.franchiseeInternalId ||
          cData.franchiseeId ||
          body.franchiseeId,
        services: Array.isArray(cData.services) ? cData.services : [],
      };

      if (!canManageCustomerRunSchedule(customerLead, userProfile, isSuperAdmin)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Forbidden: You can only configure run schedules for your own customers.',
          },
          { status: 403 }
        );
      }

      const targetFranId = String(
        customerLead.franchisee_id || body.franchiseeId || ''
      ).trim();
      const targetFranName = String(
        customerLead.franchisee || body.franchiseeName || ''
      ).trim();

      const incomingVisits: CustomerScheduledVisit[] = Array.isArray(body.visits)
        ? body.visits.map((v: CustomerScheduledVisit) => ({
            ...v,
            id: v.id || `visit_${customerId}_${v.shift}`,
            customerId,
            companyName: v.companyName || customerLead.companyName,
            franchiseeId: targetFranId || v.franchiseeId || 'unassigned',
            franchiseeName: targetFranName || v.franchiseeName || 'Unassigned',
            timeWindowEnd: addMinutesToTime24(
              v.scheduledTime || '09:00',
              Number(v.estimatedDurationMinutes) || 10
            ),
            updatedAt: nowIso,
            updatedBy: authorName,
          }))
        : [];

      const summary: CustomerRunScheduleSummary = {
        hasSchedule: incomingVisits.length > 0,
        visits: incomingVisits,
        defaultOperatorId: body.defaultOperatorId || incomingVisits[0]?.operatorId,
        defaultOperatorName: body.defaultOperatorName || incomingVisits[0]?.operatorName,
        accessNotes: body.accessNotes ?? incomingVisits[0]?.accessNotes,
        updatedAt: nowIso,
        updatedBy: authorName,
      };

      await companyRef.set(
        {
          runSchedule: summary,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      // Also sync to counterpart collection if present
      const counterpartCol = companyRef.path.startsWith('companies/') ? 'leads' : 'companies';
      const counterpartRef = db.collection(counterpartCol).doc(customerId);
      const counterpartSnap = await counterpartRef.get();
      if (counterpartSnap.exists) {
        await counterpartRef.set({ runSchedule: summary }, { merge: true });
      }

      // Sync into franchisee-level `run_schedules/{docId}`
      if (targetFranId || targetFranName) {
        const { docRef, scheduleDoc } = await getOrCreateFranchiseeScheduleDoc(
          targetFranId,
          targetFranName
        );
        const otherCustomerVisits = scheduleDoc.visits.filter(
          (v) => v.customerId !== customerId
        );
        const updatedVisits = [...otherCustomerVisits, ...incomingVisits];

        await docRef.set(
          {
            ...scheduleDoc,
            franchiseeId: targetFranId || scheduleDoc.franchiseeId,
            franchiseeName: targetFranName || scheduleDoc.franchiseeName,
            visits: updatedVisits,
            updatedAt: nowIso,
            updatedBy: userProfile.uid,
            updatedByName: authorName,
          },
          { merge: true }
        );
      }

      return NextResponse.json({
        success: true,
        message: 'Customer run schedule saved.',
        runSchedule: summary,
      });
    }

    // Action B: Auto-sync / generate customer visits from subscribed services across a franchisee
    if (action === 'sync_from_services') {
      const franchiseeId = String(body.franchiseeId || '').trim();
      const franchiseeName = String(body.franchiseeName || '').trim();

      if (!franchiseeId && !franchiseeName) {
        return NextResponse.json(
          { success: false, message: 'Missing franchiseeId or franchiseeName.' },
          { status: 400 }
        );
      }

      if (!canUserAccessFranchiseeScope(userProfile, isSuperAdmin, franchiseeId, franchiseeName)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Forbidden: You can only sync schedules for your own franchise.',
          },
          { status: 403 }
        );
      }

      const [{ docRef, scheduleDoc }, customers, operators] = await Promise.all([
        getOrCreateFranchiseeScheduleDoc(franchiseeId, franchiseeName),
        fetchSignedCustomersForFranchiseeAdmin(
          franchiseeId,
          franchiseeName,
          userProfile,
          isSuperAdmin
        ),
        fetchOperatorsForFranchiseeAdmin(franchiseeId, franchiseeName),
      ]);

      const targetCustomerIds: string[] | null = Array.isArray(body.customerIds)
        ? body.customerIds
        : null;

      const primaryOperator = operators[0];
      const defaultOperatorId = body.defaultOperatorId || primaryOperator?.internalId;
      const defaultOperatorName =
        body.defaultOperatorName ||
        (primaryOperator
          ? `${primaryOperator.givenNames || ''} ${primaryOperator.surname || ''}`.trim()
          : undefined);

      const existingVisitsByCustomer = new Map<string, CustomerScheduledVisit[]>();
      for (const v of scheduleDoc.visits) {
        const list = existingVisitsByCustomer.get(v.customerId) || [];
        list.push(v);
        existingVisitsByCustomer.set(v.customerId, list);
      }

      const nextVisits: CustomerScheduledVisit[] = [];
      const syncedCustomerSummaries: Array<{
        customerId: string;
        summary: CustomerRunScheduleSummary;
      }> = [];

      // Keep visits for customers not in the current sync scope
      const processedCustomerIds = new Set<string>();

      for (const customer of customers) {
        if (targetCustomerIds && !targetCustomerIds.includes(customer.id)) {
          const existing = existingVisitsByCustomer.get(customer.id) || [];
          nextVisits.push(...existing);
          processedCustomerIds.add(customer.id);
          continue;
        }

        const existingForCust =
          existingVisitsByCustomer.get(customer.id) ||
          (Array.isArray(customer.runSchedule?.visits) ? customer.runSchedule!.visits : []);

        const expanded = expandCustomerServicesToVisits(customer, existingForCust, {
          defaultAmTime: scheduleDoc.defaultAmStartTime || '09:00',
          defaultPmTime: scheduleDoc.defaultPmStartTime || '15:30',
          defaultStopDurationMinutes: scheduleDoc.defaultStopDurationMinutes || 10,
          defaultOperatorId,
          defaultOperatorName,
        }).map((v) => ({
          ...v,
          updatedAt: nowIso,
          updatedBy: authorName,
        }));

        if (expanded.length > 0) {
          nextVisits.push(...expanded);
          syncedCustomerSummaries.push({
            customerId: customer.id,
            summary: {
              hasSchedule: true,
              visits: expanded,
              defaultOperatorId: expanded[0]?.operatorId,
              defaultOperatorName: expanded[0]?.operatorName,
              accessNotes: expanded[0]?.accessNotes,
              updatedAt: nowIso,
              updatedBy: authorName,
            },
          });
        }
        processedCustomerIds.add(customer.id);
      }

      // Preserve any manually added visits for customers not returned in query
      for (const [cid, visits] of existingVisitsByCustomer.entries()) {
        if (!processedCustomerIds.has(cid)) {
          nextVisits.push(...visits);
        }
      }

      const updatedDoc: FranchiseeRunScheduleDoc = {
        ...scheduleDoc,
        franchiseeId: franchiseeId || scheduleDoc.franchiseeId,
        franchiseeName: franchiseeName || scheduleDoc.franchiseeName,
        visits: nextVisits,
        updatedAt: nowIso,
        updatedBy: userProfile.uid,
        updatedByName: authorName,
      };

      await docRef.set(updatedDoc, { merge: true });

      // Update customer summaries in batches of 400
      const batchSize = 400;
      for (let i = 0; i < syncedCustomerSummaries.length; i += batchSize) {
        const chunk = syncedCustomerSummaries.slice(i, i + batchSize);
        const batch = db.batch();
        for (const item of chunk) {
          const cRef = db.collection('companies').doc(item.customerId);
          batch.set(cRef, { runSchedule: item.summary }, { merge: true });
        }
        await batch.commit();
      }

      const driftItems = detectCustomerScheduleDrift(customers, nextVisits);

      return NextResponse.json({
        success: true,
        message: `Synced run schedules for ${syncedCustomerSummaries.length} customer(s).`,
        scheduleDoc: updatedDoc,
        driftItems,
      });
    }

    // Action C: Save full franchisee schedule (visits, times, sequence order, exceptions)
    if (action === 'save_franchisee_schedule') {
      const franchiseeId = String(body.franchiseeId || '').trim();
      const franchiseeName = String(body.franchiseeName || '').trim();

      if (!franchiseeId && !franchiseeName) {
        return NextResponse.json(
          { success: false, message: 'Missing franchiseeId or franchiseeName.' },
          { status: 400 }
        );
      }

      if (!canUserAccessFranchiseeScope(userProfile, isSuperAdmin, franchiseeId, franchiseeName)) {
        return NextResponse.json(
          {
            success: false,
            message: 'Forbidden: You can only save run schedules for your own franchise.',
          },
          { status: 403 }
        );
      }

      const { docRef, scheduleDoc } = await getOrCreateFranchiseeScheduleDoc(
        franchiseeId,
        franchiseeName
      );

      const updatedVisits: CustomerScheduledVisit[] = Array.isArray(body.visits)
        ? body.visits.map((v: CustomerScheduledVisit) => ({
            ...v,
            timeWindowEnd: addMinutesToTime24(
              v.scheduledTime || '09:00',
              Number(v.estimatedDurationMinutes) || 10
            ),
            updatedAt: nowIso,
            updatedBy: authorName,
          }))
        : scheduleDoc.visits;

      const updatedExceptions: DailyRunException[] = Array.isArray(body.exceptions)
        ? body.exceptions
        : scheduleDoc.exceptions || [];

      const nextDoc: FranchiseeRunScheduleDoc = {
        ...scheduleDoc,
        franchiseeId: franchiseeId || scheduleDoc.franchiseeId,
        franchiseeName: franchiseeName || scheduleDoc.franchiseeName,
        defaultAmStartTime: body.defaultAmStartTime || scheduleDoc.defaultAmStartTime || '08:30',
        defaultPmStartTime: body.defaultPmStartTime || scheduleDoc.defaultPmStartTime || '15:00',
        defaultStopDurationMinutes:
          Number(body.defaultStopDurationMinutes) ||
          scheduleDoc.defaultStopDurationMinutes ||
          10,
        visits: updatedVisits,
        exceptions: updatedExceptions,
        updatedAt: nowIso,
        updatedBy: userProfile.uid,
        updatedByName: authorName,
      };

      await docRef.set(nextDoc, { merge: true });

      // Group visits by customerId and update companies/{id}.runSchedule
      const visitsByCustomer = new Map<string, CustomerScheduledVisit[]>();
      for (const v of updatedVisits) {
        if (!v.customerId) continue;
        const arr = visitsByCustomer.get(v.customerId) || [];
        arr.push(v);
        visitsByCustomer.set(v.customerId, arr);
      }

      const entries = Array.from(visitsByCustomer.entries());
      for (let i = 0; i < entries.length; i += 400) {
        const chunk = entries.slice(i, i + 400);
        const batch = db.batch();
        for (const [custId, custVisits] of chunk) {
          const cRef = db.collection('companies').doc(custId);
          const summary: CustomerRunScheduleSummary = {
            hasSchedule: custVisits.length > 0,
            visits: custVisits,
            defaultOperatorId: custVisits[0]?.operatorId,
            defaultOperatorName: custVisits[0]?.operatorName,
            accessNotes: custVisits[0]?.accessNotes,
            updatedAt: nowIso,
            updatedBy: authorName,
          };
          batch.set(cRef, { runSchedule: summary }, { merge: true });
        }
        await batch.commit();
      }

      return NextResponse.json({
        success: true,
        message: 'Run schedule saved.',
        scheduleDoc: nextDoc,
      });
    }

    return NextResponse.json(
      { success: false, message: `Unsupported action: ${action}` },
      { status: 400 }
    );
  } catch (err: any) {
    console.error('[API /run-schedules POST] Error:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { userProfile, isSuperAdmin, error } = await resolveAuthenticatedUser(req, body?.uid);
    if (!userProfile) {
      return NextResponse.json({ success: false, message: error || 'Unauthorized' }, { status: 401 });
    }

    if (!canManageRunSchedules(userProfile, isSuperAdmin)) {
      return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
    }

    const franchiseeId = String(body.franchiseeId || '').trim();
    const franchiseeName = String(body.franchiseeName || '').trim();
    const visit: CustomerScheduledVisit | undefined = body.visit;

    if (!visit || !visit.customerId) {
      return NextResponse.json(
        { success: false, message: 'Missing visit payload.' },
        { status: 400 }
      );
    }

    if (!canUserAccessFranchiseeScope(userProfile, isSuperAdmin, franchiseeId, franchiseeName)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Forbidden: You can only update visits for your own franchise.',
        },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const authorName =
      userProfile.displayName ||
      [userProfile.firstName, userProfile.lastName].filter(Boolean).join(' ') ||
      userProfile.email ||
      userProfile.uid;

    const { docRef, scheduleDoc } = await getOrCreateFranchiseeScheduleDoc(
      franchiseeId || visit.franchiseeId,
      franchiseeName || visit.franchiseeName
    );

    const updatedVisit: CustomerScheduledVisit = {
      ...visit,
      timeWindowEnd: addMinutesToTime24(
        visit.scheduledTime || '09:00',
        Number(visit.estimatedDurationMinutes) || 10
      ),
      updatedAt: nowIso,
      updatedBy: authorName,
    };

    const existingIdx = scheduleDoc.visits.findIndex((v) => v.id === updatedVisit.id);
    const nextVisits = [...scheduleDoc.visits];
    if (existingIdx >= 0) {
      nextVisits[existingIdx] = updatedVisit;
    } else {
      nextVisits.push(updatedVisit);
    }

    const nextDoc: FranchiseeRunScheduleDoc = {
      ...scheduleDoc,
      visits: nextVisits,
      updatedAt: nowIso,
      updatedBy: userProfile.uid,
      updatedByName: authorName,
    };

    await docRef.set(nextDoc, { merge: true });

    // Also update customer summary on companies/{customerId}
    const custVisits = nextVisits.filter((v) => v.customerId === updatedVisit.customerId);
    const summary: CustomerRunScheduleSummary = {
      hasSchedule: custVisits.length > 0,
      visits: custVisits,
      defaultOperatorId: custVisits[0]?.operatorId,
      defaultOperatorName: custVisits[0]?.operatorName,
      accessNotes: custVisits[0]?.accessNotes,
      updatedAt: nowIso,
      updatedBy: authorName,
    };

    await db
      .collection('companies')
      .doc(updatedVisit.customerId)
      .set({ runSchedule: summary }, { merge: true });

    return NextResponse.json({
      success: true,
      visit: updatedVisit,
      scheduleDoc: nextDoc,
    });
  } catch (err: any) {
    console.error('[API /run-schedules PUT] Error:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const visitId = searchParams.get('visitId')?.trim() || '';
    const customerId = searchParams.get('customerId')?.trim() || '';
    const franchiseeId = searchParams.get('franchiseeId')?.trim() || '';
    const franchiseeName = searchParams.get('franchiseeName')?.trim() || '';

    const { userProfile, isSuperAdmin, error } = await resolveAuthenticatedUser(req);
    if (!userProfile) {
      return NextResponse.json({ success: false, message: error || 'Unauthorized' }, { status: 401 });
    }

    if (!canManageRunSchedules(userProfile, isSuperAdmin)) {
      return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
    }

    if (!canUserAccessFranchiseeScope(userProfile, isSuperAdmin, franchiseeId, franchiseeName)) {
      return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
    }

    const nowIso = new Date().toISOString();
    const { docRef, scheduleDoc } = await getOrCreateFranchiseeScheduleDoc(
      franchiseeId,
      franchiseeName
    );

    const nextVisits = scheduleDoc.visits.filter((v) => {
      if (visitId && v.id === visitId) return false;
      if (!visitId && customerId && v.customerId === customerId) return false;
      return true;
    });

    await docRef.set(
      {
        ...scheduleDoc,
        visits: nextVisits,
        updatedAt: nowIso,
        updatedBy: userProfile.uid,
      },
      { merge: true }
    );

    if (customerId) {
      const remainingForCustomer = nextVisits.filter((v) => v.customerId === customerId);
      await db
        .collection('companies')
        .doc(customerId)
        .set(
          {
            runSchedule: {
              hasSchedule: remainingForCustomer.length > 0,
              visits: remainingForCustomer,
              updatedAt: nowIso,
            },
          },
          { merge: true }
        );
    }

    return NextResponse.json({
      success: true,
      visits: nextVisits,
    });
  } catch (err: any) {
    console.error('[API /run-schedules DELETE] Error:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
