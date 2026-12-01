import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  getInvoicePeriodLockPolicy,
  getSydneyDateInfo,
  lockBillingMonthInvoices,
  PERIOD_LOCK_DOC_PATH,
  runAutoLockIfDue,
  unlockBillingMonthInvoices,
} from '@/lib/invoice-period-lock-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const db = getFirestore(adminApp);

const PERIOD_MANAGER_ROLES = new Set([
  'superadmin',
  'super admin',
  'super user',
  'admin',
  'finance',
  'finance manager',
  'finanace manager',
]);

function isSuperAdminUser(uid: string, userData: Record<string, any>): boolean {
  if (SUPER_ADMIN_UIDS.includes(uid)) return true;
  if (userData.superAdmin === true || userData.isSuperAdmin === true) return true;
  const role = String(userData.activeRole || userData.defaultRole || userData.role || '')
    .toLowerCase()
    .trim();
  return ['superadmin', 'super admin', 'super user'].includes(role);
}

function canManagePeriodLock(uid: string, userData: Record<string, any>): boolean {
  if (isSuperAdminUser(uid, userData)) return true;
  const activeRole = String(userData.activeRole || userData.defaultRole || userData.role || '')
    .toLowerCase()
    .trim();
  if (PERIOD_MANAGER_ROLES.has(activeRole)) return true;
  const assigned = Array.isArray(userData.assignedRoles)
    ? userData.assignedRoles.map((r: any) => String(r).toLowerCase().trim())
    : [];
  return assigned.some((r) => PERIOD_MANAGER_ROLES.has(r));
}

export async function GET() {
  try {
    // Opportunistically enforce the 10th-of-month auto-lock if due
    const autoCheck = await runAutoLockIfDue(db);
    const { sydney, policy } = autoCheck;

    const nextAutoLockDate = `${sydney.year}-${String(sydney.month).padStart(2, '0')}-${String(
      policy.cutoffDayOfMonth
    ).padStart(2, '0')}`;

    return NextResponse.json({
      success: true,
      policy,
      sydney,
      nextAutoLockDate,
      autoLockedNow: autoCheck.ran ? autoCheck.lockedMonth : null,
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/period-lock] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load period lock policy.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, targetMonth, reason, cutoffDayOfMonth, autoLockEnabled, requestorUid } =
      body || {};

    if (!requestorUid) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: requestorUid is required.' },
        { status: 401 }
      );
    }

    const userSnap = await db.collection('users').doc(String(requestorUid)).get();
    if (!userSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: User not found.' },
        { status: 403 }
      );
    }

    const userData = userSnap.data() || {};
    const actorName = String(userData.name || userData.displayName || userData.email || 'Admin');
    const isSuper = isSuperAdminUser(String(requestorUid), userData);

    if (!canManagePeriodLock(String(requestorUid), userData)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Forbidden: Only Finance Managers, Admins, and Superadmins can manage period locks.',
        },
        { status: 403 }
      );
    }

    if (action === 'lock_month') {
      const sydney = getSydneyDateInfo();
      const monthToLock = String(targetMonth || sydney.previousYearMonth).trim();
      if (!/^\d{4}-\d{2}$/.test(monthToLock)) {
        return NextResponse.json(
          { success: false, message: 'Invalid targetMonth (expected YYYY-MM).' },
          { status: 400 }
        );
      }

      const result = await lockBillingMonthInvoices(db, {
        targetMonth: monthToLock,
        actorName,
        actorUid: String(requestorUid),
        source: 'app_ui',
      });

      return NextResponse.json({
        success: true,
        message: `Locked billing period ${monthToLock} (${result.lockedCount} invoice${
          result.lockedCount === 1 ? '' : 's'
        } locked).`,
        lockedCount: result.lockedCount,
        policy: result.policy,
      });
    }

    if (action === 'unlock_month') {
      if (!isSuper) {
        return NextResponse.json(
          {
            success: false,
            message: 'Forbidden: Only Superadmins can perform an emergency period unlock.',
          },
          { status: 403 }
        );
      }

      const monthToUnlock = String(targetMonth || '').trim();
      const cleanReason = String(reason || '').trim();
      if (!/^\d{4}-\d{2}$/.test(monthToUnlock)) {
        return NextResponse.json(
          { success: false, message: 'Invalid targetMonth (expected YYYY-MM).' },
          { status: 400 }
        );
      }
      if (cleanReason.length < 5) {
        return NextResponse.json(
          { success: false, message: 'A mandatory audit reason (at least 5 characters) is required to unlock a period.' },
          { status: 400 }
        );
      }

      const result = await unlockBillingMonthInvoices(db, {
        targetMonth: monthToUnlock,
        reason: cleanReason,
        actorName,
        actorUid: String(requestorUid),
      });

      return NextResponse.json({
        success: true,
        message: `Emergency unlocked ${monthToUnlock} (${result.unlockedCount} invoice${
          result.unlockedCount === 1 ? '' : 's'
        } reopened).`,
        unlockedCount: result.unlockedCount,
        policy: result.policy,
      });
    }

    if (action === 'update_policy') {
      const current = await getInvoicePeriodLockPolicy(db);
      const parsedCutoff = Number(cutoffDayOfMonth);
      const nextCutoff =
        Number.isFinite(parsedCutoff) && parsedCutoff >= 1 && parsedCutoff <= 28
          ? Math.floor(parsedCutoff)
          : current.cutoffDayOfMonth;

      const updatedPolicy = {
        ...current,
        cutoffDayOfMonth: nextCutoff,
        autoLockEnabled:
          typeof autoLockEnabled === 'boolean' ? autoLockEnabled : current.autoLockEnabled,
        updatedAt: new Date().toISOString(),
        updatedBy: actorName,
      };

      await db.doc(PERIOD_LOCK_DOC_PATH).set(updatedPolicy, { merge: true });

      return NextResponse.json({
        success: true,
        message: `Auto-lock policy updated (Day ${nextCutoff} of each month, ${
          updatedPolicy.autoLockEnabled ? 'Enabled' : 'Disabled'
        }).`,
        policy: updatedPolicy,
      });
    }

    return NextResponse.json(
      { success: false, message: `Unsupported action "${action}".` },
      { status: 400 }
    );
  } catch (error: any) {
    console.error('[POST /api/invoices/period-lock] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update period lock.' },
      { status: 500 }
    );
  }
}
