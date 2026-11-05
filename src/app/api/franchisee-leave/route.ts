import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { Lead, Operator, UserProfile } from '@/lib/types';
import { canFranchiseeAccessLead, isFranchiseeRole } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  calculateLeaveDuration,
  CoveringOperatorDetail,
  FranchiseeLeaveEntry,
  resolveLeaveEntryStatus,
} from '@/lib/franchisee-leave-types';
import {
  sendFranchiseeLeaveInviteEmail,
  sendFranchiseeLeaveNotificationEmail,
} from '@/lib/franchisee-leave-email';
import {
  generateFranchiseeProfileToken,
  verifyFranchiseeProfileToken,
} from '@/lib/franchisee-token';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const COLLECTION_NAME = 'franchisee_leave_register';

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
          .where('email', '==', tokenPayload.email.trim())
          .limit(1)
          .get();
        if (!emailSnap.empty) {
          userData = emailSnap.docs[0].data() || {};
          resolvedUid = emailSnap.docs[0].id;
        }
      }

      // Resolve franchisee record from franchisees collection
      let franDocId = String(
        tokenPayload.franchiseeId ||
          userData?.activeFranchiseeId ||
          userData?.franchiseeId ||
          userData?.franchiseeInternalId ||
          ''
      ).trim();
      let franData: Record<string, any> | null = null;

      if (franDocId) {
        const fSnap = await db.collection('franchisees').doc(franDocId).get();
        if (fSnap.exists) {
          franData = fSnap.data() || {};
          franDocId = fSnap.id;
        } else {
          const internalSnap = await db
            .collection('franchisees')
            .where('internalId', '==', franDocId)
            .limit(1)
            .get();
          if (!internalSnap.empty) {
            franData = internalSnap.docs[0].data() || {};
            franDocId = internalSnap.docs[0].id;
          }
        }
      }

      // If tokenPayload.uid was actually a franchisees doc ID (from campaign send)
      if (!franData && tokenPayload.uid) {
        const fByUidSnap = await db.collection('franchisees').doc(tokenPayload.uid).get();
        if (fByUidSnap.exists) {
          franData = fByUidSnap.data() || {};
          franDocId = fByUidSnap.id;
        }
      }

      const resolvedFranName = String(
        franData?.name ||
          userData?.franchisee ||
          (Array.isArray(userData?.linkedFranchisees) &&
            userData?.linkedFranchisees[0]?.franchiseeName) ||
          'MailPlus Franchise'
      ).trim();

      const effectiveFranId = String(
        franData?.internalId || franDocId || tokenPayload.franchiseeId || resolvedUid
      ).trim();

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

      const contactName = String(
        userData?.displayName ||
          `${userData?.firstName || ''} ${userData?.lastName || ''}`.trim() ||
          userData?.name ||
          franData?.mainContact ||
          resolvedFranName ||
          tokenPayload.email
      ).trim();

      const contactMobile = String(
        userData?.mobileNumber || userData?.phoneNumber || franData?.mobile || ''
      ).trim();

      const synthesizedProfile: UserProfile = {
        ...(userData || {}),
        uid: resolvedUid,
        email: String(userData?.email || tokenPayload.email || franData?.email || '').trim(),
        name: contactName,
        displayName: contactName,
        mobileNumber: contactMobile,
        role: userData?.role || 'Franchisee',
        activeRole: userData?.activeRole || 'Franchisee',
        franchisee: resolvedFranName,
        franchiseeId: effectiveFranId,
        activeFranchiseeId: effectiveFranId,
        linkedFranchisees: existingLinked,
      } as UserProfile;

      const isSuperAdmin = Boolean(
        SUPER_ADMIN_UIDS.includes(resolvedUid) ||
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

  return { userProfile, isSuperAdmin, isTokenAuth: false };
}

