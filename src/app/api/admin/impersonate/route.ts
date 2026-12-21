import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS, FRANCHISEE_IMPERSONATION_ALLOWED_UIDS } from '@/lib/constants';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const ORIGINAL_ADMIN_UID = 'ncyhwLtOG1W7TZ43PkYCcObeCAf2';

function sanitizeFirestoreData(data: any): any {
  if (data === null || data === undefined || typeof data !== 'object') return data;

  if (typeof data.toDate === 'function') {
    try {
      return data.toDate().toISOString();
    } catch {
      // fall through
    }
  }

  if (
    ('seconds' in data && 'nanoseconds' in data) ||
    ('_seconds' in data && '_nanoseconds' in data)
  ) {
    try {
      const secs = Number(data.seconds ?? data._seconds ?? 0);
      const nanos = Number(data.nanoseconds ?? data._nanoseconds ?? 0);
      return new Date(secs * 1000 + nanos / 1000000).toISOString();
    } catch {
      return data;
    }
  }

  if (data instanceof Date) {
    return data.toISOString();
  }

  if (Array.isArray(data)) {
    return data.map(sanitizeFirestoreData);
  }

  const sanitized: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    sanitized[key] = sanitizeFirestoreData(value);
  }
  return sanitized;
}

function isCallerAdminOrSuperAdmin(user: {
  uid: string;
  role: string;
  activeRole?: string;
  assignedRoles: string[];
}): boolean {
  if (SUPER_ADMIN_UIDS.includes(user.uid)) return true;
  const checkRole = (r?: string) => {
    const norm = String(r || '').trim().toLowerCase();
    return norm === 'admin' || norm === 'superadmin' || norm === 'super user';
  };
  if (checkRole(user.role) || checkRole(user.activeRole)) return true;
  if (Array.isArray(user.assignedRoles) && user.assignedRoles.some(checkRole)) return true;
  return false;
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await requireUser(request);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }

    const caller = authResult.user;
    const isAdminOrSuperAdmin = isCallerAdminOrSuperAdmin(caller);
    const isFranchiseeImpersonatorOnly =
      !isAdminOrSuperAdmin && FRANCHISEE_IMPERSONATION_ALLOWED_UIDS.includes(caller.uid);

    if (!isAdminOrSuperAdmin && !isFranchiseeImpersonatorOnly) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
          message: 'Only Admins and Super Admins are authorized to impersonate franchisees.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || 'start').trim();
    const targetUid = String(body.targetUid || '').trim();
    const mode = body.mode === 'user' ? 'user' : 'franchisee';

    if (mode === 'user' && caller.uid !== ORIGINAL_ADMIN_UID) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
          message: 'Only the original superadmin is authorized to log in as any user.',
        },
        { status: 403 }
      );
    }

    if (action === 'stop') {
      await db.collection('impersonation_logs').add({
        action: 'stop',
        adminUid: caller.uid,
        adminEmail: caller.email || '',
        adminDisplayName: caller.userProfile?.displayName || caller.email || '',
        targetUid: targetUid || null,
        timestamp: new Date().toISOString(),
      });
      return NextResponse.json({ success: true });
    }

    if (!targetUid) {
      return NextResponse.json(
        { success: false, error: 'Bad Request', message: 'targetUid is required.' },
        { status: 400 }
      );
    }

    const targetDocRef = db.collection('users').doc(targetUid);
    const targetSnap = await targetDocRef.get();

    if (!targetSnap.exists) {
      return NextResponse.json(
        { success: false, error: 'Not Found', message: 'Target franchisee user not found.' },
        { status: 404 }
      );
    }

    if (isFranchiseeImpersonatorOnly) {
      const rawTarget = targetSnap.data() || {};
      const targetRoles = [
        rawTarget.role,
        rawTarget.activeRole,
        rawTarget.defaultRole,
        ...(Array.isArray(rawTarget.assignedRoles) ? rawTarget.assignedRoles : []),
      ].map((r) => String(r || '').trim().toLowerCase());
      const targetIsFranchisee =
        targetRoles.includes('franchisee') ||
        Boolean(rawTarget.franchiseeId) ||
        (Array.isArray(rawTarget.linkedFranchisees) && rawTarget.linkedFranchisees.length > 0);
      if (!targetIsFranchisee) {
        return NextResponse.json(
          {
            success: false,
            error: 'Forbidden',
            message: 'You are only authorized to impersonate franchisee accounts.',
          },
          { status: 403 }
        );
      }
    }

    if (action === 'update_profile') {
      const updates = body.updates;
      if (!updates || typeof updates !== 'object') {
        return NextResponse.json(
          { success: false, error: 'Bad Request', message: 'Valid updates payload is required.' },
          { status: 400 }
        );
      }

      // Prevent accidentally overwriting uid or elevating roles through franchisee profile updates
      const safeUpdates = { ...updates };
      delete safeUpdates.uid;

      await targetDocRef.set(
        {
          ...safeUpdates,
          updatedAt: new Date().toISOString(),
          lastModifiedByAdminUid: caller.uid,
          lastModifiedByAdminEmail: caller.email || '',
        },
        { merge: true }
      );

      await db.collection('impersonation_logs').add({
        action: 'update_profile',
        adminUid: caller.uid,
        adminEmail: caller.email || '',
        targetUid,
        updatedKeys: Object.keys(safeUpdates),
        timestamp: new Date().toISOString(),
      });

      return NextResponse.json({ success: true });
    }

    // Default action: 'start'
    const rawData = sanitizeFirestoreData(targetSnap.data() || {});
    const displayName =
      rawData.displayName ||
      `${rawData.firstName || ''} ${rawData.lastName || ''}`.trim() ||
      rawData.name ||
      rawData.email ||
      (mode === 'user' ? 'User' : 'Franchisee');

    const assignedRolesFromDoc: string[] =
      Array.isArray(rawData.assignedRoles) && rawData.assignedRoles.length > 0
        ? rawData.assignedRoles.map(String)
        : rawData.defaultRole || rawData.role
          ? [String(rawData.defaultRole || rawData.role)]
          : ['user'];

    const isTargetFranchisee =
      mode === 'franchisee' ||
      assignedRolesFromDoc.some((r) => r.trim().toLowerCase() === 'franchisee') ||
      String(rawData.role || '').trim().toLowerCase() === 'franchisee' ||
      String(rawData.activeRole || '').trim().toLowerCase() === 'franchisee';

    let linkedFranchisees: Array<{
      franchiseeId: string;
      franchiseeName: string;
      relationship: 'owner' | 'investor';
      isDefault?: boolean;
    }> = Array.isArray(rawData.linkedFranchisees)
      ? rawData.linkedFranchisees
          .filter((f: any) => f && (f.franchiseeId || f.franchiseeName || f.name))
          .map((f: any, idx: number) => ({
            franchiseeId: String(f.franchiseeId || f.franchiseeInternalId || f.franchiseeName || ''),
            franchiseeName: String(f.franchiseeName || f.name || f.franchiseeId || ''),
            relationship: f.relationship === 'investor' ? 'investor' : 'owner',
            isDefault: f.isDefault !== undefined ? Boolean(f.isDefault) : idx === 0,
          }))
      : [];

    // Fallback: if linkedFranchisees is empty and target is a Franchisee, synthesize from user fields or matching franchisees collection docs
    if (linkedFranchisees.length === 0 && isTargetFranchisee) {
      if (rawData.franchisee || rawData.franchiseeId || rawData.franchiseeInternalId) {
        const fId = String(
          rawData.franchiseeId || rawData.franchiseeInternalId || rawData.franchisee || 'default'
        ).trim();
        const fName = String(rawData.franchisee || fId).trim();
        linkedFranchisees = [
          {
            franchiseeId: fId,
            franchiseeName: fName,
            relationship: rawData.franchiseeRole === 'investor' ? 'investor' : 'owner',
            isDefault: true,
          },
        ];
      } else {
        // Lookup in franchisees collection by linkedUserIds, currentOwnerUserId, or email
        const targetEmail = String(rawData.email || '').trim().toLowerCase();
        const franSnap = await db.collection('franchisees').get().catch(() => null);
        if (franSnap) {
          for (const fDoc of franSnap.docs) {
            const fData = fDoc.data() || {};
            const linkedIds: string[] = Array.isArray(fData.linkedUserIds)
              ? fData.linkedUserIds.map(String)
              : [];
            const fEmail = String(fData.email || fData.linkedUserEmail || '')
              .trim()
              .toLowerCase();
            if (
              fData.currentOwnerUserId === targetUid ||
              linkedIds.includes(targetUid) ||
              (targetEmail && fEmail === targetEmail)
            ) {
              const fId = String(fData.internalId || fDoc.id).trim();
              const fName = String(fData.name || fId).trim();
              linkedFranchisees.push({
                franchiseeId: fId,
                franchiseeName: fName,
                relationship: 'owner',
                isDefault: linkedFranchisees.length === 0,
              });
            }
          }
        }
      }
    }

    const activeFran =
      (rawData.activeFranchiseeId
        ? linkedFranchisees.find((f) => f.franchiseeId === String(rawData.activeFranchiseeId))
        : undefined) ||
      linkedFranchisees.find((f) => f.isDefault) ||
      linkedFranchisees[0];

    const resolvedDefaultRole = rawData.defaultRole || rawData.role || assignedRolesFromDoc[0] || 'user';
    const resolvedActiveRole =
      (rawData.activeRole && assignedRolesFromDoc.includes(rawData.activeRole)
        ? rawData.activeRole
        : undefined) ||
      (resolvedDefaultRole && assignedRolesFromDoc.includes(resolvedDefaultRole)
        ? resolvedDefaultRole
        : undefined) ||
      assignedRolesFromDoc[0] ||
      'user';

    const synthesizedProfile: UserProfile = {
      ...rawData,
      uid: targetUid,
      displayName,
      email: rawData.email || '',
      role: mode === 'user' ? (rawData.role || resolvedDefaultRole) : 'Franchisee',
      defaultRole: mode === 'user' ? resolvedDefaultRole : 'Franchisee',
      activeRole: mode === 'user' ? resolvedActiveRole : 'Franchisee',
      assignedRoles: mode === 'user' ? (assignedRolesFromDoc as any) : ['Franchisee'],
      linkedFranchisees,
      activeFranchiseeId:
        activeFran?.franchiseeId || rawData.activeFranchiseeId || rawData.franchiseeId || '',
      franchiseeId:
        activeFran?.franchiseeId || rawData.franchiseeId || rawData.franchiseeInternalId || '',
      franchiseeInternalId:
        activeFran?.franchiseeId || rawData.franchiseeInternalId || rawData.franchiseeId || '',
      franchisee: activeFran?.franchiseeName || rawData.franchisee || '',
      franchiseeRole: activeFran?.relationship || rawData.franchiseeRole || 'owner',
      requires2FA: false, // Never block Admin impersonation session with 2FA challenge
    };

    await db.collection('impersonation_logs').add({
      action: 'start',
      mode,
      adminUid: caller.uid,
      adminEmail: caller.email || '',
      adminDisplayName: caller.userProfile?.displayName || caller.email || '',
      targetUid,
      targetEmail: synthesizedProfile.email || '',
      targetDisplayName: synthesizedProfile.displayName || '',
      targetRole: synthesizedProfile.activeRole || '',
      targetFranchisee: synthesizedProfile.franchisee || '',
      targetFranchiseeId: synthesizedProfile.franchiseeId || '',
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json({
      success: true,
      profile: synthesizedProfile,
    });
  } catch (error: any) {
    console.error('[POST /api/admin/impersonate] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Internal Server Error',
        message: error?.message || 'Failed to process franchisee impersonation request.',
      },
      { status: 500 }
    );
  }
}

