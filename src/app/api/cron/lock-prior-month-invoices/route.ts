import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { runAutoLockIfDue } from '@/lib/invoice-period-lock-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const db = getFirestore(adminApp);

async function handleCron(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';
    const authHeader = req.headers.get('authorization');
    const apiKeyHeader = req.headers.get('x-api-key');
    const API_KEY = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

    const isCronAuth = authHeader === `Bearer ${cronSecret}`;
    const isApiAuth = Boolean(API_KEY && apiKeyHeader === API_KEY);

    if (process.env.NODE_ENV === 'production' && !isCronAuth && !isApiAuth) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const result = await runAutoLockIfDue(db);
    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[Cron lock-prior-month-invoices] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to run period auto-lock.' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}
