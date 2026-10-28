import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  getSubscriptionDiagnostics,
  renewGraphMailboxSubscription,
  createGraphMailboxSubscription,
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

    let actionTaken = 'none';
    let details: any = null;

    // Check if we have an active subscription expiring in less than 24 hours (1440 minutes)
    if (diag.activeSubscription && diag.activeSubscription.status === 'active') {
      const minutesRemaining = diag.activeSubscription.minutesRemaining ?? 0;
      if (minutesRemaining < 1440) {
        // Renew
        details = await renewGraphMailboxSubscription(diag.activeSubscription.id);
        actionTaken = 'renewed';
      } else {
        actionTaken = 'active_no_action_needed';
      }
    } else {
      // Create new subscription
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

    return NextResponse.json({
      success: true,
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
