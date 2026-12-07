import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { Operator } from '@/lib/types';
import { operatorMatchesFranchisee } from '@/lib/operator-franchisee-utils';
import { resolveFranchiseeAliasesAdmin } from '@/lib/operator-server-utils';
import { sendOperatorInactivatedEmail } from '@/lib/operator-notification-email';
import { resolveImpersonatedUid } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';
const db = getFirestore(adminApp);

interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  role: string;
  activeRole: string;
  franchiseeId?: string;
  activeFranchiseeId?: string;
  franchiseeName?: string;
  linkedFranchisees?: Array<{ franchiseeId: string; franchiseeName?: string }>;
  isAdmin: boolean;
}

async function authenticateRequest(req: Request): Promise<{ user?: AuthenticatedUser; error?: string; status?: number }> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { error: 'Missing or invalid Authorization header', status: 401 };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { error: 'Empty authentication token', status: 401 };
  }

  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = await resolveImpersonatedUid(req, decoded.uid);
    const userDoc = await db.collection('users').doc(uid).get();
    const userData = userDoc.exists ? userDoc.data() : null;

    const role = String(userData?.role || 'user').trim();
    const activeRole = String(userData?.activeRole || role).trim();
    const activeRoleLower = activeRole.toLowerCase();

    const isAdmin = Boolean(
      activeRoleLower === 'admin' ||
      activeRoleLower === 'super user' ||
      activeRoleLower === 'superadmin' ||
      activeRoleLower === 'operations' ||
      activeRoleLower === 'operations manager' ||
      (userData as any)?.superAdmin ||
      (userData as any)?.isSuperAdmin
    );

    const isFran = Boolean(
      activeRoleLower === 'franchisee' ||
      role.toLowerCase() === 'franchisee' ||
      userData?.franchiseeId ||
      (Array.isArray(userData?.linkedFranchisees) && userData.linkedFranchisees.length > 0)
    );

    if (!isAdmin && !isFran) {
      return { error: 'Forbidden: Insufficient privileges', status: 403 };
    }

    const linked = Array.isArray(userData?.linkedFranchisees) ? userData.linkedFranchisees : [];
    const defaultFranId = String(
      userData?.activeFranchiseeId ||
      userData?.franchiseeId ||
      userData?.franchiseeInternalId ||
      linked[0]?.franchiseeId ||
      ''
    ).trim();

    const matchedLinked = linked.find((f: any) => String(f.franchiseeId) === defaultFranId) || linked[0];
    const defaultFranName = String(
      matchedLinked?.franchiseeName ||
      userData?.franchisee ||
      userData?.franchiseeName ||
      ''
    ).trim();

    return {
      user: {
        uid,
        email: decoded.email || userData?.email || '',
        name: userData?.displayName || userData?.name || decoded.name || 'Franchisee User',
        role,
        activeRole,
        franchiseeId: defaultFranId,
        activeFranchiseeId: defaultFranId,
        franchiseeName: defaultFranName,
        linkedFranchisees: linked,
        isAdmin,
      },
    };
  } catch (err: any) {
    console.error('[API /api/franchisee/operators/[internalId]/status] Auth error:', err);
    return { error: 'Invalid or expired authentication session', status: 401 };
  }
}

