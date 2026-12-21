import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { Lead, Operator, UserProfile } from '@/lib/types';
import { fetchOperatorsForFranchiseesAdmin } from '@/lib/operator-server-utils';
import { canFranchiseeAccessLead, isFranchiseeRole, resolveEffectiveUserRole } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS, FRANCHISEE_IMPERSONATION_ALLOWED_UIDS } from '@/lib/constants';
import {
  calculateLeaveDuration,
  CoveringOperatorDetail,
  FranchiseeLeaveCycle,
  FranchiseeLeaveEntry,
  FranchiseeNoLeaveRecord,
  getDefaultChristmasCycle,
  normalizeOperatorsOnLeave,
  OperatorLeaveCoverage,
  operatorsOnLeaveToCoveringDetails,
  resolveLeaveEntryStatus,
  resolveNoLeaveRecordStatus,
} from '@/lib/franchisee-leave-types';
import {
  sendFranchiseeLeaveInviteEmail,
  sendFranchiseeLeaveNotificationEmail,
  sendFranchiseeNoLeaveNotificationEmail,
} from '@/lib/franchisee-leave-email';
import {
  generateFranchiseeProfileToken,
  verifyFranchiseeProfileToken,
} from '@/lib/franchisee-token';
import { resolveFranchiseeIdentity } from '@/lib/franchisee-leave-links';
import {
  AustralianState,
  evaluateLeavePublicHolidays,
  normalizeState,
  resolveFranchiseeStateFromData,
} from '@/lib/australian-state-holidays';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const COLLECTION_NAME = 'franchisee_leave_register';
const NO_LEAVE_COLLECTION_NAME = 'franchisee_no_leave_records';
const CYCLES_COLLECTION_NAME = 'franchisee_leave_cycles';

async function resolveStateForFranchiseeIdOrName(
  franchiseeId?: string,
  franchiseeName?: string,
  userProfile?: UserProfile | null
): Promise<AustralianState> {
  const fId = String(franchiseeId || '').trim();
  const fName = String(franchiseeName || '').trim();

  if (fId && fId !== 'ALL' && fId !== 'unlinked') {
    try {
      const docSnap = await db.collection('franchisees').doc(fId).get();
      if (docSnap.exists) {
        return resolveFranchiseeStateFromData(docSnap.data());
      }
      const qSnap = await db
        .collection('franchisees')
        .where('internalId', '==', fId)
        .limit(1)
        .get();
      if (!qSnap.empty) {
        return resolveFranchiseeStateFromData(qSnap.docs[0].data());
      }
    } catch {
      // Non-fatal, continue resolution
    }
  }

  if (fName && fName !== 'ALL') {
    try {
      const nSnap = await db
        .collection('franchisees')
        .where('name', '==', fName)
        .limit(1)
        .get();
      if (!nSnap.empty) {
        return resolveFranchiseeStateFromData(nSnap.docs[0].data());
      }
    } catch {
      // Non-fatal
    }
  }

  if (userProfile?.state) {
    return normalizeState(userProfile.state);
  }

  return 'NSW';
}

async function getOrSeedActiveCycle(): Promise<{
  activeCycle: FranchiseeLeaveCycle;
  allCycles: FranchiseeLeaveCycle[];
}> {
  try {
    const snap = await db.collection(CYCLES_COLLECTION_NAME).get();
    let allCycles: FranchiseeLeaveCycle[] = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        name: data.name || 'Christmas & New Year Break',
        startDate: data.startDate || '',
        endDate: data.endDate || '',
        validUntil: data.validUntil || '',
        isActive: Boolean(data.isActive),
        isAnnualHoliday: Boolean(data.isAnnualHoliday),
        description: data.description || '',
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: data.updatedAt || new Date().toISOString(),
      };
    });

    if (allCycles.length === 0) {
      const defaultCycle = getDefaultChristmasCycle(2026);
      await db
        .collection(CYCLES_COLLECTION_NAME)
        .doc(defaultCycle.id)
        .set(defaultCycle);
      allCycles = [defaultCycle];
    }

    // Sort: active first, then by startDate desc
    allCycles.sort((a, b) => {
      if (a.isActive && !b.isActive) return -1;
      if (!a.isActive && b.isActive) return 1;
      return b.startDate.localeCompare(a.startDate);
    });

    const activeCycle =
      allCycles.find((c) => c.isActive) ||
      allCycles[0] ||
      getDefaultChristmasCycle(2026);

    return { activeCycle, allCycles };
  } catch (err) {
    console.error('[API /franchisee-leave] Error reading cycles collection:', err);
    const fallback = getDefaultChristmasCycle(2026);
    return { activeCycle: fallback, allCycles: [fallback] };
  }
}

async function resolveAuthenticatedUser(
  req: NextRequest,
  bodyUid?: string,
  bodyToken?: string
): Promise<{
  userProfile: UserProfile | null;
  isSuperAdmin: boolean;
  isTokenAuth?: boolean;
  tokenFranchiseeId?: string;
  tokenFranchiseeName?: string;
  error?: string;
}> {
  const { searchParams } = new URL(req.url);
  const rawToken = (
    req.headers.get('x-franchisee-token') ||
    searchParams.get('token') ||
    bodyToken ||
    ''
  ).trim();

  // 1. Check encrypted franchisee email token first if provided
  if (rawToken) {
    const tokenPayload = verifyFranchiseeProfileToken(rawToken);
    if (tokenPayload) {
      let userData: Record<string, any> | null = null;
      let resolvedUid = tokenPayload.uid;

      if (tokenPayload.uid) {
        const uSnap = await db.collection('users').doc(tokenPayload.uid).get();
        if (uSnap.exists) {
          userData = uSnap.data() || {};
          resolvedUid = uSnap.id;
        }
      }

      if (!userData && tokenPayload.email) {
        const emailSnap = await db
          .collection('users')
          .where('email', '==', tokenPayload.email.trim().toLowerCase())
          .limit(1)
          .get();
        if (!emailSnap.empty) {
          userData = emailSnap.docs[0].data() || {};
          resolvedUid = emailSnap.docs[0].id;
        }
      }

      // Robustly resolve franchisee territory and identity across both users and franchisees collections
      const identity = await resolveFranchiseeIdentity({
        email: tokenPayload.email,
        franchiseeId: tokenPayload.franchiseeId,
        uid: resolvedUid,
      });

      const effectiveFranId = identity.franchiseeId;
      const resolvedFranName = identity.franchiseeName;
      const contactName = identity.contactName;
      const contactMobile = identity.contactMobile;
      const effectiveEmail = identity.email || tokenPayload.email;
      const effectiveUid = identity.uid || resolvedUid || 'franchisee_guest';

      const existingLinked = Array.isArray(userData?.linkedFranchisees)
        ? [...userData!.linkedFranchisees]
        : [];
      if (
        effectiveFranId &&
        !existingLinked.some((l: any) => String(l.franchiseeId) === effectiveFranId)
      ) {
        existingLinked.unshift({
          franchiseeId: effectiveFranId,
          franchiseeName: resolvedFranName,
        });
      }

      const synthesizedProfile: UserProfile = {
        ...(userData || {}),
        uid: effectiveUid,
        email: effectiveEmail,
        name: contactName,
        displayName: contactName,
        mobileNumber: contactMobile,
        role: userData?.role || 'Franchisee',
        activeRole: userData?.activeRole || 'Franchisee',
        franchisee: resolvedFranName,
        franchiseeId: effectiveFranId,
        activeFranchiseeId: effectiveFranId,
        linkedFranchisees:
          existingLinked.length > 0
            ? existingLinked
            : [{ franchiseeId: effectiveFranId, franchiseeName: resolvedFranName }],
        isTokenAuthenticated: true,
      } as unknown as UserProfile;

      const isSuperAdmin = Boolean(
        SUPER_ADMIN_UIDS.includes(effectiveUid) ||
          (userData as any)?.superAdmin ||
          (userData as any)?.isSuperAdmin
      );

      return {
        userProfile: synthesizedProfile,
        isSuperAdmin,
        isTokenAuth: true,
        tokenFranchiseeId: effectiveFranId,
        tokenFranchiseeName: resolvedFranName,
      };
    }
  }

  let uid = '';

  const authHeader = req.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await getAuth(adminApp).verifyIdToken(token);
        uid = decoded.uid;
      } catch {
        // Fallback to header/query UID if token verification fails
      }
    }
  }

  if (!uid) {
    uid =
      req.headers.get('x-user-uid') ||
      searchParams.get('uid') ||
      bodyUid ||
      '';
  }

  uid = uid.trim();
  if (!uid) {
    return {
      userProfile: null,
      isSuperAdmin: false,
      error: rawToken
        ? 'This unique franchisee leave link is invalid or has expired (14-day validity). Please request a new link below or sign in.'
        : 'Missing authenticated user session or franchisee token.',
    };
  }

  const userDoc = await db.collection('users').doc(uid).get();
  if (!userDoc.exists) {
    return { userProfile: null, isSuperAdmin: false, error: 'User profile not found.' };
  }

  const data = userDoc.data() || {};
  const callerProfile: UserProfile = {
    uid: userDoc.id,
    email: data.email || '',
    ...data,
  } as UserProfile;

  const callerIsSuperAdmin = Boolean(
    SUPER_ADMIN_UIDS.includes(uid) ||
      (data as any).superAdmin ||
      (data as any).isSuperAdmin ||
      String(callerProfile.activeRole || callerProfile.role || '').toLowerCase() === 'superadmin'
  );

  // Support Admin/SuperAdmin impersonation ("Login as Franchisee" / "View as User")
  const impersonateUid = (
    req.headers.get('x-impersonate-uid') ||
    searchParams.get('impersonateUid') ||
    ''
  ).trim();

  if (impersonateUid && impersonateUid !== uid) {
    const callerRoleLower = String(
      callerProfile.activeRole || callerProfile.defaultRole || callerProfile.role || ''
    )
      .toLowerCase()
      .trim();
    const callerAssigned = (callerProfile.assignedRoles || []).map((r) =>
      String(r).toLowerCase().trim()
    );
    const isCallerAdminOrSuper =
      callerIsSuperAdmin ||
      ['admin', 'superadmin', 'super admin', 'super user'].some(
        (r) => callerRoleLower === r || callerAssigned.includes(r)
      );
    const isFranchiseeImpersonatorOnly =
      !isCallerAdminOrSuper && FRANCHISEE_IMPERSONATION_ALLOWED_UIDS.includes(uid);
    const canImpersonate = isCallerAdminOrSuper || isFranchiseeImpersonatorOnly;

    if (canImpersonate) {
      const targetDoc = await db.collection('users').doc(impersonateUid).get();
      if (targetDoc.exists) {
        const targetData = targetDoc.data() || {};
        const targetRoleLower = String(
          targetData.activeRole || targetData.role || ''
        )
          .toLowerCase()
          .trim();
        const targetIsFranchisee =
          targetRoleLower === 'franchisee' ||
          Boolean(targetData.franchiseeId) ||
          (Array.isArray(targetData.linkedFranchisees) && targetData.linkedFranchisees.length > 0);
        if (isFranchiseeImpersonatorOnly && !targetIsFranchisee) {
          return {
            userProfile: callerProfile,
            isSuperAdmin: callerIsSuperAdmin,
            isTokenAuth: false,
          };
        }
        const targetProfile: UserProfile = {
          uid: targetDoc.id,
          email: targetData.email || '',
          ...targetData,
        } as UserProfile;

        const targetIsSuperAdmin = Boolean(
          SUPER_ADMIN_UIDS.includes(targetDoc.id) ||
            (targetData as any).superAdmin ||
            (targetData as any).isSuperAdmin ||
            String(targetProfile.activeRole || targetProfile.role || '').toLowerCase() === 'superadmin'
        );

        return {
          userProfile: targetProfile,
          isSuperAdmin: targetIsSuperAdmin,
          isTokenAuth: false,
        };
      }
    }
  }

  return { userProfile: callerProfile, isSuperAdmin: callerIsSuperAdmin, isTokenAuth: false };
}

