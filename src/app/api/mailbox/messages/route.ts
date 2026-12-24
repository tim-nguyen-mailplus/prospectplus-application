import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { SharedMailbox, SharedMailboxMessage } from '@/lib/types';

const db = getFirestore(adminApp);

function isAdminUser(uid: string, activeRole?: string, assignedRoles?: string[], role?: string): boolean {
  if (SUPER_ADMIN_UIDS.includes(uid)) return true;
  const check = (r?: string) => {
    const norm = String(r || '').trim().toLowerCase();
    return norm === 'admin' || norm === 'superadmin' || norm === 'super user';
  };
  return check(activeRole) || check(role) || (Array.isArray(assignedRoles) && assignedRoles.some(check));
}

async function getAllowedMailboxIds(user: {
  uid: string;
  activeRole?: string;
  assignedRoles: string[];
  role: string;
}): Promise<{ canManage: boolean; mailboxIds: string[] }> {
  const canManage = isAdminUser(user.uid, user.activeRole, user.assignedRoles, user.role);
  const snap = await db.collection('shared_mailboxes').get();

  const userRolesSet = new Set(
    [user.activeRole, user.role, ...(user.assignedRoles || [])]
      .filter(Boolean)
      .map((r) => String(r).trim().toLowerCase())
  );

  const mailboxIds: string[] = [];
  for (const d of snap.docs) {
    const mb = d.data() as SharedMailbox;
    if (canManage) {
      mailboxIds.push(d.id);
    } else if (mb.isActive) {
      const byUid = Array.isArray(mb.assignedUserIds) && mb.assignedUserIds.includes(user.uid);
      const byRole =
        Array.isArray(mb.assignedRoles) &&
        mb.assignedRoles.some((r) => userRolesSet.has(String(r).trim().toLowerCase()));
      if (byUid || byRole) {
        mailboxIds.push(d.id);
      }
    }
  }
  return { canManage, mailboxIds };
}

export async function GET(req: NextRequest) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const mailboxIdParam = req.nextUrl.searchParams.get('mailboxId');
    const { mailboxIds } = await getAllowedMailboxIds(authResult.user);

    if (mailboxIds.length === 0) {
      return NextResponse.json({ success: true, messages: [] });
    }

    if (mailboxIdParam && mailboxIdParam !== 'all' && !mailboxIds.includes(mailboxIdParam)) {
      return NextResponse.json({ success: false, error: 'You do not have access to this shared mailbox.' }, { status: 403 });
    }

    const targetIds = mailboxIdParam && mailboxIdParam !== 'all' ? [mailboxIdParam] : mailboxIds;

    // Firestore 'in' supports up to 30 values; chunk if needed
    const messages: SharedMailboxMessage[] = [];
    for (let i = 0; i < targetIds.length; i += 30) {
      const chunk = targetIds.slice(i, i + 30);
      const snap = await db
        .collection('shared_mailbox_messages')
        .where('mailboxId', 'in', chunk)
        .limit(150)
        .get();

      for (const d of snap.docs) {
        messages.push({
          id: d.id,
          ...(d.data() as Omit<SharedMailboxMessage, 'id'>),
        });
      }
    }

    messages.sort((a, b) => new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime());

    return NextResponse.json({
      success: true,
      messages: messages.slice(0, 150),
    });
  } catch (error: any) {
    console.error('[Mailbox Messages GET Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await req.json();
    const { messageId, status, assignToMe, unassign } = body;

    if (!messageId) {
      return NextResponse.json({ success: false, error: 'messageId is required.' }, { status: 400 });
    }

    const msgRef = db.collection('shared_mailbox_messages').doc(messageId);
    const msgSnap = await msgRef.get();
    if (!msgSnap.exists) {
      return NextResponse.json({ success: false, error: 'Message not found.' }, { status: 404 });
    }

    const msgData = msgSnap.data()!;
    const { mailboxIds } = await getAllowedMailboxIds(authResult.user);
    if (!mailboxIds.includes(msgData.mailboxId)) {
      return NextResponse.json({ success: false, error: 'Access denied for this mailbox message.' }, { status: 403 });
    }

    const updates: Record<string, any> = {};
    if (status && ['open', 'replied', 'resolved'].includes(status)) {
      updates.status = status;
    }
    if (assignToMe) {
      const prof = authResult.user.userProfile || {};
      updates.assignedToUid = authResult.user.uid;
      updates.assignedToName =
        prof.displayName || prof.name || `${prof.firstName || ''} ${prof.lastName || ''}`.trim() || authResult.user.email || 'Team Member';
    } else if (unassign) {
      updates.assignedToUid = null;
      updates.assignedToName = null;
    }

    if (Object.keys(updates).length > 0) {
      await msgRef.update(updates);
    }

    return NextResponse.json({ success: true, updates });
  } catch (error: any) {
    console.error('[Mailbox Messages PATCH Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
