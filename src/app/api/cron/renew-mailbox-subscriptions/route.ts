import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  getSubscriptionDiagnostics,
  renewGraphMailboxSubscription,
  createGraphMailboxSubscription,
  renewSharedMailboxSubscription,
  createSharedMailboxSubscription,
} from '@/lib/microsoft-subscription';

const db = getFirestore(adminApp);

export const dynamic = 'force-dynamic';

export async function GET() {
  const now = new Date().toISOString();
  try {
    const diag = await getSubscriptionDiagnostics();

    if (!diag.isConfigured || diag.type !== 'graph') {
      return NextResponse.json({
        success: true,
        message: 'Microsoft Graph integration not configured. Skipped.',
      });
    }

    if (!diag.hasMailRead) {
      await db.collection('mailbox_automation_logs').add({
        timestamp: now,
        senderEmail: 'system',
        subject: 'Inbound Subscription Renewal Skipped',
        status: 'error',
        error: "Azure AD App registration is missing 'Mail.Read' permission. Automated subscription cannot be created.",
      });
      return NextResponse.json({
        success: false,
        message: "Missing 'Mail.Read' permission in Azure AD. Skipped.",
      });
    }

    const results: any[] = [];

    // 1. Renew / create subscriptions for all active shared_mailboxes
    const sharedSnap = await db.collection('shared_mailboxes').where('isActive', '==', true).get();
    for (const mbDoc of sharedSnap.docs) {
      const mb = mbDoc.data();
      try {
        const expTime = mb.subscriptionExpiration ? new Date(mb.subscriptionExpiration).getTime() : 0;
        const minutesRemaining = expTime ? Math.round((expTime - Date.now()) / (60 * 1000)) : 0;

        if (mb.subscriptionId && mb.subscriptionStatus === 'active' && minutesRemaining >= 1440) {
          results.push({ mailbox: mb.email, action: 'active_no_action_needed' });
        } else if (mb.subscriptionId && minutesRemaining > 0) {
          const renewed = await renewSharedMailboxSubscription(mbDoc.id, mb.subscriptionId);
          results.push({ mailbox: mb.email, action: 'renewed', subscriptionId: renewed.id });
        } else {
          const created = await createSharedMailboxSubscription(mbDoc.id, mb.email);
          results.push({ mailbox: mb.email, action: 'created_new', subscriptionId: created.id });
        }
      } catch (mbErr: any) {
        console.error(`[Renew Shared Mailbox ${mb.email} Error]:`, mbErr);
        results.push({ mailbox: mb.email, action: 'error', error: mbErr.message });
        await mbDoc.ref.set(
          { subscriptionStatus: 'error', lastSyncError: mbErr.message, updatedAt: now },
          { merge: true }
        );
      }
    }

    // 2. Legacy single active_subscription fallback (if no shared_mailboxes exist)
    let actionTaken = 'none';
    let details: any = null;

    if (sharedSnap.empty) {
      if (diag.activeSubscription && diag.activeSubscription.status === 'active') {
        const minutesRemaining = diag.activeSubscription.minutesRemaining ?? 0;
        if (minutesRemaining < 1440) {
          details = await renewGraphMailboxSubscription(diag.activeSubscription.id);
          actionTaken = 'renewed';
        } else {
          actionTaken = 'active_no_action_needed';
        }
      } else {
        details = await createGraphMailboxSubscription();
        actionTaken = 'created_new';
      }

      if (actionTaken === 'renewed' || actionTaken === 'created_new') {
        await db.collection('mailbox_automation_logs').add({
          timestamp: now,
          senderEmail: 'system',
          subject: `Microsoft Graph Subscription ${actionTaken === 'renewed' ? 'Renewed' : 'Created'}`,
          status: 'success',
          subscriptionId: details?.id,
          expirationDateTime: details?.expirationDateTime,
        });
      }
    }

    return NextResponse.json({
      success: true,
      sharedMailboxes: results,
      actionTaken,
      subscription: details || diag.activeSubscription,
    });
  } catch (error: any) {
    console.error('[Renew Mailbox Subscriptions Cron Error]:', error);

    await db.collection('mailbox_automation_logs').add({
      timestamp: now,
      senderEmail: 'system',
      subject: 'Microsoft Graph Subscription Auto-Renewal Failed',
      status: 'error',
      error: error.message || String(error),
    });

    return NextResponse.json(
      { success: false, error: error.message || 'Error executing subscription renewal cron' },
      { status: 500 }
    );
  }
}
