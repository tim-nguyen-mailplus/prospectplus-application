import { NextRequest, NextResponse } from 'next/server';
import {
  getSubscriptionDiagnostics,
  createGraphMailboxSubscription,
  renewGraphMailboxSubscription,
  deleteGraphMailboxSubscription,
} from '@/lib/microsoft-subscription';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const diagnostics = await getSubscriptionDiagnostics();
    return NextResponse.json({ success: true, diagnostics });
  } catch (error: any) {
    console.error('[Microsoft Subscriptions GET Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Error fetching subscription diagnostics' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { action, subscriptionId, webhookUrl, mailboxEmail } = body;

    if (action === 'create') {
      const created = await createGraphMailboxSubscription({ webhookUrl, mailboxEmail });
      return NextResponse.json({
        success: true,
        message: 'Microsoft Graph Webhook subscription created successfully.',
        subscription: created,
      });
    }

    if (action === 'renew') {
      const renewed = await renewGraphMailboxSubscription(subscriptionId);
      return NextResponse.json({
        success: true,
        message: 'Microsoft Graph Webhook subscription renewed successfully.',
        subscription: renewed,
      });
    }

    if (action === 'delete') {
      if (!subscriptionId) {
        return NextResponse.json({ success: false, error: 'subscriptionId is required for deletion' }, { status: 400 });
      }
      await deleteGraphMailboxSubscription(subscriptionId);
      return NextResponse.json({
        success: true,
        message: 'Subscription removed successfully.',
      });
    }

    return NextResponse.json({ success: false, error: `Invalid action '${action}'. Expected 'create', 'renew', or 'delete'.` }, { status: 400 });
  } catch (error: any) {
    console.error('[Microsoft Subscriptions POST Error]:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Error processing subscription request',
      },
      { status: 500 }
    );
  }
}
