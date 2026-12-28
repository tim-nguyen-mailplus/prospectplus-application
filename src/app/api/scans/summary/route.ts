import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {
  getActiveFranchiseeForUser,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

interface SummaryCacheEntry {
  allTimeTotal: number;
  currentMonthTotal: number;
  timestamp: number;
}

const summaryCache = new Map<string, SummaryCacheEntry>();
const SUMMARY_TTL_MS = 5 * 60 * 1000;

export async function GET(request: Request) {
  try {
    const db = getFirestore(adminApp);
    const authHeader = request.headers.get('Authorization');
    const activeRoleHeader = request.headers.get('X-Active-Role');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let userProfile: UserProfile | null = null;
    try {
      const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
      const userDoc = await db.collection('users').doc(decoded.uid).get();
      if (userDoc.exists) {
        userProfile = { uid: decoded.uid, ...(userDoc.data() as any) };
        if (activeRoleHeader) {
          userProfile = { ...userProfile, activeRole: activeRoleHeader } as UserProfile;
        }
      }
    } catch {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const isFranchisee = userProfile ? isFranchiseeRole(userProfile) : false;
    const activeFran = userProfile && isFranchisee ? getActiveFranchiseeForUser(userProfile) : null;
    const targetFranName = (activeFran?.name || '').trim();
    const scopeKey = isFranchisee ? `franchisee:${targetFranName || 'unknown'}` : 'admin:all';

    const cached = summaryCache.get(scopeKey);
    if (cached && Date.now() - cached.timestamp < SUMMARY_TTL_MS) {
      return NextResponse.json({
        allTimeTotal: cached.allTimeTotal,
        currentMonthTotal: cached.currentMonthTotal,
        cached: true,
      });
    }

    const now = new Date();
    const startOfMonthIso = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    let allTimeTotal = 0;
    let currentMonthTotal = 0;

    if (isFranchisee) {
      if (targetFranName) {
        const [allSnap, monthSnap] = await Promise.all([
          db.collection('packages').where('franchisee_name', '==', targetFranName).count().get(),
          db
            .collection('packages')
            .where('franchisee_name', '==', targetFranName)
            .where('latest_scan_at', '>=', startOfMonthIso)
            .count()
            .get(),
        ]);
        allTimeTotal = allSnap.data().count;
        currentMonthTotal = monthSnap.data().count;
      }
    } else {
      const [allSnap, monthSnap] = await Promise.all([
        db.collection('packages').count().get(),
        db.collection('packages').where('latest_scan_at', '>=', startOfMonthIso).count().get(),
      ]);
      allTimeTotal = allSnap.data().count;
      currentMonthTotal = monthSnap.data().count;
    }

    summaryCache.set(scopeKey, {
      allTimeTotal,
      currentMonthTotal,
      timestamp: Date.now(),
    });

    return NextResponse.json({
      allTimeTotal,
      currentMonthTotal,
      cached: false,
    });
  } catch (error: any) {
    console.error('Error in GET /api/scans/summary:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to load scans summary' },
      { status: 500 }
    );
  }
}
