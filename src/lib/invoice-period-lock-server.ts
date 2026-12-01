import type { Firestore } from 'firebase-admin/firestore';
import {
  HISTORICAL_INVOICE_LOCK_MAX_MONTH,
  isHistoricalLockedBillingMonth,
  isHistoricalLockedInvoice,
  resolveInvoiceBillingMonth,
} from '@/lib/customer-invoicing-utils';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';

export const PERIOD_LOCK_DOC_PATH = 'settings/invoice_period_lock';
export const DEFAULT_CUTOFF_DAY_OF_MONTH = 10;

export interface InvoicePeriodLockPolicy {
  lockedUpToMonth: string;
  unlockedOverrides: string[];
  cutoffDayOfMonth: number;
  autoLockEnabled: boolean;
  lastAutoLockRunAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SydneyDateInfo {
  year: number;
  month: number;
  day: number;
  currentYearMonth: string;
  previousYearMonth: string;
}

/**
 * Returns current date parts in Australia/Sydney timezone.
 */
export function getSydneyDateInfo(now: Date = new Date()): SydneyDateInfo {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value || now.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || now.getUTCMonth() + 1);
  const day = Number(parts.find((p) => p.type === 'day')?.value || now.getUTCDate());

  const currentYearMonth = `${year}-${String(month).padStart(2, '0')}`;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const previousYearMonth = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;

  return { year, month, day, currentYearMonth, previousYearMonth };
}

export async function getInvoicePeriodLockPolicy(
  db: Firestore
): Promise<InvoicePeriodLockPolicy> {
  try {
    const snap = await db.doc(PERIOD_LOCK_DOC_PATH).get();
    if (!snap.exists) {
      return {
        lockedUpToMonth: HISTORICAL_INVOICE_LOCK_MAX_MONTH,
        unlockedOverrides: [],
        cutoffDayOfMonth: DEFAULT_CUTOFF_DAY_OF_MONTH,
        autoLockEnabled: true,
      };
    }
    const data = snap.data() || {};
    const lockedUpTo =
      typeof data.lockedUpToMonth === 'string' && /^\d{4}-\d{2}$/.test(data.lockedUpToMonth)
        ? data.lockedUpToMonth > HISTORICAL_INVOICE_LOCK_MAX_MONTH
          ? data.lockedUpToMonth
          : HISTORICAL_INVOICE_LOCK_MAX_MONTH
        : HISTORICAL_INVOICE_LOCK_MAX_MONTH;

    const cutoff = Number(data.cutoffDayOfMonth);
    return {
      lockedUpToMonth: lockedUpTo,
      unlockedOverrides: Array.isArray(data.unlockedOverrides)
        ? data.unlockedOverrides.map(String)
        : [],
      cutoffDayOfMonth:
        Number.isFinite(cutoff) && cutoff >= 1 && cutoff <= 28
          ? Math.floor(cutoff)
          : DEFAULT_CUTOFF_DAY_OF_MONTH,
      autoLockEnabled: data.autoLockEnabled !== false,
      lastAutoLockRunAt: data.lastAutoLockRunAt,
      updatedAt: data.updatedAt,
      updatedBy: data.updatedBy,
    };
  } catch {
    return {
      lockedUpToMonth: HISTORICAL_INVOICE_LOCK_MAX_MONTH,
      unlockedOverrides: [],
      cutoffDayOfMonth: DEFAULT_CUTOFF_DAY_OF_MONTH,
      autoLockEnabled: true,
    };
  }
}

export async function isBillingMonthPeriodLocked(
  db: Firestore,
  billingMonth: string | null | undefined
): Promise<{ locked: boolean; policy: InvoicePeriodLockPolicy }> {
  const policy = await getInvoicePeriodLockPolicy(db);
  const locked = isHistoricalLockedBillingMonth(
    billingMonth,
    policy.lockedUpToMonth,
    policy.unlockedOverrides
  );
  return { locked, policy };
}

