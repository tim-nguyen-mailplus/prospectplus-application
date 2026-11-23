import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { dispatchPeriodicDebtContactReminders } from '@/lib/debt-management-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';
    const authHeader = req.headers.get('authorization');

    if (
      process.env.NODE_ENV === 'production' &&
      authHeader !== `Bearer ${cronSecret}`
    ) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const db = getFirestore(adminApp);
    const result = await dispatchPeriodicDebtContactReminders(db);
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error('[Cron debt-contact-reminders] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to dispatch debt contact reminders' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
