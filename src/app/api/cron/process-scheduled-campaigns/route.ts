import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { requireCronOrAdmin } from '@/lib/api-auth';
import { executeCampaignSend } from '@/app/api/campaigns/send/route';
import { executeSmsCampaignSend } from '@/app/api/campaigns/send-sms/route';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * Handles automated dispatch of queued campaigns whose scheduled time has passed.
 * Accessible via cron (Bearer CRON_SECRET) or by authorized Admin/Marketing users.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireCronOrAdmin(request);
    if (auth.errorResponse) {
      return auth.errorResponse;
    }

    const now = new Date();
    const nowIso = now.toISOString();

    const urlObj = new URL(request.url);
    let baseUrl = `${urlObj.protocol}//${urlObj.host}`;
    if (baseUrl.includes('0.0.0.0') || baseUrl.includes('127.0.0.1')) {
      baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
    }

    // 1. Fetch queued campaigns
    const queuedSnap = await db.collection('marketing_campaigns')
      .where('status', '==', 'queued')
      .get();

    if (queuedSnap.empty) {
      return NextResponse.json({
        success: true,
        message: 'No queued campaigns waiting for dispatch.',
        processedCount: 0,
        results: []
      });
    }

    const results: Array<{ id: string; name: string; type: string; success: boolean; metrics?: any; message?: string }> = [];

    // 2. Iterate and process campaigns due for send
    for (const doc of queuedSnap.docs) {
      const data = doc.data();
      const scheduledAt = data.scheduledAt;

      let scheduledDate: Date | null = null;
      if (scheduledAt) {
        if (typeof scheduledAt.toDate === 'function') {
          scheduledDate = scheduledAt.toDate();
        } else if (typeof scheduledAt === 'object' && scheduledAt._seconds) {
          scheduledDate = new Date(scheduledAt._seconds * 1000);
        } else {
          scheduledDate = new Date(scheduledAt);
        }
      }

      // Check if scheduledAt is defined and in the past, or if schedulingType was instant and queued
      const isDue = !scheduledDate || isNaN(scheduledDate.getTime()) || scheduledDate <= now;
      if (!isDue) {
        continue;
      }

      console.log(`[Scheduled Campaign Runner] Processing campaign: ${data.name} (${doc.id}, type: ${data.campaignType})`);

      try {
        if (data.campaignType === 'sms') {
          const res = await executeSmsCampaignSend(doc.id, 'Automated Scheduler');
          results.push({
            id: doc.id,
            name: data.name,
            type: 'sms',
            success: res.success,
            metrics: res.metrics,
            message: res.message
          });
        } else if (data.campaignType === 'email') {
          const res = await executeCampaignSend(doc.id, baseUrl);
          results.push({
            id: doc.id,
            name: data.name,
            type: 'email',
            success: res.success,
            metrics: res.metrics,
            message: res.message
          });
        }
      } catch (runErr: any) {
        console.error(`[Scheduled Campaign Runner] Failed to dispatch ${doc.id}:`, runErr);
        results.push({
          id: doc.id,
          name: data.name,
          type: data.campaignType || 'email',
          success: false,
          message: runErr.message || 'Execution failed'
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: `Processed ${results.length} scheduled campaign(s).`,
      processedCount: results.length,
      results
    });

  } catch (error: any) {
    console.error('[Scheduled Campaign Runner Fatal Error]:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