export async function isInvoicePeriodLockedServer(
  db: Firestore,
  inv: Record<string, any> | null | undefined,
  fallbackBillingMonth?: string | null
): Promise<{ locked: boolean; billingMonth: string; policy: InvoicePeriodLockPolicy }> {
  const policy = await getInvoicePeriodLockPolicy(db);
  const billingMonth = resolveInvoiceBillingMonth(inv) || String(fallbackBillingMonth || '').trim();
  const locked = isHistoricalLockedInvoice(
    inv,
    fallbackBillingMonth,
    policy.lockedUpToMonth,
    policy.unlockedOverrides
  );
  return { locked, billingMonth, policy };
}

/**
 * Locks all invoices belonging to `targetMonth` (YYYY-MM) and updates the policy
 * so neither edits nor new invoice creations are permitted for that period.
 */
export async function lockBillingMonthInvoices(
  db: Firestore,
  params: {
    targetMonth: string;
    actorName: string;
    actorUid?: string;
    source: 'app_ui' | 'system_cron';
  }
): Promise<{ lockedCount: number; policy: InvoicePeriodLockPolicy }> {
  const { targetMonth, actorName, actorUid, source } = params;
  const nowIso = new Date().toISOString();
  const policy = await getInvoicePeriodLockPolicy(db);

  const nextLockedUpTo =
    targetMonth > policy.lockedUpToMonth ? targetMonth : policy.lockedUpToMonth;
  const nextOverrides = policy.unlockedOverrides.filter((m) => m !== targetMonth);

  const updatedPolicy: InvoicePeriodLockPolicy = {
    ...policy,
    lockedUpToMonth: nextLockedUpTo,
    unlockedOverrides: nextOverrides,
    updatedAt: nowIso,
    updatedBy: actorName,
    ...(source === 'system_cron' ? { lastAutoLockRunAt: nowIso } : {}),
  };

  await db.doc(PERIOD_LOCK_DOC_PATH).set(updatedPolicy, { merge: true });

  // Mark matching invoices in companies/*/invoices as period-locked
  let lockedCount = 0;
  const invSnap = await db.collectionGroup('invoices').get();
  const matchingDocs = invSnap.docs.filter((d) => {
    const data = d.data() || {};
    return resolveInvoiceBillingMonth(data) === targetMonth && data.isPeriodLocked !== true;
  });

  const BATCH_SIZE = 400;
  for (let i = 0; i < matchingDocs.length; i += BATCH_SIZE) {
    const chunk = matchingDocs.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const d of chunk) {
      batch.set(
        d.ref,
        {
          isPeriodLocked: true,
          isLocked: true,
          periodLockedAt: nowIso,
          periodLockedBy: actorName,
          lockedBillingMonth: targetMonth,
        },
        { merge: true }
      );
      lockedCount++;
    }
    await batch.commit();

    // Log audit entry on companies/*/invoices docs
    await Promise.all(
      chunk
        .filter((d) => d.ref.parent?.parent?.parent?.id === 'companies')
        .map((d) =>
          logInvoiceActivity(db, {
            companyId: d.ref.parent!.parent!.id,
            invoiceId: d.id,
            type: 'Monthly Completion',
            source: source === 'system_cron' ? 'system_cron' : 'monthly_completion',
            notes: `Billing period ${targetMonth} closed & hard-locked (${actorName}).`,
            changes: [{ field: 'isPeriodLocked', label: 'Period Locked', oldValue: 'No', newValue: 'Yes' }],
            author: actorName,
            authorUid: actorUid,
          })
        )
    );
  }

  await db.collection('audit_logs').add({
    action: 'invoice_period_locked',
    targetMonth,
    lockedCount,
    actorName,
    actorUid: actorUid || null,
    source,
    createdAt: nowIso,
  });

  return { lockedCount, policy: updatedPolicy };
}

/**
 * Superadmin emergency unlock for a closed billing month with mandatory audit reason.
 */
