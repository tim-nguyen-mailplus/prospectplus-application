import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  createSharedMailboxSubscription,
  renewSharedMailboxSubscription,
  deleteSharedMailboxSubscription,
} from '@/lib/microsoft-subscription';
import { SharedMailbox } from '@/lib/types';

const db = getFirestore(adminApp);

function isAdminUser(uid: string, activeRole?: string, assignedRoles?: string[], role?: string): boolean {
  if (SUPER_ADMIN_UIDS.includes(uid)) return true;
  const check = (r?: string) => {
    const norm = String(r || '').trim().toLowerCase();
    return norm === 'admin' || norm === 'superadmin' || norm === 'super user';
  };
  return check(activeRole) || check(role) || (Array.isArray(assignedRoles) && assignedRoles.some(check));
}

export async function GET(req: NextRequest) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  const { uid, activeRole, assignedRoles, role } = authResult.user;
  const canManage = isAdminUser(uid, activeRole, assignedRoles, role);

  try {
    const snap = await db.collection('shared_mailboxes').get();
    const allMailboxes: SharedMailbox[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedMailbox, 'id'>),
    }));

    const userRolesSet = new Set(
      [activeRole, role, ...(assignedRoles || [])]
        .filter(Boolean)
        .map((r) => String(r).trim().toLowerCase())
    );

    const visibleMailboxes = canManage
      ? allMailboxes
      : allMailboxes.filter((mb) => {
          if (!mb.isActive) return false;
          const byUid = Array.isArray(mb.assignedUserIds) && mb.assignedUserIds.includes(uid);
          const byRole =
            Array.isArray(mb.assignedRoles) &&
            mb.assignedRoles.some((r) => userRolesSet.has(String(r).trim().toLowerCase()));
          return byUid || byRole;
        });

    visibleMailboxes.sort((a, b) => (a.displayName || a.email).localeCompare(b.displayName || b.email));

    let assignableUsers: Array<{ uid: string; name: string; email: string; role: string }> = [];
    if (canManage) {
      const usersSnap = await db.collection('users').get();
      assignableUsers = usersSnap.docs
        .map((u) => {
          const data = u.data();
          return {
            uid: u.id,
            name: data.displayName || data.name || `${data.firstName || ''} ${data.lastName || ''}`.trim() || data.email || u.id,
            email: data.email || '',
            role: data.activeRole || data.role || '',
            disabled: !!data.disabled,
          };
        })
        .filter((u) => !u.disabled && u.email && u.role.toLowerCase() !== 'franchisee')
        .sort((a, b) => a.name.localeCompare(b.name));
    }

    return NextResponse.json({
      success: true,
      canManage,
      mailboxes: visibleMailboxes,
      assignableUsers,
    });
  } catch (error: any) {
    console.error('[Mailbox GET Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  const { uid, activeRole, assignedRoles, role } = authResult.user;
  if (!isAdminUser(uid, activeRole, assignedRoles, role)) {
    return NextResponse.json({ success: false, error: 'Only administrators can manage shared mailboxes.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const {
      action = 'save',
      id,
      email,
      displayName,
      department,
      playbookContext,
      assignedUserIds,
      assignedRoles: mailboxRoles,
      isActive = true,
      activateSubscription = false,
    } = body;

    const now = new Date().toISOString();

    if (action === 'subscribe' || action === 'renew') {
      if (!id) return NextResponse.json({ success: false, error: 'Mailbox id is required.' }, { status: 400 });
      const mbSnap = await db.collection('shared_mailboxes').doc(id).get();
      if (!mbSnap.exists) return NextResponse.json({ success: false, error: 'Shared mailbox not found.' }, { status: 404 });
      const mb = mbSnap.data()!;

      const sub =
        action === 'renew' && mb.subscriptionId
          ? await renewSharedMailboxSubscription(id, mb.subscriptionId)
          : await createSharedMailboxSubscription(id, mb.email);

      return NextResponse.json({ success: true, subscription: sub });
    }

    if (action === 'unsubscribe') {
      if (!id) return NextResponse.json({ success: false, error: 'Mailbox id is required.' }, { status: 400 });
      const mbSnap = await db.collection('shared_mailboxes').doc(id).get();
      if (!mbSnap.exists) return NextResponse.json({ success: false, error: 'Shared mailbox not found.' }, { status: 404 });
      await deleteSharedMailboxSubscription(id, mbSnap.data()?.subscriptionId);
      return NextResponse.json({ success: true });
    }

    if (action === 'delete') {
      if (!id) return NextResponse.json({ success: false, error: 'Mailbox id is required.' }, { status: 400 });
      const mbSnap = await db.collection('shared_mailboxes').doc(id).get();
      if (mbSnap.exists && mbSnap.data()?.subscriptionId) {
        await deleteSharedMailboxSubscription(id, mbSnap.data()?.subscriptionId).catch(() => {});
      }
      await db.collection('shared_mailboxes').doc(id).delete();
      return NextResponse.json({ success: true });
    }

    // Create or update
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return NextResponse.json({ success: false, error: 'Valid shared mailbox email is required.' }, { status: 400 });
    }

    const docRef = id ? db.collection('shared_mailboxes').doc(id) : db.collection('shared_mailboxes').doc();
    const existingSnap = id ? await docRef.get() : null;

    const payload: Record<string, any> = {
      email: cleanEmail,
      displayName: String(displayName || cleanEmail).trim(),
      department: String(department || '').trim(),
      playbookContext: String(playbookContext || '').trim(),
      assignedUserIds: Array.isArray(assignedUserIds) ? assignedUserIds : [],
      assignedRoles: Array.isArray(mailboxRoles) ? mailboxRoles : [],
      isActive: Boolean(isActive),
      updatedAt: now,
    };

    if (!existingSnap?.exists) {
      payload.createdAt = now;
      payload.createdBy = uid;
      payload.subscriptionStatus = 'none';
    }

    await docRef.set(payload, { merge: true });

    let subscriptionResult = null;
    let subscriptionError: string | null = null;
    if (activateSubscription && isActive) {
      try {
        subscriptionResult = await createSharedMailboxSubscription(docRef.id, cleanEmail);
      } catch (subErr: any) {
        subscriptionError = subErr.message || 'Failed to activate Microsoft Graph subscription.';
      }
    }

    return NextResponse.json({
      success: true,
      id: docRef.id,
      subscription: subscriptionResult,
      subscriptionError,
    });
  } catch (error: any) {
    console.error('[Mailbox POST Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
