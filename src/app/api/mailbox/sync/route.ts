import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  getMicrosoftGraphAppToken,
  resolveGraphMailboxUser,
  fetchMailboxFolderMap,
} from '@/lib/microsoft-subscription';
import { ingestSharedMailboxMessage } from '@/lib/shared-mailbox-ingest';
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

export async function POST(req: NextRequest) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const requestedMailboxId: string | undefined = body.mailboxId;
    const topCount = Math.min(Math.max(Number(body.limit) || 25, 1), 50);

    const { uid, activeRole, assignedRoles, role } = authResult.user;
    const canManage = isAdminUser(uid, activeRole, assignedRoles, role);

    const snap = await db.collection('shared_mailboxes').where('isActive', '==', true).get();
    const userRolesSet = new Set(
      [activeRole, role, ...(assignedRoles || [])]
        .filter(Boolean)
        .map((r) => String(r).trim().toLowerCase())
    );

    const accessibleMailboxes: SharedMailbox[] = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<SharedMailbox, 'id'>) }))
      .filter((mb) => {
        if (requestedMailboxId && requestedMailboxId !== 'all' && mb.id !== requestedMailboxId) {
          return false;
        }
        if (canManage) return true;
        const byUid = Array.isArray(mb.assignedUserIds) && mb.assignedUserIds.includes(uid);
        const byRole =
          Array.isArray(mb.assignedRoles) &&
          mb.assignedRoles.some((r) => userRolesSet.has(String(r).trim().toLowerCase()));
        return byUid || byRole;
      });

    if (accessibleMailboxes.length === 0) {
      return NextResponse.json({ success: true, syncedCount: 0, skippedCount: 0, message: 'No active mailboxes to sync.' });
    }

    const { accessToken, roles } = await getMicrosoftGraphAppToken();
    const hasMailRead = roles.includes('Mail.Read') || roles.includes('Mail.ReadWrite');
    if (!hasMailRead) {
      return NextResponse.json(
        {
          success: false,
          error: "Azure AD Application Permission 'Mail.Read' is required to sync emails.",
        },
        { status: 403 }
      );
    }

    let syncedCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    for (const mb of accessibleMailboxes) {
      try {
        let graphId = mb.graphUserId;
        if (!graphId) {
          const resolved = await resolveGraphMailboxUser(mb.email, accessToken);
          graphId = resolved.id || resolved.userPrincipalName || mb.email;
          await db.collection('shared_mailboxes').doc(mb.id).set({ graphUserId: graphId }, { merge: true });
        }

        const folderMap = await fetchMailboxFolderMap(graphId, accessToken);
        const activeFolders = Array.from(folderMap.values()).filter((f) => !f.ignored);
        const folderNames = activeFolders.map((f) => f.displayName).sort((a, b) => a.localeCompare(b));

        await db.collection('shared_mailboxes').doc(mb.id).set(
          { folders: folderNames, updatedAt: new Date().toISOString() },
          { merge: true }
        );

        const perFolderTop = Math.min(Math.max(Number(body.perFolderLimit) || 15, 1), 25);

        for (const folderInfo of activeFolders) {
          const msgsUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(
            graphId
          )}/mailFolders/${encodeURIComponent(
            folderInfo.id
          )}/messages?$top=${perFolderTop}&$orderby=receivedDateTime desc&$select=id,subject,body,bodyPreview,receivedDateTime,sender,from,toRecipients,parentFolderId,conversationId,internetMessageId`;

          const msgsRes = await fetch(msgsUrl, {
            headers: { Authorization: `Bearer ${accessToken}` },
          });

          if (!msgsRes.ok) {
            const errText = await msgsRes.text();
            errors.push(`${mb.email} (${folderInfo.displayName}): ${errText}`);
            continue;
          }

          const msgsData = await msgsRes.json();
          const messages: any[] = msgsData.value || [];

          for (const msg of messages) {
            const senderEmail =
              msg.sender?.emailAddress?.address || msg.from?.emailAddress?.address || '';
            const senderName =
              msg.sender?.emailAddress?.name || msg.from?.emailAddress?.name || '';
            const recipientEmail =
              msg.toRecipients?.[0]?.emailAddress?.address || mb.email;

            if (!senderEmail) {
              skippedCount++;
              continue;
            }

            const direction = folderInfo.isSentItems ? 'outbound' : undefined;

            const result = await ingestSharedMailboxMessage({
              mailboxId: mb.id,
              mailboxEmail: mb.email,
              mailboxDisplayName: mb.displayName,
              mailboxPlaybook: mb.playbookContext,
              graphMessageId: msg.id,
              internetMessageId: msg.internetMessageId,
              conversationId: msg.conversationId,
              senderEmail,
              senderName,
              recipientEmail,
              subject: msg.subject || '(No Subject)',
              bodyHtml: msg.body?.content || msg.bodyPreview || '',
              bodyPreview: msg.bodyPreview || '',
              receivedAt: msg.receivedDateTime || new Date().toISOString(),
              folderId: msg.parentFolderId || folderInfo.id,
              folderName: folderInfo.displayName,
              direction,
            });

            if (result.status === 'created') syncedCount++;
            else skippedCount++;
          }
        }
      } catch (mbErr: any) {
        errors.push(`${mb.email}: ${mbErr.message}`);
      }
    }

    return NextResponse.json({
      success: true,
      syncedCount,
      skippedCount,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error: any) {
    console.error('[Mailbox Sync Error]:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