function isInternalStaffOrAdmin(userProfile: UserProfile, isSuperAdmin: boolean): boolean {
  const roleLower = resolveEffectiveUserRole(userProfile)
    .toLowerCase()
    .trim();

  if (roleLower === 'franchisee') {
    return false;
  }

  if (isSuperAdmin) return true;

  const allowedInternalRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super user',
    'operations',
    'operations manager',
    'marketing manager',
    'marketing_manager',
    'marketing',
    'customer service',
    'customer_service',
    'customer success',
    'customer_success',
    'sales manager',
    'account manager',
    'account managers',
    'finance',
    'debt management',
    'finance manager',
  ];

  if (
    allowedInternalRoles.some(
      (r) =>
        roleLower === r ||
        roleLower.includes('operations') ||
        roleLower.includes('marketing')
    )
  ) {
    return true;
  }

  const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
    String(r).toLowerCase().trim()
  );
  return assignedRoles.some((r) =>
    [
      'admin',
      'superadmin',
      'operations',
      'operations manager',
      'marketing manager',
      'marketing_manager',
      'marketing',
    ].includes(r)
  );
}

function canUserAccessFranchiseeLeave(
  userProfile: UserProfile,
  isSuperAdmin: boolean,
  targetFranchiseeId?: string,
  targetFranchiseeName?: string,
  isTokenAuth?: boolean
): boolean {
  if (isInternalStaffOrAdmin(userProfile, isSuperAdmin)) {
    return true;
  }

  // Token-authenticated sessions are cryptographically validated for the recipient's franchisee territory
  if (isTokenAuth || (userProfile as any)?.isTokenAuthenticated) {
    return true;
  }

  if (!isFranchiseeRole(userProfile)) {
    return false;
  }

  const syntheticLead = {
    id: 'leave_scope_check',
    companyName: 'Leave Scope Check',
    status: 'Won',
    profile: '',
    franchisee: targetFranchiseeName || targetFranchiseeId || '',
    franchisee_id: targetFranchiseeId || targetFranchiseeName || '',
  } as Lead;

  return canFranchiseeAccessLead(syntheticLead, userProfile);
}

async function fetchOperatorsForFranchisee(
  franchiseeId?: string,
  franchiseeName?: string
): Promise<Operator[]> {
  return fetchOperatorsForFranchiseesAdmin(
    db,
    franchiseeId ? [franchiseeId] : [],
    franchiseeName
  );
}

async function resolveFranchiseeOwnerDetails(
  franchiseeId: string,
  franchiseeName: string,
  userProfile: UserProfile,
  isInternal: boolean
): Promise<{
  franchiseeId: string;
  franchiseeName: string;
  contactName: string;
  email: string;
  mobile: string;
}> {
  let resolvedId = String(franchiseeId || '').trim();
  let resolvedName = String(franchiseeName || '').trim();

  if (!resolvedId && !resolvedName) {
    return {
      franchiseeId: '',
      franchiseeName: '',
      contactName: isInternal ? '' : String(userProfile.displayName || userProfile.name || ''),
      email: isInternal ? '' : String(userProfile.email || ''),
      mobile: isInternal
        ? ''
        : String((userProfile as any).mobileNumber || (userProfile as any).phoneNumber || ''),
    };
  }

  // 1. Look up matching franchisee document
  let franDocData: Record<string, any> | null = null;
  const candidateIds = new Set<string>();
  if (resolvedId) candidateIds.add(resolvedId);

  try {
    const franSnap = await db.collection('franchisees').get();
    for (const d of franSnap.docs) {
      const data = d.data() || {};
      const docId = d.id;
      const internalId = data.internalId !== undefined && data.internalId !== null ? String(data.internalId).trim() : '';
      const name = String(data.name || '').trim();
      if (
        (resolvedId && (docId === resolvedId || internalId === resolvedId)) ||
        (resolvedName && name.toLowerCase() === resolvedName.toLowerCase())
      ) {
        franDocData = data;
        resolvedId = internalId || docId;
        if (name) resolvedName = name;
        candidateIds.add(docId);
        if (internalId) candidateIds.add(internalId);
        break;
      }
    }
  } catch (err) {
    console.warn('[API /franchisee-leave] Failed to lookup franchisee doc:', err);
  }

  // 2. Look up linked user in `users` collection for this franchisee
  let linkedUser: Record<string, any> | null = null;
  try {
    const usersSnap = await db.collection('users').get();
    const targetNameLower = resolvedName.toLowerCase();
    for (const uDoc of usersSnap.docs) {
      const u = uDoc.data() || {};
      const uIds = [
        u.franchiseeId,
        u.franchiseeInternalId,
        u.activeFranchiseeId,
        ...(Array.isArray(u.linkedFranchiseeIds) ? u.linkedFranchiseeIds : []),
        ...(Array.isArray(u.linkedFranchisees)
          ? u.linkedFranchisees.map((lf: any) => lf?.franchiseeId)
          : []),
      ]
        .filter(Boolean)
        .map((v: any) => String(v).trim());

      const uNames = [
        u.franchisee,
        ...(Array.isArray(u.linkedFranchisees)
          ? u.linkedFranchisees.map((lf: any) => lf?.franchiseeName)
          : []),
      ]
        .filter(Boolean)
        .map((v: any) => String(v).trim().toLowerCase());

      const matchesTerritory =
        uIds.some((id) => candidateIds.has(id)) ||
        (targetNameLower && uNames.includes(targetNameLower));

      if (!matchesTerritory) continue;

      const roleLower = String(u.activeRole || u.role || '').toLowerCase();
      const isFranAccount =
        roleLower === 'franchisee' ||
        (Array.isArray(u.assignedRoles) &&
          u.assignedRoles.some((r: any) => String(r).toLowerCase() === 'franchisee'));

      if (isFranAccount) {
        linkedUser = u;
        break;
      }
      if (!linkedUser) {
        linkedUser = u;
      }
    }
  } catch (err) {
    console.warn('[API /franchisee-leave] Failed to lookup linked franchisee user:', err);
  }

  const franArrayUser =
    Array.isArray(franDocData?.users) && franDocData.users.length > 0
      ? franDocData.users[0]
      : null;
  const franArrayUserName = franArrayUser
    ? `${franArrayUser.firstName || ''} ${franArrayUser.lastName || ''}`.trim()
    : '';

  const userProfileName = isInternal
    ? ''
    : String(userProfile.displayName || userProfile.name || '').trim();
  const userProfileEmail = isInternal ? '' : String(userProfile.email || '').trim();
  const userProfileMobile = isInternal
    ? ''
    : String((userProfile as any).mobileNumber || (userProfile as any).phoneNumber || '').trim();

  const linkedUserName = linkedUser
    ? String(linkedUser.displayName || linkedUser.name || '').trim()
    : '';
  const linkedUserEmail = linkedUser ? String(linkedUser.email || '').trim() : '';
  const linkedUserMobile = linkedUser
    ? String(linkedUser.mobileNumber || linkedUser.phoneNumber || '').trim()
    : '';

  return {
    franchiseeId: resolvedId,
    franchiseeName: resolvedName,
    contactName:
      userProfileName ||
      linkedUserName ||
      String(franDocData?.mainContact || '').trim() ||
      franArrayUserName ||
      '',
    email:
      userProfileEmail ||
      linkedUserEmail ||
      String(franDocData?.email || '').trim() ||
      String(franArrayUser?.email || '').trim() ||
      '',
    mobile:
      userProfileMobile ||
      linkedUserMobile ||
      String(franDocData?.mobile || '').trim() ||
      String(franArrayUser?.phone || '').trim() ||
      '',
  };
}