async function resolveFranchiseeName(franchiseeId: string, fallbackName?: string): Promise<string> {
  if (!franchiseeId) return fallbackName || 'MailPlus Territory';
  try {
    const fDoc = await db.collection('franchisees').doc(franchiseeId).get();
    if (fDoc.exists && fDoc.data()?.name) {
      return fDoc.data()!.name;
    }
    const qSnap = await db.collection('franchisees').where('internalId', '==', franchiseeId).limit(1).get();
    if (!qSnap.empty && qSnap.docs[0].data()?.name) {
      return qSnap.docs[0].data().name;
    }
  } catch {
    // Non-fatal, use fallback
  }
  return fallbackName || franchiseeId;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ internalId: string }> }
) {
  try {
    const { user, error, status } = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ success: false, message: error }, { status: status || 401 });
    }

    const resolvedParams = await params;
    const internalId = resolvedParams.internalId;
    if (!internalId) {
      return NextResponse.json({ success: false, message: 'Missing operator internalId' }, { status: 400 });
    }

    const body = await req.json();
    const newStatus = String(body.status || body.operatorStatus || '').trim();
    const reason = String(body.reason || body.inactivationReason || '').trim();
    const effectiveDate = String(body.effectiveDate || body.inactivationEffectiveDate || '').trim();
    const notes = String(body.notes || body.inactivationNotes || '').trim();

    if (!newStatus) {
      return NextResponse.json({ success: false, message: 'Status is required' }, { status: 400 });
    }

    // Fetch existing operator document
    let opDocRef = db.collection('operators').doc(internalId);
    let opDocSnap = await opDocRef.get();

    if (!opDocSnap.exists) {
      const q = await db.collection('operators').where('internalId', '==', internalId).limit(1).get();
      if (q.empty) {
        return NextResponse.json({ success: false, message: 'Operator not found' }, { status: 404 });
      }
      opDocRef = q.docs[0].ref;
      opDocSnap = q.docs[0];
    }

    const existingData = opDocSnap.data() as Operator;
    const opFranchiseeId = String(existingData.mainFranchiseeId || '');

    // Verify caller is authorized for this operator's franchisee
    let isAuthorizedTerritory = user.isAdmin;
    if (!isAuthorizedTerritory) {
      const userAllowedIds = new Set<string>();
      const userAllowedNames = new Set<string>();
      if (user.franchiseeId) userAllowedIds.add(String(user.franchiseeId));
      if (user.franchiseeName) userAllowedNames.add(String(user.franchiseeName).trim().toLowerCase());
      (user.linkedFranchisees || []).forEach((f) => {
        if (f.franchiseeId) userAllowedIds.add(String(f.franchiseeId));
        if (f.franchiseeName) userAllowedNames.add(String(f.franchiseeName).trim().toLowerCase());
      });

      const { targetIds, targetNamesLower } = await resolveFranchiseeAliasesAdmin(
        db,
        userAllowedIds,
        user.franchiseeName
      );
      userAllowedNames.forEach((n) => targetNamesLower.add(n));
      isAuthorizedTerritory = operatorMatchesFranchisee(existingData, targetIds, targetNamesLower);
    }

    if (!isAuthorizedTerritory) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: You do not have permission to manage this operator.' },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      operatorStatus: newStatus,
      statusUpdatedAt: nowIso,
      statusUpdatedByUid: user.uid,
      statusUpdatedByName: user.name,
      statusUpdatedByEmail: user.email,
    };

    if (newStatus.toLowerCase() === 'inactive') {
      updatePayload.inactivationReason = reason || '';
      updatePayload.inactivationEffectiveDate = effectiveDate || '';
      updatePayload.inactivationNotes = notes || '';
    }

    await opDocRef.update(updatePayload);

    const updatedOperator: Operator = {
      ...existingData,
      ...updatePayload,
      internalId,
    };

    // If marked Inactive, dispatch notification email to dispatcher@mailplus.com.au
    if (newStatus.toLowerCase() === 'inactive') {
      const franchiseeName = await resolveFranchiseeName(opFranchiseeId, user.franchiseeName);
      try {
        await sendOperatorInactivatedEmail({
          operator: updatedOperator,
          franchiseeName,
          franchiseeId: opFranchiseeId,
          franchiseeEmail: user.email,
          submittedByName: user.name,
          submittedByEmail: user.email,
          reason,
          effectiveDate,
          notes,
        });
      } catch (emailErr) {
        console.error('[API /api/franchisee/operators/[internalId]/status] Email dispatch error:', emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Operator status updated to ${newStatus}${newStatus.toLowerCase() === 'inactive' ? ' and Dispatch notified.' : '.'}`,
      operator: updatedOperator,
    });
  } catch (error: any) {
    console.error('[API /api/franchisee/operators/[internalId]/status PATCH] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update operator status' },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ internalId: string }> }
) {
  return PATCH(req, context);
}