export async function unlockBillingMonthInvoices(
  db: Firestore,
  params: {
    targetMonth: string;
    reason: string;
    actorName: string;
    actorUid: string;
  }
): Promise<{ unlockedCount: number; policy: InvoicePeriodLockPolicy }> {
  const { targetMonth, reason, actorName, actorUid } = params;
  const nowIso = new Date().toISOString();
  const policy = await getInvoicePeriodLockPolicy(db);

  const nextOverrides = Array.from(new Set([...policy.unlockedOverrides, targetMonth]));
  const updatedPolicy: InvoicePeriodLockPolicy = {
    ...policy,
    unlockedOverrides: nextOverrides,
    updatedAt: nowIso,
    updatedBy: actorName,
  };

  await db.doc(PERIOD_LOCK_DOC_PATH).set(updatedPolicy, { merge: true });

  let unlockedCount = 0;
  const invSnap = await db.collectionGroup('invoices').get();
  const matchingDocs = invSnap.docs.filter((d) => {
    const data = d.data() || {};
    return resolveInvoiceBillingMonth(data) === targetMonth && data.isPeriodLocked === true;
  });

  const BATCH_SIZE = 400;
  for (let i = 0; i < matchingDocs.length; i += BATCH_SIZE) {
    const chunk = matchingDocs.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const d of chunk) {
      batch.set(
        d.ref,
        {
          isPeriodLocked: false,
          periodUnlockedAt: nowIso,
          periodUnlockedBy: actorName,
          periodUnlockReason: reason,
        },
        { merge: true }
      );
      unlockedCount++;
    }
    await batch.commit();

    await Promise.all(
      chunk
        .filter((d) => d.ref.parent?.parent?.parent?.id === 'companies')
        .map((d) =>
          logInvoiceActivity(db, {
            companyId: d.ref.parent!.parent!.id,
            invoiceId: d.id,
            type: 'Update',
            source: 'app_ui',
            notes: `Billing period ${targetMonth} emergency-unlocked by ${actorName}. Reason: ${reason}`,
            changes: [{ field: 'isPeriodLocked', label: 'Period Locked', oldValue: 'Yes', newValue: 'No' }],
            author: actorName,
            authorUid: actorUid,
          })
        )
    );
  }

  await db.collection('audit_logs').add({
    action: 'invoice_period_unlocked',
    targetMonth,
    unlockedCount,
    reason,
    actorName,
    actorUid,
    createdAt: nowIso,
  });

  return { unlockedCount, policy: updatedPolicy };
}

/**
 * Checks if today's Sydney date is on or after the configured cutoffDayOfMonth
 * and automatically locks the previous billing month if not yet locked.
 */
export async function runAutoLockIfDue(
  db: Firestore,
  now: Date = new Date()
): Promise<{
  ran: boolean;
  lockedMonth?: string;
  lockedCount?: number;
  reason?: string;
  sydney: SydneyDateInfo;
  policy: InvoicePeriodLockPolicy;
}> {
  const sydney = getSydneyDateInfo(now);
  const policy = await getInvoicePeriodLockPolicy(db);

  if (!policy.autoLockEnabled) {
    return { ran: false, reason: 'autoLockEnabled is false', sydney, policy };
  }

  if (sydney.day < policy.cutoffDayOfMonth) {
    return {
      ran: false,
      reason: `Today (day ${sydney.day}) is before cutoff day ${policy.cutoffDayOfMonth}`,
      sydney,
      policy,
    };
  }

  if (sydney.previousYearMonth <= policy.lockedUpToMonth) {
    return {
      ran: false,
      reason: `Previous month ${sydney.previousYearMonth} is already locked (lockedUpToMonth=${policy.lockedUpToMonth})`,
      sydney,
      policy,
    };
  }

  const res = await lockBillingMonthInvoices(db, {
    targetMonth: sydney.previousYearMonth,
    actorName: `Month-End Auto-Lock (Day ${policy.cutoffDayOfMonth})`,
    source: 'system_cron',
  });

  return {
    ran: true,
    lockedMonth: sydney.previousYearMonth,
    lockedCount: res.lockedCount,
    sydney,
    policy: res.policy,
  };
}
