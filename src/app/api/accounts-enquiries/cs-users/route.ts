import { NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';

export const dynamic = 'force-dynamic';

export interface CustomerSuccessUserOption {
  uid: string;
  displayName: string;
  email: string;
}

const DEFAULT_SARAH: CustomerSuccessUserOption = {
  uid: 'sarah-hart',
  displayName: 'Sarah Hart',
  email: 'sarah.hart@mailplus.com.au',
};

export async function GET() {
  try {
    const snap = await adminDb.collection('users').get();
    const map = new Map<string, CustomerSuccessUserOption>();

    snap.docs.forEach((doc) => {
      const data = doc.data() || {};
      const role = String(data.role || '').trim().toLowerCase();
      const activeRole = String(data.activeRole || '').trim().toLowerCase();
      const roles: string[] = Array.isArray(data.roles)
        ? data.roles.map((r: any) => String(r).trim().toLowerCase())
        : [];

      const isCS =
        role === 'customer success' ||
        activeRole === 'customer success' ||
        roles.includes('customer success');

      if (!isCS) return;
      const email = String(data.email || '').trim().toLowerCase();
      if (!email) return;

      map.set(email, {
        uid: doc.id,
        displayName: String(data.displayName || data.name || email),
        email,
      });
    });

    if (!map.has(DEFAULT_SARAH.email)) {
      map.set(DEFAULT_SARAH.email, DEFAULT_SARAH);
    }

    const users = Array.from(map.values()).sort((a, b) => {
      if (a.email === DEFAULT_SARAH.email) return -1;
      if (b.email === DEFAULT_SARAH.email) return 1;
      return a.displayName.localeCompare(b.displayName);
    });

    return NextResponse.json({ success: true, users });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/cs-users] Error:', error);
    return NextResponse.json({
      success: true,
      users: [DEFAULT_SARAH],
    });
  }
}