function isInternalStaffOrAdmin(userProfile: UserProfile, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true;
  const roleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  if (roleLower === 'franchisee') {
    return false;
  }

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
  targetFranchiseeName?: string
): boolean {
  if (isInternalStaffOrAdmin(userProfile, isSuperAdmin)) {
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
  const operatorsMap = new Map<string, Operator>();
  const candidateIds = new Set<string>();
  if (franchiseeId && franchiseeId !== 'ALL') {
    candidateIds.add(String(franchiseeId).trim());
  }

  if (franchiseeName && franchiseeName !== 'ALL') {
    const fSnap = await db
      .collection('franchisees')
      .where('name', '==', franchiseeName)
      .limit(3)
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
    mainSnap.docs.forEach((docSnap) => {
      operatorsMap.set(docSnap.id, {
        internalId: docSnap.id,
        ...(docSnap.data() as any),
      } as Operator);
    });
    linkedSnap.docs.forEach((docSnap) => {
      operatorsMap.set(docSnap.id, {
        internalId: docSnap.id,
        ...(docSnap.data() as any),
      } as Operator);
    });
  }

  return Array.from(operatorsMap.values()).sort((a, b) => {
    const nameA = `${a.givenNames || ''} ${a.surname || ''}`.trim();
    const nameB = `${b.givenNames || ''} ${b.surname || ''}`.trim();
    return nameA.localeCompare(nameB);
  });
}

function normalizeLeaveDoc(id: string, raw: Record<string, any>): FranchiseeLeaveEntry {
  const startDate = String(raw.startDate || '').trim();
  const endDate = String(raw.endDate || '').trim();
  const duration = calculateLeaveDuration(startDate, endDate);
  const coveringOperators: CoveringOperatorDetail[] = Array.isArray(raw.coveringOperators)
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
    : [];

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
    hasOperatorCovering: Boolean(raw.hasOperatorCovering),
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

    const effectiveFranId = requestedFranchiseeId || (isInternal ? 'ALL' : defaultFranId);
    const effectiveFranName = requestedFranchiseeName || (isInternal ? '' : defaultFranName);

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
        if (matchesId || matchesName) return true;
        // If user only has one franchisee, still show their own entries
        if (linked.length <= 1) return true;
        return false;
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

    return NextResponse.json({
      success: true,
      entries: visibleEntries,
      operators,
      resolvedFranchisee: {
        franchiseeId: targetOpFranId,
        franchiseeName: targetOpFranName,
        contactName: userProfile.displayName || userProfile.name || '',
        email: userProfile.email || '',
        mobile: (userProfile as any).mobileNumber || (userProfile as any).phoneNumber || '',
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
      const uniqueLeaveLink = `${baseUrl}/franchisee/leave-register?token=${encodeURIComponent(token)}`;

      const emailRes = await sendFranchiseeLeaveInviteEmail({
        recipientEmail: targetEmail,
        contactName: targetContactName,
        franchiseeName: targetFranName,
        uniqueLeaveLink,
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

      const franchiseeName = String(
        franData?.name || body.franchiseeName || targetFranId
      ).trim();
      const recipientEmail = String(
        body.recipientEmail || franData?.email || userProfile.email || ''
      ).trim();
      const contactName = String(
        franData?.mainContact || franchiseeName || 'Franchise Partner'
      ).trim();
      const uidForToken = String(franData?.currentOwnerUserId || franDocId || userProfile.uid);
      const effectiveFranId = String(franData?.internalId || franDocId);

      const token = generateFranchiseeProfileToken({
        uid: uidForToken,
        email: recipientEmail,
        franchiseeId: effectiveFranId,
      });
      const uniqueLeaveLink = `${baseUrl}/franchisee/leave-register?token=${encodeURIComponent(token)}`;

      let emailSent = false;
      if (body.sendEmail) {
        if (!recipientEmail || !recipientEmail.includes('@')) {
          return NextResponse.json(
            {
              success: false,
              link: uniqueLeaveLink,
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
        });
        emailSent = Boolean(sendRes.success);
      }

      return NextResponse.json({
        success: true,
        link: uniqueLeaveLink,
        recipientEmail,
        franchiseeName,
        emailSent,
        message: emailSent
          ? `Email with personalized Leave Register button sent to ${recipientEmail}.`
          : `Unique Leave Register link generated for ${franchiseeName}.`,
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

    const hasOperatorCovering = Boolean(body.hasOperatorCovering);
    const rawOperators = Array.isArray(body.coveringOperators) ? body.coveringOperators : [];
    const coveringOperators: CoveringOperatorDetail[] = hasOperatorCovering
      ? rawOperators
          .map((op: any, idx: number) => ({
            id: String(op.id || `cov_${Date.now()}_${idx}`),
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
          .filter((op: CoveringOperatorDetail) => op.name.length > 0 || op.phone.length > 0)
      : [];

    if (hasOperatorCovering && coveringOperators.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Please provide the covering operator/driver details (Name and Contact Number).',
        },
        { status: 400 }
      );
    }

    if (
      hasOperatorCovering &&
      coveringOperators.some((op) => !op.name.trim() || !op.phone.trim())
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Every covering operator/driver must include both a Full Name and a Contact Phone Number.',
        },
        { status: 400 }
      );
    }

    const duration = calculateLeaveDuration(startDate, endDate);
    const nowIso = new Date().toISOString();
    const docRef = db.collection(COLLECTION_NAME).doc();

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
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await docRef.set(payload);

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

    const hasOperatorCovering =
      body.hasOperatorCovering !== undefined
        ? Boolean(body.hasOperatorCovering)
        : Boolean(existingData.hasOperatorCovering);

    const rawOperators = Array.isArray(body.coveringOperators)
      ? body.coveringOperators
      : existingData.coveringOperators || [];

    const coveringOperators: CoveringOperatorDetail[] = hasOperatorCovering
      ? rawOperators
          .map((op: any, idx: number) => ({
            id: String(op.id || `cov_${Date.now()}_${idx}`),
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
          .filter((op: CoveringOperatorDetail) => op.name.length > 0 || op.phone.length > 0)
      : [];

    if (hasOperatorCovering && coveringOperators.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Please provide the covering operator/driver details (Name and Contact Number).',
        },
        { status: 400 }
      );
    }

    if (
      hasOperatorCovering &&
      coveringOperators.some((op) => !op.name.trim() || !op.phone.trim())
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Every covering operator/driver must include both a Full Name and a Contact Phone Number.',
        },
        { status: 400 }
      );
    }

    const duration = calculateLeaveDuration(startDate, endDate);
    const updatedAt = new Date().toISOString();
    const nextStatus =
      body.status === 'Cancelled'
        ? 'Cancelled'
        : resolveLeaveEntryStatus(startDate, endDate);

    const updatePayload: Record<string, any> = {
      startDate,
      endDate,
      totalCalendarDays: duration.calendarDays,
      totalBusinessDays: duration.businessDays,
      leaveType: String(body.leaveType ?? existingData.leaveType ?? 'Annual / Holiday Leave').trim(),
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
    if (
      !isInternal &&
      data.submittedByUid !== userProfile.uid &&
      !canUserAccessFranchiseeLeave(userProfile, isSuperAdmin, data.franchiseeId, data.franchiseeName)
    ) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: You cannot delete this leave entry.' },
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
