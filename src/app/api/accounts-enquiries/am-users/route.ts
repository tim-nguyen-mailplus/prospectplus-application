import { NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';

export const dynamic = 'force-dynamic';

export interface AccountManagerUserOption {
  uid: string;
  displayName: string;
  email: string;
}

export async function GET() {
  try {
    const snap = await adminDb.collection('users').get();
    const map = new Map<string, AccountManagerUserOption>();

    snap.docs.forEach((doc) => {
      const data = doc.data() || {};
      const role = String(data.role || '').trim().toLowerCase();
      const activeRole = String(data.activeRole || '').trim().toLowerCase();
      const roles: string[] = Array.isArray(data.roles)
        ? data.roles.map((r: any) => String(r).trim().toLowerCase())
        : [];
      const assignedRoles: string[] = Array.isArray(data.assignedRoles)
        ? data.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
        : [];

      const allRoles = [role, activeRole, ...roles, ...assignedRoles];
      const isAm = allRoles.some(
        (r) => r === 'account manager' || r === 'account managers'
      );

      if (!isAm || data.disabled === true || data.isActive === false) return;
      const email = String(data.email || '').trim().toLowerCase();
      if (!email) return;

      map.set(email, {
        uid: doc.id,
        displayName: String(data.displayName || data.name || email),
        email,
      });
    });

    const users = Array.from(map.values()).sort((a, b) =>
      a.displayName.localeCompare(b.displayName)
    );

    return NextResponse.json({ success: true, users });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/am-users] Error:', error);
    return NextResponse.json(
      { success: false, users: [], error: error?.message || 'Failed to load AM users' },
      { status: 500 }
    );
  }
}