function normalizeLeaveDoc(id: string, raw: Record<string, any>): FranchiseeLeaveEntry {
  const startDate = String(raw.startDate || '').trim();
  const endDate = String(raw.endDate || '').trim();
  const duration = calculateLeaveDuration(startDate, endDate);
  const operatorsOnLeave: OperatorLeaveCoverage[] = normalizeOperatorsOnLeave(
    raw.operatorsOnLeave,
    raw.coveringOperators,
    raw.franchiseeName,
    raw.hasOperatorCovering,
    raw.noCoveragePlan
  );

  const coveringOperators: CoveringOperatorDetail[] = Array.isArray(raw.coveringOperators) && raw.coveringOperators.length > 0
    ? raw.coveringOperators.map((op: any, idx: number) => ({
        id: String(op.id || `cov_${idx + 1}`),
        sourceType:
          op.sourceType === 'existing_operator' ? 'existing_operator' : 'relief_driver',
        operatorInternalId: op.operatorInternalId ? String(op.operatorInternalId) : undefined,
        name: String(op.name || '').trim(),
        phone: String(op.phone || '').trim(),
        email: op.email ? String(op.email).trim() : '',
        roleOrRelationship: op.roleOrRelationship ? String(op.roleOrRelationship).trim() : '',
        shiftScope: op.shiftScope || 'Full Coverage (AM & PM)',
        coverageNotes: op.coverageNotes ? String(op.coverageNotes).trim() : '',
      }))
    : operatorsOnLeaveToCoveringDetails(operatorsOnLeave);

  const hasOperatorCovering =
    raw.hasOperatorCovering !== undefined
      ? Boolean(raw.hasOperatorCovering)
      : operatorsOnLeave.some((op) => op.hasReliefDriver);

  return {
    id,
    franchiseeId: String(raw.franchiseeId || '').trim(),
    franchiseeName: String(raw.franchiseeName || '').trim(),
    submittedByUid: String(raw.submittedByUid || ''),
    submittedByName: String(raw.submittedByName || ''),
    submittedByEmail: String(raw.submittedByEmail || ''),
    startDate,
    endDate,
    totalCalendarDays: Number(raw.totalCalendarDays || duration.calendarDays || 0),
    totalBusinessDays: Number(raw.totalBusinessDays || duration.businessDays || 0),
    leaveType: raw.leaveType || 'Annual / Holiday Leave',
    operatorsOnLeave,
    hasOperatorCovering,
    coveringOperators,
    noCoveragePlan: raw.noCoveragePlan ? String(raw.noCoveragePlan).trim() : '',
    customersInformed: Boolean(raw.customersInformed),
    customerNotificationMethod: raw.customerNotificationMethod || '',
    plannedNotificationDate: raw.plannedNotificationDate || '',
    needsHeadOfficeAssistance: Boolean(raw.needsHeadOfficeAssistance),
    customerNotificationNotes: raw.customerNotificationNotes
      ? String(raw.customerNotificationNotes).trim()
      : '',
    emergencyContactPhone: raw.emergencyContactPhone
      ? String(raw.emergencyContactPhone).trim()
      : '',
    handoverNotes: raw.handoverNotes ? String(raw.handoverNotes).trim() : '',
    status: resolveLeaveEntryStatus(startDate, endDate, raw.status),
    isOnlyPublicHolidays: Boolean(raw.isOnlyPublicHolidays),
    hasPublicHolidays: Boolean(raw.hasPublicHolidays),
    franchiseeState: raw.franchiseeState ? String(raw.franchiseeState).trim() : undefined,
    detectedPublicHolidays: Array.isArray(raw.detectedPublicHolidays)
      ? raw.detectedPublicHolidays.map((h: any) => String(h))
      : [],
    isTakingAdditionalLeave:
      raw.isTakingAdditionalLeave !== undefined
        ? Boolean(raw.isTakingAdditionalLeave)
        : undefined,
    additionalLeaveConfirmed:
      raw.additionalLeaveConfirmed !== undefined
        ? Boolean(raw.additionalLeaveConfirmed)
        : undefined,
    additionalLeaveNotes: raw.additionalLeaveNotes
      ? String(raw.additionalLeaveNotes).trim()
      : '',
    publicHolidayWarningAcknowledged: Boolean(raw.publicHolidayWarningAcknowledged),
    publicHolidayWarningPrompt: raw.publicHolidayWarningPrompt
      ? String(raw.publicHolidayWarningPrompt).trim()
      : '',
    publicHolidayWarningAnswer: raw.publicHolidayWarningAnswer
      ? String(raw.publicHolidayWarningAnswer).trim()
      : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const {
      userProfile,
      isSuperAdmin,
      isTokenAuth,
      tokenFranchiseeId,
      tokenFranchiseeName,
      error,
    } = await resolveAuthenticatedUser(req);
    if (!userProfile) {
      return NextResponse.json(
        { success: false, message: error || 'Unauthorized' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const requestedFranchiseeId = (searchParams.get('franchiseeId') || '').trim();
    const requestedFranchiseeName = (searchParams.get('franchiseeName') || '').trim();

    // When accessed via a franchisee email token, treat as a Franchisee session scoped to that territory
    const isInternal = !isTokenAuth && isInternalStaffOrAdmin(userProfile, isSuperAdmin);
    const isFran = Boolean(isTokenAuth || isFranchiseeRole(userProfile));

    if (!isInternal && !isFran) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: No access to Franchisee Leave Register.' },
        { status: 403 }
      );
    }

    // Resolve franchisee identity for Franchisee users if not passed explicitly
    const linked = Array.isArray(userProfile.linkedFranchisees)
      ? userProfile.linkedFranchisees
      : [];
    const defaultFranId = String(
      tokenFranchiseeId ||
        userProfile.activeFranchiseeId ||
        userProfile.franchiseeId ||
        userProfile.franchiseeInternalId ||
        linked[0]?.franchiseeId ||
        ''
    ).trim();
    const matchedLinked = linked.find((f) => String(f.franchiseeId) === defaultFranId) || linked[0];
    const defaultFranName = String(
      tokenFranchiseeName || matchedLinked?.franchiseeName || userProfile.franchisee || ''
    ).trim();

    const effectiveFranId = isInternal
      ? (requestedFranchiseeId || 'ALL')
      : (requestedFranchiseeId && canUserAccessFranchiseeLeave(userProfile, isSuperAdmin, requestedFranchiseeId, requestedFranchiseeName)
          ? requestedFranchiseeId
          : defaultFranId);
    const effectiveFranName = isInternal
      ? (requestedFranchiseeName || '')
      : (requestedFranchiseeId && canUserAccessFranchiseeLeave(userProfile, isSuperAdmin, requestedFranchiseeId, requestedFranchiseeName)
          ? (requestedFranchiseeName || defaultFranName)
          : defaultFranName);

    // Fetch leave register documents
    const snap = await db.collection(COLLECTION_NAME).get();
    const allEntries = snap.docs.map((d) => normalizeLeaveDoc(d.id, d.data() || {}));

    const visibleEntries = allEntries.filter((entry) => {
      if (isInternal) {
        if (effectiveFranId && effectiveFranId !== 'ALL') {
          const matchesId =
            entry.franchiseeId &&
            String(entry.franchiseeId).toLowerCase() === effectiveFranId.toLowerCase();
          const matchesName =
            effectiveFranName &&
            entry.franchiseeName &&
            entry.franchiseeName.toLowerCase() === effectiveFranName.toLowerCase();
          return Boolean(matchesId || matchesName);
        }
        return true;
      }

      // Token-authenticated franchisee sessions: strictly lock to this franchisee territory only
      if (isTokenAuth) {
        if (
          effectiveFranId &&
          entry.franchiseeId &&
          String(entry.franchiseeId).toLowerCase() === effectiveFranId.toLowerCase()
        ) {
          return true;
        }
        if (
          effectiveFranName &&
          entry.franchiseeName &&
          entry.franchiseeName.toLowerCase() === effectiveFranName.toLowerCase()
        ) {
          return true;
        }
        return false;
      }

      // Franchisee role: check access to entry's franchisee
      const canAccessEntry = canUserAccessFranchiseeLeave(
        userProfile,
        isSuperAdmin,
        entry.franchiseeId,
        entry.franchiseeName
      );
      if (!canAccessEntry && entry.submittedByUid !== userProfile.uid) {
        return false;
      }

      if (effectiveFranId && effectiveFranId !== 'ALL') {
        const matchesId =
          entry.franchiseeId &&
          String(entry.franchiseeId).toLowerCase() === effectiveFranId.toLowerCase();
        const matchesName =
          effectiveFranName &&
          entry.franchiseeName &&
          entry.franchiseeName.toLowerCase() === effectiveFranName.toLowerCase();
        return Boolean(matchesId || matchesName);
      }

      return true;
    });

    // Sort: Active first, then Upcoming (by startDate asc), then Completed/Cancelled (by startDate desc)
    const statusPriority: Record<string, number> = {
      Active: 0,
      Upcoming: 1,
      Completed: 2,
      Cancelled: 3,
    };
    visibleEntries.sort((a, b) => {
      const pA = statusPriority[a.status] ?? 9;
      const pB = statusPriority[b.status] ?? 9;
      if (pA !== pB) return pA - pB;
      if (a.status === 'Upcoming' || a.status === 'Active') {
        return a.startDate.localeCompare(b.startDate);
      }
      return b.startDate.localeCompare(a.startDate);
    });

    // Fetch operators for the active franchisee scope
    const targetOpFranId =
      effectiveFranId && effectiveFranId !== 'ALL' ? effectiveFranId : defaultFranId;
    const targetOpFranName = effectiveFranName || defaultFranName;
    const operators = await fetchOperatorsForFranchisee(targetOpFranId, targetOpFranName);

    // Fetch active leave cycle and all defined cycles
    const { activeCycle, allCycles } = await getOrSeedActiveCycle();
    const requestedPeriodKey = (searchParams.get('periodKey') || '').trim();

    // Fetch franchisee no-leave (working as normal) declarations
    let visibleNoLeaveRecords: FranchiseeNoLeaveRecord[] = [];
    try {
      const noLeaveSnap = await db.collection(NO_LEAVE_COLLECTION_NAME).get();
      const allNoLeaveRecords: FranchiseeNoLeaveRecord[] = noLeaveSnap.docs.map((d) => {
        const data = d.data() || {};
        const rawRec: FranchiseeNoLeaveRecord = {
          id: d.id,
          franchiseeId: String(data.franchiseeId || d.id.split('_')[0]),
          franchiseeName: String(data.franchiseeName || ''),
          confirmedByUid: String(data.confirmedByUid || ''),
          confirmedByName: String(data.confirmedByName || ''),
          confirmedByEmail: String(data.confirmedByEmail || ''),
          confirmedAt: String(data.confirmedAt || data.createdAt || new Date().toISOString()),
          periodKey: String(data.periodKey || activeCycle.id),
          periodName: String(data.periodName || activeCycle.name),
          validUntil: data.validUntil || activeCycle.validUntil,
          status: data.status || 'active',
          supersededByEntryId: data.supersededByEntryId || undefined,
          notes: data.notes ? String(data.notes) : undefined,
          source: data.source || 'portal_button',
          createdAt: String(data.createdAt || new Date().toISOString()),
          updatedAt: String(data.updatedAt || data.createdAt || new Date().toISOString()),
        };
        return {
          ...rawRec,
          status: resolveNoLeaveRecordStatus(rawRec),
        };
      });

      // Filter out duplicate legacy docs if period-specific doc exists
      const seenTerritoryPeriods = new Set<string>();
      const dedupedRecords: FranchiseeNoLeaveRecord[] = [];
      for (const rec of allNoLeaveRecords) {
        const key = `${rec.franchiseeId}__${rec.periodKey}`;
        if (!seenTerritoryPeriods.has(key)) {
          seenTerritoryPeriods.add(key);
          dedupedRecords.push(rec);
        }
      }

      visibleNoLeaveRecords = dedupedRecords.filter((rec) => {
        if (requestedPeriodKey && requestedPeriodKey !== 'ALL' && rec.periodKey !== requestedPeriodKey) {
          return false;
        }
        if (isInternal) {
          if (effectiveFranId && effectiveFranId !== 'ALL') {
            const matchesId = String(rec.franchiseeId) === String(effectiveFranId);
            const matchesName =
              effectiveFranName &&
              rec.franchiseeName &&
              rec.franchiseeName.toLowerCase() === effectiveFranName.toLowerCase();
            return Boolean(matchesId || matchesName);
          }
          return true;
        }
        if (isTokenAuth) {
          if (effectiveFranId && String(rec.franchiseeId) === String(effectiveFranId)) return true;
          if (effectiveFranName && rec.franchiseeName && rec.franchiseeName.toLowerCase() === effectiveFranName.toLowerCase()) return true;
          return false;
        }
        // Franchisee user role: strictly restrict to their linked franchisee territories
        const canAccess = canUserAccessFranchiseeLeave(
          userProfile,
          isSuperAdmin,
          rec.franchiseeId,
          rec.franchiseeName
        );
        if (!canAccess) return false;

        if (effectiveFranId && effectiveFranId !== 'ALL') {
          const matchesId = String(rec.franchiseeId) === String(effectiveFranId);
          const matchesName =
            effectiveFranName &&
            rec.franchiseeName &&
            rec.franchiseeName.toLowerCase() === effectiveFranName.toLowerCase();
          return Boolean(matchesId || matchesName);
        }
        return true;
      });

      visibleNoLeaveRecords.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
    } catch (noLeaveErr) {
      console.error('[API /franchisee-leave GET] Error reading no-leave collection:', noLeaveErr);
    }

    const resolvedFranState = await resolveStateForFranchiseeIdOrName(
      targetOpFranId,
      targetOpFranName,
      userProfile
    );
    const resolvedOwner = await resolveFranchiseeOwnerDetails(
      targetOpFranId,
      targetOpFranName,
      userProfile,
      isInternal
    );

    return NextResponse.json({
      success: true,
      entries: visibleEntries,
      noLeaveRecords: visibleNoLeaveRecords,
      cycles: allCycles,
      activeCycle,
      operators,
      resolvedFranchisee: {
        franchiseeId: resolvedOwner.franchiseeId || targetOpFranId,
        franchiseeName: resolvedOwner.franchiseeName || targetOpFranName,
        state: resolvedFranState,
        contactName: resolvedOwner.contactName,
        email: resolvedOwner.email,
        mobile: resolvedOwner.mobile,
        isTokenAuthenticated: Boolean(isTokenAuth),
      },
      isInternalStaff: isInternal,
    });
  } catch (err: any) {
    console.error('[API /franchisee-leave GET] Error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to load leave register.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const hostHeader = req.headers.get('host') || '';
    const protocol = hostHeader.includes('localhost') ? 'http' : 'https';
    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL ||
      (hostHeader ? `${protocol}://${hostHeader}` : 'https://prospect.mailplus.com.au');

    // 1. Self-Service Link Request by Email (no login required)
    if (body?.action === 'request_link') {
      const requestedEmail = String(body.email || '').trim().toLowerCase();
      if (!requestedEmail || !requestedEmail.includes('@')) {
        return NextResponse.json(
          { success: false, message: 'Please enter a valid MailPlus email address.' },
          { status: 400 }
        );
      }

      let targetUid = '';
      let targetEmail = requestedEmail;
      let targetFranId = '';
      let targetFranName = 'MailPlus Franchise';
      let targetContactName = 'Franchise Partner';

      // Search users collection first
      const userSnap = await db.collection('users').get();
      for (const uDoc of userSnap.docs) {
        const uData = uDoc.data() || {};
        if (String(uData.email || '').trim().toLowerCase() === requestedEmail) {
          targetUid = uDoc.id;
          targetEmail = String(uData.email || requestedEmail).trim();
          targetFranId = String(
            uData.activeFranchiseeId ||
              uData.franchiseeId ||
              uData.franchiseeInternalId ||
              (Array.isArray(uData.linkedFranchisees) &&
                uData.linkedFranchisees[0]?.franchiseeId) ||
              ''
          ).trim();
          targetFranName = String(
            uData.franchisee ||
              (Array.isArray(uData.linkedFranchisees) &&
                uData.linkedFranchisees[0]?.franchiseeName) ||
              'MailPlus Franchise'
          ).trim();
          targetContactName = String(
            uData.displayName ||
              `${uData.firstName || ''} ${uData.lastName || ''}`.trim() ||
              uData.name ||
              targetFranName
          ).trim();
          break;
        }
      }

      // Also check franchisees collection
      if (!targetFranId || targetFranName === 'MailPlus Franchise') {
        const franSnap = await db.collection('franchisees').get();
        for (const fDoc of franSnap.docs) {
          const fData = fDoc.data() || {};
          const fEmail = String(fData.email || '').trim().toLowerCase();
          if (
            fEmail === requestedEmail ||
            (targetFranId && (fDoc.id === targetFranId || String(fData.internalId) === targetFranId))
          ) {
            if (!targetUid) targetUid = String(fData.currentOwnerUserId || fDoc.id);
            targetFranId = String(fData.internalId || fDoc.id);
            targetFranName = String(fData.name || targetFranName);
            if (targetContactName === 'Franchise Partner') {
              targetContactName = String(fData.mainContact || fData.name || 'Franchise Partner');
            }
            break;
          }
        }
      }

      if (!targetUid && !targetFranId) {
        return NextResponse.json(
          {
            success: false,
            message:
              'We could not find an active franchisee account matching that email address. Please contact Operations or sign in.',
          },
          { status: 404 }
        );
      }

      const token = generateFranchiseeProfileToken({
        uid: targetUid || targetFranId,
        email: targetEmail,
        franchiseeId: targetFranId || undefined,
      });
      const tokenParam = encodeURIComponent(token);
      const emailParam = targetEmail ? `&email=${encodeURIComponent(targetEmail)}` : '';
      const leavePath = `/franchisee/leave-register?token=${tokenParam}`;
      const noLeavePath = `/franchisee/leave-register?token=${tokenParam}&action=no_leave`;
      const uniqueLeaveLink = `${baseUrl}/signin?redirect=${encodeURIComponent(leavePath)}${emailParam}`;
      const uniqueNoLeaveLink = `${baseUrl}/signin?redirect=${encodeURIComponent(noLeavePath)}${emailParam}`;

      const emailRes = await sendFranchiseeLeaveInviteEmail({
        recipientEmail: targetEmail,
        contactName: targetContactName,
        franchiseeName: targetFranName,
        uniqueLeaveLink,
        uniqueNoLeaveLink,
        franchiseeEmail: targetEmail,
      });

      if (!emailRes.success) {
        return NextResponse.json(
          {
            success: false,
            message: emailRes.error || 'Failed to dispatch leave register link email.',
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        message: `A personalized Leave Register link for ${targetFranName} has been sent to ${targetEmail}.`,
      });
    }

    const {
      userProfile,
      isSuperAdmin,
      isTokenAuth,
      tokenFranchiseeId,
      tokenFranchiseeName,
      error,
    } = await resolveAuthenticatedUser(req, body?.uid, body?.token);
    if (!userProfile) {
      return NextResponse.json(
        { success: false, message: error || 'Unauthorized' },
        { status: 401 }
      );
    }

    const isInternal = !isTokenAuth && isInternalStaffOrAdmin(userProfile, isSuperAdmin);
    const isFran = Boolean(isTokenAuth || isFranchiseeRole(userProfile));
    if (!isInternal && !isFran) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Cannot register franchisee leave.' },
        { status: 403 }
      );
    }

    // 2. Internal Staff / Admin: Generate or Email a Franchisee's Unique Leave Register Link
    if (body?.action === 'generate_or_send_link') {
      const targetFranId = String(body.franchiseeId || '').trim();
      if (!targetFranId) {
        return NextResponse.json(
          { success: false, message: 'Please select a franchisee territory.' },
          { status: 400 }
        );
      }

      const { activeCycle } = await getOrSeedActiveCycle();
      const periodKey = String(body.periodKey || activeCycle.id).trim();
      const periodName = String(body.periodName || activeCycle.name).trim();

      let franData: Record<string, any> | null = null;
      let franDocId = targetFranId;
      const directSnap = await db.collection('franchisees').doc(targetFranId).get();
      if (directSnap.exists) {
        franData = directSnap.data() || {};
        franDocId = directSnap.id;
      } else {
        const byInternal = await db
          .collection('franchisees')
          .where('internalId', '==', targetFranId)
          .limit(1)
          .get();
        if (!byInternal.empty) {
          franData = byInternal.docs[0].data() || {};
          franDocId = byInternal.docs[0].id;
        }
      }

      const effectiveFranId = String(franData?.internalId || franDocId || targetFranId).trim();
      const franchiseeName = String(
        franData?.name || body.franchiseeName || targetFranId
      ).trim();
      const recipientEmail = String(
        body.recipientEmail ||
          franData?.email ||
          franData?.contactEmail ||
          (franData?.mainContact && franData.mainContact.includes('@')
            ? franData.mainContact
            : '') ||
          userProfile.email ||
          `franchisee-${effectiveFranId}@portal.mailplus.com.au`
      ).trim();
      const contactName = String(
        franData?.mainContact || franchiseeName || 'Franchise Partner'
      ).trim();
      const uidForToken = String(
        franData?.currentOwnerUserId || franDocId || effectiveFranId || userProfile.uid
      );

      const token = generateFranchiseeProfileToken({
        uid: uidForToken,
        email: recipientEmail,
        franchiseeId: effectiveFranId,
      });
      const tokenParam = encodeURIComponent(token);
      const emailParam = recipientEmail ? `&email=${encodeURIComponent(recipientEmail)}` : '';
      const leavePath = `/franchisee/leave-register?token=${tokenParam}`;
      const noLeavePath = `/franchisee/leave-register?token=${tokenParam}&action=no_leave&period=${encodeURIComponent(periodKey)}`;
      const uniqueLeaveLink = `${baseUrl}/signin?redirect=${encodeURIComponent(leavePath)}${emailParam}`;
      const uniqueNoLeaveLink = `${baseUrl}/signin?redirect=${encodeURIComponent(noLeavePath)}${emailParam}`;

      let emailSent = false;
      if (body.sendEmail) {
        if (!recipientEmail || !recipientEmail.includes('@')) {
          return NextResponse.json(
            {
              success: false,
              link: uniqueLeaveLink,
              noLeaveLink: uniqueNoLeaveLink,
              message:
                'Generated unique link, but no valid email address was found for this franchisee.',
            },
            { status: 400 }
          );
        }
        const sendRes = await sendFranchiseeLeaveInviteEmail({
          recipientEmail,
          contactName,
          franchiseeName,
          uniqueLeaveLink,
          uniqueNoLeaveLink,
          periodKey,
          periodName,
          franchiseeEmail: recipientEmail,
        });
        emailSent = Boolean(sendRes.success);
      }

      return NextResponse.json({
        success: true,
        link: uniqueLeaveLink,
        noLeaveLink: uniqueNoLeaveLink,
        recipientEmail,
        franchiseeName,
        periodKey,
        periodName,
        emailSent,
        message: emailSent
          ? `Email with personalized Leave Register buttons (Yes & No) for ${periodName} sent to ${recipientEmail}.`
          : `Unique Leave Register links generated for ${franchiseeName} (${periodName}).`,
      });
    }

    // 3. Franchisee or Admin: Record that Franchisee is Not Going on Leave (Working as Normal)
    if (body?.action === 'record_no_leave') {
      const targetFranId = String(
        body.franchiseeId ||
          tokenFranchiseeId ||
          userProfile.activeFranchiseeId ||
          userProfile.franchiseeId ||
          userProfile.franchiseeInternalId ||
          (Array.isArray(userProfile.linkedFranchisees) && userProfile.linkedFranchisees[0]?.franchiseeId) ||
          ''
      ).trim();

      if (!targetFranId) {
        return NextResponse.json(
          { success: false, message: 'Franchisee territory could not be identified.' },
          { status: 400 }
        );
      }

      const { activeCycle } = await getOrSeedActiveCycle();
      const periodKey = String(body.periodKey || activeCycle.id).trim();
      const periodName = String(body.periodName || activeCycle.name).trim();
      const validUntil = body.validUntil || activeCycle.validUntil;

      let franData: Record<string, any> | null = null;
      let targetFranName = String(
        body.franchiseeName ||
          tokenFranchiseeName ||
          (Array.isArray(userProfile.linkedFranchisees) && userProfile.linkedFranchisees[0]?.franchiseeName) ||
          userProfile.franchisee ||
          ''
      ).trim();

      const fDoc = await db.collection('franchisees').doc(targetFranId).get();
      if (fDoc.exists) {
        franData = fDoc.data() || {};
        targetFranName = String(franData?.name || targetFranName || targetFranId);
      } else {
        const byInternal = await db
          .collection('franchisees')
          .where('internalId', '==', targetFranId)
          .limit(1)
          .get();
        if (!byInternal.empty) {
          franData = byInternal.docs[0].data() || {};
          targetFranName = String(franData?.name || targetFranName || targetFranId);
        }
      }

      if (
        !isInternal &&
        !canUserAccessFranchiseeLeave(userProfile, isSuperAdmin, targetFranId, targetFranName)
      ) {
        return NextResponse.json(
          { success: false, message: 'You do not have permission for this franchisee territory.' },
          { status: 403 }
        );
      }

      const nowIso = new Date().toISOString();
      const confirmedByName = String(
        userProfile.displayName ||
          userProfile.name ||
          `${(userProfile as any).firstName || ''} ${(userProfile as any).lastName || ''}`.trim() ||
          userProfile.email ||
          'Franchisee Partner'
      ).trim();
      const confirmedByEmail = String(userProfile.email || '').trim();
      const notes = String(body.notes || '').trim();
      const source = (body.source as any) || (isTokenAuth ? 'email_button' : 'portal_button');

      const recordDocId = `${targetFranId}_${periodKey}`;
      const recordPayload: FranchiseeNoLeaveRecord = {
        id: recordDocId,
        franchiseeId: targetFranId,
        franchiseeName: targetFranName || 'MailPlus Franchise',
        confirmedByUid: userProfile.uid,
        confirmedByName,
        confirmedByEmail,
        confirmedAt: nowIso,
        periodKey,
        periodName,
        validUntil,
        status: 'active',
        notes: notes || undefined,
        source,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await db
        .collection(NO_LEAVE_COLLECTION_NAME)
        .doc(recordDocId)
        .set(recordPayload, { merge: true });

      // Keep primary record in sync
      await db
        .collection(NO_LEAVE_COLLECTION_NAME)
        .doc(targetFranId)
        .set(recordPayload, { merge: true });

      // Notify Operations & Customer Service
      try {
        await sendFranchiseeNoLeaveNotificationEmail({
          franchiseeId: targetFranId,
          franchiseeName: targetFranName,
          confirmedByName,
          confirmedByEmail,
          confirmedAt: nowIso,
          periodName,
          validUntil,
          notes,
          baseUrl,
          franchiseeEmail: String(franData?.email || franData?.franchiseeEmail || userProfile.email || '').trim(),
        });
      } catch (emailErr) {
        console.error(
          '[API /franchisee-leave POST] Failed to send no-leave email notification:',
          emailErr
        );
      }

      return NextResponse.json({
        success: true,
        message: `Response confirmed: ${targetFranName} is not taking leave for ${periodName} and is operating as normal. Operations has been notified.`,
        record: recordPayload,
      });
    }

    // 4. Clear/Delete No-Leave Record
    if (body?.action === 'delete_no_leave') {
      const targetFranId = String(body.franchiseeId || '').trim();
      const targetPeriodKey = String(body.periodKey || '').trim();
      if (!targetFranId) {
        return NextResponse.json(
          { success: false, message: 'Franchisee ID is required.' },
          { status: 400 }
        );
      }

      if (!isInternal && !canUserAccessFranchiseeLeave(userProfile, isSuperAdmin, targetFranId)) {
        return NextResponse.json(
          { success: false, message: 'Forbidden' },
          { status: 403 }
        );
      }

      await db.collection(NO_LEAVE_COLLECTION_NAME).doc(targetFranId).delete();
      if (targetPeriodKey) {
        await db.collection(NO_LEAVE_COLLECTION_NAME).doc(`${targetFranId}_${targetPeriodKey}`).delete();
      }

      return NextResponse.json({
        success: true,
        message: 'No-leave record cleared successfully.',
      });
    }

    // 5. Admin: Reset and Archive Active Cycle Declarations
    if (body?.action === 'reset_cycle' || body?.action === 'archive_cycle') {
      if (!isInternal) {
        return NextResponse.json(
          { success: false, message: 'Only internal staff can reset a leave cycle.' },
          { status: 403 }
        );
      }
      const targetPeriodKey = String(body.periodKey || '').trim();
      const nowIso = new Date().toISOString();

      let query = db.collection(NO_LEAVE_COLLECTION_NAME);
      let snap;
      if (targetPeriodKey && targetPeriodKey !== 'ALL') {
        snap = await query.where('periodKey', '==', targetPeriodKey).get();
      } else {
        snap = await query.get();
      }

      let count = 0;
      const batch = db.batch();
      snap.docs.forEach((doc) => {
        const dData = doc.data();
        if (dData.status === 'active') {
          batch.update(doc.ref, {
            status: 'archived',
            updatedAt: nowIso,
          });
          count++;
        }
      });
      if (count > 0) {
        await batch.commit();
      }

      return NextResponse.json({
        success: true,
        message: `Successfully reset and archived ${count} "Working as Normal" declaration(s). Franchisees will start fresh for this upcoming period.`,
        archivedCount: count,
      });
    }

    // 6. Admin: Save or Update Leave Cycle
    if (body?.action === 'save_cycle') {
      if (!isInternal) {
        return NextResponse.json(
          { success: false, message: 'Only internal staff can manage leave cycles.' },
          { status: 403 }
        );
      }
      const cycleId = String(body.cycleId || body.id || `cycle_${Date.now()}`).trim();
      const name = String(body.name || '').trim();
      const startDate = String(body.startDate || '').trim();
      const endDate = String(body.endDate || '').trim();
      const validUntil = String(body.validUntil || (endDate ? `${endDate}T23:59:59Z` : '')).trim();
      const isActive = Boolean(body.isActive);
      const isAnnualHoliday = Boolean(body.isAnnualHoliday);
      const description = String(body.description || '').trim();

      if (!name) {
        return NextResponse.json(
          { success: false, message: 'Cycle name is required.' },
          { status: 400 }
        );
      }

      const nowIso = new Date().toISOString();
      if (isActive) {
        const allCyclesSnap = await db.collection(CYCLES_COLLECTION_NAME).get();
        const batch = db.batch();
        allCyclesSnap.docs.forEach((doc) => {
          if (doc.id !== cycleId && doc.data().isActive) {
            batch.update(doc.ref, { isActive: false, updatedAt: nowIso });
          }
        });
        await batch.commit();
      }

      const cycleDoc: FranchiseeLeaveCycle = {
        id: cycleId,
        name,
        startDate,
        endDate,
        validUntil,
        isActive,
        isAnnualHoliday,
        description,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await db
        .collection(CYCLES_COLLECTION_NAME)
        .doc(cycleId)
        .set(cycleDoc, { merge: true });

      return NextResponse.json({
        success: true,
        message: `Leave cycle "${name}" saved successfully.`,
        cycle: cycleDoc,
      });
    }

    const linked = Array.isArray(userProfile.linkedFranchisees)
      ? userProfile.linkedFranchisees
      : [];
    const defaultFranId = String(
      tokenFranchiseeId ||
        userProfile.activeFranchiseeId ||
        userProfile.franchiseeId ||
        userProfile.franchiseeInternalId ||
        linked[0]?.franchiseeId ||
        ''
    ).trim();
    const matchedLinked = linked.find((f) => String(f.franchiseeId) === defaultFranId) || linked[0];
    const defaultFranName = String(
      tokenFranchiseeName || matchedLinked?.franchiseeName || userProfile.franchisee || ''
    ).trim();

    const franchiseeId = String(body.franchiseeId || defaultFranId || '').trim();
    let franchiseeName = String(body.franchiseeName || defaultFranName || '').trim();

    // Look up franchisee name from Firestore if only ID is provided
    if (franchiseeId && !franchiseeName) {
      const fDoc = await db.collection('franchisees').doc(franchiseeId).get();
      if (fDoc.exists) {
        franchiseeName = String(fDoc.data()?.name || franchiseeId);
      }
    }

    if (!isInternal && !canUserAccessFranchiseeLeave(userProfile, isSuperAdmin, franchiseeId, franchiseeName)) {
      return NextResponse.json(
        { success: false, message: 'You do not have permission for this franchisee territory.' },
        { status: 403 }
      );
    }

    const startDate = String(body.startDate || '').trim();
    const endDate = String(body.endDate || '').trim();

    if (!startDate || !endDate) {
      return NextResponse.json(
        { success: false, message: 'Both Start Date and End Date are required.' },
        { status: 400 }
      );
    }

    if (endDate < startDate) {
      return NextResponse.json(
        { success: false, message: 'End Date cannot be earlier than Start Date.' },
        { status: 400 }
      );
    }

    const operatorsOnLeave: OperatorLeaveCoverage[] = normalizeOperatorsOnLeave(
      body.operatorsOnLeave,
      body.coveringOperators,
      franchiseeName,
      body.hasOperatorCovering,
      body.noCoveragePlan
    );

    if (operatorsOnLeave.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please select at least one operator taking leave.',
        },
        { status: 400 }
      );
    }

    for (const op of operatorsOnLeave) {
      if (op.hasReliefDriver) {
        const reliefName = op.reliefDriverName?.trim();
        const reliefPhone = op.reliefDriverPhone?.trim();
        const reliefEmail = op.reliefDriverEmail?.trim();

        if (!reliefName || !reliefPhone || !reliefEmail) {
          return NextResponse.json(
            {
              success: false,
              message: `Please provide Full Name, Contact Phone, and Email Address for ${op.operatorName}'s relief driver.`,
            },
            { status: 400 }
          );
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reliefEmail)) {
          return NextResponse.json(
            {
              success: false,
              message: `Please provide a valid Email Address for ${op.operatorName}'s relief driver.`,
            },
            { status: 400 }
          );
        }
      }
    }

    const hasOperatorCovering = operatorsOnLeave.some((op) => op.hasReliefDriver);
    const coveringOperators: CoveringOperatorDetail[] =
      Array.isArray(body.coveringOperators) && body.coveringOperators.length > 0
        ? body.coveringOperators
        : operatorsOnLeaveToCoveringDetails(operatorsOnLeave);

    const duration = calculateLeaveDuration(startDate, endDate);
    const nowIso = new Date().toISOString();
    const docRef = db.collection(COLLECTION_NAME).doc();

    const resolvedState = body.franchiseeState
      ? normalizeState(body.franchiseeState)
      : await resolveStateForFranchiseeIdOrName(franchiseeId, franchiseeName, userProfile);

    const holidayEval = evaluateLeavePublicHolidays(startDate, endDate, resolvedState);
    const isOnlyHolidays = holidayEval.isOnlyPublicHolidays;
    const isTakingAddl =
      body.isTakingAdditionalLeave !== undefined
        ? Boolean(body.isTakingAdditionalLeave)
        : false;
    const addlAnswer = body.publicHolidayWarningAnswer
      ? String(body.publicHolidayWarningAnswer).trim()
      : isOnlyHolidays
      ? isTakingAddl
        ? 'Yes'
        : body.additionalLeaveConfirmed
        ? 'No'
        : ''
      : '';

    const payload: Omit<FranchiseeLeaveEntry, 'id'> = {
      franchiseeId: franchiseeId || 'unlinked',
      franchiseeName: franchiseeName || 'My Franchise',
      submittedByUid: userProfile.uid,
      submittedByName:
        userProfile.name || userProfile.displayName || userProfile.email || 'Franchisee User',
      submittedByEmail: userProfile.email || '',
      startDate,
      endDate,
      totalCalendarDays: duration.calendarDays,
      totalBusinessDays: duration.businessDays,
      leaveType: String(body.leaveType || 'Annual / Holiday Leave').trim(),
      operatorsOnLeave,
      hasOperatorCovering,
      coveringOperators,
      noCoveragePlan: !hasOperatorCovering ? String(body.noCoveragePlan || '').trim() : '',
      customersInformed: Boolean(body.customersInformed),
      customerNotificationMethod: body.customersInformed
        ? String(body.customerNotificationMethod || '').trim()
        : '',
      plannedNotificationDate: !body.customersInformed
        ? String(body.plannedNotificationDate || '').trim()
        : '',
      needsHeadOfficeAssistance: Boolean(body.needsHeadOfficeAssistance),
      customerNotificationNotes: String(body.customerNotificationNotes || '').trim(),
      emergencyContactPhone: String(body.emergencyContactPhone || '').trim(),
      handoverNotes: String(body.handoverNotes || '').trim(),
      status: resolveLeaveEntryStatus(startDate, endDate),
      isOnlyPublicHolidays: isOnlyHolidays,
      hasPublicHolidays: holidayEval.hasPublicHolidays,
      franchiseeState: holidayEval.state,
      detectedPublicHolidays: holidayEval.publicHolidayNames,
      isTakingAdditionalLeave: isTakingAddl,
      additionalLeaveConfirmed: Boolean(body.additionalLeaveConfirmed),
      additionalLeaveNotes: String(body.additionalLeaveNotes || '').trim(),
      publicHolidayWarningAcknowledged: Boolean(body.publicHolidayWarningAcknowledged),
      publicHolidayWarningPrompt: isOnlyHolidays
        ? String(
            body.publicHolidayWarningPrompt ||
              'These dates are public holidays. Are you taking additional leave?'
          ).trim()
        : '',
      publicHolidayWarningAnswer: addlAnswer,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    // Duplicate / Overlapping Leave Check:
    // Inform user if an active leave is already submitted for these dates for the territory/operator
    const allowOverlap = Boolean(body.allowOverlap || body.confirmedDuplicateOverlap);
    if (!allowOverlap && franchiseeId) {
      try {
        const existingSnaps = await db
          .collection(COLLECTION_NAME)
          .where('franchiseeId', '==', franchiseeId)
          .get();

        const overlaps = existingSnaps.docs
          .map((d) => normalizeLeaveDoc(d.id, d.data()))
          .filter((d) => {
            if (d.status === 'Cancelled') return false;
            return d.startDate <= endDate && d.endDate >= startDate;
          });

        if (overlaps.length > 0) {
          const firstOverlap = overlaps[0];
          const existingOps = firstOverlap.operatorsOnLeave || [];
          const matchedOps = operatorsOnLeave.filter((newOp) => {
            if (newOp.isOwner && existingOps.some((e) => e.isOwner)) return true;
            if (
              newOp.operatorName &&
              existingOps.some(
                (e) =>
                  e.operatorName.trim().toLowerCase() ===
                  newOp.operatorName.trim().toLowerCase()
              )
            ) {
              return true;
            }
            return false;
          });

          const opNames = matchedOps.map((o) => o.operatorName);
          const conflictNames =
            opNames.length > 0
              ? opNames.join(', ')
              : existingOps.map((o) => o.operatorName).join(', ') || 'Franchise Territory';

          return NextResponse.json(
            {
              success: false,
              duplicateConflict: true,
              existingEntry: firstOverlap,
              conflictingOperators: opNames,
              message: `A leave registration is already on record for ${conflictNames} from ${firstOverlap.startDate} to ${firstOverlap.endDate}.`,
            },
            { status: 409 }
          );
        }
      } catch (overlapErr) {
        console.warn('[API /franchisee-leave POST] Overlap check error:', overlapErr);
      }
    }

    await docRef.set(payload);

    // Auto-override: If franchisee had an active "No Leave" status, supersede it with this newly registered leave
    try {
      const activeNoLeaveSnaps = await db
        .collection(NO_LEAVE_COLLECTION_NAME)
        .where('franchiseeId', '==', franchiseeId)
        .get();
      for (const d of activeNoLeaveSnaps.docs) {
        const dData = d.data();
        if (dData.status === 'active') {
          await d.ref.update({
            status: 'superseded',
            supersededByEntryId: docRef.id,
            updatedAt: nowIso,
          });
        }
      }
    } catch (overrideErr) {
      console.error('[API /franchisee-leave] Failed to supersede no-leave record:', overrideErr);
    }

    const createdEntry = normalizeLeaveDoc(docRef.id, payload);
    const origin =
      req.headers.get('origin') ||
      req.headers.get('referer') ||
      'https://prospect.mailplus.com.au';

    let emailDispatched = false;
    try {
      const emailRes = await sendFranchiseeLeaveNotificationEmail({
        entry: createdEntry,
        eventType: 'created',
        baseUrl: origin,
      });
      emailDispatched = Boolean(emailRes.success);
    } catch (emailErr) {
      console.error('[API /franchisee-leave POST] Email notification error:', emailErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Leave registration saved successfully.',
      emailDispatched,
      entry: createdEntry,
    });
  } catch (err: any) {
    console.error('[API /franchisee-leave POST] Error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to save leave entry.' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const { userProfile, isSuperAdmin, isTokenAuth, error } = await resolveAuthenticatedUser(
      req,
      body?.uid,
      body?.token
    );
    if (!userProfile) {
      return NextResponse.json(
        { success: false, message: error || 'Unauthorized' },
        { status: 401 }
      );
    }

    const entryId = String(body.id || '').trim();
    if (!entryId) {
      return NextResponse.json(
        { success: false, message: 'Missing leave entry ID.' },
        { status: 400 }
      );
    }

    const docRef = db.collection(COLLECTION_NAME).doc(entryId);
    const existingSnap = await docRef.get();
    if (!existingSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Leave entry not found.' },
        { status: 404 }
      );
    }

    const existingData = existingSnap.data() || {};
    const isInternal = !isTokenAuth && isInternalStaffOrAdmin(userProfile, isSuperAdmin);

    if (
      !isInternal &&
      existingData.submittedByUid !== userProfile.uid &&
      !canUserAccessFranchiseeLeave(
        userProfile,
        isSuperAdmin,
        existingData.franchiseeId,
        existingData.franchiseeName
      )
    ) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: You cannot modify this leave entry.' },
        { status: 403 }
      );
    }

    // Handle quick status change (e.g. Cancel or Restore)
    if (body.action === 'cancel') {
      const updatedAt = new Date().toISOString();
      await docRef.update({
        status: 'Cancelled',
        updatedAt,
      });
      const updated = normalizeLeaveDoc(entryId, {
        ...existingData,
        status: 'Cancelled',
        updatedAt,
      });

      const origin =
        req.headers.get('origin') ||
        req.headers.get('referer') ||
        'https://prospect.mailplus.com.au';
      try {
        await sendFranchiseeLeaveNotificationEmail({
          entry: updated,
          eventType: 'cancelled',
          baseUrl: origin,
        });
      } catch (emailErr) {
        console.error('[API /franchisee-leave cancel] Email notification error:', emailErr);
      }

      return NextResponse.json({
        success: true,
        message: 'Leave entry cancelled.',
        entry: updated,
      });
    }

    const startDate = String(body.startDate ?? existingData.startDate ?? '').trim();
    const endDate = String(body.endDate ?? existingData.endDate ?? '').trim();

    if (!startDate || !endDate || endDate < startDate) {
      return NextResponse.json(
        { success: false, message: 'Please provide a valid Start Date and End Date.' },
        { status: 400 }
      );
    }

    let operatorsOnLeave = existingData.operatorsOnLeave;
    let coveringOperators: CoveringOperatorDetail[] = existingData.coveringOperators || [];
    let hasOperatorCovering = Boolean(existingData.hasOperatorCovering);

    if (body.operatorsOnLeave) {
      operatorsOnLeave = normalizeOperatorsOnLeave(
        body.operatorsOnLeave,
        body.coveringOperators,
        body.franchiseeName || existingData.franchiseeName,
        body.hasOperatorCovering,
        body.noCoveragePlan
      );

      for (const op of operatorsOnLeave) {
        if (op.hasReliefDriver) {
          const reliefName = op.reliefDriverName?.trim();
          const reliefPhone = op.reliefDriverPhone?.trim();
          const reliefEmail = op.reliefDriverEmail?.trim();

          if (!reliefName || !reliefPhone || !reliefEmail) {
            return NextResponse.json(
              {
                success: false,
                message: `Please provide Full Name, Contact Phone, and Email Address for ${op.operatorName}'s relief driver.`,
              },
              { status: 400 }
            );
          }

          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reliefEmail)) {
            return NextResponse.json(
              {
                success: false,
                message: `Please provide a valid Email Address for ${op.operatorName}'s relief driver.`,
              },
              { status: 400 }
            );
          }
        }
      }

      hasOperatorCovering = operatorsOnLeave.some((op: any) => op.hasReliefDriver);
      coveringOperators =
        Array.isArray(body.coveringOperators) && body.coveringOperators.length > 0
          ? body.coveringOperators
          : operatorsOnLeaveToCoveringDetails(operatorsOnLeave);
    } else if (body.coveringOperators) {
      coveringOperators = body.coveringOperators;
      hasOperatorCovering = Boolean(body.hasOperatorCovering);
    }

    const duration = calculateLeaveDuration(startDate, endDate);
    const updatedAt = new Date().toISOString();
    const nextStatus =
      body.status === 'Cancelled'
        ? 'Cancelled'
        : resolveLeaveEntryStatus(startDate, endDate);

    const resolvedState = body.franchiseeState
      ? normalizeState(body.franchiseeState)
      : await resolveStateForFranchiseeIdOrName(
          body.franchiseeId || existingData.franchiseeId,
          body.franchiseeName || existingData.franchiseeName,
          userProfile
        );

    const holidayEval = evaluateLeavePublicHolidays(startDate, endDate, resolvedState);
    const isOnlyHolidays = holidayEval.isOnlyPublicHolidays;
    const isTakingAddl =
      body.isTakingAdditionalLeave !== undefined
        ? Boolean(body.isTakingAdditionalLeave)
        : existingData.isTakingAdditionalLeave !== undefined
        ? Boolean(existingData.isTakingAdditionalLeave)
        : false;
    const addlAnswer = body.publicHolidayWarningAnswer
      ? String(body.publicHolidayWarningAnswer).trim()
      : isOnlyHolidays
      ? isTakingAddl
        ? 'Yes'
        : body.additionalLeaveConfirmed ?? existingData.additionalLeaveConfirmed
        ? 'No'
        : ''
      : '';

    const updatePayload: Record<string, any> = {
      startDate,
      endDate,
      totalCalendarDays: duration.calendarDays,
      totalBusinessDays: duration.businessDays,
      leaveType: String(body.leaveType ?? existingData.leaveType ?? 'Annual / Holiday Leave').trim(),
      operatorsOnLeave: operatorsOnLeave || [],
      hasOperatorCovering,
      coveringOperators,
      noCoveragePlan: !hasOperatorCovering
        ? String(body.noCoveragePlan ?? existingData.noCoveragePlan ?? '').trim()
        : '',
      customersInformed:
        body.customersInformed !== undefined
          ? Boolean(body.customersInformed)
          : Boolean(existingData.customersInformed),
      customerNotificationMethod: body.customersInformed
        ? String(
            body.customerNotificationMethod ??
              existingData.customerNotificationMethod ??
              ''
          ).trim()
        : '',
      plannedNotificationDate: !body.customersInformed
        ? String(
            body.plannedNotificationDate ?? existingData.plannedNotificationDate ?? ''
          ).trim()
        : '',
      needsHeadOfficeAssistance:
        body.needsHeadOfficeAssistance !== undefined
          ? Boolean(body.needsHeadOfficeAssistance)
          : Boolean(existingData.needsHeadOfficeAssistance),
      customerNotificationNotes: String(
        body.customerNotificationNotes ?? existingData.customerNotificationNotes ?? ''
      ).trim(),
      emergencyContactPhone: String(
        body.emergencyContactPhone ?? existingData.emergencyContactPhone ?? ''
      ).trim(),
      handoverNotes: String(body.handoverNotes ?? existingData.handoverNotes ?? '').trim(),
      status: nextStatus,
      isOnlyPublicHolidays: isOnlyHolidays,
      hasPublicHolidays: holidayEval.hasPublicHolidays,
      franchiseeState: holidayEval.state,
      detectedPublicHolidays: holidayEval.publicHolidayNames,
      isTakingAdditionalLeave: isTakingAddl,
      additionalLeaveConfirmed:
        body.additionalLeaveConfirmed !== undefined
          ? Boolean(body.additionalLeaveConfirmed)
          : Boolean(existingData.additionalLeaveConfirmed),
      additionalLeaveNotes: String(
        body.additionalLeaveNotes ?? existingData.additionalLeaveNotes ?? ''
      ).trim(),
      publicHolidayWarningAcknowledged:
        body.publicHolidayWarningAcknowledged !== undefined
          ? Boolean(body.publicHolidayWarningAcknowledged)
          : Boolean(existingData.publicHolidayWarningAcknowledged),
      publicHolidayWarningPrompt: isOnlyHolidays
        ? String(
            body.publicHolidayWarningPrompt ??
              existingData.publicHolidayWarningPrompt ??
              'These dates are public holidays. Are you taking additional leave?'
          ).trim()
        : '',
      publicHolidayWarningAnswer: addlAnswer,
      updatedAt,
    };

    if (body.franchiseeId) updatePayload.franchiseeId = String(body.franchiseeId).trim();
    if (body.franchiseeName) updatePayload.franchiseeName = String(body.franchiseeName).trim();

    await docRef.update(updatePayload);

    const merged = normalizeLeaveDoc(entryId, {
      ...existingData,
      ...updatePayload,
    });

    const origin =
      req.headers.get('origin') ||
      req.headers.get('referer') ||
      'https://prospect.mailplus.com.au';
    let emailDispatched = false;
    try {
      const emailRes = await sendFranchiseeLeaveNotificationEmail({
        entry: merged,
        eventType: 'updated',
        baseUrl: origin,
      });
      emailDispatched = Boolean(emailRes.success);
    } catch (emailErr) {
      console.error('[API /franchisee-leave PUT] Email notification error:', emailErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Leave registration updated successfully.',
      emailDispatched,
      entry: merged,
    });
  } catch (err: any) {
    console.error('[API /franchisee-leave PUT] Error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to update leave entry.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const entryId = (searchParams.get('id') || '').trim();
    const { userProfile, isSuperAdmin, error } = await resolveAuthenticatedUser(req);

    if (!userProfile) {
      return NextResponse.json(
        { success: false, message: error || 'Unauthorized' },
        { status: 401 }
      );
    }

    if (!entryId) {
      return NextResponse.json(
        { success: false, message: 'Missing leave entry ID.' },
        { status: 400 }
      );
    }

    const docRef = db.collection(COLLECTION_NAME).doc(entryId);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { success: false, message: 'Leave entry not found.' },
        { status: 404 }
      );
    }

    const data = snap.data() || {};
    const isInternal = isInternalStaffOrAdmin(userProfile, isSuperAdmin);
    if (!isInternal) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Only administrators and operations staff can delete leave registrations.' },
        { status: 403 }
      );
    }

    await docRef.delete();

    return NextResponse.json({
      success: true,
      message: 'Leave entry deleted.',
    });
  } catch (err: any) {
    console.error('[API /franchisee-leave DELETE] Error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to delete leave entry.' },
      { status: 500 }
    );
  }
}
